#!/usr/bin/env bash
# Keep mac/Localization/Localizable.xcstrings (every word the app shows, with its translations) in step with the code.
# Usage: mac/Scripts/strings.sh [--check]
#   no flag   pull every string out of the Swift code (the compiler lists them) and add new ones to the catalog
#   --check   the same, then list strings with no translation and exit 1 if there are any
# Translate: edit the catalog (Xcode opens it as a table) or ask Claude to fill the "zh-Hant" entries.
set -euo pipefail
cd "$(dirname "$0")/.."

CATALOG="Localization/Localizable.xcstrings"
WORK="build/strings"
# A fresh build each time: a cached build skips files that didn't change and lists none of their strings.
rm -rf "$WORK"
mkdir -p "$WORK/data"
# The compiler writes one .stringsdata per file: each Text("…"), Button("…"), Label, help(…) and so on.
swift build --build-path "$WORK/build" -Xswiftc -emit-localized-strings -Xswiftc -emit-localized-strings-path -Xswiftc "$WORK/data" >/dev/null
xcrun xcstringstool sync "$CATALOG" --stringsdata "$WORK"/data/*.stringsdata

if [[ "${1:-}" == "--check" ]]; then
  # Switching the language in place needs every String(localized:) to look in the picked language (Language.swift).
  if grep -rn 'String(localized: ' Sources | grep -v 'bundle: .picked' | grep -v '^[^:]*:[0-9]*: *///'; then
    echo "add bundle: .picked to the String(localized:) above, or it stays in the launch language" >&2
    exit 1
  fi
  python3 - "$CATALOG" <<'PY'
import json, re, sys
catalog = json.load(open(sys.argv[1]))
languages = ["zh-Hant"]
ARG = re.compile(r"%(?:(\d+)\$)?(lld|@|\.1f|d|f)")

def argument_problem(key, value):
    """A translation must use the key's arguments with the same types (it may skip or reorder them), or the app
    shows garbage or crashes."""
    kinds = [m.group(2) for m in ARG.finditer(key)]
    found = list(ARG.finditer(value))
    numbered = [m.group(1) for m in found]
    if any(numbered) and not all(numbered):
        return "mix of numbered and plain arguments"
    for i, m in enumerate(found):
        n = int(m.group(1)) - 1 if m.group(1) else i
        if n >= len(kinds) or kinds[n] != m.group(2):
            return f"argument {n + 1} should be %{kinds[n] if n < len(kinds) else 'nothing'}"
    if key.count("%%") != value.count("%%"):
        return "a different number of %% signs"
    return None
missing = []
for key, entry in catalog["strings"].items():
    if not re.search(r"[A-Za-z]{2}", re.sub(r"%(\d+\$)?(lld|@|d|f|\.\d+f)", "", key)):
        continue  # only numbers and symbols, like "%@ · %@": nothing to translate
    if entry.get("shouldTranslate") is False or entry.get("extractionState") == "stale":
        continue  # marked as not for translating, or the code no longer shows it
    for lang in languages:
        unit = entry.get("localizations", {}).get(lang, {}).get("stringUnit", {})
        if unit.get("state") != "translated" or not unit.get("value"):
            missing.append(f"{lang}: {key}")
        elif problem := argument_problem(key, unit["value"]):
            missing.append(f"{lang}: {key} -> {unit['value']} ({problem})")
for m in missing:
    print(m)
if missing:
    print(f"{len(missing)} string(s) need a translation in {sys.argv[1]}", file=sys.stderr)
    sys.exit(1)
print("Every string is translated.")
PY
fi
