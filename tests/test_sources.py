"""Source settings and the MySQL/MariaDB privilege reading, without a database.

The same rules are exercised against real servers in tests/integration.
"""

import pytest
from pydantic import ValidationError

from src.models.sources import DatabaseConnectionConfig
from src.sources.connection import build_connection_details
from src.sources.database import DatabaseSource, friendly_error
from src.sources.dialects import mysql_granted_roles, mysql_write_privileges


def test_each_type_gets_its_own_port_unless_one_is_given():
    assert DatabaseConnectionConfig(type="postgresql", host="db").port == 5432
    assert DatabaseConnectionConfig(type="mysql", host="db").port == 3306
    assert DatabaseConnectionConfig(type="mariadb", host="db").port == 3306
    assert DatabaseConnectionConfig(type="mysql", host="db", port=3307).port == 3307


def test_unknown_types_and_cloud_sign_in_for_mysql_are_refused():
    with pytest.raises(ValidationError):
        DatabaseConnectionConfig(type="sql_server", host="db")
    with pytest.raises(ValidationError):
        DatabaseConnectionConfig(type="mariadb", host="db", auth_type="aws_iam")


def test_each_type_gets_its_driver_and_mysql_its_tls_settings():
    def details(**values):
        return build_connection_details(DatabaseConnectionConfig(host="db.example.com", username="reader", password="p@ss", database="shop", **values))

    assert details(type="postgresql").url.startswith("postgresql+psycopg2://reader:p%40ss@db.example.com:5432/shop")
    mysql = details(type="mysql")
    assert mysql.url == "mysql+pymysql://reader:p%40ss@db.example.com:3306/shop?charset=utf8mb4"
    assert "ssl" not in mysql.connect_args
    assert details(type="mariadb").url.startswith("mariadb+pymysql://")
    assert details(type="mysql", ssl_mode="require").connect_args["ssl"] == {"verify_mode": "none"}
    assert details(type="mysql", ssl_mode="verify-full", ssl_root_cert_path="/ca.pem").connect_args["ssl"] == {
        "ca": "/ca.pem",
        "check_hostname": True,
    }


MYSQL_READER = [
    "GRANT USAGE ON *.* TO `reader`@`%`",
    "GRANT SELECT ON `shop`.* TO `reader`@`%`",
    "GRANT SELECT (`id`, `region`) ON `crm`.`customers` TO `reader`@`%`",
    "GRANT SHOW VIEW, SELECT ON `report`.* TO `reader`@`%`",
]


def test_select_and_show_grants_count_as_read_only():
    assert mysql_write_privileges(MYSQL_READER) == set()
    # MariaDB prints the password hash on the usage line.
    assert mysql_write_privileges(["GRANT USAGE ON *.* TO `reader`@`%` IDENTIFIED BY PASSWORD '*AB12'"]) == set()


def test_any_other_privilege_makes_a_writer():
    assert mysql_write_privileges(["GRANT ALL PRIVILEGES ON `shop`.* TO `writer`@`%`"]) == {"ALL PRIVILEGES"}
    assert mysql_write_privileges(["GRANT SELECT, INSERT, UPDATE ON `shop`.* TO `w`@`%`"]) == {"INSERT", "UPDATE"}
    assert mysql_write_privileges(["GRANT EXECUTE ON `shop`.* TO `w`@`%`"]) == {"EXECUTE"}
    assert mysql_write_privileges(["GRANT PROXY ON ''@'' TO 'root'@'localhost' WITH GRANT OPTION"]) == {"PROXY"}
    # MySQL 8 lists dynamic privileges by name; unknown ones fail closed.
    assert "BACKUP_ADMIN" in mysql_write_privileges(["GRANT BACKUP_ADMIN,BINLOG_ADMIN ON *.* TO `root`@`localhost`"])


def test_grants_on_the_read_only_system_schemas_are_ignored():
    assert mysql_write_privileges(["GRANT SELECT, UPDATE ON `performance_schema`.* TO `reader`@`%`"]) == set()


def test_roles_are_found_in_both_spellings():
    assert mysql_granted_roles(MYSQL_READER) == []
    assert mysql_granted_roles(["GRANT `analyst`@`%`,`auditor`@`%` TO `reader`@`%`"]) == ["`analyst`@`%`", "`auditor`@`%`"]
    assert mysql_granted_roles(["GRANT `analyst` TO `reader`@`%`"]) == ["`analyst`"]


def test_pymysql_errors_read_as_a_sentence():
    error = Exception("(pymysql.err.OperationalError) (1792, 'Cannot execute statement in a READ ONLY transaction.')")
    assert friendly_error(error) == "Cannot execute statement in a READ ONLY transaction."


@pytest.mark.parametrize(("kind", "shuffle"), [("postgresql", "random()"), ("mysql", "RAND()"), ("mariadb", "RAND()")])
def test_a_table_over_the_limit_is_sampled_at_random(kind, shuffle):
    # No server is contacted: building the engine does not connect.
    source = DatabaseSource(DatabaseConnectionConfig(type=kind, host="db", database="shop", username="reader", password="x"))
    whole, how = source.select_table("orders", "shop", 100, total=80)
    assert how is None and "ORDER BY" not in whole
    sampled, how = source.select_table("orders", "shop", 100, total=5_000)
    assert how == "random" and sampled.endswith(f"ORDER BY {shuffle} LIMIT 100")
    first, how = source.select_table("orders", "shop", 100, total=None)
    assert how == "first" and "ORDER BY" not in first
