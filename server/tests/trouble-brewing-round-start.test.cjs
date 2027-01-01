// Run after `yarn build`: node --test tests/trouble-brewing-round-start.test.cjs
// Who is in a Trouble Brewing round: those in the waiting rooms as it starts, and not on their way out of them. Real client
// messages, SQLite saves, logins and game engine, with every plugin loaded.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("trouble-brewing-round-start");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, afterEach, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameEngine } = require("../dist/game/GameEngine");
const { GameConstants } = require("../dist/game/GameConstants");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const Common = require("../plugins/minigames/troublebrewing/Common.TroubleBrewing");
const Game = require("../plugins/minigames/troublebrewing/Game.TroubleBrewing");
const Lobby = require("../plugins/minigames/troublebrewing/Lobby.TroubleBrewing");
const Events = require("../plugins/npcs/random-events/Common.RandomEvents");

let core, engine;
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
afterEach(async () => {
  Game.current?.finish();
  for (const player of [...World.getPlayers()]) if (player) await leave(player);
  await saves().flush();
});

const saves = () => GameConstants.PLAYER_PERSISTENCE;
const ticks = async (n) => { for (let i = 0; i < n; i++) await engine.run(); };
const at = ({ player }) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
const LOBBY = [3812, 3027, 0];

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
  const client = connect(`brewer${next++}`, null);
  const { player } = client;
  for (const skill of [core.Skill.HITPOINTS, core.Skill.COOKING]) {
    player.getSkillManager().setExperience(skill, core.SkillManager.getExperienceForLevel(99)).setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  }
  PM.emitCustomEvent("account:skip-onboarding", { player });
  core.RegionManager.loadMapFiles(LOBBY[0], LOBBY[1], true);
  player.moveTo(new core.Location(...LOBBY));
  player.needsPlacement = false;
  await new Promise((resolve) => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval();
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  const cabinFever = QuestRuntime.getRegisteredQuests().findLast((quest) => quest.key === "cabin_fever");
  cabinFever.setStage(player, cabinFever.completionValue);
  await ticks(2);
  return client;
}

async function until(done, what, limit = 30) {
  for (let i = 0; i < limit && !done(); i++) await ticks(1);
  assert.ok(done(), what);
}

/** Logs the player out and in again, from what the logout saved. */
async function logInAgain({ name, player }) {
  if (player.isRegistered()) await leave(player);
  await saves().flush();
  const back = connect(name, saves().load(name));
  back.player.needsPlacement = false;
  await ticks(3);
  return back;
}

const { WAITING, BASE, START_COUNTDOWN } = Common;
const RECRUITER = { red: "Fancy Dan", blue: "San Fan" };
const playing = ({ player }) => Boolean(Game.gameOf(player));
const join = ({ player }, team) => Lobby.join(player, team, RECRUITER[team]);

async function waitIn(team) {
  const client = await enter();
  join(client, team);
  assert.deepEqual([at(client), Lobby.inQueue(client.player)], [WAITING[team].spawn, true]);
  await ticks(2);
  return client;
}

function castHomeTeleport(client) {
  const { widgetId } = core.CacheDefinitions.getSpellByName("Lumbridge Home Teleport");
  return client.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, slot: -1, buttonNum: 1 }]);
}
const startEvent = ({ player }, kind) => {
  const list = { events: [] };
  PM.emitCustomEvent("random-events:list", list);
  const request = { player, index: list.events.find(({ name }) => name.includes(kind)).index, result: null };
  PM.emitCustomEvent("random-events:start", request);
  return request.result;
};

const lastHit = ({ player }) => player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(player.getHitpoints(), core.HitMask.RED)]);
const tele = ({ player }) => {
  player.setRights(core.PlayerRights.ADMINISTRATOR);
  PM.emitCommand({ player, raw: "tele 3222 3218", base: "tele", parts: ["tele", "3222", "3218"], handled: false });
};
/** A few ordinary things to carry. */
const things = () => { const I = core.ItemIdentifiers; return [I.BUCKET, I.KNIFE, I.LOGS, I.LOGS, I.TINDERBOX, I.BOWL]; };
const give = ({ player }, ids) => ids.forEach((id) => player.getInventory().add(new core.Item(id, 1), false));
const carried = ({ player }) => player.getInventory().getValidItems().map((item) => item.getId());

/** Runs `act` in the player's own turn of the next tick, after the round's own work of that tick. */
function inTurn({ player }, act) {
  const { process: own } = player;
  player.process = function turn(...args) {
    player.process = own;
    act();
    return own.apply(this, args);
  };
}

/**
 * Ways out of a room: `ready` in the lobby before they join, `go` while they wait. `last`: the last tick tested; a death
 * takes longer.
 */
const TAKEN_AWAY = {
  "a home teleport": { go: castHomeTeleport },
  "a teleport tablet": {
    go(client) {
      const itemId = core.ItemIdentifiers.VARROCK_TELEPORT;
      give(client, [itemId]);
      return client.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: 0, itemId, option: "Break", optionIndex: 1 }]);
    },
  },
  "a death": {
    ready({ player }) {
      const { BODY_SLOT, LEG_SLOT, FEET_SLOT, HANDS_SLOT, AMULET_SLOT } = core.Equipment;
      const worn = [[BODY_SLOT, 1117], [LEG_SLOT, 1075], [FEET_SLOT, 1061], [HANDS_SLOT, 1059], [AMULET_SLOT, 1731]];
      for (const [slot, id] of worn) player.getEquipment().setItem(slot, new core.Item(id, 1));
    },
    go: lastHit,
    last: 6,
  },
  "an administrator's ::tele": { go: (client) => inTurn(client, () => tele(client)) },
};
const roundTheStart = (last = 3) => Array.from({ length: last + 3 }, (_, i) => i - 2);

/** Joins blue and, once `red` has joined too, goes so that the landing is `tick` ticks after the start. */
async function goRoundTheStart({ ready, go }, delay, tick) {
  const client = await enter();
  await ready?.(client);
  join(client, "blue");
  await ticks(2);
  const red = await enter();
  join(red, "red");
  await ticks(START_COUNTDOWN - delay + tick);
  await go(client);
  return { client, red };
}
const inPlay = ({ player }) => player.isRegistered() && Common.inArena(player.getLocation());
const waitsOrPlays = (client) => inPlay(client) || Common.inWaiting(client.player.getLocation(), "blue");

/** How many ticks after `go` the player is gone from the room. */
async function delayOf({ ready, go }) {
  const client = await enter();
  await ready?.(client);
  join(client, "blue");
  await ticks(2);
  await go(client);
  let delay = 0;
  while (waitsOrPlays(client)) { await ticks(1); delay++; assert.ok(delay < 60, "goes"); }
  await ticks(5);
  await leave(client.player);
  return delay;
}

for (const [way, taken] of Object.entries(TAKEN_AWAY)) {
  test(`a round's players are those in the arena (${way})`, async () => {
    const delay = await delayOf(taken);
    for (const tick of roundTheStart(taken.last)) {
      const mate = await waitIn("blue");
      const { client, red } = await goRoundTheStart(taken, delay, tick);
      let landed = null;
      for (let run = START_COUNTDOWN - delay + tick + 1; run <= START_COUNTDOWN + 10; run++) {
        await ticks(1);
        assert.equal(Boolean(Game.current), run >= START_COUNTDOWN, `the round on tick ${run}`);
        if (landed === null && !waitsOrPlays(client)) landed = run - START_COUNTDOWN;
      }
      const label = `landing on tick ${tick}`;
      assert.deepEqual([mate, red].map((other) => [playing(other), inPlay(other)]), [[true, true], [true, true]], label);
      assert.deepEqual([playing(client), client.player.getAttribute(Common.IN_GAME_ATTRIBUTE) === true], [inPlay(client), inPlay(client)], label);
      // The move into the arena breaks off a home teleport that isn't yet at its last ticks.
      if (way !== "a home teleport" || tick < 3) assert.equal(landed, tick, label);
      if (way === "a death") {
        const { x, y, z } = client.player.getAttribute("gravestones:grave");
        assert.deepEqual([x, y, z], WAITING.blue.spawn, `the grave, ${label}`);
      }
      if (!inPlay(client)) {
        const there = at(client);
        client.player.getInventory().resetItems();
        give(client, things());
        Game.current.finish();
        await ticks(2);
        assert.deepEqual([at(client), carried(client)], [there, things()], label);
      }
      Game.current?.finish();
      for (const { player } of [client, mate, red]) await leave(player);
    }
  });
}

const savedAt = ({ name }) => { const { x, y, z } = saves().load(name).position; return [x, y, z]; };
const closeConnection = ({ player }) => player.getSession().getChannel().close();
/** Ways out, and the ticks they are tested on. */
const UNDER_WAY = {
  "a home teleport": [0, 1, 2],
  "a teleport tablet": [0, 1, 2],
  "a death": [0, 3, 6],
  "a closed connection": [0],
};
for (const [way, landings] of Object.entries(UNDER_WAY)) {
  test(`a round starts with somebody on each team, and until then the others wait on (${way})`, async () => {
    const taken = TAKEN_AWAY[way] ?? { go: closeConnection };
    const delay = await delayOf(taken);
    for (const tick of landings) {
      const { client, red } = await goRoundTheStart(taken, delay, tick);
      await ticks(delay + 3);
      assert.deepEqual([Game.current == null, waitsOrPlays(client), Lobby.inQueue(red.player), at(red)], [true, false, true, WAITING.red.spawn]);
      const blue = await enter();
      join(blue, "blue");
      await ticks(START_COUNTDOWN);
      assert.deepEqual([red, blue].map((member) => playing(member) && inPlay(member)), [true, true]);
      Game.current.finish();
      for (const { player } of [client, red, blue]) await leave(player);
    }
  });
}

const LOGOUTS = {
  "a closed connection": closeConnection,
  "the logout button": ({ player }) => World.queueLogoutRequest(player),
};
for (const [how, go] of Object.entries(LOGOUTS)) {
  test(`a logout ends the place, and the next login is in the lobby (${how})`, async () => {
    for (const tick of roundTheStart()) {
      const mate = await waitIn("blue");
      const { client, red } = await goRoundTheStart({ go }, 1, tick);
      for (let i = 0; i < 10; i++) {
        await ticks(1);
        assert.ok(client.player.isRegistered() || !playing(client), `tick ${tick}`);
      }
      assert.equal(client.player.isRegistered(), false, `tick ${tick}`);
      await saves().flush();
      assert.deepEqual(savedAt(client), LOBBY, `saved, tick ${tick}`);
      assert.deepEqual([mate, red].map((member) => playing(member) && inPlay(member)), [true, true], `tick ${tick}`);
      const back = await logInAgain(client);
      assert.deepEqual([at(back), playing(back), Lobby.inQueue(back.player)], [LOBBY, false, false], `tick ${tick}`);
      Game.current.finish();
      for (const { player } of [back, mate, red]) await leave(player);
    }
  });
}

test("no random events in the waiting rooms: none starts, and one that follows a player in ends", async () => {
  for (const team of Common.TEAMS) {
    const client = await enter();
    assert.equal(startEvent(client, "(maze)"), "started");
    const event = Events.activeFor(client.player);
    join(client, team);
    await ticks(2);
    assert.equal(Boolean(Events.activeFor(client.player)), false, `${team}: it ended`);
    assert.equal(event.npc.isRegistered(), false, `${team}: the NPC is gone`);
    assert.equal(startEvent(client, "(maze)"), "busy", team);
    await leave(client.player);
  }
});

const PORTAL = 15996;
/** A player whom a random event asks to come along: `agree` clicks yes. */
async function askedAlong(kind) {
  const { MultiChatboxPrompt, OptionDialogue } = core;
  const client = await enter();
  const { player, connection } = client;
  assert.equal(startEvent(client, kind), "started");
  await ticks(1);
  await connection.dispatch([{ type: "npc_option", index: Events.activeFor(player).npc.getIndex(), clickType: 1 }]);
  await ticks(1);
  const options = () => MultiChatboxPrompt.getPending(player)?.options ?? [];
  for (let i = 0; i < 5 && !options().length; i++) {
    const group = player.getPacketSender().getChatboxGroupId();
    await connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 }]);
    await ticks(1);
  }
  const yes = options().indexOf("Yes, that seems like a good idea.");
  assert.ok(yes >= 0, `${kind}: ${options()}`);
  const agree = () => connection.dispatch([{ type: "dialogue_continue", widgetId: OptionDialogue.OPTIONS_WIDGET_ID, childIndex: yes + 1 }]);
  return { client, agree };
}

for (const kind of ["(evilbob)", "(prison)"]) test(`the round's start keeps a member who has just agreed to a random event's teleport ${kind}`, async () => {
  for (let before = 2; before <= 8; before++) {
    const { client, agree } = await askedAlong(kind);
    const mate = await waitIn("blue");
    const red = await enter();
    join(red, "red");
    await ticks(START_COUNTDOWN - before);
    await agree();
    await ticks(1);
    join(client, "blue");
    for (let run = START_COUNTDOWN - before + 2; run <= START_COUNTDOWN + 8; run++) {
      await ticks(1);
      assert.equal(Boolean(Game.current), run >= START_COUNTDOWN, `the round on tick ${run}`);
      assert.deepEqual([waitsOrPlays(client), playing(client)], [true, Boolean(Game.current)], `agreed ${before} ticks before the start, tick ${run}`);
    }
    Game.current.finish();
    await ticks(1);
    for (const { player } of [client, mate, red]) await leave(player);
  }
});

test("a random event's teleport that the player has agreed to doesn't take them out of a waiting room or the round", async () => {
  const other = await waitIn("red");
  for (const [kind, joinsLate] of [["(evilbob)", 1], ["(evilbob)", 4], ["(prison)", 1], ["(prison)", 5]]) {
    const { client, agree } = await askedAlong(kind);
    const { player } = client;
    await agree();
    await ticks(joinsLate - 1);
    join(client, "blue");
    for (let i = 0; i < 10; i++) {
      await ticks(1);
      assert.deepEqual(at(client), WAITING.blue.spawn, `${kind}, joined ${joinsLate} ticks after the answer, tick ${i}`);
    }
    await until(() => Game.current, "the round starts", START_COUNTDOWN);
    assert.deepEqual([client, other].map((member) => playing(member) && inPlay(member)), [true, true]);
    Game.current.finish();
    await ticks(1);
    await leave(player);
    join(other, "red");
    await ticks(1);
  }
});

test("the exit portals lead anybody out, also somebody without a place in the round", async () => {
  const members = [await waitIn("blue"), await waitIn("red")];
  await until(() => Game.current, "the round starts", START_COUNTDOWN + 5);
  const stranger = await enter();
  for (const [i, [x, y]] of [[3800, 2953], [3829, 2997]].entries()) {
    for (const client of [stranger, members[i]]) {
      client.player.moveTo(new core.Location(x - 1, y, 0));
      await ticks(2);
      assert.equal(playing(client), client !== stranger);
      await client.connection.dispatch([{ type: "object_option", id: PORTAL, x, y, clickType: 1 }]);
      await until(() => at(client).join() === LOBBY.join(), `out by ${x},${y}`);
      assert.equal(playing(client), false);
    }
  }
});

test("a player on the upper floors of a base stays in the round", async () => {
  const blue = await waitIn("blue");
  const red = await waitIn("red");
  await until(() => Game.current, "the round starts", START_COUNTDOWN + 5);
  const [x, y] = BASE.blue.spawn;
  for (const z of [1, 2]) {
    blue.player.moveTo(new core.Location(x, y, z));
    await ticks(3);
    assert.deepEqual([at(blue), playing(blue), playing(red)], [[x, y, z], true, true]);
  }
});
