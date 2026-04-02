# pi-move-session

Pi package for moving or forking session context across directories with a user-friendly `/move-session` command.

## Package loading

This repo is now a proper Pi package root. Install or reference it from Pi settings as:

- `/home/choza/projects/pi-move-session`

The package manifest exposes:

- `./.pi/extensions/move-session/index.ts`

## Command

- `/move-session <target-directory>`

The command prepares a target session, appends a handoff note, and shows the exact `pi --session` resume command in a notification without injecting shell text into the Pi editor.
