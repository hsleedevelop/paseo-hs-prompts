import { useRpc, useSettings, useTranslation } from "@getpaseo/plugin/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Text, View } from "react-native";
import { getGitStatus, getLibrarySettings, getSyncState, initGit, saveLibrarySettings, syncGit, syncModes, type LibrarySettings } from "../shared/prompts";
import { hsSettings, PINNED_BUTTONS, type HsSettings } from "../shared/settings";
import { getSuggestionStats } from "../shared/suggestions";
import { useLibraryChanged } from "./library";
import { messages } from "./messages";
import { Button, Chip, errorText, Field, Notice, TextField, wrapRow, type Colors } from "./ui";

/** Aliases that follow the newest model of each family. */
const MODELS = ["haiku", "sonnet", "opus"];
const STATS_DAYS = 14;
const INTERVALS = [5, 15, 30, 60];
const KEY = ["hs-prompts", "library-settings"];

export function SettingsPane({ colors }: { colors: Colors }) {
  const { t } = useTranslation(messages);
  return (
    <View style={{ gap: 22 }}>
      <Text style={{ color: colors.foreground, fontSize: 16, fontWeight: "600" }}>{t("settings")}</Text>
      <HostSettings colors={colors} />
      <LibrarySettingsForm colors={colors} />
    </View>
  );
}

function HostSettings({ colors }: { colors: Colors }) {
  const { t } = useTranslation(messages);
  const settings = useSettings(hsSettings);
  if (settings.status === "loading") return <Notice text={t("loading")} colors={colors} />;
  if (settings.status !== "ready") {
    return (
      <View style={wrapRow}>
        <Notice text={settings.error} colors={colors} tone="danger" />
        {settings.status === "invalid" && <Button title={t("resetSettings")} colors={colors} onPress={() => void settings.reset()} />}
      </View>
    );
  }
  const { values, revision, saving, saveError } = settings;
  const set = (patch: Partial<HsSettings>) => void settings.save({ ...values, ...patch }, revision);
  return (
    <View style={{ gap: 14 }}>
      {saveError && <Notice text={saveError} colors={colors} tone="danger" />}
      <Field label={t("pinnedButtons")} hint={t("pinnedButtonsHint", { max: PINNED_BUTTONS })} colors={colors}>
        <OnOff value={values.pinnedButtons} colors={colors} disabled={saving} onChange={(pinnedButtons) => set({ pinnedButtons })} />
      </Field>
      <Field label={t("suggestions")} hint={t("suggestionsHint")} colors={colors}>
        <OnOff value={values.suggestions} colors={colors} disabled={saving} onChange={(suggestions) => set({ suggestions })} />
      </Field>
      {values.suggestions && (
        <>
          <Field label={t("suggestFor")} colors={colors}>
            <View style={wrapRow}>
              <Chip title={t("allAgents")} active={values.providers.length === 0} colors={colors} disabled={saving} onPress={() => set({ providers: [] })} />
              <Chip title={t("claudeOnly")} active={values.providers.join() === "claude"} colors={colors} disabled={saving} onPress={() => set({ providers: ["claude"] })} />
            </View>
          </Field>
          <Field label={t("model")} hint={t("modelHint")} colors={colors}>
            <View style={wrapRow}>
              {MODELS.map((model) => <Chip key={model} title={model} active={values.model === model} colors={colors} disabled={saving} onPress={() => set({ model })} />)}
            </View>
          </Field>
          <Stats colors={colors} />
        </>
      )}
    </View>
  );
}

/** How often suggestions were worth using. */
function Stats({ colors }: { colors: Colors }) {
  const { t } = useTranslation(messages);
  const read = useRpc(getSuggestionStats);
  const stats = useQuery({ queryKey: ["hs-prompts", "stats"], queryFn: () => read({ days: STATS_DAYS }), refetchOnMount: "always" }).data;
  if (!stats) return null;
  const rate = stats.offered === 0 ? 0 : Math.round((stats.used / stats.offered) * 100);
  return <Notice colors={colors} text={t("stats", { days: STATS_DAYS, offered: stats.offered, used: stats.used, rate, sentAsIs: stats.sentAsIs, changed: stats.changed })} />;
}

export function OnOff({ value, colors, disabled, onChange }: { value: boolean; colors: Colors; disabled: boolean; onChange(value: boolean): void }) {
  const { t } = useTranslation(messages);
  return (
    <View style={wrapRow}>
      <Chip title={t("off")} active={!value} colors={colors} disabled={disabled} onPress={() => value && onChange(false)} />
      <Chip title={t("on")} active={value} colors={colors} disabled={disabled} onPress={() => !value && onChange(true)} />
    </View>
  );
}

function LibrarySettingsForm({ colors }: { colors: Colors }) {
  const { t } = useTranslation(messages);
  const read = useRpc(getLibrarySettings);
  const write = useRpc(saveLibrarySettings);
  const status = useRpc(getGitStatus);
  const connect = useRpc(initGit);
  const syncNow = useRpc(syncGit);
  const syncState = useRpc(getSyncState);
  const libraryChanged = useLibraryChanged();
  const queries = useQueryClient();
  const settings = useQuery({ queryKey: KEY, queryFn: () => read({}) });
  const saved = settings.data;
  const git = useQuery({ queryKey: [...KEY, "git"], queryFn: () => status({}), enabled: saved?.gitEnabled === true });
  const state = useQuery({ queryKey: [...KEY, "state"], queryFn: () => syncState({}), enabled: saved?.gitEnabled === true, refetchInterval: 5_000 });
  const [directory, setDirectory] = useState<string | null>(null);
  const [remote, setRemote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; failed: boolean } | null>(null);

  const attempt = async (action: () => Promise<string>) => {
    setBusy(true);
    setResult(null);
    try {
      setResult({ text: await action(), failed: false });
    } catch (error) {
      setResult({ text: errorText(error), failed: true });
    } finally {
      await queries.invalidateQueries({ queryKey: KEY });
      setBusy(false);
    }
  };
  if (!saved) return <Notice text={settings.error ? errorText(settings.error) : t("loading")} colors={colors} tone={settings.error ? "danger" : "muted"} />;
  const change = (patch: Partial<LibrarySettings>) => attempt(async () => {
    await write({ ...saved, ...patch });
    setDirectory(null);
    await libraryChanged();
    return t("settingsSaved");
  });
  const path = directory ?? saved.directory;
  const url = remote ?? git.data?.remote ?? "";
  const failure = state.data?.lastError || (git.error ? errorText(git.error) : "");
  return (
    <View style={{ gap: 14 }}>
      <TextField label={t("directory")} hint={t("directoryHint")} colors={colors} value={path} disabled={busy} onChange={setDirectory} />
      {path.trim() !== saved.directory && <View style={wrapRow}><Button title={t("useDirectory")} tone="primary" colors={colors} disabled={busy || !path.trim()} onPress={() => void change({ directory: path.trim() })} /></View>}
      <Field label={t("gitSync")} hint={t("gitHint")} colors={colors}>
        <OnOff value={saved.gitEnabled} colors={colors} disabled={busy} onChange={(gitEnabled) => void change({ gitEnabled })} />
      </Field>
      {saved.gitEnabled && (
        <>
          <TextField label={t("remote")} hint={t("remoteHint")} colors={colors} value={url} disabled={busy} placeholder="git@github.com:you/prompts.git" onChange={setRemote} />
          <View style={wrapRow}>
            <Button title={t("connect")} icon="Link" colors={colors} disabled={busy || (git.data?.initialized === true && url.trim() === git.data.remote)} onPress={() => void attempt(async () => { const { message } = await connect({ remote: url }); setRemote(null); return message; })} />
            <Button title={t("syncNow")} icon="RefreshCw" tone="primary" colors={colors} disabled={busy || !git.data?.initialized || state.data?.running === true} onPress={() => void attempt(async () => { const { message } = await syncNow({}); await libraryChanged(); return message; })} />
          </View>
          <Field label={t("syncWhen")} colors={colors}>
            <View style={wrapRow}>
              {syncModes.map((mode) => <Chip key={mode} title={t(`sync_${mode}`)} active={saved.syncMode === mode} colors={colors} disabled={busy} onPress={() => void change({ syncMode: mode })} />)}
            </View>
            {saved.syncMode === "interval" && (
              <View style={wrapRow}>
                {INTERVALS.map((minutes) => <Chip key={minutes} title={t("everyMinutes", { minutes })} active={saved.syncInterval === minutes} colors={colors} disabled={busy} onPress={() => void change({ syncInterval: minutes })} />)}
              </View>
            )}
          </Field>
          {state.data?.lastSyncedAt && <Notice text={t("lastSynced", { time: new Date(state.data.lastSyncedAt).toLocaleString() })} colors={colors} />}
          {failure !== "" && !result?.failed && <Notice text={failure} colors={colors} tone="danger" />}
        </>
      )}
      {result && <Notice text={result.text} colors={colors} tone={result.failed ? "danger" : "success"} />}
    </View>
  );
}
