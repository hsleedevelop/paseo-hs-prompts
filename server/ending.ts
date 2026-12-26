import { type PluginHandlerContext, spawnProcess, terminateProcess } from "@getpaseo/plugin/server";
import { tmpdir } from "node:os";
import { ENDING_SYSTEM, endingPrompt, endingText, lastReply, type Said } from "../shared/ending.ts";

type Paseo = PluginHandlerContext["paseo"];

const MODEL = "sonnet";
const TIMEOUT_MS = 20_000;

// No tools, hooks, CLAUDE.md or saved session: the run cannot act, hs-router does not outline it,
// and it does not count as one of the person's prompts.
const ARGS = [
  "-p",
  "--model", MODEL,
  "--system-prompt", ENDING_SYSTEM,
  "--tools", "",
  "--strict-mcp-config",
  "--settings", JSON.stringify({ disableAllHooks: true, env: { CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1" } }),
  "--disable-slash-commands",
  "--no-session-persistence",
  "--output-format", "json",
];

function askClaude(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawnProcess("claude", ARGS, { cwd: tmpdir(), stdio: "pipe" });
    let out = "";
    let err = "";
    const timer = setTimeout(() => void terminateProcess(child, "SIGKILL").catch(() => {}), TIMEOUT_MS);
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => (out += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (err += chunk));
    child.stdin.on("error", () => {});
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out);
      else reject(new Error(`claude -p failed (exit ${code ?? "none"}): ${(err || out).trim().slice(-300)}`));
    });
    child.stdin.end(prompt);
  });
}

// The draft as one sentence with a finish line, or null when the last reply offers nothing to accept.
export async function setEnding(paseo: Paseo, agentId: string, draft: string): Promise<string | null> {
  const page = await paseo.agents.ref(agentId).timeline.refetch({ direction: "tail", limit: 1, wholeTurns: true });
  const reply = lastReply(page.entries.map((entry) => entry.item as Said));
  if (!reply) return null;
  return endingText(await askClaude(endingPrompt(reply, draft)));
}
