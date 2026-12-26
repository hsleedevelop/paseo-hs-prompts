// Adapted from the tests of Paseo Prompt Manager 0.5.0 (MIT, Copyright (c) 2026 Ryan Yannelli).
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, realpath, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PromptLibrary } from "../server/library.ts";

async function fixture(t: { after: (fn: () => Promise<void>) => void }) {
  const base = await mkdtemp(join(await realpath(tmpdir()), "paseo-prompts-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = join(base, "library");
  const library = new PromptLibrary(join(base, "settings.json"));
  await library.configure({ directory: root, gitEnabled: false });
  return { base, root, library };
}

const create = (library: PromptLibrary, content = "# Code review\nRead the changes.") => library.save({ name: "Code Review", content, revision: null });

test("saves markdown unchanged with normalized stable ids and numbered snapshots", async (t) => {
  const { library, root } = await fixture(t);
  const first = await create(library);
  assert.equal(first.id, "code-review");
  assert.equal(first.title, "Code review");
  assert.equal(await readFile(join(root, "code-review.md"), "utf8"), first.content);
  const second = await library.save({ id: first.id, name: "A different name", content: "# New title\nNew instructions.", revision: first.revision });
  assert.equal(second.id, first.id);
  assert.equal(second.title, "New title");
  const versions = await library.versions(first.id);
  assert.deepEqual(versions.map((version) => version.version), [2, 1]);
  assert.match(versions[1]!.filename, /^code-review\.\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z_v1\.md$/);
  assert.deepEqual(await library.version({ id: first.id, filename: versions[1]!.filename }), { content: first.content });
  assert.deepEqual((await readdir(root)).sort(), ["code-review.md", "versions"]);
});

test("restores an earlier version and preserves history through archive", async (t) => {
  const { library, root } = await fixture(t);
  const first = await create(library);
  const second = await library.save({ id: first.id, name: "ignored", content: "Second version", revision: first.revision });
  const earliest = (await library.versions(first.id))[1]!;
  const restored = await library.restore({ id: first.id, filename: earliest.filename, revision: second.revision });
  assert.equal(restored.content, first.content);
  assert.equal((await library.versions(first.id)).length, 3);
  await library.archive({ id: first.id, revision: restored.revision });
  await assert.rejects(readFile(join(root, `${first.id}.md`)), { code: "ENOENT" });
  assert.deepEqual((await library.list()).prompts, []);
  const archived = await library.read(first.id);
  assert.equal(archived.archived, true);
  assert.notEqual(archived.revision, restored.revision);
  assert.equal((await library.list({ archived: true })).prompts[0]!.archived, true);
  const active = await library.restore({ id: first.id, filename: earliest.filename, revision: archived.revision });
  assert.equal(active.archived, false);
  assert.equal(active.content, first.content);
  assert.equal((await library.versions(first.id))[0]!.version, 4);
});

test("imports external markdown and preserves external revisions before edit and archive", async (t) => {
  const { library, root } = await fixture(t);
  const file = join(root, "imported.md");
  await writeFile(file, "Original external content");
  const imported = await library.read("imported");
  assert.equal(imported.title, "imported");
  await library.save({ id: imported.id, name: "ignored", content: "Edited in plugin", revision: imported.revision });
  let versions = await library.versions(imported.id);
  assert.equal(versions.length, 2);
  assert.equal((await library.version({ id: imported.id, filename: versions[1]!.filename })).content, imported.content);
  await writeFile(file, "External edit after saving");
  const external = await library.read(imported.id);
  await library.archive({ id: imported.id, revision: external.revision });
  versions = await library.versions(imported.id);
  assert.equal(versions.length, 3);
  assert.equal((await library.read(imported.id)).content, external.content);
});

test("rejects stale writes, duplicate creation, stale archive and restore", async (t) => {
  const { library, root } = await fixture(t);
  const first = await create(library);
  await assert.rejects(create(library), /changed/);
  const version = (await library.versions(first.id))[0]!;
  await writeFile(join(root, `${first.id}.md`), "External change");
  await assert.rejects(library.save({ id: first.id, name: "ignored", content: "Stale change", revision: first.revision }), /changed/);
  await assert.rejects(library.archive({ id: first.id, revision: first.revision }), /changed/);
  await assert.rejects(library.restore({ id: first.id, filename: version.filename, revision: first.revision }), /changed/);
  assert.equal((await library.versions(first.id)).length, 1);
  assert.equal((await library.read(first.id)).content, "External change");
});

test("serializes saves and Git callbacks without losing competing edits", async (t) => {
  const { library } = await fixture(t);
  const first = await create(library);
  const events: string[] = [];
  const operation = library.withRoot(async () => {
    events.push("start");
    await new Promise((done) => setTimeout(done, 20));
    events.push("end");
  });
  const results = await Promise.allSettled([
    library.save({ id: first.id, name: "ignored", content: "One", revision: first.revision }).then((result) => { events.push("save"); return result; }),
    library.save({ id: first.id, name: "ignored", content: "Two", revision: first.revision }),
  ]);
  await operation;
  assert.deepEqual(events, ["start", "end", "save"]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal((await library.versions(first.id)).length, 2);
});

test("rejects traversal, invalid versions, oversized files and symbolic links", async (t) => {
  const { library, base, root } = await fixture(t);
  await assert.rejects(library.read("../secret"), /Invalid prompt/);
  await assert.rejects(library.save({ id: "../secret", name: "Secret", content: "text", revision: null }), /Invalid prompt/);
  await assert.rejects(library.version({ id: "prompt", filename: "../../secret.md" }), /Invalid version/);
  await assert.rejects(library.save({ name: "Large", content: "😀".repeat(128_001), revision: null }), /512 KB/);
  await writeFile(join(root, "large.md"), "x".repeat(512_001));
  await assert.rejects(library.read("large"), /512 KB/);
  const outside = join(base, "outside.md");
  await writeFile(outside, "Outside content");
  await symlink(outside, join(root, "linked.md"));
  await assert.rejects(library.read("linked"), /regular files/);
  await assert.rejects(library.save({ name: "Linked", content: "overwrite", revision: null }), /regular files/);
  await symlink(base, join(root, "versions"));
  await assert.rejects(library.versions("prompt"), /symbolic links/);
  assert.equal(await readFile(outside, "utf8"), "Outside content");
});

test("rejects symbolic version directories and version files", async (t) => {
  const { library, base, root } = await fixture(t);
  const first = await create(library);
  const latest = (await library.versions(first.id))[0]!;
  const versionPath = join(root, "versions", first.id, latest.filename);
  await rm(versionPath);
  await symlink(join(root, `${first.id}.md`), versionPath);
  await assert.rejects(library.version({ id: first.id, filename: latest.filename }), /regular files/);
  await assert.rejects(library.versions(first.id), /regular files/);
  await mkdir(join(base, "elsewhere"));
  await symlink(join(base, "elsewhere"), join(root, "versions", "other"));
  await assert.rejects(library.versions("other"), /symbolic links/);
});

test("imports Markdown files and recursive folders unchanged with initial snapshots", async (t) => {
  const { library, base, root } = await fixture(t);
  const source = join(base, "source");
  await mkdir(join(source, "nested"), { recursive: true });
  await writeFile(join(source, "Code Review.MD"), "# Review\r\nKeep exact spacing.  \r\n");
  await writeFile(join(source, "nested", "Sécurité.md"), "# Security\nInspect permissions.");
  const standalone = join(base, "standalone.md");
  await writeFile(standalone, "Standalone content");
  const result = await library.import({ paths: [source, standalone] });
  assert.deepEqual(result.skipped, []);
  assert.deepEqual(result.imported.sort(), ["source/code-review", "source/nested/securite", "standalone"]);
  assert.equal(await readFile(join(root, "source", "code-review.md"), "utf8"), await readFile(join(source, "Code Review.MD"), "utf8"));
  for (const id of result.imported) {
    const versions = await library.versions(id);
    assert.deepEqual(versions.map((version) => version.version), [1]);
    assert.equal((await library.version({ id, filename: versions[0]!.filename })).content, (await library.read(id)).content);
  }
  assert.equal(await readFile(standalone, "utf8"), "Standalone content");
});

test("skips hidden files, history, symbolic files and folders during import", async (t) => {
  const { library, base } = await fixture(t);
  const source = join(base, "source");
  for (const dir of [source, join(source, ".hidden"), join(source, "versions")]) await mkdir(dir);
  await writeFile(join(source, "allowed.md"), "Allowed");
  await writeFile(join(source, ".private.md"), "Private");
  await writeFile(join(source, ".hidden", "secret.md"), "Secret");
  await writeFile(join(source, "versions", "backup.md"), "Backup");
  await symlink(join(source, "allowed.md"), join(source, "link.md"));
  await symlink(source, join(source, "linked-folder"));
  const result = await library.import({ paths: [source] });
  assert.deepEqual(result.imported, ["source/allowed"]);
  assert.equal(result.skipped.length, 5);
  assert.equal(result.skipped.filter((entry) => /Symbolic/.test(entry.reason)).length, 2);
});

test("reports invalid imports individually and retains successful imports", async (t) => {
  const { library, base, root } = await fixture(t);
  await writeFile(join(base, "large.md"), "x".repeat(512_001));
  const files = { "readme.txt": "Unsupported", "empty.md": " \n", "😀.md": "Invalid filename", "unicode.md": "😀".repeat(128_001), "valid.md": "Valid import" };
  for (const [name, content] of Object.entries(files)) await writeFile(join(base, name), content);
  const result = await library.import({ paths: ["relative.md", ...["missing.md", "large.md", ...Object.keys(files)].map((name) => join(base, name))] });
  assert.deepEqual(result.imported, ["valid"]);
  assert.equal(result.skipped.length, 7);
  assert.ok(result.skipped.some((entry) => /absolute/.test(entry.reason)));
  assert.ok(result.skipped.some((entry) => /ENOENT/.test(entry.reason)));
  assert.equal(result.skipped.filter((entry) => /512 KB/.test(entry.reason)).length, 2);
  assert.deepEqual((await readdir(root)).sort(), ["valid.md", "versions"]);
});

test("preserves arbitrary frontmatter and external managed headers through import and archive", async (t) => {
  const { library, base, root } = await fixture(t);
  const content = "---\ntitle: Original metadata\n---\n# Instructions\nDo the task.";
  const first = await library.save({ name: "Frontmatter", content, revision: null, tags: ["test"] });
  assert.equal(first.content, content);
  const cleared = await library.save({ id: first.id, name: "ignored", content, revision: first.revision, tags: [], description: "" });
  assert.equal(await readFile(join(root, "frontmatter.md"), "utf8"), content);
  assert.equal(cleared.content, content);
  const managed = '---\npaseo: {"description":"Imported description","tags":["import"]}\n---\nImported body';
  await writeFile(join(base, "Imported.md"), managed);
  await library.import({ paths: [join(base, "Imported.md")] });
  const imported = await library.read("imported");
  assert.equal(imported.content, "Imported body");
  assert.equal(imported.description, "Imported description");
  await library.archive({ id: imported.id, revision: imported.revision });
  assert.deepEqual((await library.read("imported")).tags, ["import"]);
  assert.equal((await library.versions("imported")).length, 1);
});

test("moves prompts with snapshots while preserving unrelated nested histories", async (t) => {
  const { library, root } = await fixture(t);
  const first = await create(library);
  const nested = await library.save({ name: "Nested", folder: first.id, content: "Nested prompt", revision: null });
  const moved = await library.save({ id: first.id, name: "ignored", folder: "engineering/reviews", content: "Moved content", revision: first.revision, tags: ["review"] });
  assert.equal(moved.id, "engineering/reviews/code-review");
  assert.deepEqual((await library.versions(moved.id)).map((version) => version.version), [2, 1]);
  assert.deepEqual(await library.versions(first.id), []);
  await assert.rejects(library.read(first.id), /not found/);
  assert.equal((await library.read(nested.id)).content, nested.content);
  assert.equal((await library.versions(nested.id)).length, 1);
  await assert.rejects(readFile(join(root, "code-review.md")), { code: "ENOENT" });
  const edited = await library.save({ id: moved.id, name: "ignored", content: "Edited in place", revision: moved.revision });
  assert.equal(edited.folder, "engineering/reviews");
  assert.deepEqual(edited.tags, ["review"]);
  await assert.rejects(library.save({ id: moved.id, name: "ignored", folder: "", content: "Stale", revision: moved.revision }), /changed/);
});

test("rejects moves onto active and archived prompts", async (t) => {
  const { library, root } = await fixture(t);
  const first = await create(library);
  const destination = await library.save({ name: "Code Review", folder: "target", content: "Existing", revision: null });
  const attempt = () => library.save({ id: first.id, name: "ignored", folder: "target", content: "Move", revision: first.revision });
  await assert.rejects(attempt(), /already exists/);
  await library.archive({ id: destination.id, revision: destination.revision });
  await assert.rejects(attempt(), /already exists/);
  assert.equal((await library.read(first.id)).revision, first.revision);
  assert.equal((await library.versions(first.id)).length, 1);
});

test("imports folder structure below a chosen destination with independent basenames", async (t) => {
  const { library, base } = await fixture(t);
  await mkdir(join(base, "Team", "Nested"), { recursive: true });
  await writeFile(join(base, "Team", "Review.md"), "First");
  await writeFile(join(base, "Team", "Nested", "Review.md"), "Second");
  const result = await library.import({ paths: [join(base, "Team")], folder: "imported" });
  assert.deepEqual(result.imported.sort(), ["imported/team/nested/review", "imported/team/review"]);
  assert.deepEqual(result.skipped, []);
});

test("rejects nested traversal, reserved folders and linked ancestors", async (t) => {
  const { library, root, base } = await fixture(t);
  for (const id of ["folder/../secret", "folder/.hidden/secret", "folder/versions/secret", "folder//secret", `folder/${"x".repeat(121)}`]) {
    await assert.rejects(library.read(id), /Invalid prompt/);
  }
  for (const path of ["folder/../secret", "folder/.hidden", "folder/versions", "folder//secret"]) {
    await assert.rejects(library.save({ name: "x", folder: path, content: "x", revision: null }), /Invalid prompt/);
  }
  await mkdir(join(root, "safe"));
  const outside = join(base, "outside");
  await mkdir(outside);
  await writeFile(join(outside, "secret.md"), "Outside content");
  await symlink(outside, join(root, "safe", "linked"));
  await assert.rejects(library.read("safe/linked/secret"), /symbolic links/);
  await assert.rejects(library.save({ name: "Secret", folder: "safe/linked", content: "Overwrite", revision: null }), /symbolic links/);
  await writeFile(join(base, "secret.md"), "Overwrite");
  const result = await library.import({ paths: [join(base, "secret.md")], folder: "safe/linked" });
  assert.equal(result.imported.length, 0);
  assert.match(result.skipped[0]!.reason, /symbolic links/);
  await mkdir(join(root, "versions", "safe"), { recursive: true });
  await symlink(outside, join(root, "versions", "safe", "linked"));
  await assert.rejects(library.versions("safe/linked/secret"), /symbolic links/);
  assert.equal(await readFile(join(outside, "secret.md"), "utf8"), "Outside content");
});

test("moves into folders with structural child histories and supports versions as a prompt basename", async (t) => {
  const { library } = await fixture(t);
  const first = await create(library);
  const child = await library.save({ name: "Child", folder: "team/code-review", content: "Child", revision: null });
  const moved = await library.save({ id: first.id, name: "ignored", folder: "team", content: first.content, revision: first.revision });
  assert.equal(moved.id, "team/code-review");
  assert.equal((await library.versions(moved.id)).length, 2);
  assert.equal((await library.versions(child.id)).length, 1);
  assert.equal((await library.read(child.id)).content, "Child");
  const versions = await library.save({ name: "Versions", content: "A prompt named versions", revision: null });
  assert.equal(versions.id, "versions");
  assert.ok((await library.list()).prompts.some((prompt) => prompt.id === "versions"));
  await library.archive({ id: versions.id, revision: versions.revision });
  assert.ok((await library.list({ archived: true })).prompts.some((prompt) => prompt.id === "versions"));
});

test("rolls back a move when creating its new snapshot fails", async (t) => {
  const { library, root } = await fixture(t);
  const first = await create(library);
  const history = await library.versions(first.id);
  const storage = library as unknown as { snapshot: (root: string, id: string, content: string) => Promise<string> };
  const snapshot = storage.snapshot.bind(library);
  storage.snapshot = async (root, id, content) => {
    if (id === "target/code-review") throw new Error("Snapshot write failed");
    return snapshot(root, id, content);
  };
  await assert.rejects(library.save({ id: first.id, name: "ignored", folder: "target", content: "Moved", revision: first.revision }), /Snapshot write failed/);
  assert.equal((await library.read(first.id)).revision, first.revision);
  assert.deepEqual(await library.versions(first.id), history);
  await assert.rejects(library.read("target/code-review"), /not found/);
  await assert.rejects(readFile(join(root, "target", "code-review.md")), { code: "ENOENT" });
});

test("lists past unreadable prompt files", async (t) => {
  const { library, root } = await fixture(t);
  await create(library);
  await writeFile(join(root, "bad-metadata.md"), "---\npaseo: {not json}\n---\nBody");
  await writeFile(join(root, "oversized.md"), "x".repeat(600_000));
  const listed = await library.list();
  assert.deepEqual(listed.prompts.map((prompt) => prompt.id), ["code-review"]);
  assert.deepEqual(listed.skipped.map((entry) => entry.id), ["bad-metadata", "oversized"]);
  await assert.rejects(library.read("bad-metadata"), /Invalid prompt metadata/);
});

test("ignores stray files in a version folder", async (t) => {
  const { library, root } = await fixture(t);
  const first = await create(library);
  await writeFile(join(root, "versions", first.id, "notes.md"), "Not a version");
  const saved = await library.save({ id: first.id, name: "ignored", content: "Second version", revision: first.revision });
  assert.deepEqual((await library.versions(saved.id)).map((version) => version.version), [2, 1]);
  await assert.rejects(library.version({ id: saved.id, filename: "notes.md" }), /Invalid version filename/);
});

test("list reuses unchanged prompts and notices external edits of the same size", async (t) => {
  const { library, root } = await fixture(t);
  await create(library, "# One\nFirst body.");
  const first = (await library.list()).prompts[0]!;
  await writeFile(join(root, "code-review.md"), "# Two\nFirst body.");
  await utimes(join(root, "code-review.md"), new Date(first.updatedAt), new Date(Date.parse(first.updatedAt) + 5_000));
  const edited = (await library.list()).prompts[0]!;
  assert.equal(edited.title, "Two");
  assert.notEqual(edited.revision, first.revision);
  await rm(join(root, "code-review.md"));
  assert.deepEqual((await library.list()).prompts, []);
  assert.equal((await library.list({ archived: true })).prompts[0]!.archived, true);
});

test("keeps sync preferences when settings omit them and rejects invalid values", async (t) => {
  const { library, base, root } = await fixture(t);
  const changes: string[] = [];
  library.onChange = () => changes.push("change");
  assert.deepEqual(await library.configure({ directory: root, gitEnabled: true, syncMode: "interval", syncInterval: 30 }),
    { directory: root, gitEnabled: true, syncMode: "interval", syncInterval: 30 });
  assert.deepEqual(await library.configure({ directory: root, gitEnabled: true }), { directory: root, gitEnabled: true, syncMode: "interval", syncInterval: 30 });
  await assert.rejects(library.configure({ directory: root, gitEnabled: true, syncInterval: 0 }), /Invalid prompt library settings/);
  await writeFile(join(base, "settings.json"), JSON.stringify({ directory: root, gitEnabled: false, syncMode: "hourly" }));
  await assert.rejects(library.settings(), /Invalid prompt library settings/);
  await writeFile(join(base, "settings.json"), JSON.stringify({ directory: root, gitEnabled: false }));
  assert.equal((await library.settings()).syncMode, "manual");
  await create(library);
  await library.list();
  assert.deepEqual(changes, ["change"]);
});
