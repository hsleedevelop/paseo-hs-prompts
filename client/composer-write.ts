import type { PluginComposer } from "@getpaseo/plugin/client";
import type { PromptOptions } from "../shared/format.ts";
import type { Rendered } from "../shared/render.ts";

/**
 * The only place HS Prompts changes a composer. Rules (docs/SPEC.md, section 6): nothing changes
 * until the user presses something, inserting never sends, and a missing composer is an error
 * rather than a reason to send.
 */
export type WritableComposer = Pick<PluginComposer, "prompt" | "insertText" | "setPrompt" | "focus">;
/** Reads the composer as it is now; the object it returns is a snapshot. */
export type ComposerReader = () => WritableComposer | undefined;

/** A replaced draft, which can be put back while the composer still holds `after`. */
export type Replacement = { before: string; after: string };

const nextTick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
/** Longest wait for the app to publish a write. */
const PUBLISH_TIMEOUT_MS = 1000;
/**
 * Resolves once the composer reports something other than `before`, or null when it never does. On
 * web Paseo publishes typed text only after the next paint, so one tick is too early to judge.
 */
async function published(read: ComposerReader, before: string): Promise<WritableComposer | null> {
  const until = Date.now() + PUBLISH_TIMEOUT_MS;
  while (true) {
    const now = read();
    if (now && now.prompt !== before) return now;
    if (Date.now() >= until) return null;
    await new Promise<void>((resolve) => setTimeout(resolve, 20));
  }
}
/** The text is already in the composer, so a refused focus is not a failure. */
const focus = (composer: WritableComposer, at?: number) =>
  composer.focus(at === undefined ? undefined : { selection: { start: at, end: at } }).catch(() => undefined);

/**
 * Inserts at the cursor, replacing only text the user selected. A prompt with `{{prompt}}` replaces
 * the draft it wraps and returns the replacement, so it can be undone.
 */
export async function writePrompt(read: ComposerReader, rendered: Rendered, unavailable: string): Promise<Replacement | null> {
  const composer = read();
  if (!composer) throw new Error(unavailable);
  const { text, cursor, wraps } = rendered;
  const before = composer.prompt;
  if (wraps) {
    composer.setPrompt(text);
    await focus(composer, cursor ?? text.length);
    return before ? { before, after: text } : null;
  }
  composer.insertText(text);
  if (cursor === null) {
    await focus(composer);
    return null;
  }
  // insertText does not say where the text went. In an empty composer that is the start; otherwise
  // look for it, and leave the cursor after the text when it is not there exactly once.
  await nextTick();
  const after = read() ?? composer;
  const start = before === "" ? 0 : after.prompt.indexOf(text);
  const certain = before === "" || (start >= 0 && after.prompt.indexOf(text, start + 1) < 0);
  await focus(after, certain ? start + cursor : undefined);
  return null;
}

/** Puts a replaced draft back, unless the composer changed since. */
export async function undoReplacement(read: ComposerReader, { before, after }: Replacement): Promise<boolean> {
  const composer = read();
  if (!composer || composer.prompt !== after) return false;
  composer.setPrompt(before);
  await focus(composer, before.length);
  return true;
}

/**
 * Puts `text` into the composer and confirms it landed, returning whether it did. An empty composer
 * is set whole (more reliable than inserting at a cursor); a draft gets the text at the cursor. A
 * draft that is just one of `alternatives` is replaced, so picking another does not add to it.
 */
export async function insertVerified(read: ComposerReader, text: string, alternatives: readonly string[] = []): Promise<boolean> {
  const composer = read();
  if (!composer) return false;
  const before = composer.prompt;
  if (before === text) {
    await focus(composer, before.length);
    return true;
  }
  if (before.trim() === "" || alternatives.includes(before)) composer.setPrompt(text);
  else composer.insertText(text);
  const now = await published(read, before);
  if (!now) return false;
  await focus(now, now.prompt.length);
  return true;
}

export type PromptAction = "insert" | "send";

/** What pressing the prompt's row does. A composer without an agent has nowhere to send. */
export function defaultAction(options: Pick<PromptOptions, "send">, hasAgent: boolean): PromptAction {
  return options.send && hasAgent ? "send" : "insert";
}

/** Runs one action at a time and ignores presses while it is pending. */
export function createSingleFlight() {
  let busy = false;
  return async (action: () => Promise<void>): Promise<boolean> => {
    if (busy) return false;
    busy = true;
    try {
      await action();
      return true;
    } finally {
      busy = false;
    }
  };
}
