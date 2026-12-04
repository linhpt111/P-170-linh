"""What differs between the databases a source can be.

For each one: how to check that the account cannot write, how to make the
session read-only, how to list tables and columns, how to quote a name, and
how to name column types the way the browser's DuckDB does.

The write check fails closed. An account is refused when it holds any
privilege that is not known to be read-only, or when its privileges cannot be
read at all.
"""

from __future__ import annotations

import re
from typing import Any

STATEMENT_TIMEOUT_MS = 60_000
WRITE_ACCOUNT = "These credentials can write to the database{found}. Use a SELECT-only account to connect a source."


class WriteAccessError(PermissionError):
    """The account can change the source; a source must be read with a SELECT-only account."""


# ---- PostgreSQL ---------------------------------------------------------------------------


class PostgresDialect:
    name = "postgresql"

    WRITE_ACCESS = """
    SELECT
        has_database_privilege(current_user, current_database(), 'CREATE')
        OR EXISTS (
            SELECT 1 FROM pg_namespace AS namespace
            WHERE namespace.nspname NOT IN ('pg_catalog', 'information_schema')
              AND has_schema_privilege(current_user, namespace.oid, 'CREATE')
        )
        OR EXISTS (
            SELECT 1 FROM pg_class AS relation
            JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
            WHERE relation.relkind IN ('r', 'p', 'v', 'm', 'f')
              AND namespace.nspname NOT IN ('pg_catalog', 'information_schema')
              AND (
                  has_table_privilege(current_user, relation.oid, 'INSERT')
                  OR has_table_privilege(current_user, relation.oid, 'UPDATE')
                  OR has_table_privilege(current_user, relation.oid, 'DELETE')
                  OR has_table_privilege(current_user, relation.oid, 'TRUNCATE')
              )
        )
    """

    list_tables = """
        SELECT table_schema, table_name FROM information_schema.tables
        WHERE table_type IN ('BASE TABLE', 'VIEW') AND table_schema NOT IN ('pg_catalog', 'information_schema')
        ORDER BY table_schema, table_name
    """

    list_columns = """
        SELECT table_schema, table_name, column_name, data_type FROM information_schema.columns
        WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
        ORDER BY table_schema, table_name, ordinal_position
    """

    # Orders rows at random, to sample a table larger than the import limit.
    random_order = "random()"

    # psycopg2 type codes for the common PostgreSQL types.
    TYPE_CODES = {
        16: "BOOLEAN", 20: "BIGINT", 21: "SMALLINT", 23: "INTEGER", 700: "FLOAT", 701: "DOUBLE", 1700: "DECIMAL",
        25: "VARCHAR", 1043: "VARCHAR", 1042: "VARCHAR", 19: "VARCHAR", 2950: "UUID", 114: "JSON", 3802: "JSON",
        1082: "DATE", 1114: "TIMESTAMP", 1184: "TIMESTAMP WITH TIME ZONE", 1083: "TIME", 1186: "INTERVAL",
    }

    @staticmethod
    def quote(identifier: str) -> str:
        return '"' + identifier.replace('"', '""') + '"'

    def enforce_read_only(self, dbapi_connection: Any) -> None:
        cursor = dbapi_connection.cursor()
        try:
            cursor.execute(self.WRITE_ACCESS)
            if bool(cursor.fetchone()[0]):
                raise WriteAccessError(WRITE_ACCOUNT.format(found=""))
            cursor.execute("SET default_transaction_read_only = on")
            cursor.execute(f"SET statement_timeout = {STATEMENT_TIMEOUT_MS}")
            dbapi_connection.commit()
        finally:
            cursor.close()


# ---- MySQL and MariaDB --------------------------------------------------------------------

# Privileges that cannot change data or the schema. Anything else, on any
# database but the two read-only system ones, makes the account a writer.
READ_ONLY_PRIVILEGES = frozenset(
    {
        "USAGE",
        "SELECT",
        "SHOW VIEW",
        "SHOW DATABASES",
        "SHOW_ROUTINE",
        "PROCESS",
        "CREATE TEMPORARY TABLES",
        "LOCK TABLES",
        "REPLICATION CLIENT",
        "BINLOG MONITOR",
        "SLAVE MONITOR",
        "REPLICA MONITOR",
    }
)
READ_ONLY_SCHEMAS = frozenset({"information_schema", "performance_schema"})
MYSQL_SYSTEM_SCHEMAS = "('mysql', 'information_schema', 'performance_schema', 'sys')"

_PRIVILEGE_GRANT = re.compile(r"^GRANT\s+(?P<privileges>.+?)\s+ON\s+(?P<target>\S+)\s+TO\s+", re.IGNORECASE | re.DOTALL)
_ROLE_GRANT = re.compile(r"^GRANT\s+(?P<roles>.+?)\s+TO\s+", re.IGNORECASE | re.DOTALL)
_ROLE_NAME = re.compile(r"^`[^`]+`(@`[^`]*`)?$")


def mysql_write_privileges(grant_lines: list[str]) -> set[str]:
    """The privileges in SHOW GRANTS output that could change something."""
    found: set[str] = set()
    for line in grant_lines:
        match = _PRIVILEGE_GRANT.match(line.strip())
        if not match:
            continue
        schema = match["target"].split(".")[0].strip("`'\"").lower()
        if schema in READ_ONLY_SCHEMAS:
            continue
        # Column lists, as in SELECT (`a`, `b`), hold no privilege names.
        privileges = re.sub(r"\([^)]*\)", "", match["privileges"])
        for privilege in privileges.split(","):
            name = " ".join(privilege.split()).upper()
            if name and name not in READ_ONLY_PRIVILEGES:
                found.add(name)
    return found


def mysql_granted_roles(grant_lines: list[str]) -> list[str]:
    """Roles granted to the account (GRANT `role`@`host` TO …), as the server quoted them."""
    roles: list[str] = []
    for line in grant_lines:
        text = line.strip()
        if _PRIVILEGE_GRANT.match(text):
            continue
        match = _ROLE_GRANT.match(text)
        if match:
            roles.extend(role.strip() for role in match["roles"].split(",") if role.strip())
    return roles


class MySQLDialect:
    """MySQL, and MariaDB, which speaks the same protocol."""

    name = "mysql"

    list_tables = f"""
        SELECT table_schema, table_name FROM information_schema.tables
        WHERE table_type IN ('BASE TABLE', 'VIEW') AND table_schema NOT IN {MYSQL_SYSTEM_SCHEMAS}
        ORDER BY table_schema, table_name
    """

    list_columns = f"""
        SELECT table_schema, table_name, column_name, data_type FROM information_schema.columns
        WHERE table_schema NOT IN {MYSQL_SYSTEM_SCHEMAS}
        ORDER BY table_schema, table_name, ordinal_position
    """

    random_order = "RAND()"

    # PyMySQL field type codes.
    TYPE_CODES = {
        0: "DECIMAL", 246: "DECIMAL", 1: "TINYINT", 2: "SMALLINT", 3: "INTEGER", 9: "INTEGER", 8: "BIGINT",
        13: "SMALLINT", 4: "FLOAT", 5: "DOUBLE", 10: "DATE", 14: "DATE", 11: "TIME", 7: "TIMESTAMP", 12: "TIMESTAMP",
        245: "JSON", 15: "VARCHAR", 253: "VARCHAR", 254: "VARCHAR", 247: "VARCHAR", 248: "VARCHAR", 252: "VARCHAR",
    }

    @staticmethod
    def quote(identifier: str) -> str:
        return "`" + identifier.replace("`", "``") + "`"

    def enforce_read_only(self, dbapi_connection: Any) -> None:
        cursor = dbapi_connection.cursor()
        try:
            cursor.execute("SELECT VERSION()")
            mariadb = "mariadb" in str(cursor.fetchone()[0]).lower()
            writable = mysql_write_privileges(self._grants(cursor, mariadb))
            if writable:
                raise WriteAccessError(WRITE_ACCOUNT.format(found=f" ({', '.join(sorted(writable))})"))
            cursor.execute("SET SESSION TRANSACTION READ ONLY")
            try:
                if mariadb:
                    cursor.execute(f"SET SESSION max_statement_time = {STATEMENT_TIMEOUT_MS / 1000:g}")
                else:
                    cursor.execute(f"SET SESSION max_execution_time = {STATEMENT_TIMEOUT_MS}")
            except Exception:  # noqa: BLE001 - an old server without the setting is still read-only
                pass
            dbapi_connection.commit()
        finally:
            cursor.close()

    @staticmethod
    def _grants(cursor: Any, mariadb: bool) -> list[str]:
        cursor.execute("SHOW GRANTS")
        lines = [str(row[0]) for row in cursor.fetchall()]
        roles = mysql_granted_roles(lines)
        if not roles:
            return lines
        if not all(_ROLE_NAME.match(role) for role in roles):
            raise WriteAccessError("The privileges of this account's roles could not be read. Grant SELECT to the account directly.")
        try:
            if mariadb:
                for role in roles:
                    cursor.execute(f"SHOW GRANTS FOR {role}")
                    lines += [str(row[0]) for row in cursor.fetchall()]
            else:
                cursor.execute(f"SHOW GRANTS FOR CURRENT_USER() USING {', '.join(roles)}")
                lines += [str(row[0]) for row in cursor.fetchall()]
        except Exception as error:  # noqa: BLE001 - unreadable role privileges fail closed
            raise WriteAccessError(
                "The privileges of this account's roles could not be read. Grant SELECT to the account directly."
            ) from error
        return lines


DIALECTS = {"postgresql": PostgresDialect(), "mysql": MySQLDialect(), "mariadb": MySQLDialect()}


def dialect_for(database_type: str):
    return DIALECTS[database_type]


def type_name(dialect: Any, description: Any) -> str:
    """The DuckDB name for a DB-API column description's type code."""
    code = getattr(description, "type_code", None)
    if code is None and isinstance(description, (tuple, list)) and len(description) > 1:
        code = description[1]
    return dialect.TYPE_CODES.get(code, "VARCHAR")
