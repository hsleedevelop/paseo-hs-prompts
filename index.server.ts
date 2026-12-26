import { pathToFileURL } from "node:url";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { gitStatus, hasRepository, initializeGit, synchronizeGit } from "./server/git";
import { PromptLibrary } from "./server/library";
import { setEnding } from "./server/ending";
import { contributeSuggestions } from "./server/suggest";
import { SyncScheduler } from "./server/sync";
import { setEndingRpc } from "./shared/ending";
import * as rpc from "./shared/prompts";
import { hsSettings } from "./shared/settings";
import { previewOf, searchPrompts, sortPrompts } from "./shared/search";

const GIT_OFF = "Turn on Git sync first.";

export default function contribute(server: PluginServerContext) {
  const stopSuggestions = contributeSuggestions(server, server.registerSettings(hsSettings));
  const library = new PromptLibrary();
  const scheduler = new SyncScheduler({
    settings: () => library.settings(),
    initialized: (settings) => hasRepository(settings.directory),
    sync: (settings) => {
      if (!settings.gitEnabled) throw new Error(GIT_OFF);
      return synchronizeGit(settings.directory, (operation) => library.exclusive(operation));
    },
    synced: () => library.invalidate(),
  });
  library.onChange = () => scheduler.changed();
  scheduler.reload().catch((error: unknown) => console.error("[hs-prompts] Sync did not start", error));

  server.handle(setEndingRpc, async ({ agentId, draft }, { paseo }) => ({ text: await setEnding(paseo, agentId, draft) }));
  server.handle(rpc.listPrompts, (input) => library.list(input));
  server.handle(rpc.savePrompt, (input) => library.save(input));
  server.handle(rpc.archivePrompt, (input) => library.archive(input));
  server.handle(rpc.listVersions, ({ id }) => library.versions(id));
  server.handle(rpc.readVersion, (input) => library.version(input));
  server.handle(rpc.restoreVersion, (input) => library.restore(input));
  server.handle(rpc.importPrompts, (input) => library.import(input));
  server.handle(rpc.searchAttachments, async ({ query }) => {
    const found = searchPrompts(sortPrompts((await library.list()).prompts), query).slice(0, 50);
    return {
      items: await Promise.all(found.map(async (prompt) => ({
        id: prompt.id, identifier: "", title: prompt.title, subtitle: previewOf(prompt), text: prompt.content.trim(),
        url: pathToFileURL(await library.fileOf(prompt.id)).href, resourceType: "prompt",
      }))),
    };
  });

  server.handle(rpc.getLibrarySettings, () => library.settings());
  server.handle(rpc.saveLibrarySettings, async (input) => {
    const settings = await library.configure(input);
    await scheduler.reload();
    return settings;
  });
  server.handle(rpc.getGitStatus, () => library.withRoot((root) => gitStatus(root)));
  server.handle(rpc.initGit, ({ remote, branch }) => scheduler.exclusive(() => library.withRoot((root, settings) => {
    if (!settings.gitEnabled) throw new Error(GIT_OFF);
    return initializeGit(root, remote, branch);
  })));
  server.handle(rpc.syncGit, () => scheduler.syncNow());
  server.handle(rpc.getSyncState, ({ opened }) => (opened ? scheduler.opened() : scheduler.snapshot()));

  return () => {
    stopSuggestions();
    scheduler.dispose();
  };
}
