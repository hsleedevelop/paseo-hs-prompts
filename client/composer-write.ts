import type { PluginComposer } from "@getpaseo/plugin/client";
import type { Prompt } from "../shared/prompts.ts";

/**
 * The only place HS Prompts changes a composer or sends a message. Rules (docs/SPEC.md, section 6):
 * nothing changes until the user presses something, inserting never sends, and a missing composer
 * is an error rather than a reason to send.
 */
export type WritableComposer = Pick<PluginComposer, "insertText" | "focus">;

/** Inserts at the cursor, replacing only text the user selected, and leaves sending to the user. */
export async function insertPrompt(
  composer: WritableComposer | undefined,
  text: string,
  unavailable: string,
): Promise<void> {
  if (!composer) throw new Error(unavailable);
  composer.insertText(text);
  // The text is already in the composer, so a refused focus is not a failure.
  await composer.focus().catch(() => undefined);
}

export type PromptAction = "insert" | "send";

/** What pressing the prompt's row does. A composer without an agent has nowhere to send. */
export function defaultAction(prompt: Pick<Prompt, "send">, hasAgent: boolean): PromptAction {
  return prompt.send && hasAgent ? "send" : "insert";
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
