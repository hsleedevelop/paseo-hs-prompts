import type { PluginServerContext } from "@getpaseo/plugin/server";
import { libraryDirectory, readLibrary } from "./server/library";
import { listPrompts } from "./shared/prompts";

export default function contribute(server: PluginServerContext) {
  server.handle(listPrompts, async () => {
    const directory = await libraryDirectory();
    return { directory, ...(await readLibrary(directory)) };
  });
  return () => {};
}
