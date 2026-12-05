CREATE TABLE client_logos (
  id uuid PRIMARY KEY,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  website text,
  drive_file_id text,
  mime_type text,
  sort_order integer NOT NULL DEFAULT 1000
);

CREATE UNIQUE INDEX client_logos_name_unique ON client_logos (lower(name));

INSERT INTO client_logos (id, name, sort_order) VALUES
  ('00000000-0000-4000-8000-000000000001', 'Lockton', 1),
  ('00000000-0000-4000-8000-000000000002', 'QBE', 2),
  ('00000000-0000-4000-8000-000000000003', 'HSBC', 3),
  ('00000000-0000-4000-8000-000000000004', 'Citi', 4),
  ('00000000-0000-4000-8000-000000000005', 'Standard Life', 5),
  ('00000000-0000-4000-8000-000000000006', 'Hiscox', 6),
  ('00000000-0000-4000-8000-000000000007', 'NatWest', 7);
