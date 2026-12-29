// Captain Barnaby's Rimmington option, then Cross on the ship. Real maps, plugins and packets.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const Common = require("../plugins/world/ferries/Common.Ferries");

const ARDOUGNE = [3650, 2679, 3275], BRIMHAVEN = [8764, 2773, 3229];
const DECK = [2915, 3221, 1], DOCK = [2915, 3225, 0];
const FADE = (161 << 16) | 1, COINS = 995;
h.tick = h.worldTick;
before(() => h.setup([ARDOUGNE.slice(1), BRIMHAVEN.slice(1), DOCK, [3222, 3218]], { definitions: true }));
after(() => h.teardown());

const where = ({ player }) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
const coins = ({ player }) => player.getInventory().getAmount(COINS);
const overlay = ({ player }) => player.getPacketSender().getSubInterfaceAt(FADE);
async function send(f, ...packets) {
  await f.connection.dispatch(packets);
  f.connection.processTurnPackets();
}

function passenger(t, [id, x, y] = ARDOUGNE, distance = 1) {
  const f = h.actor(t, { at: [x + distance, y, 0], done: [] });
  f.player.getInventory().adds(COINS, 100);
  f.captain = h.spawn(f, id, [x, y, 0]);
  f.captain.getMovementQueue().setBlockMovement(true);
  h.ticks(f, 2);
  const actions = f.captain.getCurrentDefinition(f.player).getActions();
  f.option = { type: "npc_option", index: f.captain.getIndex(), clickType: actions.indexOf("Rimmington") + 1 };
  assert.ok(f.option.clickType);
  return f;
}

async function board(f) {
  await send(f, f.option);
  for (let i = 0; i < 12 && !Common.travelling(f.player); i++) h.tick(f);
  assert.ok(Common.travelling(f.player), "boarded");
  assert.equal(coins(f), 70);
  assert.equal(overlay(f)?.groupId, 174);
}

// rsprox.com e57070ebe74b41f9bae223cace785a1c t3828-3837, 93016b8ba75f4a3390e0351f3ffc9e04 t2010-2018.
test("the third tick puts the passenger on deck, then Cross reaches the dock", async (t) => {
  for (const port of [ARDOUGNE, BRIMHAVEN]) {
    const f = passenger(t, port);
    await board(f);
    const start = f.tick;
    h.ticks(f, 2);
    assert.equal(where(f)[2], 0);
    h.tick(f);
    assert.deepEqual(where(f), DECK);
    assert.ok(f.messages.some(m => m.tick === start + 3 && m.text === "You board the ship and sail to Rimmington."));
    h.tick(f);
    await h.clickObject(f, 34670, [2915, 3223]);
    assert.deepEqual(where(f), DOCK);
    assert.equal(coins(f), 70);
    assert.equal(overlay(f), undefined);
  }
});

test("walk up from two, three or five tiles, mid-walk or over a box, and pay once", async (t) => {
  for (const mode of [2, 3, 5, "walking", "box", "double"]) {
    const f = passenger(t, ARDOUGNE, typeof mode === "number" ? mode : 1);
    if (mode === "walking") await send(f, { type: "move", worldX: 2683, worldY: 3275, modifierFlags: 0 });
    if (mode === "box") h.core.StatementDialogue.send(f.player, "Other");
    if (mode === "double") await send(f, f.option);
    await board(f);
    h.ticks(f, 9);
    assert.deepEqual(where(f), DECK, String(mode));
    assert.equal(coins(f), 70);
  }
});
