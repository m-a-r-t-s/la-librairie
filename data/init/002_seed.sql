-- Sample data for development and testing.
-- Work IDs should be checked against Open Library once search is working.

INSERT INTO users (username, email) VALUES
  ('reader1', 'reader1@example.com');

INSERT INTO books (work_id, title, authors, cover_id, subjects, first_publish_year, page_count) VALUES
  ('OL27448W', 'The Lord of the Rings', ARRAY['J.R.R. Tolkien'], 14625765,
     '["Fantasy", "Adventure"]', 1954, 1178),
  ('OL82563W', 'Harry Potter and the Philosopher''s Stone', ARRAY['J.K. Rowling'], 10521270,
     '["Fantasy", "Magic"]', 1997, 223),
  -- Edge case: missing authors and no cover
  ('OL999001W', 'Untitled Field Notes', '{}', NULL, '[]', NULL, NULL);

INSERT INTO shelves (user_id, name) VALUES
  (1, 'Favorites'),
  (1, 'To Read'),
  (1, 'Book Club');          -- Edge case: empty shelf (no entries below)

INSERT INTO shelf_entries (shelf_id, work_id, status, rating, notes) VALUES
  (1, 'OL27448W', 'read', 5, 'Loved the worldbuilding.'),
  (1, 'OL82563W', 'read', 4, NULL),
  (2, 'OL999001W', 'want_to_read', NULL, NULL);