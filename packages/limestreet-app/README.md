# limestreet-app

Installs the `limestreet-app` agent skill. The skill teaches a coding agent how to set up, run and deploy an application registered in the Limestreet catalogue.

```sh
npx limestreet-app
```

Run it in the folder where you work with your agent. By default it writes `.agents/skills/limestreet-app/SKILL.md`, which Copilot in VS Code, Codex and other agents read.

| Option | Effect |
|---|---|
| `--agent copilot` | Write `.github/skills/` for GitHub Copilot |
| `--agent claude` | Write `.claude/skills/` for Claude Code |
| `--agent all` | Write every folder above |
| `--global` | Install into your home directory instead of the project |
| `--dir <path>` | Install into another project directory |

Rerun the command to update the skill. Then paste the agent prompt from the app's setup page in the Limestreet Hub, at `/catalogue/<app-id>/setup`.

The package has no dependencies and does not contact the network.

## Publish

From `packages/limestreet-app`, bump `version` and run `npm publish`. Check the contents first with `npm pack --dry-run`.
