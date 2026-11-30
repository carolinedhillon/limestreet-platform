INSERT INTO applications (id, name, profile)
VALUES ('discussion-studio', 'Discussion Studio', 'experience')
ON CONFLICT (id) DO NOTHING;
