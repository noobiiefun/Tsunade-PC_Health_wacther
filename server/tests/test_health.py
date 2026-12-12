"""Smoke tests for Tsunade backend foundation."""

from fastapi.testclient import TestClient

from app.main import app


def test_healthz() -> None:
    with TestClient(app) as client:
        res = client.get("/healthz")
        assert res.status_code == 200
        assert res.json() == {"status": "ok"}


def test_readyz() -> None:
    with TestClient(app) as client:
        res = client.get("/readyz")
        assert res.status_code == 200
        assert res.json() == {"status": "ready"}


def test_ingest_then_fleet() -> None:
    with TestClient(app) as client:
        res = client.post(
            "/api/v1/ingest",
            json={
                "hostname": "PC-UJI",
                "samples": [
                    {
                        "seq": 3,
                        "ts": 1_700_000_000,
                        "cpu_pct": 11.0,
                        "mem_pct": 40.0,
                        "disk_pct": 55.0,
                    }
                ],
            },
        )
        assert res.status_code == 200
        assert res.json()["ack_seq"] == 3
        fleet = client.get("/api/v1/fleet")
        assert fleet.status_code == 200
        names = [d["hostname"] for d in fleet.json()["devices"]]
        assert "PC-UJI" in names


def test_api_v1_info() -> None:
    with TestClient(app) as client:
        res = client.get("/api/v1/info")
        assert res.status_code == 200
        data = res.json()
        assert data["service"] == "tsunade"
