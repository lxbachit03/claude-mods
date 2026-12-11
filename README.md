# claude-mods

Personal Claude Code mods.

## cache-watch

Shows a band above the prompt with the prompt cache state of the main thread:

- whether the cache is active or expired, and the time left (TTL 5m or 1h, read from the API usage);
- how many tokens are cached;
- the estimated cost of the next request while the cache is warm (`keep`) and after it expires (`if expired`).

Five minutes before expiry it shows a toast and a native notification, so you can send a request to keep the cache warm. Run `/cache-watch` to show or hide the band.

Costs are client-side estimates from first-party API list prices (2026-11); billing is the final authority.

## read-router, subagent-router, effort-optimizer

Harness builds of the three usage mods from `usage-mods` 0.1.0 by Nhật Anh AI (`claude plugin list` shows each version)
(https://nhatanh.ai/claude-usage/). Logs go to `~/.claude/usage-mods-harness/`.

| Mod | What it does | Turn off |
| --- | --- | --- |
| `read-router` | Haiku summarises a big MCP connector result and keeps the raw text on disk; guides and artifacts pass whole. File notes stay off until `/read-router files on`, start at 10,000 tokens (`/read-router min <tokens>`), skip a Read the engine cut short, and leave project files whole unless `/read-router files project on` (only extensions in `/read-router ext`, default .md .txt .html .csv .log; instruction files always whole). The hand-offs pane opens on `/read-router pane`, or at each hand-off after `/read-router pane auto`. MIT, based on Nhật Anh AI's code (see `read-router/LICENSE`). | `/read-router off everywhere` |
| `subagent-router` | Haiku picks the model of a built-in subagent nobody chose a model for; a model the caller set is never changed. The pane opens on `/subagent-router pane` and closes on `/subagent-router pane off`, which leaves routing as it is. Modified MIT code (see `subagent-router/LICENSE`). | `/subagent-router off` |
| `effort-optimizer` | New code. A judge model (Haiku at low unless `/effort-optimizer judge` sets another) picks the effort, low to max, for each typed turn; the session level comes back after; never runs `/effort`, never writes settings; idle in workers, `-p` runs and subagents. | `/effort-optimizer off` |

Install each with `claude plugin install <mod> --marketplace lxbachit03/claude-mods`, or
`claude plugin install <mod>@claude-mods --scope user` when the marketplace is already added.

## Install

At the prompt of a terminal session:

```
/plugin install cache-watch --marketplace lxbachit03/claude-mods
```

From a shell:

```
claude plugin install cache-watch --marketplace lxbachit03/claude-mods
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins, Add marketplace with `lxbachit03/claude-mods`, then Add plugin.

This repository is private: the install works only on a machine whose GitHub account can read it and that already holds a git credential for github.com (an SSH key, or `gh auth login` then `gh auth setup-git`).