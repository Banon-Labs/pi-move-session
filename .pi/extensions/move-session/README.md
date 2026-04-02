# move-session extension scaffold

This repo contains a project-local Pi extension at `.pi/extensions/move-session/index.ts`.

## Current state

- registers `/move-session`
- resolves the requested target directory relative to the current session cwd
- forks the current persisted Pi session into the target directory with `SessionManager.forkFrom(...)`
- falls back to seeding a fresh target session when the source session has no transferable persisted history yet
- appends a handoff note into the new session file
- in tmux, exits Pi and relaunches it in the same pane rooted at the target directory
- outside tmux, shows the exact `cd ... && pi --session ...` resume command for manual continuation

## Loading

Pi auto-discovers project-local extensions from `.pi/extensions/*/index.ts`, so this extension can be loaded from the repo without shell wrappers.

## Manual tmux smoke test

1. Start `pi` inside a tmux pane from any source directory.
2. Run `/move-session <target-directory>`.
3. Verify Pi exits and relaunches in the same pane.
4. Verify the footer cwd label changes to the destination basename.
5. Verify the referenced target session file exists and contains the `/move-session` handoff note.
