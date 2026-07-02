"""
Frigider — Script antrenament YOLO (8 clase)
  branza · broccoli · mar · ou · lapte · banana · carne · morcov
"""

import time
import os
import shutil
from ultralytics import YOLO

_TRAINED_CANDIDATES = [
    "runs/detect/freshai_v2/weights/best.pt",
    "runs/detect/runs/detect/freshai_v2/weights/best.pt",
]
BASE_MODEL  = next((p for p in _TRAINED_CANDIDATES if os.path.exists(p)), "yolov8n.pt")
DATA        = "data.yaml"
EPOCHS      = 40
IMG_SIZE    = 416
OUTPUT_NAME = "freshai_v2"

CLASSES = ["branza", "broccoli", "mar", "ou", "lapte", "banana", "carne", "morcov", "iaurt", "pui"]

R   = "\033[0m"
B   = "\033[1m"
DIM = "\033[2m"
G   = "\033[92m"
Y   = "\033[93m"
C   = "\033[96m"
RD  = "\033[91m"

def bar(current, total, width=32):
    filled = int(width * current / max(total, 1))
    return G + "█" * filled + DIM + "░" * (width - filled) + R

def fmt_time(seconds):
    seconds = int(seconds)
    h, rem  = divmod(seconds, 3600)
    m, s    = divmod(rem, 60)
    return f"{h:02d}:{m:02d}:{s:02d}" if h else f"{m:02d}:{s:02d}"

def trend(current, previous):
    if previous is None or current is None:
        return ""
    if current < previous: return G + " ↓" + R
    if current > previous: return RD + " ↑" + R
    return ""

EMPTY = "  —  "

state = {
    "start_time":    None,
    "epoch_start":   None,
    "epoch":         0,
    "box_loss":      None,
    "cls_loss":      None,
    "map50":         None,
    "prev_box":      None,
    "prev_cls":      None,
    "prev_map":      None,
    "epoch_log":     [],     # (epoch, box, cls, map50, duration_s)
    "lines_written": 0,
}

LIVE_LINES = 17

def _clear_live():
    if state["lines_written"] > 0:
        print(f"\033[{state['lines_written']}A\033[J", end="", flush=True)

def _render():
    now     = time.time()
    elapsed = now - (state["start_time"] or now)
    epoch   = state["epoch"]

    if state["epoch_log"]:
        avg_ep    = sum(r[4] for r in state["epoch_log"]) / len(state["epoch_log"])
        remaining = avg_ep * (EPOCHS - epoch)
        eta       = "~" + fmt_time(remaining)
    else:
        eta = "calculez..."

    pct  = f"{epoch / EPOCHS * 100:.0f}%"
    box  = f"{state['box_loss']:.3f}" if state["box_loss"] is not None else EMPTY
    cls  = f"{state['cls_loss']:.3f}" if state["cls_loss"] is not None else EMPTY
    mp50 = f"{state['map50']:.3f}"    if state["map50"]    is not None else EMPTY

    lines = [
        "",
        f"  {bar(epoch, EPOCHS)}  Epoch {C}{B}{epoch:>2}{R} / {EPOCHS}   ({pct})",
        f"  ⏱  Elapsed    {Y}{fmt_time(elapsed)}{R}",
        f"  ⏳  ETA        {Y}{eta}{R}",
        "",
        f"  📦  box_loss   {B}{box}{R}{trend(state['box_loss'], state['prev_box'])}",
        f"  🏷  cls_loss   {B}{cls}{R}{trend(state['cls_loss'], state['prev_cls'])}",
        f"  🎯  mAP50      {B}{mp50}{R}{trend(state['map50'],    state['prev_map'])}",
        "",
        f"  {DIM}{'─' * 62}{R}",
        f"  {DIM}{'Epoch':>7}  {'box':>7}  {'cls':>7}  {'mAP50':>7}  {'timp':>8}{R}",
    ]

    for ep, b, c, m, dur in reversed(state["epoch_log"][-5:]):
        m_str = f"{m:.3f}" if m is not None else "   —   "
        lines.append(
            f"  {DIM}{ep:>7}{R}  {b:>7.3f}  {c:>7.3f}  {m_str:>7}  {fmt_time(dur):>8}"
        )

    while len(lines) < LIVE_LINES:
        lines.append("")

    print("\n".join(lines[:LIVE_LINES]) + "\n", end="", flush=True)
    state["lines_written"] = LIVE_LINES

def on_train_start(_):
    state["start_time"] = time.time()
    w = shutil.get_terminal_size((90, 20)).columns

    print()
    print(C + B + "╔" + "═" * (w - 2) + "╗" + R)
    t1 = "  Frigider — Antrenament YOLO  "
    t2 = " · ".join(CLASSES)
    title = t1 + "(" + t2 + ")  "
    pad = max(0, w - 2 - len(title))
    print(C + B + "║" + R + title + " " * pad + C + B + "║" + R)
    print(C + B + "╚" + "═" * (w - 2) + "╝" + R)
    print()
    is_resume = BASE_MODEL != "yolov8n.pt"
    model_note = "continuare din modelul antrenat anterior" if is_resume else "backbone îngheţat — cunoştinţele COCO sunt păstrate"
    print(f"  {DIM}Model   :{R}  {B}{BASE_MODEL}{R}  ({model_note})")
    print(f"  {DIM}Dataset :{R}  dataset_final  "
          f"({G}toate cele 8 clase{R})")
    print(f"  {DIM}Config  :{R}  {EPOCHS} epoci  |  img {IMG_SIZE}×{IMG_SIZE}  |  freeze=10")
    print()
    print(f"  {DIM}{'─' * 62}{R}")
    print()
    _render()

def on_epoch_start(_):
    state["epoch_start"] = time.time()

def on_train_epoch_end(trainer):
    epoch = trainer.epoch + 1
    state["epoch"] = epoch

    metrics = trainer.label_loss_items(trainer.tloss, prefix="train")
    box = float(metrics.get("train/box_loss") or 0)
    cls = float(metrics.get("train/cls_loss") or 0)

    state["prev_box"] = state["box_loss"]
    state["prev_cls"] = state["cls_loss"]
    state["box_loss"] = box
    state["cls_loss"] = cls

    dur = time.time() - (state["epoch_start"] or time.time())
    state["epoch_log"].append((epoch, box, cls, state["map50"], dur))

    _clear_live()
    _render()

def on_val_end(validator):
    try:
        mp50 = float(validator.metrics.box.map50)
        state["prev_map"] = state["map50"]
        state["map50"]    = mp50
        _clear_live()
        _render()
    except Exception:
        pass

def on_train_end(_):
    elapsed = time.time() - (state["start_time"] or time.time())
    _clear_live()
    _render()

    w = shutil.get_terminal_size((90, 20)).columns
    print()
    print(G + B + "╔" + "═" * (w - 2) + "╗" + R)

    done = f"  ✅  Antrenament complet în {fmt_time(elapsed)}  "
    pad  = max(0, w - 2 - len(done))
    print(G + B + "║" + R + done + " " * pad + G + B + "║" + R)

    candidates = [
        f"runs/detect/{OUTPUT_NAME}/weights/best.pt",
        f"runs/detect/runs/detect/{OUTPUT_NAME}/weights/best.pt",
    ]
    saved = next((p for p in candidates if os.path.exists(p)), None)
    info = f"  📁  {saved}  " if saved else "  ⚠️  Caută best.pt în runs/detect/  "
    pad  = max(0, w - 2 - len(info))
    print(G + B + "║" + R + info + " " * pad + G + B + "║" + R)

    note = "  ℹ️   Repornește python app.py ca să încarce modelul nou  "
    pad  = max(0, w - 2 - len(note))
    print(G + B + "║" + R + note + " " * pad + G + B + "║" + R)
    print(G + B + "╚" + "═" * (w - 2) + "╝" + R)
    print()

if __name__ == "__main__":
    model = YOLO(BASE_MODEL)

    model.add_callback("on_train_start",      on_train_start)
    model.add_callback("on_train_epoch_start", on_epoch_start)
    model.add_callback("on_train_epoch_end",   on_train_epoch_end)
    model.add_callback("on_val_end",           on_val_end)
    model.add_callback("on_train_end",         on_train_end)

    model.train(
        data     = DATA,
        epochs   = EPOCHS,
        imgsz    = IMG_SIZE,
        name     = OUTPUT_NAME,
        exist_ok = True,
        verbose  = False,
        plots    = False,
        freeze   = 10,
    )
