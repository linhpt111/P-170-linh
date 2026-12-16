"""Build the pool of worked examples the assistant picks from (dynamic few-shot, item C3).

usage: python eval/spider/examples.py <spider_data.zip>

Run prepare_relations.py first: it exports the Spider train databases to
eval/spider/.data/db-train/, and every example here is checked to run on them in DuckDB.

Writes frontend/public/examples/spider-train.json: the questions of Spider's training set with
their gold SQL, in DuckDB's dialect (a string Spider writes in double quotes is put in single
quotes, as prepare.py does), and for each database the words of its table and column names, which
the app masks in a question before it compares questions (frontend/src/assistant/examples.js).

The training databases are not the dev databases (prepare_relations.py leaves those out), so no example comes from a database the assistant is evaluated on. Spider is by Yu et al.
(2018), CC BY-SA 4.0; the file says so.
"""

import hashlib
import json
import re
import sys
import threading
import zipfile
from pathlib import Path

import duckdb

sys.path.insert(0, str(Path(__file__).resolve().parent))
from prepare import SHA256, single_quoted  # noqa: E402

HERE = Path(__file__).resolve().parent
DATA = HERE / ".data" / "db-train"
OUT = HERE.parents[1] / "frontend" / "public" / "examples" / "spider-train.json"
TIMEOUT_S = 10


def words(name):
    """The words of a table or column name: snake_case, camelCase and spaces split, lower case."""
    spaced = re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", name)
    return [part.lower() for part in re.split(r"[^A-Za-z0-9]+", spaced) if part]


def runs(con, sql):
    """True when DuckDB runs the query within TIMEOUT_S."""
    timer = threading.Timer(TIMEOUT_S, con.interrupt)
    timer.start()
    try:
        con.execute(sql).fetchmany(1)
        return True
    except Exception:  # noqa: BLE001 - an example DuckDB cannot run is left out
        return False
    finally:
        timer.cancel()


def main():
    zip_path = Path(sys.argv[1])
    digest = hashlib.sha256(zip_path.read_bytes()).hexdigest()
    if digest != SHA256:
        sys.exit(f"checksum mismatch: {digest}")
    with zipfile.ZipFile(zip_path) as archive:
        train = json.loads(archive.read("spider_data/train_spider.json")) + json.loads(archive.read("spider_data/train_others.json"))
        schemas = {item["db_id"]: item for item in json.loads(archive.read("spider_data/tables.json"))}

    available = {path.name for path in DATA.iterdir() if path.is_dir()}
    dbs, items, seen = [], [], set()
    left_out = {"database not exported": 0, "does not run in DuckDB": 0, "duplicate": 0}
    by_db = {}
    for db in sorted({item["db_id"] for item in train}):
        if db not in available:
            left_out["database not exported"] += sum(item["db_id"] == db for item in train)
            continue
        schema = schemas[db]
        names = schema["table_names_original"] + [column for _, column in schema["column_names_original"] if column != "*"]
        identifiers = {name.lower() for name in names}
        con = duckdb.connect()
        con.execute("SET threads = 1")
        for table in (DATA / db).glob("*.parquet"):
            con.execute(f'CREATE VIEW "{table.stem}" AS SELECT * FROM read_parquet(\'{table.as_posix()}\')')
        index = len(dbs)
        dbs.append({"id": db, "words": sorted({word for name in names for word in words(name)})})
        for item in train:
            if item["db_id"] != db:
                continue
            question = " ".join(item["question"].split())
            sql = " ".join(single_quoted(item["query"], identifiers).split()).rstrip("; ")
            if (question.lower(), sql.lower()) in seen:
                left_out["duplicate"] += 1
                continue
            seen.add((question.lower(), sql.lower()))
            if not runs(con, sql):
                left_out["does not run in DuckDB"] += 1
                continue
            items.append([question, sql, index])
            by_db[db] = by_db.get(db, 0) + 1
        con.close()

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(
        json.dumps(
            {
                "source": "Spider training set (Yu et al., 2018, https://yale-lily.github.io/spider), CC BY-SA 4.0; SQL adapted to DuckDB",
                "databases": dbs,
                "examples": items,
            },
            ensure_ascii=False,
            separators=(",", ":"),
        ),
        encoding="utf-8",
    )
    print(f"train questions {len(train)}, examples {len(items)} from {len(by_db)} databases, {OUT.stat().st_size // 1024} KB")
    print("left out:", json.dumps(left_out))


if __name__ == "__main__":
    main()
