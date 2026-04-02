import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { SessionManager, type ExtensionAPI, type ExtensionCommandContext } from "@mariozechner/pi-coding-agent";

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
    provider: ctx.model?.provider,
    model: ctx.model?.id,
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        total: 0,
      },
    },
    stopReason: "stop",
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

function scheduleTmuxHandoff(command: string): boolean {
  const pane = process.env.TMUX_PANE;
  if (!pane) {
    return false;
  }

  const script = String.raw`
const { execFileSync } = require("node:child_process");
const pane = process.argv[1];
const parentPid = Number(process.argv[2]);
const command = process.argv[3];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
(async () => {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (!isAlive(parentPid)) break;
    await sleep(50);
  }
  await sleep(150);
  execFileSync("tmux", ["send-keys", "-t", pane, "-l", command]);
  execFileSync("tmux", ["send-keys", "-t", pane, "Enter"]);
})().catch(() => process.exit(1));
`;

  const helper = spawn(process.execPath, ["-e", script, pane, String(process.pid), command], {
    detached: true,
    stdio: "ignore",
  });
  helper.unref();
  return true;
}

export default function moveSessionExtension(pi: ExtensionAPI) {
  pi.registerCommand("move-session", {
    description: "Move the current session into another directory and relaunch Pi there in tmux",
    handler: async (args, ctx) => {
      const rawTarget = args.trim() || (await ctx.ui.input("Target directory", "../other-project"))?.trim() || "";

      if (!rawTarget) {
        ctx.ui.notify("Usage: /move-session <target-directory>", "error");
        return;
      }

      try {
        const prepared = await prepareMove(normalizeTarget(rawTarget, ctx.cwd), ctx);
        const scheduled = scheduleTmuxHandoff(prepared.launchCommand);

        if (!scheduled) {
          ctx.ui.notify(
            `Prepared ${prepared.targetDir}. Resume manually from a shell with: ${prepared.launchCommand}`,
            "info",
          );
          return;
        }

        ctx.ui.notify(`Moving session to ${prepared.targetDir}...`, "info");
        ctx.shutdown();
      } catch (error) {
        ctx.ui.notify(error instanceof Error ? error.message : String(error), "error");
      }
    },
  });
}
