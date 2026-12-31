const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const AdmZip = require("adm-zip");

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "plugin-preview-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "scripts"));
  fs.mkdirSync(path.join(dir, "server/plugins"), { recursive: true });
  fs.symlinkSync(path.resolve(__dirname, "../plugins/tools"), path.join(dir, "server/plugins/tools"), "junction");
  const script = path.join(dir, "scripts/plugin-preview.cjs");
  fs.copyFileSync(path.resolve(__dirname, "../../scripts/plugin-preview.cjs"), script);
  const preview = require(script);
  const file = path.join(dir, "demo.zip");
  const zip = new AdmZip();
  zip.addFile("plugin.json", Buffer.from(JSON.stringify({ format: 1, id: "demo", name: "Demo", description: "Test", version: "1.0.0" })));
  zip.addFile("Demo.plugin.js", Buffer.from('module.exports = { name: "Demo", register() {} };'));
  zip.writeZip(file);
  return { dir, script, preview, file };
}

test("local preview preserves a good build, isolates the server and stops cleanly", t => {
  const { dir, preview, file } = fixture(t);
  preview.publish(file);
  const first = preview.active();
  const entry = path.join(preview.root, first.server, "imported/demo/Demo.plugin.js");
  assert.ok(fs.existsSync(entry));
  assert.ok(!fs.existsSync(path.join(dir, "server/plugins/imported")));
  const client = path.join(dir, "client");
  fs.mkdirSync(client);
  preview.publish(file, client);
  const second = preview.active();
  assert.notEqual(first.build, second.build);
  assert.equal(first.server, second.server);
  assert.ok(fs.existsSync(entry));
  fs.writeFileSync(file, "broken");
  assert.throws(() => preview.publish(file), /Invalid plugin ZIP/);
  assert.deepEqual(preview.active(), second);
  preview.stop();
  assert.equal(preview.active(), undefined);
  assert.deepEqual(fs.readdirSync(preview.root), []);
});

test("only the publishing watcher can replace or stop a preview", t => {
  const { script, preview, file } = fixture(t);
  delete require.cache[script];
  const other = require(script);
  preview.publish(file);
  const first = preview.active();
  other.stop();
  assert.deepEqual(preview.active(), first);
  assert.throws(() => other.publish(file), /other plugin:dev watcher/);
  preview.stop();
  other.publish(file);
  preview.stop();
  assert.ok(other.active());
  other.stop();
});

test("stop leaves a replacement build directory untouched", t => {
  const { preview, file } = fixture(t);
  preview.publish(file);
  const dir = path.join(preview.root, preview.active().build);
  fs.renameSync(dir, dir + "-moved");
  fs.mkdirSync(dir);
  preview.stop();
  assert.ok(fs.existsSync(dir));
});
