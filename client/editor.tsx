import { useRpc, useTranslation } from "@getpaseo/plugin/client";
import { Text, View } from "react-native";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { archivePrompt, listVersions, readVersion, restoreVersion, savePrompt, type Prompt } from "../shared/prompts";
import { AUTO_VARIABLES } from "../shared/render";
import { parseVariables } from "../shared/templates";
import { useLibraryChanged } from "./library";
import { messages } from "./messages";
import { Button, Chip, errorText, Field, Notice, TextField, wrapRow, type Colors } from "./ui";

type Draft = { title: string; content: string; description: string; tags: string; folder: string; project: string; pin: string | null; send: boolean };

const draftOf = (prompt: Prompt | null): Draft => ({
  title: prompt?.options.title ?? "",
  content: prompt?.content ?? "",
  description: prompt?.description ?? "",
  tags: prompt?.tags.join(", ") ?? "",
  folder: prompt?.folder ?? "",
  project: prompt?.options.project ?? "",
  pin: prompt && prompt.options.pin !== null ? String(prompt.options.pin) : null,
  send: prompt?.options.send ?? false,
});
const same = (a: Draft, b: Draft) => (Object.keys(a) as (keyof Draft)[]).every((key) => a[key] === b[key]);
const splitTags = (tags: string) => tags.split(",").map((tag) => tag.trim()).filter(Boolean);
/** Folder names follow the library's file names: lowercase Latin letters, digits and dashes. */
const cleanFolder = (folder: string) =>
  folder.split("/").map((part) => part.trim().toLowerCase().replace(/[\s_]+/g, "-")).filter(Boolean).join("/");

export function Editor(props: {
  /** Null creates a prompt. */
  prompt: Prompt | null;
  nextPin: number;
  colors: Colors;
  onDirty(dirty: boolean): void;
  onSaved(id: string): void;
  onClosed(): void;
}) {
  const { prompt, nextPin, colors, onDirty, onSaved, onClosed } = props;
  const { t } = useTranslation(messages);
  const toast = useToast();
  const save = useRpc(savePrompt);
  const archive = useRpc(archivePrompt);
  const libraryChanged = useLibraryChanged();
  /** The saved prompt the draft started from. */
  const [base, setBase] = useState(prompt);
  const [draft, setDraft] = useState(() => draftOf(prompt));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState(false);

  const dirty = !same(draft, draftOf(base));
  const changedElsewhere = prompt !== null && base !== null && prompt.revision !== base.revision;
  const load = (next: Prompt | null) => {
    setBase(next);
    setDraft(draftOf(next));
    setError(null);
  };
  useEffect(() => onDirty(dirty), [dirty]);
  useEffect(() => () => onDirty(false), []);
  // Another client or a sync changed the file: follow it, unless that would drop unsaved edits.
  useEffect(() => {
    if (changedElsewhere && !dirty && !busy) load(prompt);
  }, [changedElsewhere, dirty, busy]);

  const set = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }));
  const attempt = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (failure) {
      setError(errorText(failure));
      // The file may have changed on disk; a fresh list shows that beside the edits.
      void libraryChanged();
    } finally {
      setBusy(false);
    }
  };
  const pin = draft.pin === null ? null : Number(draft.pin);
  const invalidPin = pin !== null && (draft.pin!.trim() === "" || !Number.isFinite(pin));
  const locked = busy || (base?.archived ?? false);
  const onSave = () => attempt(async () => {
    const title = draft.title.trim();
    const saved = await save({
      ...(base ? { id: base.id } : { unique: true }),
      name: base?.id.split("/").at(-1) ?? (title || draft.content.trim().slice(0, 40)),
      content: draft.content,
      revision: base?.revision ?? null,
      folder: cleanFolder(draft.folder),
      description: draft.description.trim(),
      tags: splitTags(draft.tags),
      options: { title, pin, send: draft.send, project: draft.project.trim() },
    });
    load(saved);
    onDirty(false);
    await libraryChanged();
    toast.show(t("saved", { title: saved.title }), { variant: "success" });
    onSaved(saved.id);
  });

  const variables = parseVariables(draft.content);
  const isAuto = (name: string) => (AUTO_VARIABLES as readonly string[]).includes(name);
  return (
    <View style={{ gap: 14 }}>
      <View style={{ ...wrapRow, justifyContent: "space-between" }}>
        <Text style={{ color: colors.foreground, fontSize: 16, fontWeight: "600", flexShrink: 1 }}>{base ? base.title : t("newPrompt")}</Text>
        <View style={wrapRow}>
          {base && <Button title={t("history")} icon="History" colors={colors} onPress={() => setHistory(!history)} />}
          {base && !base.archived && (
            <Button
              title={t("archive")}
              icon="Archive"
              colors={colors}
              disabled={busy || dirty}
              onPress={() => void attempt(async () => {
                await archive({ id: base.id, revision: base.revision });
                await libraryChanged();
                toast.show(t("archivedDone", { title: base.title }), { variant: "success" });
                onClosed();
              })}
            />
          )}
          {!base?.archived && <Button title={t("save")} icon="Save" tone="primary" colors={colors} disabled={busy || !dirty || !draft.content.trim() || invalidPin} onPress={() => void onSave()} />}
        </View>
      </View>
      {error && <Notice text={error} colors={colors} tone="danger" />}
      {changedElsewhere && dirty && (
        <View style={wrapRow}>
          <Notice text={t("changedElsewhere")} colors={colors} tone="warning" />
          <Button title={t("reload")} tone="danger" colors={colors} onPress={() => load(prompt)} />
        </View>
      )}
      {base?.archived && <Notice text={t("archivedHint")} colors={colors} tone="warning" />}
      {base && (history || base.archived) && (
        <HistoryList key={base.revision} prompt={base} colors={colors} blocked={dirty || busy} onRestored={async (restored) => { load(restored); await libraryChanged(); onSaved(restored.id); }} onFailed={() => void libraryChanged()} />
      )}

      <TextField label={t("title")} hint={base ? t("fileHint", { id: base.id }) : t("titleHint")} colors={colors} value={draft.title} disabled={locked} onChange={(title) => set({ title })} />
      <TextField label={t("content")} colors={colors} value={draft.content} disabled={locked} lines={12} onChange={(content) => set({ content })} />
      {variables.length > 0 && (
        <Notice colors={colors} text={t("variables", { names: variables.map(({ name, fallback }) => (isAuto(name) ? `${name} (${t("automatic")})` : fallback === undefined ? name : `${name} = ${fallback}`)).join(", ") })} />
      )}
      <Notice colors={colors} text={t("variablesHint")} />
      <TextField label={t("description")} colors={colors} value={draft.description} disabled={locked} onChange={(description) => set({ description })} />
      <TextField label={t("tags")} colors={colors} value={draft.tags} disabled={locked} onChange={(tags) => set({ tags })} />
      <TextField label={t("folder")} hint={t("folderHint")} colors={colors} value={draft.folder} disabled={locked} onChange={(folder) => set({ folder })} />
      <TextField label={t("project")} hint={t("projectHint")} colors={colors} value={draft.project} disabled={locked} onChange={(project) => set({ project })} />
      <Field label={t("options")} hint={t("sendHint")} colors={colors}>
        <View style={wrapRow}>
          <Chip title={t("pin")} active={draft.pin !== null} colors={colors} disabled={locked} onPress={() => set({ pin: draft.pin === null ? String(nextPin) : null })} />
          <Chip title={t("sendRightAway")} active={draft.send} colors={colors} disabled={locked} onPress={() => set({ send: !draft.send })} />
        </View>
      </Field>
      {draft.pin !== null && <TextField label={t("pinOrder")} hint={invalidPin ? t("pinInvalid") : undefined} colors={colors} value={draft.pin} disabled={locked} onChange={(value) => set({ pin: value })} />}
    </View>
  );
}

function HistoryList(props: { prompt: Prompt; colors: Colors; blocked: boolean; onRestored(prompt: Prompt): Promise<void>; onFailed(): void }) {
  const { prompt, colors, blocked, onRestored, onFailed } = props;
  const { t } = useTranslation(messages);
  const versions = useRpc(listVersions);
  const read = useRpc(readVersion);
  const restore = useRpc(restoreVersion);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = useQuery({ queryKey: ["hs-prompts", "versions", prompt.id, prompt.revision], queryFn: () => versions({ id: prompt.id }) });
  const content = useQuery({ queryKey: ["hs-prompts", "version", prompt.id, open], queryFn: () => read({ id: prompt.id, filename: open! }), enabled: open !== null });
  const failure = error ?? (list.error ? errorText(list.error) : content.error ? errorText(content.error) : null);
  return (
    <View testID="hs-prompts-history" style={{ gap: 8, padding: 12, borderRadius: 8, borderWidth: 1, borderColor: colors.border }}>
      {failure && <Notice text={failure} colors={colors} tone="danger" />}
      {list.data?.length === 0 && <Notice text={t("noHistory")} colors={colors} />}
      <View style={wrapRow}>
        {(list.data ?? []).map(({ filename, version, createdAt }) => (
          <Chip key={filename} title={`v${version} · ${new Date(createdAt).toLocaleString()}`} active={open === filename} colors={colors} onPress={() => setOpen(open === filename ? null : filename)} />
        ))}
      </View>
      {open && content.data && (
        <>
          <Text selectable style={{ color: colors.foreground, fontSize: 13, lineHeight: 19 }}>{content.data.content}</Text>
          <View style={wrapRow}>
            <Button
              title={t("restore")}
              icon="RotateCcw"
              tone="primary"
              colors={colors}
              disabled={blocked || busy}
              onPress={() => {
                setBusy(true);
                setError(null);
                restore({ id: prompt.id, filename: open, revision: prompt.revision })
                  .then(onRestored)
                  .catch((reason: unknown) => { setError(errorText(reason)); onFailed(); })
                  .finally(() => setBusy(false));
              }}
            />
          </View>
        </>
      )}
    </View>
  );
}
