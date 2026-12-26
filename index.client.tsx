import type { PluginClientContext } from "@getpaseo/plugin/client";
import { DraftPromptPicker } from "./client/draft-picker";
import { messages } from "./client/messages";
import { PromptPill } from "./client/picker";

export default function contribute(client: PluginClientContext) {
  const removers = [
    client.addComposerPillItem({ id: "prompts", title: messages.message("prompts"), Component: PromptPill }),
    client.addComposerItem({ id: "prompts", Component: DraftPromptPicker }),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}
