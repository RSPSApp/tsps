// Run: node --test tests/bot-scripts-no-server-hacks.test.cjs
//
// THE DESIGN PRINCIPLE: a bot script plays as a normal player does. It sees what a client sees and does what a client
// clicks. A server hack (resetting its own combat state, pushing a route, handing itself a boat) makes a bot succeed
// where a player could not, so the bot stops testing the game. This test is the ratchet that keeps the hacks from
// spreading: tests/fixtures/script-server-hacks.json lists the hack calls that still exist (file -> methods). A script
// may not use a hack that is not listed, and a listed hack that is gone must be deleted from the list. The list only
// shrinks; the end state is `{}`, and then `sdk.server` is gone from scripts.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const ROOT = path.join(__dirname, "..", "plugins", "bots", "bot-scripts");
const BASELINE = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "script-server-hacks.json"), "utf8"));
/** sdk.server methods that change the player's own game state without a client action (PLAYER_ACTIONS but `client`, `setAttribute` and `forceChat`). */
const HACKS = ["clearSpells", "cancelSpecial", "holdMovement", "resetCombat", "clearUnderAttack", "clearDamageMap", "setCombatFollowing",
  "setInteraction", "faceNobody", "clearInteraction", "setFollowing", "queueRoute", "requestMove", "dispatchMove", "clearMove",
  "stopWalking", "resetMovement", "approachObject", "approachBlockedObject"];
// `forceChat` (overhead speech, what a player says) is not on the list either. `setAttribute` is not on the list: it saves a script's own bookkeeping (Living World's life) in its player; it changes nothing a player sees or does.
const CALL = new RegExp(`\\b(?:S|server|sdk\\.server|this\\.server|api\\.server)\\.(${HACKS.join("|")})\\(`, "g");

function used() {
  const out = {};
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.name.endsWith(".js")) {
        const methods = [...new Set([...fs.readFileSync(file, "utf8").matchAll(CALL)].map((match) => match[1]))].sort();
        if (methods.length) out[path.relative(ROOT, file).split(path.sep).join("/")] = methods;
      }
    }
  };
  walk(ROOT);
  return out;
}

test("scripts use no server hack beyond the shrinking list", () => {
  const now = used();
  const added = [];
  const gone = [];
  for (const [file, methods] of Object.entries(now)) for (const method of methods) if (!BASELINE[file]?.includes(method)) added.push(`${file}: ${method}`);
  for (const [file, methods] of Object.entries(BASELINE)) for (const method of methods) if (!now[file]?.includes(method)) gone.push(`${file}: ${method}`);
  assert.deepEqual(added, [], "a script acts as a player does (client clicks, sdk reads); do not add a server hack. See docs/agents/bot-scripts.md 'Bots act as players do'.");
  assert.deepEqual(gone, [], "a hack was removed: delete it from tests/fixtures/script-server-hacks.json so it cannot come back");
});

test("setup and account changes are never a script's", () => {
  assert.equal(JSON.stringify(Object.values(BASELINE).flat().filter((method) => method === "setup")), "[]");
});
