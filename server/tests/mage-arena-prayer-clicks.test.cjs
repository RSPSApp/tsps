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

let core, engine, guardian;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  new NpcDefinitionLoader().load();
  core = PluginManager.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PluginManager.emitServerStartup({});
  guardian = PluginManager.spawnNpc({ id: core.NpcIdentifiers.CHAMBER_GUARDIAN, x: 2504, y: 4717, z: 0, wanderRadius: 0 });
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
        // The worn items' screens drop the click of a held player (plugins/interface/WornItemsDelay.js).
        if (tick === 1 && at === 1) assert.equal(f.player.getInterfaceId() > 0, !/^(equipment|items kept)/.test(name));
      }
      if (at === 3) assert.ok(f.player.getInterfaceId() > 0);
      const take = { type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 2 };
      await turn(f, take, take);
      await turn(f, take);
      assert.equal(f.player.getInventory().getAmount(CAPE), 2, `opened at +${at}`);
    }
  });
}

const WALK = { type: "move", worldX: 2506, worldY: 4717, modifierFlags: 0 };
const at = ({ player }) => [player.getLocation().getX(), player.getLocation().getY()];
const held = ({ player }) => player.getMovementQueue().isMovementBlocked();
/** Clicks that would take a free player away from the statue. */
const AWAY = {
  "a walk click": () => WALK,
  "Guthix's statue": () => ({ type: "object_option", id: 2875, x: 2507, y: 4723, clickType: 1 }),
  "the Chamber guardian": () => ({ type: "npc_option", index: guardian.getIndex(), clickType: 1 }),
};
async function walksOff(f) {
  assert.equal(held(f), false);
  await turn(f, WALK);
  for (let i = 0; i < 8; i++) await turn(f);
  assert.deepEqual(at(f), [2506, 4717]);
}

// server/docs/dialogue-click-close.md, "Held boxes": the player stays held with the chant's box up until the prayer is over.
for (const [name, click] of Object.entries(AWAY)) for (const tick of [1, 2]) {
  test(`${name} at +${tick} changes nothing about the first prayer`, async () => {
    const f = await chanting(6);
    for (let i = 1; i <= 3; i++) {
      assert.ok(held(f));
      await turn(f, ...(i === tick ? [click()] : []));
      assert.equal(chat(f), CHANT, `the box stays up at +${i}`);
    }
    assert.deepEqual(World.getItems().filter((item) => [2412, 2413, 2414].includes(item.getItem().getId())).map((item) => item.getItem().getId()), [CAPE]);
    for (let i = 0; i < 6; i++) await turn(f);
    assert.deepEqual(at(f), [2500, 4719]);
    assert.equal(chat(f), CHANT, "the result stays up");
    await walksOff(f);
  });

  if (tick === 1) test(`${name} at +${tick} still opens the quantity menu, and it is answered`, async () => {
    const f = await chanting(7);
    assert.ok(held(f));
    await turn(f, click());
    await turn(f);
    assert.ok(f.player.getCreationMenu());
    for (let i = 0; i < 4; i++) await turn(f);
    await turn(f, { type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 2 });
    assert.equal(f.player.getInventory().getAmount(CAPE), 2);
    await walksOff(f);
  });
}

// 1a591ab3 t3007, c52b00cf t2508.
test("busy goes off on the tick of the Continue, or of a walk that closes the result", async () => {
  for (const click of [{ type: "dialogue_continue", widgetId: (CHANT << 16) | 4, childIndex: -1 }, WALK]) {
    const f = await chanting(6);
    for (let i = 0; i < 4; i++) await turn(f);
    assert.equal(f.player.getPacketSender().getVarbit(BUSY), 1);
    await f.connection.dispatch([click]);
    f.connection.processTurnPackets();
    assert.equal(chat(f), -1);
    assert.equal(f.player.getPacketSender().getVarbit(BUSY), 0);
  }
});

// c52b00cf t2513.
test("busy goes off on the tick another click closes the quantity menu, and stays on through its answer", async () => {
  const answer = { type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 2 };
  for (const [click, busy, capes] of [[WALK, 0, 0], [AWAY["Guthix's statue"](), 0, 0], [answer, 1, 2]]) {
    const f = await chanting(7);
    for (let i = 0; i < 4; i++) await turn(f);
    assert.ok(f.player.getCreationMenu());
    assert.equal(f.player.getPacketSender().getVarbit(BUSY), 1);
    await f.connection.dispatch([click]);
    f.connection.processTurnPackets();
    assert.equal(f.player.getCreationMenu(), null, click.type);
    assert.equal(f.player.getPacketSender().getVarbit(BUSY), busy, click.type);
    assert.equal(f.player.getInventory().getAmount(CAPE), capes, click.type);
  }
});

const item = (id) => (f) => {
  f.player.getInventory().setItem(27, new core.Item(id, 1));
  return turn(f, ...decodeClientPackets(Buffer.from(`1900950000001b${id.toString(16).padStart(4, "0")}`, "hex")));
};
/** What may happen to a held player; each at every tick of the prayer. */
const HAPPENS = {
  "a teleport": (f) => { f.player.moveTo(new core.Location(2506, 4717, 0)); },
  "a teleport to the same tile": (f) => { f.player.moveTo(f.player.getLocation().clone()); },
  "a forced move": (f) => { f.player.setForceMovement({}); f.player.setForceMovement(null); },
  "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "a server stop that is called off": () => { PluginManager.emitServerShutdown({ timestamp: Date.now() }); },
  "a level gained": (f) => { f.player.getSkillManager().addExperience(core.Skill.FARMING, 50000); },
  "a bullroarer swung": item(716), "a dossier read": item(9589), "a Zadimus corpse buried": item(610),
};
for (const [name, happen] of Object.entries(HAPPENS)) test(`${name} at any tick of a prayer leaves nobody held`, async () => {
  for (const stage of [6, 7]) for (const tick of [0, 1, 2, 3]) {
    const f = await chanting(stage);
    for (let i = 0; i < tick; i++) await turn(f);
    await happen(f);
    for (let i = 0; i < 16; i++) await turn(f);
    assert.equal(held(f), false, `stage ${stage}, +${tick}`);
    const from = at(f);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, -1]]) {
      if (at(f).join() === from.join()) for (let i = 0; i < 3; i++) await turn(f, ...(i ? [] : [{ ...WALK, worldX: from[0] + dx, worldY: from[1] + dy }]));
    }
    assert.notDeepEqual(at(f), from, `stage ${stage}, +${tick}: walks`);
  }
});

test("a logout and a lost connection at any tick of a prayer leave no hold and no prayer behind", async () => {
  for (const leave of ["logout", "lost"]) for (const tick of [0, 1, 2]) {
    const f = await chanting(6);
    for (let i = 0; i < tick; i++) await turn(f);
    if (leave === "logout") f.player.requestLogout(); else f.player.getSession().getChannel().close();
    for (let i = 0; i < 50 && f.player.isRegistered(); i++) await engine.run();
    assert.equal(f.player.isRegistered(), false, leave);
    assert.equal(held(f), false, `${leave} at +${tick}`);
  }
});

for (const at of [1, 2, 3]) {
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
