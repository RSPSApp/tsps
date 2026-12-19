// The generals' hitpoint regen: General Graardor and Commander Zilyana regain 1 hitpoint every
// 10 ticks; Kree'arra and K'ril Tsutsaroth are not measured and keep the 100-tick default
// (Wiki, User:Orion/Regen). Real NPCs and a real Player, through the chamber's engage.
//
// Run after `yarn build`: node --test tests/god-wars-general-regen.test.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const Common = require("../plugins/bosses/godwars/Common.GodWars");
const Combat = require("../plugins/bosses/godwars/Combat.GodWars");
const core = PluginManager.getCoreApi();

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  Common.init({ core });
});

/** A hurt general in its chamber, engaged by a real player there, then left alone. */
function hurtGeneral(t, key) {
  const faction = Common.factionByKey(key);
  const { minX, minY, z } = faction.room;
  const player = new Player(null);
  player.setUsername(`regen-${key}`);
  const sender = new Proxy({ getVarbit: () => 0, getVarp: () => 0 }, { get: (object, k) => object[k] ?? (() => sender) });
  player.getPacketSender = () => sender;
  player.setLocation(new core.Location(minX + 1, minY + 1, z));
  player.setRegistered(true);
  player.setNeedsPlacement(false);
  const npc = core.NPC.create(faction.general, new core.Location(minX + 4, minY + 4, z));
  npc.isRegistered = () => true;
  npc.setNeedsPlacement(false);
  t.after(() => {
    core.World.unregisterNpcPosition(npc);
    core.World.unregisterPlayerPosition(player);
  });
  // What Dungeon.GodWars and the private chamber do every tick for a player in the chamber.
  Combat.engage(player, faction, [npc]);
  npc.getCombat().reset();
  npc.isAggressiveTo = () => false;
  npc.setHitpoints(100);
  return npc;
}

for (const [key, name] of [["bandos", "General Graardor"], ["saradomin", "Commander Zilyana"]]) {
  test(`${name} regains 1 hitpoint every 10 ticks (Wiki, User:Orion/Regen: 10/10)`, (t) => {
    const npc = hurtGeneral(t, key);
    for (let turn = 0; turn < 9; turn++) npc.process();
    assert.equal(npc.getHitpoints(), 100, "not before the 10th tick");
    npc.process();
    assert.equal(npc.getHitpoints(), 101);
    for (let turn = 0; turn < 10; turn++) npc.process();
    assert.equal(npc.getHitpoints(), 102);
  });
}

for (const [key, name] of [["armadyl", "Kree'arra"], ["zamorak", "K'ril Tsutsaroth"]]) {
  test(`${name}, not measured, keeps the 100-tick default`, (t) => {
    const npc = hurtGeneral(t, key);
    for (let turn = 0; turn < 99; turn++) npc.process();
    assert.equal(npc.getHitpoints(), 100, "not before the 100th tick");
    npc.process();
    assert.equal(npc.getHitpoints(), 101);
  });
}
