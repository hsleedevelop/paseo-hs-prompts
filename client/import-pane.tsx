import { useRpc, useTranslation } from "@getpaseo/plugin/client";
import { useState } from "react";
import { Text, View } from "react-native";
import { importPrompts, type ImportResult } from "../shared/prompts";
import { useLibraryChanged } from "./library";
import { messages } from "./messages";
import { Button, errorText, Notice, TextField, wrapRow, type Colors } from "./ui";

/** Copies Markdown files or folders from the daemon host into the library. */
export function ImportPane({ colors }: { colors: Colors }) {
  const { t } = useTranslation(messages);
  const run = useRpc(importPrompts);
  const libraryChanged = useLibraryChanged();
  const [paths, setPaths] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const list = paths.split("\n").map((path) => path.trim()).filter(Boolean);
  const start = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult(await run({ paths: list }));
      await libraryChanged();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: 14 }}>
      <Text style={{ color: colors.foreground, fontSize: 16, fontWeight: "600" }}>{t("import")}</Text>
      <TextField label={t("importPaths")} hint={t("importHint")} colors={colors} value={paths} disabled={busy} lines={4} placeholder="~/prompts" onChange={setPaths} />
      <View style={wrapRow}><Button title={t("import")} icon="Import" tone="primary" colors={colors} disabled={busy || list.length === 0} onPress={() => void start()} /></View>
      {error && <Notice text={error} colors={colors} tone="danger" />}
      {result && <Notice text={t("imported", { total: result.imported.length })} colors={colors} tone="success" />}
      {result?.skipped.map(({ source, reason }, index) => <Notice key={index} text={`${source}: ${reason}`} colors={colors} tone="warning" />)}
    </View>
  );
}
