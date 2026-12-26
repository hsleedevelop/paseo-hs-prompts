import assert from "node:assert/strict";
import { test } from "node:test";
import { createSingleFlight, defaultAction, insertPrompt } from "../client/composer-write.ts";
import { fillTemplate, parseVariables } from "../shared/templates.ts";

test("inserts at the cursor and keeps the text when focus is refused", async () => {
  const calls: string[] = [];
  const composer = {
    insertText: (text: string) => void calls.push(text),
    focus: () => Promise.reject(new Error("not on screen")),
  };
  await insertPrompt(composer, "진행해", "none");
  assert.deepEqual(calls, ["진행해"]);
});

test("a missing composer is an error, never a send", async () => {
  await assert.rejects(insertPrompt(undefined, "진행해", "입력창 없음"), /입력창 없음/);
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
