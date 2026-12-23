// The Aranei scouts who take the player across Vampyrium, by talk and by their right-click options.
// Follow is from a recording of revision 243 (ticks 471-477 and five more trips).
// From server/: node --test tests/aranei-scout-trips.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const WEST = { id: 15751, tile: [2577, 7818, 0], from: [2572, 7818, 0] };
const EAST = { id: 15753, tile: [2655, 7817, 0], from: [2653, 7820, 0] };
const FOREST = [2654, 7817, 0], SANGVESTI = [2576, 7818, 0], CASTLE_DRAKAN = [3162, 7711, 0];
const MINIMAP = 6719, FADE = 948;
let refused = null;

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[2577, 7818], [2655, 7817], [3162, 7711]], { definitions: true });
  h.PM.createApi("AraneiScoutLockedStandIn").onCanTeleport((event) => {
    const to = event.destination;
    if (!refused || to?.getX?.() !== refused[0] || to?.getY?.() !== refused[1]) return;
    event.player.sendMessage("You haven't unlocked that area yet.");
    event.allow = false;
  });
});
after(() => h.teardown());

const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
/** The guides are the multi-NPCs live spawns, shown once the player has saved a scout. */
function meet(t, scout, saved = true) {
  const f = h.actor(t, { at: scout.from, stage: h.quest().completionValue, attributes: { "aranei-scout:saved": saved, "aranei-scout:thanked": saved } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  f.scout = h.spawn(f, scout.id, scout.tile);
  t.after(() => { refused = null; });
  return f;
}
/** Right-clicks the scout and lets the walk up to them and the trip play out. */
async function option(f, clickType) {
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  await f.connection.dispatch([{ type: "npc_option", index: f.scout.getIndex(), clickType }]);
  h.ticks(f, 20);
}

test("each right-click option goes where its label says", async (t) => {
  for (const [scout, clickType, label, to] of [
    [WEST, 3, "Follow", FOREST], [EAST, 3, "Sangvesti", SANGVESTI], [EAST, 4, "Morytania", CASTLE_DRAKAN],
  ]) {
    const f = meet(t, scout);
    assert.equal(h.core.NpcDefinition.forId(f.scout.getContentId(f.player)).getActions()[clickType - 1], label);
    await option(f, clickType);
    assert.deepEqual(at(f), to, label);
    assert.equal(h.core.RegionManager.getClipping(...to) & 0x1240100, 0, `${label} lands on free floor`);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, label);
  }
});

test("before a scout is saved the guides are not there: neither the options nor the talks offer a trip", async (t) => {
  for (const [scout, clickTypes] of [[WEST, [3]], [EAST, [3, 4]]]) {
    for (const clickType of clickTypes) {
      const f = meet(t, scout, false);
      const x = scout.tile[0];
      await option(f, clickType);
      assert.ok(Math.abs(at(f)[0] - x) <= 5, `option ${clickType} leaves the player by the scout, at ${at(f)}`);
    }
    const f = meet(t, scout, false);
    const lines = await h.converse(f, () => h.talk(f, f.scout));
    assert.deepEqual(lines, []);
    assert.ok(Math.abs(at(f)[0] - scout.tile[0]) <= 5);
  }
});

test("Follow plays as recorded: fade and minimap off beside the scout, the move a tick later, back the tick after", async (t) => {
  const f = meet(t, WEST);
  const fades = [];
  const sender = f.player.getPacketSender();
  const mount = sender.mountSubInterface.bind(sender);
  sender.mountSubInterface = (...args) => {
    for (const script of args[3]?.postScripts ?? []) if (script.scriptId === FADE) fades.push({ tick: f.tick, args: script.args });
    return mount(...args);
  };
  let left = null;
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  await f.connection.dispatch([{ type: "npc_option", index: f.scout.getIndex(), clickType: 3 }]);
  for (let i = 0; i < 20; i++) {
    const before = at(f);
    h.tick(f);
    if (left === null && at(f)[0] === FOREST[0]) left = { tick: f.tick, before };
  }
  assert.deepEqual(left.before, SANGVESTI, "from the tile beside the scout");
  assert.deepEqual(fades.map((fade) => [fade.tick - left.tick, fade.args]), [[-1, [0, 255, 0, 0, 30]], [1, [0, 0, 0, 255, 15]]]);
  const minimap = f.calls.filter((call) => call.name === "sendVarbit" && call.args[0] === MINIMAP && call.tick >= fades[0].tick);
  assert.deepEqual([...new Set(minimap.map((call) => `${call.tick - left.tick}: ${call.args[1]}`))], ["-1: 2", "1: 0"]);
});

test("the talks offer the Wiki's trips", async (t) => {
  for (const [scout, question, pick, to] of [
    [WEST, "Would you like me to take you to the forest?", "That would be great.", FOREST],
    [EAST, "Would you like me to take you to Sangvesti? Or if you prefer, I could take you back to Morytania?", "Could you take me to Sangvesti?", SANGVESTI],
    [EAST, "Would you like me to take you to Sangvesti? Or if you prefer, I could take you back to Morytania?", "Could you take me to Morytania?", CASTLE_DRAKAN],
  ]) {
    const f = meet(t, scout);
    const lines = await h.converse(f, () => h.talk(f, f.scout), [pick]);
    assert.equal(lines[0], `Aranei scout: ${question}`);
    assert.equal(lines.at(-1), `PLAYER: ${pick}`);
    h.ticks(f, 5);
    assert.deepEqual(at(f), to, pick);
  }
});

test("declining keeps the player where they are", async (t) => {
  for (const scout of [WEST, EAST]) {
    const f = meet(t, scout);
    await h.talk(f, f.scout);
    const here = at(f);
    const lines = await h.converse(f, async () => {}, ["I'm good, thanks."]);
    assert.equal(lines.at(-1), "Aranei scout: As you wish.");
    h.ticks(f, 5);
    assert.deepEqual(at(f), here);
  }
});

test("a locked destination refuses by talk and by option, and a teleblock keeps running through a trip", async (t) => {
  refused = FOREST;
  const f = meet(t, WEST);
  await option(f, 3);
  assert.deepEqual(at(f), SANGVESTI);
  assert.ok(f.messages.some(({ text }) => text === "You haven't unlocked that area yet."));
  await h.converse(f, () => h.talk(f, f.scout), ["That would be great."]);
  h.ticks(f, 5);
  assert.deepEqual(at(f), SANGVESTI);
  refused = null;
  const timer = f.player.getCombat().getTeleblockTimer();
  timer.start(300);
  await option(f, 3);
  assert.deepEqual(at(f), FOREST);
  assert.equal(timer.finished(), false);
});
