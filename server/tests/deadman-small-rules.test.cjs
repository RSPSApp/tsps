// Run after `yarn build`: node --test tests/deadman-small-rules.test.cjs
// Small Deadman rules: looting bag, minigame teleports (DeadmanMode:enabled, a real Deadman character).
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, afterEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const NIMBLENESS = 30676;
const STOCKPILING = 30679;
const ACCUMULATION = 30682;
const realRandom = Math.random;
let core;
let next = 9300;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.pluginConfigCache = { "DeadmanMode:enabled": true };
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));
afterEach(() => { Math.random = realRandom; });

/** A real character of `profile` with no PvP protection left, holding `charms`. */
function character(t, charms = [], profile = "deadman") {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`charmsmall-${next}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(3200, 3200, 0));
  player.setProfile(profile);
  player.setAttribute("deadman:protection-end-online", 0);
  for (const id of charms) player.getInventory().add(new core.Item(id), false);
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  return player;
}

const ask = (name, request) => { PM.emitCustomEvent(name, request); return request; };
const where = (p, x, y) => p.setLocation(new core.Location(x, y, 0));

test("the permanent Deadman world announces itself as live's does (rsprox 241/911399)", () => {
  assert.deepEqual(core.GameConstants.WORLD_TYPE, { label: "DEADMAN PERMANENT", flags: 1 << 29, activity: "Deadman - Permanent" });
});

test("the client's cached world flags carry the Deadman bit, a main character's stay (rsprox 241/911399)", (t) => {
  assert.equal(ask("world:map-flags", { player: character(t), flags: 4 }).flags, 4 | (1 << 29));
  assert.equal(ask("world:map-flags", { player: character(t, [], "main"), flags: 4 }).flags, 4);
});

test("the PvP overlay is told the minutes of protection left and whether the player is in the Wilderness", (t) => {
  const id = (name) => core.CacheDefinitions.getVarbitId(name);
  const p = character(t);
  const shown = () => {
    core.AreaManager.process(p);
    PM.emitPlayerProcess({ player: p });
    return ["deadman_protection_left", "inside_wilderness", "deadman_inwilderness"].map((name) => p.getPacketSender().getVarbit(id(name)));
  };
  const online = ask("account:play-time", { player: p, milliseconds: null }).milliseconds;
  p.setAttribute("deadman:protection-end-online", online + 12 * 60 * 60 * 1000);
  assert.deepEqual(shown(), [720, 0, 0], "241/911399 tick 39");
  p.setAttribute("deadman:protection-end-online", online + (12 * 60 - 1) * 60 * 1000);
  assert.deepEqual(shown(), [719, 0, 0], "a minute later: tick 139");
  where(p, 3100, 3600);
  assert.deepEqual(shown(), [719, 1, 1], "both together: 241/911427");
  where(p, 3200, 3300);
  p.setAttribute("deadman:protection-end-online", 0);
  assert.deepEqual(shown(), [0, 0, 0]);
});

test("the looting bag takes items anywhere outside the guarded zones and nowhere inside them", (t) => {
  const p = character(t);
  where(p, 3200, 3300); // Lumbridge Swamp, no Wilderness
  assert.equal(ask("looting-bag:usable", { player: p, usable: false, message: "x" }).usable, true);
  where(p, 3213, 3428); // Varrock
  const inside = ask("looting-bag:usable", { player: p, usable: true, message: "x" });
  assert.equal(inside.usable, false);
  assert.equal(inside.message, "You can't put items in the looting bag in a guarded area.");
  p.setLocation(new core.Location(3213, 3428, 1)); // upstairs is inside too
  assert.equal(ask("looting-bag:usable", { player: p, usable: true, message: "x" }).usable, false);
  const main = character(t, [], "main");
  where(main, 3213, 3428);
  assert.deepEqual(ask("looting-bag:usable", { player: main, usable: true, message: "x" }), { player: main, usable: true, message: "x" });
});

test("the minigame teleports are closed to Deadman characters", (t) => {
  assert.equal(ask("minigame-teleport:allowed", { player: character(t), allowed: true }).allowed, false);
  assert.equal(ask("minigame-teleport:allowed", { player: character(t, [], "main"), allowed: true }).allowed, true);
});

test("no food off the floor within 15 ticks of being hit, and no wild yews, magics or flax in guarded zones", (t) => {
  const p = character(t);
  const sent = [];
  p.sendMessage = (m) => sent.push(m);
  const pick = (ticks, groundItemId) => {
    p.getCombat().ticksSinceAttackedByPlayer = () => ticks;
    const event = { player: p, groundItem: { getItem: () => ({ getId: () => 0 }) }, groundItemId, clickType: 3, location: { x: 3200, y: 3200, z: 0 }, handled: false };
    PM.emitGroundItemPickup(event);
    return sent.splice(0).includes("You can't pick that up so soon after combat.");
  };
  assert.equal(pick(14, core.ItemIds.SHARK), true);
  assert.equal(pick(15, core.ItemIds.SHARK), false);
  assert.equal(pick(1, core.ItemIds.COINS), false);
  const id = (name) => { for (let i = 1000; i < 20000; i++) if (core.ObjectDefinition.forId(i)?.getName?.() === name) return i; };
  const click = (objectId) => {
    const event = { player: p, objectId, clickType: 1, handled: false, location: { x: 3200, y: 3200, z: 0 }, definition: core.ObjectDefinition.forId(objectId), object: { getId: () => objectId, getLocation: () => ({ x: 3200, y: 3200, z: 0 }) } };
    PM.emitObjectInteraction(event);
    return sent.splice(0).includes("That isn't available on this world.");
  };
  p.setLocation(new core.Location(3220, 3220, 0));
  for (const name of ["Yew tree", "Magic tree", "Flax"]) assert.equal(click(id(name)), true, name);
  const Patches = require("../plugins/skills/farming/Patches.Farming");
  const patch = require("../plugins/skills/farming/Data.Farming").CACHE.patches.find((entry) => entry.id === 8390);
  p.setLocation(new core.Location(patch.x, patch.y, patch.z));
  assert.ok(Patches.findPatch(8390, patch));
  const grown = { player: p, objectId: 8390, clickType: 1, handled: false, location: { x: patch.x, y: patch.y, z: patch.z }, definition: { getName: () => "Yew tree", getInteractions: () => ["Chop down"] }, object: { getId: () => 8390, getLocation: () => new core.Location(patch.x, patch.y, patch.z) } };
  PM.emitObjectInteraction(grown);
  assert.ok(!sent.splice(0).includes("That isn't available on this world."), "grown yew");
  p.setLocation(new core.Location(3100, 3500, 0));
  assert.equal(click(id("Yew tree")), false);
});

test("monks and nurses don't heal a Deadman character, and nobody trades within 20 ticks of being hit", (t) => {
  const p = character(t);
  const other = character(t);
  const main = character(t, [], "main");
  assert.equal(ask("npc-healing:allowed", { player: p, allowed: true }).allowed, false);
  assert.equal(ask("npc-healing:allowed", { player: main, allowed: true }).allowed, true);
  const sent = [];
  p.sendMessage = (m) => sent.push(m);
  p.setHitpoints(1);
  require("../plugins/minigames/duelarena/Hospital.DuelArena").healOption({ player: p, definition: { getName: () => "Jaraah" } });
  assert.deepEqual([p.getHitpoints(), sent], [1, ["That isn't available on this world."]]);
  assert.notEqual(PM.emitCanTrade(p, other), false);
  other.getCombat().ticksSinceAttacked = () => 19;
  assert.equal(PM.emitCanTrade(p, other), false);
  other.getCombat().ticksSinceAttacked = () => 20;
  assert.notEqual(PM.emitCanTrade(p, other), false);
});

test("the healers take their transcripts' Deadman branches, and attacking or multi-combat decides the trade", (t) => {
  const p = character(t);
  const Hospital = require("../plugins/minigames/duelarena/Hospital.DuelArena");
  const nurse = (player) => Hospital.answerCondition({ player, definition: { getName: () => "Jaraah" }, text: "If the player is on a Deadman world:" });
  assert.equal(nurse(p), true);
  assert.equal(nurse(character(t, [], "main")), false);
  const other = character(t);
  p.getCombat().ticksSinceSwing = () => 1;
  assert.equal(PM.emitCanTrade(p, other), false);
  t.mock.method(core.AreaManager, "inMulti", () => true);
  assert.notEqual(PM.emitCanTrade(p, other), false);
});

test("Tafani takes her Deadman branch with the skill cape sellers loaded too", (t) => {
  const ask = (player) => PM.emitNpcDialogueCondition({ player, definition: { getName: () => "Surgeon General Tafani", getId: () => 3344 },
    npc: null, text: "If the player is on a Deadman world:" });
  assert.equal(ask(character(t)), true);
  assert.equal(ask(character(t, [], "main")), false);
});
