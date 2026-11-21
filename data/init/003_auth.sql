-- Authentication (Phase III): password hashes and roles for users.
-- Runs after 001_schema.sql and 002_seed.sql when the database is first created.
-- On an existing database (e.g. Render), run this file once by hand.

ALTER TABLE users
  ADD COLUMN password_hash TEXT,
  ADD COLUMN role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin'));

-- Development accounts. Passwords (development only, never use in production):
--   reader1 / reader1-password      admin / admin-password
-- Hashes made with helpers/password.js (scrypt$<salt>$<hash>).
UPDATE users SET password_hash = 'scrypt$003878cf737f171bbd992fe80207fee8$9763f5a5c1f8c4a7fd590075d960a77e2124e4441c1a964aa2a756f1ff212e1c2daedd3bf05422acbfd2c467a6a5c6169439832482f2532cf9b1518643c548cc'
 WHERE username = 'reader1';

INSERT INTO users (username, email, password_hash, role) VALUES
  ('admin', 'admin@example.com',
   'scrypt$6bd6885f37384c4bb6e8ca84c2d55e6d$78cc3bf0c92ebc6d2f053d0a10ba1c2debe6484503b2afcfa03093b49ea163851217b4af8b98277f560f4b305403bfd636cbaaaff7ec6bb57bb37296668d0686', 'admin');

-- Every account must have a password from now on
ALTER TABLE users ALTER COLUMN password_hash SET NOT NULL;
