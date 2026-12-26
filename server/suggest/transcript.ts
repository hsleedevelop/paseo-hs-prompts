/** Adapted from Prompt suggestions 0.3.0 (MIT, Copyright (c) 2026 961853266hyt); see THIRD_PARTY_NOTICES.md. */

/** The parts of a timeline item a suggestion needs. */
export type TimelineItem = { type: string; text?: unknown; name?: unknown; status?: unknown; message?: unknown };

const BUDGET_CHARS = 6000;
const MAX_ENTRY_CHARS = 1500;
const HEAD_CHARS = 300;

const text = (value: unknown) => (typeof value === "string" ? value : "");

export const userMessages = (timeline: readonly TimelineItem[]) =>
  timeline.filter(({ type }) => type === "user_message").map((item) => text(item.text));

/**
 * The recent conversation as plain lines, newest last. A tool call is only its name and status.
 * Assistant text can span several items, so consecutive chunks are joined before clipping.
 */
export function buildTranscript(timeline: readonly TimelineItem[], budget = BUDGET_CHARS): string {
  const entries: { role: string; text: string }[] = [];
  for (const item of timeline) {
    const entry = toEntry(item);
    if (!entry) continue;
    const previous = entries.at(-1);
    if (entry.role === "Assistant" && previous?.role === "Assistant") previous.text += entry.text;
    else entries.push(entry);
  }
  const lines = entries.filter((entry) => entry.text.trim()).map((entry) => `${entry.role}: ${clip(entry.text.trim())}`);
  const kept: string[] = [];
  let used = 0;
  for (const line of lines.reverse()) {
    if (used + line.length > budget && kept.length > 0) break;
    kept.unshift(line);
    used += line.length + 1;
  }
  return kept.join("\n");
}

function toEntry(item: TimelineItem) {
  switch (item.type) {
    case "user_message": return { role: "User", text: text(item.text) };
    case "assistant_message": return { role: "Assistant", text: text(item.text) };
    case "tool_call": return { role: "Tool", text: `${text(item.name)} (${text(item.status)})` };
    case "error": return { role: "Error", text: text(item.message) };
    default: return null;
  }
}

/** Keeps the opening and, above all, the end of a long message, where follow-ups are offered. */
function clip(value: string): string {
  if (value.length <= MAX_ENTRY_CHARS) return value;
  return `${value.slice(0, HEAD_CHARS)} … ${value.slice(value.length - (MAX_ENTRY_CHARS - HEAD_CHARS - 3))}`;
}
