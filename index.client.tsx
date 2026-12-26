import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { DraftPromptPicker } from "./client/draft-picker";
import { Scope } from "./client/ending";
import { LibraryScreen } from "./client/library-screen";
import { messages } from "./client/messages";
import { createPromptPills } from "./client/picker";
import { createSuggestions } from "./client/suggestions";
import { replacements } from "./client/use-prompt";
import { promptAttachment } from "./shared/prompts";
import { PINNED_BUTTONS } from "./shared/settings";

function LibraryItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return <SidebarRow icon="TextCursorInput" active={currentScreen?.screenId === "library"} onPress={() => openScreen({ screenId: "library" })} />;
}

export default function contribute(client: PluginClientContext) {
  const title = messages.message("prompts");
  // One HS Prompts button opens everything: saved prompts, the next-prompt suggestions, and manage.
  const suggestions = createSuggestions(client);
  const { PromptPill, UndoPill, createPinnedPill } = createPromptPills((selector) => client.composers(selector), suggestions.Section);
  const removers = [
    client.addComposerPillItem({ id: "prompts", title, Component: PromptPill }),
    ...Array.from({ length: PINNED_BUTTONS }, (_, index) =>
      client.addComposerPillItem({ id: `pinned-${index + 1}`, title: messages.message("pinnedButtons"), Component: createPinnedPill(index) })),
    client.addComposerPillItem({ id: "undo", title: messages.message("undo"), Component: UndoPill }),
    client.addComposerPillItem({ id: "scope", title: messages.message("scope"), Component: Scope }),
    suggestions.dispose,
    client.addComposerItem({ id: "prompts", Component: DraftPromptPicker }),
    client.addAttachmentSource(promptAttachment),
    client.addScreen({ id: "library", title, Component: LibraryScreen }),
    client.addSidebarHeaderItem({ id: "library", title, Component: LibraryItem }),
    client.addCommandCenterItem({ id: "library", title, icon: "TextCursorInput", context: "global", onSelect: ({ openScreen }) => openScreen({ screenId: "library" }) }),
  ];
  return () => {
    for (const remove of removers) remove();
    replacements.clear();
  };
}
