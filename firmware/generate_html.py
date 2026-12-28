#!/usr/bin/env python3
"""
generate_html.py — Strips non-target role blocks (hub | node | repeater),
resolves compile-time single language (uk | en) in firmware/index.html,
minifies, and generates Gzip-compressed PROGMEM header firmware/html_page.h.

Role markers supported (nestable):
  HTML: <!--ROLE:hub--> ... <!--/ROLE-->   (or <!--ROLE:hub,node--> ... <!--/ROLE:hub,node-->)
  JS/CSS: /*ROLE:hub*/ ... /*/ROLE*/       (or /*ROLE:hub,node*/ ... /*/ROLE:hub,node*/)
"""

import argparse
import gzip
import json
import os
import re
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
SRC_HTML = ROOT_DIR / "index.html"
OUT_HEADER = ROOT_DIR / "html_page.h"

VALID_ROLES = ("hub", "node", "repeater")
TOKEN_RE = re.compile(r"\{\{([\s\S]*?)\|\|([\s\S]*?)\}\}")

ROLE_MARKER_RE = re.compile(
    r"<!--\s*(/?)ROLE(?::([a-z,]+))?\s*-->|/\*\s*(/?)ROLE(?::([a-z,]+))?\s*\*/"
)


def strip_roles(html: str, target_role: str) -> str:
    """Keep only content whose enclosing role markers all include target_role."""
    out = []
    # stack holds (kind, roles_set) where kind is 'html' or 'code'
    stack = []
    pos = 0

    for m in ROLE_MARKER_RE.finditer(html):
        start, end = m.span()
        if all(target_role in roles for _, roles in stack):
            out.append(html[pos:start])
        pos = end

        is_close_html = m.group(1) == "/"
        is_close_code = m.group(3) == "/"
        is_html = m.group(1) is not None
        kind = "html" if is_html else "code"
        is_close = is_close_html if is_html else is_close_code
        role_spec = m.group(2) if is_html else m.group(4)

        if is_close:
            if not stack:
                raise ValueError(f"Unmatched closing ROLE marker near offset {start}: {m.group(0)!r}")
            open_kind, open_roles = stack.pop()
            if open_kind != kind:
                raise ValueError(
                    f"Mismatched ROLE marker kind near offset {start}: opened {open_kind}, closed {kind}"
                )
            if role_spec:
                spec_set = {r.strip() for r in role_spec.split(",") if r.strip()}
                if spec_set != open_roles:
                    raise ValueError(
                        f"Mismatched closing ROLE roles near offset {start}: opened {open_roles}, closed {spec_set}"
                    )
        else:
            if not role_spec:
                raise ValueError(f"Opening ROLE marker missing role list near offset {start}: {m.group(0)!r}")
            roles_set = {r.strip() for r in role_spec.split(",") if r.strip()}
            invalid = roles_set - set(VALID_ROLES)
            if invalid or not roles_set:
                raise ValueError(f"Invalid role(s) {invalid} in marker near offset {start}: {m.group(0)!r}")
            stack.append((kind, roles_set))

    if stack:
        raise ValueError(f"Unclosed ROLE marker(s) remaining at EOF: {stack!r}")

    out.append(html[pos:])
    result = "".join(out)
    leftover = re.search(r"<!--\s*/?ROLE\b|/\*\s*/?ROLE\b", result)
    if leftover:
        raise ValueError(f"Unresolved ROLE marker left in output near: {leftover.group(0)!r}")
    return result


def sanitize_app_url(raw: str) -> str:
    s = (raw or "").strip()
    while s.endswith("/"):
        s = s[:-1]
    if not s:
        return ""
    if not re.match(r"^https?://", s, flags=re.IGNORECASE):
        raise ValueError(f"APP_URL must start with http:// or https://, got: {s!r}")
    if re.search(r"\s", s):
        raise ValueError(f"APP_URL must not contain whitespace: {s!r}")
    return s


def resolve_language(html: str, lang: str, app_url: str = "") -> str:
    idx = 0 if lang == "uk" else 1
    out = TOKEN_RE.sub(lambda m: m.group(idx + 1), html)
    out = out.replace("__LANG__", lang)
    safe_app_url_js = json.dumps(app_url)[1:-1]
    out = out.replace("__APP_URL__", safe_app_url_js)
    leftover = re.search(r"\{\{[\s\S]*?\|\|[\s\S]*?\}\}", out)
    if leftover:
        raise ValueError(f"Unresolved i18n token found: {leftover.group(0)[:80]}")
    if "__LANG__" in out:
        raise ValueError("Unresolved __LANG__ placeholder found")
    if "__APP_URL__" in out:
        raise ValueError("Unresolved __APP_URL__ placeholder found")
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


def strip_js_comments_and_strings(js: str) -> str:
    """Replace JS comments, regexes, and string/template text with spaces while preserving ${...} code."""
    out = []
    n = len(js)
    i = 0
    tpl_brace_stack = []
    prev_non_ws = ""
    prev_word = ""

    def can_precede_regex() -> bool:
        if not prev_non_ws:
            return True
        if prev_non_ws in "(,[=!&|?:;{}~^+-*%<>":
            return True
        if prev_word in ("return", "throw", "case", "typeof", "void", "delete", "in", "of", "else", "yield", "await"):
            return True
        return False

    while i < n:
        ch = js[i]
        nxt = js[i + 1] if i + 1 < n else ""

        if ch == "/" and nxt == "/":
            out.append("  ")
            i += 2
            while i < n and js[i] != "\n":
                out.append(" ")
                i += 1
            continue

        if ch == "/" and nxt == "*":
            out.append("  ")
            i += 2
            while i < n and not (js[i] == "*" and i + 1 < n and js[i + 1] == "/"):
                out.append("\n" if js[i] == "\n" else " ")
                i += 1
            if i < n:
                out.append("  ")
                i += 2
            continue

        if ch == "/" and can_precede_regex():
            out.append(" ")
            i += 1
            in_class = False
            while i < n:
                c = js[i]
                if c == "\\":
                    out.append("  ")
                    i += 2
                    continue
                if c == "[":
                    in_class = True
                elif c == "]":
                    in_class = False
                elif c == "/" and not in_class:
                    out.append(" ")
                    i += 1
                    while i < n and js[i].isalpha():
                        out.append(" ")
                        i += 1
                    break
                elif c == "\n":
                    break
                out.append("\n" if c == "\n" else " ")
                i += 1
            prev_non_ws = "/"
            prev_word = ""
            continue

        if ch in ("'", '"'):
            quote = ch
            out.append(" ")
            i += 1
            while i < n:
                c = js[i]
                if c == "\\":
                    out.append("  ")
                    i += 2
                    continue
                out.append("\n" if c == "\n" else " ")
                i += 1
                if c == quote:
                    break
            prev_non_ws = quote
            prev_word = ""
            continue

        if ch == "`":
            out.append(" ")
            i += 1
            while i < n:
                c = js[i]
                if c == "\\":
                    out.append("  ")
                    i += 2
                    continue
                if c == "$" and i + 1 < n and js[i + 1] == "{":
                    out.append("  ")
                    i += 2
                    tpl_brace_stack.append(1)
                    prev_non_ws = "{"
                    prev_word = ""
                    break
                out.append("\n" if c == "\n" else " ")
                i += 1
                if c == "`":
                    prev_non_ws = "`"
                    prev_word = ""
                    break
            continue

        if tpl_brace_stack:
            if ch == "{":
                tpl_brace_stack[-1] += 1
            elif ch == "}":
                tpl_brace_stack[-1] -= 1
                if tpl_brace_stack[-1] == 0:
                    tpl_brace_stack.pop()
                    out.append(" ")
                    i += 1
                    while i < n:
                        c = js[i]
                        if c == "\\":
                            out.append("  ")
                            i += 2
                            continue
                        if c == "$" and i + 1 < n and js[i + 1] == "{":
                            out.append("  ")
                            i += 2
                            tpl_brace_stack.append(1)
                            prev_non_ws = "{"
                            prev_word = ""
                            break
                        out.append("\n" if c == "\n" else " ")
                        i += 1
                        if c == "`":
                            prev_non_ws = "`"
                            prev_word = ""
                            break
                    continue

        if not ch.isspace():
            if ch.isalnum() or ch in ("_", "$"):
                prev_word = (prev_word + ch) if (prev_non_ws.isalnum() or prev_non_ws in ("_", "$")) else ch
            else:
                prev_word = ""
            prev_non_ws = ch
        out.append(ch)
        i += 1

    return "".join(out)


def extract_declared_functions(html: str) -> set:
    scripts = "\n".join(re.findall(r"<script\b[^>]*>([\s\S]*?)</script>", html, flags=re.IGNORECASE))
    cleaned = strip_js_comments_and_strings(scripts)
    funcs = set(re.findall(r"\bfunction\s+([A-Za-z_$][\w$]*)\s*\(", cleaned))
    return funcs


def validate_role_function_refs(raw_html: str, resolved_html: str, role: str) -> None:
    """Fail build if resolved output calls or references a function stripped from this role."""
    all_funcs = extract_declared_functions(raw_html)
    defined_funcs = extract_declared_functions(resolved_html)

    scripts = "\n".join(re.findall(r"<script\b[^>]*>([\s\S]*?)</script>", resolved_html, flags=re.IGNORECASE))
    cleaned_js = strip_js_comments_and_strings(scripts)
    handlers = re.findall(r"\bon[a-z]+\s*=\s*\"([^\"]*)\"", resolved_html, flags=re.IGNORECASE)
    handlers += re.findall(r"\bon[a-z]+\s*=\s*'([^']*)'", resolved_html, flags=re.IGNORECASE)
    cleaned_handlers = strip_js_comments_and_strings("\n".join(handlers))
    combined = cleaned_js + "\n" + cleaned_handlers

    referenced = set(re.findall(r"(?<![.\w$])([A-Za-z_$][\w$]*)\b(?!\s*:)", combined))
    missing = sorted((referenced & all_funcs) - defined_funcs)
    if missing:
        raise ValueError(
            f"Role '{role}' references function(s) stripped from this role: {', '.join(missing)}"
        )


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Generate role-split single-language html_page.h from firmware/index.html"
    )
    parser.add_argument(
        "--role",
        choices=list(VALID_ROLES),
        default="hub",
        help="Target firmware role (hub, node, or repeater)",
    )
    parser.add_argument(
        "--lang",
        choices=["uk", "en"],
        default="uk",
        help="Target firmware UI language (uk or en)",
    )
    parser.add_argument(
        "--app-url",
        default=os.environ.get("APP_URL", ""),
        help="Optional web app URL baked into Hub page for the Open App with MQTT settings link",
    )
    args = parser.parse_args()

    app_url = sanitize_app_url(args.app_url)
    raw_html = SRC_HTML.read_text(encoding="utf-8")
    role_html = strip_roles(raw_html, args.role)
    resolved_html = resolve_language(role_html, args.lang, app_url=app_url)
    validate_role_function_refs(raw_html, resolved_html, args.role)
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
        f"// html_page.h — Gzip-compressed Web Interface (role={args.role}, lang={args.lang}) stored in PROGMEM\n"
        f"// Auto-generated from firmware/index.html via firmware/generate_html.py --role {args.role} --lang {args.lang}\n"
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
        f"[generate_html] role={args.role} lang={args.lang} raw={len(raw_bytes)}B -> minified={len(min_bytes)}B -> gzip={len(gz_bytes)}B "
        f"({len(gz_bytes) * 100.0 / len(raw_bytes):.1f}%)"
    )


if __name__ == "__main__":
    main()
