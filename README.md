# pi-move-session

Pi package for moving or forking session context across directories with a user-friendly `/move-session` command.

## Package loading

This repo is now a proper Pi package root. Install or reference it from Pi settings as:

- `/home/choza/projects/pi-move-session`

The package manifest exposes:

- `./.pi/extensions/move-session/index.ts`

## Command

- `/move-session <target-directory>`

Supported targets include normal relative/absolute paths plus `~/...` home-directory shortcuts.

In tmux, the command prepares a target session, shows a short startup interstitial that previews the last message, and relaunches Pi in the same pane rooted at the destination directory.

Outside tmux, it falls back to preparing the target session and showing the exact `pi --session` resume command needed to continue manually.
