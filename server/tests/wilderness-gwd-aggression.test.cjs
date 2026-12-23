// From server/: node --test tests/wilderness-gwd-aggression.test.cjs (after yarn build).
//
// The Wilderness God Wars Dungeon's monsters attack on sight, unless the player wears something of their god, and the
// dungeon stays Wilderness (docs/god-wars-dungeon.md). A whole world: every plugin loaded, a real player, World.process
// ticks. The followers are the ones spawned there, each on its own spawn tile. The client update isn't run, so the
// test puts the follower in the player's local list itself.
// - Wiki, Wilderness God Wars Dungeon: "Like the main God Wars Dungeon, all monsters in the dungeon are aggressive to
//   any player unless they have equipped at least one item that is devoted to their god. The entire area counts as
//   the Wilderness." and "The large cavern in which the followers fight is a multi-way combat zone" (rsprox 1463 too).
// - Wiki, Aviansie: "immune to being directly targeted by melee attacks except for salamanders and halberds".
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { CombatFactory, CanAttackResponse } = require("../dist/game/content/combat/CombatFactory");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const Common = require("../plugins/bosses/godwars/Common.GodWars");
const SPAWNS = require("../data/definitions/npc-spawns.json");

const inCavern = ({ x, y, level = 0 }) => x >= 3008 && x <= 3071 && y >= 10112 && y <= 10175 && level === 0;
/** One spawn of every follower the cavern holds. */
const FOLLOWERS = [...new Map(SPAWNS.filter(inCavern).filter(({ id }) => Common.factionForNpc(id)).map((spawn) => [spawn.id, spawn])).values()];
/** A corner of the cavern (3066, 10142 is the Agility route's landing) and the main dungeon's middle. */
const CAVERN = [3065, 10142, 0];
const SURFACE = [3017, 3738, 0];
const MAIN = [2880, 5310, 2];

let core, api;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  api = PM.createApi("WildernessGodWarsTest");
  for (const [x, y] of [CAVERN, [3018, 10118], SURFACE, MAIN]) core.RegionManager.loadMapFiles(x, y, true);
});
after(() => PM.emitServerShutdown({}));

function visitor(t, at, worn = []) {
  const transport = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(transport));
  player.setUsername(`wgwd${visitor.count = (visitor.count ?? 0) + 1}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...at));
  assert.ok(core.World.getPlayers().add(player), "in the world");
  player.needsPlacement = false;
  player.setRegistered(true);
  const messages = [];
  const send = player.sendMessage.bind(player);
  t.mock.method(player, "sendMessage", (text) => { messages.push(String(text)); return send(text); });
  PM.emitPlayerLogin({ player, username: player.getUsername() });
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  player.setAutoRetaliate(false);
  for (const id of worn) player.getEquipment().setItem(core.ItemDefinition.forId(id).getEquipmentType().getSlot(), new core.Item(id, 1));
  AreaManager.process(player);
  t.after(() => {
    core.TaskManager.cancelTasks(player.getIndex());
    core.World.getPlayers().remove(player);
    player.setRegistered(false);
    player.getCombat().forgetFights();
  });
  return { player, messages };
}

const open = ([x, y, z]) => !core.RegionManager.blocked(new core.Location(x, y, z), null);
/** A free tile beside a follower of `size` at x, y. */
const beside = (x, y, z, size) => [[x + size, y], [x - 1, y], [x, y + size], [x, y - 1]].map(([a, b]) => [a, b, z]).find(open);

/** Whether the follower goes for a player standing beside it within 12 ticks. */
function attacks(t, id, [x, y, z], worn = []) {
  const npc = api.spawnNpc({ id, x, y, z, wanderRadius: 0 });
  const at = beside(x, y, z, npc.getSize());
  assert.ok(at, `${id}: a free tile beside it`);
  const { player } = visitor(t, at, worn);
  const near = player.getLocalNpcs();
  let attacked = false;
  for (let i = 0; i < 12 && !attacked; i++) {
    if (!near.includes(npc)) near.push(npc);
    player.setHitpoints(99);
    core.World.process();
    attacked = npc.getCombat().getTarget() === player;
  }
  npc.getCombat().reset();
  api.removeNpc(npc);
  core.World.getPlayers().remove(player);
  player.setRegistered(false);
  return attacked;
}

/** An item of each god (Wiki: God Wars Dungeon, "God equipment"). */
const GOD_ITEM = { bandos: "BANDOS_BOOTS", armadyl: "ARMADYL_HELMET", saradomin: "SARADOMIN_CAPE", zamorak: "ZAMORAK_CAPE" };

test("every follower in the cavern attacks a player with no god items", (t) => {
  assert.equal(FOLLOWERS.length, 36);
  const passive = FOLLOWERS.filter(({ id, x, y }) => !attacks(t, id, [x, y, 0]));
  assert.deepEqual(passive.map(({ id }) => id), []);
});

test("an item of its god keeps every follower calm; another god's doesn't", (t) => {
  for (const { id, x, y } of FOLLOWERS) {
    const god = Common.factionForNpc(id).key;
    assert.equal(attacks(t, id, [x, y, 0], [core.ItemIdentifiers[GOD_ITEM[god]]]), false, `${id}, wearing ${GOD_ITEM[god]}`);
  }
  for (const god of Object.keys(GOD_ITEM)) {
    const { id, x, y } = FOLLOWERS.find((spawn) => Common.factionForNpc(spawn.id).key === god);
    const other = god === "bandos" ? "zamorak" : "bandos";
    assert.equal(attacks(t, id, [x, y, 0], [core.ItemIdentifiers[GOD_ITEM[other]]]), true, `${id}, wearing ${GOD_ITEM[other]}`);
  }
});

test("a kill there gives no main-dungeon essence, and one in the main dungeon still does", (t) => {
  const { id } = FOLLOWERS[0];
  const faction = Common.factionForNpc(id);
  const essenceAfterKill = (at) => {
    const { player } = visitor(t, at);
    const npc = api.spawnNpc({ id, x: at[0] - 1, y: at[1], z: at[2], wanderRadius: 0 });
    npc.__skipDefaultRespawn = true;
    CombatFactory.addPendingHit(new core.PendingHit(player, npc, CombatFactory.getMethod(player), { delay: 0, damage: npc.getHitpoints(), rollAccuracy: false }));
    for (let i = 0; i < 20 && npc.isRegistered(); i++) {
      player.setHitpoints(99);
      core.World.process();
    }
    assert.equal(npc.getHitpoints(), 0, "it died");
    return Common.getEssence(player, faction);
  };
  assert.equal(essenceAfterKill(CAVERN), 0);
  assert.equal(essenceAfterKill(MAIN), 1);
});

test("the cavern is still Wilderness: player fights, their level range and the teleport limit", (t) => {
  const { player, messages } = visitor(t, CAVERN);
  const { player: other } = visitor(t, [CAVERN[0] - 1, CAVERN[1], 0]);
  const { player: outside } = visitor(t, SURFACE);
  assert.equal(player.getWildernessLevel(), other.getWildernessLevel());
  assert.ok(player.getWildernessLevel() > 20, `level ${player.getWildernessLevel()}`);
  assert.ok(outside.getWildernessLevel() > 20);

  const method = CombatFactory.getMethod(player);
  assert.equal(CombatFactory.canAttack(player, method, other), CanAttackResponse.CAN_ATTACK);
  const { player: strong } = visitor(t, [CAVERN[0] - 1, CAVERN[1], 0]);
  for (const skill of ["ATTACK", "STRENGTH", "DEFENCE", "MAGIC", "RANGED", "PRAYER"]) {
    strong.getSkillManager().setMaxLevels(core.Skill[skill], 99, false).setCurrentLevel(core.Skill[skill], 99, false);
  }
  // The Wilderness rules keep a player's combat level for a few ticks.
  for (let i = 0; i < 20; i++) core.World.process();
  assert.notEqual(CombatFactory.canAttack(player, method, strong), CanAttackResponse.CAN_ATTACK, "too far apart in level");

  assert.equal(PM.callArea(player.getArea(), "canTeleport", player, 20), false, "teleports are blocked");
  assert.ok(messages.some((text) => /Wilderness/.test(text)), messages.join(" | "));
});

test("the cavern is multi-way combat: two followers fight one player", (t) => {
  const { player } = visitor(t, CAVERN);
  assert.equal(AreaManager.inMulti(player), true);
  const { player: ledge } = visitor(t, [3065, 10159, 3]);
  assert.equal(AreaManager.inMulti(ledge), false, "the entrance ledge on plane 3");

  const { id } = FOLLOWERS[0];
  const [first, second] = [-1, 1].map((dy) => api.spawnNpc({ id, x: CAVERN[0] - 1, y: CAVERN[1] + dy, z: 0, wanderRadius: 0 }));
  t.after(() => [first, second].forEach((npc) => api.removeNpc(npc)));
  const near = player.getLocalNpcs();
  const hunting = () => [first, second].every((npc) => npc.getCombat().getTarget() === player);
  for (let i = 0; i < 20 && !hunting(); i++) {
    for (const npc of [first, second]) if (!near.includes(npc)) near.push(npc);
    player.setHitpoints(99);
    core.World.process();
  }
  assert.ok(hunting(), "both at once");
});

test("an aviansie there can't be hit in melee, but a halberd reaches it", (t) => {
  const { player, messages } = visitor(t, CAVERN);
  const { id } = FOLLOWERS.find((spawn) => Common.factionForNpc(spawn.id).key === "armadyl");
  const npc = api.spawnNpc({ id, x: CAVERN[0] - 1, y: CAVERN[1], z: 0, wanderRadius: 0 });
  t.after(() => api.removeNpc(npc));
  assert.notEqual(CombatFactory.canAttack(player, CombatFactory.getMethod(player), npc), CanAttackResponse.CAN_ATTACK);
  assert.ok(messages.some((text) => /flying too high/.test(text)), messages.join(" | "));
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.RUNE_HALBERD, 1));
  assert.equal(CombatFactory.canAttack(player, CombatFactory.getMethod(player), npc), CanAttackResponse.CAN_ATTACK);
});
