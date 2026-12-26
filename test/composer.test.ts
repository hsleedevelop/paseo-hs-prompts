import assert from "node:assert/strict";
import { test } from "node:test";
import { createSingleFlight, defaultAction, insertVerified, undoReplacement, writePrompt, type ComposerReader } from "../client/composer-write.ts";
import { askFor, renderPrompt, type AutoValues } from "../shared/render.ts";
import { fillTemplate, parseVariables } from "../shared/templates.ts";

/** A composer whose reader returns snapshots, as Paseo's does. */
function fakeComposer(prompt = "", at = prompt.length) {
  const state = { prompt, at, focused: null as number | null | undefined };
  const read: ComposerReader = () => ({
    prompt: state.prompt,
    insertText(text) {
      state.prompt = state.prompt.slice(0, state.at) + text + state.prompt.slice(state.at);
      state.at += text.length;
    },
    setPrompt(text) { state.prompt = text; },
    async focus(options) { state.focused = options?.selection?.start ?? null; },
  });
  return { state, read };
}
const plain = (text: string) => ({ text, cursor: null, wraps: false });
const place: AutoValues = { prompt: "", date: "2026-12-26", branch: "main", project: "hs-apps", workspace: "w", directory: "/tmp" };

test("inserts at the cursor, keeps the draft, and survives a refused focus", async () => {
  const { state, read } = fakeComposer("앞 뒤", 2);
  const refusing: ComposerReader = () => ({ ...read()!, focus: () => Promise.reject(new Error("not on screen")) });
  assert.equal(await writePrompt(refusing, plain("진행해 "), "none"), null);
  assert.equal(state.prompt, "앞 진행해 뒤");
});

test("a missing composer is an error, never a send", async () => {
  await assert.rejects(writePrompt(() => undefined, plain("진행해"), "입력창 없음"), /입력창 없음/);
});

test("wraps the draft with {{prompt}} and can put it back until it is edited", async () => {
  const { state, read } = fakeComposer("  로그인 버그 {{ x }}");
  const content = "계획만: {{ prompt }}\n{{ cursor }}끝";
  const rendered = renderPrompt(content, { ...place, prompt: state.prompt });
  assert.deepEqual(rendered, { text: "계획만:   로그인 버그 {{ x }}\n끝", cursor: 22, wraps: true });
  const replacement = await writePrompt(read, rendered, "none");
  assert.equal(state.prompt, rendered.text);
  assert.equal(state.focused, 22);
  assert.equal(await undoReplacement(read, replacement!), true);
  assert.equal(state.prompt, "  로그인 버그 {{ x }}");

  await writePrompt(read, rendered, "none");
  state.prompt += " 더 씀";
  assert.equal(await undoReplacement(read, replacement!), false);
  assert.equal(state.prompt, `${rendered.text} 더 씀`);

  const empty = fakeComposer();
  assert.equal(await writePrompt(empty.read, renderPrompt(content, place), "none"), null);
});

test("puts the cursor where {{cursor}} stood, also inside a draft", async () => {
  const rendered = renderPrompt("리뷰: {{cursor}} 부탁", place);
  assert.deepEqual(rendered, { text: "리뷰:  부탁", cursor: 4, wraps: false });
  const empty = fakeComposer();
  await writePrompt(empty.read, rendered, "none");
  assert.equal(empty.state.focused, 4);
  const draft = fakeComposer("앞 뒤", 2);
  await writePrompt(draft.read, rendered, "none");
  assert.deepEqual([draft.state.prompt, draft.state.focused], ["앞 리뷰:  부탁뒤", 6]);
});

test("asks only for what the place cannot tell", () => {
  const content = "{{ branch }} {{ 대상 }} {{ date }} {{ project | 없음 }}";
  assert.deepEqual(askFor(content, place), [{ name: "대상" }]);
  assert.deepEqual(askFor(content, { ...place, branch: null, project: null }).map(({ name }) => name), ["branch", "대상", "project"]);
  assert.equal(renderPrompt(content, { ...place, branch: null, project: null }, { branch: "dev", 대상: "PR", project: "없음" }).text, "dev PR 2026-12-26 없음");
});

test("a row inserts unless the prompt opts into sending and an agent exists", () => {
  assert.equal(defaultAction({ send: false }, true), "insert");
  assert.equal(defaultAction({ send: true }, true), "send");
  assert.equal(defaultAction({ send: true }, false), "insert");
});

test("ignores a second press while the first is pending, and recovers after a failure", async () => {
  const once = createSingleFlight();
  let finish = () => {};
  const first = once(() => new Promise<void>((resolve) => (finish = resolve)));
  assert.equal(await once(async () => assert.fail("ran twice")), false);
  finish();
  assert.equal(await first, true);
  await assert.rejects(once(() => Promise.reject(new Error("offline"))), /offline/);
  assert.equal(await once(async () => {}), true);
});

test("fills variables, defaults and escapes, and leaves code alone", () => {
  const text = "{{ 대상 }}을 {{ who | 나 }}에게. `{{ code }}` \\{{ raw }}";
  assert.deepEqual(parseVariables(text), [{ name: "대상" }, { name: "who", fallback: "나" }]);
  assert.equal(fillTemplate(text, { 대상: "PR" }), "PR을 나에게. `{{ code }}` {{ raw }}");
  assert.throws(() => fillTemplate(text, {}), /대상/);
});

test("insertVerified sets an empty composer whole, inserts into a draft, and confirms the write", async () => {
  const empty = fakeComposer();
  assert.equal(await insertVerified(empty.read, "커밋하고 푸시해줘"), true);
  assert.equal(empty.state.prompt, "커밋하고 푸시해줘");
  assert.equal(empty.state.focused, "커밋하고 푸시해줘".length);
  // Another suggestion takes the place of the one before it, and the same one changes nothing.
  for (const text of ["푸시만 해줘", "푸시만 해줘"]) {
    assert.equal(await insertVerified(empty.read, text, ["커밋하고 푸시해줘", "푸시만 해줘"]), true);
    assert.equal(empty.state.prompt, "푸시만 해줘");
  }
  const draft = fakeComposer("앞 뒤", 2);
  assert.equal(await insertVerified(draft.read, "X"), true);
  assert.equal(draft.state.prompt, "앞 X뒤");
});

test("insertVerified reports false when the write does not take, so the caller keeps the suggestion", async () => {
  // A composer whose writes do nothing, as the app's did during the bug.
  const state = { prompt: "", at: 0, focused: null as number | null | undefined };
  const read: ComposerReader = () => ({ prompt: state.prompt, insertText() {}, setPrompt() {}, async focus() {} });
  assert.equal(await insertVerified(read, "커밋해줘"), false);
  assert.equal(state.prompt, "");
  assert.equal(await insertVerified(() => undefined, "커밋해줘"), false);
});

test("insertVerified waits for the app to publish the text, which it does only after painting", async () => {
  const { state, read } = fakeComposer();
  const published = { prompt: "" };
  const late: ComposerReader = () => ({
    ...read()!,
    prompt: published.prompt,
    setPrompt(text) { state.prompt = text; setTimeout(() => (published.prompt = text), 40); },
  });
  assert.equal(await insertVerified(late, "커밋해줘"), true);
  assert.equal(state.focused, "커밋해줘".length);
});
