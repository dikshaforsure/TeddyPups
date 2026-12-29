SELECT c.id,
       c.name,
       c.phone,
       count(*) AS order_count,
       sum(o.total_paise) / 100 AS total_rupees
FROM customers AS c
LEFT JOIN orders AS o ON o.customer_id = c.id
WHERE o.created_at >= now() - interval '1 year'
GROUP BY c.id, c.name, c.phone
ORDER BY total_rupees DESC;
