const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { test } = require("node:test");
const { tempDir } = require("./helpers.cjs");
const { ensureTool, toolEnv, moveInto } = require("../scripts/lib/tools.cjs");

const HERE = `${process.platform}-${process.arch}`;

/** A server offering one zip that holds demo-1/demo.exe, and the manifest for it. */
async function serve(t, { type = "application/zip", body } = {}) {
  const base = tempDir(t);
  fs.mkdirSync(path.join(base, "demo-1"));
  fs.writeFileSync(path.join(base, "demo-1", "demo.exe"), "program");
  const [tar, args] = process.platform === "win32" ? [path.join(process.env.SystemRoot, "System32", "tar.exe"), "-acf"] : ["tar", "-czf"];
  assert.equal(spawnSync(tar, [args, "demo.zip", "demo-1"], { cwd: base }).status, 0);
  const zip = fs.readFileSync(path.join(base, "demo.zip"));
  let requests = 0;
  const server = http.createServer((_, response) => { requests++; response.writeHead(200, { "Content-Type": type }).end(body ?? zip); });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const manifest = { demo: { version: "1", url: `http://127.0.0.1:${server.address().port}/demo.zip`,
    sha256: crypto.createHash("sha256").update(zip).digest("hex"), folder: "demo-1", exe: "demo.exe" } };
  return { manifest, requests: () => requests };
}
const toolsIn = root => fs.readdirSync(path.join(root, ".tsps/tools"));

test("a tool is downloaded once, checked and unpacked", async t => {
  const root = tempDir(t);
  const { manifest, requests } = await serve(t);
  const exe = await ensureTool(root, "demo", { manifest });
  assert.equal(fs.readFileSync(exe, "utf8"), "program");
  assert.equal(await ensureTool(root, "demo", { manifest }), exe);
  assert.equal(requests(), 1);
  assert.deepEqual(toolsIn(root), [`demo-1-${HERE}`]);
});

test("what an interrupted download left is replaced, not used", async t => {
  const root = tempDir(t);
  const { manifest } = await serve(t);
  fs.mkdirSync(path.join(root, ".tsps/tools/demo.unpacking/demo-1"), { recursive: true });
  fs.writeFileSync(path.join(root, ".tsps/tools/demo.partial"), "half");
  fs.writeFileSync(path.join(root, ".tsps/tools/demo.unpacking/demo-1/demo.exe"), "half");
  assert.equal(fs.readFileSync(await ensureTool(root, "demo", { manifest }), "utf8"), "program");
  assert.deepEqual(toolsIn(root), [`demo-1-${HERE}`]);
});

test("a download with the wrong contents is refused and deleted", async t => {
  const root = tempDir(t);
  const { manifest } = await serve(t, { body: "something else" });
  await assert.rejects(ensureTool(root, "demo", { manifest }), /did not match/);
  assert.deepEqual(toolsIn(root), []);
});

test("a Wi-Fi sign-in page is named as the problem", async t => {
  const root = tempDir(t);
  const { manifest } = await serve(t, { type: "text/html; charset=utf-8", body: "<html>Welcome to Cafe WiFi</html>" });
  await assert.rejects(ensureTool(root, "demo", { manifest }), error => /sign in to your Wi-Fi/.test(`${error.message} ${error.fix}`));
  assert.deepEqual(toolsIn(root), []);
});

test("a folder an antivirus holds is retried, then explained", async t => {
  let tries = 0;
  const busy = times => () => { if (++tries <= times) throw Object.assign(new Error("busy"), { code: "EPERM" }); };
  await moveInto("a", "b", { rename: busy(3), waitMs: 2000 });
  assert.equal(tries, 4);
  await assert.rejects(moveInto("a", "b", { rename: busy(1e9), waitMs: 300 }), error => /antivirus/.test(`${error.message} ${error.fix}`));
});

test("commands get the private tools without changing this process", t => {
  const root = tempDir(t);
  const manifest = Object.fromEntries(["node", "git", "jdk17", "jdk21"].map(name => [name, { version: "1", folder: "x", exe: name === "git" ? "cmd/git.exe" : name === "node" ? "node.exe" : "bin/java.exe" }]));
  for (const [name, { exe }] of Object.entries(manifest)) {
    const file = path.join(root, ".tsps/tools", `${name}-1-${HERE}`, exe);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "");
  }
  const before = JSON.stringify(process.env);
  const env = toolEnv(root, { java: 17, manifest });
  const tools = path.join(root, ".tsps", "tools");
  const paths = Object.entries(env).filter(([key]) => key.toUpperCase() === "PATH");
  assert.equal(paths.length, 1);
  assert.deepEqual(paths[0][1].split(path.delimiter).slice(0, 2), [path.join(tools, `node-1-${HERE}`), path.join(tools, `git-1-${HERE}`, "cmd")]);
  assert.equal(env.JAVA_HOME, path.join(tools, `jdk17-1-${HERE}`));
  assert.equal(env.QUEST_HELPER_JAVA_HOME, path.join(tools, `jdk21-1-${HERE}`));
  for (const key of ["npm_config_cache", "YARN_GLOBAL_FOLDER", "YARN_CACHE_FOLDER", "GRADLE_USER_HOME"]) assert.ok(env[key].startsWith(path.join(tools, "cache")), key);
  assert.equal(JSON.stringify(process.env), before);
});

test("a tool whose program is gone is fetched again", async t => {
  const root = tempDir(t);
  const { manifest } = await serve(t);
  const exe = await ensureTool(root, "demo", { manifest });
  fs.writeFileSync(path.join(path.dirname(exe), "left.txt"), "left");
  fs.rmSync(exe);
  assert.equal(fs.readFileSync(await ensureTool(root, "demo", { manifest }), "utf8"), "program");
  assert.deepEqual(fs.readdirSync(path.dirname(exe)), ["demo.exe"]);
});

test("a tool is unpacked in a folder named in another alphabet", async t => {
  const { manifest } = await serve(t);
  assert.equal(fs.readFileSync(await ensureTool(tempDir(t, "игры 日本"), "demo", { manifest }), "utf8"), "program");
});
