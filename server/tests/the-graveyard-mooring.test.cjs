// Run after `yarn build`: node --test tests/the-graveyard-mooring.test.cjs
//
// The Graveyard's mooring point (issue #8587) and the Fremennik graceful ornament kit, played by a
// real player in a headless world (helpers/scenario.cjs): the clicks are the client messages a
// player sends. Sources: the revision 243 cache (table 194 row 17362 `sailing_dock_the_graveyard`:
// dock 61, Sailing 65; loc 63924 `sailing_docking_buoy_the_graveyard` at 2748,3969 and 63925
// `sailing_mooring_the_graveyard` at 2754,3968, a multiloc onto the Mooring point), and the Wiki's
// Mooring point and Fremennik graceful ornament kit pages. No recording covers either.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { Sailing } = require("../dist/game/content/sailing/Sailing");
const { BoatManager } = require("../dist/game/content/sailing/BoatManager");

const GRAVEYARD = { x: 2754, y: 3968 }; // the mooring point
// Not captured: where the Wiki's map of the paths to the Prison of Ræun starts (Prison of Ræun,
// Transportation). The tile the mooring loc's rotation faces (2754,3969) is under the loc.
const LANDING = [2757, 3973];
const BUOY = { x: 2748, y: 3969 };
const MOORING_LOC = 63925;
const BUOY_LOC = 63924;

const KIT = 35027;
const GRACEFUL = { hood: 11850, cape: 11852, top: 11854, legs: 11856, gloves: 11858, boots: 11860 };
const FREMENNIK = { hood: 35039, cape: 35042, top: 35045, legs: 35048, gloves: 35051, boots: 35054 };
const ARCEUUS_HOOD = 13579;

function tile(player) {
  const at = player.getLocation();
  return [at.getX(), at.getY()];
}

function messages(player) {
  const seen = [];
  const send = player.sendMessage;
  player.sendMessage = function (message, ...rest) {
    seen.push(message);
    return send.call(this, message, ...rest);
  };
  const sender = player.getPacketSender();
  const typed = sender.sendTypedMessage?.bind(sender);
  if (typed) sender.sendTypedMessage = (type, message, ...rest) => { seen.push(message); return typed(type, message, ...rest); };
  // Refusals are message boxes (a statement dialogue).
  const dialogues = player.getDialogueManager();
  const start = dialogues.startDialogues.bind(dialogues);
  dialogues.startDialogues = (chain, ...rest) => {
    const first = chain?.getDialogues?.().get?.(0) ?? chain?.build?.()?.get?.(0);
    if (first?.getText) seen.push(first.getText());
    return start(chain, ...rest);
  };
  return seen;
}

/** A player standing at The Graveyard's mooring point with a raft moored there. */
async function atTheGraveyard(t, sailing) {
  const s = await scenario(t, { at: LANDING, skills: { sailing } });
  const boat = Sailing.giveBoat(s.player, "raft", "the_graveyard");
  t.after(() => {
    if (Sailing.instanceAboard(s.player)) Sailing.disembark(s.player, "the_graveyard");
  });
  return { s, boat, seen: messages(s.player) };
}

test("the Graveyard's mooring point boards a boat moored there and lands the player back on the island", async (t) => {
  const { s, boat, seen } = await atTheGraveyard(t, 65);
  assert.ok(boat, "a boat can be kept at The Graveyard (dock 61)");
  const board = await s.run(async (sdk) => {
    sdk.client.write.interactLoc(GRAVEYARD.x, GRAVEYARD.y, MOORING_LOC, "Board");
    await sdk.client.actions.waitForTicks(4);
  });
  assert.equal(board.reached, true, board.why);
  assert.ok(Sailing.instanceAboard(s.player), "Board on the Mooring point puts the player on the raft");

  const leave = await s.run(async (sdk) => {
    sdk.client.write.interactLoc(GRAVEYARD.x, GRAVEYARD.y, MOORING_LOC, "Disembark");
    await sdk.client.actions.waitForTicks(4);
  });
  assert.equal(leave.reached, true, leave.why);
  assert.ok(!Sailing.instanceAboard(s.player), "Disembark takes the player off");
  assert.deepEqual(tile(s.player), LANDING);
  assert.equal(s.player.getSailing().lastDock, "the_graveyard");
  assert.equal(s.player.getSailing().lastMooringPoint, "the_graveyard", "an island: the last mooring point varbit's dock");
  assert.ok(!seen.some((line) => /Sailing level/.test(line)), seen.join("\n"));
});

test("docking at the Graveyard's buoy needs 65 Sailing, unboosted", async (t) => {
  const { s, seen } = await atTheGraveyard(t, 64);
  const board = await s.run(async (sdk) => {
    sdk.client.write.interactLoc(GRAVEYARD.x, GRAVEYARD.y, MOORING_LOC, "Board");
    await sdk.client.actions.waitForTicks(4);
  });
  assert.equal(board.reached, true, board.why);
  assert.ok(Sailing.instanceAboard(s.player), "boarding a boat moored there needs no level");
  const dock = await s.run(async (sdk) => {
    sdk.client.write.interactLoc(BUOY.x, BUOY.y, BUOY_LOC, "Dock");
    await sdk.client.actions.waitForTicks(3);
  });
  assert.equal(dock.reached, true, dock.why);
  assert.ok(seen.includes("You need a Sailing level of 65 to dock here."), seen.join("\n"));

  s.player.getSkillManager().setMaxLevel?.(s.core.Skill.SAILING, 65);
  s.player.getSkillManager().setCurrentLevel(s.core.Skill.SAILING, 65);
  const docked = await s.run(async (sdk) => {
    sdk.client.write.interactLoc(BUOY.x, BUOY.y, BUOY_LOC, "Dock");
    await sdk.client.actions.waitForTicks(3);
  });
  assert.equal(docked.reached, true, docked.why);
  assert.ok(seen.includes("You dock the boat at The Graveyard. You will return here if you have to abandon your boat for any reason."),
    seen.join("\n"));
  assert.ok(BoatManager.getBoatAboard(s.player), "Dock keeps the player aboard");
});

test("a Fremennik graceful ornament kit on a plain graceful piece makes the Fremennik piece and is used up", async (t) => {
  const pieces = Object.keys(GRACEFUL);
  const s = await scenario(t, {
    at: [2669, 3660],
    inventory: [...pieces.map(() => [KIT, 1]), ...pieces.map((piece) => [GRACEFUL[piece], 1]), [ARCEUUS_HOOD, 1]],
  });
  const seen = messages(s.player);
  const run = await s.run(async (sdk) => {
    for (let i = 0; i < 6; i++) {
      sdk.client.write.useItemOnItem(i, 6 + i);
      await sdk.client.actions.waitForTicks(1);
    }
  });
  assert.equal(run.reached, true, run.why);
  const ids = s.player.getInventory().getItems().map((item) => (item && item.getId() > 0 ? item.getId() : -1));
  assert.deepEqual(ids.slice(0, 13), [-1, -1, -1, -1, -1, -1, ...pieces.map((piece) => FREMENNIK[piece]), ARCEUUS_HOOD]);
  assert.equal(seen.filter((line) => /^You apply the fremennik graceful /.test(line)).length, 6, seen.join("\n"));
});

test("the Fremennik kit does nothing on a recoloured graceful piece", async (t) => {
  const s = await scenario(t, { at: [2669, 3660], inventory: [[KIT, 1], [ARCEUUS_HOOD, 1]] });
  const run = await s.run(async (sdk) => {
    sdk.client.write.useItemOnItem(0, 1);
    await sdk.client.actions.waitForTicks(1);
  });
  assert.equal(run.reached, true, run.why);
  assert.deepEqual(s.player.getInventory().getItems().slice(0, 2).map((item) => item.getId()), [KIT, ARCEUUS_HOOD]);
});
