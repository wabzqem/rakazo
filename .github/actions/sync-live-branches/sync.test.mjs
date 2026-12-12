import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("sync.sh", import.meta.url));
const web = "feat/web";
const ios = "feat/ios";

function fixture(t, conflict) {
  const root = mkdtempSync(path.join(tmpdir(), "live-branch-sync-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const upstream = path.join(root, "upstream.git");
  const origin = path.join(root, "origin.git");
  const seed = path.join(root, "seed");
  const client = path.join(root, "client");
  const git = (cwd, ...args) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git(root, "init", "--bare", upstream);
  git(root, "init", "--bare", origin);
  git(root, "init", "--initial-branch=main", seed);
  git(seed, "config", "user.name", "Fixture");
  git(seed, "config", "user.email", "fixture@example.test");
  const commit = (filename, text) => {
    writeFileSync(path.join(seed, filename), text);
    git(seed, "add", filename);
    git(seed, "commit", "-m", `Update ${filename}`);
    return git(seed, "rev-parse", "HEAD");
  };
  commit("shared.txt", "base\n");
  git(seed, "remote", "add", "upstream", upstream);
  git(seed, "remote", "add", "origin", origin);
  git(seed, "push", "upstream", "main");
  git(seed, "switch", "-c", web);
  const webFeature = commit(conflict === "web" ? "shared.txt" : "web.txt", "web feature\n");
  git(seed, "push", "origin", web);
  git(seed, "switch", "-c", ios);
  const iosFeature = commit(conflict === "ios" ? "shared.txt" : "ios.txt", "ios feature\n");
  git(seed, "push", "origin", ios);
  git(seed, "switch", "main");
  const main = commit("shared.txt", "upstream update\n");
  git(seed, "push", "upstream", "main");
  commit("fork-only.txt", "must stay out of feature branches\n");
  git(seed, "push", "origin", "main");
  git(root, "clone", "--branch", web, origin, client);
  git(client, "config", "user.name", "Sync fixture");
  git(client, "config", "user.email", "sync@example.test");
  const head = (branch) => git(root, "--git-dir", origin, "rev-parse", `refs/heads/${branch}`);
  const ancestor = (older, newer) =>
    git(root, "--git-dir", origin, "merge-base", "--is-ancestor", older, newer);
  const run = () =>
    spawnSync("bash", [script, upstream, web, ios], {
      cwd: client,
      encoding: "utf8",
      env: { ...process.env, GITHUB_STEP_SUMMARY: path.join(root, "summary.md") },
    });
  return {
    root,
    upstream,
    origin,
    seed,
    client,
    git,
    commit,
    head,
    ancestor,
    run,
    main,
    webFeature,
    iosFeature,
  };
}

test("updates the stack, preserves feature commits, excludes fork operations, and is idempotent", (t) => {
  const f = fixture(t);
  const result = f.run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  f.ancestor(f.main, f.head(web));
  f.ancestor(f.webFeature, f.head(web));
  f.ancestor(f.head(web), f.head(ios));
  f.ancestor(f.iosFeature, f.head(ios));
  const files = f
    .git(f.root, "--git-dir", f.origin, "ls-tree", "--name-only", f.head(ios))
    .split("\n");
  assert(!files.includes("fork-only.txt"));
  const before = [f.head(web), f.head(ios)];
  const again = f.run();
  assert.equal(again.status, 0, again.stdout + again.stderr);
  assert.deepEqual([f.head(web), f.head(ios)], before);
});

for (const conflict of ["web", "ios"]) {
  test(`a ${conflict} conflict leaves both remote branches unchanged and aborts the local merge`, (t) => {
    const f = fixture(t, conflict);
    const before = [f.head(web), f.head(ios)];
    assert.notEqual(f.run().status, 0);
    assert.deepEqual([f.head(web), f.head(ios)], before);
    assert.notEqual(
      spawnSync("git", ["rev-parse", "--verify", "MERGE_HEAD"], { cwd: f.client }).status,
      0,
    );
    assert.equal(f.git(f.client, "status", "--porcelain"), "");
  });
}

test("a concurrent push rejects the atomic update instead of overwriting either branch", (t) => {
  const f = fixture(t);
  f.git(f.seed, "switch", web);
  const concurrent = f.commit("concurrent.txt", "another contributor's work\n");
  f.git(f.seed, "push", "origin", `HEAD:refs/heads/concurrent`);
  const beforeIos = f.head(ios);
  const hooks = path.join(f.client, ".git", "hooks");
  mkdirSync(hooks, { recursive: true });
  writeFileSync(
    path.join(hooks, "pre-push"),
    `#!/usr/bin/env node
const { execFileSync } = require("node:child_process");
execFileSync("git", ["--git-dir", ${JSON.stringify(f.origin)}, "update-ref", ${JSON.stringify(`refs/heads/${web}`)}, ${JSON.stringify(concurrent)}]);
`,
    { mode: 0o755 },
  );
  assert.notEqual(f.run().status, 0);
  assert.equal(f.head(web), concurrent);
  assert.equal(f.head(ios), beforeIos);
});
