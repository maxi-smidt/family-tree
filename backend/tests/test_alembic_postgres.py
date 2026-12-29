"""Real-PostgreSQL Alembic suite.

The rest of the backend suite runs on SQLite schemas built by
``Base.metadata.create_all`` (see ``conftest.py``) and never runs the real
``alembic upgrade head`` path. This module does, against a disposable
Postgres database created (and dropped) per test, and covers the startup
guard that refuses databases this release can no longer upgrade.

Skipped automatically when no Postgres server is reachable — locally, start
one with ``docker compose -f compose.dev.yml up -d db``; CI runs this
module in a dedicated job with a ``postgres`` service container (see
``.github/workflows/checks.yml``).
"""

from __future__ import annotations

from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import inspect, text

from app.core.config import settings
from app.db import init_db
from tests.postgres import pg_session, requires_postgres

BACKEND_DIR = Path(__file__).resolve().parents[1]

_LATEST_V1_REVISION = "v1_10_0_remove_feature_flags"
_LATEST_V2_0_REVISION = "v2_0_0_share_access_levels"
_DROPPED_TABLES = (
    "migration_runs",
    "migration_mappings",
    "migration_reports",
    "migration_conflicts",
    "migration_idempotency_keys",
    "virtual_views",
    "virtual_view_sources",
    "virtual_view_member_matches",
    "virtual_view_positions",
    "virtual_view_user_states",
)


pytestmark = requires_postgres


def _upgrade(revision: str = "head") -> None:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    command.upgrade(cfg, revision)


def _seed_workspace(dbname: str) -> str:
    with pg_session(dbname) as db:
        # Plain SQL: the model already has columns this older schema lacks.
        user_id = "u-owner"
        db.execute(
            text(
                "INSERT INTO users (id, username, email, hashed_password, is_admin, "
                "is_active, auth_provider, created_at, totp_enabled) VALUES (:u, "
                "'owner', 'owner@example.com', 'x', false, true, 'local', 'now', false)"
            ),
            {"u": user_id},
        )
        db.execute(
            text(
                "INSERT INTO workspaces (id, name, owner_id, created_at, "
                "public_access_version) VALUES ('w-1', 'Family', :u, 'now', 0)"
            ),
            {"u": user_id},
        )
        db.execute(
            text(
                "INSERT INTO notifications (id, user_id, type, created_at) VALUES "
                "('n-report', :u, 'migration_report_ready', 'now'), "
                "('n-friend', :u, 'friend_request_received', 'now')"
            ),
            {"u": user_id},
        )
        db.commit()
        return user_id


def _mark_conversion(dbname: str, status: str) -> None:
    with pg_session(dbname) as db:
        db.execute(
            text(
                "INSERT INTO migration_runs (id, source_version, target_version, "
                "status, phase, started_at, updated_at, version) VALUES "
                "('run-1', '1.10.2', '2.0.0', :s, 'validating', 'now', 'now', 1)"
            ),
            {"s": status},
        )
        db.commit()


def test_fresh_database_upgrades_to_head_without_migration_state(pg_database):
    init_db.run_migrations()

    with pg_session(pg_database) as db:
        tables = set(inspect(db.connection()).get_table_names())
        member_columns = {
            c["name"] for c in inspect(db.connection()).get_columns("members")
        }
    assert tables.isdisjoint(_DROPPED_TABLES)
    assert "workspaces" in tables
    assert "linked_member_id" not in member_columns


def test_migrates_with_special_characters_in_the_password(pg_database, monkeypatch):
    role, password = f"{pg_database}@role", "p@ss/w%rd$#"
    with pg_session(pg_database) as db:
        db.execute(text(f"CREATE ROLE \"{role}\" SUPERUSER LOGIN PASSWORD '{password}'"))
        db.commit()
    monkeypatch.setattr(settings, "DATABASE_URL", None)
    monkeypatch.setattr(settings, "POSTGRES_USER", role)
    monkeypatch.setattr(settings, "POSTGRES_PASSWORD", password)
    monkeypatch.setattr(settings, "POSTGRES_DB", pg_database)

    try:
        init_db.run_migrations()

        with pg_session(pg_database) as db:
            assert "workspaces" in inspect(db.connection()).get_table_names()
    finally:
        with pg_session(pg_database) as db:
            db.execute(text(f'REASSIGN OWNED BY "{role}" TO CURRENT_USER'))
            db.execute(text(f'DROP OWNED BY "{role}"'))
            db.execute(text(f'DROP ROLE "{role}"'))
            db.commit()


@pytest.mark.parametrize("status", ["complete", "finalized"])
def test_converted_v2_0_database_drops_migration_state(pg_database, status):
    _upgrade(_LATEST_V2_0_REVISION)
    _seed_workspace(pg_database)
    _mark_conversion(pg_database, status)

    init_db.run_migrations()

    with pg_session(pg_database) as db:
        tables = set(inspect(db.connection()).get_table_names())
        member_columns = {
            c["name"] for c in inspect(db.connection()).get_columns("members")
        }
        notification_types = set(db.scalars(text("SELECT type FROM notifications")).all())
    assert tables.isdisjoint(_DROPPED_TABLES)
    assert member_columns.isdisjoint({"linked_member_id", "linked_workspace_id"})
    assert notification_types == {"friend_request_received"}


def test_links_that_are_already_public_keep_showing_everyone(pg_database):
    _upgrade("v2_2_0_member_field_citations")
    owner_id = _seed_workspace(pg_database)
    with pg_session(pg_database) as db:
        db.execute(
            text(
                "INSERT INTO workspaces (id, name, owner_id, created_at, "
                "public_role, public_access_version) "
                "VALUES ('w-public', 'Shared', :u, 'now', 'viewer', 1)"
            ),
            {"u": owner_id},
        )
        db.execute(
            text(
                "INSERT INTO sections (id, workspace_id, name, name_normalized, "
                "position, created_at) "
                "VALUES ('s-1', 'w-1', 'Branch', 'branch', 0, 'now')"
            )
        )
        db.execute(
            text(
                "INSERT INTO workspace_section_public_links "
                "(id, workspace_id, section_id, role, access_version, created_at) "
                "VALUES ('l-1', 'w-1', 's-1', 'viewer', 0, 'now')"
            )
        )
        db.commit()

    _upgrade()

    with pg_session(pg_database) as db:
        hidden = dict(
            db.execute(text("SELECT id, public_hide_living FROM workspaces")).all()
        )
        assert hidden == {"w-1": True, "w-public": False}
        assert db.scalars(
            text("SELECT hide_living FROM workspace_section_public_links")
        ).all() == [False]


def test_unfinished_conversion_is_refused(pg_database):
    _upgrade(_LATEST_V2_0_REVISION)
    _seed_workspace(pg_database)
    _mark_conversion(pg_database, "recoverable")

    with pytest.raises(RuntimeError, match="v2.0.2"):
        init_db.run_migrations()

    with pg_session(pg_database) as db:
        assert inspect(db.connection()).has_table("migration_runs")


def test_v1_database_is_refused_before_upgrading(pg_database):
    _upgrade(_LATEST_V1_REVISION)

    with pytest.raises(init_db.UnsupportedDatabaseVersionError, match="v2.0.2"):
        init_db.run_migrations()

    with pg_session(pg_database) as db:
        version = db.scalar(text("SELECT version_num FROM alembic_version"))
    assert version == _LATEST_V1_REVISION
