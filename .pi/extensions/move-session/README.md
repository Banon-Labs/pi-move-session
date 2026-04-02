# move-session extension scaffold

This repo contains a project-local Pi extension at `.pi/extensions/move-session/index.ts`.

## Current state

- registers `/move-session`
- resolves the requested target directory relative to the current session cwd
- forks the current persisted Pi session into the target directory with `SessionManager.forkFrom(...)`
- appends a handoff note into the new session file
- prefills the editor with the exact `cd ... && pi --session ...` launch command for the forked session

## Loading

Pi auto-discovers project-local extensions from `.pi/extensions/*/index.ts`, so this extension can be loaded from the repo without shell wrappers.
