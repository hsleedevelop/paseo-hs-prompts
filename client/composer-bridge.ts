/**
 * Shows a suggestion as the placeholder of an empty composer and accepts it with the right arrow. Paseo
 * has no API for the placeholder, so on web and desktop this reads the page. Adapted from Prompt
 * suggestions 0.3.0 (MIT, Copyright (c) 2026 961853266hyt); see THIRD_PARTY_NOTICES.md. When
 * anything here cannot be proven it changes nothing, and the button above the composer remains.
 */
import { Platform } from "react-native";

/** Paseo's rich-text message box, since 0.23.0. It is not a form field: it has no `value`. */
const COMPOSER = "[data-prompt-editor]";
/** Paseo draws this attribute as the placeholder while the box is empty. */
const PLACEHOLDER = "aria-placeholder";
/** Present only while the box is empty. */
const EMPTY = "data-empty";

// This plugin typechecks without the DOM library. Declare only what this module uses.
interface ComposerField {
  readonly isConnected: boolean;
  readonly parentElement: object | null;
  hasAttribute(name: string): boolean;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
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
  querySelectorAll(selector: string): ArrayLike<ComposerField>;
  addEventListener(type: "keydown", listener: (event: KeyDownEvent) => void, capture: boolean): void;
  removeEventListener(type: "keydown", listener: (event: KeyDownEvent) => void, capture: boolean): void;
};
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
    if (field.getAttribute(PLACEHOLDER) !== mine.applied) return;
    if (mine.original === null) field.removeAttribute(PLACEHOLDER);
    else field.setAttribute(PLACEHOLDER, mine.original);
  };
  const show = (field: ComposerField, text: string) => {
    const applied = `${text}  →`;
    const current = field.getAttribute(PLACEHOLDER);
    if (current === applied) return;
    const mine = owned.get(field);
    owned.set(field, { original: mine && current === mine.applied ? mine.original : current, applied });
    field.setAttribute(PLACEHOLDER, applied);
  };
  const sync = () => {
    frame = null;
    for (const field of Array.from(document.querySelectorAll(COMPOSER))) {
      const agentId = agentIdOf(field);
      const text = agentId ? source.get(agentId) : undefined;
      if (text) show(field, text);
      else restore(field);
    }
    // The app takes a box off the page and puts the same one back, so it must leave without our text.
    for (const field of [...owned.keys()]) if (!field.isConnected) restore(field);
  };
  const schedule = () => {
    frame ??= requestAnimationFrame(sync);
  };
  const onKeyDown = (event: KeyDownEvent) => {
    if (event.key !== "ArrowRight" || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    const field = asComposer(event.target);
    // Only what is on screen as the placeholder can be accepted; with text, the arrow moves the cursor.
    if (!field || !field.hasAttribute(EMPTY) || !owned.has(field)) return;
    const agentId = agentIdOf(field);
    const text = agentId ? source.get(agentId) : undefined;
    if (!agentId || !text) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    source.accept(agentId, text);
  };

  const observer = new MutationObserver(schedule);
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: [PLACEHOLDER] });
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
 * names the agent. The editor library makes the box itself, so React is first found on an element
 * around it. A node whose alternate disagrees is mid-update and proves nothing.
 */
function agentIdOf(field: ComposerField): string | null {
  for (let node = fiberAround(field); node; node = node.return) {
    const props = node.memoizedProps;
    if (!props || typeof props.agentId !== "string" || !("workspaceId" in props)) continue;
    const alternate = node.alternate?.memoizedProps;
    return alternate && alternate.agentId !== props.agentId ? null : props.agentId;
  }
  return null;
}

function fiberAround(field: ComposerField): FiberLike | null {
  for (let element: object | null = field; element; element = (element as ComposerField).parentElement) {
    const key = Object.keys(element).find((name) => name.startsWith("__reactFiber$"));
    if (key) return (element as Record<string, FiberLike | null>)[key] ?? null;
  }
  return null;
}
