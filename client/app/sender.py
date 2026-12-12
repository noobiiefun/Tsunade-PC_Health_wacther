"""Push unsent spool samples to the Tsunade server."""

from typing import Any

import httpx

from app.config import settings
from app.spool import LocalSpool


def flush_spool(spool: LocalSpool, hostname: str) -> int | None:
    """Send pending samples. Returns the acked sequence, or None if the server is down."""
    batch = spool.pending(limit=50)
    if not batch:
        return None
    body: dict[str, Any] = {
        "hostname": hostname,
        "samples": [{k: v for k, v in row.items()} for row in batch],
    }
    try:
        res = httpx.post(
            f"{settings.server_url.rstrip('/')}/api/v1/ingest",
            json=body,
            timeout=5.0,
        )
        res.raise_for_status()
    except (httpx.HTTPError, OSError):
        return None
    ack = int(res.json().get("ack_seq") or 0)
    if ack:
        spool.ack_up_to(ack)
    return ack
