"""Prepare a Spider dev subset for the assistant evaluation.

usage: python eval/spider/prepare.py <spider_data.zip> [n] [seed] [out]

The zip is the Spider release re-hosted at huggingface.co/datasets/HAL-9001/spider-databases
(checked against its published SHA-256). Spider is by Yu et al. (2018), CC BY-SA 4.0.

Writes eval/spider/.data/ (not committed):
  db/<db_id>/<table>.parquet   every table of every dev database, exported through DuckDB
  sample.json                  n questions drawn with `seed` from the eligible ones (or [out])

With the same seed a larger sample holds the smaller one: random.sample draws its first n
items the same way for any size up to the population, so sample-300.json contains the 100
questions of sample.json and results on the two can be compared question by question.

A question is eligible when its gold SQL runs on the original SQLite database and on the
Parquet copies in DuckDB (the engine the app uses) with the same result, and that result has
1 to 200 rows (the assistant shows at most 200). This leaves out gold queries whose meaning
depends on a SQLite quirk, so a mismatch in the evaluation is the assistant's, not the dialect's.
"""

import hashlib
import json
import random
import re
import sqlite3
import sys
import zipfile
from pathlib import Path

import duckdb

SHA256 = "00636695dabed6b5f4b8328a16b13e069a2f16591d5efcce57660669c85b121b"
OUT = Path(__file__).resolve().parent / ".data"


def norm(value):
    """The same normalisation as eval/match.mjs: numbers to two decimals, text trimmed."""
    if value is None:
        return "∅"
    if isinstance(value, bool):
        return str(value).lower()
    if isinstance(value, (int, float)):
        number = float(value)
    else:
        text = str(value).strip()
        try:
            number = float(text) if text.replace(".", "", 1).lstrip("-").isdigit() else None
        except ValueError:
            number = None
        if number is None:
            return text
    if number.is_integer():
        return str(int(number))
    fixed = f"{number:.2f}"
    return "0.00" if fixed == "-0.00" else fixed


def single_quoted(sql, identifiers):
    """Spider writes many string constants in double quotes, which SQLite accepts but DuckDB reads
    as identifiers. A double-quoted token that names no table or column becomes a string."""
    def swap(match):
        inner = match.group(1)
        if inner.lower() in identifiers:
            return match.group(0)
        return "'" + inner.replace("'", "''") + "'"
    return re.sub(r'"([^"]*)"', swap, sql)


def repair_text(path):
    """A few Spider strings are not valid UTF-8 (wta_1 has "Albarrac\\xe3\\x8dn"), which the browser's
    DuckDB refuses to read. They are replaced in the working copy the way the gold queries read them
    (UTF-8 with errors="replace"), so both sides see the same text. Returns the number of cells changed."""
    lite = sqlite3.connect(path)
    tables = [row[0] for row in lite.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")]
    lite.text_factory = bytes
    changed = 0
    for table in tables:
        columns = [row[1].decode() for row in lite.execute(f'PRAGMA table_info("{table}")')]
        for column in columns:
            for rowid, raw in lite.execute(f'SELECT rowid, "{column}" FROM "{table}" WHERE typeof("{column}") = \'text\'').fetchall():
                try:
                    raw.decode("utf-8")
                except UnicodeDecodeError:
                    lite.execute(f'UPDATE "{table}" SET "{column}" = ? WHERE rowid = ?', (raw.decode("utf-8", errors="replace"), rowid))
                    changed += 1
    lite.commit()
    lite.close()
    return changed


def same(rows_a, rows_b, ordered):
    a = ["\u0002".join(norm(v) for v in row) for row in rows_a]
    b = ["\u0002".join(norm(v) for v in row) for row in rows_b]
    return a == b if ordered else sorted(a) == sorted(b)


def main():
    zip_path = Path(sys.argv[1])
    n = int(sys.argv[2]) if len(sys.argv) > 2 else 100
    seed = int(sys.argv[3]) if len(sys.argv) > 3 else 2026
    out_name = sys.argv[4] if len(sys.argv) > 4 else "sample.json"
    digest = hashlib.sha256(zip_path.read_bytes()).hexdigest()
    if digest != SHA256:
        sys.exit(f"checksum mismatch: {digest}")

    with zipfile.ZipFile(zip_path) as archive:
        dev = json.loads(archive.read("spider_data/dev.json"))
        dbs = sorted({item["db_id"] for item in dev})
        sqlite_dir = OUT / "sqlite"
        sqlite_dir.mkdir(parents=True, exist_ok=True)
        repaired = {}
        for db in dbs:
            (sqlite_dir / f"{db}.sqlite").write_bytes(archive.read(f"spider_data/database/{db}/{db}.sqlite"))
            changed = repair_text(sqlite_dir / f"{db}.sqlite")
            if changed:
                repaired[db] = changed
        print("strings that were not valid UTF-8, replaced:", json.dumps(repaired))

    con = duckdb.connect()
    con.execute("INSTALL sqlite; LOAD sqlite;")
    tables = {}
    identifiers = {}
    for db in dbs:
        target = OUT / "db" / db
        target.mkdir(parents=True, exist_ok=True)
        con.execute(f"ATTACH '{(sqlite_dir / f'{db}.sqlite').as_posix()}' AS src (TYPE sqlite, READ_ONLY)")
        names = [row[0] for row in con.execute(
            "SELECT table_name FROM information_schema.tables WHERE table_catalog = 'src'").fetchall()]
        for name in names:
            path = (target / f"{name}.parquet").as_posix()
            try:
                con.execute(f'COPY (SELECT * FROM src."{name}") TO \'{path}\' (FORMAT parquet)')
            except duckdb.Error:
                # A column whose values do not match its declared type: keep it as text.
                con.execute("SET sqlite_all_varchar = true")
                con.execute(f'COPY (SELECT * FROM src."{name}") TO \'{path}\' (FORMAT parquet)')
                con.execute("SET sqlite_all_varchar = false")
        con.execute("DETACH src")
        tables[db] = names
        identifiers[db] = {name.lower() for name in names}
        for name in names:
            for (column,) in con.execute(f"SELECT name FROM parquet_schema('{(target / f'{name}.parquet').as_posix()}')").fetchall():
                identifiers[db].add(str(column).lower())

    eligible = []
    reasons = {"error in SQLite or DuckDB": 0, "no rows or over 200 rows": 0, "SQLite and DuckDB disagree": 0}
    for index, item in enumerate(dev):
        db, sql = item["db_id"], item["query"]
        ordered = "order by" in sql.lower()
        duck_sql = single_quoted(sql, identifiers[db])
        try:
            lite = sqlite3.connect(sqlite_dir / f"{db}.sqlite")
            lite.text_factory = lambda raw: raw.decode("utf-8", errors="replace")
            gold_lite = lite.execute(sql).fetchall()
            lite.close()
            duck = duckdb.connect()
            duck.execute("SET threads = 1")  # one thread, as in the browser: the same rows every run
            for name in tables[db]:
                duck.execute(f'CREATE VIEW "{name}" AS SELECT * FROM read_parquet(\'{(OUT / "db" / db / f"{name}.parquet").as_posix()}\')')
            gold_duck = duck.execute(duck_sql).fetchall()
            duck.close()
        except Exception:  # noqa: BLE001 - a gold query that does not run in both engines is left out
            reasons["error in SQLite or DuckDB"] += 1
            continue
        if not 1 <= len(gold_lite) <= 200:
            reasons["no rows or over 200 rows"] += 1
        elif not same(gold_lite, gold_duck, ordered):
            reasons["SQLite and DuckDB disagree"] += 1
        else:
            eligible.append({"id": f"dev-{index:04d}", "db_id": db, "question": item["question"], "gold": duck_sql,
                             "ordered": ordered, "tables": tables[db]})

    sample = sorted(random.Random(seed).sample(eligible, n), key=lambda item: (item["db_id"], item["id"]))
    (OUT / out_name).write_text(json.dumps({"seed": seed, "eligible": len(eligible), "dev_total": len(dev),
                                                  "left_out": reasons, "repaired_strings": repaired, "questions": sample},
                                                 ensure_ascii=False, indent=1), encoding="utf-8")
    by_db = {}
    for item in sample:
        by_db[item["db_id"]] = by_db.get(item["db_id"], 0) + 1
    print(f"dev questions {len(dev)}, eligible {len(eligible)}, sampled {len(sample)} from {len(by_db)} databases")
    print("left out:", json.dumps(reasons))
    print(json.dumps(by_db))


if __name__ == "__main__":
    main()
