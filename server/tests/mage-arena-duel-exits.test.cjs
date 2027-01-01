// Run after `yarn build`: node --test tests/mage-arena-duel-exits.test.cjs
// Kolodion's duel, talks and trips through another window, and a lost connection after the win. Real client frames,
// the real game engine, logout and SQLite saves, with every plugin loaded.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("mage-arena-duel-exits");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, afterEach, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const { World } = require("../dist/game/World");
const { GameEngine } = require("../dist/game/GameEngine");
const { GameConstants } = require("../dist/game/GameConstants");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const BANK = [2541, 4717, 0];
const ARENA = [3105, 3934, 0];
// IF_BUTTONX on the worn-items tab's equipment stats button (387:1), then IF_CLOSE.
const OPEN_STATS = "5b01830001ffffffff01";
const CLOSE = "37";
const EQUIPMENT_STATS = 84;

let core, engine;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  new NpcDefinitionLoader().load();
  core = PluginManager.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PluginManager.emitServerStartup({});
  engine = new GameEngine();
  engine.scheduleNextRun = () => {}; // ticks are driven by hand
});
afterEach(async () => {
  for (const player of [...World.getPlayers()]) if (player) await leave(player);
  await GameConstants.PLAYER_PERSISTENCE.flush();
});

const ticks = async (n) => { for (let i = 0; i < n; i++) await engine.run(); };
const FORMS = [1605, 1606, 1607, 1608, 1609];
const opponents = (player) => [...World.getNpcs()].filter((npc) => npc?.getOwner() === player && FORMS.includes(npc.getId()));
const send = ({ connection }, hex) => connection.dispatch(decodeClientPackets(Buffer.from(hex, "hex")));

async function leave(player) {
  player.getSession().getChannel().close();
  for (let i = 0; i < 200 && player.isRegistered(); i++) { player.getCombat().reset(); await engine.run(); }
  assert.equal(player.isRegistered(), false);
}

/** A player in the arena with `stage` of the miniquest, and the form it calls for in front of them. */
async function duel(stage) {
  const name = `duellist${next++}`;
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
    username: name, credentialName: name, isNewLoginAccount: true, profile: "main",
    passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  for (const skill of [core.Skill.HITPOINTS, core.Skill.MAGIC]) {
    player.getSkillManager().setExperience(skill, core.SkillManager.getExperienceForLevel(99))
      .setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  }
  PluginManager.emitCustomEvent("account:skip-onboarding", { player });
  player.moveTo(new core.Location(...BANK));
  player.needsPlacement = false;
  await new Promise((resolve) => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval();
  QuestRuntime.questNamed("Mage Arena I").setStage(player, stage);
  await ticks(2);
  player.moveTo(new core.Location(...ARENA));
  PluginManager.updatePlayerZones(player);
  return { name, connection, player };
}

test("a window opened while Kolodion is due does not take him away", async () => {
  const client = await duel(1);
  const bystander = await duel(1);
  await ticks(4);
  await send(client, OPEN_STATS);
  await ticks(1);
  assert.equal(client.player.getInterfaceId(), EQUIPMENT_STATS);
  await send(client, CLOSE);
  await ticks(5);
  for (const { player } of [client, bystander]) {
    const [kolodion, ...more] = opponents(player);
    assert.equal(kolodion?.getId(), 1605);
    assert.equal(more.length, 0);
    assert.ok(kolodion.getCombat().getTarget() === player);
  }
  // Nor between two of his forms.
  opponents(client.player)[0].setHitpoints(0);
  await ticks(2);
  await send(client, OPEN_STATS);
  await ticks(1);
  assert.equal(client.player.getInterfaceId(), EQUIPMENT_STATS);
  await send(client, CLOSE);
  await ticks(7);
  const [second] = opponents(client.player);
  assert.equal(second?.getNpcTransformationId(), 1606);
  assert.ok(second.getCombat().getTarget() === client.player);
  assert.equal(client.player.getAttribute("quest.mage_arena_i.stage"), 2);
});

for (const delay of [1, 3, 5]) {
  test(`a connection lost ${delay} ticks after the win saves the winner in the bank`, async () => {
    const { name, player } = await duel(5);
    await ticks(8);
    opponents(player)[0].setHitpoints(0);
    await ticks(delay);
    await leave(player);
    await GameConstants.PLAYER_PERSISTENCE.flush();
    const save = GameConstants.PLAYER_PERSISTENCE.load(name);
    assert.ok(save.getPosition().equals(new core.Location(...BANK)), String(save.getPosition()));
    assert.equal(opponents(player).length, 0);
  });
}

// The windows a player can open beside a talk, with the client's own frames.
const WINDOWS = [
  ["All Settings", "1700740020ffffffff", 134],
  ["equipment stats", OPEN_STATS, EQUIPMENT_STATS],
  ["items kept on death", "5b01830005ffffffff01", 4],
  ["XP drops setup", "1900a00006ffffffff", 137],
];
// RESUME_PAUSEBUTTON on a line's Continue, or on a menu's first option.
const ANSWER = {
  217: "3eff7f00d90005", 231: "3eff7f00e70005", 229: "3eff7f00e50004", 193: "3eff7f00c10000", 219: "3e008100db0001",
};
const KOLODION = 1603, GUARDIAN = 1602, SARADOMIN_CAPE = 2412, SARADOMIN_STAFF = 2415;
const chat = ({ player }) => player.getPacketSender().getChatboxGroupId();
const line = ({ player }) => player.getDialogueManager().getCurrent()?.getText?.();
const at = ({ player }) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];

async function click(client, hex) {
  await send(client, hex);
  await ticks(1);
}

async function open(client, [, hex, id]) {
  if (client.player.getInterfaceId() === id) return; // Left open beside the line before.
  await click(client, hex);
  assert.equal(client.player.getInterfaceId(), id);
}

/** A player at `tile` outside the arena, with `stage` of the miniquest. */
async function visitor(stage, tile = BANK) {
  const client = await duel(0);
  client.player.moveTo(new core.Location(...tile));
  PluginManager.updatePlayerZones(client.player);
  QuestRuntime.questNamed("Mage Arena I").setStage(client.player, stage);
  await ticks(1);
  return client;
}

async function talkTo(client, id) {
  const [x, y] = at(client);
  const npc = [...World.getNpcs()].find((other) => other?.getId() === id)
    ?? PluginManager.spawnNpc({ id, x, y: y - 1, z: 0, wanderRadius: 0 });
  const clickType = npc.getCurrentDefinition(client.player).getActions().indexOf("Talk-to") + 1;
  await client.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType }]);
  await ticks(1);
}

/** Answers every line left in the talk; `before` runs ahead of each. Returns the lines. */
async function finish(client, before = async () => {}) {
  const lines = [];
  for (let i = 0; i < 20 && chat(client) >= 0; i++) {
    await before(i);
    lines.push(line(client));
    await click(client, ANSWER[chat(client)]);
  }
  assert.equal(chat(client), -1);
  return lines;
}

const CLOSING = [
  "Well done, young adventurer; you truly are a worthy battle mage.",
  "What now?",
  "Step into the magic pool. It will take you to a chamber. There, you must decide which god you will represent in the arena.",
  "Thanks, Kolodion.",
  "That's what I'm here for.",
];

for (const window of WINDOWS) {
  const [name, hex] = window;

  test(`Kolodion's closing talk goes on with ${name} opened at any line`, async () => {
    for (let step = 0; step < CLOSING.length; step++) {
      const client = await duel(5);
      await ticks(8);
      opponents(client.player)[0].setHitpoints(0);
      for (let i = 0; i < 12 && chat(client) < 0; i++) await ticks(1);
      assert.deepEqual(await finish(client, async (i) => { if (i === step) await open(client, window); }), CLOSING);
      assert.equal(client.player.getInterfaceId(), -1, "the last answer closes the window too");
      await leave(client.player);
    }
  });

  test(`a winner with ${name} open is sent back and hears him out`, async () => {
    for (const delay of [0, 2, 4, 6]) {
      const client = await duel(5);
      await ticks(8);
      if (!delay) await open(client, window);
      opponents(client.player)[0].setHitpoints(0);
      await ticks(delay);
      if (delay) await click(client, hex); // While he is held by the cast, only some of them open.
      for (let i = 0; i < 12 && chat(client) < 0; i++) await ticks(1);
      assert.deepEqual(at(client), BANK, `opened at +${delay}`);
      assert.deepEqual(await finish(client), CLOSING);
      await leave(client.player);
    }
  });

  test(`Kolodion's introduction leads to the duel with ${name} opened at each box`, async () => {
    const client = await visitor(0);
    await open(client, window); // Before the talk as well: the click on him closes it.
    await talkTo(client, KOLODION);
    await finish(client, () => open(client, window));
    await ticks(6);
    assert.deepEqual(at(client), ARENA);
    assert.equal(client.player.getInterfaceId(), -1);
  });

  test(`the guardian hands over one staff with ${name} open`, async () => {
    const client = await visitor(7, [2508, 4697, 0]), { player } = client;
    player.setAttribute("mage-arena:cape-received", true);
    player.getInventory().add(new core.Item(SARADOMIN_CAPE, 1), false);
    await talkTo(client, GUARDIAN);
    await finish(client, () => open(client, window));
    await send(client, ANSWER[231] + ANSWER[193]);
    await ticks(1);
    assert.equal(player.getInventory().getAmount(SARADOMIN_STAFF), 1);
    assert.equal(player.getAttribute("quest.mage_arena_i.stage"), 8);
  });

  test(`the pool carries a player with ${name} open`, async () => {
    for (const delay of [0, 1, 3]) {
      const client = await visitor(6, [2541, 4718, 0]);
      await client.connection.dispatch([{ type: "object_option", id: 2878, x: 2541, y: 4719, clickType: 1 }]);
      await ticks(1);
      assert.equal(chat(client), 229);
      if (!delay) await open(client, window);
      await click(client, ANSWER[229]);
      if (delay) { await ticks(delay - 1); await click(client, hex); } // In the jump only some of them open.
      await ticks(7);
      assert.deepEqual(at(client), [2509, 4689, 0], `opened at +${delay}`);
      await leave(client.player);
    }
  });

  test(`a Continue left over from Kolodion cannot answer another box opened with ${name}`, async () => {
    const client = await visitor(6), { player } = client;
    await talkTo(client, KOLODION);
    await open(client, window);
    await send(client, ANSWER[chat(client)]); // Queued for his line; the other box comes up first.
    const other = new core.PlayerDialogue(0, "Something else.");
    const next = new core.PlayerDialogue(1, "And more.");
    player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(other).add(next));
    await ticks(1);
    assert.equal(line(client), "Something else.");
    // Closing the window closes his talk as well, and nothing is left to answer.
    await talkTo(client, KOLODION);
    await open(client, window);
    await click(client, CLOSE);
    assert.equal(chat(client), -1);
    await click(client, ANSWER[217]);
    assert.equal(player.getDialogueManager().isActive(), false);
  });
}

for (const [reason, interrupt] of [
  ["a teleport", (player) => player.moveTo(player.getLocation().clone())],
  ["a forced move", (player) => { player.setForceMovement({}); player.setForceMovement(null); }],
  ["death", (player) => player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 0)],
  ["an amount prompt", (player) => player.setEnteredAmountAction({ execute() {} })],
]) {
  test(reason + " still ends the staff's handover with a window open", async () => {
    const client = await visitor(7, [2508, 4697, 0]), { player } = client;
    player.setAttribute("mage-arena:cape-received", true);
    player.getInventory().add(new core.Item(SARADOMIN_CAPE, 1), false);
    await talkTo(client, GUARDIAN);
    for (let i = 0; i < 3; i++) await click(client, ANSWER[chat(client)]);
    await open(client, WINDOWS[1]);
    assert.match(line(client), /^Good, good/);
    interrupt(player);
    await send(client, ANSWER[231]);
    await ticks(1);
    assert.equal(player.getInventory().getAmount(SARADOMIN_STAFF), 0);
    player.setEnteredAmountAction(null);
    player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99);
  });
}

// Each from the last backpack slot (IF_BUTTON2 on 149:0). On main these hold the player for a few ticks and end nothing.
const HOLDS = {
  "a bullroarer swung": [716, "1900950000001b02cc"],
  "a dossier read": [9589, "1900950000001b2575"],
  "a Zadimus corpse buried": [610, "1900950000001b0262"],
};
/** Uses the item now. During a cast or a jump only the dossier is taken; the others are refused, as on main. */
async function use({ connection, player }, [id, hex]) {
  player.getInventory().setItem(27, new core.Item(id, 1));
  await connection.dispatch(decodeClientPackets(Buffer.from(hex, "hex")));
  connection.processTurnPackets();
}

for (const [item, packet] of Object.entries(HOLDS)) {
  test(`${item} at any tick after the win: the winner is sent back`, async () => {
    for (let delay = 0; delay <= 7; delay++) {
      const client = await duel(5), { player } = client;
      await ticks(8);
      const [kolodion] = opponents(player);
      kolodion.setHitpoints(0);
      await ticks(delay);
      await use(client, packet);
      let heard = false;
      for (let i = 0; i < 24; i++) { await ticks(1); heard ||= line(client) === CLOSING[0]; }
      assert.deepEqual(at(client), BANK, `used at +${delay}`);
      assert.equal(player.getAttribute("quest.mage_arena_i.stage"), 6);
      assert.equal(kolodion.isRegistered(), false);
      // The dossier's own boxes can cover the talk, and a click at +7 closes it.
      if (packet[0] !== 9589 && delay < 7) assert.ok(heard, `Kolodion talks after ${item} at +${delay}`);
      await leave(player);
    }
  });

  test(`${item} on the way into the duel: the player arrives`, async () => {
    for (let delay = 0; delay <= 4; delay++) {
      const client = await visitor(0);
      await talkTo(client, KOLODION);
      await finish(client);
      await ticks(delay);
      await use(client, packet);
      await ticks(7);
      assert.deepEqual(at(client), ARENA, `used at +${delay}`);
      await leave(client.player);
    }
  });

  test(`${item} in the pool: the player arrives`, async () => {
    for (let delay = 0; delay <= 5; delay++) {
      const client = await visitor(6, [2541, 4718, 0]);
      await client.connection.dispatch([{ type: "object_option", id: 2878, x: 2541, y: 4719, clickType: 1 }]);
      await ticks(1);
      await click(client, ANSWER[229]);
      await ticks(delay);
      await use(client, packet);
      await ticks(12);
      assert.deepEqual(at(client), [2509, 4689, 0], `used at +${delay}`);
      assert.equal(client.player.getMovementQueue().isMovementBlocked(), false);
      await leave(client.player);
    }
  });
}
