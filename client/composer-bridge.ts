/**
 * Shows a suggestion as the placeholder of an empty composer and accepts it with the right arrow. Paseo
 * has no API for the placeholder, so on web and desktop this reads the page. Adapted from Prompt
 * suggestions 0.3.0 (MIT, Copyright (c) 2026 961853266hyt); see THIRD_PARTY_NOTICES.md. When
 * anything here cannot be proven it changes nothing, and the button above the composer remains.
 */
import { Platform } from "react-native";
import type { ComposerReader } from "./composer-write";

const COMPOSER = "textarea[data-composer-input]";

// This plugin typechecks without the DOM library. Declare only what this module uses.
interface ComposerField {
  readonly value: string;
  readonly isConnected: boolean;
  readonly readOnly: boolean;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  readonly selectionStart: number;
  readonly selectionEnd: number;
  getClientRects(): { readonly length: number };
  setSelectionRange(start: number, end: number): void;
  focus(): void;
  dispatchEvent(event: object): boolean;
}
interface KeyDownEvent {
  readonly key: string;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly isComposing: boolean;
  readonly target: unknown;
  preventDefault(): void;
  stopImmediatePropagation(): void;
}
declare const document: {
  body: object;
  readonly activeElement: unknown;
  querySelectorAll(selector: string): ArrayLike<ComposerField>;
  addEventListener(type: "keydown", listener: (event: KeyDownEvent) => void, capture: boolean): void;
  removeEventListener(type: "keydown", listener: (event: KeyDownEvent) => void, capture: boolean): void;
};
declare const Event: new (type: "input", init: { bubbles: boolean }) => object;
declare const MutationObserver: new (callback: () => void) => {
  observe(target: object, options: { childList: boolean; subtree: boolean; attributes: boolean; attributeFilter: string[] }): void;
  disconnect(): void;
};
declare function requestAnimationFrame(callback: () => void): number;
declare function cancelAnimationFrame(handle: number): void;

export type SuggestionSource = {
  /** The suggestion to show for an agent now. */
  get(agentId: string): string | undefined;
  subscribe(listener: () => void): () => void;
  accept(agentId: string, text: string): void;
};

export function startComposerBridge(source: SuggestionSource): () => void {
  if (Platform.OS !== "web") return () => {};
  const owned = new Map<ComposerField, { original: string | null; applied: string }>();
  let frame: number | null = null;

  const restore = (field: ComposerField) => {
    const mine = owned.get(field);
    if (!mine) return;
    owned.delete(field);
    // Anything but our own text is the app's, and stays.
    if (field.getAttribute("placeholder") !== mine.applied) return;
    if (mine.original === null) field.removeAttribute("placeholder");
    else field.setAttribute("placeholder", mine.original);
  };
  const show = (field: ComposerField, text: string) => {
    const applied = `${text}  →`;
    const current = field.getAttribute("placeholder");
    if (current === applied) return;
    const mine = owned.get(field);
    owned.set(field, { original: mine && current === mine.applied ? mine.original : current, applied });
    field.setAttribute("placeholder", applied);
  };
  const sync = () => {
    frame = null;
    for (const field of Array.from(document.querySelectorAll(COMPOSER))) {
      const agentId = agentIdOf(field);
      const text = agentId ? source.get(agentId) : undefined;
      if (text) show(field, text);
      else restore(field);
    }
    for (const field of [...owned.keys()]) if (!field.isConnected) owned.delete(field);
  };
  const schedule = () => {
    frame ??= requestAnimationFrame(sync);
  };
  const onKeyDown = (event: KeyDownEvent) => {
    if (event.key !== "ArrowRight" || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    const field = asComposer(event.target);
    // Only what is on screen as the placeholder can be accepted; with text, the arrow moves the cursor.
    if (!field || field.value.length > 0 || !owned.has(field)) return;
    const agentId = agentIdOf(field);
    const text = agentId ? source.get(agentId) : undefined;
    if (!agentId || !text) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    source.accept(agentId, text);
  };

  const observer = new MutationObserver(schedule);
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["placeholder"] });
  const unsubscribe = source.subscribe(schedule);
  document.addEventListener("keydown", onKeyDown, true);
  schedule();
  return () => {
    unsubscribe();
    observer.disconnect();
    document.removeEventListener("keydown", onKeyDown, true);
    if (frame !== null) cancelAnimationFrame(frame);
    for (const field of [...owned.keys()]) restore(field);
  };
}

/** While a popover closes. */
const REFOCUS_MS = [50, 150, 300];

/**
 * The composer the user sees. The app can keep a second, hidden copy of a workspace mounted, and
 * Paseo's composer API may then read and write the hidden copy: the text never shows and the call
 * still succeeds. On web and desktop this uses the field on screen, the way typing does; elsewhere,
 * or when no field is on screen, it is Paseo's own composer.
 */
export function onScreen(agentId: string, api: ComposerReader): ComposerReader {
  if (Platform.OS !== "web") return api;
  return () => {
    const field = Array.from(document.querySelectorAll(COMPOSER))
      .find((candidate) => candidate.getClientRects().length > 0 && !candidate.readOnly && agentIdOf(candidate) === agentId);
    if (!field) return api();
    return {
      prompt: field.value,
      setPrompt: (text) => typeInto(field, text, text.length),
      insertText(text) {
        const { value, selectionStart, selectionEnd } = field;
        typeInto(field, value.slice(0, selectionStart) + text + value.slice(selectionEnd), selectionStart + text.length);
      },
      async focus(options) {
        field.focus();
        if (options?.selection) field.setSelectionRange(options.selection.start, options.selection.end);
        // A popover that closes after this hands the focus back to its button, so take it again.
        for (const delay of REFOCUS_MS) setTimeout(() => document.activeElement !== field && field.isConnected && field.focus(), delay);
      },
    };
  };
}

function typeInto(field: ComposerField, value: string, cursor: number): void {
  setNativeValue(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.setSelectionRange(cursor, cursor);
}

/** React ignores a plain assignment to `value`; the prototype's setter plus an `input` event is what it listens to. */
function setNativeValue(field: ComposerField, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field) as object, "value")?.set;
  setter?.call(field, value);
}

function asComposer(target: unknown): ComposerField | null {
  const matches = (target as { matches?: unknown } | null)?.matches;
  return typeof matches === "function" && matches.call(target, COMPOSER) === true ? (target as ComposerField) : null;
}

interface FiberLike {
  return: FiberLike | null;
  alternate: FiberLike | null;
  memoizedProps: Record<string, unknown> | null;
}

/**
 * The composer receives `agentId` and `workspaceId` as props, so the nearest React node with both
 * names the agent. A node whose alternate disagrees is mid-update and proves nothing.
 */
function agentIdOf(field: ComposerField): string | null {
  const key = Object.keys(field).find((name) => name.startsWith("__reactFiber$"));
  if (!key) return null;
  let node = (field as unknown as Record<string, FiberLike | null>)[key] ?? null;
  for (; node; node = node.return) {
    const props = node.memoizedProps;
    if (!props || typeof props.agentId !== "string" || !("workspaceId" in props)) continue;
    const alternate = node.alternate?.memoizedProps;
    return alternate && alternate.agentId !== props.agentId ? null : props.agentId;
  }
  return null;
}
