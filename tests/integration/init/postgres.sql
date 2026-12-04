-- Test data and accounts for the PostgreSQL source tests.
CREATE TABLE public.orders (
    id integer PRIMARY KEY,
    region text,
    amount numeric(10, 2),
    placed_at timestamp,
    note text
);
INSERT INTO public.orders VALUES
    (1, 'North', 10.50, '2024-01-02 10:00:00', 'gift'),
    (2, 'South', 7.25, '2024-01-03 11:30:00', NULL),
    (3, 'North', 12.00, '2024-01-04 12:45:00', 'promo');

-- SELECT only.
CREATE ROLE reader LOGIN PASSWORD 'reader-pass';
GRANT CONNECT ON DATABASE shop TO reader;
GRANT USAGE ON SCHEMA public TO reader;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO reader;

-- Can change the table: must be refused.
CREATE ROLE writer LOGIN PASSWORD 'writer-pass';
GRANT CONNECT ON DATABASE shop TO writer;
GRANT USAGE, CREATE ON SCHEMA public TO writer;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO writer;

-- SELECT through a group role.
CREATE ROLE analysts NOLOGIN;
GRANT USAGE ON SCHEMA public TO analysts;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO analysts;
CREATE ROLE role_reader LOGIN PASSWORD 'role-pass' IN ROLE analysts;
GRANT CONNECT ON DATABASE shop TO role_reader;

-- INSERT through a group role: must be refused.
CREATE ROLE editors NOLOGIN;
GRANT USAGE ON SCHEMA public TO editors;
GRANT SELECT, INSERT ON ALL TABLES IN SCHEMA public TO editors;
CREATE ROLE role_writer LOGIN PASSWORD 'role-pass' IN ROLE editors;
GRANT CONNECT ON DATABASE shop TO role_writer;
