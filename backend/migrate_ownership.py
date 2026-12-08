"""Explicit offline migration; default mode only reads an initialized database."""
import argparse
import json
from pathlib import Path
import sqlite3
import sys

import server
import ownership


def main():
    parser = argparse.ArgumentParser(description="Явное назначение владельцев старых историй")
    parser.add_argument("--database", type=Path, required=True)
    parser.add_argument("--assignments", type=Path)
    parser.add_argument("--reason")
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    if args.apply != (args.assignments is not None) or (args.apply and not args.reason):
        parser.error("Для записи одновременно нужны --apply, --assignments и --reason")
    database = args.database.resolve(strict=True)
    if not database.is_file():
        parser.error("Ожидается существующий файл базы")
    mode = "rw" if args.apply else "ro"
    with sqlite3.connect(database.as_uri() + "?mode=" + mode, uri=True, isolation_level=None) as db:
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        if not ownership.table_exists(db, "story_account_owners"):
            raise ValueError("Сначала подготовьте схему новым API на согласованной копии базы")
        if args.apply:
            assignments = json.loads(args.assignments.read_text(encoding="utf-8"))
            ownership.apply_assignments(db, assignments, args.reason)
            print(json.dumps({"applied": len(assignments)}))
        else:
            db.execute("BEGIN")
            print(json.dumps(ownership.migration_plan(db), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, sqlite3.Error) as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
