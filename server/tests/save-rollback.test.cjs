// Run after `yarn build`: node --test tests/save-rollback.test.cjs
// ::rollback of a character who is online (docs/player-saves.md): they leave the world in the same step, before their
// copy is put back. Real connections, commands, trades, deaths and SQLite saves.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("save-rollback");
const assert = require("node:assert/strict");
const path = require("node:path");
const { afterEach, before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameConstants } = require("../dist/game/GameConstants");
const { InterfaceLayoutDefinitionLoader } = require("../dist/game/definition/loader/impl/InterfaceLayoutDefinitionLoader");

const WHIP = 4151, COINS = 995, LOGS = 1511;
const DEATH_TICKS = 5, WILDERNESS = [3100, 3600];
let core, next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  new InterfaceLayoutDefinitionLoader().load(); // the duel's confirm screen
  PM.emitServerStartup({});
});
afterEach(async () => {
  for (const item of [...World.getItems()]) core.ItemOnGroundManager.deregister(item);
  for (const player of [...World.getPlayers()]) {
    player.getCombat().reset();
    player.getForcedLogoutTimer().start(0);
    player.getSession().getChannel().close();
  }
  await settle();
  for (let i = 0; i < 30 && World.getPlayers().sizeReturn() > 0; i++) World.process();
  assert.equal(World.getPlayers().sizeReturn(), 0);
  await saves().flush();
});

const settle = () => new Promise((resolve) => setImmediate(resolve));
const saves = () => GameConstants.PLAYER_PERSISTENCE;
const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };
const online = (client) => World.getPlayerByName(client.name) === client.player;
const held = (client, id) => client.player.getInventory().getAmount(id);
const stored = (client, id) => saves().load(client.name).getInventory().filter((item) => item.getId() === id).reduce((n, item) => n + item.getAmount(), 0);
const lying = (client, id) => World.getItems().filter((item) => item.getItem().getId() === id && !item.isPendingRemoval()
  && item.getPosition().getDistance(client.at) <= 2).length;

function channel() {
  const listeners = [];
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; },
    send() { return true; }, onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      // As a real socket: the close is reported later, not within the call.
      setImmediate(() => { for (const listener of listeners) listener(1006, ""); });
    },
    disconnect() { this.close(); },
  };
}

async function enter([x, y] = [3205, 3225], name = `restored${next++}`) {
  const socket = channel();
  const connection = new ClientConnection(socket);
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: true, profile: "main",
    passwordHash: "x", save: saves().load(name) ?? null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const player = connection.player;
  core.RegionManager.loadMapFiles(x, y, true);
  player.moveTo(new core.Location(x, y, 0));
  player.needsPlacement = false;
  PM.emitCustomEvent("gravestones:met-death", { player });
  PM.emitCustomEvent("account:skip-onboarding", { player });
  player.getPacketSender().sendInterfaceRemoval();
  const client = { name, socket, connection, player, at: new core.Location(x, y, 0) };
  ticks(1);
  return client;
}

/** A character with a copy of `coins` alone, who has since got a whip and logs. */
async function withCopy(place, coins = 100) {
  const client = await enter(place);
  client.player.getInventory().resetItems();
  client.player.getInventory().adds(COINS, coins);
  saves().save(client.player, "autosave");
  await saves().flush();
  client.copy = saves().listSnapshots(client.name, 1)[0].id;
  client.player.getInventory().adds(WHIP, 1);
  client.player.getInventory().adds(LOGS, 1);
  return client;
}

async function owner(place) {
  const client = await enter(place);
  client.player.setRights(core.PlayerRights.OWNER);
  return client;
}

/** Everyone's input of one tick, handled in this order. */
async function turn(...inputs) {
  World.playerProcessOrder = [...new Set([...inputs.map(([client]) => client.player), ...World.playerProcessOrder])];
  World.nextPlayerOrderShuffleCycle = Infinity;
  for (const [client, ...packets] of inputs) await client.connection.dispatch(packets);
  ticks(1);
}
const rollback = (client) => ({ type: "chat", messageType: "public", text: `::rollback ${client.name} #${client.copy}` });
const drop = (id, client) => ({ type: "inventory_action", slot: client.player.getInventory().getSlotForItemId(id), itemId: id, widgetId: 149 << 16, option: "Drop" });

const accept = { type: "trade_action", action: "confirm_accept" };

/** Someone just hit stays in the world after losing their connection. */
function fight(client, attacker) {
  client.player.getCombat().setUnderAttack(attacker.player);
  client.player.getCombat().addDamage(attacker.player, 99);
}

/** Out of the world, with the copy stored and the state they left with kept as the newest copy before it. */
async function restored(client) {
  assert.equal(online(client), false);
  assert.equal(client.player.hasLeftWorld(), true);
  await saves().flush();
  assert.deepEqual([stored(client, COINS), stored(client, WHIP)], [100, 0]);
  const [newest, before] = saves().listSnapshots(client.name, 2);
  assert.deepEqual([newest.reason, before.reason], ["rollback", "logout"]);
}

/** Both on the second trade screen, `a` offering their whip and `b` having accepted. */
async function trading(a, b) {
  const both = [a, b].map((client) => client.player.getTrading());
  for (const own of both) {
    own.button_delay.finished = own.request_delay.finished = () => true;
    own.acceptDelayRemaining = () => 0;
  }
  both[0].requestTrade(b.player);
  both[1].requestTrade(a.player);
  const inventory = a.player.getInventory();
  both[0].handleItem(WHIP, 1, inventory.getSlotForItemId(WHIP), inventory, both[0].getContainer());
  for (const own of both) own.acceptTrade();
  both[1].acceptTrade();
  assert.equal(a.player.getInterfaceId(), 334, "the second screen");
}

const fill = (client) => { while (client.player.getInventory().getFreeSlots() > 0) client.player.getInventory().add(new core.Item(LOGS, 1), false); };
const waiting = (client) => (client.player.getAttribute("inventory:window-items") ?? []).map(({ id, amount }) => [id, amount]);
/** Everything of theirs on the floor, wherever it is. */
const floor = (client) => core.ItemOnGroundManager.ownedBy(client.name).map((item) => item.getItem().getId());

/** A plugin that hears of a removal before any other does. */
function onRemoval(t, handler) {
  PM.createApi("Test").onCustomEvent("player:removing-now", handler);
  const hooks = PM.customEventHooks.get("player:removing-now");
  hooks.unshift(hooks.pop());
  t.after(() => hooks.splice(hooks.findIndex((hook) => hook.handler === handler), 1));
}

/** Both in the arena: `client` staked their whip, `opponent` 700 coins. */
async function duelling() {
  const { accept, sessions, legacyChallenge } = require("../plugins/minigames/DuelArena.plugin")._test;
  const [client, opponent] = [await withCopy([3366, 3270]), await withCopy([3367, 3270])];
  client.player.getInventory().deleteNumber(LOGS, 1);
  opponent.player.getInventory().resetItems();
  opponent.player.getInventory().adds(COINS, 700);
  for (const { player } of [client, opponent]) player.getPacketSender().sendInterfaceRemoval(); // the new character's looks
  legacyChallenge(client.player, opponent.player);
  legacyChallenge(opponent.player, client.player);
  const session = sessions.get(client.player);
  for (const [{ player }, itemId] of [[client, WHIP], [opponent, COINS]]) PM.emitInterfaceActionClick({
    player, groupId: 85, childId: 0, buttonId: 85 << 16, action: 4, opId: 4, slot: player.getInventory().getSlotForItemId(itemId), itemId, handled: false,
  });
  for (let round = 0; round < 2; round++) for (const { player } of [client, opponent]) accept(player, session);
  assert.equal(session.stage, "fight");
  assert.deepEqual([held(client, WHIP), held(opponent, COINS)], [0, 0]);
  return { sessions, client, opponent };
}

test("a staked duel is called off: each has their own stake, whoever is ahead", async () => {
  const admin = await owner();
  const { sessions, client, opponent } = await duelling();
  fight(client, opponent);
  fill(client);
  await turn([admin, rollback(client)]);
  await restored(client);
  assert.deepEqual([held(opponent, COINS), held(opponent, WHIP)], [700, 0]);
  assert.deepEqual(waiting(client), [[WHIP, 1]], "beside their full pack, so in the history");
  assert.deepEqual([floor(client), floor(opponent)], [[], []]);
  assert.equal(sessions.size, 0);
  ticks(2);
  assert.equal(online(opponent), true);
  assert.equal(held(opponent, COINS), 700);
});

test("both duellists rolled back in one tick: each is out with their copy and their own stake is in the history", async () => {
  const admins = [await owner(), await owner()];
  const { sessions, client, opponent } = await duelling();
  await turn([admins[0], rollback(client)], [admins[1], rollback(opponent)]);
  for (const each of [client, opponent]) await restored(each);
  assert.deepEqual([held(client, WHIP), held(client, COINS)], [1, 100]);
  assert.deepEqual([held(opponent, WHIP), held(opponent, COINS)], [0, 700]);
  assert.deepEqual([floor(client), floor(opponent)], [[], []]);
  assert.equal(sessions.size, 0);
});

test("a duel is called off whatever another plugin does with the removal", async (t) => {
  const admin = await owner();
  const { sessions, client, opponent } = await duelling();
  const errors = t.mock.method(console, "error", () => {});
  let threw = 0;
  onRemoval(t, ({ player }) => { if (player === client.player) { threw++; throw new Error("a plugin's own"); } });
  await turn([admin, rollback(client)]);
  await restored(client);
  assert.equal(threw, 1);
  assert.ok(errors.mock.callCount() > 0, "logged");
  assert.deepEqual([held(client, WHIP), held(opponent, COINS)], [1, 700]);
  assert.equal(sessions.size, 0);
});

/** A rat pit match under way, for 100 coins each. */
async function betting(t) {
  const Match = require("../plugins/minigames/ratpits/Match.RatPits");
  const Common = require("../plugins/minigames/ratpits/Common.RatPits");
  const [client, opponent] = [await withCopy([2650, 9640]), await enter([2651, 9640])];
  opponent.player.getInventory().resetItems();
  opponent.player.getInventory().adds(COINS, 1000);
  const both = [client, opponent].map(({ player }) => player);
  for (const player of both) {
    const cat = core.NPC.create(5591, player.getLocation().clone().add(1, 0));
    cat.setPet(true);
    cat.setOwner(player);
    World.getNpcs().add(cat);
    player.setAttribute("pets:current", cat);
    t.after(() => { if (cat.isRegistered()) World.getNpcs().remove(cat); });
  }
  require("../plugins/quests/QuestRuntime").questNamed("Ratcatchers").setStage(client.player, 7);
  require("../plugins/quests/QuestRuntime").questNamed("Ratcatchers").setStage(opponent.player, 7);
  assert.equal(Match.startSession({
    pit: Common.playerPit(client.player), players: both,
    strategies: both.map((player) => [player, Common.STRATEGIES.none]), cats: both.map((player) => [player, Common.followerCat(player)]),
  }), true);
  assert.equal(Match.startFight(Match.sessionOf(client.player)), true);
  assert.deepEqual([held(client, COINS), held(opponent, COINS)], [0, 900]);
  return { Match, client, opponent };
}

test("a rat pit match is called off: each has their own bet back", async (t) => {
  const admin = await owner();
  const { Match, client, opponent } = await betting(t);
  fill(client);
  fight(client, opponent);
  await turn([admin, rollback(client)]);
  await restored(client);
  assert.deepEqual([waiting(client), floor(client)], [[[COINS, 100]], []]);
  assert.equal(held(opponent, COINS), 1000);
  assert.equal(Match.sessionOf(opponent.player), null);
});

/** Something in their inventory that no save is written with, until `mend`. */
const spoil = (client) => client.player.getInventory().setItem(27, new core.Item(LOGS, NaN));
const mend = (client) => client.player.getInventory().setItem(27, new core.Item(-1, 0));

for (const side of ["loser", "winner"]) test(`when the ${side} can't be saved, a staked duel gives each their own stake back`, async (t) => {
  t.mock.method(console, "error", () => {});
  const { sessions, client, opponent } = await duelling();
  const broken = side === "loser" ? client : opponent;
  spoil(broken);
  client.player.appendDeath();
  ticks(6);
  assert.equal(sessions.size, 0);
  assert.deepEqual([client, opponent].map((each) => [held(each, WHIP), held(each, COINS)]), [[1, 100], [0, 700]]);
  mend(broken);
  saves().saveTogether([client.player, opponent.player], "autosave");
  await saves().flush();
});

test("when a player can't be saved, a rat pit match gives each their own bet back", async (t) => {
  t.mock.method(console, "error", () => {});
  const { Match, client, opponent } = await betting(t);
  spoil(client);
  assert.equal(Match.cancelForPlayer(client.player), true, "leaving loses the match");
  assert.deepEqual([held(client, COINS), held(opponent, COINS)], [100, 1000]);
  assert.equal(Match.sessionOf(opponent.player), null);
  mend(client);
  saves().saveTogether([client.player, opponent.player], "autosave");
  await saves().flush();
});

/** The price checker open with the client's whip in it. */
async function checking({ connection, player }) {
  await connection.dispatch([{ type: "widget_action", widgetId: (387 << 16) | 3, groupId: 387, childId: 3, buttonNum: 1, opId: 1, slot: -1, itemId: -1 }]);
  connection.processTurnPackets();
  assert.equal(player.getInterfaceId(), 464);
  const checker = player.__priceCheckerContainer;
  player.getInventory().switchItem(checker, new core.Item(WHIP, 1), false, player.getInventory().getSlotForItemId(WHIP), true);
  assert.equal(checker.getAmount(WHIP), 1);
}

test("what the price checker has no room for isn't left on the floor", async () => {
  const admin = await owner(WILDERNESS);
  const [client, killer] = [await withCopy(WILDERNESS), await enter(WILDERNESS)];
  await checking(client);
  fill(client);
  fight(client, killer);
  await turn([admin, rollback(client)]);
  await restored(client);
  assert.deepEqual([floor(client), waiting(client)], [[], [[WHIP, 1]]]);
});

for (const [name, open] of [["the price checker", (client) => checking(client)], ["a trade", async (client) => trading(client, await enter([3206, 3225]))]]) {
  test(`what ${name} has no room for isn't left on the floor when an activity hands it back first`, async (t) => {
    const admin = await owner();
    const client = await withCopy();
    await open(client);
    fill(client);
    // As a raid or a minigame gives its player their window items as they leave it.
    onRemoval(t, ({ player }) => {
      if (player === client.player) PM.emitCustomEvent("price-checker:close", { player, overflowAt: new core.Location(3205, 3230, 0) });
    });
    await turn([admin, rollback(client)]);
    await restored(client);
    assert.deepEqual([floor(client), waiting(client), held(client, WHIP)], [[], [[WHIP, 1]], 0]);
  });
}

test("a trade about to be accepted is off, and the items stay with their owners", async () => {
  const admin = await owner();
  const [client, partner] = [await withCopy(), await enter()];
  await trading(client, partner);
  await turn([admin, rollback(client)], [client, accept]);
  await restored(client);
  assert.equal(held(partner, WHIP), 0);
  assert.equal(partner.player.getTrading().getInteract(), null);
  ticks(1);
  assert.equal(online(partner), true);
});

test("a fight doesn't keep them in the world, and nothing they own is left behind", async () => {
  const admin = await owner(WILDERNESS);
  const [client, killer] = [await withCopy(WILDERNESS), await enter(WILDERNESS)];
  fight(client, killer);
  await turn([admin, rollback(client)], [client, drop(LOGS, client)]);
  await restored(client);
  ticks(DEATH_TICKS + 1);
  assert.deepEqual([lying(client, WHIP), lying(client, LOGS)], [0, 0]);
});

test("a death under way ends there: the killer gets nothing", async () => {
  const admin = await owner(WILDERNESS);
  const [client, killer] = [await withCopy(WILDERNESS), await enter(WILDERNESS)];
  client.player.setSkullType(core.SkullType.WHITE_SKULL);
  client.player.setSkullTimer(5000); // nothing kept
  fight(client, killer);
  client.player.setHitpoints(0);
  ticks(1);
  assert.equal(client.player.isFinishingDeath(), true);
  await turn([admin, rollback(client)]);
  await restored(client);
  ticks(DEATH_TICKS + 1);
  assert.deepEqual([lying(client, WHIP), lying(client, LOGS)], [0, 0]);
});

test("an owner who rolls themselves back does nothing more that tick", async () => {
  const client = await withCopy();
  client.player.setRights(core.PlayerRights.OWNER);
  await turn([client, rollback(client), drop(LOGS, client)]);
  await restored(client);
  assert.deepEqual([lying(client, WHIP), lying(client, LOGS)], [0, 0]);
});

test("whoever has left takes no turn, their own or what was left of it", async (t) => {
  const admin = await owner();
  const [client, own] = [await withCopy(), await withCopy()];
  own.player.setRights(core.PlayerRights.OWNER);
  const acted = [];
  const emit = PM.emitPlayerProcess.bind(PM);
  t.mock.method(PM, "emitPlayerProcess", (event) => { acted.push(event.player.getUsername()); return emit(event); });
  for (const { player } of [client, own]) {
    const process = player.getTimers().process.bind(player.getTimers());
    t.mock.method(player.getTimers(), "process", () => { if (player.hasLeftWorld()) acted.push("turn"); process(); });
  }
  await turn([admin, rollback(client)], [client], [own, rollback(own)]);
  await restored(client);
  await restored(own);
  assert.equal(acted.includes(admin.name), true);
  for (const what of [client.name, own.name, "turn"]) assert.equal(acted.includes(what), false, what);
});

test("they log back in with the copy, and what they do then is saved", async () => {
  const admin = await owner();
  const client = await withCopy();
  await turn([admin, rollback(client)]);
  const again = await enter(undefined, client.name);
  assert.deepEqual([held(again, COINS), held(again, WHIP)], [100, 0]);
  again.player.getInventory().adds(COINS, 5);
  saves().save(again.player, "autosave");
  assert.equal(stored(again, COINS), 105);
});

test("a login under way in another client enters with the copy", async () => {
  const admin = await owner();
  const client = await withCopy();
  const connection = new ClientConnection(channel());
  connection.offlineWriteMark = saves().offlineWriteMark();
  connection.pending = {
    username: client.name, credentialName: client.name, isNewLoginAccount: false, profile: "main",
    passwordHash: "x", save: saves().load(client.name), loginTokens: null, reconnect: false,
  };
  saves().save(client.player, "autosave"); // the whip is stored now
  await turn([admin, rollback(client)]);
  connection.enterWorld(0, 0);
  const player = connection.player;
  assert.deepEqual([COINS, WHIP].map((id) => player.getInventory().getAmount(id)), [100, 0]);
});
