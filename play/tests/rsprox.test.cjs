const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { tempDir } = require("./helpers.cjs");
const { parseTarget, withTarget, saveTarget } = require("../scripts/lib/rsprox.cjs");

const target = { javConfigUrl: "http://127.0.0.1:43594/gateway/jav_config.ws", port: 43595, revision: 243, modulus: "ab12" };
const OURS = `  - name: "tsps-local"
    jav_config_url: "http://127.0.0.1:43594/gateway/jav_config.ws"
    revision: "243.1"
    game_server_port: 43595
    modulus: "ab12"
`;

test("the gateway's own line gives the target", () => {
  const source = fs.readFileSync(path.join(__dirname, "../../runelite-gateway/src/main/kotlin/gateway/Main.kt"), "utf8");
  assert.match(source, /RSProx target: jav_config_url http:[^,]+, " \+\s*"game_server_port \$\{config\.gatewayPort\}, revision \$\{gateway\.revision\}, modulus /);
  assert.deepEqual(parseTarget("RSProx target: jav_config_url http://127.0.0.1:43594/gateway/jav_config.ws, game_server_port 43595, revision 243, modulus ab12"), target);
  assert.equal(parseTarget("something else"), null);
});

for (const [name, text] of [["no file", ""], ["an empty list", "config: []\n"], ["only a comment", "# mine\n"]])
  test(`${name} becomes a list with this world`, () => assert.equal(withTarget(text, target), `${name === "only a comment" ? "# mine\n" : ""}config:\n${OURS}`));

const OTHER = "# my servers\nconfig:\n  - name: other # keep\n    jav_config_url: https://x.example/jav\n\n  # a note\n  - name: 'third'\n    jav_config_url: https://y.example/jav\n";
test("other targets and comments stay exactly as they were", () => {
  const once = withTarget(OTHER, target);
  assert.equal(once, OTHER + OURS);
  assert.equal(withTarget(once, target), once);
});

test("a new key replaces only this world's target", () => {
  const before = `config:\n${OURS}\n  # a note\n  - name: other\n    jav_config_url: https://x.example/jav\n`;
  assert.equal(withTarget(before, { ...target, modulus: "cd34" }), before.replace("ab12", "cd34"));
});

test("a file RSProx wrote itself is understood", () => {
  const written = "---\nconfig:\n- name: \"other\"\n  jav_config_url: \"https://x.example/jav\"\n  modulus: null\n";
  assert.equal(withTarget(written, target), written + OURS.replace(/^ {2}/gm, ""));
});

test("Windows line endings and a missing last line ending are kept in order", () => {
  assert.equal(withTarget("config:\r\n  - name: other\r\n    jav_config_url: x", target), `config:\r\n  - name: other\r\n    jav_config_url: x\r\n${OURS.replaceAll("\n", "\r\n")}`);
});

for (const [name, text] of [["tabs", "config:\n\t- name: x\n"], ["flow style", "config: [{name: x}]\n"], ["a single target without a list", "name: x\njav_config_url: y\n"], ["a bare list", "- name: x\n"], ["a second section", `${OTHER}other: 1\n`]])
  test(`${name}: the file is left for the player`, () => assert.equal(withTarget(text, target), null));

test("the file is copied before its first change, and never touched when it isn't understood", t => {
  const home = tempDir(t);
  const folder = path.join(home, ".rsprox");
  assert.equal(saveTarget(target, { home }), true);
  assert.equal(fs.readFileSync(path.join(folder, "proxy-targets.yaml"), "utf8"), `config:\n${OURS}`);
  fs.writeFileSync(path.join(folder, "proxy-targets.yaml"), OTHER);
  assert.equal(saveTarget(target, { home }), true);
  assert.equal(fs.readFileSync(path.join(folder, "proxy-targets.yaml.before-tsps"), "utf8"), OTHER);
  fs.writeFileSync(path.join(folder, "proxy-targets.yaml"), "name: x\n");
  assert.equal(saveTarget(target, { home }), false);
  assert.equal(fs.readFileSync(path.join(folder, "proxy-targets.yaml"), "utf8"), "name: x\n");
});
