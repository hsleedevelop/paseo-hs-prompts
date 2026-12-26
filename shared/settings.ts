import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/** Per daemon host, so each Mac decides on its own whether conversations may leave for suggestions. */
export const hsSettings = defineSettings({
  id: "hs-prompts",
  scope: "host",
  version: 1,
  schema: z.object({
    /** Shows the first pinned prompts as their own buttons above the composer. */
    pinnedButtons: z.boolean().default(false),
    /** Sends recent conversation to Claude after each turn to suggest the next prompt. */
    suggestions: z.boolean().default(false),
    /** Agent providers whose conversations may be used, such as `claude`; empty means every one. */
    providers: z.array(z.string().trim().min(1)).default([]),
    /** Passed to `claude --model`; a leading dash would read as a flag. */
    model: z.string().trim().regex(/^[^\s-]\S*$/).default("haiku"),
  }),
});
export type HsSettings = z.output<typeof hsSettings.schema>;

/** How many pinned prompts can have their own button. */
export const PINNED_BUTTONS = 3;
