"use strict";

// The mirror branches of the SDK's reads answer from the packets the client was sent, never by asking the server's own
// objects for what is open. Interfaces, mounts and the bank's open state come from `widgets` (ClientWidgets).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "../plugins/player-sdk/Server.PlayerSdk.js"), "utf8");

test("reads do not ask the server what interfaces are open", () => {
  for (const banned of ["getOpenSubInterfaces", "isSubInterfaceOpen", "Bank.isOpen", "getFrameUpdater", "interfaceTextMap"]) {
    assert.equal(source.includes(banned), false, `Server.PlayerSdk.js uses ${banned}: read it from the widget model instead`);
  }
});
