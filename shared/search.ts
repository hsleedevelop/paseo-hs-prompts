import type { Prompt } from "./prompts.ts";

/** Pinned prompts first, in pin order, then the rest by title. */
export function sortPrompts(prompts: readonly Prompt[]): Prompt[] {
  return [...prompts].sort(
    (a, b) => (a.options.pin ?? Infinity) - (b.options.pin ?? Infinity) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id),
  );
}

/** Prompts that contain every word of the query. Matches in the title or file name come first. */
export function searchPrompts(prompts: readonly Prompt[], query: string): Prompt[] {
  // Korean typed on macOS or read from disk can be decomposed (NFD).
  const fold = (value: string) => value.normalize("NFC").toLowerCase();
  const words = fold(query).split(/\s+/).filter(Boolean);
  const has = (haystack: string) => words.every((word) => fold(haystack).includes(word));
  const matches = prompts.filter((p) => has([p.title, p.id, p.description, ...p.tags, p.content].join("\n")));
  if (words.length === 0) return matches;
  const named = (p: Prompt) => has(`${p.title}\n${p.id}`);
  return [...matches.filter(named), ...matches.filter((p) => !named(p))];
}

/** One line that tells prompts apart: the description, or the start of the text. */
export function previewOf(prompt: Prompt): string {
  const body = prompt.content.replace(/\s+/g, " ").trim();
  const line = prompt.description && prompt.description !== prompt.title ? prompt.description : body;
  return line.length > 120 ? `${line.slice(0, 119)}…` : line;
}

/** Prompts offered in a project: those for every project and those for this one. */
export function promptsFor(prompts: readonly Prompt[], project: string | null): Prompt[] {
  const name = (value: string) => value.normalize("NFC").trim().toLowerCase();
  return prompts.filter(({ options }) => !options.project || (project !== null && name(options.project) === name(project)));
}
