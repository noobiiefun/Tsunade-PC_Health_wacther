"""System health metrics collector for Katsuyu."""

import sys
import time
from typing import Any

import psutil


def collect_metrics() -> dict[str, Any]:
    """Sample current PC health metrics in UTC epoch seconds."""
    mem = psutil.virtual_memory()
    disk_root = "C:\\" if sys.platform == "win32" else "/"
    disk = psutil.disk_usage(disk_root)
    boot_time = psutil.boot_time()
    now = int(time.time())

    return {
        "ts": now,
        "cpu_pct": round(psutil.cpu_percent(interval=0.1), 1),
        "mem_pct": round(mem.percent, 1),
        "mem_used_mb": int(mem.used / (1024 * 1024)),
        "disk_pct": round(disk.percent, 1),
        "disk_free_gb": round(disk.free / (1024 * 1024 * 1024), 2),
        "uptime_s": max(0, now - int(boot_time)),
        "proc_count": len(psutil.pids()),
    }
