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

// A ratchet over the raw SDK (Sdk.PlayerSdk.js) and the rules (Server.PlayerSdk.js): the live server objects they may still touch, with the
// most each file may use and why. A new use fails this test; lower a ceiling when one goes. Every entry is either plumbing (finding the
// player's own object), a fallback branch taken only by the agent MCP and the bot host (never by a script), or the instance map layer.
const read = (name) => fs.readFileSync(path.join(__dirname, "../plugins/player-sdk", name), "utf8");
const count = (text, pattern) => (text.match(pattern) ?? []).length;
const CEILINGS = {
  "Sdk.PlayerSdk.js": [
    [/getLocation\(\)/g, 1, "the instance-tile reads (getTemplateTile, getInstanceTile): the map layer the client was told to load"],
    [/getPrivateArea/g, 2, "the instance-tile reads: the same map layer"],
    [/World\.getPlayerByName/g, 2, "finding the SDK's own player object (identity plumbing)"],
    [/getHitpoints\(\)|getMovementQueue|getCombat\(\)|getDialogueManager|getTrading|getInterfaceId|ShopManager|TaskManager/g, 0, "live player state: read the mirror instead"],
  ],
  "Server.PlayerSdk.js": [
    [/getPrivateArea/g, 2, "#region: the instance map layer"],
    [/World\.getPlayerByName/g, 10, "finding the script's own player and, for the agent MCP, any player (handles)"],
    [/getNearbyPlayersForUpdate/g, 1, "nearbyPlayers fallback for the agent MCP and the bot host"],
    [/getNpcsNear/g, 1, "npcsNear fallback for the agent MCP and the bot host"],
    [/getHitpoints\(\)/g, 1, "healthRatio fallback for the agent MCP and the bot host"],
    [/getMovementQueue/g, 5, "fallbacks for non-scripts, and the own-player actions that throw for a script"],
    [/TaskManager/g, 3, "the own-player actions that throw for a script"],
    [/ShopManager/g, 1, "a comment"],
    [/getCombat\(\)/g, 1, "an own-player action that throws for a script"],
  ],
};
for (const [file, rules] of Object.entries(CEILINGS)) {
  test(`${file} touches no more live server objects than its ceilings allow`, () => {
    const text = read(file);
    for (const [pattern, ceiling, reason] of rules) {
      const found = count(text, pattern);
      assert.ok(found <= ceiling, `${file}: ${pattern} used ${found} times, ceiling ${ceiling} (${reason}): read the client mirror, the scene or the cache instead`);
    }
  });
}
