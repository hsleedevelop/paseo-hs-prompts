import assert from "node:assert/strict";
import { test } from "node:test";
import { endingText, lastReply, wantsEnding } from "../shared/ending.ts";

test("only a short instruction wants an ending", () => {
  for (const draft of ["진행해", " 다음 진행 ", "응, 제안대로 적용해줘"]) assert.equal(wantsEnding(draft), true, draft);
  for (const draft of ["", "  ", "/verify", "!ls", "이게 뭐야?", "테스트를 모두 통과시키고 PR까지 올려라. 머지는 하지 마라"]) {
    assert.equal(wantsEnding(draft), false, draft);
  }
});

test("the last reply joins its pieces and keeps the end", () => {
  const items = [
    { type: "assistant_message", text: "old" },
    { type: "user_message", text: "next" },
    { type: "assistant_message", text: "고칠까" },
    { type: "assistant_message", text: "요?" },
    { type: "plugin" },
  ];
  assert.equal(lastReply(items), "고칠까요?");
  assert.equal(lastReply(items, 2), "요?");
  assert.equal(lastReply([{ type: "user_message", text: "hi" }]), "");
});

test("only a usable sentence reaches the box", () => {
  const out = (result: unknown, more = {}) => JSON.stringify({ result, ...more });
  assert.equal(endingText(out('"테스트를 고쳐라.\n푸시는 하지 마라."')), "테스트를 고쳐라. 푸시는 하지 마라.");
  for (const bad of [out("NONE"), out(""), out("x".repeat(401)), out("Not logged in", { is_error: true }), "claude: not found"]) {
    assert.equal(endingText(bad), null);
  }
});
