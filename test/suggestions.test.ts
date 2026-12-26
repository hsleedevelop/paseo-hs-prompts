import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { claudeArgs } from "../server/suggest/claude.ts";
import { createCoordinator, type EndedTurn, type Timeline } from "../server/suggest/coordinator.ts";
import { parseSuggestions } from "../server/suggest/filter.ts";
import { createStats } from "../server/suggest/stats.ts";
import { buildTranscript } from "../server/suggest/transcript.ts";
import { ENDING_SYSTEM } from "../shared/ending.ts";
import { MESSAGE_RULES } from "../shared/message-rules.ts";
import type { HsSettings } from "../shared/settings.ts";
import type { SuggestionStats } from "../shared/suggestions.ts";

const keeps = (text: string) => parseSuggestions(JSON.stringify([text])).length === 1;

test("keeps short Korean replies and questions", () => {
  for (const text of ["진행해", "커밋해줘", "응", "남은 작업은?", "아카이브해도 되나?", "다음 진행", "테스트 돌리고 커밋해줘", "할 일 있어", "버그가 있는데 고쳐줘", "커밋했어?", "어떤 테스트를 돌렸는지 알려줘", "좋아, 커밋해줘", "2단계 끝나면 테스트해줘", "do steps 2 and 3, then run the tests"]) {
    assert.ok(keeps(text), text);
  }
});

test("drops claims, the agent's voice, praise and formatting", () => {
  for (const text of ["등록했어", "받았어", "2번 완료했어", "확인했어, 이제 다음 단계 진행해줘", "테스트해봤어요. 다음 해주세요", "I've tested it, go on", "값 다시 확인했는데 맞아. 다른 원인 찾아줘", "제가 커밋하겠습니다", "커밋해 드릴까요?", "좋음", "고마워, 이제 마무리하자", "looks good", "없음", "- 커밋해줘", "a\nb", "가".repeat(101)]) {
    assert.ok(!keeps(text), text);
  }
});

test("reads the reply without trusting its shape", () => {
  assert.deepEqual(parseSuggestions('```json\n["커밋해줘", "커밋해줘", 3, "\\"푸시해줘\\"", "계속", "넷째"]\n```'), ["커밋해줘", "푸시해줘", "계속"]);
  assert.deepEqual(parseSuggestions('["커밋해줘","계속"]', ["커밋해줘"]), ["계속"]);
  assert.deepEqual(parseSuggestions("커밋해줘"), ["커밋해줘"]);
  for (const reply of ["", "[]", '["끊긴', "[not json]", "I would suggest\ncommitting"]) assert.deepEqual(parseSuggestions(reply), []);
});

test("sends only recent text and tool names", () => {
  const transcript = buildTranscript([
    { type: "user_message", text: "오래된 말".repeat(2000) },
    { type: "tool_call", name: "Bash", status: "completed", input: "secret" } as never,
    { type: "assistant_message", text: "끝" },
    { type: "assistant_message", text: "났습니다" },
  ]);
  assert.match(transcript, /Tool: Bash \(completed\)\nAssistant: 끝났습니다$/);
  assert.ok(!transcript.includes("secret"));
  assert.ok(transcript.length <= 6100);
});

const on: HsSettings = { pinnedButtons: false, suggestions: true, providers: [], model: "haiku" };
const talk: Timeline = { items: [{ type: "user_message", text: "하나" }, { type: "assistant_message", text: "네" }, { type: "user_message", text: "둘" }], hasOlder: false };
const flush = () => new Promise((resolve) => setTimeout(resolve, 5));

function setup(settings: HsSettings | null = on) {
  const calls: { avoid: readonly string[]; lastMessage: string; signal: AbortSignal; reply(text: string | null): void }[] = [];
  const counts: Partial<SuggestionStats>[] = [];
  const logs: string[] = [];
  const state = { settings, shown: {} as Record<string, { id: string; items: string[] }> };
  const coordinator = createCoordinator({
    settings: () => state.settings,
    generate: ({ avoid, lastMessage, signal }) => new Promise((resolve) => {
      calls.push({ avoid, lastMessage, signal, reply: resolve });
      signal.addEventListener("abort", () => resolve(null));
    }),
    count: (change) => void counts.push(change),
    log: (message) => void logs.push(message),
  });
  coordinator.watch((agents) => void (state.shown = agents));
  const turn = (agentId: string, extra: Partial<EndedTurn> = {}) =>
    coordinator.turnEnded({ agentId, provider: "claude", excluded: false, completed: true, read: async () => talk, ...extra });
  return { coordinator, calls, counts, logs, state, turn };
}

test("a new turn removes suggestions and cancels the run that would bring late ones", async () => {
  const { coordinator, calls, state, turn } = setup();
  void turn("a");
  await flush();
  assert.equal(calls[0]!.lastMessage, "둘");
  calls[0]!.reply('["커밋해줘"]');
  await flush();
  assert.deepEqual(state.shown.a?.items, ["커밋해줘"]);
  coordinator.invalidate("a");
  assert.deepEqual(state.shown, {});

  void turn("a");
  await flush();
  coordinator.invalidate("a");
  assert.equal(calls[1]!.signal.aborted, true);
  calls[1]!.reply('["늦은 제안"]');
  await flush();
  assert.deepEqual(state.shown, {});
});

test("nothing is sent when off, excluded, failed, first turn, or another provider", async () => {
  for (const settings of [null, { ...on, suggestions: false }, { ...on, providers: ["codex"] }]) {
    const { calls, turn } = setup(settings);
    await turn("a");
    assert.equal(calls.length, 0);
  }
  const { calls, turn } = setup();
  await turn("a", { excluded: true });
  await turn("a", { completed: false });
  await turn("a", { read: async () => ({ items: talk.items.slice(0, 2), hasOlder: false }) });
  assert.equal(calls.length, 0);
});

test("runs two at a time, and turning suggestions off stops those still waiting", async () => {
  const { calls, state, turn } = setup();
  for (const id of ["a", "b", "c"]) void turn(id);
  await flush();
  assert.equal(calls.length, 2);
  state.settings = { ...on, suggestions: false };
  calls[0]!.reply("[]");
  await flush();
  assert.equal(calls.length, 2);
});

test("counts what was used and whether it was sent as it was", async () => {
  const { coordinator, calls, counts, state, turn } = setup();
  const offer = async (text: string) => {
    coordinator.invalidate("a");
    void turn("a");
    await flush();
    calls.at(-1)!.reply(JSON.stringify([text]));
    await flush();
    return state.shown.a!.id;
  };
  const first = await offer("둘");
  coordinator.use("a", "stale", "둘", "tab");
  coordinator.use("a", first, "둘", "tab");
  coordinator.use("a", first, "둘", "tab");
  // The list stays after a use, so another one can still be picked.
  assert.deepEqual(state.shown.a?.items, ["둘"]);
  coordinator.use("a", await offer("셋"), "셋", "button");
  await turn("a", { completed: false });
  assert.deepEqual(counts, [{ offered: 1 }, { used: 1, tab: 1 }, { sentAsIs: 1 }, { offered: 1 }, { used: 1 }, { changed: 1 }]);
});

test("asks for different suggestions again and keeps text out of the log", async () => {
  const { coordinator, calls, logs, state, turn } = setup();
  void turn("a");
  await flush();
  calls[0]!.reply('["커밋해줘"]');
  await flush();
  const again = coordinator.regenerate("a", "claude", async () => talk);
  await flush();
  assert.deepEqual(calls[1]!.avoid, ["커밋해줘"]);
  calls[1]!.reply('["커밋해줘","푸시해줘"]');
  assert.equal(await again, true);
  assert.deepEqual(state.shown.a?.items, ["푸시해줘"]);
  await turn("b", { read: () => Promise.reject(new Error("gone")) });
  assert.deepEqual(logs, ["No suggestions for agent b: gone"]);
});

test("adds counts per day and survives a damaged file", async (t) => {
  const base = await mkdtemp(join(tmpdir(), "hs-stats-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  let now = Date.parse("2026-12-01T10:00:00Z");
  const path = join(base, "plugin-data", "stats.json");
  const stats = createStats(path, () => now);
  await stats.count({ offered: 1 });
  now += 20 * 86_400_000;
  await Promise.all([stats.count({ offered: 1 }), stats.count({ used: 1, tab: 1 })]);
  assert.deepEqual(await stats.total(14), { offered: 1, used: 1, tab: 1, sentAsIs: 0, changed: 0 });
  assert.equal((await stats.total(60)).offered, 2);
  assert.deepEqual(Object.keys(JSON.parse(await readFile(path, "utf8")).days), ["2026-12-01", "2026-12-21"]);
  await writeFile(path, "broken");
  await stats.count({ offered: 1 });
  assert.equal((await stats.total(60)).offered, 1);
});

test("suggestions asked for during a turn stay until the next one starts", async () => {
  const { coordinator, calls, state, turn } = setup();
  const asked = coordinator.regenerate("a", "claude", async () => talk);
  await flush();
  // The turn ends while the answer is on its way: it still arrives, and nothing else is asked.
  await turn("a");
  calls[0]!.reply('["커밋해줘"]');
  assert.equal(await asked, true);
  await turn("a");
  await turn("a", { completed: false });
  assert.equal(calls.length, 1);
  assert.deepEqual(state.shown.a?.items, ["커밋해줘"]);

  // Asking for others keeps the list until there are others.
  const again = coordinator.regenerate("a", "claude", async () => talk);
  await flush();
  assert.deepEqual(state.shown.a?.items, ["커밋해줘"]);
  calls[1]!.reply("[]");
  assert.equal(await again, false);
  assert.deepEqual(state.shown.a?.items, ["커밋해줘"]);

  coordinator.invalidate("a");
  assert.deepEqual(state.shown, {});
});

test("both prompts carry the shared message rules", () => {
  const system = claudeArgs("haiku")[claudeArgs("haiku").indexOf("--system-prompt") + 1]!;
  for (const prompt of [system, ENDING_SYSTEM]) assert.ok(prompt.includes(MESSAGE_RULES));
});
