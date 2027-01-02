// Run after the server build: node --test tests/cox-crab-swing.test.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PluginManager } = require("../dist/plugins/PluginManager");
const Crabs = require("../plugins/minigames/cox/Crabs.ChambersOfXeric");
const Raid = require("../plugins/minigames/cox/Raid.ChambersOfXeric");
const core = PluginManager.getCoreApi();
const WHITE_CRAB = 7576;
const GREEN_CRAB = 7578;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3200, 3200);
  const api = PluginManager.createApi("CoxCrabSwingTest");
  Raid(api);
  Crabs(api);
});

test("a colour-changing shot stops on the swing tick, then same-colour shots fire every tick", (t) => {
  let cycle = 1000;
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  t.mock.method(Math, "random", () => 0);
  const player = new Player(null);
  const sender = new Proxy({}, { get: () => () => sender });
  t.mock.method(player, "getPacketSender", () => sender);
  t.mock.method(player, "getSession", () => ({ sendClientPacket: () => true }));
  t.mock.method(player, "sendMessage", () => {});
  player.setUsername("cox-crab-test");
  player.setLocation(new core.Location(3200, 3200, 0));
  player.setRegistered(true);
  player.setNeedsPlacement(false);
  player.setAutoRetaliate(false);
  player.getSkillManager().setMaxLevel(core.Skill.RANGED, 99);
  player.getSkillManager().setCurrentLevel(core.Skill.RANGED, 99);
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.MAGIC_SHORTBOW));
  player.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(core.ItemIdentifiers.RUNE_ARROW, 100));
  player.setWeapon(core.WeaponInterfaces.SHORTBOW);
  player.setFightType(core.FightType.SHORTBOW_RAPID);
  core.BonusManager.update(player);
  const combat = player.getCombat();
  combat.setRangedWeapon(core.RangedWeapon.getFor(player));
  combat.setAmmunition(core.Ammunition.getFor(player));

  const crab = core.NPC.create(WHITE_CRAB, new core.Location(3205, 3200, 0));
  t.mock.method(crab, "isRegistered", () => true);
  crab.setNeedsPlacement(false);
  const raid = { ticks: 0 };
  crab.__coxRoom = new Crabs.CrabsRoom(raid, {});
  crab.__coxRoom.crabs.push(crab);
  t.after(() => {
    core.World.unregisterNpcPosition(crab);
    core.World.unregisterPlayerPosition(player);
  });

  const swings = [];
  PluginManager.createApi("CoxCrabSwingObserver").onCustomEvent("combat:attack-started", ({ attacker, target }) => {
    if (attacker === player && target === crab) swings.push(cycle);
  });
  function tick() {
    cycle++;
    raid.ticks++;
    crab.getCombat().getHitQueue().process(cycle);
    const movement = player.getMovementQueue();
    movement.beginCycle();
    combat.preMovementProcess();
    if (movement.hasPendingWork()) movement.process();
    if (combat.hasPendingWork()) combat.postMovementProcess();
  }

  combat.attack(crab);
  tick();
  assert.deepEqual(swings, [1001], "the first click fires once");
  assert.equal(crab.getNpcTransformationId(), GREEN_CRAB, "green on the swing tick at five tiles");
  assert.notEqual(combat.getTarget(), crab, "the swing clears the target before the arrow lands");
  assert.ok(player.getInteractingMobile() === crab, "but the player is sent facing the crab on the swing tick");
  core.TaskManager.process();
  assert.ok(player.getInteractingMobile() === null, "and lets go on the next");
  for (let i = 0; i < 9; i++) tick();
  assert.deepEqual(swings, [1001], "no repeat shots before or after impact");

  const reClick = cycle;
  combat.attack(crab);
  for (let i = 0; i < 8; i++) tick();
  assert.deepEqual(swings.slice(1), Array.from({ length: 8 }, (_, i) => reClick + i + 1));
  assert.equal(combat.getTarget(), crab, "same-colour shots keep the target");
});
