// From server/, after `yarn build`: node --test tests/curse-of-arrav-finale.test.cjs
//
// The Curse of Arrav, the end: Elias in the vault, Arrav's heart, and the oasis (plugins/quests/coa/Heart). Every plugin,
// the real map, real packets and World.process.
//
// Source: RSProx capture 20261225T122747-4522a0d (rev 243), ticks 11768-11841.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const Heart = require("../plugins/quests/coa/Heart.CurseOfArrav")._test;

const DONE = ["defender_of_varrock", "troll_romance"];
const VARBIT = { COA: 11479, ELIAS_VIS: 9658, CUTSCENE: 542 };
const PEDESTAL = [50538, [3638, 4582]], DOORS = [50517, [3612, 4582]];
const LANDING = [3505, 3038];

before(async () => {
  await h.setup([[3609, 4599], [3609, 4572], [3625, 4582], [3505, 3036]], { definitions: true });
  h.key = "curse_of_arrav";
  h.tick = function tick(f) {
    f.tick++;
    f.connection.processTurnPackets();
    h.core.World.process();
    const line = h.shown(f), last = f.said.at(-1);
    if (line && last?.text !== line.text) f.said.push({ tick: f.tick, ...line });
  };
});
after(() => h.teardown());

const area = (f) => f.player.getPrivateArea();
const source = (f, location) => { const at = area(f)?.toSource?.(location) ?? location; return [at.getX(), at.getY()]; };
const where = (f) => source(f, f.player.getLocation());
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const complete = (f) => h.quest().isComplete(f.player);
const click = (f, [id, [x, y]]) => h.dispatch(f, { type: "object_option", id, x, y, clickType: 1 });
const inScene = (f, id) => [...h.core.World.getNpcs()].find((npc) => npc && area(f) && npc.getPrivateArea?.() === area(f) && npc.getId() === id);
const oasisElias = () => [...h.core.World.getNpcs()].find((npc) => npc?.getId() === 14123);
const mining = (f) => f.player.getSkillManager().getExperience(h.core.Skill.MINING);

function until(f, what, done, limit = 60) {
  for (let i = 0; i < limit; i++) {
    if (done()) return f.tick;
    h.tick(f);
  }
  assert.fail(`${what}: not in ${limit} ticks; at ${where(f)}, stage ${h.stage(f)}, said ${JSON.stringify(f.said.slice(-2))}`);
}
const says = (f, text) => until(f, text, () => h.shown(f)?.text.startsWith(text));

function actor(t, { stage = 54, at = [3610, 4582] } = {}) {
  return h.actor(t, { at: [...at, 0], stage, done: DONE });
}
function relog(f) {
  f.player.getPacketSender().sendInterfaceRemoval();
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  if (f.player.getPrivateArea()) f.player.getPrivateArea().leave(f.player, true);
  const at = f.player.getLocation();
  const saved = [at.getX(), at.getY(), at.getZ()];
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  return saved;
}
/** Continues until the line that starts with `text` is up; returns its tick. */
async function upTo(f, text) {
  for (let i = 0; i < 150 && !h.shown(f)?.text.startsWith(text); i++) {
    if (h.shown(f)) await h.continueLine(f);
    else h.tick(f);
  }
  assert.ok(h.shown(f)?.text.startsWith(text), `"${text}", said ${JSON.stringify(f.said.slice(-2))}`);
  return f.tick;
}

test("Arrav beaten, Elias holds the Mahjarrat, the player takes the heart, and both are at the oasis", async (t) => {
  const f = actor(t);
  await click(f, DOORS);
  until(f, "the vault's copy", () => area(f), 6);
  assert.deepEqual(where(f), [3634, 4583]);
  assert.equal(varbit(f, VARBIT.CUTSCENE), 1);
  assert.deepEqual(source(f, inScene(f, 14131).getLocation()), [3631, 4582], "Arrav, hurt");
  await upTo(f, "What are you playing at?");
  assert.equal(inScene(f, 12611), undefined);
  await upTo(f, "You!");
  assert.deepEqual(source(f, inScene(f, 12611).getLocation()), [3630, 4581], "Elias is in");
  await upTo(f, f.player.getUsername().slice(0, 5));
  assert.match(h.shown(f).text, /Grab the heart, quickly!/);
  assert.equal(h.stage(f), 54);
  await h.continueLine(f);
  const from = f.tick;
  const pedestal = (id) => Boolean(h.core.MapObjects.get(id, area(f).sourceTile(3638, 4582, 0), area(f)));
  assert.deepEqual([pedestal(55777), pedestal(50540)], [true, false]);
  until(f, "the heart", () => pedestal(50540));
  assert.ok(f.animations.some(({ id }) => id === 9401), "taken from the pedestal");
  assert.deepEqual(where(f), [3637, 4583]);
  const rescued = until(f, "the rescue", () => h.stage(f) === 56);
  assert.equal(rescued - from, 19, "20 ticks after his line is continued");
  assert.equal(varbit(f, VARBIT.COA), 58);
  until(f, "the oasis", () => !area(f), 5);
  assert.deepEqual(where(f), LANDING);
  assert.equal(varbit(f, VARBIT.CUTSCENE), 0);
  assert.equal(varbit(f, VARBIT.ELIAS_VIS), 5);
  says(f, "That was a close one!");
  assert.equal(complete(f), false);
});

test("the player is healed and cured at the oasis", async (t) => {
  const f = actor(t);
  f.player.getSkillManager().setMaxLevels(h.core.Skill.HITPOINTS, 70);
  f.player.setHitpoints(12);
  h.core.CombatFactory.poisonEntity(f.player, 6, 2);
  assert.equal(f.player.isVenomed(), true);
  await click(f, DOORS);
  await upTo(f, "That was a close one!");
  assert.deepEqual([f.player.getHitpoints(), f.player.isVenomed()], [70, false]);
});

test("Elias departs in the dark, and the quest is complete", async (t) => {
  const f = actor(t, { stage: 56, at: LANDING });
  const xp = mining(f);
  await h.talk(f, oasisElias());
  assert.equal(h.shown(f)?.text, "That was a close one!", "he goes on from the first line after the teleport");
  await upTo(f, "Stay safe out there");
  assert.equal(varbit(f, VARBIT.ELIAS_VIS), 5);
  await h.continueLine(f);
  const from = f.tick;
  const gone = until(f, "Elias to go", () => varbit(f, VARBIT.ELIAS_VIS) === 7, 8);
  const done = until(f, "the reward", () => complete(f), 8);
  assert.deepEqual([gone - from, done - gone], [2, 3]);
  assert.deepEqual([varbit(f, VARBIT.COA), mining(f) - xp], [60, 40000]);
  h.ticks(f, 8);
  assert.equal(varbit(f, VARBIT.ELIAS_VIS), 7);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("whoever leaves after the rescue finishes the quest with Elias at the oasis", async (t) => {
  const leave = {
    "walking away": async (f) => { await h.dispatch(f, { type: "move", worldX: 3503, worldY: 3034, modifierFlags: 0 }); h.ticks(f, 6); },
    "logging out": async (f) => assert.deepEqual(relog(f), [...LANDING, 0]),
  };
  for (const [how, go] of Object.entries(leave)) {
    const f = actor(t);
    const xp = mining(f);
    await click(f, DOORS);
    await upTo(f, "That was a close one!");
    await go(f);
    assert.equal(h.shown(f), null, `${how} closes the chat`);
    assert.deepEqual([h.stage(f), complete(f), mining(f) - xp], [56, false, 0], how);
    assert.equal(varbit(f, VARBIT.ELIAS_VIS), 5, `${how}: Elias stands at the oasis`);
    await h.talk(f, oasisElias());
    assert.equal(h.shown(f)?.text, "That was a close one!");
    const said = await h.converse(f, async () => {});
    assert.ok(said.some((line) => line.includes("Until we meet again.")), JSON.stringify(said.slice(-3)));
    until(f, `${how}: the reward`, () => complete(f), 10);
    assert.deepEqual([mining(f) - xp, varbit(f, VARBIT.ELIAS_VIS)], [40000, 7], how);
  }
});

test("a logout before the heart is taken comes back to the kitchen and to Elias at the doors, after it to the oasis", async (t) => {
  const f = actor(t);
  await click(f, DOORS);
  await upTo(f, "What are you playing at?");
  assert.deepEqual(relog(f), Heart.EXIT);
  assert.equal(h.stage(f), 54);
  h.ticks(f, 6);
  assert.equal(h.shown(f), null);
  f.player.moveTo(new h.core.Location(3610, 4582, 0));
  h.tick(f);
  await click(f, DOORS);
  await upTo(f, f.player.getUsername().slice(0, 5));
  await h.continueLine(f);
  until(f, "the rescue", () => h.stage(f) === 56);
  assert.ok(area(f), "still in the vault, in the dark");
  assert.deepEqual(relog(f), [...LANDING, 0]);
  h.ticks(f, 6);
  assert.deepEqual([h.stage(f), f.player.getMovementQueue().isMovementBlocked()], [56, false]);
});

test("the vault's doors open as usual before Zemouregal comes, and once the quest is done", async (t) => {
  for (const stage of [48, 50, 56, 58]) {
    const f = actor(t, { stage });
    await click(f, DOORS);
    h.ticks(f, 6);
    assert.deepEqual([area(f) ?? null, h.stage(f), f.player.getInterfaceId?.() === 903], [null, stage, false], `stage ${stage}`);
  }
  const f = actor(t, { stage: 58 });
  await click(f, PEDESTAL);
  h.ticks(f, 4);
  assert.equal(area(f) ?? null, null);
});
