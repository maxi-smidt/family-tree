"""v2.6.0 hide living people on public links

Adds the option to show living people on a public link only as "Living", for
the workspace-wide link (``workspaces.public_hide_living``) and for each
section link (``workspace_section_public_links.hide_living``).

It is on for every link created from now on. Links that are already public keep
showing what their owner agreed to share until the owner turns it on.

Revision ID: v2_6_0_public_hide_living
Revises: v2_2_0_member_field_citations
Create Date: 2026-12-25 02:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "v2_6_0_public_hide_living"
down_revision: Union[str, None] = "v2_2_0_member_field_citations"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "workspaces",
        sa.Column(
            "public_hide_living", sa.Boolean(), nullable=False, server_default=sa.true()
        ),
    )
    op.add_column(
        "workspace_section_public_links",
        sa.Column("hide_living", sa.Boolean(), nullable=False, server_default=sa.true()),
    )
    op.execute(
        "UPDATE workspaces SET public_hide_living = false WHERE public_role IS NOT NULL"
    )
    op.execute("UPDATE workspace_section_public_links SET hide_living = false")


def downgrade() -> None:
    op.drop_column("workspace_section_public_links", "hide_living")
    op.drop_column("workspaces", "public_hide_living")
