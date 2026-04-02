# move-session extension scaffold

This repo now contains a project-local Pi extension scaffold at `.pi/extensions/move-session/index.ts`.

## Current state

- registers `/move-session`
- resolves the requested target directory relative to the current session cwd
- keeps the implementation intentionally minimal so follow-up work can add real cross-directory fork/handoff behavior

## Loading

Pi auto-discovers project-local extensions from `.pi/extensions/*/index.ts`, so this scaffold can be loaded from the repo without shell wrappers.
