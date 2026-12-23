// Run after `yarn build`: node --test tests/construction-challenge-mode.test.cjs
// POH dungeon guards stay furniture until the throne room lever turns challenge or PvP challenge
// mode on (rsprox.net 2877 ticks 59, 183-186, 197-198 and 471; 2860 ticks 128-143 and 208;
// 2904 tick 2306). Wiki: Dungeon (Construction), Throne room.
// Real engine: every plugin, real Players, a real house instance and real packets.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { NpcAggression } = require("../dist/game/entity/impl/npc/NpcAggression");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { CanAttackResponse } = require("../dist/game/content/combat/CombatFactory");

let core, C, House, Instance, Dungeon, Data, Construction;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  PM.emitServerStartup({});
  C = core.CacheDefinitions;
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
  Dungeon = require("../plugins/skills/construction/Dungeon.Construction");
  Data = require("../plugins/skills/construction/Data.Construction");
  Construction = require("../plugins/skills/construction/Core.Construction");
});
after(() => PM.emitServerShutdown({}));

let nextIndex = 7411;
function player(t, name) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.getSession().setPlayer?.(p);
  p.setUsername(`${name}${nextIndex++}`);
  p.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(p), true);
  t.after(() => { core.TaskManager.cancelTasks(p); core.World.getPlayers().remove(p); });
  const sent = [];
  const sender = p.getPacketSender();
  t.mock.method(sender, "sendMessage", (text) => { sent.push({ message: text }); });
  t.mock.method(sender, "sendPlayerOption", (id, op) => { sent.push({ option: id, op }); });
  t.mock.method(p, "performAnimation", (animation) => { sent.push({ seq: animation.getId() }); });
  return { p, sent };
}

function dungeonHouse(t) {
  const owner = player(t, "chalowner");
  const save = Instance.createDefaultHouseSave();
  save.rooms[0][4][6] = { roomKey: "DUNGEON_CORRIDOR", rotation: 0, furniture: { DUNGEON_GUARD: "SKELETON_GUARD" } };
  save.rooms[1][4][6] = { roomKey: "THRONE_ROOM", rotation: 0, furniture: { LEVER: "OAK_LEVER" } };
  owner.p.setAttribute("construction:house", save);
  owner.p.moveTo(new core.Location(2954, 3224, 0));
  owner.p.setNeedsPlacement(false);
  t.after(() => House.releaseHouse(owner.p, true));
  assert.equal(House.enterHouse(owner.p, false), true);
  const house = House.houseFor(owner.p);
  t.mock.method(House, "saveHouse", () => {});
  const drawn = (key) => house.furnitureObjects.find((object) => Data.BUILDABLE_BY_KEY.get(key).objectIds.includes(object.getId()));
  const skeletonLoc = drawn("SKELETON_GUARD");
  const lever = drawn("OAK_LEVER");
  assert.ok(skeletonLoc, "the skeleton guard loc is drawn");
  assert.ok(lever, "the lever is drawn");
  return { owner, house, skeletonLoc, lever };
}

function click(who, object, clickType = 1) {
  const at = object.getLocation();
  const event = { player: who.p, object, objectId: object.getId(), clickType, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false };
  PM.emitObjectInteraction(event);
  return event;
}

function monsters(house) {
  return [...house.getNpcs()].filter((npc) => npc.getId() === C.getNpcId("poh_skeleton"));
}

function standBeside(player, npc) {
  const at = npc.getLocation();
  player.moveTo(new core.Location(at.getX(), at.getY() - 1, at.getZ()));
  player.setNeedsPlacement(false);
}

function maxCombat(player) {
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.HITPOINTS, core.Skill.RANGED, core.Skill.MAGIC, core.Skill.PRAYER]) {
    player.getSkillManager().setMaxLevels(skill, 99, false)
      .setExperiences(skill, core.SkillManager.getExperienceForLevel(99), false)
      .setCurrentLevel(skill, 99, false);
  }
}

const messages = (who) => who.sent.filter((entry) => entry.message !== undefined).map((entry) => entry.message);

test("outside challenge mode the dungeon guard stays a loc and does not hunt", (t) => {
  const { owner, house, skeletonLoc } = dungeonHouse(t);
  owner.p.moveTo(new core.Location(skeletonLoc.getLocation().getX(), skeletonLoc.getLocation().getY() - 1, skeletonLoc.getLocation().getZ()));
  owner.p.setNeedsPlacement(false);
  assert.equal(monsters(house).length, 0);
  NpcAggression.process(owner.p);
  Dungeon.processOccupant(owner.p, house);
  assert.equal(owner.p.getCombat().getTarget(), null);
});

test("challenge mode replaces the guard loc with an NPC that attacks a combat-126 owner", (t) => {
  const { owner, house } = dungeonHouse(t);
  maxCombat(owner.p);
  Dungeon.setChallengeMode(house, true);
  const [skeleton] = monsters(house);
  assert.ok(skeleton, "challenge mode spawned the skeleton");
  standBeside(owner.p, skeleton);
  Dungeon.processOccupant(owner.p, house);
  assert.equal(skeleton.getCombat().getTarget(), owner.p);
});

test("ending challenge mode puts the guard loc back and stops the fight", (t) => {
  const { owner, house } = dungeonHouse(t);
  Dungeon.setChallengeMode(house, true);
  const [skeleton] = monsters(house);
  standBeside(owner.p, skeleton);
  skeleton.getCombat().attack(owner.p);
  Dungeon.setChallengeMode(house, false);
  assert.equal(monsters(house).length, 0);
  assert.ok(house.furnitureObjects.some((object) => object.getId() === C.getLocId("poh_skeleton")));
  assert.equal(owner.p.getCombat().getTarget(), null);
});

test("the lever asks Challenge mode or PvP challenge mode, then PvP lets players fight underground", (t) => {
  const { owner, house, skeletonLoc, lever } = dungeonHouse(t);
  const prompts = [];
  t.mock.method(Construction.api, "sendMultiChatboxPrompt", (player, title, ...pairs) => { prompts.push({ title, pairs }); });
  click(owner, lever, 2);
  assert.equal(prompts[0].title, "Select an option");
  assert.deepEqual(prompts[0].pairs.filter((_, i) => i % 2 === 0), ["Challenge mode", "PvP challenge mode"]);
  prompts[0].pairs[3]();
  assert.deepEqual(messages(owner).slice(-1), ["PvP Challenge mode is on."]);
  assert.equal(Dungeon.inPvpMode(house), true);
  assert.equal(monsters(house).length, 1);
  const guest = player(t, "chalguest");
  house.enter(guest.p);
  const at = skeletonLoc.getLocation();
  owner.p.moveTo(new core.Location(at.getX(), at.getY() - 1, at.getZ()));
  guest.p.moveTo(new core.Location(at.getX() + 1, at.getY(), at.getZ()));
  owner.p.setNeedsPlacement(false);
  guest.p.setNeedsPlacement(false);
  Dungeon.processOccupant(owner.p, house);
  Dungeon.processOccupant(guest.p, house);
  assert.ok(owner.sent.some((entry) => entry.option === 2 && entry.op === "Attack"));
  assert.equal(CombatFactory.canAttackByPolicy(owner.p, guest.p), CanAttackResponse.CAN_ATTACK);
  click(owner, lever, 2);
  assert.deepEqual(messages(owner).slice(-1), ["Challenge mode has ended."]);
  Dungeon.processOccupant(owner.p, house);
  assert.equal(CombatFactory.canAttackByPolicy(owner.p, guest.p), CanAttackResponse.CANT_ATTACK_IN_AREA);
});
