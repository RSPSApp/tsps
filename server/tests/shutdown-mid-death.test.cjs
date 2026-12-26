// Run after `yarn build`: node --test tests/shutdown-mid-death.test.cjs
// A server stop finishes the deaths under way before it saves (docs/player-saves.md). A PvP death's victim keeps what the
// killer would have got: the floor it falls to is not saved. The real shutdown, SQLite saves, logins and game engine, with
// every plugin loaded; every item of both players is counted before and after.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("shutdown-mid-death");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, beforeEach, afterEach, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameEngine } = require("../dist/game/GameEngine");
const { GameConstants } = require("../dist/game/GameConstants");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { readRecoveryFile, unusedRecoveryFiles } = require("../plugins/persistence/RecoveryFile");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const Gryphon = require("../plugins/bosses/shellbane/Cave.ShellbaneGryphon");
const Guardians = require("../plugins/bosses/grotesqueguardians/Roof.GrotesqueGuardians");
const LootKeys = require("../plugins/items/LootKeys.plugin");
const Gauntlet = require("../plugins/minigames/gauntlet/RunState.Gauntlet");
const Duke = require("../plugins/bosses/dukesucellus/Site.DukeSucellus");
const Skotizo = require("../plugins/bosses/skotizo/Lair.Skotizo");
const Restaurant = require("../plugins/minigames/gnomerestaurant/Orders.GnomeRestaurant");
let core, engine, exit;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  new NpcDefinitionLoader().load();
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.emitServerStartup({});
  engine = new GameEngine();
  engine.scheduleNextRun = () => {}; // ticks are driven by hand
});
beforeEach((t) => {
  // The process lives on here after a stop, so it may not end and the world keeps its objects and NPCs.
  exit = t.mock.method(process, "exit", () => {});
  t.mock.method(core.ObjectManager, "removePluginObjects", () => 0);
  t.mock.method(PM, "removeUnownedPluginNpcs", () => 0);
});
afterEach(async () => {
  goOn();
  for (const player of [...World.getPlayers()]) if (player) await leave(player);
  await saves().flush();
});

const saves = () => GameConstants.PLAYER_PERSISTENCE;
const ticks = async (n) => { for (let i = 0; i < n; i++) await engine.run(); };
const at = ({ player }) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
const quest = (key) => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === key);

/** After a stop: the world goes on. */
function goOn() {
  Server.shuttingDown = false;
  saves().resumeSaves();
}

async function leave(player) {
  player.getSession().getChannel().close();
  for (let i = 0; i < 200 && player.isRegistered(); i++) { player.getCombat().reset(); await engine.run(); }
  assert.equal(player.isRegistered(), false);
}

function connect(name, save) {
  const listeners = [];
  const connection = new ClientConnection({
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; },
    send() { return true; }, onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  });
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: !save, profile: "main",
    passwordHash: "x", save, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  return { name, connection, player: connection.player };
}

async function enter({ tile = [3222, 3218, 0], done = [], stages = {} } = {}) {
  const client = connect(`dying${next++}`, null);
  const { player } = client;
  for (const skill of [core.Skill.HITPOINTS, core.Skill.DEFENCE]) {
    player.getSkillManager().setExperience(skill, core.SkillManager.getExperienceForLevel(99)).setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  }
  PM.emitCustomEvent("account:skip-onboarding", { player });
  core.RegionManager.loadMapFiles(tile[0], tile[1], true);
  player.moveTo(new core.Location(...tile));
  player.needsPlacement = false;
  await new Promise((resolve) => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval();
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  for (const key of done) quest(key).setStage(player, quest(key).completionValue);
  for (const [key, stage] of Object.entries(stages)) quest(key).setStage(player, stage);
  await ticks(2);
  return client;
}

// ---------------------------------------------------------------------------------------------- the deaths

const WHIP = 4151, RUNE_PLATEBODY = 1127, RUNE_PLATELEGS = 1079, DRAGON_SCIMITAR = 4587, COINS = 995, SHARK = 385;
const HOME = [3222, 3218, 0], WILDERNESS = [3090, 3560, 0], REVENANTS = [3200, 10100, 0];
const GRAVE = "gravestones:grave", CHEST = "grotesque-guardians:retrieval", BESIDE = "inventory:window-items";

function carry(player, ...items) {
  for (const [id, amount = 1] of items) player.getInventory().adds(id, amount);
}
const CARRIED = [[WHIP], [RUNE_PLATEBODY], [RUNE_PLATELEGS], [DRAGON_SCIMITAR], [COINS, 1000]];

function count(...lists) {
  const total = {};
  for (const item of lists.flat()) if (item && item.id > 0 && item.amount > 0) total[item.id] = (total[item.id] ?? 0) + item.amount;
  return total;
}
const stored = (save, key) => save.attributes?.[key]?.items ?? [];
const banked = (save) => [...(save.banks?.values?.() ?? [])].flat();
/** Everything a save holds, wherever it holds it. */
const owned = (save) => count(save.inventory, save.equipment, banked(save), save.attributes?.[BESIDE] ?? [], stored(save, GRAVE), stored(save, CHEST));
const now = (player) => owned(PlayerSave.fromPlayer(player));
const carried = (save) => count(save.inventory, save.equipment);

/** The blow, and the ticks after it: the death is under way. */
async function dying(victim, { killer = null, after = 2 } = {}) {
  if (killer) victim.player.getCombat().addDamage(killer.player, 99);
  victim.player.setHitpoints(0);
  victim.player.appendDeath();
  await ticks(after);
  assert.equal(victim.player.isFinishingDeath(), true, "the death is under way");
}

async function stop() {
  await Server.gracefulShutdown("test");
  assert.equal(exit.mock.callCount(), 1);
}

async function logIn(client, save = saves().load(client.name)) {
  goOn();
  await leave(client.player);
  const back = connect(client.name, save);
  back.player.needsPlacement = false;
  await ticks(4);
  return back;
}

for (const keys of [false, true]) {
  test(`a PvP death: the victim keeps everything once, the killer has the kill and no loot${keys ? ", with loot keys on" : ""}`, async () => {
    const victim = await enter({ tile: WILDERNESS });
    const killer = await enter({ tile: [WILDERNESS[0] + 1, WILDERNESS[1], 0] });
    carry(victim.player, ...CARRIED, [SHARK, 3]);
    victim.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(DRAGON_SCIMITAR, 1));
    victim.player.setSkullTimer(500);
    carry(killer.player, [COINS, 7]);
    if (keys) killer.player.setAttribute("loot-keys-enabled", true);
    // A stack of the killer's own on that tile, which the loot would join.
    core.ItemOnGroundManager.registerLocation(killer.player, new core.Item(COINS, 50), victim.player.getLocation().clone());
    const [mine, theirs] = [now(victim.player), now(killer.player)];
    await dying(victim, { killer });
    await stop();
    const save = saves().load(victim.name);
    assert.deepEqual(owned(save), mine);
    assert.equal(save.equipment[core.Equipment.WEAPON_SLOT].id, DRAGON_SCIMITAR, "what was worn is worn");
    assert.equal(save.skullTimer, 0, "the death happened");
    assert.deepEqual(owned(saves().load(killer.name)), theirs);
    assert.equal(World.getItems().filter((stack) => !stack.isPendingRemoval() && stack.getOwner() === killer.player.getUsername())
      .reduce((sum, stack) => sum + stack.getItem().getAmount(), 0), 50, "nothing joined the killer's own stack");
    assert.deepEqual([killer, victim].map(({ name }, i) => saves().load(name).attributes[`wilderness-statistics:${["kills", "deaths"][i]}`]), [1, 1], "the kill counts");
    const back = await logIn(victim);
    assert.deepEqual(at(back), HOME);
    assert.equal(back.player.getHitpoints(), 99);
    assert.deepEqual(now(back.player), mine);
  });
}

test("a PvP death: a loot key, a looting bag's contents and the Revenant Caves' fee stay with the victim too", async () => {
  const victim = await enter({ tile: REVENANTS });
  const killer = await enter({ tile: [REVENANTS[0] + 1, REVENANTS[1], 0] });
  const key = LootKeys.createKey([new core.Item(WHIP, 1)], 0);
  victim.player.getInventory().setItem(0, key);
  victim.player.getInventory().setItem(1, new core.Item(11941, 1, { items: [{ id: COINS, amount: 300 }] }));
  victim.player.setAttribute("revenant-caves:fee-paid", true);
  const before = JSON.stringify(victim.player.getInventory().getValidItems());
  const theirs = now(killer.player);
  await dying(victim, { killer });
  await stop();
  const save = saves().load(victim.name);
  assert.equal(JSON.stringify(save.inventory.filter((item) => item.id > 0).map((item) => [item.id, item.amount, item.meta])),
    JSON.stringify(JSON.parse(before).map((item) => [item.id, item.amount, item.meta])));
  assert.equal(save.attributes["revenant-caves:fee-paid"], true);
  assert.deepEqual(owned(saves().load(killer.name)), theirs);
});

test("a full pack and a trade offer: nothing of the victim's is lost, and what has no room is given back at the login", async () => {
  const victim = await enter({ tile: WILDERNESS });
  const killer = await enter({ tile: [WILDERNESS[0] + 1, WILDERNESS[1], 0] });
  carry(victim.player, [WHIP], [RUNE_PLATEBODY, 27]);
  victim.player.keepForNextLogin([new core.Item(DRAGON_SCIMITAR, 1)]);
  const mine = now(victim.player);
  await dying(victim, { killer });
  await stop();
  assert.deepEqual(owned(saves().load(victim.name)), mine);
  const back = await logIn(victim);
  const floor = World.getItems().filter((stack) => !stack.isPendingRemoval() && stack.getOwner() === back.player.getUsername()).map((stack) => stack.getItem());
  assert.deepEqual(count(back.player.getInventory().getItems(), floor), mine);
  assert.deepEqual(floor.map((item) => item.getId()), [DRAGON_SCIMITAR], "on the floor at the login, as closing a window does");
});

test("a monster's kill ends as any death: three items kept, the rest in the grave", async () => {
  const victim = await enter();
  carry(victim.player, ...CARRIED);
  const mine = now(victim.player);
  await dying(victim);
  await stop();
  const save = saves().load(victim.name);
  assert.deepEqual(owned(save), mine);
  assert.equal(stored(save, GRAVE).length, 2);
  assert.equal(save.inventory.filter((item) => item.id > 0).length, 3);
  const back = await logIn(victim);
  assert.deepEqual(now(back.player), mine);
  assert.equal(back.player.getHitpoints(), 99);
});

test("what a death leaves on the floor for the player themselves comes back, once, and older stacks stay out of it", async () => {
  const victim = await enter();
  PM.emitCustomEvent("ironman:set-mode", { player: victim.player, mode: "ultimate" });
  carry(victim.player, ...CARRIED);
  const mine = now(victim.player);
  // The death's coins join this stack: only the 1,000 are the death's.
  for (const id of [COINS, RUNE_PLATELEGS]) core.ItemOnGroundManager.registerLocation(victim.player, new core.Item(id, id === COINS ? 20 : 1), victim.player.getLocation().clone(), null, { despawnDelay: 6000 });
  await dying(victim);
  await stop();
  assert.deepEqual(owned(saves().load(victim.name)), mine);
  const left = World.getItems().filter((stack) => !stack.isPendingRemoval() && stack.getOwner() === victim.player.getUsername()).map((stack) => stack.getItem());
  assert.deepEqual(count(left), { [COINS]: 20, [RUNE_PLATELEGS]: 1 });
});

test("supplies a monster's kill leaves beside the grave come back too", async () => {
  const victim = await enter();
  carry(victim.player, ...CARRIED, [SHARK, 5]);
  const mine = now(victim.player);
  await dying(victim);
  await stop();
  const save = saves().load(victim.name);
  assert.deepEqual(owned(save), mine);
  assert.equal(carried(save)[SHARK], 5);
});

test("in the Shellbane gryphon's cave: the grave has what was lost, and the login is out of it", async () => {
  const victim = await enter({ done: ["troubled_tortugans"] });
  carry(victim.player, ...CARRIED);
  Gryphon.goIn(victim.player);
  await ticks(2);
  const mine = now(victim.player);
  await dying(victim);
  await stop();
  const save = saves().load(victim.name);
  assert.deepEqual(owned(save), mine);
  assert.equal(stored(save, GRAVE).length, 2);
  const back = await logIn(victim);
  assert.deepEqual(now(back.player), mine);
  assert.deepEqual(at(back), [8208, 1606, 0], "in Death's Domain, where a first death goes");
});

test("on the Grotesque Guardians' roof: the magical chest has what was lost, not a grave", async () => {
  const victim = await enter();
  carry(victim.player, ...CARRIED);
  Guardians.goUp(victim.player);
  await ticks(2);
  const mine = now(victim.player);
  await dying(victim);
  await stop();
  const save = saves().load(victim.name);
  assert.deepEqual(owned(save), mine);
  assert.deepEqual([stored(save, CHEST).length, stored(save, GRAVE).length], [2, 0]);
  const back = await logIn(victim);
  assert.deepEqual(now(back.player), mine);
});

for (const [place, done, goIn, inside] of [
  ["Skotizo's lair", [], (player) => Skotizo.arrive(player), "skotizo:inside"],
  ["Duke Sucellus' room", ["desert_treasure_ii"], (player) => assert.ok(Duke.enter(player)), "duke-sucellus:inside"],
]) {
  test(`in ${place}: the death leaves it, once, and the login is at the respawn`, async (t) => {
    const victim = await enter({ done });
    victim.player.getInventory().resetItems();
    carry(victim.player, [WHIP]);
    goIn(victim.player);
    await ticks(3);
    const area = victim.player.getPrivateArea();
    const mine = now(victim.player);
    assert.equal(victim.player.getAttribute(inside), true);
    const left = t.mock.method(area, "leave");
    await dying(victim);
    // Something the death leaves on the room's own floor: the room closes, with what lies in it, as they leave.
    const { emitCustomEvent } = PM;
    const falls = t.mock.method(PM, "emitCustomEvent", (name, event) => {
      if (name === "player:death-announce" && event.player === victim.player) {
        core.ItemOnGroundManager.registerLocation(victim.player, new core.Item(SHARK, 1), victim.player.getLocation().clone(), area);
      }
      emitCustomEvent.call(PM, name, event);
    });
    await stop();
    falls.mock.restore();
    assert.equal(left.mock.callCount(), 1);
    assert.equal(area.isDestroyed(), true);
    const save = saves().load(victim.name);
    assert.deepEqual(owned(save), { ...mine, [SHARK]: 1 });
    assert.ok(!save.attributes[inside], "not marked as inside");
    const back = await logIn(victim);
    assert.equal(left.mock.callCount(), 1, "the logout doesn't leave it again");
    assert.deepEqual(at(back), HOME);
    assert.deepEqual(now(back.player), { ...mine, [SHARK]: 1 });
  });
}

for (const [name, itemId] of [["kitten", 1555], ["cat", 1561]]) {
  test(`a player's kill leaves the victim the ${name} that follows them`, async () => {
    const victim = await enter({ tile: WILDERNESS });
    const killer = await enter({ tile: [WILDERNESS[0] + 1, WILDERNESS[1], 0] });
    PM.emitCustomEvent("pets:summon", { player: victim.player, itemId, summoned: false, following: false, pet: null });
    const npcId = victim.player.getAttribute("pets:current")?.getId();
    assert.ok(npcId > 0, "it follows");
    await dying(victim, { killer });
    await stop();
    assert.equal(saves().load(victim.name).attributes["pets:active-item"], itemId);
    const back = await logIn(victim);
    assert.equal(back.player.getAttribute("pets:current")?.getId(), npcId, "it follows after the login");
  });
}

for (const byPlayer of [true, false]) {
  test(`${byPlayer ? "a player's kill" : "any other death"} aboard a boat: ${byPlayer ? "it is in port with its cargo" : "it is lost, as without a stop"}, and the victim is ashore`, async () => {
    const { Sailing } = core;
    const { categories } = require("../plugins/skills/sailing/SailingContent.Sailing").content().cargo;
    const { categoryOf } = require("../plugins/skills/sailing/Cargo.Sailing");
    const CANNONBALL = 2, PORT = "the_pandemonium";
    let crate = 0;
    while (!categories[categoryOf(crate)]?.lostOnRecovery) crate++;
    const cargo = [{ id: crate, amount: 1 }, { id: CANNONBALL, amount: 40 }];
    const victim = await enter();
    const killer = byPlayer ? await enter() : null;
    Sailing.giveBoat(victim.player, "skiff", PORT);
    assert.equal(Sailing.board(victim.player, PORT), null);
    await ticks(2);
    assert.ok(Sailing.instanceAboard(victim.player), "aboard");
    Sailing.activeBoat(victim.player).cargo = structuredClone(cargo);
    victim.player.getInventory().resetItems();
    carry(victim.player, [WHIP]);
    const mine = now(victim.player);
    await dying(victim, { killer });
    await stop();
    assert.deepEqual(owned(saves().load(victim.name)), mine);
    const back = await logIn(victim);
    const [boat] = back.player.getSailing().boats;
    const held = boat.cargo.filter(Boolean).map(({ id, amount }) => ({ id, amount }));
    assert.deepEqual([boat.location.kind, held], byPlayer ? ["docked", cargo] : ["sunk", [cargo[1]]]);
    assert.equal(Sailing.instanceFor(back.player), undefined);
    assert.deepEqual(at(back), HOME);
    if (byPlayer) assert.equal(Sailing.board(back.player, PORT), null, "ready to board where it left");
  });
}

const USED_LOCKPICK = () => new core.Item(core.ItemIdentifiers.STRANGE_OLD_LOCKPICK, 1, { "barrows:lockpick-warned": true, "barrows:lockpick-charges": 1 });
for (const [what, tile, give] of [
  ["the Barrows tunnels' used lockpick", [3551, 9695, 0], (player) => player.getInventory().add(USED_LOCKPICK(), false)],
  ["a gnome restaurant's delivery box", HOME, (player) => {
    Restaurant._test.sessions.set(player, { tier: "easy", deadline: Date.now() + 600000 });
    carry(player, [Restaurant.boxId()]);
  }],
]) {
  test(`a player's kill leaves the victim ${what}, which a death takes apart from the other items`, async () => {
    const victim = await enter({ tile });
    const killer = await enter({ tile: [tile[0] + 1, tile[1], tile[2]] });
    victim.player.getInventory().resetItems();
    give(victim.player);
    const mine = now(victim.player);
    assert.ok(Object.keys(mine).length > 0);
    await dying(victim, { killer });
    await stop();
    assert.deepEqual(owned(saves().load(victim.name)), mine);
  });
}

test("the Gauntlet: the player has their own things, nothing of the kit, and a Hardcore Ironman has fallen", async () => {
  const victim = await enter({ tile: [3036, 6123, 1], done: ["song_of_the_elves"] });
  PM.emitCustomEvent("ironman:set-mode", { player: victim.player, mode: "hardcore" });
  carry(victim.player, ...CARRIED);
  const mine = now(victim.player);
  Gauntlet.startRun(victim.player);
  await new Promise((resolve) => setTimeout(resolve, 300));
  await ticks(8);
  assert.equal(Gauntlet.runOf(victim.player)?.stage, "prep");
  assert.notDeepEqual(count(victim.player.getInventory().getItems()), mine, "the kit is lent");
  await dying(victim);
  await stop();
  const save = saves().load(victim.name);
  assert.deepEqual(owned(save), mine);
  assert.equal(save.attributes["ironman:mode"], "ironman");
  const back = await logIn(victim);
  assert.deepEqual(now(back.player), mine);
});

test("a Hardcore Ironman killed by a player keeps the items and not the status", async () => {
  const victim = await enter({ tile: WILDERNESS });
  const killer = await enter({ tile: [WILDERNESS[0] + 1, WILDERNESS[1], 0] });
  PM.emitCustomEvent("ironman:set-mode", { player: victim.player, mode: "hardcore" });
  carry(victim.player, ...CARRIED);
  const mine = now(victim.player);
  await dying(victim, { killer });
  await stop();
  const save = saves().load(victim.name);
  assert.deepEqual(owned(save), mine);
  assert.equal(save.attributes["ironman:mode"], "ironman");
});

test("Bounty Hunter: the coffer, the emblem and the crate stay where they were, and the kill counts", async () => {
  const bh = require("../plugins/minigames/bountyhunter/State.BountyHunter");
  const { EMBLEM: [TIER_1, TIER_3], COFFER, EP } = {
    EMBLEM: [core.ItemIdentifiers.ESOTERIC_EMBLEM_TIER_1_, core.ItemIdentifiers.ESOTERIC_EMBLEM_TIER_3_],
    COFFER: "bounty-hunter:coffer", EP: "bounty-hunter:earning-potential",
  };
  const victim = await enter({ tile: [3423, 4080, 0] });
  const killer = await enter({ tile: [3424, 4080, 0] });
  assert.deepEqual([bh.inArena(victim.player), bh.inArena(killer.player)], [true, true]);
  carry(victim.player, ...CARRIED, [TIER_1]);
  carry(killer.player, [TIER_3]);
  victim.player.setAttribute(COFFER, 500000);
  killer.player.setAttribute(EP, 100);
  bh.targets.set(victim.player, killer.player);
  bh.targets.set(killer.player, victim.player);
  const [mine, theirs] = [now(victim.player), now(killer.player)];
  await dying(victim, { killer });
  await stop();
  const [save, other] = [saves().load(victim.name), saves().load(killer.name)];
  assert.deepEqual([owned(save), owned(other)], [mine, theirs]);
  assert.deepEqual([save.attributes[COFFER], other.attributes[EP], other.attributes["bounty-hunter:target-kills"]], [500000, 100, 1]);
});

test("a safe death takes nothing, so it is left as it is and pays nobody", async (t) => {
  const victim = await enter({ tile: WILDERNESS });
  const killer = await enter({ tile: [WILDERNESS[0] + 1, WILDERNESS[1], 0] });
  carry(victim.player, ...CARRIED);
  const mine = now(victim.player);
  const safe = t.mock.method(PM, "emitShouldDropItemsOnDeath", () => false);
  const over = t.mock.method(PM, "emitPlayerDeath", () => false);
  await dying(victim, { killer });
  await stop();
  assert.equal(over.mock.callCount(), 0);
  for (const mocked of [safe, over]) mocked.mock.restore();
  assert.deepEqual(owned(saves().load(victim.name)), mine);
});

test("content that respawns the player in a task of its own: the death is settled, and the next login has them alive", async (t) => {
  const victim = await enter();
  carry(victim.player, ...CARRIED);
  const mine = now(victim.player);
  const later = t.mock.method(PM, "emitPlayerDeath", () => true);
  await dying(victim);
  await stop();
  later.mock.restore();
  const save = saves().load(victim.name);
  assert.deepEqual(owned(save), mine);
  assert.equal(stored(save, GRAVE).length, 2);
  const back = await logIn(victim);
  assert.equal(back.player.getHitpoints(), 99);
});
test("a death with a long delay before its animation is finished too", async (t) => {
  const victim = await enter();
  carry(victim.player, ...CARRIED);
  const original = PM.emitPlayerBeforeDeath;
  t.mock.method(PM, "emitPlayerBeforeDeath", (event) => { event.delay = 100000; return original.call(PM, event); });
  const mine = now(victim.player);
  await dying(victim, { after: 20 });
  await stop();
  const save = saves().load(victim.name);
  assert.deepEqual(owned(save), mine);
  assert.equal(stored(save, GRAVE).length, 2);
});

for (const step of ["the items are dropped", "the kept items come back", "the respawn", "leaving where they died"]) {
  test(`a death that stops on an error at ${step}: saved as before it, each item once, and the others are saved`, async (t) => {
    const [victim, other] = [await enter(), await enter()];
    for (const { player } of [victim, other]) carry(player, ...CARRIED);
    const mine = now(victim.player);
    const spot = at(victim);
    await dying(victim);
    await dying(other, { after: 1 });
    const breaks = (target, name) => {
      const original = target[name];
      t.mock.method(target, name, function (...args) {
        if (args[0] === victim.player) throw new Error("broken death");
        return original.apply(this, args);
      });
    };
    const { PlayerDeathTask } = core;
    if (step === "the items are dropped") breaks(PlayerDeathTask, "dropItems");
    else if (step === "the kept items come back") breaks(PlayerDeathTask, "returnKeptItems");
    else if (step === "leaving where they died") t.mock.method(victim.player, "leaveAreaBehind", () => { throw new Error("broken death"); });
    else {
      const { emitCustomEvent } = PM;
      t.mock.method(PM, "emitCustomEvent", (name, event) => {
        if (name === "player:respawned" && event.player === victim.player) throw new Error("broken death");
        emitCustomEvent.call(PM, name, event);
      });
    }
    const log = t.mock.method(console, "error", () => {});
    await stop();
    assert.ok(log.mock.calls.some(({ arguments: [line] }) => String(line).includes(`The death of ${victim.name} could not be finished`)));
    log.mock.restore();
    const save = saves().load(victim.name);
    assert.deepEqual(carried(save), mine);
    assert.equal(stored(save, GRAVE).length, 0);
    assert.deepEqual([save.position.x, save.position.y, save.position.z], spot);
    assert.equal(stored(saves().load(other.name), GRAVE).length, 2, "the other death is finished");
    t.mock.restoreAll();
    Server.resumeWorld();
  });
}

test("a refused save goes in the recovery file as the death left it", async (t) => {
  const victim = await enter();
  carry(victim.player, ...CARRIED);
  saves().save(victim.player, "autosave");
  await saves().flush();
  const mine = now(victim.player);
  await dying(victim);
  // A value the save may not hold, in nothing a death touches.
  const skills = victim.player.getSkillManager(), { getSkills } = skills;
  t.mock.method(skills, "getSkills", () => {
    const own = getSkills.call(skills);
    return { level: own.level, maxLevel: own.maxLevel, experience: own.experience.map((amount, skill) => (skill === 7 ? NaN : amount)) };
  });
  const log = t.mock.method(console, "error", () => {});
  await stop();
  log.mock.restore();
  assert.deepEqual(carried(saves().load(victim.name)), mine, "the save from before stays");
  const [file] = unusedRecoveryFiles(saves().constructor.recoveryDirectory());
  const { save } = readRecoveryFile(file);
  assert.deepEqual(count(save.inventory, save.equipment, stored(save, GRAVE)), mine);
  assert.equal(stored(save, GRAVE).length, 2);
  require("node:fs").rmSync(file);
  skills.getSkills.mock.restore();
});

/** The disk refuses this player's save, so the stop is called off and the world goes on. */
async function calledOff(t, { name, player }) {
  saves().save(player, "autosave");
  await saves().flush();
  saves().database.exec(`CREATE TRIGGER full BEFORE UPDATE ON player_saves WHEN NEW.username = '${name}' BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
  const log = t.mock.method(console, "error", () => {});
  const reasons = [];
  try {
    await Server.gracefulShutdown("test", "exit", { onCancelled: (reason) => reasons.push(reason) });
  } finally {
    saves().database.exec("DROP TRIGGER full");
    log.mock.restore();
  }
  assert.match(reasons.join(), /disk full/);
  assert.equal(exit.mock.callCount(), 0);
}

test("a stop that is called off: both play on, the items are there once, and the next death is an ordinary one", async (t) => {
  const victim = await enter({ tile: WILDERNESS });
  const killer = await enter({ tile: [WILDERNESS[0] + 1, WILDERNESS[1], 0] });
  carry(victim.player, ...CARRIED);
  const [mine, theirs] = [now(victim.player), now(killer.player)];
  await dying(victim, { killer });
  await calledOff(t, victim);
  await ticks(10);
  assert.deepEqual([now(victim.player), now(killer.player)], [mine, theirs]);
  assert.deepEqual(at(victim), HOME);
  assert.equal(victim.player.getHitpoints(), 99);
  assert.deepEqual([victim.player.isFinishingDeath(), victim.player.isDyingReturn()], [false, false]);
  victim.player.moveTo(new core.Location(...WILDERNESS));
  await ticks(2);
  await dying(victim, { killer });
  await ticks(8);
  const loot = World.getItems().filter((stack) => !stack.isPendingRemoval() && stack.getOwner() === killer.player.getUsername()).map((stack) => stack.getItem().getId());
  assert.ok(loot.includes(COINS) || loot.includes(RUNE_PLATELEGS), "the killer gets loot again");
});

test("a stop that is called off after a death that failed saves the player as they are again", async (t) => {
  const victim = await enter();
  carry(victim.player, ...CARRIED);
  await dying(victim);
  const failing = t.mock.method(core.PlayerDeathTask, "dropItems", () => { throw new Error("broken death"); });
  await calledOff(t, victim);
  failing.mock.restore();
  await ticks(3);
  carry(victim.player, [SHARK, 2]);
  saves().save(victim.player, "autosave");
  await saves().flush();
  assert.equal(carried(saves().load(victim.name))[SHARK], 2);
});
