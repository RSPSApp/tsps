// Run after `yarn build`: node --test tests/cox-douse-sounds.test.cjs
// Douse on the Great Olm's flame is heard as the spell it plays: its cast sound for the raider, and its impact beside
// the flame's hiss (1876) 60 cycles later (rsprox.net 3389, 3282, 3285 and 820). Every plugin loaded, a real fire
// wall, and the click sent as a packet.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const OLM_FIRE = 7558, WATER_GOURD = 20801, HISS = 1876;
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

/** A raider in the Great Olm's chamber between two real walls of fire, and the flame beside them. */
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
  ticks(f, 2);
  raid.olmRoom.fireWall();
  ticks(f, 5);
  const at = player.getLocation();
  f.flame = [...core.World.getNpcs()].find((npc) => npc?.getId() === OLM_FIRE && npc.isRegistered()
    && npc.getLocation().getX() === at.getX() - 1 && npc.getLocation().getY() === at.getY() + 1);
  assert.ok(f.flame, "the wall stands");
  const sender = player.getPacketSender();
  f.synths = [];
  f.areas = [];
  const { sendSoundEffect, sendAreaSound } = sender;
  sender.sendSoundEffect = function (id, ...rest) { f.synths.push(id); return sendSoundEffect.call(this, id, ...rest); };
  sender.sendAreaSound = function (id, x, y, z, loops, delay, range) {
    const tile = f.flame.getLocation();
    if (x === tile.getX() && y === tile.getY()) f.areas.push({ id, delay, range });
    return sendAreaSound.call(this, id, x, y, z, loops, delay, range);
  };
  return f;
}

async function douse(f) {
  const from = f.messages.length;
  await f.connection.dispatch([{ type: "npc_option", index: f.flame.getIndex(), clickType: 1 }]);
  ticks(f, 1);
  assert.deepEqual(f.messages.slice(from).map(({ text }) => text).filter((text) => /douse|fire/.test(text)), ["You douse the flame."]);
}

const hiss = { id: HISS, delay: 60, range: 10 };

for (const [name, book, cast, impact] of [
  ["Water Strike", "NORMAL", 211, 212], // 3282 tick 7286
  ["Ice Rush", "ANCIENT", 171, 173], // 3389 tick 5024
  ["Ice Blitz", "ANCIENT", 171, 169], // 3285 ticks 16864 and 16942
]) {
  test(`dousing with ${name} plays its cast and impact sounds beside the hiss`, async (t) => {
    const f = trapped(t);
    f.player.setSpellbook(core.MagicSpellbook[book]);
    const spell = core.CombatSpells.getCombatSpellByName(name);
    for (const rune of spell.itemsRequired(f.player)) f.player.getInventory().add(rune.clone(), false);
    await douse(f);
    assert.deepEqual(f.synths, [cast]);
    assert.deepEqual(f.areas, [hiss, { id: impact, delay: 60, range: 10 }]);
  });
}

test("dousing with Humidify plays its sound to the raider, and only the hiss at the flame", async (t) => {
  const f = trapped(t); // 820 ticks 6345, 6426, 8794 and 9093
  f.player.setSpellbook(core.MagicSpellbook.LUNAR);
  for (const [id, amount] of [[9075, 1], [555, 3], [554, 1]]) f.player.getInventory().add(new core.Item(id, amount), false);
  await douse(f);
  assert.deepEqual(f.synths, [3614]);
  assert.deepEqual(f.areas, [hiss]);
});

test("dousing with a water gourd has only the hiss", async (t) => {
  const f = trapped(t);
  f.player.getInventory().add(new core.Item(WATER_GOURD, 1), false);
  await douse(f);
  assert.deepEqual(f.synths, []);
  assert.deepEqual(f.areas, [hiss]);
});
