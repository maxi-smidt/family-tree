"""Headers for responses the browser saves as a file."""

from urllib.parse import quote


def attachment_header(filename: str) -> str:
    """A ``Content-Disposition`` value that is valid for any file name.

    Header values are limited to latin-1, so a name outside plain ASCII is sent
    RFC 5987-encoded next to a simplified fallback. Quotes, backslashes and
    control characters would break out of the quoted form and go the same way.
    """
    fallback = "".join(
        ch if " " <= ch <= "~" and ch not in '"\\' else "_" for ch in filename
    )
    header = f'attachment; filename="{fallback}"'
    if fallback != filename:
        header += f"; filename*=utf-8''{quote(filename, safe='')}"
    return header
