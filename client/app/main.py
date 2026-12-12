"""Entrypoint for Katsuyu background agent + system tray."""

import argparse
import socket
import threading
import time

from app.collector import collect_metrics
from app.config import settings
from app.sender import flush_spool
from app.spool import LocalSpool
from app.tray import run_tray


def main() -> None:
    parser = argparse.ArgumentParser(description="Katsuyu PC Health Agent")
    parser.add_argument("--headless", action="store_true", help="Run without tray icon")
    args = parser.parse_args()

    spool = LocalSpool()
    stop_event = threading.Event()
    paused = {"value": False}
    last_sample: dict[str, str] = {"text": "Katsuyu: starting..."}

    def worker() -> None:
        while not stop_event.is_set():
            if not paused["value"]:
                sample = collect_metrics()
                spool.push(sample)
                flush_spool(spool, socket.gethostname())
                last_sample["text"] = (
                    f"CPU {sample['cpu_pct']}% | RAM {sample['mem_pct']}% | Disk {sample['disk_pct']}%"
                )
            stop_event.wait(settings.sample_interval_s)

    thread = threading.Thread(target=worker, daemon=True)
    thread.start()

    if args.headless:
        try:
            while not stop_event.is_set():
                time.sleep(1)
        except KeyboardInterrupt:
            stop_event.set()
            spool.close()
        return

    def toggle_pause() -> bool:
        paused["value"] = not paused["value"]
        return paused["value"]

    def on_exit() -> None:
        stop_event.set()
        spool.close()

    run_tray(
        get_status_text=lambda: last_sample["text"],
        on_toggle_pause=toggle_pause,
        on_exit=on_exit,
    )


if __name__ == "__main__":
    main()
