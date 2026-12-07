"""Prepare the Spider databases for scoring the relationships the app finds between tables.

usage: python eval/spider/prepare_relations.py <spider_data.zip>

Run prepare.py first: the dev databases are read from what it wrote. This script adds
  db-train/<db_id>/<table>.parquet   every table of every train database not in dev
  foreign_keys.json                  the foreign keys Spider declares for each database (tables.json)
to eval/spider/.data/ (not committed). The rules in frontend/src/engine/relations.js were tuned on
the dev databases only, so the train databases score them on data they have not seen.
"""

import hashlib
import json
import sys
import zipfile
from pathlib import Path

import duckdb
from prepare import OUT, SHA256, repair_text


def main():
    zip_path = Path(sys.argv[1])
    if hashlib.sha256(zip_path.read_bytes()).hexdigest() != SHA256:
        sys.exit("checksum mismatch")
    with zipfile.ZipFile(zip_path) as archive:
        dev = {item["db_id"] for item in json.loads(archive.read("spider_data/dev.json"))}
        specs = {spec["db_id"]: spec for spec in json.loads(archive.read("spider_data/tables.json"))}
        members = set(archive.namelist())
        keys = {}
        for db, spec in sorted(specs.items()):
            columns, tables = spec["column_names_original"], spec["table_names_original"]
            pairs = sorted({tuple([tables[columns[a][0]], columns[a][1], tables[columns[b][0]], columns[b][1]])
                            for a, b in spec["foreign_keys"]})
            keys[db] = {"split": "dev" if db in dev else "train", "foreign_keys": [list(pair) for pair in pairs]}

        work = OUT / "sqlite-train"
        work.mkdir(parents=True, exist_ok=True)
        con = duckdb.connect()
        con.execute("INSTALL sqlite; LOAD sqlite;")
        exported = 0
        for db in sorted(db for db in specs if db not in dev):
            member = f"spider_data/database/{db}/{db}.sqlite"
            if member not in members:
                keys[db]["missing"] = True
                continue
            path = work / f"{db}.sqlite"
            path.write_bytes(archive.read(member))
            repair_text(path)
            target = OUT / "db-train" / db
            target.mkdir(parents=True, exist_ok=True)
            con.execute(f"ATTACH '{path.as_posix()}' AS src (TYPE sqlite, READ_ONLY)")
            names = [row[0] for row in con.execute(
                "SELECT table_name FROM information_schema.tables WHERE table_catalog = 'src'").fetchall()]
            for name in names:
                out = (target / f"{name}.parquet").as_posix()
                try:
                    con.execute(f'COPY (SELECT * FROM src."{name}") TO \'{out}\' (FORMAT parquet)')
                except duckdb.Error:
                    # A column whose values do not match its declared type: keep the table as text, as prepare.py does.
                    con.execute("SET sqlite_all_varchar = true")
                    con.execute(f'COPY (SELECT * FROM src."{name}") TO \'{out}\' (FORMAT parquet)')
                    con.execute("SET sqlite_all_varchar = false")
            con.execute("DETACH src")
            path.unlink()
            exported += 1
    (OUT / "foreign_keys.json").write_text(json.dumps(keys, indent=1), encoding="utf-8")
    total = {split: sum(len(v["foreign_keys"]) for v in keys.values() if v["split"] == split and not v.get("missing"))
             for split in ("dev", "train")}
    print(f"train databases exported {exported}; declared foreign keys: {total}")


if __name__ == "__main__":
    main()
