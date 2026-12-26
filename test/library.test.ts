import assert from "node:assert/strict";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { synchronizeGit, initializeGit } from "../server/git.ts";
import { PromptLibrary } from "../server/library.ts";
import { decodeFile, encodeFile } from "../shared/format.ts";
import type { Prompt } from "../shared/prompts.ts";
import { promptsFor, searchPrompts, sortPrompts } from "../shared/search.ts";

type Context = { after(fn: () => Promise<void>): void };
async function temporary(t: Context) {
  const base = await mkdtemp(join(await realpath(tmpdir()), "hs-prompts-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  return base;
}
async function open(base: string, name = "library") {
  const library = new PromptLibrary(join(base, `${name}.json`));
  await library.configure({ directory: join(base, name), gitEnabled: true });
  return { library, root: join(base, name) };
}
const none = { title: "", pin: null, send: false, project: "" };

test("keeps HS values and unknown metadata, and writes what Prompt Manager can read", () => {
  const raw = '---\npaseo: {"description":"커밋","tags":["commit"],"future":{"a":1},"hs":{"title":"커밋·푸시","pin":1,"later":true}}\n---\nCommit\n';
  const file = decodeFile(raw);
  assert.deepEqual([file.content, file.description, file.tags, file.options], ["Commit\n", "커밋", ["commit"], { title: "커밋·푸시", pin: 1, send: false, project: "" }]);
  assert.equal(encodeFile(file.content, file), raw);
  assert.equal(
    encodeFile("x", { ...file, options: { ...none, send: true } }),
    '---\npaseo: {"description":"커밋","tags":["commit"],"future":{"a":1},"hs":{"send":true,"later":true}}\n---\nx',
  );
  // Prompt Manager 0.5.0's own header pattern.
  assert.match(encodeFile("x", { description: "", tags: [], options: { ...none, title: "리뷰" }, meta: {} }), /^---\npaseo: (\{[^\n]*\})\n---\n/);
  assert.equal(encodeFile("x", { description: "", tags: [], options: none, meta: {} }), "x");
  assert.throws(() => decodeFile("---\npaseo: {broken}\n---\nx"), /metadata/);
});

test("saves options, leaves them alone when omitted, and restores them with a version", async (t) => {
  const { library, root } = await open(await temporary(t));
  const first = await library.save({ name: "Review", content: "본문", revision: null, options: { ...none, title: "리뷰", pin: 2 } });
  assert.equal(first.title, "리뷰");
  const second = await library.save({ id: first.id, name: "x", content: "고친 본문", revision: first.revision });
  assert.deepEqual(second.options, first.options);
  const third = await library.save({ id: first.id, name: "x", content: "고친 본문", revision: second.revision, options: none });
  assert.equal(await readFile(join(root, "review.md"), "utf8"), "고친 본문");
  const [, , oldest] = await library.versions(first.id);
  assert.deepEqual((await library.restore({ id: first.id, filename: oldest!.filename, revision: third.revision })).options, first.options);
});

test("gives a Korean title a free filename", async (t) => {
  const { library } = await open(await temporary(t));
  const save = (name: string) => library.save({ name, unique: true, content: "x", revision: null });
  const ids = [await save("코드 리뷰"), await save("배포 점검"), await save("PR 리뷰"), await save("PR 검토")].map(({ id }) => id);
  assert.deepEqual(ids, ["prompt", "prompt-2", "pr", "pr-2"]);
});

test("two Macs share edits, and a conflict stops without losing either side", async (t) => {
  const base = await temporary(t);
  const { execFileSync } = await import("node:child_process");
  const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" });
  const remote = join(base, "remote.git");
  execFileSync("git", ["init", "-q", "--bare", "--initial-branch=main", remote]);
  const macs = [await open(base, "home"), await open(base, "work")] as const;
  const sync = async ({ library, root }: (typeof macs)[number]) => {
    await synchronizeGit(root, (operation) => library.exclusive(operation));
    library.invalidate();
  };
  for (const { root } of macs) {
    await initializeGit(root, remote);
    git(root, "config", "user.name", "Test");
    git(root, "config", "user.email", "test@example.com");
  }
  const [home, work] = macs;
  const shared = await home.library.save({ name: "Shared", content: "처음", revision: null, options: { ...none, pin: 1 } });
  await sync(home);
  await sync(work);
  const received = await work.library.read(shared.id);
  assert.deepEqual([received.content, received.options.pin], ["처음", 1]);

  // Different prompts merge.
  await home.library.save({ name: "Only home", content: "h", revision: null });
  await work.library.save({ name: "Only work", content: "w", revision: null });
  await sync(home); await sync(work); await sync(home);
  assert.deepEqual((await home.library.list()).prompts.map(({ id }) => id), ["only-home", "only-work", "shared"]);

  // The same prompt on both sides does not.
  await home.library.save({ id: shared.id, name: "x", content: "홈에서 고침", revision: shared.revision });
  await work.library.save({ id: shared.id, name: "x", content: "회사에서 고침", revision: received.revision });
  await sync(home);
  await assert.rejects(sync(work), /stopped before merging/);
  assert.equal((await work.library.read(shared.id)).content, "회사에서 고침");
  assert.equal(git(remote, "show", "main:shared.md"), '---\npaseo: {"description":"","tags":[],"hs":{"pin":1}}\n---\n홈에서 고침');
  assert.equal(git(work.root, "status", "--porcelain"), "");
});

test("a host that cannot push still receives, and says what was not sent", async (t) => {
  const base = await temporary(t);
  const { execFileSync } = await import("node:child_process");
  const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" });
  const remote = join(base, "remote.git");
  execFileSync("git", ["init", "-q", "--bare", "--initial-branch=main", remote]);
  const [home, work] = [await open(base, "home"), await open(base, "work")];
  for (const { root } of [home, work]) {
    await initializeGit(root, remote);
    git(root, "config", "user.name", "Test");
    git(root, "config", "user.email", "test@example.com");
  }
  git(work.root, "config", "remote.origin.pushurl", join(base, "blocked.git"));
  await home.library.save({ name: "From home", content: "h", revision: null });
  await synchronizeGit(home.root);
  assert.equal((await synchronizeGit(work.root)).message, "Up to date with origin.");
  assert.equal((await work.library.read("from-home")).content, "h");

  await work.library.save({ name: "From work", content: "w", revision: null });
  await home.library.save({ name: "Later", content: "l", revision: null });
  await synchronizeGit(home.root);
  await assert.rejects(synchronizeGit(work.root), /Received origin's prompts, but could not send/);
  assert.deepEqual((await work.library.list()).prompts.map(({ id }) => id), ["from-home", "from-work", "later"]);
});

test("sorts pinned first, searches Korean in either Unicode form, and scopes to a project", async (t) => {
  const { library, root } = await open(await temporary(t));
  const write = (id: string, content: string, options = {}) =>
    writeFile(join(root, `${id}.md`), encodeFile(content, { description: "", tags: [], options: { ...none, ...options }, meta: {} }));
  await write("b", "리뷰해줘");
  await write("a", "커밋하고 리뷰해줘");
  await write("review", "x", { title: "리뷰", pin: 2 });
  await write("z", "x", { pin: 1, project: "HS-Apps" });
  const ids = (prompts: Prompt[]) => prompts.map(({ id }) => id);
  const prompts = sortPrompts((await library.list()).prompts);
  assert.deepEqual(ids(prompts), ["z", "review", "a", "b"]);
  assert.deepEqual(ids(searchPrompts(prompts, "리뷰".normalize("NFD"))), ["review", "a", "b"]);
  assert.deepEqual(ids(searchPrompts(prompts, "커밋 리뷰")), ["a"]);
  assert.deepEqual(ids(promptsFor(prompts, "hs-apps")), ["z", "review", "a", "b"]);
  assert.deepEqual(ids(promptsFor(prompts, null)), ["review", "a", "b"]);
});
