INSERT INTO applications (id, name, backend)
VALUES ('discussion-studio', 'Discussion Studio', false)
ON CONFLICT (id) DO NOTHING;
