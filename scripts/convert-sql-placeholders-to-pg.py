#!/usr/bin/env python3
"""Convert SQLite '?' / '?N' placeholders to Postgres '$N' in SQL-looking Rust strings."""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "backend" / "src"
SQL_HINT = re.compile(
    r"\b(SELECT|INSERT|UPDATE|DELETE|WITH|CREATE|ALTER|DROP)\b", re.I
)


def convert_sql(sql: str) -> str:
    # ?12 → $12 first
    sql = re.sub(r"\?(\d+)", r"$\1", sql)
    out: list[str] = []
    i = 0
    next_n = 1
    while i < len(sql):
        ch = sql[i]
        if ch == "?":
            out.append(f"${next_n}")
            next_n += 1
            i += 1
            continue
        if ch == "$" and i + 1 < len(sql) and sql[i + 1].isdigit():
            j = i + 1
            while j < len(sql) and sql[j].isdigit():
                j += 1
            num = int(sql[i + 1 : j])
            out.append(f"${num}")
            next_n = max(next_n, num + 1)
            i = j
            continue
        out.append(ch)
        i += 1
    return "".join(out)


def process_file(path: Path) -> bool:
    text = path.read_text(encoding="utf-8")
    original = text

    def maybe(body: str) -> str:
        if "?" not in body:
            return body
        if not SQL_HINT.search(body):
            return body
        return convert_sql(body)

    def repl_raw_hash(m: re.Match) -> str:
        body = maybe(m.group(1))
        return f'r#"{body}"#'

    def repl_raw(m: re.Match) -> str:
        body = maybe(m.group(1))
        return f'r"{body}"'

    def repl_norm(m: re.Match) -> str:
        body = m.group(1)
        # unescape for convert, then keep as original escaping if unchanged path
        raw_body = bytes(body, "utf-8").decode("unicode_escape") if "\\" in body else body
        # Safer: operate on body as written (SQL rarely needs escapes)
        new_body = maybe(body)
        return f'"{new_body}"'

    text = re.sub(r'r#"(.*?)"#', repl_raw_hash, text, flags=re.S)
    text = re.sub(r'r"((?:[^"\\]|\\.)*)"', repl_raw, text)
    text = re.sub(r'"((?:[^"\\]|\\.)*)"', repl_norm, text)

    if text != original:
        path.write_text(text, encoding="utf-8", newline="\n")
        return True
    return False


def main() -> int:
    changed = 0
    for path in sorted(ROOT.rglob("*.rs")):
        if process_file(path):
            print(f"updated {path.relative_to(ROOT.parent.parent)}")
            changed += 1
    print(f"done: {changed} files")
    return 0


if __name__ == "__main__":
    sys.exit(main())
