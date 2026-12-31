const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { tempDir } = require("./helpers.cjs");
const { layout, readSettings, readInstall, writeInstall } = require("../scripts/lib/layout.cjs");

test("settings default to a world only this PC can reach", t => {
  const root = tempDir(t);
  assert.deepEqual(readSettings(root), { host: "127.0.0.1", webPort: 3000, gamePort: 43594, gatewayPort: 43595, adminPort: 49600 });
});

test("server/.env overrides the root .env for the game, as it does for yarn start", t => {
  const root = tempDir(t);
  fs.mkdirSync(path.join(root, "server"));
  fs.writeFileSync(path.join(root, ".env"), "PORT=3001\nWEBSOCKET_PORT=43001\nGATEWAY_PORT=43901\n");
  fs.writeFileSync(path.join(root, "server/.env"), "WEBSOCKET_PORT=43002\n");
  const settings = readSettings(root);
  assert.equal(settings.webPort, 3001);
  assert.equal(settings.gamePort, 43002);
  assert.equal(settings.gatewayPort, 43901);
});

test("install.json keeps what an earlier step recorded", t => {
  const root = tempDir(t);
  assert.deepEqual(readInstall(root), {});
  writeInstall(root, { questHelper: true });
  writeInstall(root, { revision: "abc" });
  assert.deepEqual(readInstall(root), { questHelper: true, revision: "abc" });
  assert.deepEqual(fs.readdirSync(layout(root).data), ["install.json"]);
});
