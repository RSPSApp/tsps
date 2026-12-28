// Run after `yarn build`: node --test tests/dt2-vault-after-quest.test.cjs
// The Ancient Vault once Desert Treasure II is done: the door north-east of Nardah, the way down to the Mysterious
// Bandit, who holds the rewards that had no room, and the horn room's south door. Every click is a packet through
// the harness's client, on the real map and with every plugin loaded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const FINALE = 11, COMPLETE = 12;
const HORN_ROOM_VARBIT = 15158, BANDIT_VARBIT = 15151;
const BANDIT = 12412;
const VAULT_DOOR = [46743, 3511, 2970], STEPS_DOWN = [48797, 3167, 6429], STAIRCASE = [48890, 3294, 6411];
const HORN_DOOR_OUT = [49508, 3295, 6427], HORN_DOOR_IN = [49507, 3295, 6426];
const STEPS_OUT = [48795, 3157, 6430];
const OUTSIDE = [3510, 2971, 0], UPPER_VAULT = [3161, 6431, 1], BANDITS_ROOM = [3296, 6416, 0];
const RING_TELEPORT = [3296, 6436, 0]; // RingOfShadows.plugin.js: The Ancient Vault

let I;
before(async () => {
  h.key = "desert_treasure_ii";
  await h.setup([[3510, 2971], [3161, 6431], [3167, 6370], [3296, 6416], [3296, 6470]]);
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

const where = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const actor = (t, at, stage = COMPLETE, attributes = {}) => {
  const f = h.actor(t, { stage, at, done: [], attributes });
  h.ticks(f, 2);
  return f;
};
/** Clicks the loc, walks to it and waits until the player has been moved and the screen is back. */
async function use(f, [id, x, y]) {
  await h.dispatch(f, { type: "object_option", id, x, y, clickType: 1 });
  for (let i = 0; i < 40; i++) {
    const before = where(f);
    h.tick(f);
    const now = where(f);
    if (before[2] !== now[2] || Math.abs(before[0] - now[0]) > 2 || Math.abs(before[1] - now[1]) > 2) {
      h.ticks(f, 5);
      return;
    }
  }
}
function relog(f) {
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  const out = where(f);
  h.PM.emitPlayerLogin({ player: f.player });
  h.ticks(f, 2);
  return out;
}

test("the finished quest's Vault Door leads to the opened vault, and its steps down to the Mysterious Bandit", async (t) => {
  const f = actor(t, OUTSIDE);
  await use(f, VAULT_DOOR);
  assert.deepEqual(where(f), UPPER_VAULT, "rsprox 3168 t10446, 1827 t477");
  assert.equal(varbit(f, BANDIT_VARBIT), 0);
  await use(f, STEPS_DOWN);
  assert.deepEqual(where(f), BANDITS_ROOM, "rsprox 3168 t11097, 1827 t524");
  assert.equal(varbit(f, BANDIT_VARBIT), 1, "the Mysterious Bandit is there");
  assert.equal(varbit(f, HORN_ROOM_VARBIT), 0);
});

test("finished with a full pack: out by the horn room's door, and the Mysterious Bandit has the ring and the lamps", async (t) => {
  const f = actor(t, [3296, 6442, 0], FINALE, { "desert-treasure-ii:final-wights-complete": true });
  const inventory = f.player.getInventory();
  for (let slot = 0; slot < 28; slot++) inventory.setItem(slot, new h.core.Item(I.LOGS, 1));
  // The last line of Azzanadra's farewell.
  h.PM.emitCustomEvent("npc-dialogue:action", { player: f.player, npcId: 12407, stepId: "xGIiPZ" });
  h.ticks(f, 3);
  assert.equal(h.stage(f), COMPLETE);
  assert.equal(varbit(f, HORN_ROOM_VARBIT), 1, "rsprox 1703: 1 until the player leaves at t18142");
  await h.dispatch(f, { type: "interface_close" });
  await use(f, HORN_DOOR_OUT);
  assert.deepEqual(where(f), [3296, 6425, 0]);
  for (let slot = 0; slot < 4; slot++) inventory.setItem(slot, new h.core.Item(-1, 0));
  const bandit = h.spawn(f, BANDIT, [3295, 6420, 0]);
  const said = await h.converse(f, () => h.talk(f, bandit), ["Azzanadra offered me a ring..."]);
  assert.deepEqual([I.ANCIENT_LAMP, I.RING_OF_SHADOWS_UNCHARGED_].map((id) => inventory.getAmount(id)), [3, 1], said.join("\n"));
});

test("the horn room: the ring's teleport shows it, Exit leads to the Mysterious Bandit and the door back in", async (t) => {
  const f = actor(t, RING_TELEPORT);
  assert.equal(varbit(f, HORN_ROOM_VARBIT), 1, "rsprox 2337 t56");
  await use(f, HORN_DOOR_OUT);
  assert.deepEqual(where(f), [3296, 6425, 0], "rsprox 2337 t66, 3168 t12667");
  assert.equal(varbit(f, HORN_ROOM_VARBIT), 0);
  await use(f, HORN_DOOR_IN);
  assert.deepEqual(where(f), [3296, 6428, 0], "rsprox 1827 t602");
  assert.equal(varbit(f, HORN_ROOM_VARBIT), 1);
  await use(f, HORN_DOOR_OUT);
  assert.deepEqual(where(f), [3296, 6425, 0], "and out again");
  f.player.moveTo(new h.core.Location(...RING_TELEPORT));
  h.ticks(f, 2);
  f.player.moveTo(new h.core.Location(3200, 3200, 0));
  h.ticks(f, 2);
  assert.equal(varbit(f, HORN_ROOM_VARBIT), 0, "a teleport away clears it too");
});

test("every room of the opened vault has a way back to the desert", async (t) => {
  const f = actor(t, RING_TELEPORT);
  for (const [loc, landing] of [[HORN_DOOR_OUT, [3296, 6425, 0]], [STAIRCASE, [3166, 6431, 1]], [STEPS_OUT, OUTSIDE]]) {
    await use(f, loc);
    assert.deepEqual(where(f), landing);
  }
});

test("a logout in the opened vault keeps a finished player there, and the horn room's door still opens", async (t) => {
  for (const tile of [UPPER_VAULT, BANDITS_ROOM, RING_TELEPORT]) {
    const f = actor(t, tile);
    assert.deepEqual(relog(f), tile, "saved where they stand");
    assert.deepEqual(where(f), tile);
    assert.equal(varbit(f, HORN_ROOM_VARBIT), tile === RING_TELEPORT ? 1 : 0);
    if (tile !== RING_TELEPORT) continue;
    await use(f, HORN_DOOR_OUT);
    assert.deepEqual(where(f), [3296, 6425, 0]);
  }
});

test("before the quest is done the vault is the player's own copy, and a logout in the static rooms still leaves them", async (t) => {
  const f = actor(t, OUTSIDE, 7);
  await use(f, VAULT_DOOR);
  assert.notDeepEqual(where(f), UPPER_VAULT);
  assert.ok(f.player.getPrivateArea?.() ?? f.player.getAttribute("desert-treasure-ii:ancient-vault"));
  const g = actor(t, RING_TELEPORT, FINALE);
  assert.deepEqual(relog(g), OUTSIDE);
});
