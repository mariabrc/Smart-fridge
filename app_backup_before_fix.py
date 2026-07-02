from flask import Flask, render_template, jsonify, request, Response
from flask_cors import CORS
import json
import queue
import threading
import time
import cv2
import os
import sqlite3
import subprocess
from database import (init_db, reset_inventory, save_detection, remove_item,
                       get_inventory, get_history, clear_item,
                       get_shopping, add_shopping, toggle_shopping, delete_shopping)

DB = "fridge.db"

app = Flask(__name__)
CORS(app, resources={r"/*": {"origins": "*"}})
# ── IoT state: DHT22, MC38, SG90 ───────────────────────────────────────────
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
# ── Terminal logger ────────────────────────────────────────────────────────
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

# ── YOLO model ─────────────────────────────────────────────────────────────
_model = None
_model_loaded = False

# Prefer the 6-class retrained model; fall back to original 5-class model
_MODEL_CANDIDATES = [
    "runs/detect/freshai_v2/weights/best.pt",              # retrained 6-class (train.py output)
    "runs/detect/runs/detect/freshai_v2/weights/best.pt",  # nested path from earlier run
    "runs/detect/train/weights/best.pt",                   # original 5-class fallback
]

def _load_model():
    global _model, _model_loaded
    path = next((p for p in _MODEL_CANDIDATES if os.path.exists(p)), None)
    if path is None:
        log("WARN", "No YOLO model found — streaming without detection")
        return
    try:
        from ultralytics import YOLO
        _model = YOLO(path)
        _model_loaded = True
        log("INFO", f"YOLO model loaded: {path}  classes={list(_model.names.values())}")
    except Exception as e:
        log("ERROR", f"Failed to load YOLO model: {e}")

# ── Camera ─────────────────────────────────────────────────────────────────
_latest_frame = None
_frame_lock = threading.Lock()
_cam_thread    = None
_cam_running   = False
_cam_available = False
_cam_target    = "external"   # "external" | "builtin"

DETECTION_COOLDOWN = 4   # seconds between presence checks per item
ABSENCE_TIMEOUT    = 4   # seconds without detection before item is removed

_last_saved:    dict[str, float] = {}
_last_detected: dict[str, float] = {}

def _draw_box(frame, label: str, conf: float, x1: int, y1: int, x2: int, y2: int):
    cv2.rectangle(frame, (x1, y1), (x2, y2), (0, 220, 80), 2)
    text = f"{label} {conf:.0%}"
    (tw, th), _ = cv2.getTextSize(text, cv2.FONT_HERSHEY_SIMPLEX, 0.55, 1)
    cv2.rectangle(frame, (x1, y1 - th - 10), (x1 + tw + 6, y1), (0, 220, 80), -1)
    cv2.putText(frame, text, (x1 + 3, y1 - 4), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (10, 10, 10), 1)

def _save_if_due(aliment: str):
    now = time.time()
    if now - _last_saved.get(aliment, 0) < DETECTION_COOLDOWN:
        return
    _last_saved[aliment] = now
    prev = get_inventory().get(aliment, 0)
    if prev > 0:
        return  # already in inventory — only add once per detection session
    save_detection(aliment)
    current = get_inventory().get(aliment, 0)
    log("DETECT", f"{aliment}  [NEW]  qty: 0 → {current}")
    push_event("detection", {
        "aliment":   aliment,
        "cantitate": current,
        "prev":      0,
        "timestamp": time.strftime("%Y-%m-%d %H:%M:%S"),
        "nou":       True,
    })

def _check_absences():
    now = time.time()
    for aliment in list(_last_detected.keys()):
        if now - _last_detected[aliment] > ABSENCE_TIMEOUT:
            prev = clear_item(aliment)
            del _last_detected[aliment]
            if prev > 0:
                log("DETECT", f"{aliment}  [ABSENT]  removed after {ABSENCE_TIMEOUT}s unseen  prev qty:{prev}")
                push_event("removed", {
                    "aliment":   aliment,
                    "cantitate": 0,
                    "prev":      prev,
                    "timestamp": time.strftime("%Y-%m-%d %H:%M:%S"),
                })

def _run_yolo(frame):
    now     = time.time()
    results = _model(frame, conf=0.4, verbose=False)
    detected: set[str] = set()
    for r in results:
        for box in r.boxes:
            label = _model.names[int(box.cls[0])]
            conf  = float(box.conf[0])
            x1, y1, x2, y2 = map(int, box.xyxy[0])
            detected.add(label)
            _draw_box(frame, label, conf, x1, y1, x2, y2)
    for aliment in detected:
        _last_detected[aliment] = now
        _save_if_due(aliment)
    _check_absences()

# Keywords to detect and exclude iPhone/iPad Continuity Camera
_IPHONE_KW  = ("iphone", "ipad", "continuity")
# Keywords to detect built-in cameras (lower priority than external)
_BUILTIN_KW = ("facetime", "built-in", "builtin")

def _get_camera_names() -> dict[int, str]:
    """Query AVFoundation via macOS system Python (which always has pyobjc)."""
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
        # Log stderr to help diagnose if the query produced no output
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
    cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
    return cap

def _pick_from_eligible(eligible: dict[int, str]) -> tuple[cv2.VideoCapture, int, str] | tuple[None, int, str]:
    for idx, name in sorted(eligible.items()):
        cap = _try_open(idx)
        if cap is not None:
            return cap, idx, name
    return None, -1, "none"

def _eligible_for_target(names: dict[int, str], target: str) -> dict[int, str]:
    if target == "builtin":
        return {i: n for i, n in names.items() if _is_builtin(n) and not _is_iphone(n)}
    return {i: n for i, n in names.items() if not _is_builtin(n) and not _is_iphone(n)}

def _fallback_camera(target: str) -> tuple[cv2.VideoCapture, int, str] | tuple[None, int, str]:
    """Brute-force scan when AVFoundation names are unavailable.
    Built-in is almost always index 0 on macOS; external starts from 1."""
    indices = [0] if target == "builtin" else list(range(1, 10))
    log("WARN", f"AVFoundation unavailable — scanning indices {indices[0]}–{indices[-1]} for target={target}")
    for idx in indices:
        cap = _try_open(idx)
        if cap is not None:
            log("CAM", f"  Fallback: opened index {idx}")
            return cap, idx, f"Camera {idx}"
    return None, -1, "none"

def _open_camera(target: str) -> tuple[cv2.VideoCapture, int, str] | tuple[None, int, str]:
    """Open the camera matching target ('external' or 'builtin').
    iPhone/iPad Continuity Camera is always excluded."""
    names = _get_camera_names()
    if names:
        for idx, name in sorted(names.items()):
            tag = " [SKIP — iPhone]" if _is_iphone(name) else ""
            log("CAM", f"  [{idx}] {name}{tag}")
        eligible = _eligible_for_target(names, target)
        log("CAM", f"  Eligible for '{target}': {dict(eligible)}")
        cap, idx, name = _pick_from_eligible(eligible)
        if cap is not None:
            return cap, idx, name
        log("WARN", "AVFoundation indices failed to open — index mapping may differ from OpenCV")
    return _fallback_camera(target)

def _camera_thread():
    global _latest_frame, _cam_running, _cam_available

    log("CAM", f"Scanning cameras (target={_cam_target})...")
    cap, cam_idx, cam_name = _open_camera(_cam_target)
    if cap is None:
        log("ERROR", "No camera found")
        _cam_running   = False
        _cam_available = False
        return

    _cam_available = True
    log("CAM", f"Using: [{cam_idx}] {cam_name}  640×480")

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
    log("CAM", "Camera released")

def _ensure_camera(target: str = "external") -> bool:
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
    time.sleep(0.5)
    return _cam_available

def _stop_camera():
    global _cam_running, _latest_frame
    _cam_running = False
    _last_detected.clear()
    with _frame_lock:
        _latest_frame = None

# ── SSE ────────────────────────────────────────────────────────────────────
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
    log("SSE", f"Client connected  ip={client_ip}  total={len(_sse_clients)}")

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
            log("SSE", f"Client disconnected  ip={client_ip}  total={len(_sse_clients)}")

    return Response(stream(), mimetype="text/event-stream",
                    headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

# ── Video feed ─────────────────────────────────────────────────────────────
@app.route("/video_feed")
def video_feed():
    def generate():
        _ensure_camera()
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
    target = data.get("type", "external")
    if target not in ("external", "builtin"):
        target = "external"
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
# ── IoT: sensors and lock control ──────────────────────────────────────────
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
# ── Inventory / history ────────────────────────────────────────────────────
@app.route("/", methods=["GET"])
def index():
    return render_template("index.html")

@app.route("/inventar", methods=["GET"])
def inventar():
    return jsonify(get_inventory())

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

# ── Shopping ───────────────────────────────────────────────────────────────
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

# ── Recipes ────────────────────────────────────────────────────────────────
RETETE = [
    {"id": 1,  "nume": "Omletă cu brânză",      "ingrediente": ["ou", "branza"],              "timp": "10 min", "dificultate": "Ușor"},
    {"id": 2,  "nume": "Smoothie cu mere",       "ingrediente": ["mar", "lapte"],              "timp": "5 min",  "dificultate": "Ușor"},
    {"id": 3,  "nume": "Supă cremă broccoli",    "ingrediente": ["broccoli", "lapte"],         "timp": "30 min", "dificultate": "Mediu"},
    {"id": 4,  "nume": "Brânză cu mere",         "ingrediente": ["branza", "mar"],             "timp": "5 min",  "dificultate": "Ușor"},
    {"id": 5,  "nume": "Frittata cu broccoli",   "ingrediente": ["ou", "broccoli", "branza"],  "timp": "25 min", "dificultate": "Mediu"},
    {"id": 6,  "nume": "Egg Nog",                "ingrediente": ["lapte", "ou"],               "timp": "10 min", "dificultate": "Ușor"},
    {"id": 7,  "nume": "Plăcintă cu brânză",     "ingrediente": ["branza", "ou"],              "timp": "45 min", "dificultate": "Dificil"},
    {"id": 8,  "nume": "Salată cu lapte",        "ingrediente": ["mar", "lapte"],              "timp": "8 min",  "dificultate": "Ușor"},
    {"id": 9,  "nume": "Banana smoothie",        "ingrediente": ["banana", "lapte"],                    "timp": "5 min",  "dificultate": "Ușor"},
    {"id": 10, "nume": "Banana bread",           "ingrediente": ["banana", "ou"],                       "timp": "60 min", "dificultate": "Mediu"},
    {"id": 11, "nume": "Banane cu brânză",       "ingrediente": ["banana", "branza"],                   "timp": "5 min",  "dificultate": "Ușor"},
    {"id": 12, "nume": "Salată banana-măr",      "ingrediente": ["banana", "mar"],                      "timp": "8 min",  "dificultate": "Ușor"},
    {"id": 13, "nume": "Supă de morcovi",        "ingrediente": ["morcov", "lapte"],                    "timp": "25 min", "dificultate": "Ușor"},
    {"id": 14, "nume": "Morcovi cu brânză",      "ingrediente": ["morcov", "branza"],                   "timp": "10 min", "dificultate": "Ușor"},
    {"id": 15, "nume": "Salată de morcovi",      "ingrediente": ["morcov", "mar"],                      "timp": "10 min", "dificultate": "Ușor"},
    {"id": 16, "nume": "Tocăniță de vită",       "ingrediente": ["carne", "morcov"],                    "timp": "60 min", "dificultate": "Mediu"},
    {"id": 17, "nume": "Carne cu broccoli",      "ingrediente": ["carne", "broccoli"],                  "timp": "30 min", "dificultate": "Mediu"},
    {"id": 18, "nume": "Omletă cu carne",        "ingrediente": ["carne", "ou"],                        "timp": "15 min", "dificultate": "Ușor"},
    {"id": 19, "nume": "Friptură cu morcovi",    "ingrediente": ["carne", "morcov", "broccoli"],        "timp": "50 min", "dificultate": "Mediu"},
    {"id": 20, "nume": "Supă de vită",           "ingrediente": ["carne", "morcov", "lapte"],           "timp": "90 min", "dificultate": "Dificil"},
    {"id": 21, "nume": "Iaurt cu fructe",        "ingrediente": ["iaurt", "banana"],                    "timp": "5 min",  "dificultate": "Ușor"},
    {"id": 22, "nume": "Iaurt cu mere",          "ingrediente": ["iaurt", "mar"],                       "timp": "5 min",  "dificultate": "Ușor"},
    {"id": 23, "nume": "Smoothie cu iaurt",      "ingrediente": ["iaurt", "banana", "lapte"],           "timp": "5 min",  "dificultate": "Ușor"},
    {"id": 24, "nume": "Tzatziki",               "ingrediente": ["iaurt", "morcov"],                    "timp": "10 min", "dificultate": "Ușor"},
    {"id": 25, "nume": "Piept de pui la grătar", "ingrediente": ["pui"],                                "timp": "20 min", "dificultate": "Ușor"},
    {"id": 26, "nume": "Pui cu broccoli",        "ingrediente": ["pui", "broccoli"],                    "timp": "30 min", "dificultate": "Mediu"},
    {"id": 27, "nume": "Supă de pui cu morcovi", "ingrediente": ["pui", "morcov"],                      "timp": "45 min", "dificultate": "Mediu"},
    {"id": 28, "nume": "Pui cu iaurt",           "ingrediente": ["pui", "iaurt"],                       "timp": "35 min", "dificultate": "Mediu"},
    {"id": 29, "nume": "Pui cu orez și morcovi", "ingrediente": ["pui", "morcov", "broccoli"],          "timp": "40 min", "dificultate": "Mediu"},
]

@app.route("/retete", methods=["GET"])
def retete():
    inv       = get_inventory()
    available = {k for k, v in inv.items() if v > 0}
    matched   = [r for r in RETETE if any(i in available for i in r["ingrediente"])]
    return jsonify(matched if matched else RETETE)

# ── Admin / DB viewer ─────────────────────────────────────────────────────────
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
    _last_saved.clear()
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
@app.route("/api/sensors", methods=["GET"])
def api_get_sensors():
    return jsonify(sensor_state)
if __name__ == "__main__":
    init_db()
    reset_inventory()
    _last_saved.clear()
    _last_detected.clear()
    log("INFO", "Inventory cleared — fridge starts empty")
    _load_model()
    _ensure_camera()
    log("INFO", "FreshAI starting on http://0.0.0.0:5001")
    print()
    app.run(debug=False, threaded=True, host="0.0.0.0", port=5001)
