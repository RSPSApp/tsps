// The Emir's Arena's Challenge and Load-outs from player to player, by the client's own bytes. Run after `yarn build`.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("emirs-arena");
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
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const { ClientPacketId: NativeClientPacketId } = require("../dist/net/protocol/NativeClientPackets");
const { GameConstants } = require("../dist/game/GameConstants");
const { PlayerStatus } = require("../dist/game/model/PlayerStatus");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { InterfaceLayoutDefinitionLoader } = require("../dist/game/definition/loader/impl/InterfaceLayoutDefinitionLoader");

const Duel = require("../plugins/minigames/duelarena/UnrankedDuel.DuelArena");
const Stash = require("../plugins/minigames/duelarena/Stash.DuelArena");
const Common = require("../plugins/minigames/duelarena/Common.DuelArena");
const Battle = require("../plugins/minigames/duelarena/Battle.DuelArena");
const Loadouts = require("../plugins/minigames/duelarena/Loadouts.DuelArena");
const { sessions, accept, cancel } = Duel._test;
let core, engine, exit, I, next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  new NpcDefinitionLoader().load();
  new InterfaceLayoutDefinitionLoader().load(); // the Legacy Duel's two screens
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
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
  Server.shuttingDown = false;
  saves().resumeSaves();
  for (const player of [...World.getPlayers()]) if (player) await leave(player);
  await saves().flush();
});

const saves = () => GameConstants.PLAYER_PERSISTENCE;
const ticks = async (n) => { for (let i = 0; i < n; i++) await engine.run(); };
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

async function enter() {
  const at = [3366, 3270, 0];
  const client = connect(`activity${next++}`, null);
  const { player } = client;
  const skill = core.Skill.HITPOINTS;
  player.getSkillManager().setExperience(skill, core.SkillManager.getExperienceForLevel(80)).setMaxLevels(skill, 80, false).setCurrentLevel(skill, 80, false);
  PM.emitCustomEvent("account:skip-onboarding", { player });
  core.RegionManager.loadMapFiles(at[0], at[1], true);
  player.moveTo(new core.Location(...at));
  player.needsPlacement = false;
  await new Promise((resolve) => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval();
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  await ticks(2);
  return client;
}

// Every packet below is the client's own bytes put through the server's decoder.
const DUEL = "pvp_arena_unrankedduel:";
/** The short the client writes for a button without a slot. */
const NO_SLOT = 0xffff;
const EQUIPMENT_STATS = (387 << 16) | 1;

function decode(bytes) {
  const packets = decodeClientPackets(Buffer.from(bytes));
  assert.equal(packets.length, 1);
  return packets[0];
}
const u16 = value => [(value >> 8) & 255, value & 255];
const u32 = value => [...u16(value >>> 16), ...u16(value & 65535)];
const u16addLe = value => [(value >> 8) & 255, (value + 128) & 255];

/** IF_BUTTON1: widget, slot, item. */
function button(name, slot = NO_SLOT) {
  return decode([23, ...u32(Common.component(DUEL + name)), ...u16(slot), ...u16(NO_SLOT)]);
}
/** IF_BUTTON: the short form, with no slot at all. */
const simpleButton = widgetId => decode([13, ...u32(widgetId)]);
/** RESUME_COUNTDIALOG. */
const amount = value => decode([192, ...u32(value)]);
/** RESUME_PAUSEBUTTON on the duel-type menu's option. */
const option = index => decode([62, ...u16addLe(index), ...u32((219 << 16) | 1)]);
/** OPPLAYER1: Challenge, in the Emir's Arena. */
const challengeOption = target => decode([44, 128, ...u16(target.getIndex())]);
/** OPPLAYER2: Trade with. */
const tradeOption = target => decode([45, 0, ...u16(target.getIndex())]);
/** OPPLAYER4: Load-outs, in the Emir's Arena. */
const loadoutsOption = target => decode([73, ...u16(target.getIndex()), 0]);
/** An item's second option in the backpack (Swing, Bury). */
const useItem = (player, id) => {
  const slot = player.getInventory().getItems().findIndex(item => item?.getId() === id);
  assert.ok(slot >= 0);
  return decode([25, ...u32(149 << 16), ...u16(slot), ...u16(id)]);
};
/** IF_CLOSE: Escape, or a window's close button. */
const closeWindow = () => decode([NativeClientPacketId.IF_CLOSE]);

async function click(client, ...packets) {
  await client.connection.dispatch(packets);
  client.connection.processTurnPackets();
}

// Compared as booleans: a failed assert.equal prints both players whole, which takes gigabytes.
const invited = (from, to) => Duel._test.invites.get(from.player)?.target === to.player;
const SHARED = "pvp_arena_stagingarea_shareloadout";
const on = (client, name) => client.player.getInterfaceId() === Common.interfaceId(name);
const BUSY_LINE = "That player is currently busy.";

/** The chat lines sent to a player from now on. */
function hears(t, { player }) {
  const sender = player.getPacketSender(), lines = [];
  for (const name of ["sendMessage", "sendTypedMessage"]) {
    const send = sender[name].bind(sender);
    t.mock.method(sender, name, (...args) => { lines.push(args.find(arg => typeof arg === "string")); return send(...args); });
  }
  return lines;
}

async function ask(from, to) {
  await click(from, challengeOption(to.player));
  await ticks(2);
}
async function invite(a, b) {
  await ask(a, b);
  await click(a, option(1));
  assert.ok(invited(a, b));
}
async function screens(a, b) {
  await ask(b, a);
  assert.ok(on(a, "pvp_arena_unrankedduel") && on(b, "pvp_arena_unrankedduel"));
}
async function builds(a, b) {
  for (const client of [a, b]) await click(client, button("build_confirm"));
  assert.equal(sessions.get(a.player)?.stage, "loadout");
}
async function fight(a, b) {
  for (const client of [a, b]) await click(client, button("opponent_confirm"));
  assert.ok(Battle.fightFor(a.player) && Battle.fightFor(a.player) === Battle.fightFor(b.player));
}

/** A server stop that is called off once everybody is saved. */
async function calledOffStop(t) {
  const failure = new Error("arena stop called off"), report = console.error, reasons = [];
  const log = t.mock.method(console, "error", (...args) => { if (!args.includes(failure)) report(...args); });
  await Server.gracefulShutdown("test", "exit", { afterPersist() { throw failure; }, onCancelled: reason => reasons.push(reason) });
  log.mock.restore();
  assert.match(reasons.join(), /called off/);
  assert.equal(exit.mock.callCount(), 0);
  await ticks(2);
}

// ---------------------------------------------------------------- what this changes

test("an old load-out offer answered during a duel's screen leaves the screen, and can be answered after it", async () => {
  const a = await enter(), b = await enter(), c = await enter();
  await click(b, loadoutsOption(c.player));
  await ticks(2);
  await invite(a, b);
  await screens(a, b);
  await click(c, loadoutsOption(b.player));
  await ticks(2);
  assert.ok(on(a, "pvp_arena_unrankedduel") && on(b, "pvp_arena_unrankedduel"));
  await builds(a, b);
  await click(b, closeWindow());
  await click(b, loadoutsOption(c.player));
  await ticks(2);
  assert.ok(on(b, SHARED) && on(c, SHARED));
});

test("an old load-out offer leaves a Legacy Duel's options up too", async () => {
  const a = await enter(), b = await enter(), c = await enter();
  await click(b, loadoutsOption(c.player));
  await ticks(2);
  await ask(a, b);
  await click(a, option(2));
  await ticks(5);
  await ask(b, a);
  const window = b.player.getInterfaceId();
  assert.ok(window >= 0 && a.player.getInterfaceId() === window);
  await click(c, loadoutsOption(b.player));
  await ticks(2);
  assert.equal(b.player.getInterfaceId(), window);
  assert.equal(a.player.getInterfaceId(), window);
});

test("Challenge on a player with a duel's screen up says that they are busy", async (t) => {
  const a = await enter(), b = await enter(), c = await enter();
  await ask(c, a);
  await invite(a, b);
  await screens(a, b);
  const said = hears(t, c);
  await click(c, option(1)); // the question was asked before the duel
  await ticks(1);
  assert.deepEqual(said.splice(0), [BUSY_LINE]);
  await ask(c, b);
  assert.deepEqual(said, [BUSY_LINE]);
  assert.ok(sessions.has(a.player) && !invited(c, a) && !invited(c, b));
});

test("a trade is not ended by an old invitation or load-out offer that somebody else answers", async (t) => {
  const a = await enter(), b = await enter(), c = await enter();
  await click(a, loadoutsOption(b.player));
  await ticks(2);
  await invite(a, b);
  await click(a, tradeOption(c.player));
  await ticks(2);
  await click(c, tradeOption(a.player));
  await ticks(2);
  const window = a.player.getInterfaceId();
  const trading = () => [a, c].every(({ player }) => player.getStatus() === PlayerStatus.TRADING && player.getInterfaceId() === window);
  assert.ok(window >= 0 && trading());
  const said = hears(t, b);
  await ask(b, a);
  assert.deepEqual(said, [BUSY_LINE]);
  await click(b, loadoutsOption(a.player));
  await ticks(2);
  assert.ok(trading());
  await click(c, closeWindow());
  await screens(a, b); // the invitation still stands
});

test("an invitation answered on the way into the player's own trade says so, and can be answered after the trade", async (t) => {
  const a = await enter(), b = await enter(), c = await enter();
  await invite(b, a);
  b.player.moveTo(new core.Location(3366, 3276, 0));
  await click(a, tradeOption(c.player));
  await ticks(2);
  const said = hears(t, a);
  await click(a, challengeOption(b.player)); // the trade opens while they walk up
  await ticks(1);
  await click(c, tradeOption(a.player));
  await ticks(8);
  assert.deepEqual(said, ["You cannot do that right now."]);
  for (const { player } of [a, c]) assert.equal(player.getStatus(), PlayerStatus.TRADING);
  assert.equal(sessions.has(b.player), false);
  await click(c, closeWindow());
  await screens(b, a);
});

/** Who logs in first: the world's turn goes by it, so a click of the third player comes before or after the pair's. */
const LOGIN_ORDERS = [["a", "b", "c"], ["c", "b", "a"]];
async function three(order) {
  const who = {};
  for (const name of order) who[name] = await enter();
  return who;
}
async function share(a, b) {
  await click(a, loadoutsOption(b.player));
  await ticks(2);
  await click(b, loadoutsOption(a.player));
  await ticks(2);
  assert.ok(on(a, SHARED) && on(b, SHARED));
}

for (const order of LOGIN_ORDERS) {
  test(`shared load-outs are not ended by a third player, who can answer the old challenge after them (${order})`, async (t) => {
    const { a, b, c } = await three(order);
    for (const [maker, partner] of [[a, c], [c, a]]) { // who of the two made the challenge
      await invite(maker, b);
      await share(maker, partner);
      const said = hears(t, b), still = () => on(a, SHARED) && on(c, SHARED);
      await ask(b, maker); // the answer
      assert.deepEqual(said.splice(0), [BUSY_LINE]);
      assert.ok(still() && invited(maker, b));
      for (const option of [tradeOption, loadoutsOption]) {
        for (const { player } of [maker, partner]) {
          await click(b, option(player));
          await ticks(2);
          assert.deepEqual(said.splice(0), [BUSY_LINE]);
          assert.ok(still());
        }
      }
      await ask(b, partner); // a new challenge to the other one takes nothing from them either
      await click(b, option(1));
      assert.deepEqual(said, [`Challenging ${partner.player.getDisplayName()}...`]);
      assert.ok(still() && invited(b, partner));
      await click(partner, closeWindow());
      await screens(maker, b);
      await click(b, closeWindow());
      await ticks(1);
    }
  });

  test(`a challenge answered on the way into the player's own shared load-outs says so, and can be answered after them (${order})`, async (t) => {
    const { a, b, c } = await three(order);
    await invite(b, a);
    await click(a, loadoutsOption(c.player));
    await ticks(2);
    b.player.moveTo(new core.Location(3366, 3276, 0));
    await click(a, challengeOption(b.player));
    await ticks(1);
    const said = hears(t, a);
    await click(c, loadoutsOption(a.player)); // the load-outs open while they walk up
    await ticks(8);
    assert.deepEqual(said, ["You cannot do that right now."]);
    assert.ok(on(a, SHARED) && on(c, SHARED) && !sessions.has(b.player));
    await click(c, closeWindow());
    await screens(b, a);
  });
}

for (const order of LOGIN_ORDERS) {
  for (const legacy of [false, true]) {
    test(`either kind of duel picked once the target fights ${legacy ? "a Legacy" : "an unranked"} Duel says that they are busy (${order})`, async (t) => {
      for (const kind of [1, 2]) {
        for (const begun of [false, true]) { // in the count before the fight, and after it
          const { a, b, c } = await three(order);
          await ask(c, a);
          if (legacy) {
            await legacyOptions(a, b);
            await legacyConfirm(a, b);
            await legacyFight(a, b);
          } else {
            await invite(a, b);
            await screens(a, b);
            await builds(a, b);
            await fight(a, b);
          }
          if (begun) await ticks(25);
          assert.equal(Battle.fightFor(a.player).begun, begun);
          const said = hears(t, c);
          await click(c, option(kind));
          assert.deepEqual(said, [BUSY_LINE]);
          assert.equal(invited(c, a), false);
          for (const client of [c, a, b]) await leave(client.player);
        }
      }
    });
  }
}

// ---------------------------------------------------------------- what stays as it was

test("a player who is trading can be invited, and answers after the trade", async (t) => {
  for (const askedFirst of [true, false]) {
    const a = await enter(), b = await enter(), c = await enter();
    if (askedFirst) await ask(b, a);
    await click(a, tradeOption(c.player));
    await ticks(2);
    await click(c, tradeOption(a.player));
    await ticks(2);
    if (!askedFirst) await ask(b, a);
    const said = hears(t, b);
    await click(b, option(1));
    assert.deepEqual(said, [`Challenging ${a.player.getDisplayName()}...`]);
    assert.ok(invited(b, a));
    assert.equal(a.player.getStatus(), PlayerStatus.TRADING);
    await click(c, closeWindow());
    await screens(b, a);
  }
});

test("a whole unranked duel, from the challenge to the fight and both players' own items in their saves", async () => {
  const a = await enter(), b = await enter();
  for (const { player } of [a, b]) player.getInventory().add(new core.Item(I.BUCKET, 3), false);
  await invite(a, b);
  await screens(a, b);
  const session = sessions.get(a.player), build = (session.build + 1) % 3;
  await click(a, button("build_confirm"));
  await click(b, button("buildtypes", build));
  assert.equal(session.acceptedBuild.size, 0, "a changed build is accepted again by both");
  // One player's button carries the empty slot, the other's is the short form without one.
  await click(a, button("build_confirm"));
  await click(b, simpleButton(Common.component(DUEL + "build_confirm")));
  assert.equal(session.stage, "loadout");
  // Copy asked twice, and an edit under the question: Yes copies what the other has by then.
  await click(a, button("opponent_copy"), button("opponent_copy"));
  const slot = Loadouts.loadout(b.player, build).inventory.findIndex(value => value > 0);
  await click(b, button(build + "inventory", slot));
  await click(a, amount(1));
  assert.equal(Loadouts.loadout(a.player, build).inventory[slot], 0);
  assert.deepEqual(Loadouts.loadout(a.player, build), Loadouts.loadout(b.player, build));
  await fight(a, b);
  for (const { player } of [a, b]) {
    assert.ok(Stash.stashed(player));
    assert.equal(player.getInventory().getAmount(I.BUCKET), 0);
  }
  for (const client of [a, b]) await leave(client.player);
  await saves().flush();
  for (const { name } of [a, b]) {
    assert.equal(saves().load(name).getInventory().filter(item => item.getId() === I.BUCKET).length, 3);
  }
});

test("a server stop that is called off ends nothing: question, invitation, screen, Copy and both accepts go on", async (t) => {
  const a = await enter(), b = await enter();
  await ask(a, b);
  await calledOffStop(t);
  await click(a, option(1));
  assert.ok(invited(a, b));
  await calledOffStop(t);
  await screens(a, b);
  await click(a, button("build_confirm"));
  await calledOffStop(t);
  await click(b, button("build_confirm"));
  const { build } = sessions.get(a.player);
  await click(a, button("opponent_copy"));
  await calledOffStop(t);
  await click(a, amount(1));
  assert.deepEqual(Loadouts.loadout(a.player, build), Loadouts.loadout(b.player, build));
  await click(a, button("opponent_confirm"));
  await calledOffStop(t);
  await click(b, button("opponent_confirm"));
  assert.ok(Battle.fightFor(a.player));
});

test("Legacy Duel can still be picked after a called-off stop", async (t) => {
  const a = await enter(), b = await enter();
  await ask(a, b);
  await calledOffStop(t);
  await click(a, option(2));
  await ticks(5);
  await ask(b, a);
  assert.ok(a.player.getInterfaceId() >= 0 && a.player.getInterfaceId() === b.player.getInterfaceId());
  assert.equal(sessions.has(a.player), false);
});

// Each holds the player for a few ticks: a bullroarer's Swing, a Zadimus corpse's Bury.
for (const id of [716, 610]) {
  test(`item ${id} used by either player holds them, and the duel goes on`, async () => {
    for (const who of [0, 1]) {
      // The one asked which duel answers the question before they use anything: that click would close it.
      for (const during of ["question", "invitation", "screen"].slice(who ? 0 : 1)) {
        const pair = [await enter(), await enter()], [a, b] = pair, user = pair[who];
        const at = async (stage) => {
          if (stage !== during) return;
          user.player.getInventory().add(new core.Item(id, 1), false);
          await click(user, useItem(user.player, id));
          await ticks(8);
        };
        await ask(a, b);
        await at("question");
        await click(a, option(1));
        assert.ok(invited(a, b), during);
        await at("invitation");
        await screens(a, b);
        await at("screen");
        await builds(a, b);
        await fight(a, b);
      }
    }
  });
}

for (const [name, open] of [
  ["equipment stats", client => click(client, simpleButton(EQUIPMENT_STATS))],
  ["a bank", async client => client.player.getBank(client.player.getCurrentBankTab()).open()],
]) {
  test(`${name} open on either side: the invitation stands, and nothing of it is left after the duel's screen`, async () => {
    for (const who of [0, 1]) {
      const pair = [await enter(), await enter()], [a, b] = pair, { player } = pair[who];
      await open(pair[who]);
      if (who === 1) await invite(a, b);
      else {
        await click(a, closeWindow());
        await invite(a, b);
        await open(a);
      }
      assert.ok(player.getInterfaceId() >= 0);
      await screens(a, b);
      await click(pair[1 - who], closeWindow());
      await ticks(1);
      assert.equal(player.getInterfaceId(), -1);
      assert.equal(player.busy(), false);
      assert.equal(player.getPacketSender().getOpenSubInterfaces().some(mount => mount.groupId === 15), false);
    }
  });
}

test("a bot nobody watches, which has no windows of its own, can play one", async () => {
  const a = await enter(), b = await enter();
  b.player.setPlayerBot(true);
  assert.equal(b.player.isUnwatchedBot(), true);
  await invite(a, b);
  await screens(a, b);
  await builds(a, b);
  await fight(a, b);
});

for (const order of LOGIN_ORDERS) {
  test(`no moment of an unranked duel is ended by a third player's challenge, trade or load-outs (${order})`, async (t) => {
    const { a, b, c } = await three(order);
    await ask(a, b);
    const said = hears(t, c);
    /** Every option of C on both, with the line each gives: C's challenge is a question when nobody is busy. */
    const press = async (stands, lines, targets = [a, b]) => {
      for (const { player } of targets) {
        for (const [name, option] of Object.entries({ challenge: challengeOption, trade: tradeOption, loadouts: loadoutsOption })) {
          said.length = 0;
          await click(c, option(player));
          await ticks(1);
          assert.ok(stands(), name);
          if (lines[name] !== undefined) assert.deepEqual(said, lines[name], name);
          await click(c, closeWindow());
          assert.ok(stands(), name);
        }
      }
    };
    await press(() => core.MultiChatboxPrompt.getPending(a.player) != null, {}, [a]);
    await click(a, option(1));
    await press(() => invited(a, b), {}, [a]);
    for (const option of [tradeOption, loadoutsOption]) { // what B asks C now, C answers during the duel
      await click(b, option(c.player));
      await ticks(2);
    }
    await screens(a, b);
    const screen = stage => () => on(a, "pvp_arena_unrankedduel") && on(b, "pvp_arena_unrankedduel") && sessions.get(a.player)?.stage === stage;
    const busy = { challenge: [BUSY_LINE], trade: [BUSY_LINE], loadouts: ["Sending load-out sharing offer..."] };
    await press(screen("build"), busy);
    await click(a, button("build_confirm"));
    await press(() => screen("build")() && sessions.get(a.player).acceptedBuild.has(a.player), busy);
    await click(b, button("build_confirm"));
    await press(screen("loadout"), busy);
    await click(a, button("opponent_confirm"));
    await press(() => screen("loadout")() && sessions.get(a.player).acceptedLoadout.has(a.player), busy);
    await click(b, button("opponent_confirm"));
    // On an arena of their own they are out of C's sight: a click already on its way does nothing, as with anybody who has gone.
    const fighting = () => Battle.fightFor(a.player) && Battle.fightFor(a.player) === Battle.fightFor(b.player) && !Battle.fightFor(a.player).over;
    await press(fighting, { challenge: [], trade: [], loadouts: [] });
  });
}

/** A Legacy Duel's options, by the question and Challenge back; then the confirm screen; then the fight. */
const LEGACY_OPTIONS = 755, LEGACY_CONFIRM = 756;
async function legacyOptions(a, b) {
  await ask(a, b);
  await click(a, option(2));
  await ticks(5);
  await ask(b, a);
  assert.ok([a, b].every(({ player }) => player.getInterfaceId() === LEGACY_OPTIONS));
}
async function legacyConfirm(a, b) {
  for (const client of [a, b]) await click(client, simpleButton((LEGACY_OPTIONS << 16) | 86));
  assert.ok([a, b].every(({ player }) => player.getInterfaceId() === LEGACY_CONFIRM));
  await ticks(4);
}
async function legacyFight(a, b) {
  for (const client of [a, b]) await click(client, simpleButton((LEGACY_CONFIRM << 16) | 51));
  assert.ok(Battle.fightFor(a.player) && Battle.fightFor(a.player) === Battle.fightFor(b.player));
}

for (const order of LOGIN_ORDERS) {
  test(`neither screen of a Legacy Duel is ended by a third player's challenge, trade or load-outs (${order})`, async (t) => {
    const { a, b, c } = await three(order);
    for (const option of [tradeOption, loadoutsOption]) {
      await click(a, option(c.player));
      await ticks(2);
    }
    await legacyOptions(a, b);
    const said = hears(t, c);
    for (const window of [LEGACY_OPTIONS, LEGACY_CONFIRM]) {
      if (window === LEGACY_CONFIRM) await legacyConfirm(a, b);
      for (const { player } of [a, b]) {
        for (const [option, line] of [[challengeOption, BUSY_LINE], [tradeOption, BUSY_LINE], [loadoutsOption, "Sending load-out sharing offer..."]]) {
          await click(c, option(player));
          await ticks(1);
          assert.deepEqual(said.splice(0), [line]);
          assert.ok([a, b].every(client => client.player.getInterfaceId() === window));
        }
      }
    }
    await legacyFight(a, b);
  });
}

test("shared load-outs are not ended by a third player who answers an old Legacy Duel request or an old trade request", async (t) => {
  for (const order of LOGIN_ORDERS) {
    const { a, b, c } = await three(order);
    await ask(a, b);
    await click(a, option(2));
    await click(a, tradeOption(b.player));
    await ticks(2);
    await share(a, c);
    const said = hears(t, b);
    for (const option of [challengeOption, tradeOption]) {
      await click(b, option(a.player));
      await ticks(2);
      assert.deepEqual(said.splice(0), [BUSY_LINE]);
      assert.ok(on(a, SHARED) && on(c, SHARED));
    }
    await click(c, closeWindow());
    await ask(b, a);
    assert.ok([a, b].every(({ player }) => player.getInterfaceId() === LEGACY_OPTIONS));
  }
});

/** What a player who has the question which duel open hears as they pick, by what the target does by then: as before this change. */
const TARGET_STATES = [
  ["trades", async (a, b) => { await click(a, tradeOption(b.player)); await ticks(2); await click(b, tradeOption(a.player)); await ticks(2); assert.equal(a.player.getStatus(), PlayerStatus.TRADING); }, "invited", "busy"],
  ["shares load-outs", share, "invited", "busy"],
  ["has a bank open", async (a) => { a.player.getBank(a.player.getCurrentBankTab()).open(); }, "invited", "busy"],
  ["is on an unranked duel's screen", async (a, b) => { await invite(a, b); await screens(a, b); }, "busy", "busy"],
  ["is on a Legacy Duel's options", legacyOptions, "busy", "busy"],
  ["has walked three tiles", async (a) => { a.player.moveTo(new core.Location(3366, 3273, 0)); await ticks(2); }, "invited", "invited"],
  ["has gone far away", async (a) => { a.player.moveTo(new core.Location(3222, 3218, 0)); }, "nothing", "nothing"],
  ["has died", async (a) => { a.player.setHitpoints(0); a.player.appendDeath(); }, "busy", "busy"],
  ["has died and is back at the respawn point", async (a) => { a.player.setHitpoints(0); a.player.appendDeath(); await ticks(12); assert.ok(a.player.getHitpoints() > 0); }, "nothing", "nothing"],
  ["has gone far away and died there", async (a) => { a.player.moveTo(new core.Location(3222, 3218, 0)); a.player.setHitpoints(0); a.player.appendDeath(); }, "nothing", "nothing"],
  ["has logged out", async (a) => { await leave(a.player); }, "invited", "invited"],
];
for (const [name, become, ...outcomes] of TARGET_STATES) {
  test(`the kind of duel picked when the target ${name}: ${outcomes.join(" and ")}`, async (t) => {
    for (const kind of [1, 2]) {
      const { a, b, c } = await three(LOGIN_ORDERS[kind - 1]);
      await ask(c, a);
      await become(a, b);
      const said = hears(t, c);
      await click(c, option(kind));
      const lines = { invited: [`Challenging ${a.player.getDisplayName()}...`], busy: [BUSY_LINE], nothing: [] };
      assert.deepEqual(said, lines[outcomes[kind - 1]]);
    }
  });
}
