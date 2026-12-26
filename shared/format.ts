import type { Prompt } from "./prompts.ts";

/**
 * Prompt Manager's file format: an optional frontmatter that is exactly one `paseo: {json}` line.
 * It treats any other frontmatter as prompt text, so HS Prompts keeps its own values inside that
 * JSON, under `hs`.
 */
const HEADER = /^---\r?\npaseo: (\{[^\r\n]*\})\r?\n---\r?\n/;
const HEADING = /^#{1,6}\s+(.+?)\s*#*\s*$/m;

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

export function decodePrompt(id: string, raw: string): Prompt {
  const header = HEADER.exec(raw);
  let meta: Record<string, unknown> = {};
  if (header) {
    try {
      meta = record(JSON.parse(header[1]!));
    } catch {
      throw new Error("Invalid prompt metadata.");
    }
  }
  const hs = record(meta.hs);
  const content = (header ? raw.slice(header[0].length) : raw).trim();
  return {
    id,
    title: text(hs.title) || HEADING.exec(content)?.[1] || id,
    description: text(meta.description),
    tags: Array.isArray(meta.tags) ? meta.tags.map(text).filter(Boolean) : [],
    content,
    pin: typeof hs.pin === "number" && Number.isFinite(hs.pin) ? hs.pin : null,
    send: hs.send === true,
  };
}
