-- Each statement below should FAIL. 
-- Run manually to demonstrate the constraints:
--   docker exec -i librairie-db psql -U librairie -d librairie < backend/db/tests/invalid_samples.sql

-- Duplicate shelf entry -> unique violation (API returns 409)
INSERT INTO shelf_entries (shelf_id, work_id, status) VALUES (1, 'OL27448W', 'read');

-- Rating outside 1-5 -> CHECK violation (API returns 400)
INSERT INTO shelf_entries (shelf_id, work_id, status, rating) VALUES (2, 'OL82563W', 'read', 6);

-- Invalid status -> CHECK violation (API returns 400)
INSERT INTO shelf_entries (shelf_id, work_id, status) VALUES (3, 'OL82563W', 'finished');