/**
 * Shows a suggestion as the placeholder of an empty composer and accepts it with the right arrow. Paseo
 * has no API for the placeholder, so on web and desktop this reads the page. Adapted from Prompt
 * suggestions 0.3.0 (MIT, Copyright (c) 2026 961853266hyt); see THIRD_PARTY_NOTICES.md. When
 * anything here cannot be proven it changes nothing, and the button above the composer remains.
 */
import { Platform } from "react-native";

const COMPOSER = "textarea[data-composer-input]";

// This plugin typechecks without the DOM library. Declare only what this module uses.
interface ComposerField {
  readonly value: string;
  readonly isConnected: boolean;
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

/**
 * Makes sure the composer on screen shows `text` after it was inserted through Paseo's API, and
 * writes it into the field itself when it does not. Returns false when no field on screen can prove
 * it either way, as on a phone. The log says what was found, never the text.
 */
export function ensureShown(agentId: string, text: string): boolean {
  if (Platform.OS !== "web") return false;
  const all = Array.from(document.querySelectorAll(COMPOSER));
  const fields = all.filter((field) => field.getClientRects().length > 0 && agentIdOf(field) === agentId);
  const field = fields[0];
  if (!field) {
    console.warn(`[hs-prompts] No composer on screen for this agent (${all.length} in the page)`);
    return false;
  }
  if (fields.some(({ value }) => value.includes(text))) return true;
  console.warn(`[hs-prompts] The composer did not show the inserted text, so it was written directly (${fields.length} on screen, ${all.length} in the page, ${field.value.length} characters before)`);
  const start = Math.min(field.selectionStart, field.value.length);
  setNativeValue(field, field.value.slice(0, start) + text + field.value.slice(Math.max(start, field.selectionEnd)));
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.focus();
  field.setSelectionRange(start + text.length, start + text.length);
  return field.value.includes(text);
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
