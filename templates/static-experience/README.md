# Static experience

Use Node.js 22.12 or later in the 22.x line and run `npm ci --offline` followed by `npm run build`. The deployable site is in `dist/`. Host that directory on the application's own origin.

Edit `src/index.html` to change the experience. The `limestreet.yaml` manifest identifies the app to Limestreet. The project builds with Node.js alone.
