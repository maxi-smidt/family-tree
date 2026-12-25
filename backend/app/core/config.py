"""Application configuration.

All settings are read from environment variables (or an optional ``.env`` file),
which makes the service straightforward to configure from ``compose.yml``.
"""

from functools import lru_cache
from pathlib import Path
from typing import Annotated
from urllib.parse import quote

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

# Load the repo-root .env regardless of the process working directory — the
# same file Docker Compose reads, so there is exactly one place to configure
# the stack. Real environment variables (e.g. those injected by Compose)
# still take precedence over the file, so containers don't need a .env at all.
_ENV_FILE = Path(__file__).resolve().parents[3] / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(_ENV_FILE), env_file_encoding="utf-8", extra="ignore"
    )

    # --- General -----------------------------------------------------------
    APP_NAME: str = "Family Workspace"
    APP_VERSION: str = "dev"
    APP_REVISION: str = "dev"
    APP_BUILD_DATE: str = ""
    # Host/dev default. The shipped compose.yml injects
    # ENVIRONMENT=production explicitly (real env vars take precedence over
    # this default and over the .env file), so real deployments still run the
    # production credential validation below; a host-run dev backend does not.
    ENVIRONMENT: str = "development"
    API_PREFIX: str = "/api"

    # Secret used to sign JWTs and the OAuth session cookie. MUST be overridden
    # in production via the environment.
    SECRET_KEY: str = "change-me-in-production"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 7  # 7 days
    JWT_ALGORITHM: str = "HS256"

    # How often the background sweep purges users whose deletion grace period
    # has elapsed (also runs once at startup).
    DELETION_SWEEP_INTERVAL_SECONDS: int = 60 * 60  # 1 hour

    # --- Database ----------------------------------------------------------
    # Either provide a full DATABASE_URL or the individual POSTGRES_* parts.
    # The default host is "localhost" so a host-run dev backend connects to the
    # db published by compose.dev.yml with no extra config; deployments set
    # POSTGRES_HOST through compose.yml.
    DATABASE_URL: str | None = None

    # --- Redis (optional) --------------------------------------------------
    # External Redis instance — not bundled in the compose stack.
    # Leave unset to disable Redis entirely (graceful degradation).
    # Supported schemes: redis://, rediss:// (TLS), redis://:password@host/db
    REDIS_URL: str | None = None
    # When REDIS_URL is set but Redis is unreachable, /health/ready normally
    # reports a ready-but-degraded 200 (cross-worker SSE fan-out is affected,
    # nothing else). Set REDIS_REQUIRED=true to instead treat that outage as
    # a hard readiness failure (503). Ignored when REDIS_URL is unset.
    REDIS_REQUIRED: bool = False
    POSTGRES_HOST: str = "localhost"
    POSTGRES_PORT: int = 5432
    POSTGRES_USER: str = "familytree"
    POSTGRES_PASSWORD: str = "familytree"
    POSTGRES_DB: str = "familytree"

    # Connection pool sizing. SQLAlchemy's QueuePool defaults (5 + 10 overflow)
    # are too small given the ~40-thread sync request threadpool. Keep
    # (DB_POOL_SIZE + DB_MAX_OVERFLOW) * WORKERS below Postgres max_connections
    # (default 100). DB_POOL_RECYCLE drops connections older than N seconds to
    # avoid stale ones behind an idle-timeout proxy/Postgres.
    DB_POOL_SIZE: int = 20
    DB_MAX_OVERFLOW: int = 10
    DB_POOL_RECYCLE: int = 1800  # seconds (30 min)

    # Caps how long the neighborhood graph traversal (#983) may run in
    # Postgres before it is cancelled; a section filter or budget within the
    # documented ceilings should never come close to this. No-op on SQLite
    # (tests).
    NEIGHBORHOOD_QUERY_TIMEOUT_MS: int = 5000

    # Same guard as NEIGHBORHOOD_QUERY_TIMEOUT_MS, for the workspace search
    # endpoint (#1024).
    SEARCH_QUERY_TIMEOUT_MS: int = 5000

    # Number of uvicorn worker processes (mirrors the WORKERS env the Docker
    # CMD passes to `uvicorn --workers`). Read here purely so the app can warn
    # at startup when WORKERS > 1 without REDIS_URL — a config that silently
    # drops SSE events across workers.
    WORKERS: int = 1

    # --- Filesystem paths --------------------------------------------------
    # DATA_PATH      -> the "real" user data (member photos, gallery media).
    # APP_DATA_PATH  -> application working data (exports, temp files, ...).
    #
    # Defaults are dev-friendly relative paths so running the backend directly
    # (e.g. `uv run uvicorn ...`) works out of the box. In Docker these are set
    # to absolute /data and /appdata via the compose environment.
    DATA_PATH: Path = Path("./.data")
    APP_DATA_PATH: Path = Path("./.appdata")

    # --- CORS / frontend ---------------------------------------------------
    # Comma separated list of allowed origins for the browser SPA. NoDecode
    # stops pydantic-settings from JSON-parsing the env value so the validator
    # below can split a plain comma-separated string.
    CORS_ORIGINS: Annotated[list[str], NoDecode] = [
        "http://localhost",
        "http://localhost:1420",
    ]
    # Absolute URL the SPA is served from; used to redirect back after OAuth.
    FRONTEND_URL: str = "http://localhost"

    # --- Authentication ----------------------------------------------------
    ALLOW_SELF_REGISTRATION: bool = False

    # How many reverse proxies sit between the caller and this backend. 1 is the
    # bundled nginx; add one for each further proxy in front of it (e.g. the
    # one that ends HTTPS), otherwise per-address limits see that proxy as a
    # single caller. 0 ignores forwarded addresses altogether.
    TRUSTED_PROXY_HOPS: int = Field(default=1, ge=0)

    # Brute-force protection for /auth/login: after LOGIN_MAX_ATTEMPTS failed
    # attempts (per client IP + username) within the window, further attempts
    # are rejected with 429 until the window rolls off.
    LOGIN_MAX_ATTEMPTS: int = 5
    LOGIN_RATE_LIMIT_WINDOW_SECONDS: int = 900  # 15 minutes

    # Brute-force protection for password-gated public-tree unlocks, keyed by
    # client IP + workspace + grant (so a workspace's several independent
    # public links (#993) each get their own budget).
    PUBLIC_UNLOCK_MAX_ATTEMPTS: int = 5
    PUBLIC_UNLOCK_RATE_LIMIT_WINDOW_SECONDS: int = 900  # 15 minutes

    # A second, coarser budget keyed by client IP alone, across every
    # workspace/grant, so spraying attempts across many targets from one IP
    # is still bounded even though each individual target stays under its
    # own limit.
    PUBLIC_UNLOCK_AGGREGATE_MAX_ATTEMPTS: int = 30
    PUBLIC_UNLOCK_AGGREGATE_RATE_LIMIT_WINDOW_SECONDS: int = 900  # 15 minutes

    # Request-volume throttle for GET .../members/neighborhood (#1032), keyed
    # by user id (or client IP for anonymous/public callers) + workspace.
    # Generous enough that normal canvas panning and inline expansion (#989)
    # never come close; it exists to bound a scripted replay/paginate loop.
    NEIGHBORHOOD_MAX_REQUESTS: int = 120
    NEIGHBORHOOD_RATE_LIMIT_WINDOW_SECONDS: int = 60

    # Same throttle, for GET .../search (#1024), keyed the same way.
    SEARCH_MAX_REQUESTS: int = 120
    SEARCH_RATE_LIMIT_WINDOW_SECONDS: int = 60

    # Matricula scan imports, keyed by authenticated user across workspaces.
    MATRICULA_MAX_REQUESTS: int = Field(default=10, gt=0)
    MATRICULA_RATE_LIMIT_WINDOW_SECONDS: int = Field(default=60, gt=0)

    # Largest tree file (.treedb or GEDCOM) an import reads into memory. The
    # default is what the bundled nginx lets through for these routes; raise
    # both together.
    MAX_IMPORT_UPLOAD_MB: int = Field(default=105, gt=0)

    # Identity-link proposals (#985): how long a proposed link waits for the
    # other workspace's owner before a background sweep marks it expired.
    IDENTITY_LINK_PROPOSAL_EXPIRY_DAYS: int = 30

    # Abuse protection for proposing a link, keyed by proposer + target
    # workspace (below) and, in aggregate, by client IP alone.
    IDENTITY_LINK_PROPOSE_MAX_ATTEMPTS: int = 10
    IDENTITY_LINK_PROPOSE_RATE_LIMIT_WINDOW_SECONDS: int = 3600  # 1 hour
    IDENTITY_LINK_PROPOSE_AGGREGATE_MAX_ATTEMPTS: int = 50
    IDENTITY_LINK_PROPOSE_AGGREGATE_RATE_LIMIT_WINDOW_SECONDS: int = 3600  # 1 hour

    # Seed admin account, created on first start if no users exist.
    FIRST_ADMIN_USERNAME: str = "admin"
    FIRST_ADMIN_PASSWORD: str = "admin"
    FIRST_ADMIN_EMAIL: str = "admin@example.com"

    # --- Authentik (OIDC) --------------------------------------------------
    AUTHENTIK_CLIENT_ID: str | None = None
    AUTHENTIK_CLIENT_SECRET: str | None = None
    # The OpenID Connect discovery document, e.g.
    # https://authentik.example.com/application/o/family-tree/.well-known/openid-configuration
    AUTHENTIK_DISCOVERY_URL: str | None = None
    AUTHENTIK_SCOPES: str = "openid email profile"
    # New users signing in through Authentik are auto-provisioned.
    AUTHENTIK_AUTO_CREATE_USERS: bool = True
    # Members of this group are admins, synced on every Authentik login. Blank
    # turns the sync off, so admins are only managed in the app.
    AUTHENTIK_ADMIN_GROUP: str = "family-tree-admins"

    @field_validator("CORS_ORIGINS", mode="before")
    @classmethod
    def _split_origins(cls, value: object) -> object:
        if isinstance(value, str):
            return [v.strip() for v in value.split(",") if v.strip()]
        return value

    @property
    def sqlalchemy_database_uri(self) -> str:
        if self.DATABASE_URL:
            return self.DATABASE_URL
        return (
            f"postgresql+psycopg2://{quote(self.POSTGRES_USER, safe='')}"
            f":{quote(self.POSTGRES_PASSWORD, safe='')}"
            f"@{self.POSTGRES_HOST}:{self.POSTGRES_PORT}/{self.POSTGRES_DB}"
        )

    @property
    def redis_enabled(self) -> bool:
        return bool(self.REDIS_URL)

    @property
    def authentik_enabled(self) -> bool:
        return bool(
            self.AUTHENTIK_CLIENT_ID
            and self.AUTHENTIK_CLIENT_SECRET
            and self.AUTHENTIK_DISCOVERY_URL
        )

    @property
    def media_root(self) -> Path:
        return self.DATA_PATH / "media"

    @property
    def workspace_log_root(self) -> Path:
        return self.DATA_PATH / "logs"


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()

_INSECURE_SECRETS = {
    "change-me-in-production",
    "change-me-please-generate-a-long-random-value",
    "dev-secret-change-me",
    "e2e-secret-not-for-production",
}


def is_secret_key_weak(secret: str) -> bool:
    """A placeholder or short key is weak regardless of ``ENVIRONMENT``."""
    secret = secret.strip()
    return (
        len(secret) < 32
        or secret.lower() in _INSECURE_SECRETS
        or secret.lower().startswith("change-me")
    )


def validate_production_credentials(config: Settings = settings) -> None:
    """Refuse to start production with known placeholders or weak secrets."""
    if config.ENVIRONMENT.lower() != "production":
        return

    if is_secret_key_weak(config.SECRET_KEY):
        raise RuntimeError(
            "SECRET_KEY must be a unique random value of at least 32 characters "
            "in production"
        )

    if config.authentik_enabled:
        return

    admin_password = config.FIRST_ADMIN_PASSWORD.strip()
    if (
        len(admin_password.encode("utf-8")) < 12
        or admin_password.lower() in {"admin", "password", "change-me"}
        or admin_password.lower().startswith("change-me")
    ):
        raise RuntimeError(
            "FIRST_ADMIN_PASSWORD must be a non-placeholder value of at least "
            "12 UTF-8 bytes in production"
        )
