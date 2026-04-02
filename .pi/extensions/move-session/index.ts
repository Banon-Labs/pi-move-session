import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { SessionManager, type ExtensionAPI, type ExtensionCommandContext } from "@mariozechner/pi-coding-agent";

type PreparedMove = {
  targetDir: string;
  launchCommand: string;
  sessionFile: string;
};

function expandHome(rawTarget: string): string {
  const trimmed = rawTarget.trim();
  const home = process.env.HOME;

  if (!home) {
    return trimmed;
  }
  if (trimmed === "~") {
    return home;
  }
  if (trimmed.startsWith("~/")) {
    return path.join(home, trimmed.slice(2));
  }
  return trimmed;
}

function normalizeTarget(rawTarget: string, cwd: string): string {
  return path.resolve(cwd, expandHome(rawTarget));
}

function shellQuote(value: string): string {
  return "'" + value.replace(/'/g, "'\"'\"'") + "'";
}

function formatLaunchCommand(targetDir: string, sessionFile: string): string {
  return `cd ${shellQuote(targetDir)} && pi --session ${shellQuote(sessionFile)}`;
}

function extractTextContent(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }
  if (!Array.isArray(content)) {
    return "";
  }

  return content
    .filter((item): item is { type: string; text: string } => {
      return typeof item === "object" && item !== null && "type" in item && "text" in item && item.type === "text" && typeof item.text === "string";
    })
    .map((item) => item.text)
    .join(" ");
}

function truncatePreview(text: string, maxLength = 48): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return "recent work";
  }
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, maxLength)}[trunc ${normalized.length - maxLength}]`;
}

function getLastMessagePreview(ctx: ExtensionCommandContext): string {
  const branch = [...ctx.sessionManager.getBranch()].reverse();

  for (const preferredRole of ["user", "assistant"] as const) {
    for (const entry of branch) {
      if (entry.type !== "message") {
        continue;
      }

      const message = entry.message as { role?: string; content?: unknown };
      if (message.role !== preferredRole) {
        continue;
      }

      const preview = truncatePreview(extractTextContent(message.content));
      if (!preview || preview.startsWith("/move-session")) {
        continue;
      }
      return preview;
    }
  }

  return "recent work";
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

async function writeBootstrapScript(): Promise<string> {
  const scriptPath = path.join(os.tmpdir(), "pi-move-session-bootstrap.js");
  const source = `
const { spawn } = require("node:child_process");
const targetDir = process.argv[2];
const sessionFile = process.argv[3];
const preview = process.argv[4] || "recent work";
let elapsed = 0;
const clearScreen = () => process.stdout.write("\\x1b[2J\\x1b[H");
const render = () => {
  clearScreen();
  process.stdout.write(
    "I'm now starting up pi with the session containing the last message \\\"" + preview + "\\\"\\n" +
    "Waiting for Pi for: " + elapsed + "s\\n"
  );
};
render();
const timer = setInterval(() => {
  elapsed += 1;
  render();
  if (elapsed >= 1) {
    clearInterval(timer);
    process.chdir(targetDir);
    const child = spawn("pi", ["--session", sessionFile], { stdio: "inherit" });
    child.on("exit", (code) => process.exit(code ?? 0));
    child.on("error", (error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    });
  }
}, 1000);
`;
  await fs.writeFile(scriptPath, source, { mode: 0o700 });
  return scriptPath;
}

async function scheduleTmuxHandoff(prepared: PreparedMove, preview: string): Promise<boolean> {
  const pane = process.env.TMUX_PANE;
  if (!pane) {
    return false;
  }

  const bootstrapPath = await writeBootstrapScript();
  const bootstrapCommand = `${shellQuote(process.execPath)} ${shellQuote(bootstrapPath)} ${shellQuote(prepared.targetDir)} ${shellQuote(prepared.sessionFile)} ${shellQuote(preview)}`;

  const helperScript = [
    'const { execFileSync } = require("node:child_process");',
    'const pane = process.argv[1];',
    'const parentPid = Number(process.argv[2]);',
    'const targetDir = process.argv[3];',
    'const command = process.argv[4];',
    'const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));',
    'const isAlive = (pid) => {',
    '  try {',
    '    process.kill(pid, 0);',
    '    return true;',
    '  } catch {',
    '    return false;',
    '  }',
    '};',
    'const paneExists = () => {',
    '  try {',
    '    execFileSync("tmux", ["display-message", "-p", "-t", pane, "#{pane_id}"], { stdio: "ignore" });',
    '    return true;',
    '  } catch {',
    '    return false;',
    '  }',
    '};',
    '(async () => {',
    '  for (let attempt = 0; attempt < 100; attempt += 1) {',
    '    if (!isAlive(parentPid)) break;',
    '    await sleep(50);',
    '  }',
    '  await sleep(150);',
    '  if (!paneExists()) process.exit(0);',
    '  execFileSync("tmux", ["respawn-pane", "-k", "-t", pane, "-c", targetDir, command], { stdio: "ignore" });',
    '})().catch(() => process.exit(1));',
  ].join("\n");

  const helper = spawn(process.execPath, ["-e", helperScript, pane, String(process.pid), prepared.targetDir, bootstrapCommand], {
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
      const rawTarget = args.trim() || (await ctx.ui.input("Target directory", "~/other-project"))?.trim() || "";

      if (!rawTarget) {
        ctx.ui.notify("Usage: /move-session <target-directory>", "error");
        return;
      }

      try {
        const prepared = await prepareMove(normalizeTarget(rawTarget, ctx.cwd), ctx);
        const preview = getLastMessagePreview(ctx);
        const scheduled = await scheduleTmuxHandoff(prepared, preview);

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
