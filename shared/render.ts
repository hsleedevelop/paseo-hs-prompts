import { fillTemplate, parseVariables, type TemplateVariable } from "./templates.ts";

/** Variables filled from where the prompt is used. A null value is unknown there, so it is asked for. */
export type AutoValues = {
  /** The text already in the composer. A prompt with it wraps that text instead of adding to it. */
  prompt: string;
  date: string;
  branch: string | null;
  project: string | null;
  workspace: string | null;
  directory: string | null;
};
export const AUTO_VARIABLES = ["prompt", "cursor", "branch", "project", "workspace", "directory", "date"] as const;

export type Rendered = { text: string; /** Offset of `{{cursor}}` in the text. */ cursor: number | null; wraps: boolean };

/** A private-use character, which no prompt contains by accident. */
const CURSOR = "\uE000";

const isKnown = (name: string, auto: AutoValues) =>
  name === "cursor" || (name in auto && auto[name as keyof AutoValues] !== null);

/** The variables the user has to fill in. */
export function askFor(content: string, auto: AutoValues): TemplateVariable[] {
  return parseVariables(content).filter(({ name }) => !isKnown(name, auto));
}

export function renderPrompt(content: string, auto: AutoValues, answers: Record<string, string> = {}): Rendered {
  const known = Object.fromEntries(Object.entries(auto).filter((entry): entry is [string, string] => entry[1] !== null));
  // Trimmed before filling, so the composer's own text keeps its spacing.
  const filled = fillTemplate(content.trim(), { ...answers, ...known, cursor: CURSOR });
  const at = filled.indexOf(CURSOR);
  return {
    text: filled.replaceAll(CURSOR, ""),
    cursor: at < 0 ? null : at,
    wraps: parseVariables(content).some(({ name }) => name === "prompt"),
  };
}

export function localDate(now = new Date()): string {
  const two = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}
