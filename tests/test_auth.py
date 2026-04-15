"""
Phase 1 — Authentication tests.

Requires a running PostgreSQL instance. Set TEST_DATABASE_URL to point at a
dedicated test database (it will be created/dropped by the fixture):

    TEST_DATABASE_URL=postgresql+asyncpg://postgres:password@localhost:5432/q_remote_lab_test

If TEST_DATABASE_URL is not set, the tests fall back to appending '_test' to
whatever DATABASE_URL is configured in server/.env.
"""

import os

# Override env before any server module is imported so Settings picks them up.
_db_url = os.environ.get(
    "TEST_DATABASE_URL",
    os.environ.get("DATABASE_URL", "").replace("/q_remote_lab", "/q_remote_lab_test"),
)
os.environ["DATABASE_URL"] = _db_url
os.environ["DB_USE_SSL"] = "false"
os.environ["JWT_SECRET"] = "test-secret-do-not-use-in-production"

from datetime import datetime, timedelta, timezone  # noqa: E402

import pytest
import pytest_asyncio  # noqa: E402
from httpx import ASGITransport, AsyncClient  # noqa: E402
from jose import jwt  # noqa: E402

from server.db.database import Base, engine  # noqa: E402
from server.main import app  # noqa: E402


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

@pytest_asyncio.fixture(scope="session")
async def client():
    """Create tables, yield an AsyncClient wired to the ASGI app, then drop tables."""
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as c:
        yield c

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)


@pytest.fixture(scope="session")
def user_payload():
    return {"name": "Test User", "email": "test@example.com", "password": "secret123"}


# ---------------------------------------------------------------------------
# Registration
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_register_success(client, user_payload):
    resp = await client.post("/api/auth/register", json=user_payload)
    assert resp.status_code == 201
    data = resp.json()
    assert data["email"] == user_payload["email"]
    assert data["name"] == user_payload["name"]
    assert "id" in data
    assert "password" not in data


@pytest.mark.asyncio
async def test_register_duplicate_email(client, user_payload):
    resp = await client.post("/api/auth/register", json=user_payload)
    assert resp.status_code == 400
    assert "already registered" in resp.json()["detail"]


# ---------------------------------------------------------------------------
# Login
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_login_success(client, user_payload):
    resp = await client.post(
        "/api/auth/login",
        json={"email": user_payload["email"], "password": user_payload["password"]},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert "access_token" in data
    assert data["token_type"] == "bearer"


@pytest.mark.asyncio
async def test_login_wrong_password(client, user_payload):
    resp = await client.post(
        "/api/auth/login",
        json={"email": user_payload["email"], "password": "wrong"},
    )
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_login_unknown_email(client):
    resp = await client.post(
        "/api/auth/login",
        json={"email": "nobody@example.com", "password": "whatever"},
    )
    assert resp.status_code == 401


# ---------------------------------------------------------------------------
# get_current_user dependency (tested via a real protected endpoint)
# We use /api/auth/refresh as the protected route since it requires auth.
# ---------------------------------------------------------------------------

async def _get_token(client, user_payload) -> str:
    resp = await client.post(
        "/api/auth/login",
        json={"email": user_payload["email"], "password": user_payload["password"]},
    )
    return resp.json()["access_token"]


@pytest.mark.asyncio
async def test_protected_route_with_valid_token(client, user_payload):
    token = await _get_token(client, user_payload)
    resp = await client.post(
        "/api/auth/refresh",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert resp.status_code == 200
    assert "access_token" in resp.json()


@pytest.mark.asyncio
async def test_protected_route_no_token(client):
    resp = await client.post("/api/auth/refresh")
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_protected_route_bad_token(client):
    resp = await client.post(
        "/api/auth/refresh",
        headers={"Authorization": "Bearer this.is.not.valid"},
    )
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_protected_route_query_token(client, user_payload):
    token = await _get_token(client, user_payload)
    resp = await client.post(f"/api/auth/refresh?token={token}")
    assert resp.status_code == 200
    assert "access_token" in resp.json()


# ---------------------------------------------------------------------------
# Token refresh
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_refresh_success(client, user_payload):
    token = await _get_token(client, user_payload)
    resp = await client.post(
        "/api/auth/refresh",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert resp.status_code == 200
    new_token = resp.json()["access_token"]
    # New token must be valid and different (fresh expiry)
    assert new_token != token


@pytest.mark.asyncio
async def test_refresh_with_expired_token(client):
    # Forge a token that expired 1 second ago
    expired = jwt.encode(
        {
            "sub": "test@example.com",
            "exp": datetime.now(timezone.utc) - timedelta(seconds=1),
        },
        "test-secret-do-not-use-in-production",
        algorithm="HS256",
    )
    resp = await client.post(
        "/api/auth/refresh",
        headers={"Authorization": f"Bearer {expired}"},
    )
    assert resp.status_code == 401
