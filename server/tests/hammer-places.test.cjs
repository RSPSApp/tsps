// Run after `yarn build`: node --test tests/hammer-places.test.cjs
// The places that take the Imcando hammer in either hand or in the pack as they take a hammer: a Tempoross mast, a Pest
// Control barricade, the gong of Bandos' big door, and the crabs and storage units of the Chambers of Xeric. A whole
// world: every plugin loaded, a real Player, the native client packets and World.process ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("./helpers/isolated-plugin-runtime.cjs")("hammer-places");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const PestControl = require("../plugins/minigames/PestControl.plugin");
const { Cove } = require("../plugins/minigames/tempoross/Cove.Tempoross");
const { Fight } = require("../plugins/minigames/tempoross/Fight.Tempoross");
const { Raid } = require("../plugins/minigames/cox/RaidState.ChambersOfXeric");
const { Party } = require("../plugins/minigames/cox/Parties.ChambersOfXeric");
const Storage = require("../plugins/minigames/cox/Storage.ChambersOfXeric");

const plain = (text) => String([text].flat().join(" ")).replace(/<br>/g, " ").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
const BUILD_MENU = 458;

let core, I;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, at) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(`hammer${actor.count = (actor.count ?? 0) + 1}`);
  p.setAttribute("bot-skip-persistence", true);
  core.RegionManager.loadMapFiles(at[0], at[1]);
  p.setLocation(new core.Location(...at));
  assert.ok(core.World.getPlayers().add(p), "in the world");
  p.needsPlacement = false;
  p.setRegistered(true);
  const messages = [];
  const sender = p.getPacketSender();
  for (const name of ["sendMessage", "sendTypedMessage"]) {
    const real = sender[name].bind(sender);
    sender[name] = (...args) => { messages.push(plain(args.at(-1))); return real(...args); };
  }
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  for (const name of ["STRENGTH", "CONSTRUCTION", "HITPOINTS"]) p.getSkillManager().setLevel(core.Skill[name], 90);
  const animations = [];
  const animate = p.performAnimation.bind(p);
  p.performAnimation = (animation) => { animations.push(animation.getId()); return animate(animation); };
  const connection = new ClientConnection(channel);
  connection.player = p;
  p.getSession().setPlayer(p);
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
    p.setRegistered(false);
  });
  const f = {
    p, messages, animations,
    ticks(count = 1) {
      for (let tick = 0; tick < count; tick++) {
        connection.processTurnPackets();
        core.World.process();
        p.needsPlacement = false;
      }
    },
    /** `packets` in one tick, then the world runs `count` ticks. */
    async send(packets, count = 1) { await connection.dispatch([packets].flat()); f.ticks(count); },
    beside(location) {
      p.moveTo(new core.Location(location.getX(), location.getY(), location.getZ()));
      p.needsPlacement = false;
    },
    /** The player has only these: `pack` in the inventory, `weapon` and `shield` worn. */
    holds({ pack = [], weapon, shield }) {
      p.getInventory().resetItems();
      p.getEquipment().resetItems();
      for (const [slot, id] of [[core.Equipment.WEAPON_SLOT, weapon], [core.Equipment.SHIELD_SLOT, shield]]) {
        if (id) p.getEquipment().setItem(slot, new core.Item(id));
      }
      for (const [id, amount = 1] of pack.map((item) => [item].flat())) p.getInventory().adds(id, amount);
      core.EquipPacketListener.resetWeapon(p, true);
      core.BonusManager.update(p);
      messages.length = animations.length = 0;
    },
    /** What the player has: id -> amount, in the pack and worn. */
    all: () => [p.getInventory(), p.getEquipment()].map((container) => Object.fromEntries(container.getItems()
      .filter((item) => item?.getId() > 0).map((item) => [item.getId(), container.getAmount(item.getId())]))),
  };
  f.ticks(2);
  return f;
}

/** The packet of an object's option, by the option's name in the cache. */
function objectOption(object, name) {
  const actions = CacheDefinitions.getObject(object.getId()).actions;
  const index = actions.indexOf(name);
  assert.ok(index >= 0, `object ${object.getId()} has ${name}: ${actions}`);
  const at = object.getLocation();
  return { type: "object_option", id: object.getId(), x: at.getX(), y: at.getY(), clickType: index + 1 };
}

const PLACES = {
  "a Tempoross mast": {
    animations: { hammer: 3676, imcando: 8912 },
    refusal: "You need a hammer to repair the mast.",
    async open(t) {
      const f = actor(t, [3135, 2840, 0]);
      const cove = new Cove();
      cove.arrive(f.p, 0);
      cove.fight = new Fight(cove);
      cove.fight.setUp();
      t.after(() => { cove.leave(f.p); cove.end(); });
      const site = cove.fight.tethers.sites.find((each) => each.data.kind === "mast");
      return { f, ready() {
        site.broken = true;
        site.loc = cove.replaceLoc(site.loc, site.data.broken);
        const at = site.loc.getLocation();
        f.beside(new core.Location(at.getX(), at.getY() + 1, at.getZ()));
      }, click: () => f.send(objectOption(site.loc, "Repair"), 5), done: () => !site.broken };
    },
  },
  "a Pest Control barricade": {
    animations: { hammer: 3931, imcando: 8918 },
    refusal: "You'll need a hammer to make any repairs!",
    /** Every repair takes one log. */
    logs: 3,
    async open(t) {
      const boat = PestControl._test.BOATS.find((each) => each.key === "novice");
      const f = actor(t, [boat.waitingLocation.getX(), boat.waitingLocation.getY(), 0]);
      const match = new PestControl._test.PestControlMatch(boat, [f.p], () => {});
      t.after(() => match.finish?.(false));
      const state = [...match.structures.values()].find((each) => each.kind === "barricade");
      return { f, ready() {
        state.damage = 1;
        match.replaceStructure(state);
        const at = state.object.getLocation();
        f.beside(new core.Location(at.getX(), at.getY() + 1, 0));
      }, click: () => f.send(objectOption(state.object, "Repair"), 2), done: () => state.damage === 0 };
    },
  },
  "the gong of Bandos' big door": {
    animations: { hammer: 7214, imcando: 8949 },
    refusal: "You need a hammer to bang the gong.",
    async open(t) {
      const f = actor(t, [2852, 5333, 2]);
      const door = { getId: () => 26461, getLocation: () => new core.Location(2851, 5333, 2) };
      return { f, ready: () => f.beside(new core.Location(2852, 5333, 2)), click: () => f.send(objectOption(door, "Open"), 8),
        done: () => f.p.getLocation().getX() <= 2850 };
    },
  },
  "a Jewelled Crab": {
    animations: { hammer: 1755, imcando: 1755 },
    refusal: "You don't have a suitable weapon equipped for hammering the crab.",
    async open(t) {
      const { f, raid } = raidOf(t);
      const [crab] = raid.rooms.find((each) => each.key === "CRAB_PUZZLE").crabs;
      const option = CacheDefinitions.getNpc(7576).actions.indexOf("Smash") + 1;
      return { f, ready() {
        crab.setNpcTransformationId(7576);
        crab.getMovementQueue().setBlockMovement(true);
        const at = crab.getLocation();
        f.beside(new core.Location(at.getX() + 1, at.getY(), at.getZ()));
      }, click: () => f.send({ type: "npc_option", index: crab.getIndex(), clickType: option }, 1),
        done: () => crab.getNpcTransformationId() === 7577 };
    },
  },
  "a storage unit in the Chambers of Xeric": {
    animations: { hammer: null, imcando: null },
    refusal: "You need a hammer to build anything here.",
    async open(t) {
      const { f, raid } = raidOf(t);
      const [unit] = Storage.findUnits(raid);
      return { f, ready() {
        f.p.getPacketSender().sendInterfaceRemoval();
        const at = unit.getLocation();
        f.beside(new core.Location(at.getX(), at.getY() - 1, at.getZ()));
      }, click: () => f.send(objectOption(unit, "Build"), 2), done: () => f.p.getInterfaceId() === BUILD_MENU };
    },
  },
};

/** A started solo Challenge Mode raid, whose layout always has the crab room. */
function raidOf(t) {
  const f = actor(t, [1234, 3566, 0]);
  const party = new Party(f.p, { key: f.p.getUsername() });
  party.challenge = true;
  const raid = party.raid = new Raid(party);
  raid.enter(f.p);
  f.ticks(10);
  raid.start();
  t.after(() => raid.destroy());
  return { f, raid };
}

for (const [name, place] of Object.entries(PLACES)) {
  test(`${name} takes the Imcando hammer in either hand or in the pack, and still asks for a hammer`, async (t) => {
    const { f, ready, click, done } = await place.open(t);
    const also = place.logs ? [[I.LOGS, place.logs]] : [];
    const { hammer, imcando } = place.animations;
    for (const [how, held, animation] of [
      ["a hammer in the pack", { pack: [I.HAMMER] }, hammer],
      ["the Imcando hammer in the pack", { pack: [I.IMCANDO_HAMMER] }, imcando],
      ["its off-hand version in the pack", { pack: [I.IMCANDO_HAMMER_OFF_HAND_] }, imcando],
      ["the Imcando hammer wielded", { weapon: I.IMCANDO_HAMMER }, imcando],
      ["its off-hand version worn beside another weapon", { weapon: I.RUNE_SCIMITAR, shield: I.IMCANDO_HAMMER_OFF_HAND_ }, imcando],
    ]) {
      f.holds({ ...held, pack: [...held.pack ?? [], ...also] });
      ready();
      assert.equal(done(), false, `${how}: not done yet`);
      const [pack, worn] = f.all();
      await click();
      assert.equal(done(), true, `${how}: done; said ${f.messages}`);
      assert.ok(!f.messages.includes(place.refusal), `${how}: no refusal`);
      if (animation) assert.ok(f.animations.includes(animation), `${how}: animation ${animation} in ${f.animations}`);
      if (place.logs) pack[I.LOGS]--;
      assert.deepEqual(f.all(), [pack, worn], `${how}: the hammer stays`);
    }
    for (const [how, held] of [["nothing", {}], ["a noted hammer", { pack: [I.HAMMER + 1] }], ["a broken Imcando hammer", { pack: [25633] }]]) {
      f.holds({ ...held, pack: [...held.pack ?? [], ...also] });
      ready();
      const had = f.all();
      await click();
      assert.equal(done(), false, `${how}: refused`);
      assert.deepEqual(f.messages.filter((line) => line === place.refusal), [place.refusal], `${how}: ${f.messages}`);
      assert.ok(![hammer, imcando].some((id) => f.animations.includes(id)), `${how}: no animation`);
      assert.deepEqual(f.all(), had, `${how}: nothing used up`);
      f.p.getPacketSender().sendInterfaceRemoval();
    }
  });
}

test("every warhammer and the elder maul bang the gong, wielded or in the pack, each with its own animation", async (t) => {
  const { f, ready, click, done } = await PLACES["the gong of Bandos' big door"].open(t);
  const sequences = [
    [I.BRONZE_WARHAMMER, 7619], [I.IRON_WARHAMMER, 7620], [I.STEEL_WARHAMMER, 7621], [I.BLACK_WARHAMMER, 7622], [I.WHITE_WARHAMMER, 7623],
    [I.MITHRIL_WARHAMMER, 7624], [I.ADAMANT_WARHAMMER, 7625], [I.RUNE_WARHAMMER, 7626], [I.DRAGON_WARHAMMER, 7215],
    [26710, 9352], [28035, 10047], [I.ELDER_MAUL, 11129], [27100, 11130],
  ];
  for (const [id, animation] of sequences) {
    const { name } = CacheDefinitions.getItem(id);
    for (const held of [{ weapon: id }, { pack: [id] }, { weapon: id, pack: [I.HAMMER] }]) {
      f.holds(held);
      ready();
      const had = f.all();
      await click();
      assert.equal(done(), true, `${name}: inside; said ${f.messages}`);
      assert.equal(f.animations[0], animation, name);
      assert.deepEqual(f.all(), had, `${name} stays`);
    }
  }
  for (const held of [{ pack: [I.RUNE_WARHAMMER + 1] }, { weapon: I.RUNE_SCIMITAR }]) {
    f.holds(held);
    ready();
    await click();
    assert.equal(done(), false);
    assert.deepEqual(f.messages, ["You need a hammer to bang the gong."]);
  }
  f.p.getSkillManager().setLevel(core.Skill.STRENGTH, 69);
  f.holds({ weapon: I.DRAGON_WARHAMMER });
  ready();
  await click();
  assert.equal(done(), false);
  assert.deepEqual(f.messages, ["You need a Strength level of 70 to bang the gong."]);
});
