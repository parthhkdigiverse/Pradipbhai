import asyncio
import logging
from contextlib import asynccontextmanager
from fastapi import FastAPI, Depends, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DBAPIError, InterfaceError, OperationalError, SQLAlchemyError, TimeoutError as SATimeoutError
from app.config import settings
from app.database import init_db, AsyncSessionLocal
from app.sync_state import get_sync_version, bump_sync_version

logger = logging.getLogger(__name__)

# Import API Routers
from app.api.clients import router as clients_router
from app.api.jobs import router as jobs_router
from app.api.invoices import router as invoices_router
from app.api.payroll import router as payroll_router
from app.api.daily_progress import router as daily_progress_router
from app.api.leads import router as leads_router
from app.api.staff import router as staff_router
from app.api.attendance import router as attendance_router
from app.api.leaves import router as leaves_router
from app.api.holidays import router as holidays_router
from app.api.worklogs import router as worklogs_router
from app.api.vendors import router as vendors_router
from app.api.products import router as products_router
from app.api.auth import router as auth_router
from app.api.permissions import router as permissions_router
from app.api.restrictions import router as restrictions_router
from app.api.chat import router as chat_router, ws_router as chat_ws_router
from app.api.field_duties import router as field_duties_router
from app.api.projects import router as projects_router
from app.api.employee_of_month import router as employee_of_month_router
from app.api.settings import router as settings_router

# Lifespan event handler for startup/shutdown
@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        await init_db()
    except Exception as e:
        print(f"⚠️ Database initialization notice: {e}")

    async def _auto_absent_worker():
        from app.api.attendance import sync_auto_absent_records
        while True:
            try:
                async with AsyncSessionLocal() as session:
                    created = await sync_auto_absent_records(session, force=True)
                    if created > 0:
                        bump_sync_version("attendance")
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("Auto-absent periodic sync notice: %s", exc)
            await asyncio.sleep(900)

    async def _inactivity_punchout_worker():
        from app.inactivity import sync_server_inactivity_punch_outs
        await asyncio.sleep(5)
        while True:
            try:
                async with AsyncSessionLocal() as session:
                    await sync_server_inactivity_punch_outs(session)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("Server inactivity punch-out sync notice: %s", exc)
            await asyncio.sleep(60)

    worker_task = asyncio.create_task(_auto_absent_worker())
    inactivity_task = asyncio.create_task(_inactivity_punchout_worker())
    try:
        yield
    finally:
        for task in (worker_task, inactivity_task):
            task.cancel()
        for task in (worker_task, inactivity_task):
            try:
                await task
            except asyncio.CancelledError:
                pass

app = FastAPI(
    title="Alpha Creative CRM/ERP API",
    description="FastAPI Backend for Alpha Creative CRM with MySQL & Real-time Chat",
    version="1.0.0",
    lifespan=lifespan
)

# CORS Configuration - Wildcard (JWT Bearer tokens don't need allow_credentials=True)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(OperationalError)
@app.exception_handler(InterfaceError)
@app.exception_handler(DBAPIError)
@app.exception_handler(SATimeoutError)
async def sqlalchemy_operational_exception_handler(request: Request, exc: SQLAlchemyError):
    """Return structured JSON on transient database connection errors."""
    method = getattr(request, "method", "WS")
    path = getattr(getattr(request, "url", None), "path", "-")
    is_transient_conn = (
        isinstance(exc, (OperationalError, InterfaceError, SATimeoutError))
        or getattr(exc, "connection_invalidated", False)
    )
    if is_transient_conn:
        logger.exception("Database operational/connection error on %s %s: %s", method, path, exc)
        if not hasattr(request, "method"):
            return None
        return JSONResponse(
            status_code=503,
            content={"detail": "Database connection was interrupted. Please try again."},
        )
    logger.exception("Database error on %s %s: %s", method, path, exc)
    if not hasattr(request, "method"):
        return None
    return JSONResponse(
        status_code=500,
        content={"detail": "Database error occurred while processing the request."},
    )


@app.exception_handler(SQLAlchemyError)
async def sqlalchemy_exception_handler(request: Request, exc: SQLAlchemyError):
    """Return structured JSON on unhandled SQLAlchemy errors."""
    method = getattr(request, "method", "WS")
    path = getattr(getattr(request, "url", None), "path", "-")
    logger.exception("Database error on %s %s: %s", method, path, exc)
    if not hasattr(request, "method"):
        return None
    return JSONResponse(
        status_code=500,
        content={"detail": "Database error occurred while processing the request."},
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    """Ensure unexpected server errors return JSON detail instead of plain text."""
    method = getattr(request, "method", "WS")
    path = getattr(getattr(request, "url", None), "path", "-")
    logger.exception("Unhandled error on %s %s: %s", method, path, exc)
    if not hasattr(request, "method"):
        return None
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error. Please try again."},
    )

# In-Memory Sync Version Middleware
# Automatically increments revision in RAM whenever any user creates/updates/deletes data
@app.middleware("http")
async def sync_version_middleware(request: Request, call_next):
    response = await call_next(request)
    if request.method in ("POST", "PUT", "PATCH", "DELETE"):
        if 200 <= response.status_code < 300:
            path = request.url.path
            if path.startswith("/api") and not path.startswith("/api/chat") and not path.startswith("/api/sync"):
                parts = [p for p in path.split("/") if p]
                module = parts[1] if len(parts) > 1 else None
                new_v = bump_sync_version(module)
                try:
                    from app.api.chat import manager
                    await manager.broadcast({"type": "data_sync", "version": new_v, "module": module})
                except Exception:
                    pass
    return response

from app.api.deps import get_current_user

# Include Routers under /api
app.include_router(auth_router, prefix="/api")
app.include_router(clients_router, prefix="/api", dependencies=[Depends(get_current_user)])
app.include_router(jobs_router, prefix="/api", dependencies=[Depends(get_current_user)])
app.include_router(invoices_router, prefix="/api", dependencies=[Depends(get_current_user)])
app.include_router(payroll_router, prefix="/api", dependencies=[Depends(get_current_user)])
app.include_router(daily_progress_router, prefix="/api", dependencies=[Depends(get_current_user)])
app.include_router(leads_router, prefix="/api", dependencies=[Depends(get_current_user)])
app.include_router(staff_router, prefix="/api", dependencies=[Depends(get_current_user)])
app.include_router(attendance_router, prefix="/api", dependencies=[Depends(get_current_user)])
app.include_router(leaves_router, prefix="/api", dependencies=[Depends(get_current_user)])
app.include_router(holidays_router, prefix="/api", dependencies=[Depends(get_current_user)])
app.include_router(worklogs_router, prefix="/api", dependencies=[Depends(get_current_user)])
app.include_router(vendors_router, prefix="/api", dependencies=[Depends(get_current_user)])
app.include_router(products_router, prefix="/api", dependencies=[Depends(get_current_user)])
app.include_router(permissions_router, prefix="/api/permissions", dependencies=[Depends(get_current_user)])
app.include_router(restrictions_router, prefix="/api", dependencies=[Depends(get_current_user)])
app.include_router(chat_router, prefix="/api", dependencies=[Depends(get_current_user)])
app.include_router(chat_ws_router, prefix="/api") # No HTTPBearer auth dependency for WebSocket
app.include_router(field_duties_router, prefix="/api", dependencies=[Depends(get_current_user)])
app.include_router(projects_router, prefix="/api", dependencies=[Depends(get_current_user)])
app.include_router(employee_of_month_router, prefix="/api", dependencies=[Depends(get_current_user)])
app.include_router(settings_router, prefix="/api", dependencies=[Depends(get_current_user)])

@app.get("/api/health")
async def health_check():
    return {
        "status": "online",
        "app": "Alpha Creative CRM/ERP API",
        "database": settings.DB_NAME,
        "host": settings.DB_HOST
    }

@app.get("/api/sync/version")
async def get_sync_status():
    """
    Ultra-lightweight endpoint for client apps to check if data changed.
    Reads strictly from RAM (0 SQL queries, 0 DB connection overhead).
    """
    return get_sync_version()

# -------------------------------------------------------------
# Production Frontend SPA Static Serving (for Electron / Monolith)
# -------------------------------------------------------------
import sys
from pathlib import Path
from fastapi import HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse

def get_frontend_dist() -> Path | None:
    candidates = []
    if getattr(sys, "frozen", False):
        if hasattr(sys, "_MEIPASS"):
            candidates.append(Path(sys._MEIPASS) / "frontend" / "dist")
        candidates.append(Path(sys.executable).resolve().parent / "dist")
        candidates.append(Path(sys.executable).resolve().parent / "frontend" / "dist")
        candidates.append(Path(sys.executable).resolve().parent.parent / "frontend" / "dist")
    else:
        candidates.append(Path(__file__).resolve().parent.parent.parent / "frontend" / "dist")

    for candidate in candidates:
        if candidate.exists() and (candidate / "index.html").exists():
            return candidate
    return None

frontend_dist = get_frontend_dist()

if frontend_dist:
    assets_dir = frontend_dist / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="frontend_assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    async def serve_spa_frontend(full_path: str):
        if full_path.startswith("api") or full_path.startswith("docs") or full_path.startswith("openapi.json"):
            raise HTTPException(status_code=404, detail="Not Found")
        
        target_file = frontend_dist / full_path
        if full_path and target_file.is_file():
            return FileResponse(target_file)
        
        index_file = frontend_dist / "index.html"
        if index_file.is_file():
            return FileResponse(index_file)
        raise HTTPException(status_code=404, detail="Index not found")
