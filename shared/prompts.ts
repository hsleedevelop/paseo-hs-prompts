import { defineAttachmentSource, defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const promptId = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/).max(500);
export const folderPath = z.union([z.literal(""), promptId]);
const optionsSchema = z.object({ title: z.string().max(200), pin: z.number().nullable(), send: z.boolean(), project: z.string().max(200) });

export const promptSchema = z.object({
  /** Path in the library without `.md`, such as `engineering/code-review`. */
  id: promptId,
  title: z.string(),
  content: z.string(),
  description: z.string(),
  tags: z.array(z.string()),
  options: optionsSchema,
  folder: folderPath,
  /** Identifies the saved text; a save with an older one is refused. */
  revision: z.string(),
  updatedAt: z.string(),
  archived: z.boolean(),
});
export type Prompt = z.infer<typeof promptSchema>;
export const versionSchema = z.object({ filename: z.string(), version: z.number().int(), createdAt: z.string() });
export type Version = z.infer<typeof versionSchema>;
export const importResultSchema = z.object({ imported: z.array(promptId), skipped: z.array(z.object({ source: z.string(), reason: z.string() })) });
export type ImportResult = z.infer<typeof importResultSchema>;

/** Stored in Prompt Manager's own settings file, so both plugins open the same library. */
export const syncModes = ["manual", "changes", "interval"] as const;
export type SyncMode = (typeof syncModes)[number];
export const librarySettingsSchema = z.object({
  directory: z.string().min(1),
  gitEnabled: z.boolean(),
  syncMode: z.enum(syncModes).default("manual"),
  syncInterval: z.number().int().min(1).max(1440).default(15),
});
export type LibrarySettings = z.infer<typeof librarySettingsSchema>;
export type LibrarySettingsInput = z.input<typeof librarySettingsSchema>;

const empty = z.object({});
export const listPrompts = defineRpc({
  name: "prompts.list",
  input: z.object({ archived: z.boolean().default(false) }),
  output: z.object({ prompts: z.array(promptSchema), skipped: z.array(z.object({ id: z.string(), reason: z.string() })) }),
});
export const savePrompt = defineRpc({
  name: "prompts.save",
  input: z.object({
    /** Omit to create. */
    id: promptId.optional(),
    /** For a new prompt: number the filename when it is taken. */
    unique: z.boolean().optional(),
    name: z.string().min(1).max(120),
    content: z.string().min(1).max(512_000),
    revision: z.string().nullable(),
    folder: folderPath.optional(),
    description: z.string().max(2000).optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(30).optional(),
    options: optionsSchema.optional(),
  }),
  output: promptSchema,
});
export const archivePrompt = defineRpc({ name: "prompts.archive", input: z.object({ id: promptId, revision: z.string() }), output: empty });
export const listVersions = defineRpc({ name: "prompts.versions", input: z.object({ id: promptId }), output: z.array(versionSchema) });
export const readVersion = defineRpc({ name: "prompts.version", input: z.object({ id: promptId, filename: z.string() }), output: z.object({ content: z.string() }) });
export const restoreVersion = defineRpc({ name: "prompts.restore", input: z.object({ id: promptId, filename: z.string(), revision: z.string().nullable() }), output: promptSchema });
export const importPrompts = defineRpc({
  name: "prompts.import",
  input: z.object({ paths: z.array(z.string().min(1)).max(100), folder: folderPath.default("") }),
  output: importResultSchema,
});

export const getLibrarySettings = defineRpc({ name: "library.settings", input: empty, output: librarySettingsSchema });
export const saveLibrarySettings = defineRpc({ name: "library.configure", input: librarySettingsSchema, output: librarySettingsSchema });
export const gitStatusSchema = z.object({ initialized: z.boolean(), branch: z.string(), remote: z.string(), changes: z.number().int(), message: z.string() });
export const getGitStatus = defineRpc({ name: "library.git-status", input: empty, output: gitStatusSchema });
export const initGit = defineRpc({ name: "library.git-init", input: z.object({ remote: z.string(), branch: z.string().max(200).default("") }), output: gitStatusSchema });
export const syncGit = defineRpc({ name: "library.git-sync", input: empty, output: gitStatusSchema });
export const syncStateSchema = z.object({
  enabled: z.boolean(), initialized: z.boolean(), mode: z.enum(syncModes), interval: z.number().int(), running: z.boolean(),
  lastSyncedAt: z.string().nullable(), lastError: z.string(), lastMessage: z.string(), nextSyncAt: z.string().nullable(),
});
export type SyncState = z.infer<typeof syncStateSchema>;
/** Reads the sync state; with `opened`, also pulls in the background when sync is automatic. */
export const getSyncState = defineRpc({ name: "library.sync-state", input: z.object({ opened: z.boolean().default(false) }), output: syncStateSchema });

export const searchAttachments = defineRpc({
  name: "prompts.search",
  input: z.object({ query: z.string() }),
  output: z.object({ items: z.array(z.object({ id: z.string(), identifier: z.string(), url: z.string().url(), title: z.string(), subtitle: z.string(), text: z.string(), resourceType: z.string() })) }),
});
export const promptAttachment = defineAttachmentSource({
  id: "prompts",
  title: "HS Prompts",
  icon: "TextCursorInput",
  pickerTitle: "Attach a saved prompt",
  searchPlaceholder: "Search prompts",
  search: searchAttachments,
});
