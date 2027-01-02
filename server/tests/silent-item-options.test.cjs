// Run after `yarn build`: node --test tests/silent-item-options.test.cjs
// Inventory options that did nothing (issue #783), clicked through the real packets with every plugin loaded:
// Braindeath 'rum', the monkey dentures and the enchanted bar, Diango's claws and the Target teleport tablet.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const world = require("./helpers/boss-world.cjs");
const TargetTeleport = require("../plugins/minigames/bountyhunter/TargetTeleport.BountyHunter");

const LUMBRIDGE = [3222, 3218, 0];
const CRATER = [3348, 4008, 0];
let core, I, S;
before(async () => {
  ({ core } = await world.start([LUMBRIDGE, CRATER], { questsDone: false }));
  I = core.ItemIdentifiers;
  S = core.Skill;
});
after(() => world.stop());

/** A player with one of the item; `seen` fills with the animations and sounds they make. */
function holder(t, itemId, at = LUMBRIDGE, amount = 1) {
  const it = world.player(t, at);
  it.getInventory().adds(itemId, amount);
  world.tick(1);
  it.seen = { animations: [], sounds: [] };
  const animate = it.performAnimation.bind(it);
  it.performAnimation = (animation) => { it.seen.animations.push(animation.getId()); return animate(animation); };
  t.mock.method(core.Sounds, "sendSound", (player, sound) => { if (player === it) it.seen.sounds.push(sound.getId()); });
  t.mock.method(core.Sounds, "playAreaSoundAt", (player, sound) => { if (player === it) it.seen.sounds.push(sound.getId()); });
  return it;
}
const level = (it, skill) => it.getSkillManager().getCurrentLevel(S[skill]);

test("Braindeath 'rum' heals 14, moves nine skills and crunches (Wiki)", async (t) => {
  const it = holder(t, I.BRAINDEATH_RUM);
  it.getSkillManager().setCurrentLevel(S.HITPOINTS, 50, false);
  const before = Object.fromEntries(["DEFENCE", "ATTACK", "PRAYER", "RANGED", "MAGIC", "AGILITY", "HERBLORE", "STRENGTH", "MINING"].map((skill) => {
    it.getSkillManager().setMaxLevels(S[skill], 80, false).setCurrentLevel(S[skill], 80, false);
    return [skill, 80];
  }));
  await world.clickItem(it, I.BRAINDEATH_RUM, "Drink");
  world.tick(1);
  assert.equal(level(it, "HITPOINTS"), 64);
  const changed = Object.fromEntries(Object.keys(before).map((skill) => [skill, level(it, skill) - 80]));
  assert.deepEqual(changed, { DEFENCE: -8, ATTACK: -5, PRAYER: -5, RANGED: -5, MAGIC: -5, AGILITY: -10, HERBLORE: -5, STRENGTH: 3, MINING: 1 });
  assert.ok(it.messages.includes("With a sense of impending doom you drink the 'rum'. You try very hard not to die."), it.messages.join("|"));
  assert.ok(it.seen.sounds.includes(core.Sound.FOOD_EAT.getId()) && !it.seen.sounds.includes(core.Sound.DRINK.getId()));
  assert.equal(it.getInventory().contains(I.BRAINDEATH_RUM), false);
});

for (const [item, speaker, lines] of [
  ["MONKEY_DENTURES", "The monkey dentures say", ["Floss me! Floss me!", "Help - I need toothpaste!"]],
  ["ENCHANTED_BAR", "The enchanted gold bar says", ["Argh! Get me out of here!", "I'm stuck in this horrible gold bar!"]],
]) test(`${item}: Listen is understood only with the M'speak amulet worn`, async (t) => {
  const it = holder(t, I[item]);
  const hear = async () => {
    await world.clickItem(it, I[item], "Listen");
    world.tick(1);
    const text = it.getDialogueManager().getCurrent().getText();
    const said = text.match(/^(.*): <col=000080>(.*)<\/col>$/);
    assert.ok(said, text);
    assert.equal(said[1], speaker);
    it.closeInterruptibleInterfaces();
    return said[2];
  };
  for (let i = 0; i < 10; i++) {
    const babble = await hear();
    assert.match(babble, /^(?:(?:Ah Ah!|Ah Uh Ah!|Ah!|Ook Ah Ook!|Ook Ah Uh!|Ook Ook!|Ook!|Ook\.)(?: |$))+$/);
    const words = babble.split(" ").length;
    assert.ok(words >= 8 && words <= 10, babble);
  }
  it.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(I.MSPEAK_AMULET, 1));
  const heard = new Set();
  for (let i = 0; i < 40; i++) heard.add(await hear());
  assert.deepEqual([...heard].sort(), lines.map((line) => `'${line}'`).sort());
});

test("Diango's claws: Emote as recorded (rsprox.net 3200), in combat too, and not in the Wilderness", async (t) => {
  const it = holder(t, I.DIANGOS_CLAWS);
  const played = [], areaSounds = t.mock.method(core.Sounds, "playAreaSoundAt", () => {});
  const animate = it.performAnimation.bind(it), show = it.performGraphic.bind(it);
  it.performAnimation = (animation) => { played.push(["animation", animation.getId(), animation.getDelay()]); return animate(animation); };
  it.performGraphic = (graphic) => { played.push(["graphic", graphic.getId(), graphic.getDelay()]); return show(graphic); };
  const click = async () => {
    played.length = it.seen.sounds.length = 0;
    await world.clickItem(it, I.DIANGOS_CLAWS, "Emote");
    world.tick(1);
    return played.length > 0;
  };
  assert.ok(await click());
  assert.deepEqual(played, [["animation", 5283, 10], ["graphic", 1171, 10]]);
  assert.deepEqual(it.seen.sounds, [4138, 4140, 4141, 4141]);
  assert.equal(areaSounds.mock.callCount(), 0);
  const lines = it.messages.length;
  assert.deepEqual([await click(), await click(), await click()], [false, false, true], "t5492, t5493, t5494");
  assert.equal(it.messages.length, lines, "and no line for the clicks ignored");

  world.tick(3);
  t.mock.method(core.CombatFactory, "inCombat", () => true);
  assert.ok(await click(), "played while a guard hits the player (t5610-5623)");
  t.mock.method(core.CombatFactory, "inCombat", () => false);
  it.moveTo(new core.Location(3100, 3600, 0));
  world.tick(3);
  assert.equal(await click(), false);
  assert.equal(it.messages.at(-1), "You cannot do this right now.");
});

test("Target teleport: Break keeps the spell's rules, and takes one tablet, no runes and no xp", async (t) => {
  const { UNLOCKED_ATTRIBUTE, usesOf } = TargetTeleport._test;
  const it = holder(t, I.TARGET_TELEPORT, CRATER, 3);
  const prey = world.player(t, LUMBRIDGE);
  const held = () => it.getInventory().getAmount(I.TARGET_TELEPORT);
  const snap = async (said) => {
    const from = it.getLocation().clone();
    await world.clickItem(it, I.TARGET_TELEPORT, "Break");
    world.tick(6);
    assert.ok(it.getLocation().equals(from), "stays");
    assert.equal(held(), 3);
    assert.match(it.messages.at(-1), said);
  };
  await snap(/have not unlocked this spell/);
  it.setAttribute(UNLOCKED_ATTRIBUTE, true);
  await snap(/don't have a target/);
  // The crater pairs the two itself.
  prey.moveTo(new core.Location(CRATER[0] + 20, CRATER[1], 0));
  assert.ok(world.until(() => it.messages.some((line) => /assigned a target/.test(line)), 100), "paired");
  it.getSkillManager().setCurrentLevel(S.MAGIC, 84, false);
  await snap(/Magic level of 85/);
  it.getSkillManager().setCurrentLevel(S.MAGIC, 99, false);
  const xp = it.getSkillManager().getExperience(S.MAGIC);
  const from = it.getLocation().clone();
  it.getPacketSender().sendVarbit(236, 0); // the spell's warning off
  await world.clickItem(it, I.TARGET_TELEPORT, "Break");
  assert.ok(world.until(() => !it.getLocation().equals(from), 10), it.messages.at(-1));
  assert.ok(it.getLocation().getDistance(prey.getLocation()) <= 12);
  assert.equal(held(), 2);
  assert.equal(usesOf(it, prey), 1);
  assert.equal(it.getSkillManager().getExperience(S.MAGIC), xp);
});
