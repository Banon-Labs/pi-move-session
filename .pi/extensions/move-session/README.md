# move-session extension scaffold

This repo contains a project-local Pi extension at `.pi/extensions/move-session/index.ts`.

## Current state

- registers `/move-session`
- resolves the requested target directory relative to the current session cwd
- forks the current persisted Pi session into the target directory with `SessionManager.forkFrom(...)`
- falls back to seeding a fresh target session when the source session has no transferable persisted history yet
- appends a handoff note into the new session file
- shows the exact `cd ... && pi --session ...` resume command in a notification instead of injecting shell text into the Pi editor

## Loading

Pi auto-discovers project-local extensions from `.pi/extensions/*/index.ts`, so this extension can be loaded from the repo without shell wrappers.

## Manual tmux smoke test

1. Start `pi` inside a tmux pane from this repo.
2. Run `/move-session ../pi-inline-format`.
3. Verify Pi shows a success notification with a `cd ... && pi --session ...` resume command and that the Pi editor remains clean.
4. Verify the referenced target session file exists and contains the `/move-session` handoff note.

This matches the interactive smoke workflow used during development and keeps ANSI-preserved tmux capture verification straightforward.
