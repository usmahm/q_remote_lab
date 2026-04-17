from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from api.rest import router as rest_router
from api.ws_client import router as ws_client_router
from api.ws_node import router as ws_node_router
from auth.router import router as auth_router
from config import settings
from db.database import Base, engine
from proxy.video_proxy import router as video_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Create tables on startup (development convenience).
    # Replace with Alembic migrations before going to production.
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield


app = FastAPI(title="Q Remote Lab", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(ws_node_router)
app.include_router(ws_client_router)
app.include_router(rest_router)
app.include_router(video_router)


@app.get("/api/health")
async def health():
    return {"status": "ok"}
