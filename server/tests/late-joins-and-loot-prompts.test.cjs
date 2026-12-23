// Run after `yarn build`: node --test tests/late-joins-and-loot-prompts.test.cjs
// What is true when a player is asked may not be when they answer, or arrive.
// - Royal Titans and the Hueycoatl's private fights: whether there is room is asked again on the way in.
// - Tombs of Amascut: an amount given to the loot chest is of the stack it was asked for, if that is still there.
// - Royal Titans and the Inferno: leaving the world as a reward lands, or as TzKal-Zuk falls, keeps what was won.
// Real engine: every plugin loaded, real logins, logouts and clicks through the connection, and World ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("late-joins-and-loot-prompts");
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
const TombsLoot = require("../plugins/minigames/toa/Loot.TombsOfAmascut");
const Inferno = require("../plugins/minigames/inferno/Run.Inferno");
const { INTERFACE } = require("../plugins/minigames/toa/Shared.TombsOfAmascut");
const Titans = require("../plugins/bosses/royaltitans/Shared.RoyalTitans");
const TitansArea = require("../plugins/bosses/royaltitans/Area.RoyalTitans");

// Assertions compare names, ids, amounts and booleans: printing a player or a fight that differs takes gigabytes.
const TOMBS_LOBBY = { x: 3359, y: 9113, z: 0 };
const TITANS_DOOR = { x: Titans.OUTSIDE_LANDING[0], y: Titans.OUTSIDE_LANDING[1], z: 0 };
const HUEYCOATL_CAMP = { x: 1524, y: 3294, z: 0 };
const HUEYCOATL_FLAG = { id: 55203, x: 1525, y: 3295 };
const LOST_PLACE = "That fight is already full.";
const COINS = 995;
const DEATH_RUNE = 560;
const BLOOD_RUNE = 565;
let core;
let next = 0;

/** Every plugin, in a world where a new account starts on the mainland: these raiders have never logged in before. */
function loadPluginsWithoutTutorialIsland() {
  const WorldDefinition = require("../dist/game/definition/WorldDefinition");
  const read = WorldDefinition.readWorldConfig;
  WorldDefinition.readWorldConfig = (...args) => {
    const world = read(...args) ?? {};
    return { ...world, plugins: { ...(world.plugins ?? {}), TutorialIsland: false } };
  };
  try {
    PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  } finally {
    WorldDefinition.readWorldConfig = read;
  }
}

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  loadPluginsWithoutTutorialIsland();
  core = PM.getCoreApi();
  core.RegionManager.init();
  for (const { x, y } of [TOMBS_LOBBY, TITANS_DOOR, HUEYCOATL_CAMP]) core.RegionManager.loadMapFiles(x, y, true);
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

/** Enters the world on the saved character (a new one the first time), past the password. */
function login(name) {
  assert.ok(!World.getPlayerByName(name), "one copy of a player at a time");
  const save = GameConstants.PLAYER_PERSISTENCE.load(name) ?? null;
  const connection = new ClientConnection(channel());
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: !save, profile: "main",
    passwordHash: "x", save, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  player.needsPlacement = false;
  const lines = [];
  const sendMessage = player.sendMessage.bind(player);
  player.sendMessage = (line) => { lines.push(line); return sendMessage(line); };
  return { name, connection, player, lines };
}

/** Ticks, the players kept at full health: none of these tests is about a fight being lost. */
const ticks = (n) => {
  for (let i = 0; i < n; i++) {
    for (const player of World.getPlayers()) {
      if (player && player.getSkillManager().getCurrentLevel(core.Skill.HITPOINTS) < 99) player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
    }
    World.process();
  }
};
const at = ({ player }) => { const l = player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const place = ({ player }, tile) => { player.moveTo(new core.Location(tile.x, tile.y, tile.z ?? 0)); ticks(1); };

async function logout(client) {
  client.player.getSession().getChannel().close();
  for (let i = 0; i < 20 && World.getPlayerByName(client.name); i++) {
    client.player.getForcedLogoutTimer().start(0);
    World.process();
  }
  assert.ok(!World.getPlayerByName(client.name), "logged out");
  await GameConstants.PLAYER_PERSISTENCE.flush();
}

/** Logs in again: the same name, a new Player. */
async function relog(client) {
  await logout(client);
  const back = login(client.name);
  ticks(8);
  return back;
}

async function clients(size, prefix, tile) {
  const party = Array.from({ length: size }, () => {
    const client = login(`${prefix}${next++}`);
    client.player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
    client.player.setAutoRetaliate(false); // the owner stands in a live fight: it is the test that clicks, not the player that fights back
    place(client, tile);
    return client;
  });
  await new Promise(setImmediate); // a new account's character designer and Ironman choice open after the login
  for (const { player } of party) PM.emitCustomEvent("account:skip-onboarding", { player });
  return party;
}

const npcFor = ({ player }, name) => [...World.getNpcs()].find((npc) => npc
  && npc.getArea?.() === player.getArea() && npc.getCurrentDefinition(player)?.getName?.() === name);

/** The map around the player, as the server has it loaded wherever one stands. */
const loadMap = ({ player }) => core.RegionManager.loadMapFiles(player.getLocation().getX(), player.getLocation().getY(), true);

/** A click on an NPC, as the client sends it: true if there was one to click. */
async function clickNpc(client, name, option) {
  const npc = npcFor(client, name);
  if (!npc) return false;
  loadMap(client);
  const clickType = npc.getCurrentDefinition(client.player).getActions().indexOf(option) + 1;
  assert.ok(clickType > 0, `${name} offers ${option}`);
  assert.equal(client.player.busy(), false, `${client.name} is free to click`);
  await client.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType }]);
  ticks(20);
  return true;
}

/** A click on an object the player's area holds: true if it is there. */
async function clickObject(client, id, { x, y }, option) {
  const { player } = client;
  loadMap(client);
  const tile = new core.Location(x, y, player.getLocation().getZ());
  if (!core.MapObjects.get(id, tile, player.getPrivateArea())) return false;
  const clickType = core.ObjectDefinition.forPlayer(id, player).getInteractions().indexOf(option) + 1;
  assert.ok(clickType > 0, `object ${id} offers ${option}: ${core.ObjectDefinition.forPlayer(id, player).getInteractions()}`);
  assert.equal(player.busy(), false, `${client.name} is free to click`);
  await client.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
  ticks(20);
  return true;
}

/** The chosen option of the question on screen, `wait` ticks on. */
async function answer(client, option, wait = 12) {
  const choice = (core.MultiChatboxPrompt.getPending(client.player)?.options ?? []).indexOf(option) + 1;
  assert.ok(choice > 0, `asked: ${option}`);
  await client.connection.dispatch([{ type: "dialogue_continue", widgetId: core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex: choice }]);
  ticks(wait);
}

const befriend = (owner, others) => others.forEach(({ player }) => owner.player.getRelations().addFriend(player.getLongUsername()));
const together = (owner, others) => others.filter(({ player }) => player.getArea() !== null && player.getArea() === owner.player.getArea()).length;

function endFights(t) {
  t.after(() => {
    for (const player of World.getPlayers()) if (player) { player.getForcedLogoutTimer().start(0); player.requestLogout(); }
    ticks(3);
  });
}

// ---------------------------------------------------------------- Royal Titans

/** Quick-start, or Join with the owner's name, up to the warning's question. */
async function askedAtTheTitans(client, owner = null) {
  loadMap(client);
  const at = Titans.OUTSIDE_LANDING;
  let door = null;
  for (let x = at[0] - 8; x <= at[0] + 8; x++) {
    for (let y = at[1] - 8; y <= at[1] + 8; y++) {
      if (core.MapObjects.get(Titans.ENTRANCE_OBJECT, new core.Location(x, y, 0), null)) door = { x, y };
    }
  }
  await client.connection.dispatch([{ type: "object_option", id: Titans.ENTRANCE_OBJECT, ...door, clickType: owner ? 2 : 3 }]);
  ticks(8);
  if (owner) {
    await client.connection.dispatch([{ type: "dialogue_input", value: owner.name }]);
    ticks(2);
  }
  await client.connection.dispatch([{ type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 }]);
  ticks(2);
}

async function titansFight(t, friends) {
  const [owner, ...others] = await clients(1 + friends, "titans", TITANS_DOOR);
  endFights(t);
  befriend(owner, others);
  await askedAtTheTitans(owner);
  await answer(owner, "Yes.");
  assert.equal(owner.player.getArea()?.getName(), "Royal Titans Arena");
  return { owner, others, titan: (id) => [...World.getNpcs()].find((npc) => npc?.getId() === id && npc.getArea() === owner.player.getArea()) };
}

// On the same tick either may be served first (the players' order of the tick): one place, one of them.
for (const [when, wait] of [["one after the other", 12], ["on the same tick", 0]]) {
  test(`Royal Titans: two friends asked while there was room, answering ${when}: only one has the place`, async (t) => {
    const { owner, others: friends } = await titansFight(t, 2);
    for (const friend of friends) await askedAtTheTitans(friend, owner);
    const stood = friends.map(at);
    await answer(friends[0], "Yes.", wait);
    await answer(friends[1], "Yes.");
    assert.equal(together(owner, friends), 1);
    const late = friends.findIndex((friend) => together(owner, [friend]) === 0);
    if (wait > 0) assert.equal(late, 1);
    assert.deepEqual(at(friends[late]), stood[late], "the other stays outside");
    assert.ok(friends[late].lines.includes(LOST_PLACE));
    assert.equal(friends[late].player.busy(), false);
  });
}

test("Royal Titans: a friend on the way when the owner's fight ends is told why they are not in", async (t) => {
  const { owner, others: [friend] } = await titansFight(t, 1);
  await askedAtTheTitans(friend, owner);
  const stood = at(friend);
  await answer(friend, "Yes.", 1);
  // The owner's fight ends (its instance goes, as with its last member leaving) while the friend is still in the tunnel.
  const arena = owner.player.getArea();
  TitansArea.sessions.delete(arena);
  arena.destroy();
  ticks(20);
  assert.equal(together(owner, [friend]), 0);
  assert.deepEqual(at(friend), stood);
  assert.ok(friend.lines.includes("That player isn't fighting the Royal Titans."), "they hear why");
  assert.equal(friend.player.busy(), false);
});

test("Royal Titans: a fight gone critical since the question is not joined", async (t) => {
  const { owner, others: [friend], titan } = await titansFight(t, 1);
  await askedAtTheTitans(friend, owner);
  titan(Titans.BRANDA_ID).setHitpoints(100);
  await answer(friend, "Yes.");
  assert.equal(together(owner, [friend]), 0);
});

for (const full of [false, true]) test(`Royal Titans: a claim's loot reaches a player who leaves the world before it lands (${full ? "full pack" : "room in the pack"})`, async (t) => {
  const { owner, titan } = await titansFight(t, 0);
  ticks(5);
  const corpses = [Titans.BRANDA_ID, Titans.ELDRIC_ID].map(titan);
  for (const npc of corpses) {
    npc.setAttribute(Titans.DAMAGE_DEALT_ATTRIBUTE, { [owner.name.toLowerCase()]: 600 });
    npc.setAttribute("test", true);
  }
  for (const npc of corpses) {
    const tile = npc.getLocation();
    PM.emitNpcDeath({ killer: owner.player, damagers: [owner.player], npc, npcId: npc.getId(), location: { x: tile.getX(), y: tile.getY(), z: 0 }, remains: null });
  }
  ticks(1);
  const corpse = corpses[0];
  const tile = corpse.getLocation();
  loadMap(owner);
  place(owner, { x: tile.getX() - 1, y: tile.getY() });
  const claimed = [];
  const listen = ({ player, claim }) => { if (claim === true && player.getUsername() === owner.player.getUsername()) claimed.push(player.isRegistered()); };
  PM.createApi("LateJoinsTest").onCustomEvent("npc-drops:roll", listen);
  let started = false;
  const perform = owner.player.performAnimation.bind(owner.player);
  owner.player.performAnimation = (animation, ...rest) => { if (animation?.getId?.() === 2282) started = true; return perform(animation, ...rest); };
  await owner.connection.dispatch([{ type: "npc_option", index: corpse.getIndex(), clickType: corpse.getCurrentDefinition(owner.player).getActions().indexOf("Loot") + 1 }]);
  for (let i = 0; i < 8 && !started; i++) ticks(1);
  assert.ok(started, "the claim is under way");
  if (full) {
    const pack = owner.player.getInventory();
    while (pack.getFreeSlots() > 0) pack.adds(1511, 1);
  }
  assert.equal(claimed.length, 0);
  await logout(owner);
  assert.deepEqual(claimed, [true]);
  if (full) {
    const waiting = owner.player.getAttribute("inventory:window-items") ?? [];
    assert.ok(waiting.length > 0, "what did not fit waits for the next login");
    const floor = World.getItems().filter((item) => item.getOwner?.() === owner.player.getUsername());
    assert.equal(floor.length, 0, "nothing is left on the arena's floor");
  }
  const back = login(owner.name);
  assert.ok(back.player.getInventory().getValidItems().length > 0, "the loot is theirs after the login");
});

// ---------------------------------------------------------------- the Hueycoatl

test("Hueycoatl: a private fight takes no more than its twenty, however many arrive at once", async (t) => {
  const [owner, ...others] = await clients(21, "huey", HUEYCOATL_CAMP);
  endFights(t);
  befriend(owner, others);
  owner.player.getInventory().adds(COINS, 50000);
  const askAtTheFlag = async (client, option, wait) => {
    loadMap(client);
    await client.connection.dispatch([{ type: "object_option", ...HUEYCOATL_FLAG, clickType: 1 }]);
    ticks(3);
    await answer(client, option, wait);
  };
  await askAtTheFlag(owner, "Start a public/friends fight (based on privacy setting).");
  assert.equal(owner.player.getArea()?.getName(), "The Hueycoatl (private)");
  for (const client of others) await askAtTheFlag(client, "Join a public/friends fight.", 1);
  for (const { connection } of others) await connection.dispatch([{ type: "dialogue_input", value: owner.name }]);
  ticks(12);
  assert.equal(together(owner, others), 19);
  const [left] = others.filter((client) => together(owner, [client]) === 0);
  assert.ok(left.lines.includes("That fight is full."));
  assert.equal(left.player.busy(), false);
});

// ---------------------------------------------------------------- Tombs of Amascut

/** The lobby's chest open on two stacks, with an amount asked of the first. */
async function askedAtTheChest(t) {
  const [client] = await clients(1, "chest", TOMBS_LOBBY);
  endFights(t);
  TombsLoot.setLoot(client.player, [{ id: DEATH_RUNE, amount: 100 }, { id: BLOOD_RUNE, amount: 80 }]);
  const niche = { id: 46224, x: 3370, y: 9114 };
  place(client, { x: niche.x, y: niche.y - 1 });
  loadMap(client);
  await client.connection.dispatch([{ type: "object_option", ...niche, clickType: 1 }]);
  ticks(5);
  assert.ok(client.player.getPacketSender().isSubInterfaceOpen(INTERFACE.LOOT), "the chest is open");
  const click = async (childId, slot, opId) => {
    await client.connection.dispatch([{ type: "widget_action", widgetId: (INTERFACE.LOOT << 16) | childId, groupId: INTERFACE.LOOT, childId, buttonNum: opId, opId, slot, itemId: -1 }]);
    ticks(1);
  };
  await click(10, 0, 4);
  const answerAmount = async (amount) => { await client.connection.dispatch([{ type: "dialogue_amount", amount }]); ticks(1); };
  const has = () => [DEATH_RUNE, BLOOD_RUNE].map((id) => client.player.getInventory().getAmount(id));
  const left = () => TombsLoot.lootOf(client.player).map(({ id, amount }) => [id, amount]);
  return { client, click, answerAmount, has, left };
}

test("Tombs loot: an amount is taken from the stack it was asked of", async (t) => {
  const { answerAmount, has, left } = await askedAtTheChest(t);
  await answerAmount(30);
  assert.deepEqual(has(), [30, 0]);
  assert.deepEqual(left(), [[DEATH_RUNE, 70], [BLOOD_RUNE, 80]]);
});

test("Tombs loot: the asked stack taken meanwhile, the next one is left alone", async (t) => {
  const { click, answerAmount, has, left } = await askedAtTheChest(t);
  await click(10, 0, 3);
  await answerAmount(50);
  assert.deepEqual(has(), [100, 0]);
  assert.deepEqual(left(), [[BLOOD_RUNE, 80]]);
});

test("Tombs loot: a chest emptied meanwhile stays empty", async (t) => {
  const { client, click, answerAmount, has } = await askedAtTheChest(t);
  await click(6, -1, 1);
  await answerAmount(50);
  assert.deepEqual(has(), [100, 80]);
  assert.equal(TombsLoot.hasLoot(client.player), false);
});

// ---------------------------------------------------------------- the Inferno

test("Inferno: a connection lost on the tick TzKal-Zuk falls leaves the run won", async (t) => {
  let [client] = await clients(1, "zuk", TOMBS_LOBBY);
  endFights(t);
  client.player.setAttribute(Inferno.ATTR_WAVE, 69);
  client.player.setAttribute("inferno:start-wave", 69);
  Inferno.enter(client.player);
  const session = Inferno.sessionOf(client.player);
  for (let i = 0; i < 60 && !session.zuk?.zuk?.isRegistered(); i++) ticks(1);
  assert.ok(session.zuk.zuk.isRegistered(), "TzKal-Zuk is up");
  session.zuk.zuk.setHitpoints(0);
  assert.equal(session.exitAt, -1);
  client = await relog(client);
  assert.equal(Inferno.completions(client.player), 1);
  assert.equal(client.player.getInventory().getAmount(core.ItemIdentifiers.INFERNAL_CAPE), 1);
  assert.equal(Inferno.sessionOf(client.player) == null, true);
});

test("Inferno: a win with a full pack, the connection gone, keeps the cape and the TokKul for the next login", async (t) => {
  const [client] = await clients(1, "zukfull", TOMBS_LOBBY);
  endFights(t);
  client.player.setAttribute(Inferno.ATTR_WAVE, 69);
  client.player.setAttribute("inferno:start-wave", 69);
  Inferno.enter(client.player);
  const session = Inferno.sessionOf(client.player);
  for (let i = 0; i < 60 && !session.zuk?.zuk?.isRegistered(); i++) ticks(1);
  assert.ok(session.zuk.zuk.isRegistered(), "TzKal-Zuk is up");
  const pack = client.player.getInventory();
  while (pack.getFreeSlots() > 0) pack.adds(1511, 1);
  session.zuk.zuk.setHitpoints(0);
  const old = client.player;
  await logout(client);
  const waiting = (old.getAttribute("inventory:window-items") ?? []).map(({ id, amount }) => [id, amount]);
  assert.ok(waiting.some(([id]) => id === core.ItemIdentifiers.INFERNAL_CAPE), "the cape waits");
  assert.ok(waiting.some(([id]) => id === core.ItemIdentifiers.TOKKUL), "the TokKul waits");
  assert.equal(waiting.filter(([id]) => id === core.ItemIdentifiers.INFERNAL_CAPE).length, 1, "the cape once");
});
