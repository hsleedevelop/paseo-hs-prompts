import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const promptSchema = z.object({
  /** Path in the library without `.md`, such as `engineering/code-review`. */
  id: z.string(),
  title: z.string(),
  description: z.string(),
  tags: z.array(z.string()),
  content: z.string(),
  /** Position among pinned prompts; null when not pinned. */
  pin: z.number().nullable(),
  /** Tapping the prompt sends it instead of inserting it. */
  send: z.boolean(),
});
export type Prompt = z.infer<typeof promptSchema>;

export const listPrompts = defineRpc({
  name: "prompts.list",
  input: z.object({}),
  output: z.object({
    directory: z.string(),
    prompts: z.array(promptSchema),
    /** Files that could not be read, with the reason. */
    skipped: z.array(z.object({ id: z.string(), reason: z.string() })),
  }),
});
