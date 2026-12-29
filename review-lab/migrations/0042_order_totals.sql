BEGIN;

ALTER TABLE orders ADD COLUMN total_paise bigint;

UPDATE orders SET total_paise = total_rupees * 100;

ALTER TABLE orders ALTER COLUMN total_paise SET NOT NULL;

CREATE INDEX orders_customer_created_idx ON orders (customer_id, created_at);

ALTER TABLE customers DROP COLUMN phone;

COMMIT;
