// Run after `yarn build`: node --test tests/impetuous-impulses-defenders.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { PluginManager } = require("../dist/plugins/PluginManager");

const real = PluginManager.getCoreApi();
const { Location, Item, NpcIdentifiers: N, ItemIdentifiers: I, Skill } = real;
const defenders = require("../plugins/minigames/impetuousimpulses/Defenders.ImpetuousImpulses");
const Area = require("../plugins/minigames/impetuousimpulses/Area.ImpetuousImpulses");

const TILE = new Location(2619, 4323, 0);

/** Fixed rolls first, then 0.999: nothing notices, a try fails, the jar lands on the last tile. */
function rolls(t) {
  const queue = [];
  t.mock.method(Math, "random", () => queue.length ? queue.shift() : 0.999);
  return queue;
}

function setup(t) {
  const world = { players: [], npcs: [], spawned: [], removed: [], sounds: [], items: [], projectiles: [], spotanims: [] };
  class Projectile {
    constructor(from, to, lockon, id, delay, speed, startHeight, endHeight) {
      this.shot = { from, to, id, delay, speed, startHeight, endHeight };
    }
    withAngle(angle) { this.shot.angle = angle; return this; }
    withProgress(progress) { this.shot.progress = progress; return this; }
    sendProjectile() { world.projectiles.push(this.shot); }
  }
  t.mock.method(Area, "players", () => world.players);
  const core = {
    ...real,
    Projectile,
    World: { getNpcsNear: () => world.npcs },
    Sounds: { playAreaSound: (options) => world.sounds.push([options.soundId, options.x, options.y, options.radius]) },
    RegionManager: { canMove: () => true, blocked: () => false },
    ItemOnGroundManager: { registerLocation: (player, item, tile, area, options) =>
      world.items.push({ id: item.getId(), tile, options }) },
  };
  defenders.shutdown();
  defenders.init({ core,
    spawnNpc: (def) => {
      const npc = { def, flags: new Map(), animations: [], setFlag: (key, value) => npc.flags.set(key, value),
        performAnimation: (animation) => npc.animations.push(animation.getId()) };
      world.spawned.push(npc);
      return npc;
    },
    removeNpc: (npc) => world.removed.push(npc) });
  t.after(() => defenders.shutdown());
  return world;
}

function defender(home = TILE) {
  const npc = {
    animations: [], graphics: [], said: [], facing: undefined, blocked: false,
    getId: () => N.IMP_DEFENDER,
    getLocation: () => TILE,
    getSpawnPosition: () => home,
    getPrivateArea: () => null,
    performAnimation: (animation) => npc.animations.push(animation.getId()),
    performGraphic: (graphic) => npc.graphics.push(graphic.id),
    forceChat: (text) => npc.said.push(text),
    setMobileInteraction: (target) => { npc.facing = target; },
    setPositionToFace: (at) => { npc.turnedTo = at; },
    getMovementQueue: () => {
      const queue = { setBlockMovement: (blocked) => { npc.blocked = blocked; return queue; }, reset: () => queue };
      return queue;
    },
  };
  return npc;
}

/** `jars` are item ids by inventory slot. */
function player({ jars = {}, thieving = 1, name = "owner" } = {}) {
  const items = Array.from({ length: 28 }, () => new Item(-1, 0));
  for (const [slot, id] of Object.entries(jars)) items[slot] = new Item(id, 1);
  const p = {
    items, messages: [], spotanims: [], location: new Location(2619, 4324, 0), registered: true,
    getUsername: () => name,
    getLocation: () => p.location,
    getPrivateArea: () => null,
    isRegistered: () => p.registered,
    getHitpoints: () => 10,
    sendMessage: (text) => p.messages.push(text),
    getSkillManager: () => ({ getCurrentLevel: (skill) => (skill === Skill.THIEVING ? thieving : 1) }),
    getInventory: () => ({
      getItems: () => items,
      contains: (id) => items.some(item => item.getId() === id),
      deleteAtSlot: (slot) => { items[slot] = new Item(-1, 0); },
    }),
    getPacketSender: () => ({ sendGlobalGraphic: (graphic, at) => p.spotanims.push([graphic.id, at.getX(), at.getY()]) }),
  };
  return p;
}

test("Thieving lowers an imp defender's chance and repellent halves it", () => {
  assert.equal(defenders.stealChance(1, false), 0.75);
  assert.equal(defenders.stealChance(99, false), 0.25);
  assert.equal(defenders.stealChance(120, false), 0.25);
  assert.ok(defenders.stealChance(62, false) < defenders.stealChance(61, false));
  assert.equal(defenders.stealChance(62, true), defenders.stealChance(62, false) / 2);
});

test("the lowest tier jar goes first, and empty and crystal jars never", (t) => {
  setup(t);
  const jars = { 3: I.EARTH_IMPLING_JAR, 5: I.GOURMET_IMPLING_JAR, 7: I.GOURMET_IMPLING_JAR };
  assert.deepEqual(defenders.lowestJar(player({ jars })), { slot: 5, tier: "GOURMET" });
  assert.deepEqual(defenders.lowestJar(player({ jars: { 0: I.LUCKY_IMPLING_JAR, 1: I.DRAGON_IMPLING_JAR } })),
    { slot: 1, tier: "DRAGON" });
  assert.equal(defenders.lowestJar(player({ jars: { 0: I.IMPLING_JAR, 1: I.CRYSTAL_IMPLING_JAR } })), null);
});

test("a failed try then a theft plays as recorded, a tick apart across a refused shutdown", async (t) => {
  const world = setup(t), queue = rolls(t);
  const npc = defender(), p = player({ jars: { 15: I.GOURMET_IMPLING_JAR }, thieving: 62 });
  world.players.push(p); world.npcs.push(npc);

  queue.push(0, 0.9);
  defenders.process();
  assert.deepEqual(p.messages, ["The imp tried to steal one of your implings, but you stopped him!"]);
  assert.deepEqual(npc.animations, [6629]);
  assert.equal(npc.facing, p);
  assert.equal(npc.blocked, true);
  assert.deepEqual(world.sounds, [[3724, 2619, 4323, 10]]);
  assert.equal(p.items[15].getId(), I.GOURMET_IMPLING_JAR);

  queue.push(0);
  defenders.process();
  assert.equal(p.messages[1], "The imp steals one of your imps and sets it free!");
  assert.deepEqual(npc.animations, [6629, 6630]);
  assert.deepEqual(npc.graphics, [1136]);
  assert.deepEqual(npc.said, ["Be free!"]);
  assert.equal(npc.facing, null);
  assert.equal(p.items[15].getId(), -1);
  assert.deepEqual(world.sounds[1], [3725, 2619, 4323, 10]);
  const [shot] = world.projectiles;
  assert.deepEqual([shot.id, shot.delay, shot.speed, shot.startHeight, shot.endHeight, shot.angle, shot.progress],
    [1146, 0, 30, 25, 0, 10, 10]);
  assert.equal(world.spawned.length, 0);
  assert.equal(world.items.length, 0);

  PluginManager.createApi("Defender shutdown").onServerShutdown(defenders.shutdown);
  await require("./impetuous-impulses-shutdown.cjs")(t);
  defenders.process();
  const [impling] = world.spawned;
  assert.deepEqual([impling.def.id, impling.def.x, impling.def.y], [N.GOURMET_IMPLING, 2619, 4323]);
  assert.deepEqual(impling.animations, [6617]);
  assert.equal(impling.flags.get("movement:ignore-clipping"), true);
  const [jar] = world.items;
  assert.equal(jar.id, I.IMPLING_JAR);
  assert.equal(jar.tile, shot.to);
  assert.deepEqual(jar.options, { public: true, despawnDelay: 99 });
  assert.deepEqual(p.spotanims, [[1126, shot.to.getX(), shot.to.getY()]]);
  assert.deepEqual(world.sounds[2], [3722, shot.to.getX(), shot.to.getY(), 8]);
  assert.equal(npc.blocked, true);

  defenders.process();
  assert.equal(npc.blocked, false);
  assert.deepEqual([world.items.length, world.spawned.length], [1, 1]);
});

test("a defender gives up after two failed tries and waits before the next", (t) => {
  const world = setup(t), queue = rolls(t);
  const npc = defender(), p = player({ jars: { 0: I.BABY_IMPLING_JAR }, thieving: 99 });
  world.players.push(p); world.npcs.push(npc);

  queue.push(0);
  defenders.process();
  defenders.process();
  assert.equal(p.messages.length, 2);
  assert.equal(npc.blocked, true);
  defenders.process();
  assert.equal(npc.blocked, false);
  assert.equal(npc.facing, null);

  // Zero would notice and steal at once, were the defender ready.
  // The tries ended on the second tick, so the defender is ready again COOLDOWN_TICKS after it.
  for (let tick = 4; tick < 2 + defenders.COOLDOWN_TICKS; tick++) { queue.push(0, 0); defenders.process(); queue.length = 0; }
  assert.equal(p.messages.length, 2);
  queue.push(0, 0);
  defenders.process();
  assert.equal(p.messages[2], defenders.STOLEN_MESSAGE);
});

test("a defender never tries again after its one theft, a respawn included", (t) => {
  const world = setup(t), queue = rolls(t);
  const p = player({ jars: { 0: I.BABY_IMPLING_JAR, 1: I.BABY_IMPLING_JAR, 2: I.BABY_IMPLING_JAR } });
  world.players.push(p); world.npcs.push(defender());
  queue.push(0, 0);
  defenders.process();
  assert.deepEqual(p.messages, [defenders.STOLEN_MESSAGE]);

  const idle = (ticks) => { for (let tick = 0; tick < ticks; tick++) { queue.push(0, 0); defenders.process(); queue.length = 0; } };
  idle(500);
  // A new npc from the same spawn tile is the same defender.
  world.npcs.splice(0, 1, defender());
  idle(20);
  assert.deepEqual(p.messages, [defenders.STOLEN_MESSAGE]);

  world.npcs.push(defender(new Location(2563, 4292, 0)));
  queue.push(0, 0);
  defenders.process();
  assert.deepEqual(p.messages, [defenders.STOLEN_MESSAGE, defenders.STOLEN_MESSAGE], "another defender still has its theft");
});

test("carried repellent turns a theft into a failed try", (t) => {
  const world = setup(t), queue = rolls(t);
  const p = player({ jars: { 0: I.BABY_IMPLING_JAR, 1: I.IMP_REPELLENT } });
  world.players.push(p); world.npcs.push(defender());
  queue.push(0, 0.5);
  defenders.process();
  assert.deepEqual(p.messages, [defenders.TRIED_MESSAGE]);
});

test("a defender stops when the player steps away, and ignores players with nothing to free", (t) => {
  const world = setup(t), queue = rolls(t);
  const npc = defender(), p = player({ jars: { 0: I.BABY_IMPLING_JAR } });
  world.players.push(p); world.npcs.push(npc);
  queue.push(0, 0.9);
  defenders.process();
  p.location = new Location(2619, 4326, 0);
  queue.push(0);
  defenders.process();
  assert.equal(p.messages.length, 1);
  assert.equal(npc.blocked, false);

  defenders.shutdown();
  const empty = player({ jars: { 0: I.IMPLING_JAR, 1: I.CRYSTAL_IMPLING_JAR } });
  const outside = player({ jars: { 0: I.BABY_IMPLING_JAR } });
  outside.location = new Location(2427, 4446, 0);
  world.players.splice(0, 1, empty, outside);
  queue.push(0, 0);
  defenders.process();
  assert.deepEqual([empty.messages, outside.messages], [[], []]);
});

test("a freed impling is only for its owner and isn't replaced", (t) => {
  const world = setup(t), queue = rolls(t);
  const p = player({ jars: { 0: I.BABY_IMPLING_JAR } });
  world.players.push(p); world.npcs.push(defender());
  queue.push(0, 0);
  defenders.process();
  defenders.process();
  const [npc] = world.spawned;

  const other = player({ name: "other" }), stolen = { player: other, npc, allow: true };
  defenders.catching(stolen);
  assert.equal(stolen.allow, false);
  assert.deepEqual(other.messages, [defenders.REFUSE_MESSAGE]);
  const own = { player: p, npc, allow: true };
  defenders.catching(own);
  assert.equal(own.allow, true);

  const caught = { player: p, npc, handled: false };
  defenders.caught(caught);
  assert.equal(caught.handled, true);
  assert.equal(npc.untargetable, true);
  for (let tick = 0; tick < defenders.CAUGHT_TICKS; tick++) defenders.process();
  assert.deepEqual(world.removed, [npc]);
});

test("an uncaught freed impling goes after a while", (t) => {
  const world = setup(t), queue = rolls(t);
  world.players.push(player({ jars: { 0: I.BABY_IMPLING_JAR } })); world.npcs.push(defender());
  queue.push(0, 0);
  defenders.process();
  defenders.process();
  for (let tick = 0; tick < defenders.FREED_TICKS - 1; tick++) defenders.process();
  assert.equal(world.removed.length, 0);
  defenders.process();
  assert.deepEqual(world.removed, world.spawned);
});

// Real cache, plugins, players and npcs: covers the scan over the Puro-Puro area and the Catch path.
test("ordinary Catch refuses another player's freed impling and lets its owner jar it", async (t) => {
  defenders.shutdown();
  await real.CachePipeline.initialize(require("node:path").resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(require("node:path").resolve(__dirname, "../plugins"));
  real.RegionManager.init();
  real.RegionManager.loadMapFiles(2592, 4320);
  assert.equal(new real.NpcSpawnDefinitionLoader().load(), true);
  PluginManager.emitServerStartup({});
  t.after(() => PluginManager.emitServerShutdown({}));
  real.NpcSpawnDefinitionLoader.activateNear(new Location(2592, 4320, 0));

  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const { PathFinder } = require("../dist/game/model/movement/path/PathFinder");
  const { NPCOptionPacketListener } = require("../dist/net/packet/impl/NPCOptionPacketListener");
  const { AreaManager } = require("../dist/game/model/areas/AreaManager");

  let index = 19400;
  function actor(username) {
    const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
      close() {}, onData() {}, onError() {}, onClose() {} };
    const p = new Player(new PlayerSession(channel));
    p.setIndex(index++); p.setUsername(username); p.setRegistered(true);
    p.setNeedsPlacement(false); p.setHitpoints(99); p.setAttribute("bot-skip-persistence", true);
    p.getSkillManager().setMaxLevel(Skill.HUNTER, 99).setCurrentLevels(Skill.HUNTER, 99);
    p.getEquipment().setItem(real.Equipment.WEAPON_SLOT, new Item(I.INSECT_NET, 1));
    const sender = p.getPacketSender(), send = sender.sendMessage.bind(sender);
    p.messages = [];
    sender.sendMessage = (...args) => { p.messages.push(args[0]); return send(...args); };
    t.after(() => { p.setRegistered(false); real.TaskManager.cancelTasks(p.getIndex()); });
    return p;
  }
  /** Stands `p` where it reaches `npc` and lets the area see it arrive. */
  function approach(p, npc) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      p.setLocation(npc.getLocation().transform(dx, dy));
      if (!real.RegionManager.blocked(p.getLocation(), null) && PathFinder.reachedEntity(p, npc)) {
        AreaManager.process(p);
        return;
      }
    }
    assert.fail("no adjacent tile reaches the npc");
  }
  const catchNpc = (p, npc) => new NPCOptionPacketListener().executeOption(p, npc.getIndex(),
    npc.getCurrentDefinition(p).getActions().indexOf("Catch") + 1);

  const guard = [...real.World.getNpcs()].find(npc => npc?.getId() === N.IMP_DEFENDER);
  assert.ok(guard, "the map spawns supply an imp defender");
  const owner = actor("purothief");
  approach(owner, guard);
  owner.getInventory().adds(I.BABY_IMPLING_JAR, 1);

  const rng = t.mock.method(Math, "random", () => 0);
  defenders.process();
  defenders.process();
  assert.equal(owner.getInventory().getAmount(I.BABY_IMPLING_JAR), 0, "the area's player is scanned and robbed");
  const [npc] = defenders.freed.keys();
  assert.ok(npc, "a freed impling is spawned");
  assert.equal(npc.getId(), N.BABY_IMPLING);

  const other = actor("purobystander");
  other.getInventory().adds(I.IMPLING_JAR, 1);
  approach(other, npc);
  catchNpc(other, npc);
  assert.ok(other.messages.includes(defenders.REFUSE_MESSAGE));
  assert.equal(other.getInventory().getAmount(I.IMPLING_JAR), 1, "a refused Catch keeps the empty jar");
  assert.equal(other.getInventory().getAmount(I.BABY_IMPLING_JAR), 0);

  owner.getInventory().adds(I.IMPLING_JAR, 1);
  approach(owner, npc);
  catchNpc(owner, npc);
  rng.mock.restore();
  assert.equal(owner.getInventory().getAmount(I.IMPLING_JAR), 0);
  assert.equal(owner.getInventory().getAmount(I.BABY_IMPLING_JAR), 1);
  assert.ok(defenders.freed.get(npc).removeAt > 0 && npc.untargetable);

  // That defender has had its one theft.
  approach(owner, guard);
  const robbed = () => owner.messages.filter(message => message === defenders.STOLEN_MESSAGE).length;
  assert.equal(robbed(), 1);
  t.mock.method(Math, "random", () => 0);
  for (let tick = 0; tick < 50; tick++) defenders.process();
  assert.equal(robbed(), 1);
  assert.equal(owner.getInventory().getAmount(I.BABY_IMPLING_JAR), 1);
});

test("a defender skips preset jars and stops following a departing player", t => {
  const world = setup(t), queue = rolls(t);
  const p = player({ jars: { 0: I.BABY_IMPLING_JAR, 1: I.YOUNG_IMPLING_JAR } });
  p.items[0].setMetaValue(Item.PRESET_META, true);
  assert.deepEqual(defenders.lowestJar(p), { slot: 1, tier: "YOUNG" });
  world.players.push(p);
  world.npcs.push(defender());
  queue.push(0, 0.99);
  defenders.process();
  assert.equal(p.messages.length, 1);
  p.isLeavingWorld = () => true;
  queue.push(0);
  defenders.process();
  assert.equal(p.items[1].getId(), I.YOUNG_IMPLING_JAR);
  assert.equal(world.projectiles.length, 0);
});
