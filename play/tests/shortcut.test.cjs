const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { test } = require("node:test");
const { tempDir, put } = require("./helpers.cjs");
const { shortcut, desktopEntry, macShortcut } = require("../scripts/lib/shortcut.cjs");

test("the Linux menu entry starts Play, and offers Stop, Update and World settings", async t => {
  const home = tempDir(t);
  await shortcut("/games/tsps", { platform: "linux", home, env: {} });
  const text = fs.readFileSync(path.join(home, ".local/share/applications/tsps.desktop"), "utf8");
  assert.match(text, /^Name=Play LucidPS$/m);
  assert.match(text, /^Actions=Stop;Update;World-Settings;$/m);
  assert.equal(text.match(/^Exec=/gm).length, 4);
  assert.equal(text.match(/^Terminal=true$/gm).length, 1);
});

test("odd folder names are quoted by the rules of .desktop files", { skip: process.platform === "win32" && "needs a shell" }, () => {
  const root = '/a b/$c "d" `e` \\f 100%';
  const line = desktopEntry(root).split("\n").find(text => text.startsWith("Exec="));
  // What the desktop does: undo the file's own escapes and %%, then split by quotes as a shell does.
  const command = line.slice("Exec=sh ".length).replaceAll("\\\\", "\\").replaceAll("%%", "%");
  assert.equal(spawnSync("sh", ["-c", `printf %s ${command}`], { encoding: "utf8" }).stdout, `${root}/play/linux/Play.sh`);
});

test("the Mac shortcut runs Play from a folder with a quote in its name", { skip: process.platform === "win32" && "needs a shell" }, t => {
  const root = tempDir(t, "it's (1) & $x");
  put(root, { "play/mac/Play.command": "echo played" });
  const file = path.join(root, "shortcut");
  fs.writeFileSync(file, macShortcut(root));
  assert.equal(spawnSync("sh", [file], { encoding: "utf8" }).stdout, "played\n");
});

test("the Windows shortcut starts Play; one Windows can't make is an error, not a dead icon", { skip: process.platform !== "win32" && "needs Windows" }, async t => {
  const desktop = tempDir(t);
  const root = tempDir(t);
  put(root, { "play/windows/Play.cmd": "" });
  await shortcut(root, { desktop });
  assert.deepEqual(fs.readdirSync(desktop), ["Play LucidPS.lnk"]);
  const other = tempDir(t);
  await assert.rejects(shortcut(path.join(tempDir(t), "игры 日本"), { desktop: other }));
  assert.deepEqual(fs.readdirSync(other), []);
});
