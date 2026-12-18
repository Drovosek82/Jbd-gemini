#!/usr/bin/env python3
"""
generate_html.py — Resolves compile-time single language (uk | en) in
firmware/index.html, minifies, and generates Gzip-compressed PROGMEM
header firmware/html_page.h.
"""

import argparse
import gzip
import re
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
SRC_HTML = ROOT_DIR / "index.html"
OUT_HEADER = ROOT_DIR / "html_page.h"

TOKEN_RE = re.compile(r"\{\{([\s\S]*?)\|\|([\s\S]*?)\}\}")


def resolve_language(html: str, lang: str) -> str:
    idx = 0 if lang == "uk" else 1
    out = TOKEN_RE.sub(lambda m: m.group(idx + 1), html)
    out = out.replace("__LANG__", lang)
    leftover = re.search(r"\{\{[\s\S]*?\|\|[\s\S]*?\}\}", out)
    if leftover:
        raise ValueError(f"Unresolved i18n token found: {leftover.group(0)[:80]}")
    if "__LANG__" in out:
        raise ValueError("Unresolved __LANG__ placeholder found")
    return out


def minify_css(css: str) -> str:
    css = re.sub(r"/\*[\s\S]*?\*/", "", css)
    css = re.sub(r"(\d+)\s*p\s+x\b", r"\1px", css)
    lines = [line.strip() for line in css.splitlines() if line.strip()]
    joined = "".join(lines)
    joined = re.sub(r"\s*\{\s*", "{", joined)
    joined = re.sub(r"\s*\}\s*", "}", joined)
    joined = re.sub(r":\s+", ":", joined)
    joined = re.sub(r";\s*", ";", joined)
    joined = re.sub(r",\s*", ",", joined)
    joined = re.sub(r";\}", "}", joined)
    return joined


def minify_js(js: str) -> str:
    out_lines = []
    for line in js.splitlines():
        s = line.strip()
        if not s:
            continue
        if s.startswith("//"):
            continue
        out_lines.append(s)
    return "\n".join(out_lines)


def minify_html_fragment(fragment: str) -> str:
    fragment = re.sub(r"<!--[\s\S]*?-->", "", fragment)
    fragment = re.sub(r"<(/ ?|/\s+|\s+)([a-zA-Z!])", lambda m: ("</" if "/" in m.group(1) else "<") + m.group(2), fragment)
    fragment = re.sub(r"(\d+)\s*p\s+x\b", r"\1px", fragment)
    lines = [line.strip() for line in fragment.splitlines() if line.strip()]
    joined = "\n".join(lines)
    joined = re.sub(r">\n+<", "><", joined)
    joined = re.sub(r"[ \t]{2,}", " ", joined)
    return joined


def minify_html(html: str) -> str:
    tokens = re.split(r"(<style\b[^>]*>[\s\S]*?</style>|<script\b[^>]*>[\s\S]*?</script>)", html, flags=re.IGNORECASE)
    parts = []
    for tok in tokens:
        if not tok:
            continue
        low = tok.lower()
        if low.startswith("<style"):
            m = re.match(r"^(<style\b[^>]*>)([\s\S]*?)(</style>)$", tok, flags=re.IGNORECASE)
            if m:
                parts.append(m.group(1) + minify_css(m.group(2)) + m.group(3))
                continue
        elif low.startswith("<script"):
            m = re.match(r"^(<script\b[^>]*>)([\s\S]*?)(</script>)$", tok, flags=re.IGNORECASE)
            if m:
                parts.append(m.group(1) + "\n" + minify_js(m.group(2)) + "\n" + m.group(3))
                continue
        parts.append(minify_html_fragment(tok))
    result = "".join(parts)
    result = re.sub(r"</nav>\s*<script>", "</nav><script>", result, flags=re.IGNORECASE)
    result = re.sub(r"</head>\s*<body>", "</head><body>", result, flags=re.IGNORECASE)
    result = re.sub(r"</style>\s*</head>", "</style></head>", result, flags=re.IGNORECASE)
    result = re.sub(r"</script>\s*</body>\s*</html>", "</script></body></html>", result, flags=re.IGNORECASE)
    return result.strip()


def format_c_array(data: bytes, cols: int = 16) -> str:
    rows = []
    for i in range(0, len(data), cols):
        chunk = data[i : i + cols]
        rows.append("  " + ", ".join(f"0x{b:02x}" for b in chunk))
    return ",\n".join(rows)


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate single-language html_page.h from firmware/index.html")
    parser.add_argument("--lang", choices=["uk", "en"], default="uk", help="Target firmware UI language (uk or en)")
    args = parser.parse_args()

    raw_html = SRC_HTML.read_text(encoding="utf-8")
    resolved_html = resolve_language(raw_html, args.lang)
    minified_html = minify_html(resolved_html)

    if args.lang == "en":
        cyr_match = re.search(r"[а-яА-ЯіІїЇєЄґҐ]+", minified_html)
        if cyr_match:
            pos = cyr_match.start()
            ctx = minified_html[max(0, pos - 40) : min(len(minified_html), pos + 60)]
            raise ValueError(f"Cyrillic text leaked into EN build near: {ctx!r}")

    raw_bytes = resolved_html.encode("utf-8")
    min_bytes = minified_html.encode("utf-8")
    gz_bytes = gzip.compress(min_bytes, compresslevel=9, mtime=0)

    header = (
        f"// html_page.h — Gzip-compressed Web Interface ({args.lang}) stored in PROGMEM\n"
        f"// Auto-generated from firmware/index.html via firmware/generate_html.py --lang {args.lang}\n"
        "#pragma once\n\n"
        "#include <stddef.h>\n"
        "#include <stdint.h>\n"
        "#include <pgmspace.h>\n\n"
        "static const uint8_t HTML_PAGE_GZ[] PROGMEM = {\n"
        f"{format_c_array(gz_bytes)}\n"
        "};\n"
        "static const size_t HTML_PAGE_GZ_LEN = sizeof(HTML_PAGE_GZ);\n"
    )
    OUT_HEADER.write_text(header, encoding="utf-8")
    print(
        f"[generate_html] lang={args.lang} raw={len(raw_bytes)}B -> minified={len(min_bytes)}B -> gzip={len(gz_bytes)}B "
        f"({len(gz_bytes) * 100.0 / len(raw_bytes):.1f}%)"
    )


if __name__ == "__main__":
    main()
