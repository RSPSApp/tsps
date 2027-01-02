// Run after `yarn build`: node --test tests/deadman-closed-shops.test.cjs
// On a DeadmanMode:enabled world: Emir's Arena, the Rat Pits' matches and the closed minigames' reward shops refuse a
// Deadman character, and a main character there meets them as on an ordinary world.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { WORLD_ZONE_BOUNDARIES } = require("../dist/game/definition/WorldDefinition");

const LMS = "Last Man Standing is not available on this world.";
const MINIGAME = "This minigame is unavailable on this world.";
const PORTAL = "This portal is unavailable on this world.";
const LINES = [LMS, MINIGAME, PORTAL];
let core;
let next = 9610;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.pluginConfigCache = { "DeadmanMode:enabled": true };
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.emitServerStartup({});
  new (require("../dist/game/definition/loader/impl/ShopDefinitionLoader").ShopDefinitionLoader)().load();
  ShopManager.initialize();
});
after(() => PM.emitServerShutdown({}));

const channel = () => ({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });
/** Whether the dialogue chain holds the text somewhere in its fields. */
function holds(node, text, seen = new Set()) {
  if (typeof node === "string") return node === text;
  if (!node || typeof node !== "object" || seen.has(node)) return false;
  seen.add(node);
  return (node instanceof Map ? [...node.values()] : Object.values(node)).some((v) => holds(v, text, seen));
}
/** A real character of `profile`; `refusals` are the closed lines it was given, `opened` the windows put on its screen. */
function character(t, profile, [x, y] = [3200, 3200]) {
  const player = new Player(new PlayerSession(channel()));
  player.setIndex(next++);
  player.setUsername(`closedshops${next}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(x, y, 0));
  player.setProfile(profile);
  player.setAttribute("deadman:protection-end-online", 0);
  const refusals = [];
  const opened = [];
  const options = [];
  t.mock.method(player, "sendMessage", (text) => { if (LINES.includes(text)) refusals.push(text); return player; });
  const sender = player.getPacketSender();
  t.mock.method(sender, "sendPlayerOption", (slot, text) => { if (text) options.push(text); return sender; });
  // Every window is mounted here: sendSubInterface and sendInterface come through it too.
  const mount = sender.mountSubInterface;
  t.mock.method(sender, "mountSubInterface", function (target, group, ...rest) { opened.push(group); return mount.call(this, target, group, ...rest); });
  const manager = player.getDialogueManager();
  const start = manager.startDialogues;
  t.mock.method(manager, "startDialogues", function (chain, ...rest) {
    const line = LINES.find((text) => holds(chain, text));
    if (line) refusals.push(line);
    return start.call(this, chain, ...rest);
  });
  t.after(() => {
    ShopManager.close(player);
    player.setRegistered(false);
    if (player.getArea()) player.getArea().leave(player, true);
    core.TaskManager.cancelTasks(player);
  });
  return { player, refusals, opened, options };
}
const isUp = (player, group) => player.getPacketSender().isSubInterfaceOpen(group);
/** The NPC's menu option, by its name, with the NPC's own definition. */
function choose(player, npcId, option) {
  const definition = core.NpcDefinition.forId(npcId);
  const clickType = core.CacheDefinitions.getNpc(npcId).actions.indexOf(option) + 1;
  assert.ok(clickType > 0, `${npcId} has ${option}`);
  const npc = core.NPC.create(npcId, player.getLocation().clone());
  const event = { player, npc, definition, npcId, npcIndex: 1, clickType, location: npc.getLocation(), handled: false };
  PM.emitNpcInteraction(event);
  return event.handled;
}
function search(player, locName) {
  const objectId = core.CacheDefinitions.getLocId(locName);
  const definition = core.ObjectDefinition.forId(objectId);
  const location = player.getLocation().clone();
  const event = { player, objectId, clickType: 1, option: definition.getInteractions()[0], handled: false, location, definition,
    object: { getId: () => objectId, getLocation: () => location, getDefinition: () => definition } };
  PM.emitObjectInteraction(event);
  return event.handled;
}

test("the closed minigames' reward shops open for nobody on Deadman, from whatever opens them", (t) => {
  for (const [shop, line] of [[1432, MINIGAME], [1448, MINIGAME], [1449, LMS], [1457, MINIGAME], [1459, MINIGAME], [1464, MINIGAME]]) {
    const dead = character(t, "deadman");
    ShopManager.open(dead.player, shop);
    assert.deepEqual([dead.refusals, dead.opened.length, ShopManager.isOpen(dead.player)], [[line], 0, false], `shop ${shop}`);
    const main = character(t, "main");
    ShopManager.open(main.player, shop);
    assert.deepEqual(main.refusals, [], `shop ${shop}, main character`);
    assert.ok(main.opened.length > 0 || ShopManager.isOpen(main.player) || main.player.getDialogueManager().isActive(), `shop ${shop} opens for a main character`);
  }
});

test("an ordinary shop still opens on Deadman", (t) => {
  const dead = character(t, "deadman");
  const other = require("../data/definitions/shops.json").find((shop) => shop.currency == null || shop.currency === "COINS");
  ShopManager.open(dead.player, other.id);
  assert.deepEqual([dead.refusals, ShopManager.isOpen(dead.player)], [[], true]);
});

test("Lanthus doesn't trade on Deadman but still switches combat XP", (t) => {
  const dead = character(t, "deadman");
  assert.equal(choose(dead.player, 11650, "Trade"), true);
  assert.deepEqual([dead.refusals, dead.opened.length], [[MINIGAME], 0]);
  choose(dead.player, 11650, "Disable-XP");
  assert.deepEqual(dead.refusals, [MINIGAME]);
  assert.ok(core.MultiChatboxPrompt.getPending(dead.player), "his XP question is up");
  const main = character(t, "main");
  choose(main.player, 11650, "Trade");
  assert.deepEqual([main.refusals, main.opened.length > 0], [[], true]);
});

test("the Nightmare Zone rewards chest, the arena's load-out chest and the Clan Cup portal refuse a Deadman character", (t) => {
  for (const [loc, line, name] of [["nzone_lobby_chest", MINIGAME, "nzone_rewards"], ["pvpa_lobby_supplies_chest", MINIGAME, "pvp_arena_stagingarea_supplies"]]) {
    const window = core.CacheDefinitions.getInterfaceId(name);
    const dead = character(t, "deadman");
    assert.deepEqual([search(dead.player, loc), dead.refusals, dead.opened, isUp(dead.player, window)], [true, [line], [], false], loc);
    const main = character(t, "main");
    search(main.player, loc);
    assert.deepEqual([main.refusals, main.opened.filter((group) => group === window), isUp(main.player, window)], [[], [window], true], loc);
  }
  const { player, refusals } = character(t, "deadman");
  const objectId = core.ObjectIdentifiers.CLAN_CUP_PORTAL;
  const definition = core.ObjectDefinition.forId(objectId);
  PM.emitObjectInteraction({ player, objectId, clickType: 1, option: "Use", handled: false, location: player.getLocation(), definition,
    object: { getId: () => objectId, getLocation: () => player.getLocation(), getDefinition: () => definition } });
  assert.deepEqual(refusals, [PORTAL]);
});

test("Justine takes no vouchers on Deadman and the player keeps them", (t) => {
  const Common = require("../plugins/minigames/lms/Common.LastManStanding");
  const { exchangeVouchers } = require("../plugins/minigames/lms/Rewards.LastManStanding");
  const id = Common.objId(Common.data.shop.voucher);
  for (const [profile, kept, refused] of [["deadman", 5, [LMS]], ["main", 0, []]]) {
    const { player, refusals } = character(t, profile);
    player.getInventory().adds(id, 5);
    const slot = player.getInventory().getSlotForItemId?.(id) ?? 0;
    exchangeVouchers({ player, item: player.getInventory().getItems()[slot], itemId: id, slot, definition: { getName: () => "Justine" } });
    assert.deepEqual([player.getInventory().getAmount(id), refusals], [kept, refused], profile);
  }
});

test("Emir's Arena offers a Deadman character no Challenge or Load-outs and signs nobody up", async (t) => {
  const Matchmaking = require("../plugins/minigames/duelarena/Matchmaking.DuelArena");
  WORLD_ZONE_BOUNDARIES.duel.push({ inside: () => true });
  t.after(() => { WORLD_ZONE_BOUNDARIES.duel.pop(); Matchmaking.signedUp.clear(); });
  t.mock.method(core.WorldDefinition, "isMembersWorld", () => true);
  for (const [profile, open] of [["deadman", false], ["main", true]]) {
    const { player, options, refusals } = character(t, profile, [3367, 3265]);
    require("../plugins/minigames/DuelArena.plugin")._test.updateMenu({ player });
    assert.deepEqual(["Challenge", "Load-outs"].map((o) => options.includes(o)), [open, open], profile);
    const connection = new ClientConnection(channel());
    connection.player = player;
    const id = core.CacheDefinitions.getComponentId("pvp_arena_sidepanel:right"); // Find
    await connection.dispatch([{ type: "widget_action", widgetId: id, groupId: id >>> 16, childId: id & 65535, slot: -1, buttonNum: 1 }]);
    connection.processTurnPackets();
    for (let i = 0; i < 3; i++) core.TaskManager.process();
    assert.equal(core.MultiChatboxPrompt.getPending(player) != null, open, `${profile}: Find's groups`);
    assert.deepEqual(refusals, open ? [] : [MINIGAME], profile);
  }
});

test("a main character cannot challenge a Deadman character in Emir's Arena, on a normal or a PvP Arena world", (t) => {
  const { _test: arena } = require("../plugins/minigames/DuelArena.plugin");
  const UnrankedDuel = require("../plugins/minigames/duelarena/UnrankedDuel.DuelArena");
  WORLD_ZONE_BOUNDARIES.duel.push({ inside: () => true });
  t.after(() => {
    WORLD_ZONE_BOUNDARIES.duel.pop();
    UnrankedDuel._test.invites.clear();
    delete PM.pluginConfigCache["DuelArena:pvpArenaWorld"];
  });
  for (const pvpArenaWorld of [false, true]) {
    PM.pluginConfigCache["DuelArena:pvpArenaWorld"] = pvpArenaWorld;
    for (const [profile, open] of [["main", true], ["deadman", false]]) {
      const label = `${profile}, PvP Arena world ${pvpArenaWorld}`;
      UnrankedDuel._test.invites.clear();
      const { player } = character(t, "main", [3367, 3265]);
      const { player: target } = character(t, profile, [3368, 3265]);
      const said = [];
      t.mock.method(player, "sendMessage", (text) => { said.push(text); return player; });
      arena.updateMenu({ player });
      // The click on Challenge, with the walk up to the target already done.
      t.mock.method(player.getMovementQueue(), "walkToEntity", (_, arrived) => arrived());
      const route = { player, target, option: 1, handled: false };
      arena.routeChallenge(route);
      assert.equal(route.handled, true, label);
      const asked = core.MultiChatboxPrompt.getPending(player) != null || UnrankedDuel._test.invites.has(player);
      assert.equal(asked, open, label);
      assert.deepEqual(said, open ? [] : ["That player is currently busy."], label);
    }
  }
});

test("the Rat Pits can be walked into and left on Deadman, but no match is offered or begun", (t) => {
  const Common = require("../plugins/minigames/ratpits/Common.RatPits");
  for (const [profile, open] of [["deadman", false], ["main", true]]) {
    const { player, options, refusals } = character(t, profile, [2650, 9640]);
    const other = character(t, profile, [2651, 9640]);
    AreaManager.process(player);
    assert.equal(options.includes("Challenge"), open, profile);
    PM.emitPlayerOption({ player, target: other.player, option: Common.CHALLENGE_OPTION_SLOT, handled: false });
    assert.deepEqual(refusals, open ? [] : [MINIGAME], profile);
    player.moveTo(new core.Location(2600, 9600, 0));
    AreaManager.process(player);
    assert.notEqual(player.getArea()?.constructor?.name, "RatPitsArea");
  }
});

test("a main character cannot challenge a Deadman character in the Rat Pits, and a Deadman character cannot answer one", (t) => {
  const Challenge = require("../plugins/minigames/ratpits/Challenge.RatPits");
  const Common = require("../plugins/minigames/ratpits/Common.RatPits");
  const QuestRuntime = require("../plugins/quests/QuestRuntime");
  const quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "ratcatchers");
  // Real eligibility: Ratcatchers done and coins in the pack; the follower cat is the Pets plugin's, so a stand-in answers its event.
  const cats = new Set();
  PM.createApi("DeadmanClosedShopsTestCat").onCustomEvent("pets:rat-pits-cat", (request) => { if (cats.has(request.player)) request.cat = { stage: "kitten" }; });
  const eligible = (profile, at) => {
    const f = character(t, profile, at);
    quest.setStage(f.player, quest.completionValue);
    f.player.getInventory().adds(core.ItemIdentifiers.COINS, 1000);
    cats.add(f.player);
    return f;
  };
  const accepted = [];
  const unsubscribe = Challenge.onAccepted((match) => { accepted.push(match.players); return true; });
  t.after(() => { unsubscribe(); Challenge._test.invites.clear(); });
  const prompted = (f) => core.MultiChatboxPrompt.getPending(f.player) != null;

  // The control: two main characters in the pit are offered and can answer a challenge.
  const first = eligible("main", [2650, 9640]);
  const second = eligible("main", [2651, 9640]);
  assert.equal(Challenge.challenge(first.player, second.player), true);
  assert.deepEqual([Challenge._test.invites.size, prompted(second)], [1, true], "a main character is challenged");
  assert.equal(Challenge.acceptInvite(Challenge._test.invites.get(first.player)), true);
  assert.equal(accepted.length, 1, "and the match starts");
  Challenge._test.invites.clear();
  accepted.length = 0;

  // A main character challenges a Deadman character: nothing is sent.
  const main = eligible("main", [2650, 9640]);
  const dead = eligible("deadman", [2651, 9640]);
  assert.equal(Challenge.challenge(main.player, dead.player), false);
  assert.deepEqual([Challenge._test.invites.size, prompted(dead)], [0, false], "no challenge reaches the Deadman character");

  // A request made before the target was closed cannot be accepted either.
  const stale = { challenger: main.player, target: dead.player, pit: Common.playerPit(main.player), strategy: { key: "none" }, cat: { stage: "kitten" }, expiresAt: core.World.getProcessCycle() + 100 };
  Challenge._test.invites.set(main.player, stale);
  assert.equal(Challenge.acceptInvite(stale), false);
  assert.deepEqual([accepted.length, Challenge._test.invites.size], [0, 0], "no match from an invite to a Deadman character");
  // And the Deadman character challenging back is refused as before.
  Challenge._test.invites.set(dead.player, { ...stale, challenger: dead.player, target: main.player });
  assert.equal(Challenge.challenge(main.player, dead.player), false);
  assert.equal(accepted.length, 0);
});