// Run after `yarn build`: node --test tests/vyrewatch-sentinels-aggression.test.cjs
// Darkmeyer's Vyrewatch Sentinels and the vyre noble disguise (Wiki: Vyrewatch Sentinel, Garlic cocktail).
// Real plugins, cache, map and player; a sentinel registered in the world, and the real aggression pass.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { NpcAggression } = require("../dist/game/entity/impl/npc/NpcAggression");

const AT = [3597, 3331], SENTINEL = 9756; // a production spawn
let core, itemId;

before(async () => {
  await h.setup([AT], { definitions: true });
  core = h.core;
  h.key = "sins_of_the_father";
  const ids = new Map();
  for (let id = 0; id < 40000; id++) {
    const name = core.ItemDefinition.forId(id)?.getName?.();
    if (name && !ids.has(name)) ids.set(name, id);
  }
  itemId = (name) => ids.get(name) ?? assert.fail(`no item ${name}`);
});
after(() => h.teardown());

const wear = (f, slot, name) => f.player.getEquipment().setItem(core.Equipment[slot], new core.Item(itemId(name), 1));
const NOBLE = { BODY_SLOT: "Vyre noble top", LEG_SLOT: "Vyre noble legs", FEET_SLOT: "Vyre noble shoes" };

/** Whether a sentinel two tiles off goes for the player. */
function hunted(t, { worn = {}, items = [], done = [], tolerant = false } = {}) {
  const f = h.actor(t, { stage: 0, at: [AT[0] + 2, AT[1], 0], items, done });
  for (const skill of core.Skill.values()) f.player.getSkillManager().setMaxLevel(skill, 99).setCurrentLevel(skill, 99);
  for (const [slot, name] of Object.entries(worn)) wear(f, slot, name);
  if (tolerant) f.player.getAggressionTolerance().finished = () => true;
  f.player.setRegistered(true);
  f.player.setNeedsPlacement(false);
  const npc = h.spawn(f, SENTINEL, [...AT, 0]);
  npc.setRegistered(true);
  npc.setNeedsPlacement(false);
  NpcAggression.runAggression(f.player, [npc]);
  const target = npc.getCombat().getTarget();
  npc.getCombat().reset();
  core.World.getNpcs().remove(npc);
  return target === f.player;
}

test("before The Blood Moon Rises the full vyre noble outfit keeps the sentinels off", (t) => {
  assert.equal(hunted(t), true, "undisguised");
  assert.equal(hunted(t, { worn: NOBLE }), false, "disguised");
  for (const slot of Object.keys(NOBLE)) {
    assert.equal(hunted(t, { worn: { ...NOBLE, [slot]: `${NOBLE[slot]} (unscented)` } }), true, `${slot} unscented`);
  }
  const { FEET_SLOT, ...twoPieces } = NOBLE;
  assert.equal(hunted(t, { worn: twoPieces }), true, "two pieces");
});

test("they never grow tolerant of an undisguised player", (t) => {
  assert.equal(hunted(t, { tolerant: true }), true);
  assert.equal(hunted(t, { tolerant: true, worn: NOBLE }), false);
});

test("after it they leave everyone alone but a player with a garlic cocktail", (t) => {
  const done = ["the_blood_moon_rises"], cocktail = core.ItemIdentifiers.GARLIC_COCKTAIL;
  assert.equal(hunted(t, { done }), false);
  assert.equal(hunted(t, { done, tolerant: true }), false);
  assert.equal(hunted(t, { done, items: [cocktail] }), true);
  assert.equal(hunted(t, { done, items: [cocktail], worn: NOBLE }), true);
  assert.equal(hunted(t, { items: [cocktail], worn: NOBLE }), false, "before the quest the cocktail changes nothing");
});