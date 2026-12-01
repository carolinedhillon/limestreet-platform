# Coding agent instructions

- Read [README.md](README.md) and [limestreet.yaml](limestreet.yaml) before making changes.
- Work within this application repository. Edit `src/index.html` and use the supplied build script to regenerate `dist/`.
- Keep the Experience app independently buildable and deployable from its own origin. Request approval before adding a platform API dependency or changing the manifest ID, profile, or requested capabilities.
- Keep secrets, client data, and employer-owned code out of the repository. Use synthetic examples.
- Verify changes with `npm ci --offline --no-audit --ignore-scripts` and `npm run build` on Node.js 22. Open the built page for changes that affect rendering or interaction.
- In VS Code, open `studio.code-workspace`. Run the install and build tasks on demand.
