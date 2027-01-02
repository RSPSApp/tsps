// Run after `yarn build`: node --test tests/dwarf-cannon-risen-monsters.test.cjs
//
// A dwarf cannon beside monsters that lie disguised as scenery, or show by a quest's stage: it fires at one that has risen
// or that its owner sees, and never at the kinds the Wiki calls immune to it. Real players, spawn tiles and clicks, with every plugin loaded.
const { before, after, test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const world = require("./helpers/boss-world.cjs");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const Cannon = require("../plugins/items/dwarfcannon/Common.DwarfCannon");
const Data = require("../plugins/items/dwarfcannon/Data.DwarfCannon");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const Scoreboard = require("../plugins/bosses/moonsofperil/Scoreboard.MoonsOfPeril");
const SPAWNS = require("../data/definitions/npc-spawns.json");

let core;
let own;
before(async () => {
  ({ core } = await world.start());
  // A player may die in the Eclipse Moon's arena, which her scoreboard counts: not the one of the developer's own world.
  own = fs.mkdtempSync(path.join(os.tmpdir(), "dwarf-cannon-risen-"));
  Scoreboard._useFile(path.join(own, "scoreboard.json"));
});
after(async () => {
  await world.stop();
  fs.rmSync(own, { recursive: true, force: true });
});

/** A player whose own loaded cannon turns `apart` tiles from the row's monster, or null where one doesn't fit there. */
async function cannonBeside(t, row, apart = 4) {
  core.RegionManager.loadMapFiles(row.x, row.y, true);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
    const at = new core.Location(row.x + dx * apart, row.y + dy * apart, row.level ?? 0);
    if (core.RegionManager.blocked(at, null)) continue;
    const player = world.player(t, [3222, 3218, 0]);
    player.moveTo(at);
    for (const part of Cannon.KINDS.plain.parts) player.getInventory().adds(part, 1);
    player.getInventory().adds(core.ItemIdentifiers.STEEL_CANNONBALL, 100);
    world.tick(2);
    await world.clickItem(player, core.ItemIdentifiers.CANNON_BASE, "Set-up");
    if (!world.until(() => Cannon.cannonOf(player) && Cannon.balls(Cannon.cannonOf(player)) > 0, 15)) continue;
    const { sw } = Cannon.cannonOf(player);
    new ObjectActionPacketListener().executeAction(player, core.ObjectIdentifiers.DWARF_MULTICANNON, sw.getX(), sw.getY(), 1); // Fire
    return player;
  }
  return null;
}

/**
 * Wakes a monster of this kind beside a cannon (by picking its Fungi if `picked`) and counts the balls the cannon fires in
 * three turns. It stands on a tile of its own kind, or of `on`, another kind's.
 */
async function shotsAt(t, dormantId, awakeId, { picked = false, apart, on = dormantId } = {}) {
  for (const row of SPAWNS.filter((each) => each.id === on).slice(0, 12)) {
    const player = await cannonBeside(t, row, apart);
    if (!player) continue;
    const cannon = Cannon.cannonOf(player);
    t.after(() => Cannon.forget(cannon));
    const npc = core.NPC.create(dormantId, new core.Location(row.x, row.y, row.level ?? 0));
    npc.getMovementCoordinator().setRadius(0);
    core.World.getAddNPCQueue().push(npc);
    t.after(() => core.World.getRemoveNPCQueue().push(npc));
    const loaded = Cannon.balls(cannon);
    world.tick(8);
    assert.equal(npc.getId(), dormantId);
    assert.equal(Cannon.balls(cannon), loaded, "never at the scenery");
    player.moveTo([[-1, 0], [0, -1], [1, 0], [0, 1]].map(([dx, dy]) => new core.Location(row.x + dx, row.y + dy, row.level ?? 0))
      .find((tile) => !core.RegionManager.blocked(tile, null)));
    if (picked) world.tick(); // the player sees it first
    if (picked) await world.send(player, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
    assert.ok(world.until(() => npc.getId() === awakeId, 6), `${awakeId} rises (${player.messages.at(-1)})`);
    const faced = new Set();
    world.tick(24, () => { faced.add(cannon.direction); player.setHitpoints(99); npc.setHitpoints(50); });
    assert.equal(faced.size, 8, "the cannon turns all the while");
    assert.equal(npc.getId(), awakeId);
    return loaded - Cannon.balls(cannon);
  }
  throw new Error(`no room for a cannon beside any ${dormantId}`);
}

for (const [name, dormantId, awakeId, apart] of [["Rock Crab", 101, 100], ["Rock Crab", 103, 102], ["Giant Rock Crab", 2262, 2261], ["Swamp Crab", 8299, 8297], ["King Sand Crab", 7267, 7266, 5]]) {
  // `apart`: 4 tiles from the 2x2 king, the cannon's owner would stand beside him and wake him.
  test(`the cannon fires at a risen ${name} (${awakeId})`, async (t) => {
    assert.ok(await shotsAt(t, dormantId, awakeId, { apart }) >= 2);
  });
}

for (const [name, dormantId, awakeId] of [["Zygomite", 536, 537], ["Zygomite", 1023, 1024], ["Ancient Zygomite", 471, 7797]]) {
  test(`the cannon fires at a picked ${name} (${awakeId})`, async (t) => {
    assert.ok(await shotsAt(t, dormantId, awakeId, { picked: true }) >= 2);
  });
}

/** The balls a cannon beside this kind of monster fires in three turns, for a player to whom `see` is done first. */
async function shotsAtSeen(t, spawnId, seenId, { see = () => {}, rows = SPAWNS.filter((each) => each.id === spawnId) } = {}) {
  for (const row of rows) {
    const player = await cannonBeside(t, row);
    if (!player) continue;
    const cannon = Cannon.cannonOf(player);
    t.after(() => Cannon.forget(cannon));
    see(player);
    const npc = core.NPC.create(spawnId, new core.Location(row.x, row.y, row.level ?? 0));
    npc.getMovementCoordinator().setRadius(0);
    core.World.getAddNPCQueue().push(npc);
    t.after(() => core.World.getRemoveNPCQueue().push(npc));
    const loaded = Cannon.balls(cannon);
    const faced = new Set();
    world.tick(24, () => { faced.add(cannon.direction); player.setHitpoints(99); npc.setHitpoints(50); });
    assert.equal(faced.size, 8, "the cannon turns all the while");
    assert.equal(npc.getCurrentDefinition(player)?.getId(), seenId);
    return loaded - Cannon.balls(cannon);
  }
  throw new Error(`no room for a cannon beside any ${spawnId}`);
}

// The cache keeps these as nameless NPCs that show, or not, by how far each player is in a quest.
for (const [name, spawnId, seenId] of [["Soulless", 3104, 508], ["Disciple of Iban", 9220, 8997]]) {
  test(`the cannon fires at a ${name}, whom its owner sees by a quest's stage`, async (t) => {
    assert.ok(await shotsAtSeen(t, spawnId, seenId) >= 2);
  });
}

test("but not at a Soulless its owner no longer sees", async (t) => {
  const passed = (player) => player.getPacketSender().sendConfig(161, 10); // Underground Pass, done
  assert.equal(await shotsAtSeen(t, 3104, undefined, { see: passed }), 0);
});

// The Frost Crab stands on a Sand Crab's tile: every one of its own is in the Ruins of Tapoyauik, where no cannon can be set up.
for (const [name, dormantId, awakeId, more] of [["Sand Crab", 5936, 5935], ["Sand Crab", 7207, 7206], ["Ammonite Crab", 7800, 7799], ["Frost Crab", 13790, 13789, { on: 5936 }], ["Tar Monster", 7801, 7804, { apart: 6 }]]) {
  test(`the cannon never fires at a risen ${name} (${awakeId}; Wiki: immune)`, async (t) => {
    assert.equal(await shotsAt(t, dormantId, awakeId, more), 0);
  });
}

const SHAMAN = [{ x: 2577, y: 9451 }]; // in the enclave under Gu'Tanoth, put there by the Watchtower
const CLONE = [{ x: 1486, y: 9630 }]; // in the Eclipse Moon's chamber, put there by its fight
for (const [name, spawnId, seenId, rows] of [["Hoop Snake", 7802, 7802], ["Frost dragon", 14922, 14922], ["Othainian", 9217, 8994],
  ["Ogre shaman", 6208, 4383, SHAMAN], ["Eclipse Moon's clone", 13019, 13012, CLONE]]) {
  test(`the cannon never fires at a ${name} (Wiki: immune)`, async (t) => {
    assert.equal(await shotsAtSeen(t, spawnId, seenId, { rows }), 0);
  });
}

test("Lucien, whom only a wearer of the Armadyl pendant may attack, answers his attacker and never the cannon", async (t) => {
  const row = { x: 3122, y: 3484 }; // his house, on the Guardians' side of the Temple of Ikov
  const player = await cannonBeside(t, row, 6);
  const cannon = Cannon.cannonOf(player);
  t.after(() => Cannon.forget(cannon));
  QuestRuntime.getRegisteredQuests().find((quest) => quest.key === "temple_of_ikov").setStage(player, 70);
  const lucien = core.NPC.create(13644, new core.Location(row.x, row.y, 0));
  lucien.getMovementCoordinator().setRadius(0);
  core.World.getAddNPCQueue().push(lucien);
  t.after(() => core.World.getRemoveNPCQueue().push(lucien));
  const loaded = Cannon.balls(cannon);
  const talks = () => player.getDialogueManager().isActive();
  world.tick(24, () => assert.equal(talks(), false, "a cannon starts no talk"));
  assert.equal(lucien.getCurrentDefinition(player).getId(), 13607);
  assert.equal(Cannon.balls(cannon), loaded);
  assert.equal(cannon.firing, true);

  const attack = lucien.getCurrentDefinition(player).getActions().indexOf("Attack") + 1;
  await world.send(player, { type: "npc_option", index: lucien.getIndex(), clickType: attack });
  assert.ok(world.until(talks, 10), "his attacker gets his line");
  player.getDialogueManager().reset();
  player.getPacketSender().sendInterfaceRemoval();
  world.castNext(player, "WIND_STRIKE");
  player.getCombat().attack(lucien);
  assert.ok(world.until(talks, 10), "and so does one who casts a spell at him");
});

test("every monster the cannon leaves alone is spelled as the game spells it", () => {
  const names = new Set();
  for (let id = 0; id < 20000; id++) names.add(core.NpcDefinition.forId(id)?.getName?.());
  assert.deepEqual(Data.NO_CANNON_NPCS.filter((name) => !names.has(name)), []);
});
