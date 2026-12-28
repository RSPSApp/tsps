// Run: node --test tests/player-sdk-click-coverage.test.cjs
//
// The write side of the SDK: every message a client can send in play has a builder in the SDK (a click), or is named here
// with the reason it has none. A new ClientMessage type fails this test until one of the two is done.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");

const protocol = fs.readFileSync(path.join(__dirname, "../src/main/typescript/elvarg/net/protocol/ClientProtocol.ts"), "utf8");
const union = protocol.slice(protocol.indexOf("export type ClientMessage"), protocol.indexOf("/** An interaction click"));
const types = [...new Set([...union.matchAll(/type: "(\w+)"/g)].map((match) => match[1]))];
const sdkDir = path.join(__dirname, "../plugins/player-sdk");
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const sources = walk(sdkDir).filter((name) => name.endsWith(".js")).map((name) => fs.readFileSync(name, "utf8")).join("\n");

// Not a click, or the same click under another message: why the SDK has no builder of its own.
const EXCLUDED = {
  login: "session message, not play", login_forget: "session message", handshake: "session message", hello: "session message",
  ping: "session message", raw: "session message (raw opcode)", character_select: "session message", character_create: "session message",
  character_delete: "session message",
  item_on_player: "sent as inventory_use_on (the same server handler; sdk.sendUseItemOnPlayer)",
  item_on_npc: "sent as inventory_use_on (the same server handler; sdk.sendUseItemOnNpc)",
  item_on_object: "sent as inventory_use_on (the same server handler; sdk.sendUseItemOnLoc)",
  item_on_ground: "sent as inventory_use_on (the same server handler; sdk.sendUseItemOnGroundItem)",
  bank_deposit_inventory: "sent as the Deposit inventory button's widget_action (sdk.sendBankDepositInventory)",
  emote: "sent as the emote tab button's widget_action (sdk.sendEmote): the server's handler for this message knows no emote",
  pathfind: "the server answers it with the same walk as `move` (sdk.sendWalk)",
  teleport: "admin only (a teleport hack, not a player's click)", world_map_click: "admin only (a teleport from the world map)",
  item_spawner_search: "the server ignores it",
};

test("every client message has a click in the SDK, or a reason it has none", () => {
  // A builder produces the message: `type: "x"` in Messages.PlayerSdk.js / Sdk.PlayerSdk.js, not just the word somewhere in a comment or a list.
  const builders = walk(sdkDir).filter((name) => /(Messages|Sdk)\.PlayerSdk\.js$|client[\\/]write[\\/]|client[\\/]actions[\\/]/.test(name)).map((name) => fs.readFileSync(name, "utf8")).join("\n");
  const missing = types.filter((type) => !EXCLUDED[type] && !new RegExp(`type:\\s*["']${type}["']`).test(builders));
  assert.deepEqual(missing, [], "a ClientMessage type without a builder in plugins/player-sdk (add a click, or an EXCLUDED reason)");
});

test("an excluded message really has no builder, and a reason", () => {
  const builders = walk(sdkDir).filter((name) => /(Messages|Sdk)\.PlayerSdk\.js$|client[\\/]write[\\/]|client[\\/]actions[\\/]/.test(name)).map((name) => fs.readFileSync(name, "utf8")).join("\n");
  for (const [type, reason] of Object.entries(EXCLUDED)) {
    // An excuse that has gone stale (the builder exists now) is dropped, so the list only shrinks.
    assert.equal(new RegExp(`type:\\s*["']${type}["']`).test(builders), false, `${type} has a builder now: drop it from EXCLUDED`);
    assert.ok(types.includes(type), `${type} is not a client message any more: drop it from EXCLUDED`);
    assert.ok(reason.length > 10, `${type} needs a reason`);
  }
});

module.exports = { types, EXCLUDED };
