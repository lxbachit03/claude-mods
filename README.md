# claude-mods

Personal Claude Code mods.

## cache-watch

Shows a band above the prompt with the prompt cache state of the main thread:

- whether the cache is active or expired, and the time left (TTL 5m or 1h, read from the API usage);
- how many tokens are cached;
- the estimated cost of the next request while the cache is warm (`keep`) and after it expires (`if expired`).

Five minutes before expiry it shows a toast and a native notification, so you can send a request to keep the cache warm. Run `/cache-watch` to show or hide the band.

Costs are client-side estimates from first-party API list prices (2026-11); billing is the final authority.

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
