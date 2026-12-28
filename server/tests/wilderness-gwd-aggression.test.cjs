// From server/: node --test tests/wilderness-gwd-aggression.test.cjs (after yarn build).
//
// The Wilderness God Wars Dungeon's monsters attack on sight, unless the player wears something of their god, and the
// dungeon stays Wilderness (docs/god-wars-dungeon.md). A whole world: every plugin loaded, a real player, World.process
// ticks. The followers are the ones spawned there, each on its own spawn tile. The client update isn't run, so the
// test puts the follower in the player's local list itself.
// - Wiki, Wilderness God Wars Dungeon: "Like the main God Wars Dungeon, all monsters in the dungeon are aggressive to
//   any player unless they have equipped at least one item that is devoted to their god. The entire area counts as
//   the Wilderness." and "The large cavern in which the followers fight is a multi-way combat zone" (rsprox 1463 too).
// - Wiki, Aviansie: "immune to being directly targeted by melee attacks except for salamanders and halberds". Kree'arra: "This
//   restriction includes Magic-based special attacks from melee weapons, such as the Voidwaker."
// - Wiki, Spiritual warrior, ranger and mage, changes of 25 June 2025: Armadyl's "can now be hit with all melee attacks".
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
const { FightType } = require("../dist/game/content/combat/FightType");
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
  player.getSkillManager().setMaxLevels(core.Skill.SLAYER, 99, false).setCurrentLevel(core.Skill.SLAYER, 99, false);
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

/** Armadyl's, by name (cache): who flies, and the three kinds that don't (Wiki, each page's changes, 25 June 2025). */
const FLYING = [3162, 3163, 3164, 3165, 3169, 3170, 3171, 3172, 3173, 3174, 3175, 3176, 3177, 3178, 3179, 3180, 3181, 3182, 3183];
const GROUNDED = [3166, 3167, 3168];
const TOO_HIGH = (name) => `${name} is flying too high for you to attack using melee.`;
const PLACES = [["the Wilderness cavern", CAVERN], ["the main dungeon", MAIN]];

/** Whether the player may hit the monster with what they hold, and what the refusal says. */
function meleeAt(t, id, at, weapon, { special = false, tar } = {}) {
  const { player, messages } = visitor(t, at, [core.ItemIdentifiers[weapon]]);
  const npc = api.spawnNpc({ id, x: at[0] - 1, y: at[1], z: at[2], wanderRadius: 0 });
  if (special) {
    player.setSpecialPercentage(100);
    player.setSpecialActivated(true);
  }
  if (tar) {
    player.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(core.ItemIdentifiers[tar], 10));
    player.setFightType(FightType.SALAMANDER_SCORCH);
  }
  const method = CombatFactory.getMethod(player);
  assert.equal(method.type(), core.CombatType.MELEE, weapon);
  const allowed = CombatFactory.canAttack(player, method, npc) === CanAttackResponse.CAN_ATTACK;
  api.removeNpc(npc);
  return { allowed, name: npc.getCurrentDefinition().getName(), lines: messages.filter((text) => /flying/.test(text)) };
}

for (const [place, at] of PLACES) {
  test(`${place}: Armadyl's flying monsters can't be hit in melee, his spiritual ones can`, (t) => {
    for (const id of FLYING) {
      const { allowed, name, lines } = meleeAt(t, id, at, "ABYSSAL_WHIP");
      assert.equal(allowed, false, `${id} ${name}`);
      assert.deepEqual(lines, [TOO_HIGH(id >= 3169 ? "The Aviansie" : name)], `${id}`);
    }
    for (const id of GROUNDED) {
      const { allowed, name, lines } = meleeAt(t, id, at, "ABYSSAL_WHIP");
      assert.match(name, /^Spiritual (warrior|ranger|mage)$/);
      assert.deepEqual([allowed, lines], [true, []], `${id} ${name}`);
    }
  });

  test(`${place}: halberds and salamanders reach a flying monster; the Voidwaker's special doesn't`, (t) => {
    for (const [weapon, tar] of [["RUNE_HALBERD"], ["BLACK_SALAMANDER", "HARRALANDER_TAR"], ["SWAMP_LIZARD", "GUAM_TAR"]]) {
      assert.deepEqual(meleeAt(t, 3169, at, weapon, { tar }), { allowed: true, name: "Aviansie", lines: [] }, weapon);
    }
    for (const id of [3162, 3169]) assert.equal(meleeAt(t, id, at, "VOIDWAKER", { special: true }).allowed, false, `${id}`);
    assert.equal(meleeAt(t, 3166, at, "VOIDWAKER", { special: true }).allowed, true);
  });
}

/** Attack clicks with a whip, one a tick, at the monster on its own spawn tile in the cavern. */
function clicks(t, find, count) {
  const { id, x, y } = FOLLOWERS.find(({ id }) => find.includes(id));
  const npc = api.spawnNpc({ id, x, y, z: 0, wanderRadius: 0 });
  t.after(() => api.removeNpc(npc));
  const { player, messages } = visitor(t, beside(x, y, 0, npc.getSize()), [core.ItemIdentifiers.ABYSSAL_WHIP]);
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH]) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  const full = npc.getHitpoints();
  for (let i = 0; i < count && npc.getHitpoints() === full; i++) {
    player.getCombat().attack(npc);
    player.setHitpoints(99);
    core.World.process();
  }
  return { wounded: npc.getHitpoints() < full, messages };
}

test("a whip wounds each of Armadyl's spiritual monsters in the cavern", (t) => {
  for (const id of GROUNDED) assert.deepEqual(clicks(t, [id], 200), { wounded: true, messages: [] }, `${id}`);
});

test("an aviansie in the cavern refuses each click with one line", (t) => {
  assert.deepEqual(clicks(t, FLYING, 3), { wounded: false, messages: Array(3).fill(TOO_HIGH("The Aviansie")) });
});
