// Run after `yarn build`: node --test tests/cox-douse-sounds.test.cjs
// Douse on the Great Olm's flame is heard as the spell it plays: its cast sound at once for the raider alone, and its
// impact beside the flame's hiss (1876) 60 cycles later for everyone in the chamber (rsprox.net 3389, 3282, 3285 and
// 820; another raider's douse in 820, ticks 6427, 6729 and 9095). Water Surge is heard as Water Wave there
// (rsprox 239/930012). Every plugin loaded, a real fire wall, and the click sent as a packet.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const { AccuracyFormulasDpsCalc } = require("../dist/game/content/combat/formula/AccuracyFormulasDpsCalc");

const OLM_FIRE = 7558, WATER_GOURD = 20801, HISS = 1876, GOBLIN = 655;
let core;

before(async () => {
  await h.setup([[1234, 3566]]);
  core = h.core;
});
after(() => h.teardown());

/** World.process's order, with the NPC queues the fire wall's flames come and go through. */
function ticks(f, count) {
  for (let i = 0; i < count; i++) {
    for (const npc of core.World.getAddNPCQueue().splice(0)) core.World.getNpcs().add(npc);
    h.tick(f);
    for (const npc of core.World.getRemoveNPCQueue().splice(0)) core.World.getNpcs().remove(npc);
  }
}

/** Every sound a player is sent from now on: their own (synths) and those played at a tile (areas). */
function listen(player) {
  const sender = player.getPacketSender();
  const heard = { synths: [], areas: [] };
  const { sendSoundEffect, sendAreaSound } = sender;
  sender.sendSoundEffect = function (id, loops, delay, ...rest) {
    heard.synths.push({ id, delay });
    return sendSoundEffect.call(this, id, loops, delay, ...rest);
  };
  sender.sendAreaSound = function (id, x, y, z, loops, delay, range, ...rest) {
    heard.areas.push({ id, at: [x, y, z], loops, delay, range });
    return sendAreaSound.call(this, id, x, y, z, loops, delay, range, ...rest);
  };
  return heard;
}

/** A raider in the Great Olm's chamber between two real walls of fire, the flame beside them, and another raider near. */
function trapped(t) {
  const Raid = require("../plugins/minigames/cox/RaidState.ChambersOfXeric");
  const Parties = require("../plugins/minigames/cox/Parties.ChambersOfXeric");
  const f = h.actor(t, { at: [1234, 3566, 0], done: ["dream_mentor"] });
  const { player } = f;
  player.getSkillManager().setMaxLevels(core.Skill.MAGIC, 99, false).setCurrentLevels(core.Skill.MAGIC, 99, false);
  const party = new Parties.Party(player, { key: player.getUsername() });
  const raid = new Raid.Raid(party);
  party.raid = raid;
  raid.build();
  raid.players.add(player);
  player.setAttribute(Raid.ATTR_RAID, raid);
  raid.map.enter(player);
  raid.start();
  t.after(() => raid.destroy());
  player.moveTo(raid.map.olmTile(3230, 5740));
  player.needsPlacement = false;
  const other = h.actor(t, { at: [1234, 3566, 0], done: [] }).player;
  raid.players.add(other);
  other.setAttribute(Raid.ATTR_RAID, raid);
  raid.map.enter(other);
  other.moveTo(raid.map.olmTile(3232, 5740));
  other.needsPlacement = false;
  ticks(f, 2);
  raid.olmRoom.fireWall();
  ticks(f, 5);
  const at = player.getLocation();
  f.flame = [...core.World.getNpcs()].find((npc) => npc?.getId() === OLM_FIRE && npc.isRegistered()
    && npc.getLocation().getX() === at.getX() - 1 && npc.getLocation().getY() === at.getY() + 1);
  assert.ok(f.flame, "the wall stands");
  f.caster = listen(player);
  f.bystander = listen(other);
  return f;
}

const DOUSED = "You douse the flame.";
const REFUSED = "The magical fire doesn't seem likely to be affected by anything you're carrying.";

async function douse(f, message = DOUSED) {
  const from = f.messages.length;
  await f.connection.dispatch([{ type: "npc_option", index: f.flame.getIndex(), clickType: 1 }]);
  ticks(f, 1);
  assert.deepEqual(f.messages.slice(from).map(({ text }) => text).filter((text) => /douse|fire/.test(text)), [message]);
}

/** The cast sounds reach the raider alone and at once; those at the flame reach both raiders, and no other tile has any. */
function assertHeard(f, casts, atFlame) {
  const tile = f.flame.getLocation();
  const at = [tile.getX(), tile.getY(), tile.getZ()];
  const areas = atFlame.map((id) => ({ id, at, loops: 1, delay: 60, range: 10 }));
  assert.deepEqual(f.caster, { synths: casts.map((id) => ({ id, delay: 0 })), areas }, "the raider who douses");
  assert.deepEqual(f.bystander, { synths: [], areas }, "the other raider");
}

for (const [name, book, cast, impact] of [
  ["Water Strike", "NORMAL", 211, 212], // 3282 tick 7286
  ["Ice Rush", "ANCIENT", 171, 173], // 3389 tick 5024
  ["Ice Blitz", "ANCIENT", 171, 169], // 3285 ticks 16864 and 16942
  ["Water Surge", "NORMAL", 213, 214], // Water Wave's, not its own: rsprox 239/930012 tick 3131, a normal world
]) {
  test(`dousing with ${name} plays its cast sound to the raider, and its impact beside the hiss to all`, async (t) => {
    const f = trapped(t);
    f.player.setSpellbook(core.MagicSpellbook[book]);
    const spell = core.CombatSpells.getCombatSpellByName(name);
    for (const rune of spell.itemsRequired(f.player)) f.player.getInventory().add(rune.clone(), false);
    await douse(f);
    assertHeard(f, [cast], [HISS, impact]);
  });
}

test("dousing with Humidify plays its sound to the raider, and only the hiss at the flame", async (t) => {
  const f = trapped(t); // 820 ticks 6345, 6426, 8794 and 9093
  f.player.setSpellbook(core.MagicSpellbook.LUNAR);
  for (const [id, amount] of [[9075, 1], [555, 3], [554, 1]]) f.player.getInventory().add(new core.Item(id, amount), false);
  await douse(f);
  assertHeard(f, [3614], [HISS]);
});

test("dousing with a water gourd has only the hiss", async (t) => {
  const f = trapped(t);
  f.player.getInventory().add(new core.Item(WATER_GOURD, 1), false);
  await douse(f);
  assertHeard(f, [], [HISS]);
});

test("Douse with nothing to douse with plays no sound", async (t) => {
  const f = trapped(t);
  await douse(f, REFUSED);
  assertHeard(f, [], []);
});

// Only the flame takes Water Wave's sounds: cast at an NPC, Water Surge keeps its own (rsprox 226/01698, 228/02283).
test("Water Surge cast in combat keeps its own sounds", async (t) => {
  t.mock.method(AccuracyFormulasDpsCalc, "rollAccuracy", () => true); // the dice only: a splash has another sound
  const f = h.actor(t, { at: [1234, 3566, 0], done: [] });
  f.player.getSkillManager().setMaxLevels(core.Skill.MAGIC, 99, false).setCurrentLevels(core.Skill.MAGIC, 99, false);
  const npc = h.spawn(f, GOBLIN, [1236, 3566, 0]);
  const spell = core.CombatSpells.getCombatSpellByName("Water Surge");
  const widget = core.CacheDefinitions.getSpellByName("Water Surge");
  for (const rune of spell.itemsRequired(f.player)) f.player.getInventory().add(rune.clone(), false);
  h.ticks(f, 2); // a player who has just arrived casts nothing yet
  const heard = listen(f.player);
  await f.connection.dispatch([{ type: "spell_on_npc", targetIndex: npc.getIndex(), spellWidget: widget.widgetId, spellChild: -1, spellItemId: widget.itemId }]);
  for (let i = 0; i < 3; i++) {
    h.tick(f);
    f.player.getCombat().preMovementProcess();
    f.player.getCombat().postMovementProcess();
  }
  const tile = npc.getLocation();
  assert.deepEqual(heard.synths.map(({ id }) => id), [4030], "its cast sound to the caster");
  assert.deepEqual(heard.areas.map(({ id, at }) => ({ id, at })), [{ id: 4029, at: [tile.getX(), tile.getY(), tile.getZ()] }], "its impact at the target");
});
