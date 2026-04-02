# move-session extension scaffold

This repo contains a project-local Pi extension at `.pi/extensions/move-session/index.ts`.

## Current state

- registers `/move-session`
- resolves relative paths, absolute paths, and `~/...` home-directory targets
- forks the current persisted Pi session into the target directory with `SessionManager.forkFrom(...)`
- falls back to seeding a fresh target session when the source session has no transferable persisted history yet
- appends a handoff note into the new session file
- in tmux, replaces the raw shell command with a short startup interstitial that previews the last non-command message and then relaunches Pi in the same pane rooted at the target directory
- outside tmux, shows the exact `cd ... && pi --session ...` resume command for manual continuation

## Loading

Pi auto-discovers project-local extensions from `.pi/extensions/*/index.ts`, so this extension can be loaded from the repo without shell wrappers.

## Manual tmux smoke test

1. Start `pi` inside a tmux pane from any source directory.
2. Send a normal message so the interstitial has something friendly to preview.
3. Run `/move-session <target-directory>` using either a standard path or `~/...`.
4. Verify the pane shows the startup interstitial (`I'm now starting up pi...`, `Waiting for Pi for: 0s`, then `1s`).
5. Verify Pi relaunches in the same pane.
6. Verify the footer cwd label changes to the destination basename.
7. Verify the referenced target session file exists and contains the `/move-session` handoff note.
