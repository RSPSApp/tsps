// Run after `yarn build`: node --test tests/gaps19-blood-moon-rises.test.cjs
//
// The Blood Moon Rises parity gaps from the named captures (Blood_moon_rises_p1/p2, revision 241):
// the castle Sanguidae's bleed, the hideout anvil's flail refusal, the stakes spam line, and the
// myq6_sarius_guile_vis (15466) / myq6_ivan_mentioned_pickaxe (15486) varbits. Real quest plugin,
// player, cache and map: every click and hit is real dispatch; no client ran.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "the_blood_moon_rises";
const STAGE = { STARTED: 10, SLEPE: 30, CASTLE: 40, PREPARATIONS: 60 };
const PREP_ITEMS = ["BLISTERWOOD_SICKLE_E_", "HALLOWED_MARKS", "BLISTERWOOD_FLAIL", "HAMMER"];
const REFUSAL = "To create an upgraded flail, you'll need a blisterwood flail, an enhanced blisterwood sickle, some hallowed marks and a hammer.";
const START = "You have started bleeding!";
const BLEED_SPLAT = 67;
let core;

before(async () => {
  await h.setup([[3179, 7842], [3505, 9857], [2453, 7420], [3697, 3184]], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

const item = (name) => core.ItemIdentifiers[name];
const slotOf = (player, id) => player.getInventory().getItems().findIndex((entry) => entry?.getId() === id);
const varbitCalls = (f, id) => f.calls.filter((call) => call.name === "sendVarbit" && call.args[0] === id).map((call) => call.args[1]);

test("the hideout anvil without the full flail set answers with the flail mesbox, not generic smithing", async (t) => {
  const f = h.actor(t, { stage: STAGE.PREPARATIONS, at: [3178, 7842, 1], items: [item("HALLOWED_MARKS")] });
  await h.clickObject(f, 2097, [3179, 7842]);
  const line = h.shown(f);
  assert.ok(line, "the anvil click answers");
  assert.equal(line.text, REFUSAL);
});

test("the hideout anvil outside the preparations step is not the flail refusal", async (t) => {
  const f = h.actor(t, { stage: STAGE.STARTED, at: [3178, 7842, 1], items: [item("HALLOWED_MARKS")] });
  await h.clickObject(f, 2097, [3179, 7842]);
  const line = h.shown(f);
  assert.notEqual(line?.text, REFUSAL, "generic smithing still owns the click before the preparations");
});

test("the hideout anvil with the full flail set still offers the upgrade", async (t) => {
  const f = h.actor(t, { stage: STAGE.PREPARATIONS, at: [3178, 7842, 1], items: PREP_ITEMS.map(item) });
  f.player.getSkillManager().setMaxLevels(core.Skill.SMITHING, 72, false).setCurrentLevel(core.Skill.SMITHING, 72, false);
  await h.clickObject(f, 2097, [3179, 7842]);
  const line = h.shown(f);
  assert.equal(line?.who, "menu");
  assert.ok(line.title?.includes("Upgrade your flail?"), line.title);
});

test("cutting blisterwood stakes sends the recorded spam line", async (t) => {
  const f = h.actor(t, { stage: STAGE.PREPARATIONS, at: [3178, 7842, 1],
    items: [item("BLISTERWOOD_LOGS"), item("KNIFE")] });
  const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
  UseItemPacketListener.itemOnItem(f.player, slotOf(f.player, item("BLISTERWOOD_LOGS")), slotOf(f.player, item("KNIFE")));
  const spam = f.messages.filter((message) => message.type === core.ChatType.SPAM).map((message) => message.text);
  assert.deepEqual(spam, ["You carefully cut the wood into some stakes."]);
  assert.equal(f.player.getInventory().getAmount(item("BLISTERWOOD_STAKE")), 5);
  assert.equal(f.player.getInventory().getAmount(item("BLISTERWOOD_LOGS")), 0);
});

test("myq6_sarius_guile_vis is 1 through the start and 0 from the hideout search", async (t) => {
  const beforeSearch = h.actor(t, { stage: STAGE.STARTED, at: [3697, 3185, 0],
    attributes: { "the-blood-moon-rises:start-dialogue-complete": true } });
  assert.equal(varbitCalls(beforeSearch, 15466).at(-1), 1, "native stage 4: Sarius still shows");
  const afterSearch = h.actor(t, { stage: STAGE.STARTED, at: [3697, 3185, 0],
    attributes: { "quest.the_blood_moon_rises.hideout-searched": true } });
  assert.equal(varbitCalls(afterSearch, 15466).at(-1), 0, "native stage 6: Sarius no longer shows");
});

test("investigating the blockage without a pickaxe sets myq6_ivan_mentioned_pickaxe on Ivan's line", async (t) => {
  const f = h.actor(t, { stage: STAGE.SLEPE, at: [3506, 9857, 0],
    attributes: { "the-blood-moon-rises:refinery-progress": { started: true, phase: "tomb", killed: [] } } });
  const ivan = h.spawn(f, core.NpcIdentifiers.IVAN_STROM_13, [3506, 9858, 0]);
  const blockage = core.MapObjects.getObjectsAt(new core.Location(3505, 9857, 0), null).find((o) => o.getType() === 10);
  assert.ok(blockage, "the blockage is on the map");
  await h.clickObject(f, blockage.getId(), [3505, 9857]);
  const lines = await h.converse(f, () => h.continueLine(f));
  assert.ok(lines.some((line) => line === "Ivan Strom: Good job I brought one then! Just come grab it if you need it."),
    lines.join("\n"));
  assert.ok(varbitCalls(f, 15486).includes(1), "15486 set to 1");
  assert.equal(f.player.getAttribute("the-blood-moon-rises:refinery-progress")?.phase, "pickaxe");
  assert.equal(f.player.getAttribute("the-blood-moon-rises:refinery-progress")?.mentionedPickaxe, true,
    "the mention is recorded in the saved refinery progress");
  assert.ok(ivan, "Ivan was there for the line");
  // Reload: a fresh actor with the saved progress resyncs 15486 from the recorded mention.
  const reloaded = h.actor(t, { stage: STAGE.SLEPE, at: [3506, 9857, 0],
    attributes: { "the-blood-moon-rises:refinery-progress": f.player.getAttribute("the-blood-moon-rises:refinery-progress") } });
  assert.equal(varbitCalls(reloaded, 15486).at(-1), 1, "15486 stays 1 across reload on this route");
});

test("bringing a pickaxe mines through without Ivan mentioning his spare, across reload", async (t) => {
  const f = h.actor(t, { stage: STAGE.SLEPE, at: [3506, 9857, 0],
    items: [item("BRONZE_PICKAXE")],
    attributes: { "the-blood-moon-rises:refinery-progress": { started: true, phase: "tomb", killed: [] } } });
  const ivan = h.spawn(f, core.NpcIdentifiers.IVAN_STROM_13, [3506, 9858, 0]);
  const blockage = core.MapObjects.getObjectsAt(new core.Location(3505, 9857, 0), null).find((o) => o.getType() === 10);
  assert.ok(blockage, "the blockage is on the map");
  await h.clickObject(f, blockage.getId(), [3505, 9857]);
  const lines = await h.converse(f, () => h.continueLine(f), ["Yes."]);
  assert.ok(!lines.some((line) => line.includes("Good job I brought one then!")), lines.join("\n"));
  assert.equal(f.player.getAttribute("the-blood-moon-rises:refinery-progress")?.phase, "mined");
  assert.ok(!f.player.getAttribute("the-blood-moon-rises:refinery-progress")?.mentionedPickaxe,
    "no mention recorded on this route");
  assert.ok(!varbitCalls(f, 15486).includes(1), "15486 never set to 1");
  assert.ok(ivan, "Ivan was there");
  // Reload at the same mined phase: the publisher must not invent the mention from the phase.
  const reloaded = h.actor(t, { stage: STAGE.SLEPE, at: [3506, 9857, 0],
    attributes: { "the-blood-moon-rises:refinery-progress": f.player.getAttribute("the-blood-moon-rises:refinery-progress") } });
  assert.equal(varbitCalls(reloaded, 15486).at(-1), 0, "15486 stays 0 across reload on this route");
});

/** A seeded Math.random, so the sanguidae's damage rolls are the same on every run. */
function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** A sanguidae beside a standing player: when does the shared bleed start, and for how much? */
function sanguidaeFight(t, npcId, stage = STAGE.CASTLE) {
  const f = h.actor(t, { stage, at: [2453, 7420, 0] });
  const { player } = f;
  for (const skill of [core.Skill.HITPOINTS, core.Skill.PRAYER]) {
    player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  }
  player.setRegistered(true);
  player.getCombat().setAutoRetaliate?.(false);
  t.mock.method(Math, "random", seededRandom(4242));
  t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => true);
  const seen = { bleedAt: [], hits: [], bleeds: [] };
  const send = player.sendMessage.bind(player);
  t.mock.method(player, "sendMessage", (text, ...rest) => {
    if (String(text).includes(START)) seen.bleedAt.push(tick);
    return send(text, ...rest);
  });
  const add = player.addTickHit.bind(player);
  t.mock.method(player, "addTickHit", (damage) => {
    (damage.getSplatType(true) === BLEED_SPLAT ? seen.bleeds : seen.hits).push([tick, damage.getDamage()]);
    return add(damage);
  });
  const npc = core.NPC.create(npcId, new core.Location(2454, 7420, 0));
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  let tick = 0;
  npc.getCombat().attack(player);
  for (; tick < 140 && seen.bleeds.length < 3; tick++) {
    player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
    f.connection.processTurnPackets();
    core.World.process();
  }
  return seen;
}

for (const npcId of [16223, 16224, 16225, 15756]) {
  test(`sanguidae ${npcId} starts the shared bleed at 4 damage taken, biting for 2`, (t) => {
    const seen = sanguidaeFight(t, npcId);
    assert.equal(seen.bleedAt.length, 1, "the bleed starts once");
    const at = seen.bleedAt[0];
    const before = seen.hits.filter(([tick]) => tick < at).reduce((total, [, damage]) => total + damage, 0);
    const onTick = seen.hits.filter(([tick]) => tick === at).reduce((total, [, damage]) => total + damage, 0);
    assert.ok(seen.hits.some(([tick, damage]) => tick === at && damage > 0), "a sanguidae hit lands on the bleed tick");
    assert.ok(before < 4, `no bleed before 4 damage taken (had ${before})`);
    assert.ok(before + onTick >= 4, "the bleed starts when the 4th damage lands");
    assert.deepEqual(seen.bleeds.map(([, damage]) => damage), [2, 2, 2]);
    assert.deepEqual(seen.bleeds.map(([tick]) => tick - at), [6, 11, 16]);
  });
}

// The bleed is the monster's, not the quest's: the same id 16223 is the open-world Sanguidae of
// Sangvesti and the Sotfa Forest south-west of the Ruined Village (Wiki: Sanguidae locations, 15
// spawns in npc-spawns.json), and the Wiki's bleed line is on the monster page, not a quest step.
// A player who has not started the quest and takes 4 damage from one bleeds too.
test("sanguidae 16223 outside the quest castle stage starts the bleed at 4 damage taken", (t) => {
  const seen = sanguidaeFight(t, 16223, 0);
  assert.equal(seen.bleedAt.length, 1, "the bleed starts once, with no quest stage");
  assert.deepEqual(seen.bleeds.map(([, damage]) => damage), [2, 2, 2]);
});
