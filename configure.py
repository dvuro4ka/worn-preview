"""Добавляет в HTML-сборку только общедоступный браузерный ключ."""
import os
from pathlib import Path
import re

root = Path(__file__).resolve().parent
key = os.environ.get("WORN_BROWSER_KEY", "")
if not re.fullmatch(r"sb_publishable_[A-Za-z0-9_-]+", key):
    raise SystemExit("Expected a Supabase publishable key")
example = (root / "config.example.js").read_text(encoding="utf-8")
field = 'SUPABASE_ANON_KEY: ""'
if example.count(field) != 1:
    raise SystemExit("Check config.example.js")
data = example.replace(field, f'SUPABASE_ANON_KEY: "{key}"')
for folder in ("dima", "studio", "carousel"):
    (root / "site" / folder / "config.js").write_text(data, encoding="utf-8")
