import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { libraryDirectory, readLibrary } from "../server/library.ts";
import { decodePrompt } from "../shared/format.ts";
import { searchPrompts, sortPrompts } from "../shared/search.ts";

async function temporary(t: { after(fn: () => Promise<void>): void }) {
  const root = await mkdtemp(join(tmpdir(), "hs-prompts-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test("reads Prompt Manager files and the hs values inside their metadata", () => {
  const plain = decodePrompt("session-archive", "이 세션은 아카이브해도 되나?\n");
  assert.deepEqual([plain.title, plain.content, plain.send, plain.pin], ["session-archive", "이 세션은 아카이브해도 되나?", false, null]);

  const full = decodePrompt("copu", '---\npaseo: {"description":"커밋하고 푸시해","tags":["commit"],"hs":{"title":"커밋·푸시","pin":1,"send":true}}\n---\nCommit and push\n');
  assert.deepEqual(full, { id: "copu", title: "커밋·푸시", description: "커밋하고 푸시해", tags: ["commit"], content: "Commit and push", pin: 1, send: true });

  assert.equal(decodePrompt("a", "# 코드 리뷰\n본문").title, "코드 리뷰");
  assert.throws(() => decodePrompt("a", "---\npaseo: {broken}\n---\nx"), /metadata/);
});

test("lists nested prompts, skips history and links, and reports broken files", async (t) => {
  const root = await temporary(t);
  await mkdir(join(root, "eng"));
  await mkdir(join(root, "versions", "one"), { recursive: true });
  await writeFile(join(root, "one.md"), "one");
  await writeFile(join(root, "eng", "two.md"), "two");
  await writeFile(join(root, "bad.md"), "---\npaseo: {broken}\n---\nx");
  await writeFile(join(root, "big.md"), "x".repeat(512_001));
  await writeFile(join(root, "versions", "one", "one.2026-12-26T00-00-00-000Z_v1.md"), "old");
  await symlink("/etc/hosts", join(root, "link.md"));

  const before = await readdir(root, { recursive: true });
  const library = await readLibrary(root);
  assert.deepEqual(library.prompts.map(({ id }) => id), ["eng/two", "one"]);
  assert.deepEqual(library.skipped.map(({ id }) => id), ["bad", "big"]);
  assert.deepEqual(await readdir(root, { recursive: true }), before);
  assert.deepEqual(await readLibrary(join(root, "absent")), { prompts: [], skipped: [] });
});

test("follows Prompt Manager's library directory", async (t) => {
  const home = await temporary(t);
  assert.equal(await libraryDirectory({}, home), join(home, ".config/paseo/prompt-lib"));
  await mkdir(join(home, ".config/paseo"), { recursive: true });
  await writeFile(join(home, ".config/paseo/prompt-manager.json"), JSON.stringify({ directory: "~/prompts", gitEnabled: false }));
  assert.equal(await libraryDirectory({}, home), join(home, "prompts"));
});

test("sorts pinned prompts first and finds Korean in either Unicode form", () => {
  const prompts = sortPrompts([
    decodePrompt("b", "리뷰해줘"),
    decodePrompt("a", "커밋하고 리뷰해줘"),
    decodePrompt("review", '---\npaseo: {"description":"","tags":[],"hs":{"title":"리뷰","pin":2}}\n---\nx'),
    decodePrompt("z", '---\npaseo: {"description":"","tags":[],"hs":{"pin":1}}\n---\nx'),
  ]);
  assert.deepEqual(prompts.map(({ id }) => id), ["z", "review", "a", "b"]);
  assert.deepEqual(searchPrompts(prompts, "리뷰".normalize("NFD")).map(({ id }) => id), ["review", "a", "b"]);
  assert.deepEqual(searchPrompts(prompts, "커밋 리뷰").map(({ id }) => id), ["a"]);
});
