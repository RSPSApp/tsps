// Run after `yarn build`: node --test tests/barbarian-pyre-ship.test.cjs
// A real Player uses logs on the cache's pyre site by Otto's Grotto (decoded item-on-loc and the
// Construct option), and the boat is built on the site's own boat station with the recorded
// station sequence (rsprox_transcripts 242/920531, 243/921356, 243/921978, 243/923369, 243/923548):
// carved log 25288, +4 carved log 25289, +4 pyre boat 25290, +4 bones 25291, +4 on fire 25292 with
// the spirit, +6 launched 25293, +2 ready 25294, +2 sinking 25295, +1 the empty station 25287.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const SITE = { x: 2503, y: 3499 };
const STATION = { x: 2503, y: 3498 };
const START = { x: 2502, y: 3501 };
const LOGS = 1511, CHEWED = 11338, MANGLED = 11337, TINDERBOX = 590, BRONZE_AXE = 1351;

let core, T, L;
let nextIndex = 1700;
const errors = [];
const originalError = console.error, originalWarn = console.warn;
before(async () => {
  console.error = (...args) => { errors.push(args.map(String).join(" ")); originalError(...args); };
  console.warn = (...args) => {
    if (String(args[0]).includes("hook threw")) errors.push(args.map(String).join(" "));
    originalWarn(...args);
  };
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(STATION.x, STATION.y);
  PM.emitServerStartup({});
  T = require("../plugins/skills/firemaking/BarbarianPyres.plugin")._test;
  // The cache's own names, so the expectations do not lean on the plugin's constants.
  const loc = (name) => core.CacheDefinitions.getLocId(name);
  L = {
    PYRE_SITE: loc("brut_burned_ground"), BOAT_STATION: loc("brut_pyre_boat_station_unused"),
    CARVED_LOG: loc("brut_pyre_boat_station_stage1"), CARVED_LOG_SHAPED: loc("brut_pyre_boat_station_stage2"),
    PYRE_BOAT: loc("brut_pyre_boat_station_stage3"), PYRE_BOAT_BONES: loc("brut_pyre_boat_station_stage3_bones"),
    PYRE_LIT: loc("brut_pyre_boat_station_on_fire"), PYRE_LAUNCHED: loc("brut_pyre_boat_station_launched"),
    PYRE_READY: loc("brut_pyre_boat_station_ready"), PYRE_SINKING: loc("brut_pyre_boat_station_sink"),
  };
  assert.equal(core.ObjectDefinition.forId(L.PYRE_SITE).getName(), "Pyre site");
  assert.equal(core.ObjectDefinition.forId(L.BOAT_STATION).getName(), "Boat station");
});
after(() => {
  try { PM.emitServerShutdown({}); assert.deepEqual(errors, []); }
  finally { console.error = originalError; console.warn = originalWarn; }
});

function turn(f) {
  f.p.resetUpdating();
  core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
  core.TaskManager.process();
  f.c.processTurnPackets();
  const queue = f.p.getMovementQueue();
  queue.beginCycle();
  queue.processEntityPursuit();
  if (queue.hasPendingWork()) queue.process();
  core.TaskManager.processWalkTo(f.p.getIndex());
}

const tile = ({ x, y }) => new core.Location(x, y, 0);
const stationId = () => {
  const shown = core.ObjectManager.objectsAt(tile(STATION)).filter((o) => o.getType() === 10);
  if (shown.length) return shown.at(-1).getId();
  return core.MapObjects.getObjectsAt(tile(STATION), null).find((o) => o.getType() === 10)?.getId();
};
const siteStands = () => core.MapObjects.getObjectsAt(tile(SITE), null).some((o) => o.getId() === L.PYRE_SITE)
  && core.ObjectManager.objectsAt(tile(SITE)).every((o) => o.getId() === L.PYRE_SITE || o.getType() !== 22);
const spiritsNear = (id) => [...core.World.getNpcs(), ...core.World.getAddNPCQueue()].filter((n) => n && n.getId() === id);

function actor(t, inventory) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel)), c = new ClientConnection(channel);
  c.player = p;
  p.getSession().setPlayer(p);
  p.getSession().setTurnPacketProcessor(() => c.processTurnPackets());
  p.setUsername("pyre" + nextIndex++);
  p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(p), true);
  const index = p.getIndex();
  t.after(() => {
    try { PM.emitPlayerDisconnect({ player: p, username: p.getUsername() }); }
    finally {
      try { PM.emitPlayerLogout({ player: p, username: p.getUsername() }); }
      finally {
        p.getMovementQueue().reset();
        p.getMovementQueue().walkToReset();
        core.TaskManager.cancelTasks(p);
        core.TaskManager.cancelTasks(index);
        core.World.getPlayers().remove(p);
      }
    }
    // Leave the station as the map has it for the next test.
    for (let n = 0; n < 30 && T.pyres.size > 0; n++) core.TaskManager.process();
    assert.equal(T.pyres.size, 0);
    assert.equal(stationId(), L.BOAT_STATION);
  });
  p.moveTo(tile(START));
  p.setNeedsPlacement(false);
  const skills = p.getSkillManager();
  for (const skill of [core.Skill.CRAFTING, core.Skill.FIREMAKING]) {
    skills.setMaxLevels(skill, 60, false).setExperiences(skill, core.SkillManager.getExperienceForLevel(60), false).setCurrentLevel(skill, 60, false);
  }
  const inv = p.getInventory();
  for (const id of inventory) inv.add(new core.Item(id, 1), false);
  const messages = [];
  t.mock.method(p, "sendMessage", function(text) { messages.push(String(text)); });
  return { p, c, inv, messages, xp: (skill) => skills.getExperience(skill) };
}

async function useOnSite(f, itemId, site = SITE) {
  const slot = f.inv.getSlotForItemId(itemId);
  assert.ok(slot >= 0);
  await f.c.dispatch([{ type: "inventory_use_on", slot, itemId, target: { kind: "loc", id: L.PYRE_SITE, x: site.x, y: site.y } }]);
  for (let n = 0; n < 20 && f.messages.length === 0; n++) turn(f);
}

test("logs used on a pyre site build, burn and sink a chewed-bones ship on the site's boat station", async (t) => {
  assert.equal(stationId(), L.BOAT_STATION);
  const f = actor(t, [BRONZE_AXE, LOGS, CHEWED, TINDERBOX]);
  const craft = f.xp(core.Skill.CRAFTING), fire = f.xp(core.Skill.FIREMAKING);

  await useOnSite(f, LOGS);
  assert.deepEqual(f.messages, ["You place the logs on the pyre."]);
  assert.equal(f.inv.getAmount(LOGS), 0);
  assert.equal(f.xp(core.Skill.CRAFTING) - craft, 10);
  assert.equal(stationId(), L.CARVED_LOG, "the boat is carved on the station, not on the site");
  assert.ok(siteStands(), "the pyre site keeps its Construct loc");

  const seen = [];
  let peaceful = null, peacefulTick = -1, groundReward = false;
  for (let n = 1; n <= 27; n++) {
    turn(f);
    seen.push([n, stationId()]);
    const spirit = spiritsNear(core.NpcIdentifiers.PEACEFUL_BARBARIAN_SPIRIT).find((s) => s.getOwner?.() === f.p);
    if (spirit && !peaceful) { peaceful = spirit; peacefulTick = n; }
    if (n === 12) {
      assert.equal(f.inv.getAmount(CHEWED), 0, "the bones go on the boat");
      assert.equal(f.xp(core.Skill.FIREMAKING), fire);
    }
    if (n === 16) {
      assert.equal(f.xp(core.Skill.FIREMAKING) - fire, 40);
      assert.equal(f.inv.getAmount(TINDERBOX), 1);
      groundReward = f.messages.some((m) => m.startsWith("A peaceful spirit leaves you "));
    }
    if (n === 22) assert.equal(peaceful?.isRegistered(), false, "the spirit leaves as the boat launches");
  }
  const changes = seen.filter(([n, id], i) => i === 0 || id !== seen[i - 1][1]);
  assert.deepEqual(changes, [
    [1, L.CARVED_LOG], [4, L.CARVED_LOG_SHAPED], [8, L.PYRE_BOAT], [12, L.PYRE_BOAT_BONES], [16, L.PYRE_LIT],
    [22, L.PYRE_LAUNCHED], [24, L.PYRE_READY], [26, L.PYRE_SINKING], [27, L.BOAT_STATION],
  ]);
  assert.equal(peacefulTick, 16, "the peaceful spirit rises as the boat is lit");
  assert.ok(groundReward);
  assert.deepEqual(f.messages.slice(0, 3), ["You place the logs on the pyre.", "You place the bones on the pyre.", "You light the pyre."]);
  assert.equal(T.pyres.size, 0);
  assert.ok(siteStands());
});

test("the Construct option on the other site of the pair uses the same station; a second ship waits", async (t) => {
  const f = actor(t, [BRONZE_AXE, LOGS, MANGLED, TINDERBOX]);
  const other = actor(t, [BRONZE_AXE, LOGS, CHEWED, TINDERBOX]);
  await f.c.dispatch([{ type: "object_option", id: L.PYRE_SITE, x: STATION.x, y: STATION.y, clickType: 1 }]);
  for (let n = 0; n < 20 && f.messages.length === 0; n++) turn(f);
  assert.deepEqual(f.messages, ["You place the logs on the pyre."]);
  assert.equal(stationId(), L.CARVED_LOG);

  await useOnSite(other, LOGS);
  assert.deepEqual(other.messages, ["There is already a pyre here."]);
  assert.equal(other.inv.getAmount(LOGS), 1);

  // The other player's walk ran turns too, so follow the station rather than a tick count.
  let ferocious = null;
  for (let n = 0; n < 20 && stationId() !== L.PYRE_LIT; n++) {
    assert.equal(spiritsNear(core.NpcIdentifiers.FEROCIOUS_BARBARIAN_SPIRIT).some((s) => s.getOwner?.() === f.p), false);
    turn(f);
  }
  assert.equal(stationId(), L.PYRE_LIT);
  ferocious = spiritsNear(core.NpcIdentifiers.FEROCIOUS_BARBARIAN_SPIRIT).find((s) => s.getOwner?.() === f.p) ?? null;
  // 243/921978: the ferocious spirit appears on the builder's own tile.
  assert.ok(ferocious?.getLocation().equals(f.p.getLocation()), `ferocious spirit at ${ferocious?.getLocation()}`);
  assert.equal(f.inv.getAmount(MANGLED), 0);
  assert.ok(ferocious?.isRegistered(), "mangled bones raise the ferocious spirit as the boat is lit");
  t.after(() => { if (ferocious?.isRegistered()) PM.removeNpc(ferocious); });
});

test("constructing needs bones and a tinderbox or bow, and takes nothing without them", async (t) => {
  const f = actor(t, [BRONZE_AXE, LOGS, TINDERBOX]);
  await useOnSite(f, LOGS);
  assert.deepEqual(f.messages, ["You need some chewed or mangled bones to put on the pyre."]);
  assert.equal(f.inv.getAmount(LOGS), 1);
  assert.equal(stationId(), L.BOAT_STATION);

  const g = actor(t, [BRONZE_AXE, LOGS, CHEWED]);
  await useOnSite(g, LOGS);
  assert.deepEqual(g.messages, ["You need a tinderbox or a bow to light the pyre."]);
  assert.equal(g.inv.getAmount(LOGS), 1);
  assert.equal(g.inv.getAmount(CHEWED), 1);
  assert.equal(stationId(), L.BOAT_STATION);
});

// Wiki, Barbarian Training: "The player must kill the spirit before building another pyre ship."
const ALIVE = "You must defeat the ferocious barbarian spirit before you can build another pyre ship.";
const ENDINGS = {
  "is killed": (f, spirit) => {
    spirit.setHitpoints(0);
    spirit.appendDeath();
    turn(f);
  },
  "has gone by itself": (f, spirit) => {
    for (let n = 0; n < 300 && spirit.isRegistered(); n++) turn(f);
    assert.equal(spirit.isRegistered(), false, "gone after three minutes");
  },
  "has killed its builder": (f) => {
    f.p.setHitpoints(0);
    f.p.appendDeath();
    for (let n = 0; n < 20 && f.p.getHitpoints() <= 0; n++) turn(f);
    assert.ok(f.p.getHitpoints() > 0, "respawned");
    for (let n = 0; n < 3; n++) turn(f);
    f.p.moveTo(tile(START));
  },
  "saw its builder log out": (f) => PM.emitPlayerDisconnect({ player: f.p, username: f.p.getUsername() }),
};
for (const [ending, end] of Object.entries(ENDINGS)) {
  test(`a living ferocious spirit holds up its builder's next ship until it ${ending}`, async (t) => {
    const f = actor(t, [BRONZE_AXE, LOGS, MANGLED, TINDERBOX]);
    await useOnSite(f, LOGS);
    for (let n = 0; n < 27; n++) turn(f);
    assert.equal(stationId(), L.BOAT_STATION);
    const spirit = spiritsNear(core.NpcIdentifiers.FEROCIOUS_BARBARIAN_SPIRIT).find((s) => s.getOwner?.() === f.p);
    assert.ok(spirit?.isRegistered());
    t.after(() => { if (spirit.isRegistered()) PM.removeNpc(spirit); });

    const restock = () => {
      for (const id of [BRONZE_AXE, LOGS, CHEWED, TINDERBOX]) if (!f.inv.contains(id)) f.inv.add(new core.Item(id, 1), false);
      f.messages.length = 0;
    };
    restock();
    await useOnSite(f, LOGS);
    assert.deepEqual(f.messages, [ALIVE]);
    assert.equal(f.inv.getAmount(LOGS), 1);
    assert.equal(stationId(), L.BOAT_STATION);
    // Another player is not held up by it.
    const other = actor(t, [BRONZE_AXE, LOGS, CHEWED, TINDERBOX]);
    await useOnSite(other, LOGS);
    assert.deepEqual(other.messages, ["You place the logs on the pyre."]);
    for (let n = 0; n < 27; n++) turn(other);

    end(f, spirit);
    restock();
    await useOnSite(f, LOGS);
    assert.deepEqual(f.messages, ["You place the logs on the pyre."]);
  });
}

// All six recorded peaceful ships: the spirit rises on one tile per station (2503,3499 for the
// face-0 station at 2503,3498), whichever site of the pair was used.
test("the peaceful spirit and its reward appear on the station's spirit tile when the other site is used", async (t) => {
  const f = actor(t, [BRONZE_AXE, LOGS, CHEWED, TINDERBOX]);
  const drops = [];
  const registerNonGlobals = core.ItemOnGroundManager.registerNonGlobals;
  t.mock.method(core.ItemOnGroundManager, "registerNonGlobals", function(player, item, location, ...rest) {
    if (player === f.p) drops.push(location.clone());
    return registerNonGlobals.call(this, player, item, location, ...rest);
  });
  await useOnSite(f, LOGS, STATION);
  assert.deepEqual(f.messages, ["You place the logs on the pyre."]);
  let peaceful = null;
  for (let n = 0; n < 20 && !peaceful; n++) {
    turn(f);
    peaceful = spiritsNear(core.NpcIdentifiers.PEACEFUL_BARBARIAN_SPIRIT).find((s) => s.getOwner?.() === f.p) ?? null;
  }
  assert.ok(peaceful, "the peaceful spirit rises");
  assert.deepEqual([peaceful.getLocation().getX(), peaceful.getLocation().getY()], [SITE.x, SITE.y]);
  assert.deepEqual(drops.map((d) => [d.getX(), d.getY()]), [[SITE.x, SITE.y]]);
});

// Normal world 9d2729d2b4e6440a9ecc7e8781d5c267, ticks 9387–9405.
// Compare against the station stages: the first carved log lasts 3 or 4 ticks across captures.
for (const [option, axe, carve] of [["Construct", BRONZE_AXE, 6744], ["Use logs", 1359, 6738]]) {
  test(`${option} animates the builder at each carve and when lighting starts (#6439)`, async t => {
    const f = actor(t, [axe, LOGS, CHEWED, TINDERBOX]);
    const seen = [];
    const perform = f.p.performAnimation.bind(f.p);
    t.mock.method(f.p, "performAnimation", animation => {
      perform(animation);
      if (animation.getId() === carve || animation.getId() === 733) {
        seen.push([stationId(), f.p.getAnimation().getId(), f.p.getAnimation().getDelay()]);
      }
    });
    if (option === "Construct") {
      await f.c.dispatch([{ type: "object_option", id: L.PYRE_SITE, ...SITE, clickType: 1 }]);
      for (let n = 0; n < 20 && !f.messages.length; n++) turn(f);
    } else await useOnSite(f, LOGS);
    assert.equal(stationId(), L.CARVED_LOG);
    for (let n = 0; n < 27; n++) turn(f);
    assert.equal(stationId(), L.BOAT_STATION);
    assert.deepEqual(seen, [
      [L.CARVED_LOG, carve, 0], [L.CARVED_LOG_SHAPED, carve, 1],
      [L.PYRE_BOAT, carve, 2], [L.PYRE_BOAT_BONES, 733, 0],
    ]);
  });
}
