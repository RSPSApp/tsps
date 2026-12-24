"use strict";

// The click builders (Messages.PlayerSdk.js) build what a client would send from what the client was sent:
// the mirror (inventory, equipment, mounts, varbits) and the client scene, never the live player object.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "../plugins/player-sdk/client/write/Messages.PlayerSdk.js"), "utf8");

test("click builders do not read the live player", () => {
  const found = source.match(/\b(?:p|player)\.get[A-Z]\w*\(|getPacketSender|getPrivateArea|MultiChatboxPrompt\.getPending|DialogueManager|TaskManager/g) ?? [];
  assert.deepEqual(found, [], `Messages.PlayerSdk.js reads the server: ${found.join(", ")}`);
});
