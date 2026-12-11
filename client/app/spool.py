"""Local SQLite spool for offline-resilient metric buffering."""

import json
import sqlite3
from pathlib import Path
from typing import Any

from app.config import settings


class LocalSpool:
    """Persistent local queue for unsent health samples."""

    def __init__(self, db_path: str | None = None) -> None:
        target = Path(db_path or settings.spool_db_path)
        target.parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(str(target), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA journal_mode=WAL;")
        self._conn.execute(
            """
            CREATE TABLE IF NOT EXISTS spool_samples (
                seq INTEGER PRIMARY KEY AUTOINCREMENT,
                ts INTEGER NOT NULL,
                payload TEXT NOT NULL,
                acked INTEGER NOT NULL DEFAULT 0
            );
            """
        )
        self._conn.commit()

    def push(self, sample: dict[str, Any]) -> int:
        """Store one sample and return its local sequence number."""
        cur = self._conn.execute(
            "INSERT INTO spool_samples (ts, payload) VALUES (?, ?)",
            (int(sample["ts"]), json.dumps(sample)),
        )
        self._conn.commit()
        return int(cur.lastrowid)

    def pending(self, limit: int = 100) -> list[dict[str, Any]]:
        """Return unacknowledged samples ordered by sequence."""
        rows = self._conn.execute(
            "SELECT seq, payload FROM spool_samples WHERE acked = 0 ORDER BY seq ASC LIMIT ?",
            (limit,),
        ).fetchall()
        return [{"seq": row["seq"], **json.loads(row["payload"])} for row in rows]

    def ack_up_to(self, seq: int) -> None:
        """Mark samples up to seq as acknowledged and prune them."""
        self._conn.execute("DELETE FROM spool_samples WHERE seq <= ?", (seq,))
        self._conn.commit()

    def close(self) -> None:
        self._conn.close()
