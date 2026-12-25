// Run after `yarn build`: node --test tests/eldritch-nightmare-staff-invocate.test.cjs
// The eldritch nightmare staff's Invocate with and without an autocast spell, in play (Wiki, revision 15373601): who stays
// where after it, and which flying monsters it reaches. Every plugin loaded, a player who logged in, the special orb and
// the Attack option clicked as the client sends them, and real World ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("eldritch-nightmare-staff-invocate");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");

let core, I, S;
let next = 0;
/** Each player's hits, as they are queued. */
const queued = new WeakMap();

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  S = core.Skill;
  core.RegionManager.init();
  ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  const api = PM.createApi("InvocateTest");
  api.onCustomEvent("combat:hit-queued", ({ player, hit }) => { queued.get(player)?.push(hit); });
});

const channel = () => ({
  kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true, isOpen() { return this.readyState === 1; },
  send: () => true, onData() {}, onError() {}, onClose() {}, close() { this.readyState = 3; this.connected = false; }, disconnect() { this.close(); },
});
const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };
const LAWN = [3205, 3225, 0]; // Lumbridge, with room to the east
const EYRIE = [2870, 5300, 2]; // the God Wars Dungeon, on flat ground

/** A player who has just logged in, wielding the staff. */
async function enter(t, { autocast = null } = {}) {
  const weapon = I.ELDRITCH_NIGHTMARE_STAFF;
  const name = `invocate${next++}`;
  const connection = new ClientConnection(channel());
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: true, profile: "main",
    passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  PM.emitCustomEvent("account:skip-onboarding", { player });
  player.setAttribute("tutorial-island:progress", 1000);
  for (const skill of [S.ATTACK, S.DEFENCE, S.MAGIC, S.HITPOINTS, S.PRAYER]) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  const place = ([x, y, z = 0]) => {
    core.RegionManager.loadMapFiles(x, y, true);
    player.moveTo(new core.Location(x, y, z));
    player.needsPlacement = false;
  };
  place(LAWN);
  player.setAutoRetaliate(false);
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  t.after(() => { World.getPlayers().remove(player); core.TaskManager.cancelTasks(player); });
  player.getInventory().setItem(0, new core.Item(weapon, 1));
  await connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: 0, itemId: weapon, option: "Wield", optionIndex: 2 }]);
  ticks(1);
  assert.equal(player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT]?.getId(), weapon, "wielded");
  if (autocast) {
    player.getInventory().setItem(1, new core.Item(I.FIRE_RUNE, 1000));
    player.getInventory().setItem(2, new core.Item(I.AIR_RUNE, 1000));
    player.getInventory().setItem(3, new core.Item(I.DEATH_RUNE, 1000));
    core.Autocasting.setAutocast(player, autocast);
  }
  ticks(3);
  const lines = [], hits = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (line) => { lines.push(line); return send(line); };
  queued.set(player, hits);
  let from = player.getLocation().getX();
  const c = {
    player, lines, hits, place,
    mark: () => { from = player.getLocation().getX(); hits.length = lines.length = 0; },
    x: () => player.getLocation().getX() - from,
    attack: (npc) => connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 2 }]),
    orb: () => {
      const orb = core.CacheDefinitions.getComponentId("orbs:specbutton");
      return connection.dispatch([{ type: "widget_action", widgetId: orb, groupId: orb >>> 16, childId: orb & 0xffff, slot: -1, buttonNum: 1 }]);
    },
    /** The special orb, then Attack. */
    special: async (npc = c.npc) => {
      player.setSpecialPercentage(100);
      await c.orb();
      await c.attack(npc);
    },
  };
  return c;
}

/** As `enter`, with a monster `distance` tiles to the east. */
async function facing(t, npcId, { distance = 7, ...player } = {}) {
  const c = await enter(t, player);
  const [x, y, z] = LAWN;
  c.npc = core.NPC.create(npcId, new core.Location(x + distance, y, z));
  c.npc.setHitpoints(500);
  c.npc.getMovementQueue().setBlockMovement?.(true);
  World.getNpcs().add(c.npc);
  t.after(() => World.getNpcs().remove(c.npc));
  return c;
}

test("without an autocast spell Invocate leaves the caster where they stand", async (t) => {
  const c = await facing(t, core.NpcIdentifiers.HILL_GIANT);
  await c.special();
  for (let tick = 0; tick < 12; tick++) {
    ticks(1);
    assert.equal(c.x(), 0, `tick ${tick + 1}`);
  }
  assert.equal(c.hits.length, 1, "one special and no melee blow after it");
  assert.equal(c.player.getSpecialPercentage(), 45);
});

/** The fight after the special, 12 ticks of it: how many ticks after the special each hit was made, and its style. */
async function fight(c) {
  await c.special();
  const at = [];
  for (let tick = 0; tick < 12; tick++) {
    const before = c.hits.length;
    ticks(1);
    if (c.hits.length > before) at.push(tick);
    assert.equal(c.x(), 0);
  }
  return [at.map((tick) => tick - at[0]), c.hits.map((hit) => hit.getCombatType())];
}

test("beside the target the caster goes on hitting it with the staff", async (t) => {
  const { MAGIC, MELEE } = core.CombatType;
  assert.deepEqual(await fight(await facing(t, core.NpcIdentifiers.HILL_GIANT, { distance: 1 })), [[0, 5, 10], [MAGIC, MELEE, MELEE]]);
});

test("with an autocast spell the fight goes on from the same tile", async (t) => {
  const { MAGIC } = core.CombatType;
  const c = await facing(t, core.NpcIdentifiers.HILL_GIANT, { autocast: core.CombatSpells.FIRE_BLAST });
  assert.deepEqual(await fight(c), [[0, 5, 10], [MAGIC, MAGIC, MAGIC]], "the special, then a spell every 5 ticks");
});

/** Every flying monster with a rule against melee: how the player comes to stand near it, and the line they are told. */
const FLYERS = {
  "an aviansie": {
    line: "The Aviansie is flying too high for you to attack using melee.",
    stage: (t, c) => spawnFor(t, c, core.NpcIdentifiers.AVIANSIE, EYRIE),
  },
  "the Armadylean guard": {
    line: "It's flying too high to hit using melee.",
    stage: (t, c) => spawnFor(t, c, core.NpcIdentifiers.ARMADYLEAN_GUARD, LAWN),
  },
  Vespula: { line: "The creature is flying too high for you to attack using melee.", stage: (t, c) => vespulaRoom(t, c).vespula },
  "a vespine soldier": {
    line: "The creature is flying too high for you to attack using melee.",
    stage: (t, c) => {
      const room = vespulaRoom(t, c);
      room.burst(room.grubs[0]);
      return room.grubs[0].__coxSoldier;
    },
  },
  "the Archive's Guardian": {
    line: "It's flying too high to hit using melee.",
    stage: (t, c) => {
      const Raid = require("../plugins/minigames/tfa/RaidState.FracturedArchive");
      const { PHASE } = require("../plugins/minigames/tfa/Guardian.FracturedArchive");
      c.place([4127, 5574, 0]);
      core.RegionManager.loadMapFiles(4184, 5535, true);
      require("../plugins/minigames/tfa/Parties.FracturedArchive").create(c.player);
      const raid = Raid.begin(c.player);
      t.after(() => raid.dispose());
      raid.enter(c.player);
      ticks(10);
      raid.room.start();
      for (let i = 0; i < 30 && raid.room.phase !== PHASE.FLYING; i++) ticks(1);
      assert.equal(raid.room.phase, PHASE.FLYING);
      return raid.room.guardian;
    },
  },
};
function spawnFor(t, c, id, [x, y, z]) {
  c.place([x, y, z]);
  const npc = core.NPC.create(id, new core.Location(x + 7, y, z));
  npc.setHitpoints(500);
  npc.getMovementQueue().setBlockMovement?.(true);
  World.getNpcs().add(npc);
  t.after(() => World.getNpcs().remove(npc));
  return npc;
}
/** Vespula's room in a started raid. */
function vespulaRoom(t, c) {
  const Raid = require("../plugins/minigames/cox/RaidState.ChambersOfXeric");
  const { Party } = require("../plugins/minigames/cox/Parties.ChambersOfXeric");
  c.place([1234, 3566, 0]);
  const party = new Party(c.player, { key: c.player.getUsername() });
  party.challenge = true; // its layout has every room
  const raid = new Raid.Raid(party);
  party.raid = raid;
  raid.build();
  raid.players.add(c.player);
  c.player.setAttribute(Raid.ATTR_RAID, raid);
  raid.map.enter(c.player);
  raid.start();
  t.after(() => raid.destroy());
  const room = raid.rooms.find((each) => each.key === "VESPULA");
  room.enter(c.player);
  return room;
}
/** On the west side of a large or moving monster. */
function standBeside(c, npc) {
  const at = npc.getLocation();
  c.player.moveTo(new core.Location(at.getX() - 1, at.getY(), at.getZ()));
  c.player.needsPlacement = false;
  c.player.setHitpoints(99);
}

for (const [name, { line, stage }] of Object.entries(FLYERS)) {
  test(`Invocate reaches ${name} only with an autocast spell chosen`, async (t) => {
    for (const autocast of [null, core.CombatSpells.FIRE_BLAST]) {
      const c = await enter(t, { autocast });
      const npc = stage(t, c);
      if (npc.getLocation().getDistance(c.player.getLocation()) > 7) standBeside(c, npc);
      c.mark();
      await c.special(npc);
      ticks(3);
      const seen = [c.hits.length, c.lines.includes(line), c.player.getSpecialPercentage()];
      assert.deepEqual(seen, autocast ? [1, false, 45] : [0, true, 100], `${autocast ? "with" : "without"} one: ${c.lines.join(" | ")}`);
    }
  });
}

test("Invocate hurts Dawn only with an autocast spell chosen", async (t) => {
  const Roof = require("../plugins/bosses/grotesqueguardians/Roof.GrotesqueGuardians");
  const { data } = require("../plugins/bosses/grotesqueguardians/Common.GrotesqueGuardians");
  for (const autocast of [null, core.CombatSpells.FIRE_BLAST]) {
    const c = await enter(t, { autocast });
    c.place(data.roof.outside);
    c.place(data.roof.arrive);
    const roof = Roof.goUp(c.player);
    t.after(() => Roof.leaveRoof(c.player));
    roof.standGuardians();
    roof.start(data.bell.quick);
    ticks(8); // she turns to the player first
    assert.ok(roof.fight.vulnerable(roof.dawn), "her phase");
    standBeside(c, roof.dawn);
    c.mark();
    await c.special(roof.dawn);
    ticks(3);
    assert.equal(c.hits.length, 1, c.lines.join(" | "));
    assert.equal(c.hits[0].getBlockedDamage() !== undefined, !autocast, "blocked, as the staff's melee is");
    if (!autocast) assert.equal(c.hits[0].getTotalDamage(), 0);
  }
});
