// Run after `yarn build`: node --test tests/mage-arena-prayer-clicks.test.cjs
// The next ordinary click while a player is praying at a god statue. Real client packets and the real game engine, with
// every plugin loaded.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("mage-arena-prayer-clicks");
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
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const CHANT = 229, SARADOMIN = 2873, CAPE = 2412;
const CAPE_RECEIVED = "mage-arena:cape-received";
const BUSY = 12393;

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
  for (const player of [...World.getPlayers()]) {
    if (!player) continue;
    player.getSession().getChannel().close();
    for (let i = 0; i < 50 && player.isRegistered(); i++) await engine.run();
  }
  const items = World.getItems();
  for (const item of drops()) {
    core.ItemOnGroundManager.deregister(item);
    if (items.includes(item)) items.splice(items.indexOf(item), 1);
  }
});

const drops = () => World.getItems().filter((item) => item.getItem().getId() === CAPE);
const chat = ({ player }) => player.getPacketSender().getChatboxGroupId();
const pray = { type: "object_option", id: SARADOMIN, x: 2500, y: 4720, clickType: 1 };

/** A tick after the packets the client sent in it. */
async function turn({ connection }, ...packets) {
  await connection.dispatch(packets);
  await engine.run();
}

/** A player on the tick the chant's box opens, beside Saradomin's statue. */
async function chanting(stage) {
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
    username: `supplicant${next}`, credentialName: `supplicant${next++}`, isNewLoginAccount: true, profile: "main",
    passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  PluginManager.emitCustomEvent("account:skip-onboarding", { player });
  player.moveTo(new core.Location(2500, 4719, 0));
  player.needsPlacement = false;
  await new Promise((resolve) => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval();
  QuestRuntime.questNamed("Mage Arena I").setStage(player, stage);
  player.setAttribute(CAPE_RECEIVED, stage > 6);
  player.getInventory().add(new core.Item(core.ItemIdentifiers.SHARK, 1), false);
  await engine.run();
  const f = { connection, player };
  await turn(f, pray);
  for (let i = 0; i < 5 && chat(f) !== CHANT; i++) await turn(f);
  assert.equal(chat(f), CHANT);
  return f;
}

// Normal worlds 510 and 348, c52b00cf t2500-2503 and 1a591ab3 t2998-3001: a second click one or two ticks after the
// chant's box, and the cape three ticks after it all the same.
for (const clicks of [[1], [2], [1, 2]]) {
  test(`clicking the statue again at +${clicks.join(" and +")} does not hold back the first cape`, async () => {
    const f = await chanting(6);
    for (let tick = 1; tick <= 3; tick++) {
      assert.equal(drops().length, 0);
      await turn(f, ...(clicks.includes(tick) ? [pray] : []));
      assert.equal(chat(f), CHANT, `the box stays up at +${tick}`);
    }
    assert.equal(drops().length, 1);
    assert.equal(f.player.getAttribute(CAPE_RECEIVED), true);
    for (let i = 0; i < 4; i++) await turn(f);
    assert.equal(drops().length, 1);
    await turn(f, { type: "dialogue_continue", widgetId: (CHANT << 16) | 4, childIndex: -1 });
    await turn(f);
    assert.equal(f.player.getPacketSender().getVarbit(BUSY), 0);
  });
}

// 1a591ab3 t3010-3012, c52b00cf t2510-2512 and t2523-2525: a later prayer animates with the box, and asks two ticks on.
for (const again of [[], [pray]]) test(`a later prayer asks how many two ticks after its box${again.length ? ", clicked again" : ""}`, async (t) => {
  const { Mobile } = require("../dist/game/entity/impl/Mobile"), animate = Mobile.prototype.performAnimation, seen = [];
  t.mock.method(Mobile.prototype, "performAnimation", function (animation, ...rest) {
    if (this.isPlayer()) seen.push(animation.getId?.());
    return animate.call(this, animation, ...rest);
  });
  const f = await chanting(7);
  assert.deepEqual(seen.filter((id) => id === 645), [645], "with the box");
  await turn(f, ...again);
  assert.equal(f.player.getCreationMenu(), null);
  await turn(f);
  assert.ok(f.player.getCreationMenu());
  assert.equal(seen.filter((id) => id === 645).length, 1);
});

// The client's own frames for the windows that open beside a chat.
const WINDOWS = {
  "All Settings": "1700740020ffffffff", "equipment stats": "5b01830001ffffffff01",
  "items kept on death": "5b01830005ffffffff01", "XP drops setup": "1900a00006ffffffff",
};
const opening = (hex) => () => decodeClientPackets(Buffer.from(hex, "hex"))[0];

const CLICKS = {
  ...Object.fromEntries(Object.entries(WINDOWS).map(([name, hex]) => [name, opening(hex)])),
  "the run orb": ({ player }) => ({ type: "varp_transmit", varpId: 173, value: player.isRunningReturn() ? 0 : 1 }),
  "a shark": ({ player }) => ({
    type: "inventory_action", itemId: core.ItemIdentifiers.SHARK, widgetId: 3214, option: "Eat",
    slot: player.getInventory().getSlotForItemId(core.ItemIdentifiers.SHARK),
  }),
  Escape: () => ({ type: "interface_close" }),
};
for (const [name, click] of Object.entries(CLICKS)) {
  test(`${name} during the prayer does not lose the cape`, async () => {
    for (const at of [1, 2]) {
      const f = await chanting(6);
      const had = drops().length;
      for (let tick = 1; tick <= 3; tick++) await turn(f, ...(tick === at ? [click(f)] : []));
      assert.equal(drops().length, had + 1, `at +${at}`);
      assert.equal(chat(f), CHANT);
    }
  });
}

for (const [name, hex] of Object.entries(WINDOWS)) {
  test(`the quantity menu comes and is answered once with ${name} open`, async () => {
    // Before the menu, and over it. Equipment stats closes a menu that is already up, whoever's it is.
    for (const at of name === "equipment stats" ? [1] : [1, 3]) {
      const f = await chanting(7);
      for (let tick = 1; tick <= 3; tick++) {
        await turn(f, ...(tick === at ? [opening(hex)()] : []));
        if (tick === 1 && at === 1) assert.ok(f.player.getInterfaceId() > 0);
      }
      if (at === 3) assert.ok(f.player.getInterfaceId() > 0);
      const take = { type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 2 };
      await turn(f, take, take);
      await turn(f, take);
      assert.equal(f.player.getInventory().getAmount(CAPE), 2, `opened at +${at}`);
    }
  });
}

// As before the prayer had an owner: what the player does after the click does not take the cape back.
for (const at of [1, 2, 3]) {
  const walk = { type: "move", worldX: 2506, worldY: 4717, modifierFlags: 0 };
  test(`walking away at +${at} does not lose the first cape`, async () => {
    const f = await chanting(6);
    for (let tick = 1; tick <= 3; tick++) await turn(f, ...(tick === at ? [walk] : []));
    assert.equal(drops().length, 1);
    assert.equal(f.player.getAttribute(CAPE_RECEIVED), true);
    for (let i = 0; i < 6; i++) await turn(f);
    assert.equal(f.player.getLocation().getX(), 2506);
    // At +3 the result is up already, and a walk closes it like any chatbox.
    assert.equal(chat(f), at < 3 ? CHANT : -1);
    if (at < 3) await turn(f, { type: "dialogue_continue", widgetId: (CHANT << 16) | 4, childIndex: -1 });
    await turn(f);
    assert.equal(chat(f), -1);
    assert.equal(f.player.getPacketSender().getVarbit(BUSY), 0);
  });

  // From +2 on the menu is up, and a walk closes it like any chatbox.
  if (at === 1) test(`walking away at +${at} still opens the quantity menu, and it is answered`, async () => {
    const f = await chanting(7);
    for (let tick = 1; tick <= 3; tick++) await turn(f, ...(tick === at ? [walk] : []));
    for (let i = 0; i < 6; i++) await turn(f);
    assert.ok(f.player.getCreationMenu());
    await turn(f, { type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 2 });
    assert.equal(f.player.getInventory().getAmount(CAPE), 2);
  });

  test(`another box opened at +${at} does not lose the first cape, and can be answered meanwhile`, async () => {
    const f = await chanting(6);
    for (let tick = 1; tick <= 3; tick++) {
      if (tick === at) core.StatementDialogue.send(f.player, "Another box");
      await turn(f, ...(tick === at && at < 3 ? [{ type: "dialogue_continue", widgetId: (CHANT << 16) | 4, childIndex: -1 }] : []));
      if (tick === at && at < 3) assert.equal(chat(f), -1, "closed by its own continue");
    }
    assert.equal(drops().length, 1);
    assert.equal(chat(f), CHANT);
  });
}

test("a server stop that is called off leaves a prayer going", async () => {
  for (const [stage, done] of [[6, () => drops().length === 1], [7, (f) => !!f.player.getCreationMenu()]]) {
    const f = await chanting(stage);
    await turn(f);
    PluginManager.emitServerShutdown({ timestamp: Date.now() });
    await turn(f);
    await turn(f);
    assert.ok(done(f), `stage ${stage}`);
  }
});

// Swing on a bullroarer in the last backpack slot (IF_BUTTON2 on 149:0). It holds the player for a few ticks.
for (const tick of [1, 2, 3]) test(`a bullroarer swung at +${tick} does not hold back the first cape`, async () => {
  const f = await chanting(6), queue = f.player.getMovementQueue(), before = queue.getBlockMovementGeneration();
  f.player.getInventory().setItem(27, new core.Item(716, 1));
  for (let i = 1; i <= 3; i++) await turn(f, ...(i === tick ? decodeClientPackets(Buffer.from("1900950000001b02cc", "hex")) : []));
  assert.notEqual(queue.getBlockMovementGeneration(), before, "the swing holds the player");
  assert.equal(drops().length, 1);
  assert.equal(f.player.getAttribute(CAPE_RECEIVED), true);
});

// A dwarf cannon, a poisoned target or a lamp pays at any time. The level-up box waits for the prayer to be over.
const LEVEL_UP = 233;
for (const tick of [0, 1, 2, 3]) {
  const level = (f) => f.player.getSkillManager().addExperience(core.Skill.FARMING, 50000);
  const proceed = ({ widgetId, childIndex = -1 }) => ({ type: "dialogue_continue", widgetId, childIndex });

  test(`a level gained at +${tick} does not hold back the first cape, and is announced after its box`, async () => {
    const f = await chanting(6);
    for (let i = 0; i <= 5; i++) {
      if (i === tick) level(f);
      if (i) await turn(f);
      assert.equal(chat(f), CHANT, `+${i}`);
    }
    assert.equal(drops().length, 1);
    assert.equal(f.player.getAttribute(CAPE_RECEIVED), true);
    await turn(f, proceed({ widgetId: (CHANT << 16) | 4 }));
    for (let i = 0; i < 3 && chat(f) !== LEVEL_UP; i++) await turn(f);
    assert.equal(chat(f), LEVEL_UP);
    await turn(f, proceed({ widgetId: (LEVEL_UP << 16) | 3 }));
    for (let i = 0; i < 3; i++) await turn(f);
    assert.equal(chat(f), -1, "once");
  });

  test(`a level gained at +${tick} leaves the quantity menu up and answered`, async () => {
    const f = await chanting(7);
    for (let i = 0; i <= 5; i++) {
      if (i === tick) level(f);
      if (i) await turn(f);
    }
    assert.ok(f.player.getCreationMenu());
    await turn(f, proceed({ widgetId: (270 << 16) | 15, childIndex: 2 }));
    assert.equal(f.player.getInventory().getAmount(CAPE), 2);
    await turn(f, proceed({ widgetId: (CHANT << 16) | 4 }));
    for (let i = 0; i < 3 && chat(f) !== LEVEL_UP; i++) await turn(f);
    assert.equal(chat(f), LEVEL_UP);
  });
}
