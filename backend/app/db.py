"""SQLite WAL connection helper and initial schema bootstrap."""

import sqlite3
from pathlib import Path

from app.config import settings


def get_connection(db_path: str | None = None) -> sqlite3.Connection:
    """Open a SQLite connection configured with WAL mode and safe pragmas."""
    target = Path(db_path or settings.db_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(target), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA synchronous=NORMAL;")
    conn.execute("PRAGMA busy_timeout=5000;")
    conn.execute("PRAGMA foreign_keys=ON;")
    conn.execute("PRAGMA temp_store=MEMORY;")
    return conn


def init_db(db_path: str | None = None) -> None:
    """Create baseline metadata table if it does not exist."""
    conn = get_connection(db_path)
    try:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS schema_meta (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            """
        )
        conn.execute(
            "INSERT OR IGNORE INTO schema_meta (key, value) VALUES ('schema_version', '1');"
        )
        conn.commit()
    finally:
        conn.close()


def check_db_ready(db_path: str | None = None) -> bool:
    """Verify SQLite is reachable and writable."""
    conn = get_connection(db_path)
    try:
        conn.execute("SELECT 1;").fetchone()
        return True
    finally:
        conn.close()
