# claude-mods

Personal Claude Code mods.

## mod-cache-watch

Shows a band above the prompt with the prompt cache state of the main thread:

- whether the cache is active or expired, and the time left (TTL 5m or 1h, read from the API usage);
- how many tokens are cached;
- the estimated cost of the next request while the cache is warm (`keep`) and after it expires (`if expired`).

Five minutes before expiry it shows a toast and a native notification, so you can send a request to keep the cache warm. Run `/mod-cache-watch` to show or hide the band.

Costs are client-side estimates from first-party API list prices (2026-11); billing is the final authority.

## mod-read-router, mod-subagent-router, mod-effort-optimizer

Harness builds of the three usage mods from `usage-mods` 0.1.0 by Nhật Anh AI (`claude plugin list` shows each version)
(https://nhatanh.ai/claude-usage/). Logs go to `~/.claude/usage-mods-harness/`.

| Mod | What it does | Turn off |
| --- | --- | --- |
| `mod-read-router` | Haiku summarises a big MCP connector result and keeps the raw text on disk; guides and artifacts pass whole. File notes stay off until `/mod-read-router files on`, start at 10,000 tokens (`/mod-read-router min <tokens>`), skip a Read the engine cut short, and flag file notes cut off by the helper's token cap (0.8.0), show three tiles in the pane: notes, tokens saved, helper cost (0.9.0) a reading Claude mascot (0.9.1), a "New" tag on the newest card (0.9.2), a mascot that moves while notes are written (0.9.3), and file notes that describe the text without acting on the request (0.9.4), leave project files whole unless `/mod-read-router files project on` (only extensions in `/mod-read-router ext`, default .md .txt .html .csv .log; instruction files always whole). The hand-offs pane opens on `/mod-read-router pane`, or at each hand-off after `/mod-read-router pane auto`; `/mod-read-router pane off` goes back to on request and closes it. MIT, based on Nhật Anh AI's code (see `mod-read-router/LICENSE`). | `/mod-read-router off everywhere` |
| `mod-subagent-router` | Haiku picks the model of a built-in subagent nobody chose a model for; a model the caller set is never changed. The pane opens on `/mod-subagent-router pane` and closes on `/mod-subagent-router pane off`, which leaves routing as it is. A card's Details hold the subagent's response (0.6.0) and the run's facts (time, models, tokens, prices); no detail file is written (0.5.0). Modified MIT code (see `mod-subagent-router/LICENSE`). | `/mod-subagent-router off` |
| `mod-effort-optimizer` | New code. A judge model (Haiku at low unless `/mod-effort-optimizer judge` sets another) picks the effort, low to max, for each typed turn; the session level comes back after; never runs `/effort`, never writes settings; runs in the terminal and in the desktop app (0.6.0: a session with an attached client counts as typed by a person); idle in workers, `-p` runs and subagents. | `/mod-effort-optimizer off` |

Install each with `claude plugin install <mod> --marketplace lxbachit03/claude-mods`, or
`claude plugin install <mod>@claude-mods --scope user` when the marketplace is already added.

## mod-login-watch

Warns before the claude.ai login ends, so you can run `/login` in time. It reads `claude auth status` when a session starts and every 6 hours, and sends no model request.

- 7 days or less before the earliest end date: a status line with the days left.
- 3 days or less: also a toast and a native notification, once a day per machine.
- A login that is gone is recorded (time and last known end date) under `losses` in the mod's file in `~/.claude/plugins/store/`. A `/logout` counts too.

It warns only while a session is open. Using Claude Code does not extend a login; only `/login` does.

## Install

At the prompt of a terminal session:

```
/plugin install mod-cache-watch --marketplace lxbachit03/claude-mods
```

From a shell:

```
claude plugin install mod-cache-watch --marketplace lxbachit03/claude-mods
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins, Add marketplace with `lxbachit03/claude-mods`, then Add plugin.

This repository is private: the install works only on a machine whose GitHub account can read it and that already holds a git credential for github.com (an SSH key, or `gh auth login` then `gh auth setup-git`).