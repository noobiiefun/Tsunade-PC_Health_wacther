"""FastAPI entrypoint for Tsunade PC Health Watcher."""

from contextlib import asynccontextmanager
from typing import Any

from fastapi import APIRouter, FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import settings
from app.db import check_db_ready, init_db
from app.fleet import fleet_snapshot, ingest


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Initialize SQLite WAL database on startup."""
    init_db()
    yield


app = FastAPI(
    title="Tsunade PC Health Watcher",
    version="0.1.0",
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:5173", "http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

api_v1 = APIRouter(prefix="/api/v1")


@api_v1.get("/info")
def api_info() -> dict[str, str]:
    """Basic API metadata endpoint."""
    return {"service": "tsunade", "version": "0.1.0", "env": settings.env}


@api_v1.post("/ingest")
async def api_ingest(request: Request) -> dict[str, int]:
    """Accept a Katsuyu batch. Offline clients retry the same samples."""
    body: dict[str, Any] = await request.json()
    client_ip = request.client.host if request.client else ""
    ack = ingest(
        hostname=str(body.get("hostname") or ""),
        samples=list(body.get("samples") or []),
        client_ip=client_ip,
    )
    return {"ack_seq": ack}


@api_v1.get("/fleet")
def api_fleet() -> dict[str, Any]:
    """Devices and alerts for the dashboard."""
    return fleet_snapshot()


app.include_router(api_v1)


@app.get("/healthz")
def healthz() -> dict[str, str]:
    """Liveness probe."""
    return {"status": "ok"}


@app.get("/readyz")
def readyz() -> JSONResponse:
    """Readiness probe checking SQLite connectivity."""
    if check_db_ready():
        return JSONResponse({"status": "ready"}, status_code=status.HTTP_200_OK)
    return JSONResponse({"status": "not_ready"}, status_code=status.HTTP_503_SERVICE_UNAVAILABLE)
