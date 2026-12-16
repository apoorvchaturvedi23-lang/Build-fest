import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from .config import get_settings
from .database import Base, SessionLocal, engine
from .routers import analytics, auth, inspections, locations, risk, system, tasks, verification, weather
from .services.seed import seed_database_if_empty

settings = get_settings()

# Simple sliding-window rate limiter per client IP (600 requests / 60s for SPA multi-widget views)
_rate_buckets: dict[str, deque] = defaultdict(deque)
RATE_LIMIT_MAX = 600
RATE_LIMIT_WINDOW_S = 60.0


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings.upload_path.mkdir(parents=True, exist_ok=True)
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        if settings.DEMO_MODE:
            seed_database_if_empty(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    description="Urban Drainage Intelligence, Maintenance Prioritisation, and Intervention Verification API",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def rate_limit_middleware(request: Request, call_next):
    if request.url.path.startswith("/uploads") or request.url.path == "/api/health":
        return await call_next(request)
    client_ip = request.client.host if request.client else "unknown"
    now = time.time()
    q = _rate_buckets[client_ip]
    while q and (now - q[0]) > RATE_LIMIT_WINDOW_S:
        q.popleft()
    if len(q) >= RATE_LIMIT_MAX:
        return JSONResponse(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            content={"detail": "Rate limit exceeded. Please wait briefly before retrying."},
        )
    q.append(now)
    return await call_next(request)


# Mount local object-storage boundary for uploaded drainage images
app.mount("/uploads", StaticFiles(directory=str(settings.upload_path)), name="uploads")

# Register API routers (both /api/* and root paths for compatibility with spec endpoints)
for r in (
    auth.router,
    locations.router,
    inspections.router,
    risk.router,
    weather.router,
    tasks.router,
    verification.router,
    analytics.router,
    system.router,
):
    app.include_router(r, prefix="/api")
    app.include_router(r)
