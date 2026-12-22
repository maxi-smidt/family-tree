"""Backup consistency against a real PostgreSQL server.

SQLite gives the suite one shared connection, so concurrent edits during a
backup, and the snapshot that guards against them, can only be tested here.
Skipped automatically when no Postgres server is reachable (see
``tests/postgres.py``).
"""

from __future__ import annotations

import time

import pytest
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import settings
from app.db import init_db
from app.db.base import Base
from app.models import BackupRecord, Event, EventMemberLink, Member, User, Workspace
from app.services.system.backups import backup_service, streaming_archive
from tests.postgres import pg_url, requires_postgres

pytestmark = requires_postgres


@pytest.fixture()
def pg_sessions(pg_database, tmp_path, monkeypatch):
    """A migrated database with one workspace and member, like SessionLocal."""
    monkeypatch.setattr(settings, "DATA_PATH", tmp_path)
    monkeypatch.setattr(settings, "APP_DATA_PATH", tmp_path)
    monkeypatch.setattr(backup_service, "BACKUP_DIR", tmp_path / "backups")
    init_db.run_migrations()
    engine = create_engine(pg_url(pg_database))
    factory = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    with factory() as db:
        user = User(
            username="owner",
            email="owner@example.com",
            hashed_password="x",
            auth_provider="local",
        )
        db.add(user)
        db.flush()
        db.add(Workspace(id="ws-1", name="Family", owner_id=user.id))
        db.flush()
        db.add(Member(id="before", workspace_id="ws-1", first_name="Ada"))
        db.commit()
    yield factory
    engine.dispose()


def _on_first_frame(monkeypatch, table: str, action) -> list[str]:
    """Run *action* once, right after all rows of the (small) *table* were read."""
    write_frame = streaming_archive.ArchiveWriter.write_frame
    fired: list[str] = []

    def _write_frame(self, record):
        write_frame(self, record)
        if record.get("table") == table and not fired:
            fired.append(table)
            action()

    monkeypatch.setattr(streaming_archive.ArchiveWriter, "write_frame", _write_frame)
    return fired


def _add_person_with_event(db: Session) -> None:
    db.add(Member(id="during", workspace_id="ws-1", first_name="Grace"))
    db.add(
        Event(
            id="event-1",
            workspace_id="ws-1",
            event_type="birth",
            date="1906",
            created_at="now",
        )
    )
    db.flush()
    db.add(EventMemberLink(event_id="event-1", member_id="during"))
    db.commit()


def test_edits_during_a_backup_leave_it_restorable(pg_sessions, monkeypatch):
    def _edit():
        with pg_sessions() as other:
            _add_person_with_event(other)

    fired = _on_first_frame(monkeypatch, "members", _edit)

    with pg_sessions() as db:
        record = backup_service.create_backup(db)
    assert fired
    assert record.status == "success", record.error
    path = backup_service.BACKUP_DIR / record.filename

    with pg_sessions() as db:
        assert db.get(EventMemberLink, ("event-1", "during")) is not None
        backup_service.restore_backup_file(db, path, replace=True)

    with pg_sessions() as db:
        assert db.get(Member, "before") is not None
        assert db.get(Member, "during") is None
        assert db.get(Event, "event-1") is None


def test_server_timeouts_do_not_abort_a_backup(pg_sessions, pg_database, monkeypatch):
    engine = pg_sessions.kw["bind"]
    with engine.begin() as conn:
        for name in ("idle_in_transaction_session_timeout", "statement_timeout"):
            conn.execute(text(f'ALTER DATABASE "{pg_database}" SET {name} = 1000'))
    engine.dispose()
    _on_first_frame(monkeypatch, "members", lambda: time.sleep(1.5))

    with pg_sessions() as db:
        record = backup_service.create_backup(db)
        assert record.status == "success", record.error

    # The snapshot connection is back in the pool with its defaults restored.
    assert engine.pool.checkedout() == 0
    with engine.connect() as conn:
        assert conn.scalar(text("SHOW transaction_isolation")) == "read committed"
        assert conn.scalar(text("SHOW transaction_read_only")) == "off"
        assert conn.scalar(text("SHOW statement_timeout")) == "1s"


@pytest.mark.parametrize("failure", ["writer", "connection"])
def test_a_failed_backup_is_recorded_and_frees_its_connection(
    pg_sessions, pg_database, monkeypatch, failure
):
    def _fail():
        if failure == "writer":
            raise OSError("disk full")
        with pg_sessions() as other:
            other.execute(
                text(
                    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
                    "WHERE datname = :name AND pid <> pg_backend_pid()"
                ),
                {"name": pg_database},
            )

    _on_first_frame(monkeypatch, "members", _fail)
    with pg_sessions() as db:
        record_id = backup_service.create_backup(db).id

    with pg_sessions() as db:
        assert db.get(BackupRecord, record_id).status == "failed"
    assert pg_sessions.kw["bind"].pool.checkedout() == 0
    assert list(backup_service.BACKUP_DIR.iterdir()) == []


def test_migrated_foreign_keys_match_the_models(pg_sessions):
    """Backup verification derives its reference checks from the models."""
    inspector = inspect(pg_sessions.kw["bind"])
    for table in Base.metadata.sorted_tables:
        in_database = {
            (
                tuple(fk["constrained_columns"]),
                fk["referred_table"],
                tuple(fk["referred_columns"]),
            )
            for fk in inspector.get_foreign_keys(table.name)
        }
        in_models = {
            (
                tuple(constraint.column_keys),
                constraint.referred_table.name,
                tuple(fk.column.name for fk in constraint.elements),
            )
            for constraint in table.foreign_key_constraints
        }
        assert in_database == in_models, table.name
