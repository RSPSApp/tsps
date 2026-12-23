// Run after `yarn build`: node --test tests/telekinetic-grab-pickup-rules.test.cjs
// Telekinetic Grab asks the same question of content as taking an item by hand (api.onGroundItemPickup): what refuses the
// item says so at the cast, before any runes go (live: rsprox 231/00395 t23413, 232/03199 t9303, 233/00465 t9845); what
// counts it counts it as it arrives, in the inventory. Every plugin, the spell clicked as a client message, World ticks.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const Boss = require("./helpers/boss-world.cjs");

const REFUSED = "I can't use Telekinetic Grab on this object.";
const HERE = [3220, 3430, 0], THERE = [3223, 3430];
let core, I, questNamed, spell;

before(async () => {
  ({ core } = await Boss.start([HERE, [2935, 3460], [2895, 3563]]));
  I = core.ItemIdentifiers;
  spell = core.CacheDefinitions.getSpellByName("Telekinetic Grab");
  ({ questNamed } = require("../plugins/quests/QuestRuntime"));
});
after(() => Boss.stop());

/** A level 99 with runes for ten casts, and `id` lying on `at` for them. */
function caster(t, id, at = THERE, from = HERE, amount = 1) {
  const p = Boss.player(t, from);
  p.getInventory().adds(I.LAW_RUNE, 10);
  p.getInventory().adds(I.AIR_RUNE, 10);
  const ground = core.ItemOnGroundManager.registerLocation(p, new core.Item(id, amount), new core.Location(...at, from[2]));
  t.after(() => { if (core.World.getItems().includes(ground)) core.ItemOnGroundManager.deregister(ground); });
  return { p, ground, id, at };
}

async function cast({ p, id, at }) {
  p.messages.length = 0;
  const [x, y] = at;
  p.getClickDelay().elapsedTime = () => true;
  const xp = p.getSkillManager().getExperience(core.Skill.MAGIC);
  await Boss.send(p, { type: "spell_on_ground", spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId, groundItemId: id, x, y });
  Boss.tick(6);
  return {
    runes: 10 - p.getInventory().getAmount(I.LAW_RUNE),
    xp: p.getSkillManager().getExperience(core.Skill.MAGIC) > xp,
  };
}
const lies = ({ ground }) => core.World.getItems().includes(ground) && !ground.isPendingRemoval();
const held = ({ p, id }) => p.getInventory().getAmount(id);
const quest = (name) => questNamed(name);

test("an item no rule speaks of comes to the inventory for one cast's runes", async (t) => {
  const it = caster(t, I.BONES);
  assert.deepEqual(await cast(it), { runes: 1, xp: true });
  assert.equal(held(it), 1);
  assert.equal(lies(it), false);
});

test("the brooch counts for The Lost Tribe as it arrives", async (t) => {
  const it = caster(t, I.BROOCH);
  quest("The Lost Tribe").setStage(it.p, 4);
  await cast(it);
  assert.equal(held(it), 1);
  assert.equal(quest("The Lost Tribe").getStage(it.p), 5);
});

test("a full inventory at the landing leaves the item, and the quest where it was", async (t) => {
  const it = caster(t, I.BROOCH);
  quest("The Lost Tribe").setStage(it.p, 4);
  await Boss.send(it.p, { type: "spell_on_ground", spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId, groundItemId: it.id, x: THERE[0], y: THERE[1] });
  Boss.tick(1);
  it.p.getInventory().adds(I.BUCKET, 28);
  Boss.tick(5);
  assert.equal(held(it), 0);
  assert.equal(lies(it), true);
  assert.equal(quest("The Lost Tribe").getStage(it.p), 4);
});

test("a refusal comes at the cast, once, and costs nothing", async (t) => {
  for (const [name, id, ready, line] of [
    ["a second Holy Grail", I.HOLY_GRAIL, (p) => { p.getInventory().adds(I.HOLY_GRAIL, 1); }, null],
    ["a Clock Tower cog outside the quest", I.RED_COG, () => {}, /Clock|Brother Kojo|already completed/],
    ["a second set of The Giant Dwarf's clothes", I.EXQUISITE_CLOTHES, (p) => { p.getInventory().adds(I.EXQUISITE_CLOTHES, 1); }, null],
    ["the corpse while the Kendal lives", I.CORPSE_OF_WOMAN, () => {}, null],
    ["an 18lb shot", I._18LB_SHOT, () => {}, REFUSED],
    ["the Freaky Forester's pheasant", I.RAW_PHEASANT_3, () => {}, REFUSED],
    ["a dragon token", I.DRAGON_TOKEN, () => {}, REFUSED],
  ]) {
    assert.ok(id > 0, name);
    const it = caster(t, id);
    ready(it.p);
    const before = held(it);
    assert.deepEqual(await cast(it), { runes: 0, xp: false }, name);
    assert.equal(held(it), before, name);
    assert.equal(lies(it), true, name);
    if (typeof line === "string") assert.deepEqual(it.p.messages, [line], name);
    else if (line) assert.equal(it.p.messages.filter((said) => line.test(said)).length, 1, name);
  }
});

test("the ball in the witch's shed is out of the spell's reach, whatever the quest's stage", async (t) => {
  const it = caster(t, I.BALL, [2935, 3460], [2934, 3462, 0]);
  quest("Witch's House").setStage(it.p, 0);
  assert.deepEqual(await cast(it), { runes: 0, xp: false });
  assert.deepEqual(it.p.messages, ["I can't reach that!"]);
  assert.equal(held(it), 0);
});

test("a ball taken off a Death Plateau mechanism leaves that mechanism empty", async (t) => {
  const placed = [2894, 3562], attribute = "death-plateau:stone-balls";
  const it = caster(t, I.STONE_BALL, placed, [2897, 3563, 0]);
  it.p.setAttribute(attribute, { [placed.join(",")]: I.STONE_BALL });
  assert.deepEqual(await cast(it), { runes: 1, xp: true });
  assert.equal(held(it), 1);
  assert.equal(lies(it), false);
  assert.deepEqual(it.p.getAttribute(attribute), {});
});

test("what only a hand is refused, the spell brings", async (t) => {
  for (const id of [I.PICKLED_BRAIN, I.DWARVEN_ROCK_CAKE]) {
    assert.ok(id > 0);
    const it = caster(t, id);
    await cast(it);
    assert.equal(held(it), 1);
    assert.equal(lies(it), false);
  }
});

test("an untrimmed cape stays untrimmed, and a gem goes past an open gem bag into the inventory", async (t) => {
  const cape = caster(t, I.ATTACK_CAPE);
  await cast(cape);
  assert.equal(held(cape), 1);

  const gem = caster(t, I.UNCUT_SAPPHIRE);
  gem.p.getInventory().adds(I.OPEN_GEM_BAG, 1);
  await cast(gem);
  assert.equal(held(gem), 1);
});

test("the spell says it is the spell, and only handlers that ask for it hear of the cast", async (t) => {
  const seen = [];
  const api = core.PluginManager.createApi("telegrab-rules-test");
  let id = I.COINS;
  api.onGroundItemPickup((event) => { if (event.groundItemId === id) seen.push(["pickup", event.source, event.casting]); });
  api.onGroundItemPickup((event) => { if (event.groundItemId === id) seen.push(["at the cast too", event.source, event.casting]); }, { atCast: true });
  await cast(caster(t, id, THERE, HERE, 25));
  assert.deepEqual(seen, [
    ["at the cast too", "telegrab", true], ["pickup", "telegrab", false], ["at the cast too", "telegrab", false],
  ]);
  id = -1;
});
