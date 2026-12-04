-- Test data and accounts for the MySQL source tests.
CREATE TABLE shop.orders (
    id INT PRIMARY KEY,
    region VARCHAR(20),
    amount DECIMAL(10, 2),
    placed_at DATETIME,
    note TEXT
);
INSERT INTO shop.orders VALUES
    (1, 'North', 10.50, '2024-01-02 10:00:00', 'gift'),
    (2, 'South', 7.25, '2024-01-03 11:30:00', NULL),
    (3, 'North', 12.00, '2024-01-04 12:45:00', 'promo');

-- SELECT only.
CREATE USER 'reader'@'%' IDENTIFIED BY 'reader-pass';
GRANT SELECT ON shop.* TO 'reader'@'%';

-- Everything on the database: must be refused.
CREATE USER 'writer'@'%' IDENTIFIED BY 'writer-pass';
GRANT ALL PRIVILEGES ON shop.* TO 'writer'@'%';

-- SELECT through a role.
CREATE ROLE 'analyst';
GRANT SELECT ON shop.* TO 'analyst';
CREATE USER 'role_reader'@'%' IDENTIFIED BY 'role-pass';
GRANT 'analyst' TO 'role_reader'@'%';
SET DEFAULT ROLE 'analyst' TO 'role_reader'@'%';

-- INSERT through a role: must be refused.
CREATE ROLE 'editor';
GRANT SELECT, INSERT ON shop.* TO 'editor';
CREATE USER 'role_writer'@'%' IDENTIFIED BY 'role-pass';
GRANT 'editor' TO 'role_writer'@'%';
SET DEFAULT ROLE 'editor' TO 'role_writer'@'%';
