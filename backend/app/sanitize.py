"""Rich text is sanitized on the way in, so stored HTML is always safe to render."""

import html
import re

import nh3

TAGS = {"p", "br", "strong", "em", "s", "u", "h2", "h3", "ul", "ol", "li", "blockquote", "code", "pre", "hr", "a"}


def rich_text(value: str) -> tuple[str, str]:
    """Return (safe_html, searchable_plain_text)."""
    safe = nh3.clean(value or "", tags=TAGS, attributes={"a": {"href"}}, url_schemes={"http", "https", "mailto"})
    spaced = re.sub(r"<(br|/p|/h2|/h3|/li|/blockquote|/pre)\s*/?>", "\n", safe)
    plain = html.unescape(nh3.clean(spaced, tags=set())).strip()
    return safe, re.sub(r"\n{3,}", "\n\n", plain)
