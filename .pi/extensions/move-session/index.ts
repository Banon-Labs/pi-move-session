import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import path from "node:path";

function normalizeTarget(rawTarget: string, cwd: string): string {
  return path.resolve(cwd, rawTarget.trim());
}

export default function moveSessionExtension(pi: ExtensionAPI) {
  pi.registerCommand("move-session", {
    description: "Prepare a cross-directory session handoff",
    handler: async (args, ctx) => {
      const rawTarget = args.trim() || (await ctx.ui.input("Target directory", "../other-project"))?.trim() || "";

      if (!rawTarget) {
        ctx.ui.notify("Usage: /move-session <target-directory>", "error");
        return;
      }

      const targetDir = normalizeTarget(rawTarget, ctx.cwd);
      ctx.ui.notify(
        `Scaffold ready: move-session will hand off from ${ctx.cwd} to ${targetDir} in a follow-up task.`,
        "info",
      );
    },
  });
}
