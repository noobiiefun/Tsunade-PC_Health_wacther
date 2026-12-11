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


def test_api_v1_info() -> None:
    with TestClient(app) as client:
        res = client.get("/api/v1/info")
        assert res.status_code == 200
        data = res.json()
        assert data["service"] == "tsunade"
