// Run after `yarn build`: node --test tests/items-kept-on-death-messages.test.cjs
// The message over the items of the Items Kept on Death screen (docs/items-kept-on-death.md), against real deaths: an
// ordinary place, a gravestone, a raid, and the safe places that hardcore-group-deaths.test.cjs, hardcore-dangerous-deaths
// .test.cjs (with the dangerous places) and dream-world-restrictions.test.cjs don't visit. What the retrieval services
// hold is in retrieval-service-gaps.test.cjs, Tutorial Island in tutorial-island.test.cjs.
// Real logins, world ticks and deaths, with every plugin loaded.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("items-kept-on-death-messages");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const openDeathScreen = require("./helpers/death-screen.cjs");

const LUMBRIDGE = [3222, 3218, 0], FALADOR = [2965, 3380, 0], ARENA = [3332, 4758, 0], TOMBS = [3680, 5280, 0];
/** Recorded: rsprox 2508 and 2510, and 430 t1886 on the same tile as ARENA. */
const GRAVE = "Some of your items are being held in a gravestone. If you die again before collecting them, in a place where gravestones are used, "
  + "your items will usually be added to <col=ffffff>the same gravestone</col>, with any overflow <col=ff0000>permanently lost</col>.";
/** Ours: a gravestone and a retrieval service, and two services. Whether they fit is client/tests/items-kept-on-death-notice.test.ts. */
const GRAVE_AND_SERVICE = "Some of your items are held in a gravestone and an item retrieval service. If you <col=ffffff>die again</col> before collecting them, "
  + "those in the service will be <col=ff0000>deleted</col>, and your items will usually be added to <col=ffffff>the same gravestone</col>, with any overflow "
  + "<col=ff0000>permanently lost</col>.";
const TWO_SERVICES = "You have items stored in more than one item retrieval service.<br>If you <col=ffffff>die again</col> before collecting those items, "
  + "they will be <col=ff0000>deleted</col>, and cannot be retrieved.";
/** Recorded in Pest Control (rsprox 4030 t29). */
const SAFE_AREA = "You're in a <col=ff0000>safe area</col>.<br>If you die you will keep all the items you brought with you.";
const CLAN_WARS = "You're in <col=ff0000>Clan Wars</col>, which is a <col=ff0000>safe area</col>.<br>If you die you will keep all your items.";
const plugin = (file) => require(`../plugins/${file}`);
let core, I;
let next = 0;
/** Every `player:died`: a death that ran, or one called off that was told all the same. */
const deaths = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  PM.emitServerStartup({});
  for (const [x, y] of [LUMBRIDGE, FALADOR, ARENA, TOMBS]) core.RegionManager.loadMapFiles(x, y, true);
  PM.createApi("DeathScreenMessagesTest").onCustomEvent("player:died", (event) => deaths.push(event));
});

const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };

function channel() {
  const listeners = [];
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; }, send: () => true, onData() {}, onError() {},
    onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  };
}

/** A skulled player there with a whip and a pair of Barrows gloves, who keeps nothing on an ordinary death. */
async function enter(t, at) {
  const name = `deathmsg${next++}`;
  const socket = channel();
  const connection = new ClientConnection(socket);
  connection.pending = { username: name, credentialName: name, isNewLoginAccount: true, profile: "main", passwordHash: "x",
    save: null, loginTokens: null, reconnect: false };
  connection.enterWorld(0, 0);
  const { player } = connection;
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  PM.emitCustomEvent("gravestones:met-death", { player });
  PM.emitCustomEvent("account:skip-onboarding", { player });
  await new Promise((resolve) => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval();
  go(player, at);
  load(player);
  t.after(() => { socket.close(); ticks(1); });
  return player;
}

function go(player, at) {
  core.RegionManager.loadMapFiles(at[0], at[1], true);
  player.moveTo(new core.Location(...at));
  player.needsPlacement = false;
  ticks(1);
}

function load(player) {
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  for (const id of [I.ABYSSAL_WHIP, I.BARROWS_GLOVES]) player.getInventory().add(new core.Item(id, 1), false);
  player.setSkullType(core.SkullType.WHITE_SKULL);
  player.setSkullTimer(5000);
}

function message(player) {
  const { message: text } = openDeathScreen(PM, player);
  player.getPacketSender().sendInterfaceRemoval();
  return text;
}

/** Dies there; what they still carry once up again. */
function die(player) {
  player.setHitpoints(0);
  ticks(12);
  assert.ok(player.getHitpoints() > 0, "up again");
  return player.getInventory().getValidItems().map((item) => item.getId());
}
const graveItems = (player) => {
  const state = { player };
  PM.emitCustomEvent("gravestones:state", state);
  return Object.fromEntries((state.grave?.items ?? []).map(({ id, amount }) => [id, amount]));
};

test("no message where a death is an ordinary one, and the gravestone's while one stands", async (t) => {
  const player = await enter(t, LUMBRIDGE);
  assert.equal(message(player), "");
  assert.deepEqual(die(player), []);
  assert.deepEqual(graveItems(player), { [I.ABYSSAL_WHIP]: 1, [I.BARROWS_GLOVES]: 1 });
  assert.equal(message(player), GRAVE);
  go(player, FALADOR);
  assert.equal(message(player), GRAVE, "wherever they are");

  load(player);
  die(player);
  assert.deepEqual(graveItems(player), { [I.ABYSSAL_WHIP]: 2, [I.BARROWS_GLOVES]: 2 }, "added to the same gravestone, as it said");
  PM.emitCustomEvent("gravestones:forfeit", { player });
  assert.equal(message(player), "", "none once it is gone");
});

test("a gravestone and a chest share one short warning, and the next death does what it says", async (t) => {
  const Theatre = plugin("minigames/tob/Retrieval.TheatreOfBlood");
  const player = await enter(t, LUMBRIDGE);
  die(player);
  load(player);
  Theatre.storeAfterWipe(player);
  assert.equal(message(player), GRAVE_AND_SERVICE);

  load(player);
  assert.deepEqual(die(player), []);
  assert.equal(Theatre.held(player), null, "the chest's are deleted");
  assert.deepEqual(graveItems(player), { [I.ABYSSAL_WHIP]: 2, [I.BARROWS_GLOVES]: 2 }, "the new ones are added to the same gravestone");
  assert.equal(message(player), GRAVE);
});

test("two retrieval services share one short warning, with a gravestone or without, and the next death empties both", async (t) => {
  const Theatre = plugin("minigames/tob/Retrieval.TheatreOfBlood"), Tombs = plugin("minigames/toa/Retrieval.TombsOfAmascut");
  const player = await enter(t, LUMBRIDGE);
  Tombs.storeLost(player);
  load(player);
  Theatre.storeAfterWipe(player, { free: true }); // Entry Mode's wipe is no unsafe death
  assert.ok(Tombs.held(player) && Theatre.held(player), "both hold something");
  assert.equal(message(player), TWO_SERVICES);

  load(player);
  die(player);
  assert.deepEqual([Tombs.held(player), Theatre.held(player)], [null, null], "both are emptied");
  assert.equal(message(player), GRAVE);
  load(player);
  Tombs.storeLost(player);
  load(player);
  Theatre.storeAfterWipe(player, { free: true });
  assert.equal(message(player), GRAVE_AND_SERVICE);
});

test("the free-for-all arena's names Clan Wars, before a gravestone's, and a death there takes nothing", async (t) => {
  const player = await enter(t, LUMBRIDGE);
  die(player);
  load(player);
  go(player, ARENA);
  assert.equal(message(player), CLAN_WARS);
  assert.deepEqual(die(player), [I.ABYSSAL_WHIP, I.BARROWS_GLOVES]);
  assert.equal(message(player), GRAVE, "out of it");
});

test("opening the screen in the arena changes nothing about a later death elsewhere", async (t) => {
  const player = await enter(t, ARENA);
  assert.equal(message(player), CLAN_WARS);
  go(player, LUMBRIDGE);
  assert.deepEqual(die(player), []);
  const at = player.getLocation();
  assert.ok(Math.abs(at.getX() - LUMBRIDGE[0]) < 15 && Math.abs(at.getY() - LUMBRIDGE[1]) < 15, `at the ordinary respawn point, not by the arena: ${at}`);
  assert.ok(!(player.getSkullTimer() > 0), "and unskulled");
});

test("a raid that takes the items itself later is not called safe", async (t) => {
  const player = await enter(t, TOMBS);
  assert.equal(PM.emitShouldDropItemsOnDeath(player, null, true), false, "the death itself drops nothing");
  assert.equal(message(player), "");
});

const LOAD = () => [I.ABYSSAL_WHIP, I.BARROWS_GLOVES];
const until = (check, what, most = 400) => { for (let i = 0; i < most && !check(); i++) World.process(); assert.ok(check(), what); };
const pair = async (t, at) => [await enter(t, at), await enter(t, [at[0] + 1, at[1], at[2]])];
const questNamed = (key) => plugin("quests/QuestRuntime").getRegisteredQuests().findLast((quest) => quest.key === key);
/** A step of a conversation that does something, its fade included. */
function act(player, page, stepId) {
  const event = { player, stepId, pages: [{ page }], handled: false };
  PM.emitCustomEvent("npc-dialogue:action", event);
  event.wait?.(() => {});
  ticks(6);
}

/**
 * The safe places left, each with its own way in; `out` ends what a death alone doesn't. The last five call a death off
 * as it starts, so the screen can't ask it.
 */
const SAFE = {
  async "a Clan Wars battle"(t) {
    const C = plugin("minigames/clanwars/Common.ClanWars");
    const { FriendsChatManager } = plugin("interface/FriendsChatManager");
    const both = await pair(t, [3126, 3628, 0]);
    for (const player of both) {
      player.getRelations().setFriendsChatChannelName(player.getUsername());
      FriendsChatManager.join(player, player.getUsername(), false);
    }
    const game = plugin("minigames/clanwars/Match.ClanWars").start(
      { rules: plugin("minigames/clanwars/Rules.ClanWars").create(), channelKeys: both.map((player) => C.captain(player).key) });
    t.after(() => game.finish(null));
    for (const player of both) game.enter(player);
    until(() => game.phase === "combat", "the battle is on");
    return { player: both[0], out: () => game.finish(null) };
  },
  async "Castle Wars"(t) {
    const { TEAM_DATA } = plugin("minigames/castlewars/Data.CastleWars")(core);
    const both = await pair(t, [2440, 3090, 0]);
    both.forEach((player, i) => player.moveTo(Object.values(TEAM_DATA)[i].waitingRoom.clone()));
    ticks(210);
    go(both[0], [2395, 3110, 0]);
    return { player: both[0] };
  },
  async "Soul Wars"(t) {
    const Match = plugin("minigames/soulwars/Match.SoulWars");
    const both = await pair(t, [2210, 2857, 0]);
    const game = new Match.Game(both);
    game.start();
    t.after(() => Match.reset?.());
    ticks(2);
    both[0].moveTo(game.area.at([2208, 2925, 0]));
    ticks(20);
    return { player: both[0] };
  },
  async "Last Man Standing"(t) {
    const both = await pair(t, [3140, 3640, 0]);
    const game = new (plugin("minigames/lms/Match.LastManStanding").Game)(both);
    game.start();
    until(() => game.begun, "the game is on");
    return { player: both[0] };
  },
  async "the PvP Arena"(t) {
    const both = await pair(t, [3366, 3270, 0]);
    const fight = plugin("minigames/duelarena/Battle.DuelArena").start(both, 1);
    until(() => fight.begun, "the fight is on");
    return { player: both[0] };
  },
  async "TzHaar-Ket-Rak's Challenge"(t) {
    const player = await enter(t, [2495, 5113, 0]);
    assert.ok(plugin("minigames/tzhaarketrak/Challenge.TzHaarKetRak").start(player, 1));
    ticks(20);
    return { player };
  },
  async "the rematch with Galvek"(t) {
    const player = await enter(t, [2466, 2845, 0]);
    questNamed("dragon_slayer_ii").complete(player, { experience: false, scroll: false, announce: false });
    new ObjectActionPacketListener().executeAction(player, 31825, 2466, 2846, 1); // the Pool of Dreams, Reminisce
    ticks(2);
    assert.ok(player.getPrivateArea(), "on the ship");
    return { player };
  },
  async "the rematch with the Fragment of Seren"(t) {
    const player = await enter(t, [3264, 6076, 2]);
    questNamed("song_of_the_elves").complete(player, { experience: false, scroll: false, announce: false });
    PM.emitCustomEvent("memoriam-device:challenge", { player });
    ticks(2);
    assert.ok(player.getPrivateArea(), "in the arena's copy");
    return { player };
  },
  async "Pete Kayer's arena"(t) {
    const Session = plugin("minigames/petekayer/Session.PeteKayer");
    const Freeze = plugin("minigames/petekayer/Freeze.PeteKayer");
    const player = await enter(t, LUMBRIDGE);
    assert.ok(Session.start(player, plugin("minigames/petekayer/Common.PeteKayer").row(Freeze.NAME), Freeze.begin));
    ticks(2);
    return { player, calledOff: true, out: () => Session.end(player) };
  },
  async "the fight with Koschei"(t) {
    const player = await enter(t, LUMBRIDGE);
    questNamed("fremennik_trials").setStage(player, 2);
    player.setAttribute("quest.fremennik_trials.trials", 1 << 15); // the warrior's trial, begun
    go(player, [2664, 10093, 2]);
    until(() => player.getCombat().getAttacker?.() || World.getNpcs().some?.((npc) => npc?.getId?.() === 3897), "he came", 90);
    return { player, calledOff: true };
  },
  async "the fight with Adala"(t) {
    const player = await enter(t, [1444, 2935, 0]);
    questNamed("death_on_the_isle").setStage(player, 27);
    act(player, "Death on the Isle", "saoG_F"); // everyone gathers upstairs
    assert.equal(player.getLocation().getZ(), 2);
    act(player, "Death on the Isle", "fAjuOG"); // Adala attacks
    return { player, calledOff: true };
  },
  async "the prison of Desert Treasure II"(t) {
    const player = await enter(t, [2928, 10352, 0]);
    const saved = { "sucellus-captain-accepted": true, "sucellus-prison-entered": true, "sucellus-cell-entered": true, "sucellus-cell-escaped": true,
      "sucellus-cell-progress": 7, "sucellus-prison-progress": 46, "sucellus-assassin-gone": true };
    questNamed("desert_treasure_ii").setStage(player, 7);
    for (const [key, value] of Object.entries(saved)) player.setAttribute(`desert-treasure-ii:${key}`, value);
    PM.emitPlayerLogin({ player, username: player.getUsername() });
    ticks(6);
    assert.ok(player.getAttribute("desert-treasure-ii:sucellus-area"), "in the prison");
    return { player, calledOff: true };
  },
};

for (const [place, stage] of Object.entries(SAFE)) {
  test(`${place} is called a safe area, and a death there takes nothing`, async (t) => {
    const { player, calledOff = false, out = () => {} } = await stage(t);
    player.getPacketSender().sendInterfaceRemoval();
    assert.equal(message(player), place === "a Clan Wars battle" ? CLAN_WARS : SAFE_AREA);
    assert.equal(PM.emitShouldDropItemsOnDeath(player, null, true) === false, !calledOff, "answered by the death's own question");
    deaths.length = 0;
    die(player);
    assert.ok(calledOff || deaths.length === 1, "the death ran");
    assert.ok(deaths.every((death) => death.itemsLost === false));
    out();
    go(player, LUMBRIDGE);
    ticks(5);
    assert.deepEqual(player.getInventory().getValidItems().map((item) => item.getId()).filter((id) => LOAD().includes(id)), LOAD(), "everything is still theirs");
    assert.deepEqual(graveItems(player), {}, "no gravestone");
    assert.equal(message(player), "", "nor is anywhere else");
  });
}

/** Both mark a death that begins in the game, before a relic calls it off. */
const MARKED = {
  "Castle Wars": SAFE["Castle Wars"],
  async "Pest Control"(t) {
    const { PestControlMatch, BOATS } = plugin("minigames/PestControl.plugin")._test;
    const player = await enter(t, LUMBRIDGE);
    const match = new PestControlMatch(BOATS[0], [player], () => {});
    ticks(2);
    return { player, out: () => { match.finish(false); ticks(2); } };
  },
};

for (const [place, stage] of Object.entries(MARKED)) {
  test(`a player the Last Stand relic saved in ${place} isn't told that Lumbridge is a safe area`, async (t) => {
    const { player, out = () => {} } = await stage(t);
    player.setProfile("league");
    player.setAttribute("league:type", 5);
    player.setAttribute("league:relics", { 7: 3 }); // Raging Echoes, the eighth tier's third relic
    deaths.length = 0;
    player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(99, core.HitMask.RED)]);
    ticks(20);
    assert.ok(player.getAttribute("league:last-stand-ready-at") > 0 && deaths.length === 0, "the relic called the death off");
    out();
    go(player, LUMBRIDGE);
    load(player);
    assert.equal(message(player), "");
    assert.deepEqual(die(player), [], "nor is it one");
  });
}
