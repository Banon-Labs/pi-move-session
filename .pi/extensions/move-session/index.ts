import { SessionManager, type ExtensionAPI, type ExtensionCommandContext } from "@mariozechner/pi-coding-agent";
import { promises as fs } from "node:fs";
import path from "node:path";

type PreparedMove = {
  targetDir: string;
  launchCommand: string;
  sessionFile: string;
};

function normalizeTarget(rawTarget: string, cwd: string): string {
  return path.resolve(cwd, rawTarget.trim());
}

function shellQuote(value: string): string {
  return "'" + value.replace(/'/g, "'\"'\"'") + "'";
}

function formatLaunchCommand(targetDir: string, sessionFile: string): string {
  return `cd ${shellQuote(targetDir)} && pi --session ${shellQuote(sessionFile)}`;
}

function annotateForkedSession(
  sessionManager: SessionManager,
  sourceSessionFile: string,
  ctx: ExtensionCommandContext,
  targetDir: string,
): PreparedMove {
  sessionManager.appendMessage({
    role: "assistant",
    content: [
      {
        type: "text",
        text: `This session was prepared by /move-session from ${ctx.cwd} to ${targetDir}. Resume here to continue work in the new directory. Source session: ${sourceSessionFile}`,
      },
    ],
    timestamp: Date.now(),
  });
  sessionManager.appendSessionInfo(`move:${path.basename(ctx.cwd)}→${path.basename(targetDir)}`);

  const sessionFile = sessionManager.getSessionFile();
  if (!sessionFile) {
    throw new Error("Prepared session did not persist to disk.");
  }

  return {
    targetDir,
    launchCommand: formatLaunchCommand(targetDir, sessionFile),
    sessionFile,
  };
}

function createSeededSession(sourceSessionFile: string, targetDir: string, ctx: ExtensionCommandContext): PreparedMove {
  const seededSession = SessionManager.create(targetDir);
  return annotateForkedSession(seededSession, sourceSessionFile, ctx, targetDir);
}

function forkOrSeedSession(sourceSessionFile: string, targetDir: string, ctx: ExtensionCommandContext): PreparedMove {
  if (ctx.sessionManager.getEntries().length === 0) {
    return createSeededSession(sourceSessionFile, targetDir, ctx);
  }

  try {
    const forkedSession = SessionManager.forkFrom(sourceSessionFile, targetDir);
    return annotateForkedSession(forkedSession, sourceSessionFile, ctx, targetDir);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!message.includes("empty or invalid")) {
      throw error;
    }
    return createSeededSession(sourceSessionFile, targetDir, ctx);
  }
}

async function prepareMove(targetDir: string, ctx: ExtensionCommandContext): Promise<PreparedMove> {
  const sourceSessionFile = ctx.sessionManager.getSessionFile();
  if (!sourceSessionFile) {
    throw new Error("Current session is ephemeral; save or start a persisted session before moving it.");
  }

  if (targetDir === ctx.cwd) {
    throw new Error("Target directory must differ from the current session directory.");
  }

  const stats = await fs.stat(targetDir).catch(() => null);
  if (!stats) {
    throw new Error(`Target directory does not exist: ${targetDir}`);
  }
  if (!stats.isDirectory()) {
    throw new Error(`Target path is not a directory: ${targetDir}`);
  }

  return forkOrSeedSession(sourceSessionFile, targetDir, ctx);
}

export default function moveSessionExtension(pi: ExtensionAPI) {
  pi.registerCommand("move-session", {
    description: "Fork the current session into another directory and prefill a launch command",
    handler: async (args, ctx) => {
      const rawTarget = args.trim() || (await ctx.ui.input("Target directory", "../other-project"))?.trim() || "";

      if (!rawTarget) {
        ctx.ui.notify("Usage: /move-session <target-directory>", "error");
        return;
      }

      try {
        const prepared = await prepareMove(normalizeTarget(rawTarget, ctx.cwd), ctx);
        ctx.ui.setEditorText(prepared.launchCommand);
        ctx.ui.notify(
          `Forked session ready for ${prepared.targetDir}. Launch with: ${prepared.launchCommand}`,
          "info",
        );
      } catch (error) {
        ctx.ui.notify(error instanceof Error ? error.message : String(error), "error");
      }
    },
  });
}
