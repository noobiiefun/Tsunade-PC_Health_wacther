"""Unit tests for Katsuyu collector and local spool.

Jalankan dari folder tests dengan:
    python test_client.py
atau dari folder client dengan:
    python -m pytest
"""

import sys
from pathlib import Path

CLIENT_ROOT = Path(__file__).resolve().parents[1]
if str(CLIENT_ROOT) not in sys.path:
    sys.path.insert(0, str(CLIENT_ROOT))

from app.collector import collect_metrics
from app.spool import LocalSpool


def test_collect_metrics_fields() -> None:
    sample = collect_metrics()
    for key in (
        "ts",
        "cpu_pct",
        "mem_pct",
        "mem_used_mb",
        "disk_pct",
        "disk_free_gb",
        "uptime_s",
        "proc_count",
    ):
        assert key in sample


def test_local_spool_push_and_ack(tmp_path: Path | None = None) -> None:
    folder = tmp_path if tmp_path is not None else Path(__file__).resolve().parent / "_tmp"
    folder.mkdir(parents=True, exist_ok=True)
    db_file = folder / "spool.db"
    spool = LocalSpool(str(db_file))
    try:
        seq1 = spool.push({"ts": 1000, "cpu_pct": 12.5})
        seq2 = spool.push({"ts": 1010, "cpu_pct": 15.0})
        pending = spool.pending()
        assert len(pending) == 2
        assert pending[0]["seq"] == seq1
        spool.ack_up_to(seq1)
        remaining = spool.pending()
        assert len(remaining) == 1
        assert remaining[0]["seq"] == seq2
    finally:
        spool.close()
        if db_file.exists() and tmp_path is None:
            db_file.unlink()


if __name__ == "__main__":
    test_collect_metrics_fields()
    test_local_spool_push_and_ack()
    print("2 passed")
