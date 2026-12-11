"""FastAPI entrypoint for Tsunade PC Health Watcher."""

from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI, status
from fastapi.responses import JSONResponse

from app.config import settings
from app.db import check_db_ready, init_db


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

api_v1 = APIRouter(prefix="/api/v1")


@api_v1.get("/info")
def api_info() -> dict[str, str]:
    """Basic API metadata endpoint."""
    return {"service": "tsunade", "version": "0.1.0", "env": settings.env}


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
