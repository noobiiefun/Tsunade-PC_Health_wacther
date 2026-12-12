"""Store Katsuyu samples and shape them for the dashboard."""

import socket
import time
import uuid
from typing import Any

from app.db import get_connection

ONLINE_S = 60
STALE_S = 300


def _status(last_seen: int | None, now: int) -> str:
    if last_seen is None:
        return "offline"
    age = now - last_seen
    if age <= ONLINE_S:
        return "online"
    if age <= STALE_S:
        return "stale"
    return "offline"


def _label(last_seen: int | None, now: int) -> str:
    if last_seen is None:
        return "belum pernah"
    age = max(0, now - last_seen)
    if age < 60:
        return f"{age} dtk lalu"
    if age < 3600:
        return f"{age // 60} mnt lalu"
    return f"{age // 3600} jam lalu"


def ingest(hostname: str, samples: list[dict[str, Any]], client_ip: str = "") -> int:
    """Save a batch. Returns the highest sequence the client may drop."""
    if not hostname or not samples:
        return 0
    now = int(time.time())
    latest = max(samples, key=lambda row: int(row.get("ts") or 0))
    conn = get_connection()
    try:
        row = conn.execute(
            "SELECT id FROM devices WHERE hostname = ?", (hostname,)
        ).fetchone()
        device_id = row["id"] if row else str(uuid.uuid4())
        conn.execute(
            """
            INSERT INTO devices (
                id, hostname, os_name, ip, last_seen_at,
                cpu_pct, mem_pct, disk_pct, uptime_s, mem_used_mb, disk_free_gb, proc_count
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(hostname) DO UPDATE SET
                os_name = excluded.os_name,
                ip = CASE WHEN excluded.ip = '' THEN devices.ip ELSE excluded.ip END,
                last_seen_at = excluded.last_seen_at,
                cpu_pct = excluded.cpu_pct,
                mem_pct = excluded.mem_pct,
                disk_pct = excluded.disk_pct,
                uptime_s = excluded.uptime_s,
                mem_used_mb = excluded.mem_used_mb,
                disk_free_gb = excluded.disk_free_gb,
                proc_count = excluded.proc_count
            """,
            (
                device_id,
                hostname,
                str(latest.get("os") or ""),
                client_ip,
                int(latest.get("ts") or now),
                latest.get("cpu_pct"),
                latest.get("mem_pct"),
                latest.get("disk_pct"),
                latest.get("uptime_s"),
                latest.get("mem_used_mb"),
                latest.get("disk_free_gb"),
                latest.get("proc_count"),
            ),
        )
        device_id = conn.execute(
            "SELECT id FROM devices WHERE hostname = ?", (hostname,)
        ).fetchone()["id"]
        for sample in samples:
            conn.execute(
                """
                INSERT OR IGNORE INTO metrics (device_id, ts, cpu_pct, mem_pct, disk_pct)
                VALUES (?, ?, ?, ?, ?)
                """,
                (
                    device_id,
                    int(sample.get("ts") or now),
                    sample.get("cpu_pct"),
                    sample.get("mem_pct"),
                    sample.get("disk_pct"),
                ),
            )
        conn.commit()
    finally:
        conn.close()
    seqs = [int(s["seq"]) for s in samples if s.get("seq") is not None]
    return max(seqs) if seqs else 0


def fleet_snapshot() -> dict[str, Any]:
    """Dashboard payload: devices plus simple disk/offline alerts."""
    now = int(time.time())
    conn = get_connection()
    try:
        devices = conn.execute(
            "SELECT * FROM devices ORDER BY hostname"
        ).fetchall()
        history_rows = conn.execute(
            """
            SELECT device_id, ts, cpu_pct, mem_pct, disk_pct
            FROM metrics
            WHERE ts >= ?
            ORDER BY ts ASC
            """,
            (now - 3600,),
        ).fetchall()
    finally:
        conn.close()

    history: dict[str, list[dict[str, Any]]] = {}
    for row in history_rows:
        history.setdefault(row["device_id"], []).append(
            {
                "time": time.strftime("%H:%M", time.localtime(row["ts"])),
                "cpu": row["cpu_pct"] or 0,
                "ram": row["mem_pct"] or 0,
                "disk": row["disk_pct"] or 0,
            }
        )

    items = []
    alerts = []
    for row in devices:
        status = _status(row["last_seen_at"], now)
        points = history.get(row["id"], [])[-24:]
        uptime = int(row["uptime_s"] or 0)
        items.append(
            {
                "id": row["id"],
                "hostname": row["hostname"],
                "group": row["group_name"],
                "ip": row["ip"] or "—",
                "status": status,
                "cpu": row["cpu_pct"],
                "ram": row["mem_pct"],
                "disk": row["disk_pct"],
                "temp": row["temp_c"],
                "lastSeen": time.strftime("%H:%M", time.localtime(row["last_seen_at"] or now)),
                "lastSeenLabel": _label(row["last_seen_at"], now),
                "history": points,
                "os": row["os_name"] or "Windows",
                "agentVersion": row["agent_version"],
                "specs": f"RAM terpakai {row['mem_used_mb'] or 0} MB",
                "uptime": f"{uptime // 3600} jam",
            }
        )
        if row["disk_pct"] is not None and row["disk_pct"] >= 90:
            alerts.append(
                {
                    "id": f"disk-{row['id']}",
                    "hostname": row["hostname"],
                    "type": "Disk",
                    "message": f"Disk {row['disk_pct']}%",
                    "severity": "critical",
                    "startedAt": _label(row["last_seen_at"], now),
                    "duration": "aktif",
                }
            )
        if status == "offline":
            alerts.append(
                {
                    "id": f"off-{row['id']}",
                    "hostname": row["hostname"],
                    "type": "Offline",
                    "message": "Tidak melapor lebih dari 5 menit",
                    "severity": "warning",
                    "startedAt": _label(row["last_seen_at"], now),
                    "duration": _label(row["last_seen_at"], now),
                }
            )
    return {
        "service": "tsunade",
        "host": socket.gethostname(),
        "devices": items,
        "alerts": alerts,
    }
