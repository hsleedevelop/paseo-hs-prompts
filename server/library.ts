import type { Dirent } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { decodePrompt } from "../shared/format.ts";
import type { Prompt } from "../shared/prompts.ts";

/** Prompt Manager's limit for one prompt. */
const MAX_FILE_BYTES = 512_000;
/** Bounds one reply to the app; the library is personal and far smaller. */
const MAX_TOTAL_BYTES = 4_000_000;
const SEGMENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const isMissing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";
const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The library Prompt Manager uses: its configured directory, else `~/.config/paseo/prompt-lib`. */
export async function libraryDirectory(env: NodeJS.ProcessEnv = process.env, home = homedir()): Promise<string> {
  const config = join(env.XDG_CONFIG_HOME || join(home, ".config"), "paseo");
  let saved: unknown;
  try {
    saved = (JSON.parse(await readFile(join(config, "prompt-manager.json"), "utf8")) as { directory?: unknown }).directory;
  } catch (error) {
    if (isMissing(error)) return join(config, "prompt-lib");
    throw new Error(`Could not read prompt-manager.json: ${reasonOf(error)}`);
  }
  if (typeof saved !== "string" || !saved) return join(config, "prompt-lib");
  const directory = saved === "~" ? home : saved.startsWith("~/") ? join(home, saved.slice(2)) : saved;
  if (!isAbsolute(directory)) throw new Error("The prompt library directory must be an absolute path.");
  return directory;
}

export interface Library {
  prompts: Prompt[];
  skipped: { id: string; reason: string }[];
}

/**
 * Reads every prompt and never writes: Prompt Manager owns these files. Skips `versions/`, links
 * and names Prompt Manager would not accept. A file that cannot be read is reported, not fatal.
 */
export async function readLibrary(root: string): Promise<Library> {
  const ids: string[] = [];
  const walk = async (path: string, prefix: string): Promise<void> => {
    let entries: Dirent[];
    try {
      entries = await readdir(path, { withFileTypes: true });
    } catch (error) {
      if (isMissing(error)) return;
      throw error;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (entry.name !== "versions" && SEGMENT.test(entry.name)) await walk(join(path, entry.name), `${prefix}${entry.name}/`);
      } else if (entry.isFile() && entry.name.endsWith(".md") && SEGMENT.test(entry.name.slice(0, -3))) {
        ids.push(prefix + entry.name.slice(0, -3));
      }
    }
  };
  await walk(root, "");

  const library: Library = { prompts: [], skipped: [] };
  let total = 0;
  for (const id of ids.sort()) {
    const file = join(root, `${id}.md`);
    try {
      const { size } = await stat(file);
      if (size > MAX_FILE_BYTES) throw new Error("Larger than 512 KB.");
      if (total + size > MAX_TOTAL_BYTES) throw new Error("The library is larger than 4 MB.");
      const prompt = decodePrompt(id, await readFile(file, "utf8"));
      total += size;
      if (prompt.content) library.prompts.push(prompt);
    } catch (error) {
      // Archived or renamed between the listing and the read.
      if (!isMissing(error)) library.skipped.push({ id, reason: reasonOf(error) });
    }
  }
  return library;
}
