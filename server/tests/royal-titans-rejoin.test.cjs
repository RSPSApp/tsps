// Run after `yarn build`: node --test tests/royal-titans-rejoin.test.cjs
// Wiki (Royal Titans, Mechanics): "Players who die or leave in the middle of the fight will be unable to re-join the
// fight." rsprox 235/03402 (a Grid Master world): the player who started the fight leaves it at t1126 with one titan down,
// asks by their partner's name and gets the critical-stage box after the entrance's warning (t1141, t1170). They come in
// beside the corpses at t1185, aren't worthy of their loot (t1197) and fight the next pair. At t2429 they leave a pair
// nobody has hurt yet and are back with it at t2452. That "the middle" begins with the first damage is ours.
// A logout keeps the place, and friends can still join by the name of whoever came back like that.
// Real engine: every plugin loaded, real logins and logouts through the connection, clicks as the client sends them.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("royal-titans-rejoin");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameConstants } = require("../dist/game/GameConstants");
const { Misc } = require("../dist/util/Misc");
const Area = require("../plugins/bosses/royaltitans/Area.RoyalTitans");
const Shared = require("../plugins/bosses/royaltitans/Shared.RoyalTitans");

const CRITICAL = "The fight with the Royal Titans is in a critical stage. You'll have to wait until the next fight begins.";
const UNWORTHY = "You do not feel worthy enough to loot Branda the Fire Queen.";
const NO_FIGHT = "That player isn't fighting the Royal Titans.";
const DOOR = { x: 2949, y: 9574 };
const ENTRANCE = { x: 2948, y: 9573 };
const EXIT = { x: 2910, y: 9578 };
let core;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(DOOR.x, DOOR.y, true);
  PM.emitServerStartup({});
});

function channel() {
  const listeners = [];
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; },
    send() { return true; },
    onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  };
}

/** Enters the world on the saved character (a new one the first time), past the password; on a phone, so without the welcome screen. */
function login(name) {
  const save = GameConstants.PLAYER_PERSISTENCE.load(name) ?? null;
  const connection = new ClientConnection(channel());
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: !save, profile: "main",
    passwordHash: "x", save, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(1, 0);
  const { player } = connection;
  player.needsPlacement = false;
  const client = { name, connection, player, messages: [] };
  const sendMessage = player.sendMessage;
  player.sendMessage = function (message) { client.messages.push(String(message)); return sendMessage.apply(this, arguments); };
  return client;
}

/** Game ticks, the titans' damage healed as it comes; `mortal` is left to die. */
function ticks(n, mortal = null) {
  for (let i = 0; i < n; i++) {
    for (const player of World.getPlayers()) if (player && player !== mortal?.player && player.getHitpoints() > 0) player.setHitpoints(99);
    World.process();
  }
}

async function logout(client) {
  client.player.getForcedLogoutTimer().start(0);
  client.player.getSession().getChannel().close();
  for (let i = 0; i < 20 && World.getPlayerByName(client.name); i++) ticks(1);
  assert.ok(!World.getPlayerByName(client.name), "logged out");
  await GameConstants.PLAYER_PERSISTENCE.flush();
}

async function relog(client) {
  await logout(client);
  const back = login(client.name);
  ticks(4);
  return back;
}

/** Players at the tunnel, all on each other's friends' lists. The entrance's warning is answered for good. */
async function atTheDoor(t, size) {
  const party = Array.from({ length: size }, () => login(`titanr${next++}`));
  await new Promise(setImmediate); // a new account's character designer and Ironman choice open after the login
  for (const { player } of party) {
    PM.emitCustomEvent("account:skip-onboarding", { player });
    player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
    player.setAttribute("royal-titans:skip-warning", true);
    player.setAutoRetaliate(false); // only the tests hurt the titans
    for (const other of party) if (other.player !== player) player.getRelations().addFriend(Misc.stringToLongBigInt(other.name));
    player.moveTo(new core.Location(DOOR.x, DOOR.y, 0));
  }
  ticks(2);
  t.after(() => {
    for (const player of World.getPlayers()) if (player) { player.getForcedLogoutTimer().start(0); player.requestLogout(); }
    ticks(5);
    assert.equal(Area.sessions.size, 0, "no fight is left behind");
  });
  return party;
}

async function click(client, id, { x, y }, option) {
  const { player } = client;
  core.RegionManager.loadMapFiles(player.getLocation().getX(), player.getLocation().getY(), true);
  const clickType = core.ObjectDefinition.forPlayer(id, player).getInteractions().indexOf(option) + 1;
  assert.ok(clickType > 0, `object ${id} offers ${option}`);
  assert.equal(player.busy(), false, `${client.name} is free to click`);
  await client.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
}

const fightOf = ({ player }) => Area.sessionOfPlayer(player);
const inside = (client) => fightOf(client) !== null && client.player.getArea() === fightOf(client).area;

async function start(client) {
  await click(client, Shared.ENTRANCE_OBJECT, ENTRANCE, "Quick-start");
  ticks(12);
  assert.equal(inside(client), true, "in their own fight");
  return fightOf(client);
}

/** The box in front of the player. */
const box = ({ player }) => player.getDialogueManager().getCurrent()?.getText?.() ?? null;

/** Join on the tunnel, and whose fight. Returns the refusals the player was given. */
async function join(client, name) {
  client.player.moveTo(new core.Location(DOOR.x, DOOR.y, 0));
  ticks(2);
  await click(client, Shared.ENTRANCE_OBJECT, ENTRANCE, "Join");
  ticks(3);
  client.messages.length = 0;
  await client.connection.dispatch([{ type: "dialogue_input", value: name }]);
  ticks(12);
  return [...client.messages.filter((message) => message === NO_FIGHT), ...(box(client) === CRITICAL ? [CRITICAL] : [])];
}

/** The entrance's warning and its question, answered Yes. */
async function agree(client) {
  assert.equal(box(client), Shared.WARNING_MESSAGE);
  await client.connection.dispatch([{ type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 }]);
  ticks(1);
  const choice = (core.MultiChatboxPrompt.getPending(client.player)?.options ?? []).indexOf("Yes.") + 1;
  assert.ok(choice > 0, "the question");
  await client.connection.dispatch([{ type: "dialogue_continue", widgetId: core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex: choice }]);
  ticks(12);
}

/** Loot on the fire queen's corpse. Returns whether the player was refused as not worthy. */
function loot(client) {
  const npc = fightOf(client).branda;
  client.messages.length = 0;
  PM.emitNpcInteraction({ player: client.player, npc, npcId: npc.getId(), clickType: 1, handled: false });
  ticks(1);
  return client.messages.includes(UNWORTHY);
}

/** The last blow to a titan, by the hand of `killer`: one that nobody hurt leaves no corpse. */
function fell(titan, { player }) {
  titan.getCombat().addDamage(player, Shared.MAX_HITPOINTS);
  titan.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(Shared.MAX_HITPOINTS, core.HitMask.RED)]);
}

/** Both titans down, by the hand of `killer`. */
function killBoth(fight, killer) {
  for (const titan of [fight.branda, fight.eldric]) fell(titan, killer);
  for (let i = 0; i < 40 && !fight.over; i++) ticks(1);
  assert.equal(fight.over, true, "both are down");
}

/** The first damage to a titan: the fight is in its middle, and still open to newcomers. */
function hurt(fight) {
  fight.branda.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(10, core.HitMask.RED)]);
  ticks(3);
  assert.equal(fight.branda.getHitpoints(), Shared.MAX_HITPOINTS - 10);
}

/** Every way out of the fight but its end. */
const WAYS_OUT = {
  "by Quick-escape": async (client) => {
    const tile = Shared.instanceTile(fightOf(client).area, EXIT.x, EXIT.y, 0);
    await click(client, Shared.EXIT_OBJECT, tile, "Quick-escape");
    ticks(12);
  },
  "by a teleport": async ({ player }) => { player.moveTo(new core.Location(3222, 3218, 0)); ticks(3); },
  "by dying": async (client) => { client.player.setHitpoints(0); ticks(16, client); },
};

for (const [way, out] of Object.entries(WAYS_OUT)) {
  test(`a friend who left the fight ${way} can't join it again, and another friend can`, async (t) => {
    const [owner, first, other] = await atTheDoor(t, 3);
    let friend = first;
    const fight = await start(owner);
    assert.deepEqual(await join(friend, owner.name), []);
    assert.equal(fightOf(friend), fight);
    if (way !== "by dying") hurt(fight); // a death counts from the start
    await out(friend);
    assert.equal(fightOf(friend), null, "out of the fight");
    assert.ok(friend.player.getHitpoints() > 0, "up again");
    assert.deepEqual(await join(friend, owner.name), [CRITICAL]);
    assert.equal(fightOf(friend), null);
    friend = await relog(friend);
    assert.deepEqual(await join(friend, owner.name), [CRITICAL], "nor after a relog");
    assert.deepEqual(await join(other, owner.name), []);
    assert.equal(fightOf(other), fight);
  });
}

test("the refusal follows the warning; with both titans down a leaver comes in, without a share, and fights the next pair", async (t) => {
  const [owner, friend] = await atTheDoor(t, 2);
  const fight = await start(owner);
  await join(friend, owner.name);
  hurt(fight);
  await WAYS_OUT["by a teleport"](friend);
  friend.player.setAttribute("royal-titans:skip-warning", false);
  assert.deepEqual(await join(friend, owner.name), []);
  await agree(friend);
  assert.equal(box(friend), CRITICAL);
  assert.equal(fightOf(friend), null);

  const first = [fight.branda, fight.eldric];
  killBoth(fight, owner);
  await join(friend, owner.name);
  await agree(friend);
  assert.equal(fightOf(friend), fight, "in beside the corpses");
  assert.equal(loot(friend), true, "not worthy");
  assert.equal(loot(owner), false, "the owner's kill");
  const nextPair = () => [fight.branda, fight.eldric].every((titan) => titan?.isRegistered() && !first.includes(titan));
  for (let i = 0; i < 400 && !nextPair(); i++) ticks(1);
  assert.equal(nextPair(), true, "a new pair is up");
  assert.equal(inside(friend), true);
  await WAYS_OUT["by a teleport"](friend);
  assert.deepEqual(await join(friend, owner.name), []);
  await agree(friend);
  assert.equal(fightOf(friend), fight, "back with the pair nobody has hurt");
  killBoth(fight, friend);
  assert.equal(loot(friend), false, "their own kill");
});

test("a friend whose death ends as the last titan goes down has no share, also on the very same tick", async (t) => {
  const [owner, friend] = await atTheDoor(t, 2);
  let sameTick = false;
  for (const lead of [2, 3, 4]) { // ticks into the death at the last blow
    owner.player.moveTo(new core.Location(DOOR.x, DOOR.y, 0));
    ticks(2);
    const fight = await start(owner);
    await join(friend, owner.name);
    fell(fight.eldric, owner);
    for (let i = 0; i < 20 && !fight.eldricDown; i++) ticks(1);
    // A titan hit as it steps dies a tick later (NPCDeathTask), and Branda walks about until she lands: wait for that, and
    // for her to have stood 3 ticks, so that her death always takes as long.
    for (let i = 0; i < 40 && fight.branda.getAttribute(Shared.TELEPORTED_ATTRIBUTE) !== true; i++) ticks(1);
    assert.equal(fight.branda.getAttribute(Shared.TELEPORTED_ATTRIBUTE), true, "Branda has landed");
    ticks(3);
    friend.messages.length = 0;
    friend.player.setHitpoints(0);
    let [out, over] = [null, null];
    for (let i = 0; i < 20; i++) {
      if (i === lead) fell(fight.branda, owner);
      ticks(1, friend);
      if (out === null && fightOf(friend) === null) out = i;
      if (over === null && fight.over) over = i;
    }
    assert.ok(out !== null && over !== null, "dead, and the titans down");
    sameTick ||= out === over;
    assert.deepEqual(friend.messages.filter((message) => /kill count|eligible/.test(message)), []);
    assert.deepEqual(await join(friend, owner.name), []);
    assert.equal(loot(friend), true, `not worthy, ${lead} ticks into the death`);
    await WAYS_OUT["by a teleport"](friend);
    await WAYS_OUT["by a teleport"](owner);
  }
  assert.equal(sameTick, true, "one of them is on the same tick");
});

test("a member logged out as the titans go down still has a share", async (t) => {
  const [owner, first] = await atTheDoor(t, 2);
  const fight = await start(owner);
  await join(first, owner.name);
  await logout(first);
  killBoth(fight, owner);
  const friend = login(first.name);
  ticks(2);
  assert.equal(fightOf(friend), fight);
  assert.equal(loot(friend), false);
});

test("the starter logs out and comes back: a friend who was never in the fight can join by their name", async (t) => {
  const [first, friend, other] = await atTheDoor(t, 3);
  const fight = await start(first);
  await join(friend, first.name);
  const owner = await relog(first);
  assert.equal(fightOf(owner), fight, "back in the fight");
  hurt(fight);
  await WAYS_OUT["by Quick-escape"](friend);
  assert.deepEqual(await join(friend, owner.name), [CRITICAL], "told to wait");
  assert.deepEqual(await join(other, owner.name), []);
  assert.equal(fightOf(other), fight);
});

test("a member who logs out in the fight and comes back hasn't left it", async (t) => {
  const [owner, first] = await atTheDoor(t, 2);
  const fight = await start(owner);
  await join(first, owner.name);
  hurt(fight);
  const friend = await relog(first);
  assert.equal(fightOf(friend), fight);
  assert.equal(inside(friend), true);
  assert.equal(fight.left.size, 0);
});

test("the owner's relog while a friend is at the entrance's question doesn't turn the friend away", async (t) => {
  const [first, friend, other] = await atTheDoor(t, 3);
  other.player.setAttribute("royal-titans:skip-warning", false);
  const fight = await start(first);
  await join(other, first.name);
  assert.equal(fightOf(other), null, "still at the entrance");
  await join(friend, first.name); // the fight lasts while somebody is in it
  const owner = await relog(first);
  assert.equal(fightOf(owner), fight);
  await WAYS_OUT["by Quick-escape"](friend);
  other.messages.length = 0;
  await agree(other);
  assert.equal(other.messages.includes(NO_FIGHT), false);
  assert.equal(fightOf(other), fight);
});

test("the starter who left asks by the name of the friend who fights on, and so can others", async (t) => {
  const [owner, friend, other] = await atTheDoor(t, 3);
  const fight = await start(owner);
  await join(friend, owner.name);
  await WAYS_OUT["by Quick-escape"](owner);
  assert.equal(fightOf(friend), fight, "the friend fights on");
  assert.deepEqual(await join(owner, friend.name), []);
  assert.equal(fightOf(owner), fight, "back before anyone hurt a titan");

  hurt(fight);
  await WAYS_OUT["by Quick-escape"](owner);
  assert.deepEqual(await join(owner, friend.name), [CRITICAL]);
  assert.deepEqual(await join(other, friend.name), []);
  assert.equal(fightOf(other), fight);
  await WAYS_OUT["by a teleport"](other);

  killBoth(fight, friend);
  assert.deepEqual(await join(owner, friend.name), []);
  assert.equal(fightOf(owner), fight, "in beside the corpses");
  assert.equal(loot(owner), true, "not worthy");
  await WAYS_OUT["by a teleport"](friend);
  assert.deepEqual(await join(friend, owner.name), []);
  assert.equal(loot(friend), false, "out and back doesn't cost them their share");
});

test("nobody can be joined by the name of a player who has left", async (t) => {
  const [owner, friend, other] = await atTheDoor(t, 3);
  const fight = await start(owner);
  await join(friend, owner.name);
  await WAYS_OUT["by a teleport"](owner);
  assert.deepEqual(await join(other, owner.name), [NO_FIGHT]);
  assert.equal(fight.players.length, 1);
});
