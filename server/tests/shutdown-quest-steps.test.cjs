// Run after `yarn build`: node --test tests/shutdown-quest-steps.test.cjs
// A server stop saves players without their logout hooks (docs/player-saves.md). A quest step under way then is saved
// as a logout would leave it, and the player plays on when the stop is called off. The real shutdown, SQLite saves,
// logins, packets and game engine.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("shutdown-quest-steps");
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
const { Player } = require("../dist/game/entity/impl/player/Player");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const PeteCommon = require("../plugins/minigames/petekayer/Common.PeteKayer");
const PeteSession = require("../plugins/minigames/petekayer/Session.PeteKayer");
const Freeze = require("../plugins/minigames/petekayer/Freeze.PeteKayer");
const GnomeBall = require("../plugins/minigames/gnomeball/Pitch.GnomeBall");

let core, engine, exit, I;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  new NpcDefinitionLoader().load();
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.emitServerStartup({});
  engine = new GameEngine();
  engine.scheduleNextRun = () => {}; // ticks are driven by hand
});
beforeEach((t) => { exit = t.mock.method(process, "exit", () => {}); });
afterEach(async () => {
  goOn();
  for (const player of [...World.getPlayers()]) if (player) await leave(player);
  await saves().flush();
});

const saves = () => GameConstants.PLAYER_PERSISTENCE;
const ticks = async (n) => { for (let i = 0; i < n; i++) await engine.run(); };
const count = (player, id) => player.getInventory().getAmount(id);
const atFeet = (player, id) => World.getItems().filter((item) => item.getOwner() === player.getUsername() && item.getItem().getId() === id).length;
const where = (player) => { const at = player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const quest = (key) => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === key);

/** The process lives on after a stop here: the world does too. */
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

async function enter({ key, stage, at, items = {}, levels = [], attributes = {} }) {
  const client = connect(`stopping${next++}`, null);
  const { player } = client;
  for (const skill of [core.Skill.HITPOINTS, ...levels]) {
    player.getSkillManager().setExperience(skill, core.SkillManager.getExperienceForLevel(70)).setMaxLevels(skill, 70, false).setCurrentLevel(skill, 70, false);
  }
  core.RegionManager.loadMapFiles(at[0], at[1], true);
  player.moveTo(new core.Location(...at));
  player.needsPlacement = false;
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  for (const [name, value] of Object.entries(attributes)) player.setAttribute(name, value);
  quest(key).setStage(player, stage);
  for (const [id, amount] of Object.entries(items)) player.getInventory().adds(Number(id), amount);
  await ticks(2);
  return client;
}

const useOnLoc = ({ player }, itemId, objectId, [x, y, z = 0]) => PM.emitItemOnObject({
  player, itemId, itemSlot: player.getInventory().getSlotForItemId(itemId), item: new core.Item(itemId, 1), objectId,
  object: new core.GameObject(objectId, new core.Location(x, y, z), 10, 0, null), location: { x, y, z }, handled: false,
});
const clickLoc = ({ player }, objectId, [x, y, z = 0]) => PM.emitObjectInteraction({
  player, objectId, object: new core.GameObject(objectId, new core.Location(x, y, z), 10, 0, null), location: { x, y, z }, clickType: 1, handled: false,
});
/** One of the map's NPCs, which this world starts without. */
const place = (id, [x, y, z = 0]) => World.getNpcs().search((entry) => entry.getId() === id)
  ?? PM.spawnNpc({ id, x, y, z, wanderRadius: 0 }, "ShutdownQuestSteps");

/** Stops the server, starts it again and logs the player in from the save the stop made. */
async function stopAndLogIn(client) {
  await Server.gracefulShutdown("test");
  assert.equal(exit.mock.callCount(), 1);
  assert.equal(saves().listSnapshots(client.name, 1)[0].reason, "shutdown");
  const save = saves().load(client.name);
  goOn();
  await leave(client.player);
  const { player } = connect(client.name, save);
  player.needsPlacement = false;
  await ticks(3);
  return player;
}

async function offerRabbit(client) {
  const { player, connection } = client;
  PM.emitCustomEvent("account:skip-onboarding", { player });
  await new Promise((resolve) => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval();
  const guard = place(1114, [2183, 3188, 0]);
  await ticks(2);
  const slot = player.getInventory().getSlotForItemId(I.COOKED_RABBIT);
  await connection.dispatch([{ type: "inventory_use_on", slot, itemId: I.COOKED_RABBIT, target: { kind: "npc", id: guard.getIndex() } }]);
  for (let i = 0; i < 20 && count(player, I.COOKED_RABBIT); i++) {
    await ticks(1);
    if (player.getPacketSender().getChatboxGroupId() >= 0) await proceed(client);
  }
  assert.equal(count(player, I.COOKED_RABBIT), 0);
}

/** A stop whose saves fail: it is called off. */
async function stopCalledOff(t) {
  t.mock.method(console, "error", () => {});
  const flush = t.mock.method(saves(), "refusedAtShutdown", () => Promise.reject(new Error("write failed")));
  await Server.gracefulShutdown("test");
  flush.mock.restore();
  assert.equal(exit.mock.callCount(), 0);
  assert.equal(Server.isShuttingDown(), false);
}

/** Continues what the chatbox shows. */
function proceed({ player, connection }) {
  const group = player.getPacketSender().getChatboxGroupId();
  return connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : group === 229 ? 4 : 0), childIndex: -1 }]);
}

const LATHAS = 9228; // kinglathas
const DISC = 9597, FURNACE = [2725, 9874], FLUFFS = 3497, NORA = [2917, 3463, 0];
const FIRE = 1 << 7, LAVA_BOWL = "A_STONE_BOWL_2";
const WORKSHOP = 1 << 1 | 1 << 2 | 1 << 16 | 1 << 13 | 1 << 5 | 1 << 6 | 1 << 9;

/** Talks to `npc` as a client does, taking `picks` in the menus, until the player stands in a scene's copy of the map. */
async function talkIntoScene(client, npc, picks = []) {
  const { player, connection } = client;
  PM.emitCustomEvent("account:skip-onboarding", { player });
  await new Promise((resolve) => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval();
  await ticks(2);
  await connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 1 }]);
  for (let i = 0; i < 120 && !player.getPrivateArea(); i++) {
    const menu = MultiChatboxPrompt.getPending(player);
    if (menu) {
      const option = menu.options.findIndex((text) => picks.includes(text));
      assert.ok(option >= 0, menu.options.join());
      await connection.dispatch([{ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: option + 1 }]);
    } else if (player.getPacketSender().getChatboxGroupId() >= 0) await proceed(client);
    await ticks(1);
  }
  await ticks(3);
  inScene(player);
}
function inScene(player) {
  assert.ok(player.getPrivateArea() instanceof core.TemplatedInstanceArea, "in the scene's copy");
}
/** Out of the scene on the real map, with nothing of it left open. */
function outOfScene(player, tile) {
  assert.deepEqual([where(player), player.getPrivateArea() === null, player.getPacketSender().getChatboxGroupId()], [tile, true, -1]);
}

/** Plays the scene to its last fade: out of the copy, not yet let go. */
async function intoLastFade(client) {
  const { player } = client;
  for (let i = 0; i < 120 && player.getPrivateArea(); i++) {
    if (player.getPacketSender().getChatboxGroupId() >= 0) await proceed(client);
    await ticks(1);
  }
  assert.deepEqual([player.getPrivateArea() === null, player.getMovementQueue().isMovementBlocked()], [true, true], "in the last fade");
}

/** Sells Simon Templeton what the player carries, up to the line before he pays. */
const sellToSimon = ({ player }) => PM.emitCustomEvent("npc-dialogue:action", { player, npcId: core.NpcIdentifiers.SIMON_TEMPLETON, stepId: "Kn2FnM", handled: false });

/** `start` begins the step, `saved` is what the next login has, `after` what a player has a while after a stop that was called off. */
const STEPS = {
  // The machine holds nothing: the discs stay in the pack until Submit, so a stop, a logout or a challenge only ever sees the player's own things.
  "The Path of Glouphrie: the discs beside the open machine": {
    actor: () => ({ key: "the_path_of_glouphrie", stage: 16, at: [3222, 3218, 0], items: { [DISC]: 3 } }),
    start: (client) => { clickLoc(client, core.ObjectIdentifiers.YEWNOCKS_MACHINE_2, [3222, 3219]); assert.equal(count(client.player, DISC), 3); },
    saved: (player) => assert.equal(count(player, DISC), 3),
  },
  "Pyramid Plunder: Simon has the artefact and hasn't paid yet": {
    actor: () => ({ key: "regicide", stage: 0, at: [3222, 3218, 0], items: { [I.GOLD_SEAL]: 1 } }),
    start: (client) => { sellToSimon(client); assert.deepEqual([count(client.player, I.GOLD_SEAL), count(client.player, I.COINS)], [0, 0]); },
    saved: (player) => assert.deepEqual([count(player, I.GOLD_SEAL), count(player, I.COINS)], [0, 750]),
  },
  "Gnome Ball: a game with the player's own ball": {
    actor: () => ({ key: "regicide", stage: 0, at: [2394, 3488, 0], items: { [I.GNOMEBALL]: 1 } }),
    start: ({ player }) => { assert.equal(GnomeBall.beginGame(player), true); assert.deepEqual([count(player, I.GNOMEBALL), GnomeBall.isCarrying(player)], [0, true]); },
    saved: (player) => assert.deepEqual([count(player, I.GNOMEBALL), GnomeBall.isCarrying(player)], [1, false]),
    // Called off, the game is over and the next one can begin.
    after: (player) => { STEPS["Gnome Ball: a game with the player's own ball"].saved(player); assert.equal(GnomeBall.beginGame(player), true); },
  },
  "Elemental Workshop I: the ore in the furnace": {
    actor: () => ({ key: "elemental_workshop_i", stage: WORKSHOP | FIRE, at: [2724, 9875, 0], items: { [I.ELEMENTAL_ORE]: 1, [I.COAL]: 4 }, levels: [core.Skill.SMITHING] }),
    start: async (client) => {
      useOnLoc(client, I.ELEMENTAL_ORE, 3410, FURNACE);
      for (let i = 0; i < 5 && count(client.player, I.COAL) > 0; i++) await ticks(1);
      assert.deepEqual([count(client.player, I.ELEMENTAL_ORE), count(client.player, I.ELEMENTAL_METAL)], [0, 0]);
    },
    saved: (player) => assert.deepEqual([I.ELEMENTAL_ORE, I.COAL, I.ELEMENTAL_METAL].map((id) => count(player, id)), [0, 0, 1]),
  },
  "Elemental Workshop I: the lava in the furnace": {
    actor: () => ({ key: "elemental_workshop_i", stage: WORKSHOP, at: [2724, 9875, 0], items: { [I[LAVA_BOWL]]: 1 } }),
    start: async (client) => {
      useOnLoc(client, I[LAVA_BOWL], 3410, FURNACE);
      for (let i = 0; i < 5 && count(client.player, I[LAVA_BOWL]) > 0; i++) await ticks(1);
      assert.equal(quest("elemental_workshop_i").getStage(client.player) & FIRE, 0);
    },
    saved: (player) => assert.ok(quest("elemental_workshop_i").getStage(player) & FIRE, "lit"),
  },
  "Gertrude's Cat: the milk in Fluffs' bowl": {
    actor: () => ({ key: "gertrudes_cat", stage: 2, at: [3309, 3510, 1], items: { [I.BUCKET_OF_MILK]: 1 } }),
    start: (client) => {
      const target = place(FLUFFS, [3310, 3510, 1]);
      PM.emitItemOnNpc({ player: client.player, itemId: I.BUCKET_OF_MILK, slot: client.player.getInventory().getSlotForItemId(I.BUCKET_OF_MILK), item: new core.Item(I.BUCKET_OF_MILK, 1), target, npc: target, npcId: FLUFFS, definition: target.getDefinition(), handled: false });
      assert.deepEqual([count(client.player, I.BUCKET_OF_MILK), quest("gertrudes_cat").getStage(client.player)], [0, 2]);
    },
    saved: (player) => assert.deepEqual([count(player, I.BUCKET), quest("gertrudes_cat").getStage(player)], [1, 3]),
  },
  "Recipe for Disaster: the jubbly on the spit": {
    actor: () => ({ key: "recipe_for_disaster", stage: 4, at: [2630, 2989, 0], items: { [I.RAW_JUBBLY]: 1 }, levels: [core.Skill.COOKING], attributes: { "recipe-for-disaster:skrach-state": 31 } }),
    start: (client) => { useOnLoc(client, I.RAW_JUBBLY, 6895, [2630, 2990]); assert.equal(count(client.player, I.RAW_JUBBLY), 0); },
    saved: (player) => assert.deepEqual([count(player, I.RAW_JUBBLY), count(player, I.COOKED_JUBBLY)], [1, 0]),
    after: (player) => assert.deepEqual([count(player, I.RAW_JUBBLY), count(player, I.COOKED_JUBBLY)], [0, 1], "cooked"),
  },
  "Recipe for Disaster: the jubbly on the spit, with a full inventory": {
    actor: () => ({ key: "recipe_for_disaster", stage: 4, at: [2630, 2989, 0], items: { [I.RAW_JUBBLY]: 1 }, levels: [core.Skill.COOKING], attributes: { "recipe-for-disaster:skrach-state": 31 } }),
    start: (client) => { useOnLoc(client, I.RAW_JUBBLY, 6895, [2630, 2990]); client.player.getInventory().adds(I.BRONZE_DAGGER, 28); },
    saved: (player) => assert.deepEqual([count(player, I.BRONZE_DAGGER), atFeet(player, I.RAW_JUBBLY)], [28, 1]),
    after: (player) => assert.deepEqual([count(player, I.BRONZE_DAGGER), count(player, I.RAW_JUBBLY)], [28, 0]),
  },
  "Recipe for Disaster: the ogre boat about to come": {
    actor: () => ({ key: "recipe_for_disaster", stage: 4, at: [2759, 3080, 0], attributes: { "recipe-for-disaster:skrach-progress": 80 } }),
    start: async (client) => {
      PM.emitCustomEvent("cooking:success", { player: client.player, itemId: I.COOKED_CHOMPY });
      for (let i = 0; i < 4 && client.player.getAttribute("recipe-for-disaster:skrach-progress") === 80; i++) await ticks(1);
      assert.equal(client.player.getAttribute("recipe-for-disaster:skrach-progress"), 90, "heard, not yet seen");
    },
    saved: (player) => assert.equal(player.getAttribute("recipe-for-disaster:skrach-progress"), 100),
    after: (player) => assert.equal(player.getAttribute("recipe-for-disaster:skrach-progress"), 100),
    held: true, // Bugs' last line waits for its Continue
  },
  "Regicide: the rabbit the guard is eating": {
    actor: () => ({ key: "regicide", stage: 11, at: [2184, 3188, 0], items: { [I.COOKED_RABBIT]: 1 } }),
    start: async (client) => { await offerRabbit(client); await ticks(5); assert.equal(count(client.player, I.COOKED_RABBIT), 0); },
    saved: (player) => assert.equal(count(player, I.COOKED_RABBIT), 1),
    after: (player) => assert.equal(count(player, I.COOKED_RABBIT), 0),
  },
  "Regicide: King Lathas has the letter, on his last line": {
    actor: () => ({ key: "regicide", stage: 14, at: [2578, 3294, 1], items: { [I.IORWERTHS_MESSAGE]: 1 } }),
    start: async (client) => {
      const { player, connection } = client;
      const npc = place(LATHAS, [2578, 3293, 1]);
      PM.emitCustomEvent("account:skip-onboarding", { player });
      await ticks(2);
      player.getPacketSender().sendInterfaceRemoval();
      await connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 1 }]);
      for (let i = 0; i < 80 && count(player, I.IORWERTHS_MESSAGE) > 0; i++) {
        if (player.getPacketSender().getChatboxGroupId() >= 0) await proceed(client);
        await ticks(1);
      }
      assert.deepEqual([count(player, I.IORWERTHS_MESSAGE), quest("regicide").getStage(player)], [0, 14]);
    },
    saved: (player) => assert.deepEqual([quest("regicide").getStage(player), count(player, I.COINS)], [15, 15000]),
  },
  "Regicide: the bomb in the catapult": {
    actor: () => ({ key: "regicide", stage: 11, at: [2184, 3188, 0], items: { [I.COOKED_RABBIT]: 1, 3219: 1, [I.TINDERBOX]: 1 } }),
    start: async (client) => {
      await offerRabbit(client);
      await ticks(4);
      await client.connection.dispatch([{ type: "inventory_use_on", slot: client.player.getInventory().getSlotForItemId(3219),
        itemId: 3219, target: { kind: "loc", id: 3978, x: 2184, y: 3183 } }]);
      for (let i = 0; i < 40 && count(client.player, 3219) > 0; i++) await ticks(1);
      assert.deepEqual([count(client.player, 3219), quest("regicide").getStage(client.player)], [0, 11]);
    },
    saved: (player) => assert.deepEqual([count(player, 3219), quest("regicide").getStage(player), where(player)], [0, 12, [2183, 3185, 0]]),
  },
  "Tai Bwo Wannai Trio: the monkey skin and bones": {
    actor: () => ({ key: "tai_bwo_wannai_trio", stage: 3, at: [2845, 3041, 0], items: { [I.MONKEY_CORPSE]: 1 } }),
    start: (client) => {
      // His own talk, up to the box that takes the corpse: the skin is due a pause later.
      const { state } = quest("tai_bwo_wannai_trio"), { player } = client;
      player.setAttribute(state.KEY.TAMAYU, state.TAMAYU.DONE);
      state.lastUsedItem.set(player, I.MONKEY_CORPSE);
      assert.ok(state.play(player, core.NpcIdentifiers.TAMAYU, state.units.Tamayu.VARIANT.TRIUMPH, (steps) => steps.filter((step) => step.type === "condition")));
      player.getDialogueManager().advance();
      assert.deepEqual([count(client.player, I.MONKEY_CORPSE), count(client.player, I.MONKEY_SKIN)], [0, 0]);
    },
    saved: (player) => assert.deepEqual([count(player, I.MONKEY_SKIN), count(player, I.MONKEY_BONES)], [1, 1]),
  },
  "Witch's House: caught in the garden": {
    actor: () => ({ key: "witchs_house", stage: 5, at: NORA, items: { [I.BALL]: 1, [I.KEY_9]: 1 } }),
    start: async (client) => {
      place(core.NpcIdentifiers.NORA_T_HAGG, [2915, 3463]);
      for (let i = 0; i < 60 && !client.player.getMovementQueue().isMovementBlocked(); i++) await ticks(1);
      assert.deepEqual([count(client.player, I.BALL), where(client.player)], [1, NORA], "caught, and still there");
    },
    saved: (player) => assert.deepEqual([count(player, I.BALL), count(player, I.KEY_9), where(player)], [0, 0, [2929, 3456, 0]]),
  },
  "The Ascent of Arceuus: the soul just killed": {
    actor: () => ({ key: "the_ascent_of_arceuus", stage: 10, at: [1281, 3725, 0] }),
    start: async (client) => {
      // The soul comes as its owner enters the Tower of Magic's zone.
      client.player.moveTo(new core.Location(1580, 3819, 0));
      await ticks(2);
      const soul = World.getNpcs().search((entry) => entry.getId() === core.NpcIdentifiers.TRAPPED_SOUL && entry.getOwner?.() === client.player);
      soul.setHitpoints(0);
      assert.equal(quest("the_ascent_of_arceuus").getStage(client.player), 10);
    },
    saved: (player) => assert.equal(quest("the_ascent_of_arceuus").getStage(player), 11),
  },
  "Demon Slayer: Delrith going into the vortex": {
    actor: () => ({ key: "demon_slayer", stage: 29, at: [3212, 3390, 0], attributes: { "demon-slayer:incantation": [0, 1, 2, 3, 4] } }),
    start: async (client) => {
      const { player } = client;
      const mine = (id) => World.getNpcs().search((entry) => entry.getOwner?.() === player && entry.getId() === id);
      let spoken = 0;
      const until = async (done, what) => {
        for (let i = 0; i < 200 && !done(); i++) {
          player.setHitpoints(70);
          // A word being spoken (217) has no Continue.
          const group = player.getPacketSender().getChatboxGroupId();
          if (group >= 0 && !(group === 217 && spoken) && !MultiChatboxPrompt.getPending(player)) await proceed(client);
          await ticks(1);
        }
        assert.ok(done(), what);
      };
      player.moveTo(new core.Location(3227, 3364, 0));
      await until(() => mine(core.NpcIdentifiers.DELRITH), "Delrith rises");
      const delrith = mine(core.NpcIdentifiers.DELRITH);
      await until(() => !player.getMovementQueue().isMovementBlocked(), "the fight begins");
      // The dark wizards would interrupt the incantation.
      for (const id of ["DARK_WIZARD_7", "DARK_WIZARD_8", "DARK_WIZARD_9"]) World.getRemoveNPCQueue().push(mine(core.NpcIdentifiers[id]));
      await ticks(2);
      player.getCombat().reset();
      player.getMovementQueue().reset();
      delrith.appendDeath();
      for (const word of ["Carlem", "Aber", "Camerinthum", "Purchai", "Gabindo"]) {
        await until(() => MultiChatboxPrompt.getPending(player)?.options.includes(word), word);
        await client.connection.dispatch([{ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: MultiChatboxPrompt.getPending(player).options.indexOf(word) + 1 }]);
        spoken++;
        await ticks(1);
      }
      for (let i = 0; i < 10 && !player.getMovementQueue().isMovementBlocked(); i++) await ticks(1);
      assert.equal(quest("demon_slayer").getStage(player), 29);
    },
    saved: (player) => assert.equal(quest("demon_slayer").getStage(player), 30),
  },
  "Troll Romance: the sled on its way down": {
    actor: () => ({ key: "troll_romance", stage: 25, at: [2773, 3836, 0], levels: [core.Skill.AGILITY] }),
    start: async (client) => {
      client.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.SLED_2, 1));
      client.xp = client.player.getSkillManager().getExperience(core.Skill.AGILITY);
      clickLoc(client, 5015, [2773, 3835]);
      await ticks(5);
      assert.ok(where(client.player)[1] < 3832, "sliding");
    },
    saved: (player, client) => {
      assert.deepEqual(where(player), [2790, 3794, 0]);
      assert.ok(player.getSkillManager().getExperience(core.Skill.AGILITY) > client.xp);
    },
  },
  "Dragon Slayer I: on the way to Crandor": {
    actor: () => ({ key: "dragon_slayer_i", stage: 8, at: [3048, 3208, 1] }),
    start: (client) => talkIntoScene(client, place(core.NpcIdentifiers.CAPTAIN_NED_2, [3048, 3207, 1]), ["Yes, let's go!"]),
    saved: (player) => {
      outOfScene(player, [3048, 3208, 1]);
      assert.equal(quest("dragon_slayer_i").getStage(player), 8);
    },
  },
  "Dragon Slayer I: Elvarg seen through the hole on Crandor": {
    actor: () => ({ key: "dragon_slayer_i", stage: 9, at: [2834, 3256, 0] }),
    start: async (client) => {
      clickLoc(client, core.ObjectIdentifiers.HOLE_40, [2833, 3255]);
      await ticks(6);
      inScene(client.player);
    },
    saved: (player) => outOfScene(player, [2833, 9658, 0]),
  },
  "Getting Ahead: Gordon and the mounted head": {
    actor: () => ({ key: "getting_ahead", stage: 32, at: [1248, 3686, 0] }),
    start: (client) => talkIntoScene(client, place(core.NpcIdentifiers.GORDON, [1248, 3687, 0])),
    saved: (player) => {
      outOfScene(player, [1249, 3684, 0]);
      assert.equal(quest("getting_ahead").getStage(player), 32);
    },
  },
  "Haunted Mine: the tinderbox in the flooded lift": {
    actor: () => ({ key: "haunted_mine", stage: 3, at: [2807, 4493, 0], items: { [I.TINDERBOX]: 1, [I.GLOWING_FUNGUS]: 1 }, attributes: { "quest.haunted_mine.bits": 1 << 2 | 1 << 3 } }),
    start: async (client) => {
      clickLoc(client, 4937, [2807, 4494]);
      for (let i = 0; i < 6 && quest("haunted_mine").getStage(client.player) < 5; i++) await ticks(1);
      assert.deepEqual([quest("haunted_mine").getStage(client.player), count(client.player, I.TINDERBOX)], [5, 1]);
    },
    saved: (player) => assert.deepEqual([count(player, I.TINDERBOX), count(player, I.DAMP_TINDERBOX)], [0, 1]),
  },
  "Vale Totems: Ranulph at the old totem": {
    actor: () => ({ key: "vale_totems", stage: 20, at: [1366, 3367, 0] }),
    start: (client) => talkIntoScene(client, place(14576, [1367, 3367])),
    saved: (player) => {
      outOfScene(player, [1366, 3368, 0]);
      assert.equal(quest("vale_totems").getStage(player), 20, "the totem still stands");
    },
  },
  "The Great Brain Robbery: outside Rufus' shop": {
    actor: () => ({ key: "great_brain_robbery", stage: 8, at: [3507, 3494, 0] }),
    start: (client) => {
      client.player.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(I.RING_OF_CHAROS, 1));
      return talkIntoScene(client, place(6478, [3507, 3495]), ["Talk about the meat shipment"]);
    },
    saved: (player) => {
      outOfScene(player, [3503, 3492, 0]);
      assert.deepEqual([quest("great_brain_robbery").getStage(player), count(player, I.CRATE_PART)], [9, 6], "the plan is theirs");
    },
  },
  "The Great Brain Robbery: the last fade outside Rufus' shop": {
    actor: () => STEPS["The Great Brain Robbery: outside Rufus' shop"].actor(),
    start: async (client) => { await STEPS["The Great Brain Robbery: outside Rufus' shop"].start(client); await intoLastFade(client); },
    saved: (player) => STEPS["The Great Brain Robbery: outside Rufus' shop"].saved(player),
  },
  "The Great Brain Robbery: Rufus has given the order for the whistle": {
    actor: () => ({ key: "great_brain_robbery", stage: 12, at: [3549, 3556, 2], items: { [I.WOLF_WHISTLE]: 1 } }),
    start: async (client) => {
      const { player, connection } = client;
      player.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(I.RING_OF_CHAROS, 1));
      PM.emitCustomEvent("account:skip-onboarding", { player });
      await ticks(2);
      player.getPacketSender().sendInterfaceRemoval();
      await connection.dispatch([{ type: "inventory_action", itemId: I.WOLF_WHISTLE, slot: 0, widgetId: 3214, option: "Blow" }]);
      for (let i = 0; i < 120 && count(player, I.SHIPPING_ORDER) === 0; i++) {
        if (player.getPacketSender().getChatboxGroupId() >= 0) await proceed(client);
        await ticks(1);
      }
      inScene(player);
      assert.equal(quest("great_brain_robbery").getStage(player), 12);
    },
    saved: (player) => {
      outOfScene(player, [3549, 3556, 2]);
      assert.deepEqual([quest("great_brain_robbery").getStage(player), count(player, I.WOLF_WHISTLE), count(player, I.SHIPPING_ORDER)], [13, 0, 1]);
    },
  },
  "The Great Brain Robbery: the last fade of Rufus' inspection": {
    actor: () => STEPS["The Great Brain Robbery: Rufus has given the order for the whistle"].actor(),
    start: async (client) => { await STEPS["The Great Brain Robbery: Rufus has given the order for the whistle"].start(client); await intoLastFade(client); },
    saved: (player) => {
      outOfScene(player, [3549, 3555, 2]);
      assert.deepEqual([quest("great_brain_robbery").getStage(player), count(player, I.WOLF_WHISTLE), count(player, I.SHIPPING_ORDER)], [13, 0, 1]);
    },
  },
};

for (const [name, step] of Object.entries(STEPS)) {
  test(`${name}: a stop saves it as a logout does`, async () => {
    const left = await enter(step.actor());
    await step.start(left);
    await leave(left.player);
    const again = connect(left.name, saves().load(left.name)).player;
    again.needsPlacement = false;
    await ticks(3);
    step.saved(again, left);

    const stopped = await enter(step.actor());
    await step.start(stopped);
    step.saved(await stopAndLogIn(stopped), stopped);
  });

  test(`${name}: a stop that is called off changes nothing twice`, async (t) => {
    const client = await enter(step.actor());
    await step.start(client);
    await stopCalledOff(t);
    await ticks(30);
    (step.after ?? step.saved)(client.player, client);
    if (step.held) return;
    assert.equal(client.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(client.player.getPacketSender().getCameraState().mode, "follow", "the camera is the player's again");
  });
}

// A challenge puts the player's own things away and gives them back; what a quest holds stays with the quest.
for (const [name, id, held] of [["Regicide: the rabbit the guard is eating", "COOKED_RABBIT", 1]]) {
  test(`${name}: still there after Pete Kayer's challenges, and in every save`, async () => {
    const itemId = typeof id === "string" ? I[id] : id;
    const begin = async () => {
      const client = await enter(STEPS[name].actor());
      await STEPS[name].start(client);
      return client;
    };
    const challenge = ({ player }) => PeteSession.start(player, PeteCommon.row(Freeze.NAME), Freeze.begin);

    const client = await begin();
    for (let i = 0; i < 2; i++) {
      challenge(client);
      assert.ok(PeteSession.sessionOf(client.player), "in a challenge");
      PeteSession.end(client.player);
      assert.equal(count(client.player, itemId), 0);
    }
    await leave(client.player);
    const again = connect(client.name, saves().load(client.name)).player;
    await ticks(3);
    assert.equal(count(again, itemId), held, "a logout after them");

    const inside = await begin();
    challenge(inside);
    await leave(inside.player);
    const back = connect(inside.name, saves().load(inside.name)).player;
    await ticks(3);
    assert.equal(count(back, itemId), held, "a logout inside one");

    const stopped = await begin();
    challenge(stopped);
    assert.equal(count(await stopAndLogIn(stopped), itemId), held, "a stop inside one");
  });
}

test("one player whose step fails doesn't keep the others from theirs", async (t) => {
  t.mock.method(console, "error", () => {});
  const first = await enter(STEPS["Gertrude's Cat: the milk in Fluffs' bowl"].actor());
  const second = await enter(STEPS["Gertrude's Cat: the milk in Fluffs' bowl"].actor());
  for (const client of [first, second]) STEPS["Gertrude's Cat: the milk in Fluffs' bowl"].start(client);
  t.mock.method(first.player.getInventory(), "adds", () => { throw new Error("no room"); });
  await Server.gracefulShutdown("test");
  assert.equal(exit.mock.callCount(), 1);
  const player = new Player(null);
  saves().load(second.name).applyToPlayer(player);
  STEPS["Gertrude's Cat: the milk in Fluffs' bowl"].saved(player);
});

for (const name of ["Dragon Slayer I: on the way to Crandor", "Dragon Slayer I: Elvarg seen through the hole on Crandor", "Getting Ahead: Gordon and the mounted head"]) {
  test(`${name}: a player dying there as the server stops has died, and comes back at the respawn`, async (t) => {
    for (const calledOff of [false, true]) {
      const client = await enter(STEPS[name].actor());
      await STEPS[name].start(client);
      PM.emitCustomEvent("gravestones:met-death", { player: client.player });
      client.player.setHitpoints(0);
      await ticks(2);
      assert.equal(client.player.isFinishingDeath(), true);
      if (calledOff) {
        exit.mock.resetCalls();
        await stopCalledOff(t);
        await ticks(5);
      }
      const player = calledOff ? client.player : await stopAndLogIn(client);
      outOfScene(player, [3222, 3218, 0]);
      assert.equal(player.isFinishingDeath(), false);
      assert.ok(player.getHitpoints() > 1);
    }
  });
}
// Settled at the login (leaveWaterOnLogin), not at the stop.
test("Waterfall Quest: a swimmer saved by a stop logs in out of the river", async () => {
  const client = await enter({ key: "waterfall_quest", stage: 1, at: [2512, 3476, 0] });
  clickLoc(client, 10283, [2512, 3475]);
  for (let i = 0; i < 6 && where(client.player)[1] > 3474; i++) await ticks(1);
  assert.deepEqual(where(client.player), [2512, 3474, 0]);
  const player = await stopAndLogIn(client);
  assert.deepEqual(where(player), [2512, 3476, 0]);
  assert.equal(player.getMovementQueue().isMovementBlocked(), false);
});

test("The Blood Moon Rises: a stop on the bridge comes back in the hall with the player's own gear, as a logout does", async () => {
  const Q = "quest.the_blood_moon_rises.";
  const client = await enter({ key: "the_blood_moon_rises", stage: 70, at: [3168, 7858, 1],
    items: { [I.HALLOWED_FLAIL]: 1, [I.BLISTERWOOD_STAKE]: 1 },
    attributes: { [`${Q}preparations`]: { introComplete: true, stewFed: true, safalaanAnswered: true, preparationsDiscussed: true,
      flail: true, stakes: true, stakesConversationComplete: true, veliafFirstTalkComplete: true, vanesculaTalkComplete: true,
      veliafFollowupComplete: true, sugadintiReady: true } } });
  clickLoc(client, core.ObjectIdentifiers.DOORS_46, [3167, 7860, 1]);
  await ticks(3);
  const BALLISTA = I.SILVTHRILL_BALLISTA;
  assert.equal(client.player.getEquipment().contains(BALLISTA), true, "on the bridge with the lent ballista");
  assert.deepEqual(where(client.player), [2975, 7682, 0]);
  const player = await stopAndLogIn(client);
  assert.equal(player.getEquipment().contains(BALLISTA), false);
  assert.deepEqual(where(player), [3168, 7855, 1]);
  clickLoc({ player }, core.ObjectIdentifiers.DOORS_46, [3167, 7860, 1]);
  await ticks(2);
  assert.equal(player.getEquipment().contains(BALLISTA), true, "the defence starts again");

  // The last aranei falls: the lent gear is handed back and Sarei's fall-back talk opens, still on the bridge.
  await ticks(2);
  const siege = player.getAttribute(`${Q}siege-defence`);
  siege.qualified = true;
  siege.hp = siege.hp.map(() => 0);
  await ticks(2);
  assert.equal(player.getAttribute(`${Q}siege-defence`).phase, "fall-back");
  assert.deepEqual(where(player), [2975, 7682, 0]);
  exit.mock.resetCalls();
  const after = await stopAndLogIn({ ...client, player });
  exit.mock.resetCalls();
  assert.deepEqual(where(after), [3168, 7855, 1], "a stop during the fall-back talk");
  assert.ok(after.getDialogueManager().getCurrent(), "and the talk goes on");
});

test("The Blood Moon Rises: a stop in the blood refinery comes back at its tunnel, as a logout does", async (t) => {
  const TUNNEL = [3116, 7473, 2];
  for (const phase of ["fight", "escaped"]) {
    const client = await enter({ key: "the_blood_moon_rises", stage: 30, at: TUNNEL,
      attributes: { "the-blood-moon-rises:refinery-progress": { started: true, phase, killed: [] } } });
    const { player: before } = client;
    clickLoc(client, core.ObjectIdentifiers.TUNNEL_71, [3117, 7472, 2]);
    await ticks(2);
    const inside = where(before);
    assert.ok(before.getPrivateArea(), `${phase}: in the room's copy`);
    await stopCalledOff(t);
    assert.deepEqual(where(before), inside, `${phase}: a stop that is called off moves nobody`);
    exit.mock.resetCalls();
    const player = await stopAndLogIn(client);
    assert.deepEqual(where(player), TUNNEL, phase);
    exit.mock.resetCalls();
  }
});

for (const [owed, payout] of [
  [undefined, 0], [null, 0], [true, 1], [2, 2], [{ toString: null }, 0], [[2], 0],
  [1.5, 0], [1e30, 0], [[], 0], [false, 0], [-1, 0], ["2", 0],
]) {
  test(`Gnome Ball settles SQLite balance ${JSON.stringify(owed)} once across two logins`, async t => {
    const errors = t.mock.method(console, "error");
    const key = GnomeBall.OWED_BALL_ATTRIBUTE;
    const { player, name } = await enter({ key: "regicide", stage: 0, at: [2382, 3488, 0] });
    if (owed !== undefined) player.setAttribute(key, owed);
    await leave(player);
    const save = saves().load(name);
    assert.deepEqual(save.attributes[key], owed);
    const first = connect(name, save).player;
    await ticks(3);
    assert.equal(errors.mock.calls.some(call => /login hook failed.*GnomeBall/i.test(call.arguments[0])), false);
    assert.equal(first.getAttribute(key), 0);
    assert.equal(count(first, I.GNOMEBALL), payout);
    await leave(first);
    const paid = saves().load(name);
    assert.equal(paid.attributes[key], undefined);
    const second = connect(name, paid).player;
    await ticks(3);
    assert.equal(second.getAttribute(key), 0);
    assert.equal(count(second, I.GNOMEBALL), payout);
    await leave(second);
    assert.equal(errors.mock.calls.some(call => /login hook failed.*GnomeBall/i.test(call.arguments[0])), false);
  });
}

test("Gnome Ball keeps a SQLite balance larger than the pack across two limited payouts", async t => {
  const errors = t.mock.method(console, "error");
  const key = GnomeBall.OWED_BALL_ATTRIBUTE;
  const { player, name } = await enter({ key: "regicide", stage: 0, at: [2382, 3488, 0] });
  player.setAttribute(key, 32);
  const pack = player.getInventory();
  for (let n = pack.getFreeSlots(); n > 1; n--) pack.adds(1171, 1);
  await leave(player);
  const first = connect(name, saves().load(name)).player;
  await ticks(3);
  assert.equal(count(first, I.GNOMEBALL), 1);
  assert.equal(first.getAttribute(key), 31);
  first.getInventory().deleteNumber(1171, 2);
  await leave(first);
  const second = connect(name, saves().load(name)).player;
  await ticks(3);
  assert.equal(count(second, I.GNOMEBALL), 3);
  assert.equal(second.getAttribute(key), 29);
  await leave(second);
  assert.equal(saves().load(name).attributes[key], 29);
  assert.equal(errors.mock.calls.some(call => /login hook failed.*GnomeBall/i.test(call.arguments[0])), false);
});

test("Gnome Ball releases its shot camera when a shutdown is called off", async t => {
  const client = await enter({ key: "regicide", stage: 0, at: [2400, 3488, 0], items: { [I.GNOMEBALL]: 1 } });
  const { player } = client;
  assert.ok(GnomeBall.beginGame(player));
  clickLoc(client, 2393, [2404, 3488]);
  const sender = player.getPacketSender();
  assert.equal(sender.getCameraState().mode, "controlled");
  await stopCalledOff(t);
  assert.equal(sender.getCameraState().mode, "follow");
  await ticks(10);
  assert.equal(count(player, I.GNOMEBALL), 1);
  assert.equal(sender.getVarbit(8387), 0);
  assert.ok(GnomeBall.beginGame(player));
});

/** The Path of Glouphrie's scenes, from the window each is started from. */
const GLOUPHRIE = "the_path_of_glouphrie", DIARY_AT = [2776, 4253, 0], MACHINE_AT = [2775, 4256, 0], DIARY_VARBITS = [15291, 15292, 15293];
const press = ({ connection }, groupId, childId, slot = -1, itemId = -1) =>
  connection.dispatch([{ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, buttonNum: 1, slot, itemId }]);
const open = ({ connection }, id, [x, y]) => connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
const MACHINE_DISCS = [9622, 9597, 9608];
const GLOUPHRIE_SCENES = {
  ...Object.fromEntries([1, 2, 3].map((chapter) => [`Bolrie's diary, chapter ${chapter}`, {
    actor: { key: GLOUPHRIE, stage: 14, at: DIARY_AT, attributes: { "the-path-of-glouphrie:migration": 2, "quest.the_path_of_glouphrie.bits": [2, 2 | 1 << 8, 2 | 3 << 8][chapter - 1] } },
    at: DIARY_AT,
    ready: (client) => open(client, 49673, [2776, 4252]),
    start: (client) => press(client, 854, [5, 9, 13][chapter - 1]),
    progress: (player) => [quest(GLOUPHRIE).getStage(player), player.getPacketSender().getVarbit(DIARY_VARBITS[chapter - 1])],
  }])),
  "Dumpling's reveal": {
    actor: { key: GLOUPHRIE, stage: 16, at: MACHINE_AT, items: Object.fromEntries(MACHINE_DISCS.map((id) => [id, 1])),
      attributes: { "the-path-of-glouphrie:migration": 2, "the-path-of-glouphrie:machine-discs": [9611, 9613, 9611] } },
    at: MACHINE_AT,
    ready: async (client) => {
      await open(client, 49662, [2774, 4256]);
      await ticks(3);
      for (const [index, id] of MACHINE_DISCS.entries()) {
        await press(client, 852, 0, client.player.getInventory().getSlotForItemId(id), id);
        await ticks(1);
        await press(client, 848, 19 + index);
        await ticks(1);
      }
    },
    start: (client) => press(client, 848, 26),
    progress: (player) => [quest(GLOUPHRIE).getStage(player), count(player, MACHINE_DISCS[0])],
    saved: (player) => assert.equal(player.getPacketSender().getVarbit(15294), 2, "she is found out"),
  },
};

/** What the scene has the player in this tick, in the map's own tiles. */
function look(scene, player) {
  const sender = player.getPacketSender(), area = player.getPrivateArea(), at = area ? area.toSource(player.getLocation()) : player.getLocation();
  return [at.getX(), at.getY(), at.getZ(), area !== null, sender.getChatboxGroupId(), player.getInterfaceId(), player.getMovementQueue().isMovementBlocked(),
    ...[542, 6719, 12393, 4606, 17775].map((id) => sender.getVarbit(id)), sender.getCameraState().mode, ...scene.progress(player)].join();
}

/**
 * As many players as the scene has ticks, each one tick behind the one before, so that one stop meets every tick of it. Everybody
 * continues each line at once. `stop` runs when the first player's scene has just ended. Returns the players and what each saw by tick.
 */
async function atEveryTick(scene, stop) {
  const playing = [], waiting = [], seen = new Map();
  const step = async () => {
    for (const client of playing) if ([231, 217].includes(client.player.getPacketSender().getChatboxGroupId())) await proceed(client);
    await ticks(1);
    for (const client of playing) seen.get(client).push(look(scene, client.player));
  };
  const ready = async () => {
    const client = await enter(scene.actor);
    PM.emitCustomEvent("account:skip-onboarding", { player: client.player });
    await new Promise((resolve) => setImmediate(resolve));
    client.player.getPacketSender().sendInterfaceRemoval();
    await ticks(2);
    await scene.ready(client);
    await ticks(3);
    return client;
  };
  const start = async (client) => { await scene.start(client); playing.push(client); seen.set(client, []); await step(); };
  const first = await ready();
  await start(first);
  assert.ok(first.player.getMovementQueue().isMovementBlocked(), "the scene has begun");
  while (first.player.getMovementQueue().isMovementBlocked()) await step();
  const whole = seen.get(first), length = whole.length;
  playing.length = 0;
  for (let i = 0; i < length; i++) waiting.push(await ready());
  for (const client of waiting) await start(client);
  await stop(waiting);
  return { clients: waiting, seen, whole, step };
}

for (const [name, scene] of Object.entries(GLOUPHRIE_SCENES)) {
  test(`${name}: a stop that is called off at any tick leaves it playing as it was`, async (t) => {
    const { clients, seen, whole, step } = await atEveryTick(scene, () => stopCalledOff(t));
    for (let i = 0; i < whole.length; i++) await step();
    for (const [index, client] of clients.entries()) {
      assert.deepEqual(seen.get(client).slice(0, whole.length), whole, `stopped at tick ${clients.length - index}`);
    }
  });

  for (const way of ["stop", "logout"]) test(`${name}: a ${way} at any tick brings the player back free where it began`, async () => {
    const had = new Map();
    const { clients } = await atEveryTick(scene, async (all) => {
      for (const { name: who, player } of all) had.set(who, scene.progress(player));
      if (way === "stop") {
        await Server.gracefulShutdown("test");
        assert.equal(exit.mock.callCount(), 1);
        return;
      }
      for (const { player } of all) player.getSession().getChannel().close();
      for (let i = 0; i < 5 && all.some(({ player }) => player.isRegistered()); i++) await ticks(1);
      await saves().flush();
    });
    const stored = clients.map((client) => saves().load(client.name));
    goOn();
    for (const client of clients) await leave(client.player);
    const back = clients.map((client, index) => connect(client.name, stored[index]).player);
    for (const player of back) player.needsPlacement = false;
    await ticks(3);
    for (const [index, player] of back.entries()) {
      const sender = player.getPacketSender(), tick = `${way} at tick ${clients.length - index}`;
      outOfScene(player, scene.at);
      assert.deepEqual(scene.progress(player), had.get(clients[index].name), tick);
      assert.deepEqual([player.getMovementQueue().isMovementBlocked(), sender.getCameraState().mode, sender.getVarbit(542), sender.getVarbit(6719), sender.getVarbit(12393)],
        [false, "follow", 0, 0, 0], tick);
      scene.saved?.(player);
    }
  });
}
