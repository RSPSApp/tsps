// Run after `yarn build`: node --test tests/hammer-places.test.cjs
// The places that take the Imcando hammer in either hand or in the pack as they take a hammer: a Tempoross mast, a Pest
// Control barricade, the gong of Bandos' big door, and the crabs and storage units of the Chambers of Xeric. Also what else
// swings there (warhammers, mauls, blunt weapons), each with its animation, and two of the places' other Wiki rules: the
// strongholds' levels can't be boosted, and a repair at Tempoross trains Construction only for the owner of a house.
// A whole world: every plugin loaded, a real Player, the native client packets and World.process ticks.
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
const CoxShared = require("../plugins/minigames/cox/Shared.ChambersOfXeric");
const Tempoross = require("../plugins/minigames/tempoross/Shared.Tempoross");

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
    /** The player has only these: `pack` in the inventory, `weapon`, `shield` and `ammunition` worn. */
    holds({ pack = [], weapon, shield, ammunition }) {
      p.getInventory().resetItems();
      p.getEquipment().resetItems();
      for (const [slot, id] of [[core.Equipment.WEAPON_SLOT, weapon], [core.Equipment.SHIELD_SLOT, shield],
        [core.Equipment.AMMUNITION_SLOT, ammunition]]) {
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
    uses: () => ({ id: I.LOGS, has: 3, takes: 1 }),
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
    animations: { hammer: 1755, imcando: 8915 },
    refusal: "You don't have a suitable weapon equipped for hammering the crab.",
    async open(t) {
      const { f, raid } = raidOf(t);
      const [crab] = raid.rooms.find((each) => each.key === "CRAB_PUZZLE").crabs;
      const option = CacheDefinitions.getNpc(7576).actions.indexOf("Smash") + 1;
      return { f, ready() {
        crab.setNpcTransformationId(7576);
        crab.getMovementQueue().setBlockMovement(true);
        f.p.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, 90);
        const at = crab.getLocation();
        f.beside(new core.Location(at.getX() + 1, at.getY(), at.getZ()));
      }, click: () => f.send({ type: "npc_option", index: crab.getIndex(), clickType: option }, 1),
        done: () => crab.getNpcTransformationId() === 7577 };
    },
  },
  "a storage unit in the Chambers of Xeric": {
    animations: { hammer: 3676, imcando: 8912 },
    refusal: "You need a hammer to build anything here.",
    /** The small unit takes two planks. */
    uses: () => ({ id: I.MALLIGNUM_ROOT_PLANK, has: 3, takes: 2 }),
    async open(t) {
      const { f, raid } = raidOf(t);
      raid.storageUnits = Storage.findUnits(raid);
      return { f, ready() {
        raid.storageTier = 0;
        raid.storageUnits = raid.storageUnits.map((unit) => CoxShared.replaceObject(raid.map, unit, 29769));
        const at = raid.storageUnits[0].getLocation();
        f.beside(new core.Location(at.getX(), at.getY() - 1, at.getZ()));
      }, async click() {
        await f.send(objectOption(raid.storageUnits[0], "Build"), 2);
        // The menu's first row is the small unit; it stands two ticks after the choice.
        if (f.p.getInterfaceId() === BUILD_MENU) await f.send({ type: "dialogue_continue", widgetId: (BUILD_MENU << 16) | 2, childIndex: 1 }, 4);
      }, done: () => raid.storageTier === 1 && raid.storageUnits[0].getId() === 29770 };
    },
  },
};

/** Every swing of the five places, by any tool: exactly the right one plays. */
const SWINGS = new Set([1755, 8915, 3676, 8912, 7049, 9351, 10046, 11127, 11128, 3931, 8918, 7214, 8949, 7215, 9352, 10047, 11129, 11130,
  7619, 7620, 7621, 7622, 7623, 7624, 7625, 7626]);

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
    const uses = place.uses?.();
    const also = uses ? Array(uses.has).fill(uses.id) : [];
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
      assert.deepEqual(f.animations.filter((id) => SWINGS.has(id)), [animation], `${how}: its animation, of ${f.animations}`);
      if (uses) pack[uses.id] -= uses.takes;
      assert.deepEqual(f.all(), [pack, worn], `${how}: the hammer stays`);
    }
    for (const [how, held] of [["nothing", {}], ["a noted hammer", { pack: [I.HAMMER + 1] }], ["a broken Imcando hammer", { pack: [25633] }]]) {
      f.holds({ ...held, pack: [...held.pack ?? [], ...also] });
      ready();
      const had = f.all();
      await click();
      assert.equal(done(), false, `${how}: refused`);
      assert.deepEqual(f.messages.filter((line) => line === place.refusal), [place.refusal], `${how}: ${f.messages}`);
      assert.deepEqual(f.animations.filter((id) => SWINGS.has(id)), [], `${how}: no animation`);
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
    // Ours: the cache has no gong animation for Statius's warhammers, so they show the plain hammer's.
    [I.STATIUSS_WARHAMMER, 7214], [27908, 7214],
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
  f.holds({ pack: [27910] });
  ready();
  await click();
  assert.equal(done(), true, `Statius's warhammer (bh)(inactive), which can't be wielded: inside; said ${f.messages}`);
  for (const held of [{ pack: [I.RUNE_WARHAMMER + 1] }, { weapon: I.RUNE_SCIMITAR }]) {
    f.holds(held);
    ready();
    await click();
    assert.equal(done(), false);
    assert.deepEqual(f.messages, ["You need a hammer to bang the gong."]);
  }
});

test("a storage unit goes up with the dragon warhammer, the elder maul or Statius's warhammer, wielded or in the pack, each with its own animation", async (t) => {
  const { f, ready, click, done } = await PLACES["a storage unit in the Chambers of Xeric"].open(t);
  const planks = [I.MALLIGNUM_ROOT_PLANK, I.MALLIGNUM_ROOT_PLANK];
  const builds = async (held, animation, how) => {
    f.holds({ ...held, pack: [...held.pack ?? [], ...planks] });
    ready();
    const xp = f.p.getSkillManager().getExperience(core.Skill.CONSTRUCTION);
    await click();
    assert.equal(done(), true, `${how}: built; said ${f.messages}`);
    assert.deepEqual(f.animations.filter((id) => SWINGS.has(id)), [animation], how);
    assert.equal(f.p.getInventory().getAmount(I.MALLIGNUM_ROOT_PLANK), 0, `${how}: the planks are used`);
    assert.ok(f.p.getSkillManager().getExperience(core.Skill.CONSTRUCTION) > xp, `${how}: Construction experience`);
  };
  for (const [id, animation] of [[I.DRAGON_WARHAMMER, 7049], [26710, 9351], [28035, 10046], [I.ELDER_MAUL, 11127], [27100, 11128], [I.STATIUSS_WARHAMMER, 3676]]) {
    const { name } = CacheDefinitions.getItem(id);
    await builds({ weapon: id }, animation, `${name} wielded`);
    await builds({ pack: [id] }, animation, `${name} in the pack`);
    await builds({ weapon: id, pack: [I.IMCANDO_HAMMER] }, animation, `${name} wielded, the Imcando hammer in the pack`);
    await builds({ pack: [id, I.IMCANDO_HAMMER] }, 8912, `${name} and the Imcando hammer in the pack`);
    await builds({ pack: [id, I.HAMMER] }, 3676, `${name} and a hammer in the pack`);
  }
});

test("a Jewelled Crab is smashed with any blunt weapon that has a crush bonus, and with the Wiki's own examples", async (t) => {
  const { f, ready, click, done } = await PLACES["a Jewelled Crab"].open(t);
  const smash = async (held) => {
    f.holds(held);
    ready();
    await click();
    return [done(), f.animations.filter((id) => SWINGS.has(id)), f.messages.filter((line) => line === PLACES["a Jewelled Crab"].refusal).length];
  };
  for (const id of [
    // Blunt with a crush bonus.
    I.TZHAAR_KET_OM, I.TZHAAR_KET_OM_T_, I.TZHAAR_KET_EM, I.HILL_GIANT_CLUB, I.BARRONITE_MACE, I.ROLLING_PIN, I.BONE_CLUB, I.RUNE_WARHAMMER,
    // The Wiki's examples.
    I.DRAGON_WARHAMMER, I.ELDER_MAUL, I.ABYSSAL_BLUDGEON, I.CURSED_GOBLIN_HAMMER, I.TORAGS_HAMMERS, I.GRANITE_MAUL, I.GRANITE_HAMMER,
    I.FRYING_PAN, I.MEAT_TENDERISER,
  ]) {
    const { name } = CacheDefinitions.getItem(id);
    assert.deepEqual(await smash({ weapon: id }), [true, [1755], 0], name);
    assert.deepEqual(await smash({ weapon: id, pack: [I.IMCANDO_HAMMER] }), [true, [1755], 0], `${name}, the Imcando hammer in the pack`);
    assert.deepEqual(await smash({ pack: [id] }), [false, [], 1], `${name} in the pack`);
  }
  // Blunt without a crush bonus, a crush bonus without being blunt, and neither.
  for (const id of [I.RUBBER_CHICKEN, I.DRAGON_MACE, I.RUNE_SCIMITAR]) {
    assert.deepEqual(await smash({ weapon: id }), [false, [], 1], CacheDefinitions.getItem(id).name);
  }
});

test("a stronghold asks for the real level 70 in Strength, Ranged and Agility, and for the current one in Hitpoints", async (t) => {
  const f = actor(t, [2852, 5333, 2]);
  const click = async (id, at, from) => {
    core.RegionManager.loadMapFiles(...from);
    f.beside(new core.Location(...from, 2));
    await f.send({ type: "object_option", id, x: at[0], y: at[1], clickType: 1 }, 12);
  };
  for (const [skill, held, id, at, from, refusal, through] of [
    ["STRENGTH", { pack: [I.HAMMER] }, 26461, [2851, 5333], [2852, 5333], "You need a Strength level of 70 to bang the gong.",
      () => f.p.getLocation().getX() <= 2850],
    ["RANGED", { weapon: I.RUNE_CROSSBOW, ammunition: I.MITH_GRAPPLE_2 }, 26380, [2871, 5270], [2872, 5269], "You need a Ranged level of 70 to cross here.",
      () => f.p.getLocation().getY() >= 5279],
    ["AGILITY", { pack: [I.ROPE] }, 26561, [2913, 5300], [2912, 5300], "You need an Agility level of 70 to climb down here.",
      () => f.p.getInventory().getAmount(I.ROPE) === 0],
  ]) {
    for (const [real, current, allowed] of [[69, 90, false], [70, 60, true]]) {
      f.p.getSkillManager().setLevel(core.Skill[skill], real);
      f.p.getSkillManager().setCurrentLevels(core.Skill[skill], current);
      f.holds(held);
      await click(id, at, from);
      assert.equal(through(), allowed, `${skill} ${current}/${real}: said ${f.messages}`);
      assert.equal(f.messages.includes(refusal), !allowed, `${skill} ${current}/${real}: ${f.messages}`);
    }
  }
  for (const [real, current, allowed] of [[69, 80, true], [70, 60, false]]) {
    f.p.getSkillManager().setLevel(core.Skill.HITPOINTS, real);
    f.p.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, current);
    f.holds({});
    await click(26518, [2885, 5333], [2885, 5332]);
    assert.equal(f.p.getLocation().getY() >= 5345, allowed, `HITPOINTS ${current}/${real}: said ${f.messages}`);
    assert.equal(f.messages.includes("You need a Hitpoints level of 70 to swim across."), !allowed);
  }
});

test("a repair at Tempoross trains Construction only for the owner of a house, and scores for everyone", async (t) => {
  const { f, ready, click, done } = await PLACES["a Tempoross mast"].open(t);
  const owns = () => { const request = { player: f.p }; PM.emitCustomEvent("construction:owns-house", request); return request.owns; };
  const repair = async () => {
    f.holds({ pack: [I.HAMMER] });
    ready();
    const xp = f.p.getSkillManager().getExperience(core.Skill.CONSTRUCTION), points = Tempoross.points(f.p);
    await click();
    assert.equal(done(), true, `repaired; said ${f.messages}`);
    assert.ok(f.messages.includes("You repair the mast."));
    return [f.p.getSkillManager().getExperience(core.Skill.CONSTRUCTION) - xp, Tempoross.points(f.p) - points];
  };
  assert.equal(owns(), false, "a new player has no house");
  assert.deepEqual(await repair(), [0, 40]);
  PM.emitCustomEvent("construction:grant-house", { player: f.p });
  assert.equal(owns(), true);
  assert.deepEqual(await repair(), [4 * 90, 40]);
});

test("the Torva anvil, Masori fortifying and the fishing crane take the Imcando hammer, and still ask for a hammer", async (t) => {
  const Forge = require("../plugins/bosses/nex/Forge.Nex");
  const Nex = require("../plugins/bosses/nex/Common.Nex");
  const Toa = require("../plugins/minigames/toa/Shared.TombsOfAmascut");
  const Crane = require("../plugins/world/FishingCrane.plugin");
  const f = actor(t, [3222, 3218, 0]);
  for (const name of ["SMITHING", "CRAFTING", "CONSTRUCTION"]) {
    f.p.getSkillManager().setLevel(core.Skill[name], 99);
    f.p.getSkillManager().setCurrentLevels(core.Skill[name], 99);
  }
  // Each place's own next step shows that it took the hammer.
  let asked = 0, refused = [];
  t.mock.method(Nex.api, "sendMultiChatboxPrompt", () => asked++);
  t.mock.method(Nex, "statement", (player, text) => refused.push(text));
  t.mock.method(Toa, "confirm", () => asked++);
  const places = {
    "the Torva anvil": {
      pack: [I.TORVA_FULL_HELM_DAMAGED_, I.BANDOSIAN_COMPONENTS], refusal: "You need a hammer to repair your Torva full helm.",
      click: () => Forge.smith({ player: f.p }), took: () => asked === 1,
    },
    "fortifying Masori": {
      pack: [I.MASORI_MASK, I.ARMADYLEAN_PLATE], refusal: "You need a hammer to fortify your armour.",
      click: () => f.send({ type: "inventory_use_on", slot: f.p.getInventory().getSlotForItemId(I.ARMADYLEAN_PLATE), itemId: I.ARMADYLEAN_PLATE,
        target: { kind: "inventory", slot: f.p.getInventory().getSlotForItemId(I.MASORI_MASK), itemId: I.MASORI_MASK } }, 1),
      took: () => asked === 1,
    },
    "the fishing crane": {
      pack: [], refusal: "You need a hammer to repair the fishing crane.",
      click: () => Crane._test.repair({ player: f.p, objectId: 27555, object: { getId: () => 27555 } }),
      took: () => f.messages.includes("You need three planks of the same type to repair the fishing crane."),
    },
  };
  for (const [name, place] of Object.entries(places)) {
    for (const [how, held] of [
      ["a hammer in the pack", { pack: [I.HAMMER] }],
      ["the Imcando hammer in the pack", { pack: [I.IMCANDO_HAMMER] }],
      ["the Imcando hammer wielded", { weapon: I.IMCANDO_HAMMER }],
      ["its off-hand version worn", { shield: I.IMCANDO_HAMMER_OFF_HAND_ }],
    ]) {
      f.holds({ ...held, pack: [...held.pack ?? [], ...place.pack] });
      asked = 0;
      refused = [];
      await place.click();
      assert.equal(place.took(), true, `${name}, ${how}: said ${f.messages} ${refused}`);
      assert.ok(![...f.messages, ...refused].includes(place.refusal), `${name}, ${how}`);
    }
    f.holds({ pack: place.pack });
    asked = 0;
    refused = [];
    await place.click();
    assert.equal(place.took(), false, `${name} with no hammer`);
    assert.ok([...f.messages, ...refused].includes(place.refusal), `${name} with no hammer: ${f.messages} ${refused}`);
  }
});
