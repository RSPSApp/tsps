// Run after `yarn build`: node --test tests/children-of-the-sun-progress.test.cjs
//
// When Children of the Sun's varbits change, line by line, as the public recordings listed in
// docs/quests/children-of-the-sun/README.md show them. Real packets, plugins, cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");

const SQUARE = [3224, 3426, 0], ROOF = [3203, 3474, 2];
const STAGE = 9632, MET_ALINA = 9646, GUARDS = [9633, 9634, 9635, 9636, 9637, 9640, 9641, 9642, 9643, 9644];
let core, N;

before(async () => {
  h.key = "children_of_the_sun";
  await h.setup([SQUARE, ROOF], { definitions: true });
  ({ core } = h);
  N = core.NpcIdentifiers;
});
after(() => h.teardown());

const own = (f) => [...core.World.getNpcs()].filter((npc) => npc && npc.isRegistered() && npc.getOwner?.() === f.player);

/** Logged in at `stage`, talking to its own `npcId`. */
async function talk(t, stage, at, npcId, attributes = {}) {
  const f = h.actor(t, { stage, at, done: [], attributes: { "children-of-the-sun:schema": 2, ...attributes } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  await h.talk(f, own(f).find((npc) => npc.getId() === npcId));
  return f;
}

const bit = (f, id) => f.player.getPacketSender().getVarbit(id);

/** Reads on to `text`, with `check` on every line before it. */
async function readTo(f, text, check = () => {}) {
  for (let i = 0; i < 300; i++) {
    const line = h.shown(f);
    if (line?.text === text) return;
    check();
    if (line && line.text !== "") await h.continueLine(f); else h.tick(f);
  }
  assert.fail(`never said: ${text}`);
}

test("Alina has met the player from the line that asks them (fd0123f7 t104)", async (t) => {
  const f = await talk(t, 0, SQUARE, N.ALINA);
  await readTo(f, "Bah! Boring! What about you, stranger?", () => assert.equal(bit(f, MET_ALINA), 0));
  assert.equal(bit(f, MET_ALINA), 1);

  // One who left before it hears it all again; one who heard it does not.
  const left = await talk(t, 0, SQUARE, N.ALINA);
  await readTo(left, "Delegation?");
  left.player.getPacketSender().sendInterfaceRemoval();
  const alina = own(left).find((npc) => npc.getId() === N.ALINA);
  await h.talk(left, alina);
  assert.equal(h.shown(left).text, "So they're from the west?");
  await readTo(left, "Bah! Boring! What about you, stranger?");
  left.player.getPacketSender().sendInterfaceRemoval();
  await h.talk(left, alina);
  assert.match(h.shown(left).text, /^A whole land locked off/);
});

test("the marking starts with the player's last line to Tobyn (t507)", async (t) => {
  const f = await talk(t, 10, [3211, 3436, 0], N.SERGEANT_TOBYN);
  await readTo(f, "Alright, I'll get to it.", () => assert.equal(bit(f, STAGE), 10));
  assert.equal(bit(f, STAGE), 12);
  assert.deepEqual(GUARDS.map((id) => bit(f, id)), GUARDS.map(() => 1));
});

test("stage 18 comes with Itzla's \"Excellent!\" (t652), and one who stops there hears the talk again", async (t) => {
  const f = await talk(t, 16, ROOF, N.PRINCE_ITZLA_ARKAN);
  await readTo(f, "Excellent! Let's get started then.", () => assert.equal(bit(f, STAGE), 16));
  assert.equal(bit(f, STAGE), 18);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 4);
  await h.talk(f, own(f).find((npc) => npc.getId() === N.PRINCE_ITZLA_ARKAN));
  assert.equal(h.shown(f).text, "Ah, nilsal, sergeant.");
});

test("Itzla is gone, and the stage 22, three ticks into the fade as he departs (t826-829)", async (t) => {
  const f = await talk(t, 20, ROOF, N.SERGEANT_TOBYN);
  const itzla = () => own(f).some((npc) => npc.getId() === N.PRINCE_ITZLA_ARKAN);
  await readTo(f, "Now, they'll be missing me downstairs. Timoiva, and may the sun light your way!");
  await h.continueLine(f);
  const from = f.calls.find(({ name, args }) => name === "sendString" && args[0] === "Itzla departs.").tick;
  while (bit(f, STAGE) === 20 && f.tick < from + 10) {
    assert.equal(itzla(), true);
    h.tick(f);
  }
  assert.equal(f.tick - from, 3);
  assert.equal(bit(f, STAGE), 22);
  assert.equal(itzla(), false);
});
