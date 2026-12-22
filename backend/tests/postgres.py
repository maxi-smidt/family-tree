"""Shared helpers for test modules that need a real PostgreSQL server.

``conftest.py`` exposes the ``pg_database`` fixture; modules using it set
``pytestmark = requires_postgres`` so they are skipped when no server is
reachable.
"""

from __future__ import annotations

import os
import socket
import uuid
from collections.abc import Iterator
from contextlib import closing, contextmanager

import psycopg2
import pytest
from psycopg2 import sql
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.core.config import settings

_PG_HOST = os.environ.get("POSTGRES_HOST", "localhost")
_PG_PORT = int(os.environ.get("POSTGRES_PORT", "5432"))
_PG_USER = os.environ.get("POSTGRES_USER", "familytree")
_PG_PASSWORD = os.environ.get("POSTGRES_PASSWORD", "familytree")
_PG_ADMIN_DB = os.environ.get("POSTGRES_DB", "familytree")


def _postgres_reachable() -> bool:
    try:
        with closing(socket.create_connection((_PG_HOST, _PG_PORT), timeout=1)):
            return True
    except OSError:
        return False


requires_postgres = pytest.mark.skipif(
    not _postgres_reachable(),
    reason=(
        f"No reachable Postgres server at {_PG_HOST}:{_PG_PORT} — start one "
        "with `docker compose -f docker-compose.dev.yml up -d db` to run "
        "this suite locally; CI runs it in a dedicated Postgres job."
    ),
)


def pg_url(dbname: str) -> str:
    return (
        f"postgresql+psycopg2://{_PG_USER}:{_PG_PASSWORD}@{_PG_HOST}:{_PG_PORT}/{dbname}"
    )


@pytest.fixture()
def pg_database(monkeypatch) -> Iterator[str]:
    """Create a throwaway Postgres database for one test and drop it after.

    ``alembic/env.py`` and ``init_db`` both read
    ``settings.sqlalchemy_database_uri``, so the setting is pointed at the
    throwaway database for the duration of the test.
    """
    name = f"ft_test_{uuid.uuid4().hex[:16]}"
    admin_conn = psycopg2.connect(
        host=_PG_HOST,
        port=_PG_PORT,
        user=_PG_USER,
        password=_PG_PASSWORD,
        dbname=_PG_ADMIN_DB,
    )
    admin_conn.autocommit = True
    try:
        with admin_conn.cursor() as cur:
            cur.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))
        monkeypatch.setattr(settings, "DATABASE_URL", pg_url(name))
        yield name
    finally:
        with admin_conn.cursor() as cur:
            cur.execute(
                "SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
                "WHERE datname = %s AND pid <> pg_backend_pid()",
                (name,),
            )
            cur.execute(
                sql.SQL("DROP DATABASE IF EXISTS {}").format(sql.Identifier(name))
            )
        admin_conn.close()


@contextmanager
def pg_session(dbname: str) -> Iterator[Session]:
    engine = create_engine(pg_url(dbname))
    try:
        with Session(engine) as session:
            yield session
    finally:
        engine.dispose()
