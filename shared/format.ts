/**
 * Prompt Manager's file format: an optional frontmatter that is exactly one `paseo: {json}` line.
 * It treats any other frontmatter as prompt text, so HS Prompts keeps its own values inside that
 * JSON, under `hs`. Keys this version does not know are kept when a prompt is saved.
 */
const HEADER = /^---\r?\npaseo: (\{[^\r\n]*\})\r?\n---\r?\n/;
const HEADING = /^#{1,6}\s+(.+?)\s*#*\s*$/m;

export type PromptOptions = {
  /** Shown name; empty uses the first heading, then the file name. */
  title: string;
  /** Position among pinned prompts; null when not pinned. */
  pin: number | null;
  /** Pressing the prompt sends it instead of inserting it. */
  send: boolean;
  /** Only offered in the project with this name; empty offers it everywhere. */
  project: string;
};

export type PromptFile = {
  content: string;
  description: string;
  tags: string[];
  options: PromptOptions;
  /** The whole metadata object as read. */
  meta: Record<string, unknown>;
};

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

export function decodeFile(raw: string): PromptFile {
  const header = HEADER.exec(raw);
  let meta: Record<string, unknown> = {};
  if (header) {
    try {
      meta = record(JSON.parse(header[1]!));
    } catch {
      throw new Error("Invalid prompt metadata.");
    }
    checkMetadata(meta.description, meta.tags);
  }
  const hs = record(meta.hs);
  return {
    content: header ? raw.slice(header[0].length) : raw,
    description: typeof meta.description === "string" ? meta.description : "",
    tags: Array.isArray(meta.tags) ? cleanTags(meta.tags as string[]) : [],
    options: {
      title: text(hs.title),
      pin: typeof hs.pin === "number" && Number.isFinite(hs.pin) ? hs.pin : null,
      send: hs.send === true,
      project: text(hs.project),
    },
    meta,
  };
}

const cleanTags = (tags: readonly string[]) => [...new Set(tags.map((tag) => tag.trim()))];

/** Prompt Manager's limits, so it can still read what HS Prompts writes. */
function checkMetadata(description: unknown, tags: unknown) {
  if (typeof description !== "string" || description.length > 2000 || !Array.isArray(tags) || tags.length > 30
    || tags.some((tag) => typeof tag !== "string" || !tag.trim() || tag.trim().length > 40)) throw new Error("Invalid prompt metadata.");
}

export function encodeFile(content: string, value: Omit<PromptFile, "content">): string {
  checkMetadata(value.description, value.tags);
  const { title, pin, send, project } = value.options;
  const { hs: previous, description: _d, tags: _t, ...rest } = value.meta;
  const { title: _title, pin: _pin, send: _send, project: _project, ...hsRest } = record(previous);
  const hs = {
    ...(title.trim() && { title: title.trim() }),
    ...(pin !== null && { pin }),
    ...(send && { send }),
    ...(project.trim() && { project: project.trim() }),
    ...hsRest,
  };
  const meta = { description: value.description, tags: cleanTags(value.tags), ...rest, ...(Object.keys(hs).length > 0 && { hs }) };
  if (!meta.description && meta.tags.length === 0 && Object.keys(meta).length === 2) return content;
  return `---\npaseo: ${JSON.stringify(meta)}\n---\n${content}`;
}

export function titleOf(id: string, file: Pick<PromptFile, "content" | "options">): string {
  return file.options.title || HEADING.exec(file.content)?.[1]?.trim() || id;
}
