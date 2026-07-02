from flask import Flask, render_template, jsonify, request, Response
from flask_cors import CORS
from collections import deque
import json
import queue
import threading
import time
import cv2
import os
import sqlite3
import subprocess
from database import (init_db, reset_inventory, save_detection, remove_item,
                       get_inventory, get_history,
                       get_shopping, add_shopping, toggle_shopping, delete_shopping,
                       get_sensor_history, get_detection_frequency,
                       migrate_inventar, get_inventory_full,
                       set_opened_status, set_expiration_date, clear_expiration_date,
                       save_sensor_reading, set_item_count, log_detection_event)

DB = "fridge.db"

app = Flask(__name__)
CORS(app, resources={r"/*": {"origins": "*"}})

sensor_state = {
    "temperature": None,
    "humidity": None,
    "door": "unknown",
    "alert": False,
    "timestamp": None
}

lock_state = {
    "command": "locked"
}

TEMP_LIMIT = 8.0

_C = {
    "reset":   "\033[0m",
    "grey":    "\033[90m",
    "green":   "\033[92m",
    "yellow":  "\033[93m",
    "red":     "\033[91m",
    "cyan":    "\033[96m",
    "magenta": "\033[95m",
    "bold":    "\033[1m",
}

def log(level: str, msg: str):
    color = {
        "INFO":    _C["cyan"],
        "DETECT":  _C["green"] + _C["bold"],
        "WARN":    _C["yellow"],
        "ERROR":   _C["red"],
        "CAM":     _C["magenta"],
        "SSE":     _C["grey"],
        "SHOP":    _C["cyan"],
    }.get(level, "")
    ts = time.strftime("%H:%M:%S")
    print(f"{_C['grey']}{ts}{_C['reset']}  {color}[{level}]{_C['reset']}  {msg}", flush=True)

_model = None
_model_loaded = False

_MODEL_CANDIDATES = [
    "runs/detect/freshai_v2/weights/best.pt",
    "runs/detect/runs/detect/freshai_v2/weights/best.pt",
    "runs/detect/train/weights/best.pt",
]

def _load_model():
    global _model, _model_loaded
    path = next((p for p in _MODEL_CANDIDATES if os.path.exists(p)), None)
    if path is None:
        log("WARN", "Niciun model YOLO gasit")
        return
    try:
        from ultralytics import YOLO
        _model = YOLO(path)
        _model_loaded = True
        log("INFO", f"YOLO model loaded: {path}  classes={list(_model.names.values())}")
    except Exception as e:
        log("ERROR", f"Eroare incarcare model YOLO: {e}")

_latest_frame = None
_frame_lock = threading.Lock()
_cam_thread    = None
_cam_running   = False
_cam_available = False
_cam_target    = "iphone"

CONF_THRESHOLD     = 0.65
STABILITY_FRAMES   = 10
STABILITY_MIN_HITS = 7

_frame_buffer: deque = deque(maxlen=STABILITY_FRAMES)
_stable_state: dict[str, int] = {}   # starea confirmată curentă {label: count}

def _draw_box(frame, label: str, conf: float, x1: int, y1: int, x2: int, y2: int):
    cv2.rectangle(frame, (x1, y1), (x2, y2), (0, 220, 80), 2)
    text = f"{label} {conf:.0%}"
    (tw, th), _ = cv2.getTextSize(text, cv2.FONT_HERSHEY_SIMPLEX, 0.55, 1)
    cv2.rectangle(frame, (x1, y1 - th - 10), (x1 + tw + 6, y1), (0, 220, 80), -1)
    cv2.putText(frame, text, (x1 + 3, y1 - 4), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (10, 10, 10), 1)

def _apply_stable_state(new_state: dict[str, int]):
    """Sincronizează inventarul cu starea stabilă detectată."""
    global _stable_state
    now_ts = time.strftime("%Y-%m-%d %H:%M:%S")

    # Produse apărute sau cu număr schimbat
    for aliment, count in new_state.items():
        old_count = _stable_state.get(aliment, 0)
        if count != old_count:
            set_item_count(aliment, count)
            log_detection_event(aliment, "adaugat")
            log("DETECT", f"{aliment}  {old_count}→{count}  [stable]")
            push_event("detection", {
                "aliment":   aliment,
                "cantitate": count,
                "prev":      old_count,
                "timestamp": now_ts,
                "nou":       old_count == 0,
            })

    # Produse dispărute din cadru
    for aliment in list(_stable_state.keys()):
        if aliment not in new_state:
            set_item_count(aliment, 0)
            log_detection_event(aliment, "eliminat")
            log("DETECT", f"{aliment}  [REMOVED from frame]")
            push_event("removed", {
                "aliment":   aliment,
                "cantitate": 0,
                "prev":      _stable_state[aliment],
                "timestamp": now_ts,
            })

    _stable_state = dict(new_state)
    push_event("stable_detections", {
        "items":     [{"aliment": k, "cantitate": v} for k, v in new_state.items()],
        "timestamp": now_ts,
    })

def _run_yolo(frame):
    """Rulează YOLO pe un frame și actualizează starea stabilă prin vot de majoritate."""
    results = _model(frame, conf=CONF_THRESHOLD, verbose=False)

    # Numără instanțele per clasă în frame-ul curent
    frame_counts: dict[str, int] = {}
    for r in results:
        for box in r.boxes:
            label = _model.names[int(box.cls[0])]
            conf  = float(box.conf[0])
            x1, y1, x2, y2 = map(int, box.xyxy[0])
            _draw_box(frame, label, conf, x1, y1, x2, y2)
            frame_counts[label] = frame_counts.get(label, 0) + 1

    _frame_buffer.append(frame_counts)

    # Nu procesăm până nu avem fereastra completă
    if len(_frame_buffer) < STABILITY_FRAMES:
        return

    # Calculăm starea stabilă prin vot de majoritate + mediană
    new_stable: dict[str, int] = {}
    all_labels = {lbl for f in _frame_buffer for lbl in f}
    for label in all_labels:
        hits = sum(1 for f in _frame_buffer if label in f)
        if hits >= STABILITY_MIN_HITS:
            counts = sorted(f[label] for f in _frame_buffer if label in f)
            new_stable[label] = counts[len(counts) // 2]   # mediană

    if new_stable != _stable_state:
        _apply_stable_state(new_stable)

_IPHONE_KW  = ("iphone", "ipad", "continuity")
_BUILTIN_KW = ("facetime", "built-in", "builtin")

def _get_camera_names() -> dict[int, str]:
    """Query AVFoundation via macOS system Python."""
    try:
        result = subprocess.run(
            ["/usr/bin/python3", "-c",
             "from AVFoundation import AVCaptureDevice, AVMediaTypeVideo;"
             "[print(i, d.localizedName()) for i, d in enumerate("
             "AVCaptureDevice.devicesWithMediaType_(AVMediaTypeVideo))]"],
            capture_output=True, text=True, timeout=5,
        )
        names: dict[int, str] = {}
        for line in result.stdout.strip().splitlines():
            parts = line.split(" ", 1)
            if len(parts) == 2 and parts[0].isdigit():
                names[int(parts[0])] = parts[1]
        if names:
            return names
        if result.stderr:
            log("WARN", f"AVFoundation query stderr: {result.stderr.strip()[:120]}")
    except Exception as e:
        log("WARN", f"AVFoundation query failed: {e}")
    return {}

def _is_iphone(name: str) -> bool:
    return any(k in name.lower() for k in _IPHONE_KW)

def _is_builtin(name: str) -> bool:
    return any(k in name.lower() for k in _BUILTIN_KW)

def _try_open(idx: int) -> cv2.VideoCapture | None:
    cap = cv2.VideoCapture(idx)
    if not cap.isOpened():
        cap.release()
        return None
    cap.set(cv2.CAP_PROP_FRAME_WIDTH, 1280)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 720)
    return cap

def _eligible_for_target(names: dict[int, str], target: str) -> dict[int, str]:
    if target == "iphone":

        eligible = {i: n for i, n in names.items() if _is_iphone(n)}
        if not eligible:
            log("WARN", "iPhone Continuity Camera nu a fost detectată!")
            log("WARN", "Verifică: iPhone e aproape, același Wi-Fi & iCloud, Continuity Camera activată în Setări.")
        return eligible
    if target == "builtin":
        return {i: n for i, n in names.items() if _is_builtin(n) and not _is_iphone(n)}
    # "external" — nimic built-in sau iPhone
    return {i: n for i, n in names.items() if not _is_builtin(n) and not _is_iphone(n)}

def _pick_from_eligible(eligible: dict[int, str]) -> tuple[cv2.VideoCapture, int, str] | tuple[None, int, str]:
    for idx, name in sorted(eligible.items()):
        cap = _try_open(idx)
        if cap is not None:
            return cap, idx, name
    return None, -1, "none"

def _fallback_iphone_scan() -> tuple[cv2.VideoCapture, int, str] | tuple[None, int, str]:
    """
    FIX: Când AVFoundation nu returnează indici corecți pentru iPhone,
    scanăm toate indexurile de la 0 la 9 și căutăm primul care dă frame
    diferit de camera built-in (built-in e aproape întotdeauna index 0).
    """
    log("WARN", "AVFoundation indici incompatibili cu OpenCV — scanăm brute-force pentru iPhone...")
    # Built-in e de obicei index 0; iPhone Continuity Camera apare de obicei la 1 sau 2
    for idx in range(0, 10):
        cap = _try_open(idx)
        if cap is not None:
            log("CAM", f"  Brute-force: deschis index {idx} — verificăm dacă e iPhone...")
            # Citim câteva frame-uri să vedem dacă camera funcționează
            ok_count = 0
            for _ in range(5):
                ret, _ = cap.read()
                if ret:
                    ok_count += 1
            if ok_count >= 3:
                log("CAM", f"  Brute-force: index {idx} funcțional ({ok_count}/5 frame-uri OK)")
                return cap, idx, f"Camera {idx} (brute-force)"
            else:
                cap.release()
    return None, -1, "none"

def _open_camera(target: str) -> tuple[cv2.VideoCapture, int, str] | tuple[None, int, str]:
    names = _get_camera_names()
    if names:
        log("CAM", f"  Camere detectate de AVFoundation:")
        for idx, name in sorted(names.items()):
            log("CAM", f"    [{idx}] {name}")
        eligible = _eligible_for_target(names, target)
        log("CAM", f"  Eligibile pentru '{target}': {dict(eligible)}")
        if eligible:
            cap, idx, name = _pick_from_eligible(eligible)
            if cap is not None:
                return cap, idx, name
            log("WARN", "Indicii AVFoundation nu se mapează pe OpenCV — încerc brute-force...")
    else:
        log("WARN", "AVFoundation nu a returnat nicio cameră.")


    if target == "iphone":
        return _fallback_iphone_scan()

    # Fallback generic
    indices = [0] if target == "builtin" else list(range(1, 10))
    log("WARN", f"Scanăm indicii {indices} pentru target={target}")
    for idx in indices:
        cap = _try_open(idx)
        if cap is not None:
            return cap, idx, f"Camera {idx}"
    return None, -1, "none"

def _camera_thread():
    global _latest_frame, _cam_running, _cam_available

    log("CAM", f"Pornire cameră (target={_cam_target})...")
    cap, cam_idx, cam_name = _open_camera(_cam_target)

    if cap is None:
        log("ERROR", "Nu s-a putut deschide nicio cameră!")
        if _cam_target == "iphone":
            log("ERROR", "Pași de rezolvare iPhone Continuity Camera:")
            log("ERROR", "  1. iPhone și Mac pe același Wi-Fi și iCloud")
            log("ERROR", "  2. Setări iPhone → General → AirPlay & Handoff → Continuity Camera = ON")
            log("ERROR", "  3. iPhone să fie blocat (nu în folosință activă)")
            log("ERROR", "  4. Încearcă să deconectezi/reconectezi iPhone-ul fizic prin cablu USB")
        _cam_running   = False
        _cam_available = False
        return

    _cam_available = True
    log("CAM", f"Cameră activă: [{cam_idx}] {cam_name}")

    while _cam_running:
        ret, frame = cap.read()
        if not ret:
            time.sleep(0.05)
            continue

        if _model_loaded and _model is not None:
            try:
                _run_yolo(frame)
            except Exception as e:
                log("ERROR", f"YOLO inference: {e}")

        badge = "YOLO ON" if _model_loaded else "NO MODEL"
        badge_color = (0, 180, 60) if _model_loaded else (0, 100, 220)
        cv2.putText(frame, badge, (8, 22), cv2.FONT_HERSHEY_SIMPLEX, 0.5, badge_color, 2)

        with _frame_lock:
            _latest_frame = frame

    cap.release()
    _cam_available = False
    log("CAM", "Cameră eliberată.")

def _ensure_camera(target: str = "iphone") -> bool:

    global _cam_thread, _cam_running, _cam_target
    if _cam_running and _cam_target == target:
        return _cam_available
    if _cam_running:
        _stop_camera()
        time.sleep(0.4)
    _cam_target  = target
    _cam_running = True
    _cam_thread  = threading.Thread(target=_camera_thread, daemon=True)
    _cam_thread.start()
    time.sleep(1.5)
    return _cam_available

def _stop_camera():
    global _cam_running, _latest_frame
    _cam_running = False
    _frame_buffer.clear()
    _stable_state.clear()
    with _frame_lock:
        _latest_frame = None

_sse_clients: list[queue.Queue] = []
_sse_lock = threading.Lock()

def push_event(event_type: str, data: dict):
    payload = f"event: {event_type}\ndata: {json.dumps(data)}\n\n"
    with _sse_lock:
        dead = []
        for q in _sse_clients:
            try:
                q.put_nowait(payload)
            except queue.Full:
                dead.append(q)
        for q in dead:
            _sse_clients.remove(q)

@app.route("/events")
def events():
    q: queue.Queue = queue.Queue(maxsize=50)
    with _sse_lock:
        _sse_clients.append(q)
    client_ip = request.remote_addr
    log("SSE", f"Client conectat  ip={client_ip}  total={len(_sse_clients)}")

    def stream():
        try:
            yield "data: connected\n\n"
            while True:
                try:
                    yield q.get(timeout=25)
                except queue.Empty:
                    yield ": keepalive\n\n"
        finally:
            with _sse_lock:
                if q in _sse_clients:
                    _sse_clients.remove(q)
            log("SSE", f"Client deconectat  ip={client_ip}  total={len(_sse_clients)}")

    return Response(stream(), mimetype="text/event-stream",
                    headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

@app.route("/video_feed")
def video_feed():
    def generate():

        _ensure_camera("iphone")
        while True:
            with _frame_lock:
                frame = _latest_frame.copy() if _latest_frame is not None else None
            if frame is None:
                time.sleep(0.05)
                continue
            _, buf = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 75])
            yield b"--frame\r\nContent-Type: image/jpeg\r\n\r\n" + buf.tobytes() + b"\r\n"
            time.sleep(0.04)
    return Response(generate(), mimetype="multipart/x-mixed-replace; boundary=frame")

@app.route("/camera/start", methods=["POST"])
def camera_start():
    data   = request.get_json(silent=True) or {}
    target = data.get("type", "iphone")
    if target not in ("external", "builtin", "iphone"):
        target = "iphone"
    log("CAM", f"Start requested  target={target}")
    ok = _ensure_camera(target)
    return jsonify({"status": "ok", "active": ok, "type": target})

@app.route("/camera/stop", methods=["POST"])
def camera_stop():
    log("CAM", "Stop requested")
    _stop_camera()
    return jsonify({"status": "ok", "active": False})

@app.route("/camera/status")
def camera_status():
    return jsonify({
        "active":       _cam_running and _cam_available,
        "model_loaded": _model_loaded,
        "type":         _cam_target,
    })

@app.route("/api/sensors", methods=["POST"])
def api_update_sensors():
    data = request.get_json(silent=True) or {}
    temperature = data.get("temperature")
    humidity = data.get("humidity")
    door = data.get("door", "unknown")
    sensor_state["temperature"] = temperature
    sensor_state["humidity"] = humidity
    sensor_state["door"] = door
    sensor_state["timestamp"] = time.strftime("%Y-%m-%d %H:%M:%S")
    if temperature is not None:
        sensor_state["alert"] = float(temperature) > TEMP_LIMIT
    else:
        sensor_state["alert"] = False
    if temperature is not None and humidity is not None:
        save_sensor_reading(temperature, humidity, door)
    push_event("sensors", sensor_state)
    return jsonify({"status": "ok", "data": sensor_state})

@app.route("/api/sensors", methods=["GET"])
def api_get_sensors():
    return jsonify(sensor_state)

@app.route("/api/lock", methods=["POST"])
def api_set_lock():
    data = request.get_json(silent=True) or {}
    command = data.get("command", "locked")
    if command not in ["locked", "unlocked"]:
        return jsonify({"status": "error", "message": "invalid command"}), 400
    lock_state["command"] = command
    push_event("lock", lock_state)
    return jsonify({"status": "ok", "command": command})

@app.route("/api/lock", methods=["GET"])
def api_get_lock():
    return jsonify(lock_state)

@app.route("/api/live-detections", methods=["GET"])
def api_live_detections():
    return jsonify({
        "items":     [{"aliment": k, "cantitate": v} for k, v in _stable_state.items()],
        "timestamp": time.strftime("%Y-%m-%d %H:%M:%S"),
    })

SENSITIVE_PRODUCTS = {"lapte", "iaurt", "branza", "carne", "pui"}

@app.route("/", methods=["GET"])
def index():
    return render_template("index.html")

@app.route("/inventar", methods=["GET"])
def inventar():
    return jsonify(get_inventory())

@app.route("/inventar/full", methods=["GET"])
def inventar_full():
    """Full inventory rows including opened_status, opened_at, expiration_date."""
    return jsonify(get_inventory_full())


@app.route("/inventar/<aliment>/opened", methods=["PATCH"])
def inventar_set_opened(aliment):
    """
    Mark a product as opened or unopened.
    opened_at is recorded automatically when marking as opened.
    YOLO cannot determine whether a physical package is open.
    """
    data   = request.get_json(silent=True) or {}
    status = data.get("status", "opened")
    if status not in ("opened", "unopened"):
        return jsonify({"status": "error", "message": "status must be 'opened' or 'unopened'"}), 400
    set_opened_status(aliment, status)
    log("INFO", f"{aliment}  opened_status={status}")
    return jsonify({"status": "ok", "opened_status": status})


@app.route("/inventar/<aliment>/expiration", methods=["PATCH"])
def inventar_set_expiration(aliment):
    """
    Set or clear the expiration date for a product.
    Pass {expiration_date: 'YYYY-MM-DD'} to set, or {expiration_date: null} to clear.
    YOLO cannot read the printed date on a package — user enters it manually.
    """
    data     = request.get_json(silent=True) or {}
    date_str = data.get("expiration_date")
    if date_str:
        set_expiration_date(aliment, date_str)
        log("INFO", f"{aliment}  expiration_date={date_str}")
        return jsonify({"status": "ok", "expiration_date": date_str})
    else:
        clear_expiration_date(aliment)
        log("INFO", f"{aliment}  expiration_date cleared")
        return jsonify({"status": "ok", "expiration_date": None})


@app.route("/recommendations/consume", methods=["GET"])
def recommendations_consume():
    """
    Returns products that should be consumed first, sorted by priority.
    Rule-based logic using: expiration date, opened status, sensitivity,
    and current temperature alert from the sensor.
    """
    from datetime import datetime as dt
    inv        = get_inventory_full()
    temp_alert = bool(sensor_state.get("alert", False))
    result     = []

    for item in inv:
        aliment  = item["aliment"]
        sensitive = aliment in SENSITIVE_PRODUCTS
        exp_date  = item.get("expiration_date")
        opened    = item.get("opened_status") == "opened"
        opened_at = item.get("opened_at")

        food_status = "Fresh"
        priority    = 0
        reason      = ""

        # 1 — Temperature risk (highest urgency for sensitive products)
        if temp_alert and sensitive:
            food_status = "Temperature risk"
            priority    = 4
            reason      = "Temperatura depășește limita sigură — produs sensibil."

        # 2 — Expiration date check
        if exp_date and food_status == "Fresh":
            try:
                exp       = dt.strptime(exp_date, "%Y-%m-%d")
                days_left = (exp.date() - dt.now().date()).days
                if days_left < 0:
                    food_status = "Expired"
                    priority    = 5
                    reason      = f"Termen expirat acum {abs(days_left)} zi(e)."
                elif days_left == 0:
                    food_status = "Consume urgently"
                    priority    = 3
                    reason      = "Termenul de valabilitate expiră astăzi."
                elif days_left <= 1:
                    food_status = "Consume urgently"
                    priority    = 3
                    reason      = f"Expiră în {days_left} zi."
                elif days_left <= 3:
                    food_status = "Consume soon"
                    priority    = 2
                    reason      = f"Expiră în {days_left} zile."
            except ValueError:
                pass

        # 3 — Opened package logic
        if opened and food_status == "Fresh":
            open_hours_limit = {"lapte": 72, "iaurt": 48, "branza": 120, "carne": 24, "pui": 24}
            max_h = open_hours_limit.get(aliment, 96)
            if opened_at:
                try:
                    opened_dt  = dt.strptime(opened_at, "%Y-%m-%d %H:%M:%S")
                    hours_open = (dt.now() - opened_dt).total_seconds() / 3600
                    remaining  = max_h - hours_open
                    if remaining <= 0:
                        food_status = "Consume urgently"
                        priority    = 3
                        reason      = f"Deschis de peste {max_h}h — consumați imediat."
                    elif remaining <= 24:
                        food_status = "Consume urgently"
                        priority    = 3
                        reason      = f"Deschis — mai {round(remaining)}h rămase."
                    elif remaining <= 48:
                        food_status = "Consume soon"
                        priority    = 2
                        reason      = f"Deschis — consumați în {round(remaining)}h."
                except ValueError:
                    pass
            elif sensitive:
                food_status = "Consume soon"
                priority    = 2
                reason      = "Produs sensibil marcat ca deschis."

        if priority >= 2:
            result.append({**item, "food_status": food_status, "reason": reason, "priority": priority})

    result.sort(key=lambda x: -x["priority"])
    return jsonify(result)


@app.route("/inventar/<aliment>/remove", methods=["POST"])
def inventar_remove(aliment):
    prev = get_inventory().get(aliment, 0)
    if prev == 0:
        return jsonify({"status": "not_found"}), 404
    remove_item(aliment)
    current = get_inventory().get(aliment, 0)
    log("DETECT", f"{aliment}  [REMOVE]  qty: {prev} → {current}")
    push_event("detection", {
        "aliment":   aliment,
        "cantitate": current,
        "prev":      prev,
        "timestamp": time.strftime("%Y-%m-%d %H:%M:%S"),
        "nou":       False,
    })
    return jsonify({"status": "ok", "cantitate": current})

@app.route("/istoric", methods=["GET"])
def istoric():
    return jsonify(get_history())

@app.route("/update", methods=["POST"])
def update():
    data    = request.get_json()
    aliment = data.get("aliment")
    if aliment:
        prev    = get_inventory().get(aliment, 0)
        save_detection(aliment)
        current = get_inventory().get(aliment, 0)
        tag     = "NEW" if prev == 0 else "UPDATE"
        log("DETECT", f"{aliment}  [{tag}]  qty: {prev} → {current}  (via /update)")
        push_event("detection", {
            "aliment":   aliment,
            "cantitate": current,
            "prev":      prev,
            "timestamp": time.strftime("%Y-%m-%d %H:%M:%S"),
            "nou":       prev == 0,
        })
    return jsonify({"status": "ok"})

@app.route("/shopping", methods=["GET"])
def shopping_get():
    return jsonify(get_shopping())

@app.route("/shopping", methods=["POST"])
def shopping_add():
    data = request.get_json()
    produs = data.get("produs", "")
    qty    = data.get("cantitate", "")
    add_shopping(produs, qty)
    log("SHOP", f"Added  '{produs}'  qty='{qty}'")
    return jsonify({"status": "ok"})

@app.route("/shopping/<int:item_id>", methods=["PATCH"])
def shopping_toggle(item_id):
    toggle_shopping(item_id)
    log("SHOP", f"Toggled item id={item_id}")
    return jsonify({"status": "ok"})

@app.route("/shopping/<int:item_id>", methods=["DELETE"])
def shopping_delete(item_id):
    delete_shopping(item_id)
    log("SHOP", f"Deleted item id={item_id}")
    return jsonify({"status": "ok"})

RETETE = [
    {"id": 1,  "nume": "Omletă cu brânză",      "ingrediente": ["ou", "branza"],              "timp": "10 min", "dificultate": "Ușor"},
    {"id": 2,  "nume": "Smoothie cu mere",       "ingrediente": ["mar", "lapte"],              "timp": "5 min",  "dificultate": "Ușor"},
    {"id": 3,  "nume": "Supă cremă broccoli",    "ingrediente": ["broccoli", "lapte"],         "timp": "30 min", "dificultate": "Mediu"},
    {"id": 4,  "nume": "Brânză cu mere",         "ingrediente": ["branza", "mar"],             "timp": "5 min",  "dificultate": "Ușor"},
    {"id": 5,  "nume": "Frittata cu broccoli",   "ingrediente": ["ou", "broccoli", "branza"],  "timp": "25 min", "dificultate": "Mediu"},
    {"id": 6,  "nume": "Egg Nog",                "ingrediente": ["lapte", "ou"],               "timp": "10 min", "dificultate": "Ușor"},
    {"id": 7,  "nume": "Plăcintă cu brânză",     "ingrediente": ["branza", "ou"],              "timp": "45 min", "dificultate": "Dificil"},
    {"id": 8,  "nume": "Salată cu lapte",        "ingrediente": ["mar", "lapte"],              "timp": "8 min",  "dificultate": "Ușor"},
    {"id": 9,  "nume": "Banana smoothie",        "ingrediente": ["banana", "lapte"],           "timp": "5 min",  "dificultate": "Ușor"},
    {"id": 10, "nume": "Banana bread",           "ingrediente": ["banana", "ou"],              "timp": "60 min", "dificultate": "Mediu"},
    {"id": 11, "nume": "Banane cu brânză",       "ingrediente": ["banana", "branza"],          "timp": "5 min",  "dificultate": "Ușor"},
    {"id": 12, "nume": "Salată banana-măr",      "ingrediente": ["banana", "mar"],             "timp": "8 min",  "dificultate": "Ușor"},
    {"id": 13, "nume": "Supă de morcovi",        "ingrediente": ["morcov", "lapte"],           "timp": "25 min", "dificultate": "Ușor"},
    {"id": 14, "nume": "Morcovi cu brânză",      "ingrediente": ["morcov", "branza"],          "timp": "10 min", "dificultate": "Ușor"},
    {"id": 15, "nume": "Salată de morcovi",      "ingrediente": ["morcov", "mar"],             "timp": "10 min", "dificultate": "Ușor"},
    {"id": 16, "nume": "Tocăniță de vită",       "ingrediente": ["carne", "morcov"],           "timp": "60 min", "dificultate": "Mediu"},
    {"id": 17, "nume": "Carne cu broccoli",      "ingrediente": ["carne", "broccoli"],         "timp": "30 min", "dificultate": "Mediu"},
    {"id": 18, "nume": "Omletă cu carne",        "ingrediente": ["carne", "ou"],               "timp": "15 min", "dificultate": "Ușor"},
    {"id": 19, "nume": "Friptură cu morcovi",    "ingrediente": ["carne", "morcov", "broccoli"], "timp": "50 min", "dificultate": "Mediu"},
    {"id": 20, "nume": "Supă de vită",           "ingrediente": ["carne", "morcov", "lapte"],  "timp": "90 min", "dificultate": "Dificil"},
    {"id": 21, "nume": "Iaurt cu fructe",        "ingrediente": ["iaurt", "banana"],           "timp": "5 min",  "dificultate": "Ușor"},
    {"id": 22, "nume": "Iaurt cu mere",          "ingrediente": ["iaurt", "mar"],              "timp": "5 min",  "dificultate": "Ușor"},
    {"id": 23, "nume": "Smoothie cu iaurt",      "ingrediente": ["iaurt", "banana", "lapte"],  "timp": "5 min",  "dificultate": "Ușor"},
    {"id": 24, "nume": "Tzatziki",               "ingrediente": ["iaurt", "morcov"],           "timp": "10 min", "dificultate": "Ușor"},
    {"id": 25, "nume": "Piept de pui la grătar", "ingrediente": ["pui"],                       "timp": "20 min", "dificultate": "Ușor"},
    {"id": 26, "nume": "Pui cu broccoli",        "ingrediente": ["pui", "broccoli"],           "timp": "30 min", "dificultate": "Mediu"},
    {"id": 27, "nume": "Supă de pui cu morcovi", "ingrediente": ["pui", "morcov"],             "timp": "45 min", "dificultate": "Mediu"},
    {"id": 28, "nume": "Pui cu iaurt",           "ingrediente": ["pui", "iaurt"],              "timp": "35 min", "dificultate": "Mediu"},
    {"id": 29, "nume": "Pui cu orez și morcovi", "ingrediente": ["pui", "morcov", "broccoli"], "timp": "40 min", "dificultate": "Mediu"},
]

@app.route("/retete", methods=["GET"])
def retete():
    inv       = get_inventory()
    available = {k for k, v in inv.items() if v > 0}
    matched   = [r for r in RETETE if any(i in available for i in r["ingrediente"])]
    return jsonify(matched if matched else RETETE)


def _build_door_segments():
    """Convertește rânduri sensor_readings în segmente consecutive de stare ușă."""
    conn   = sqlite3.connect(DB)
    cursor = conn.cursor()
    cursor.execute("SELECT door, timestamp FROM sensor_readings ORDER BY id ASC")
    rows   = cursor.fetchall()
    conn.close()
    if not rows:
        return []
    segments  = []
    cur_door  = rows[0][0]
    cur_start = rows[0][1]
    for door, ts in rows[1:]:
        if door != cur_door:
            segments.append({"door": cur_door, "start": cur_start, "end": ts})
            cur_door  = door
            cur_start = ts
    segments.append({"door": cur_door, "start": cur_start, "end": rows[-1][1]})
    return segments

@app.route("/api/charts/sensors", methods=["GET"])
def charts_sensors():
    return jsonify(get_sensor_history(200))

@app.route("/api/charts/detections", methods=["GET"])
def charts_detections():
    return jsonify(get_detection_frequency())

@app.route("/api/charts/door", methods=["GET"])
def charts_door():
    return jsonify(_build_door_segments())

@app.route("/admin/db", methods=["GET"])
def admin_db():
    conn = sqlite3.connect(DB)
    inv  = conn.execute("SELECT id, aliment, cantitate FROM inventar ORDER BY aliment").fetchall()
    hist = conn.execute("SELECT id, aliment, actiune, timestamp FROM detectii ORDER BY id DESC LIMIT 100").fetchall()
    shop = conn.execute("SELECT id, produs, cantitate, bifat FROM shopping ORDER BY id").fetchall()
    conn.close()
    return jsonify({
        "inventar": [{"id": r[0], "aliment": r[1], "cantitate": r[2]} for r in inv],
        "detectii": [{"id": r[0], "aliment": r[1], "actiune": r[2], "timestamp": r[3]} for r in hist],
        "shopping": [{"id": r[0], "produs": r[1], "cantitate": r[2], "bifat": bool(r[3])} for r in shop],
    })

@app.route("/admin/db/reset-inventory", methods=["POST"])
def admin_reset_inventory():
    reset_inventory()
    _frame_buffer.clear()
    _stable_state.clear()
    log("INFO", "Inventory reset via admin panel")
    return jsonify({"status": "ok"})

@app.route("/admin/db/clear-history", methods=["POST"])
def admin_clear_history():
    conn = sqlite3.connect(DB)
    conn.execute("DELETE FROM detectii")
    conn.commit()
    conn.close()
    log("INFO", "History cleared via admin panel")
    return jsonify({"status": "ok"})


if __name__ == "__main__":
    init_db()
    migrate_inventar()   # safe: adds new columns if missing, no data loss
    reset_inventory()
    _frame_buffer.clear()
    _stable_state.clear()
    log("INFO", "Inventar golit — frigiderul pornește gol")
    _load_model()

    _ensure_camera("iphone")
    log("INFO", "Server pornit pe http://0.0.0.0:5001")
    print()
    app.run(debug=False, threaded=True, host="0.0.0.0", port=5001)