INSERT INTO applications (id, name, kind, backend)
VALUES ('discussion-studio', 'Discussion Studio', 'page', false)
ON CONFLICT (id) DO NOTHING;
