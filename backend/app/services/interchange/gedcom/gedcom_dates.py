"""GEDCOM date conversion — stored ISO-ish date strings ↔ GEDCOM date values.

Split out of ``app.services.interchange.gedcom.gedcom`` so the writer and
reader modules can share date handling without depending on each other.
"""

from __future__ import annotations

import re
from datetime import date

MONTHS: list[str] = [
    "JAN",
    "FEB",
    "MAR",
    "APR",
    "MAY",
    "JUN",
    "JUL",
    "AUG",
    "SEP",
    "OCT",
    "NOV",
    "DEC",
]

_MONTH_TO_NUM: dict[str, str] = {m: f"{i + 1:02d}" for i, m in enumerate(MONTHS)}

# GEDCOM date qualifiers that we pass through verbatim.
_DATE_QUALIFIERS = {"ABT", "EST", "CAL", "BEF", "AFT", "FROM", "TO"}


def to_gedcom_date(s: str | None) -> str | None:
    """Convert a stored date string to GEDCOM date format.

    ``"1950-06-15"`` → ``"15 JUN 1950"``
    ``"1950-06"``    → ``"JUN 1950"``
    ``"1950"``       → ``"1950"``

    ISO datetimes (``"1950-06-15T..."``): the time component is stripped first.
    Unrecognised patterns are returned unchanged.
    """
    if not s:
        return None
    # Strip ISO time component (YYYY-MM-DDTHH:… only; don't corrupt
    # GEDCOM qualifier prefixes such as "AFT", "EST", "BEF" which also
    # contain the letter "T").
    s = re.sub(r"(\d{4}-\d{2}-\d{2})T.*", r"\1", s).strip()
    # Full date: YYYY-MM-DD
    m = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", s)
    if m:
        year, month, day = m.group(1), int(m.group(2)), int(m.group(3))
        if 1 <= month <= 12:
            return f"{day:02d} {MONTHS[month - 1]} {year}"
    # Year-month: YYYY-MM
    m = re.fullmatch(r"(\d{4})-(\d{2})", s)
    if m:
        year, month = m.group(1), int(m.group(2))
        if 1 <= month <= 12:
            return f"{MONTHS[month - 1]} {year}"
    # Year only: YYYY
    if re.fullmatch(r"\d{4}", s):
        return s
    # Unrecognised — pass through.
    return s


def from_gedcom_date(s: str | None) -> str | None:
    """Convert a GEDCOM date string back to a stored date string.

    ``"15 JUN 1950"`` → ``"1950-06-15"``
    ``"JUN 1950"``    → ``"1950-06"``
    ``"1950"``        → ``"1950"``

    Values starting with GEDCOM qualifiers (ABT, EST, …) are returned verbatim
    so no information is lost.  Unrecognised patterns are returned unchanged.
    """
    if not s:
        return None
    s = s.strip()
    # Qualifier prefix → pass through.
    first = s.split()[0].upper() if s else ""
    if first in _DATE_QUALIFIERS:
        return s
    # DD MON YYYY
    m = re.fullmatch(r"(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})", s)
    if m:
        day, mon_str, year = int(m.group(1)), m.group(2).upper(), m.group(3)
        if mon_str in _MONTH_TO_NUM:
            return f"{year}-{_MONTH_TO_NUM[mon_str]}-{day:02d}"
    # MON YYYY
    m = re.fullmatch(r"([A-Za-z]{3})\s+(\d{4})", s)
    if m:
        mon_str, year = m.group(1).upper(), m.group(2)
        if mon_str in _MONTH_TO_NUM:
            return f"{year}-{_MONTH_TO_NUM[mon_str]}"
    # YYYY
    if re.fullmatch(r"\d{4}", s):
        return s
    return s


_CALENDAR = re.compile(r"^@#D([A-Z ]+)@\s*")
# Other calendars count years differently, so their years can't be used as is.
_USABLE_CALENDARS = {"GREGORIAN", "JULIAN"}


def to_event_date(s: str | None) -> tuple[str, bool]:
    """Reduce a stored date to the ``YYYY[-MM[-DD]]`` that events need.

    Returns that date, or ``""`` when there is none, and whether it still says
    everything the original did.

    ``"1950-06"``              → ``("1950-06", True)``
    ``"ABT JUN 1950"``         → ``("1950-06", False)``
    ``"BET 1950 AND 1955"``    → ``("1950", False)``
    """
    if not s or not s.strip():
        return "", True
    text = s.strip()
    exact = True
    if calendar := _CALENDAR.match(text):
        if calendar.group(1) not in _USABLE_CALENDARS:
            return "", False
        exact = calendar.group(1) == "GREGORIAN"
        text = text[calendar.end() :]

    first, _, rest = text.partition(" ")
    if first.upper() in _DATE_QUALIFIERS:
        exact = False
        text = rest
    value = from_gedcom_date(text) or ""
    if _is_partial_date(value):
        return value, exact
    year = re.search(r"\b\d{4}\b", text)
    return (year.group() if year else ""), False


def _is_partial_date(value: str) -> bool:
    match = re.fullmatch(r"(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?", value)
    if match is None:
        return False
    try:
        date(int(match.group(1)), int(match.group(2) or 1), int(match.group(3) or 1))
    except ValueError:
        return False
    return True
