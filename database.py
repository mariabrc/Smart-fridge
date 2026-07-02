import sqlite3
from datetime import datetime

DB = "fridge.db"

def init_db():
    conn = sqlite3.connect(DB)
    cursor = conn.cursor()
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS detectii (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            aliment TEXT NOT NULL,
            actiune TEXT NOT NULL,
            timestamp TEXT NOT NULL
        )
    """)
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS inventar (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            aliment TEXT UNIQUE NOT NULL,
            cantitate INTEGER DEFAULT 0
        )
    """)
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS shopping (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            produs TEXT NOT NULL,
            cantitate TEXT,
            bifat INTEGER DEFAULT 0
        )
    """)
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS sensor_readings (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            temperature REAL,
            humidity    REAL,
            door        TEXT DEFAULT 'unknown',
            timestamp   TEXT NOT NULL
        )
    """)
    conn.commit()
    conn.close()

def reset_inventory():
    """Clear all quantities at startup — fridge starts empty each session."""
    conn = sqlite3.connect(DB)
    cursor = conn.cursor()
    cursor.execute("DELETE FROM inventar")
    conn.commit()
    conn.close()

def save_detection(aliment):
    conn = sqlite3.connect(DB)
    cursor = conn.cursor()
    cursor.execute("INSERT OR IGNORE INTO inventar (aliment, cantitate) VALUES (?, 0)", (aliment,))
    cursor.execute("UPDATE inventar SET cantitate = cantitate + 1 WHERE aliment = ?", (aliment,))
    cursor.execute(
        "INSERT INTO detectii (aliment, actiune, timestamp) VALUES (?, ?, ?)",
        (aliment, "adaugat", datetime.now().strftime("%Y-%m-%d %H:%M:%S"))
    )
    conn.commit()
    conn.close()

def remove_item(aliment: str):
    """Decrement quantity by 1; remove row when it hits 0."""
    conn = sqlite3.connect(DB)
    cursor = conn.cursor()
    cursor.execute("UPDATE inventar SET cantitate = MAX(0, cantitate - 1) WHERE aliment = ?", (aliment,))
    cursor.execute("SELECT cantitate FROM inventar WHERE aliment = ?", (aliment,))
    row = cursor.fetchone()
    if row and row[0] == 0:
        cursor.execute("DELETE FROM inventar WHERE aliment = ?", (aliment,))
    cursor.execute(
        "INSERT INTO detectii (aliment, actiune, timestamp) VALUES (?, ?, ?)",
        (aliment, "eliminat", datetime.now().strftime("%Y-%m-%d %H:%M:%S"))
    )
    conn.commit()
    conn.close()

def get_inventory():
    conn = sqlite3.connect(DB)
    cursor = conn.cursor()
    cursor.execute("SELECT aliment, cantitate FROM inventar WHERE cantitate > 0")
    rows = cursor.fetchall()
    conn.close()
    return {row[0]: row[1] for row in rows}

def get_history():
    conn = sqlite3.connect(DB)
    cursor = conn.cursor()
    cursor.execute("SELECT aliment, actiune, timestamp FROM detectii ORDER BY id DESC LIMIT 50")
    rows = cursor.fetchall()
    conn.close()
    return [{"aliment": r[0], "actiune": r[1], "timestamp": r[2]} for r in rows]

def get_shopping():
    conn = sqlite3.connect(DB)
    cursor = conn.cursor()
    cursor.execute("SELECT id, produs, cantitate, bifat FROM shopping ORDER BY id ASC")
    rows = cursor.fetchall()
    conn.close()
    return [{"id": r[0], "produs": r[1], "cantitate": r[2], "bifat": bool(r[3])} for r in rows]

def add_shopping(produs: str, cantitate: str = ""):
    conn = sqlite3.connect(DB)
    cursor = conn.cursor()
    cursor.execute("INSERT INTO shopping (produs, cantitate) VALUES (?, ?)", (produs, cantitate))
    conn.commit()
    conn.close()

def toggle_shopping(item_id: int):
    conn = sqlite3.connect(DB)
    cursor = conn.cursor()
    cursor.execute("UPDATE shopping SET bifat = 1 - bifat WHERE id = ?", (item_id,))
    conn.commit()
    conn.close()

def delete_shopping(item_id: int):
    conn = sqlite3.connect(DB)
    cursor = conn.cursor()
    cursor.execute("DELETE FROM shopping WHERE id = ?", (item_id,))
    conn.commit()
    conn.close()

def set_item_count(aliment: str, count: int):
    """Set absolute quantity for an item without touching history."""
    conn = sqlite3.connect(DB)
    cursor = conn.cursor()
    if count > 0:
        cursor.execute("INSERT OR IGNORE INTO inventar (aliment, cantitate) VALUES (?, ?)", (aliment, count))
        cursor.execute("UPDATE inventar SET cantitate = ? WHERE aliment = ?", (count, aliment))
    else:
        cursor.execute("DELETE FROM inventar WHERE aliment = ?", (aliment,))
    conn.commit()
    conn.close()

def log_detection_event(aliment: str, actiune: str):
    """Write a single detectii row without touching inventory counts."""
    conn = sqlite3.connect(DB)
    conn.execute(
        "INSERT INTO detectii (aliment, actiune, timestamp) VALUES (?, ?, ?)",
        (aliment, actiune, datetime.now().strftime("%Y-%m-%d %H:%M:%S"))
    )
    conn.commit()
    conn.close()

def save_sensor_reading(temperature, humidity, door: str):
    conn = sqlite3.connect(DB)
    cursor = conn.cursor()
    cursor.execute(
        "INSERT INTO sensor_readings (temperature, humidity, door, timestamp) VALUES (?, ?, ?, ?)",
        (temperature, humidity, door, datetime.now().strftime("%Y-%m-%d %H:%M:%S"))
    )
    conn.commit()
    conn.close()

def get_sensor_history(limit: int = 200):
    conn = sqlite3.connect(DB)
    cursor = conn.cursor()
    cursor.execute(
        "SELECT temperature, humidity, door, timestamp FROM sensor_readings ORDER BY id ASC LIMIT ?",
        (limit,)
    )
    rows = cursor.fetchall()
    conn.close()
    return [{"temperature": r[0], "humidity": r[1], "door": r[2], "timestamp": r[3]} for r in rows]

def get_detection_frequency():
    conn = sqlite3.connect(DB)
    cursor = conn.cursor()
    cursor.execute("""
        SELECT aliment, COUNT(*) AS cnt
        FROM detectii
        WHERE actiune = 'adaugat'
        GROUP BY aliment
        ORDER BY cnt DESC
    """)
    rows = cursor.fetchall()
    conn.close()
    return [{"aliment": r[0], "count": r[1]} for r in rows]

# ── Schema migration ─────────────────────────────────────────────────────��

def migrate_inventar():
    """
    Safe migration: adds columns opened_status, opened_at, expiration_date
    to the inventar table if they do not already exist.
    Uses PRAGMA table_info to inspect the current schema before altering.
    YOLO identifies the product category, but cannot determine whether a
    package has been opened or read the printed expiration date — those are
    entered manually by the user.
    """
    conn = sqlite3.connect(DB)
    cursor = conn.cursor()
    cursor.execute("PRAGMA table_info(inventar)")
    existing = {row[1] for row in cursor.fetchall()}
    if "opened_status" not in existing:
        cursor.execute(
            "ALTER TABLE inventar ADD COLUMN opened_status TEXT DEFAULT 'unopened'"
        )
    if "opened_at" not in existing:
        cursor.execute(
            "ALTER TABLE inventar ADD COLUMN opened_at TEXT NULL"
        )
    if "expiration_date" not in existing:
        cursor.execute(
            "ALTER TABLE inventar ADD COLUMN expiration_date TEXT NULL"
        )
    conn.commit()
    conn.close()


def get_inventory_full() -> list[dict]:
    """
    Returns full inventory rows including opened_status, opened_at and
    expiration_date.  Used by the enhanced inventory endpoint.
    """
    conn = sqlite3.connect(DB)
    cursor = conn.cursor()
    cursor.execute(
        "SELECT aliment, cantitate, opened_status, opened_at, expiration_date "
        "FROM inventar WHERE cantitate > 0"
    )
    rows = cursor.fetchall()
    conn.close()
    return [
        {
            "aliment":         r[0],
            "cantitate":       r[1],
            "opened_status":   r[2] or "unopened",
            "opened_at":       r[3],
            "expiration_date": r[4],
        }
        for r in rows
    ]


def set_opened_status(aliment: str, status: str):
    """
    Mark a product as opened or unopened.
    Records the timestamp when marking as opened so the system can estimate
    remaining safe consumption time.
    YOLO detection cannot determine whether a physical package is open —
    this must be set manually by the user.
    """
    conn = sqlite3.connect(DB)
    cursor = conn.cursor()
    if status == "opened":
        cursor.execute(
            "UPDATE inventar SET opened_status='opened', opened_at=? WHERE aliment=?",
            (datetime.now().strftime("%Y-%m-%d %H:%M:%S"), aliment),
        )
    else:
        cursor.execute(
            "UPDATE inventar SET opened_status='unopened', opened_at=NULL WHERE aliment=?",
            (aliment,),
        )
    conn.commit()
    conn.close()


def set_expiration_date(aliment: str, date_str: str):
    """
    Store the expiration date entered manually by the user (YYYY-MM-DD).
    YOLO cannot read the printed date on the package.
    """
    conn = sqlite3.connect(DB)
    cursor = conn.cursor()
    cursor.execute(
        "UPDATE inventar SET expiration_date=? WHERE aliment=?",
        (date_str, aliment),
    )
    conn.commit()
    conn.close()


def clear_expiration_date(aliment: str):
    """Remove the stored expiration date for a product."""
    conn = sqlite3.connect(DB)
    cursor = conn.cursor()
    cursor.execute(
        "UPDATE inventar SET expiration_date=NULL WHERE aliment=?",
        (aliment,),
    )
    conn.commit()
    conn.close()


# ── Original helpers (unchanged) ───────────────────────────────────────────

def clear_item(aliment: str) -> int:
    """Remove item completely from inventory. Returns previous quantity."""
    conn = sqlite3.connect(DB)
    cursor = conn.cursor()
    cursor.execute("SELECT cantitate FROM inventar WHERE aliment = ?", (aliment,))
    row = cursor.fetchone()
    prev = row[0] if row else 0
    if prev > 0:
        cursor.execute("DELETE FROM inventar WHERE aliment = ?", (aliment,))
        cursor.execute(
            "INSERT INTO detectii (aliment, actiune, timestamp) VALUES (?, ?, ?)",
            (aliment, "eliminat", datetime.now().strftime("%Y-%m-%d %H:%M:%S"))
        )
        conn.commit()
    conn.close()
    return prev
