"""Unit tests for Katsuyu collector and local spool."""

from pathlib import Path

from app.collector import collect_metrics
from app.spool import LocalSpool


def test_collect_metrics_fields() -> None:
    sample = collect_metrics()
    for key in ("ts", "cpu_pct", "mem_pct", "mem_used_mb", "disk_pct", "disk_free_gb", "uptime_s", "proc_count"):
        assert key in sample


def test_local_spool_push_and_ack(tmp_path: Path) -> None:
    db_file = tmp_path / "spool.db"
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
