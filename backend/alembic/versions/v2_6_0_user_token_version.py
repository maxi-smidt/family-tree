"""v2.6.0 user token version

Adds ``users.token_version``. Access tokens carry the version they were issued
with and stop working once the account's version moves on, for example after a
password change. Tokens issued before this revision count as version 0, so the
upgrade itself signs nobody out.

Revision ID: v2_6_0_user_token_version
Revises: v2_2_0_member_field_citations
Create Date: 2026-12-25 02:30:00.000000

"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "v2_6_0_user_token_version"
down_revision: Union[str, None] = "v2_2_0_member_field_citations"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("token_version", sa.Integer(), nullable=False, server_default="0"),
    )


def downgrade() -> None:
    op.drop_column("users", "token_version")
