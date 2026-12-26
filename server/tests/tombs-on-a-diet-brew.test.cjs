// Run after `yarn build`: node --test tests/tombs-on-a-diet-brew.test.cjs
// Tombs of Amascut: On a Diet forbids food but not Saradomin brews (Wiki, Changes 26 August 2022); Guthix rest counts as food
// there, Dehydration still refuses brews, and outside the raid whatever forbids food forbids them.
// Real engine: every plugin loaded, real logins, the raid's own rooms, real clicks on the item's own option.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("tombs-on-a-diet-brew");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");
const { World } = require("../dist/game/World");
const Tombs = require("../plugins/minigames/toa/RaidState.TombsOfAmascut");
const TombsParties = require("../plugins/minigames/toa/Parties.TombsOfAmascut");
const TombsShared = require("../plugins/minigames/toa/Shared.TombsOfAmascut");

const LOBBY = TombsShared.LOBBY_RETURN;
const NO_FOOD = ["You've been prevented from consuming food within the Tombs of Amascut.", "You cannot eat here."];
const NO_POTION = ["You've been prevented from consuming potions within the Tombs of Amascut.", "You cannot use potions here."];
let core;
let I;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(LOBBY.x, LOBBY.y, true);
  PM.emitServerStartup({});
});

const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };

/** A new character at the lobby with 99 Hitpoints; `lines` holds every game message, spam or not. */
async function raider() {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen: () => true, send: () => true, onData() {}, onError() {}, onClose() {}, close() {}, disconnect() {},
  };
  const connection = new ClientConnection(channel);
  const name = `toadiet${next++}`;
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: true, profile: "main",
    passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  player.needsPlacement = false;
  await new Promise(setImmediate); // a new account's character designer and Ironman choice open after the login
  PM.emitCustomEvent("account:skip-onboarding", { player });
  player.moveTo(new core.Location(LOBBY.x, LOBBY.y, LOBBY.z ?? 0));
  ticks(1);
  const lines = [];
  const sendMessage = player.sendMessage.bind(player);
  player.sendMessage = (line) => { lines.push(line); return sendMessage(line); };
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false);
  return { player, connection, lines };
}

/** A raid of one with these invocations on, in the Nexus. */
async function raiding(t, invocations) {
  const client = await raider();
  const lobby = TombsParties.createParty(client.player);
  for (const key of invocations) {
    if (!lobby.settings.isActive(key)) lobby.settings.toggle(key);
    assert.ok(lobby.settings.isActive(key), key);
  }
  const raid = Tombs.begin(client.player);
  assert.ok(raid, "the raid begins");
  raid.enterRoom(client.player, "MAIN_HALL", { leaderOnly: false });
  ticks(8);
  assert.ok(TombsShared.inTombs(client.player.getLocation()), "inside the tombs");
  t.after(() => {
    client.player.getForcedLogoutTimer().start(0);
    client.player.requestLogout();
    ticks(3);
    raid.dispose();
  });
  return { ...client, raid, member: raid.member(client.player) };
}

function op(itemId, option) {
  for (const button of [2, 3, 4, 5, 6, 7]) {
    if (ItemActionPacketListener.resolveInventoryWidgetAction(itemId, button)?.option === option) return button;
  }
  return assert.fail(`the cache gives item ${itemId} no ${option}`);
}

/** Clicks `option` on a fresh `itemId` at 50 hitpoints: what was healed, what is left in the slot, and what was said. */
async function use(client, itemId, option = "Drink") {
  const { player, lines } = client;
  ticks(6); // the last dose's delay is over
  player.setHitpoints(50);
  const inventory = player.getInventory();
  inventory.setItem(0, new core.Item(itemId, 1));
  lines.length = 0;
  await click(client, itemId, option);
  return { healed: player.getHitpoints() - 50, left: held(player), lines: [...lines] };
}

const held = (player) => player.getInventory().getItems()[0]?.getId() ?? -1;

async function click({ connection }, itemId, option = "Drink") {
  await connection.dispatch([{ type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: op(itemId, option), slot: 0, itemId }]);
  connection.processTurnPackets();
}

test("On a Diet: a Saradomin brew is drunk, food and Guthix rest are refused", async (t) => {
  const client = await raiding(t, ["ON_A_DIET"]);
  const eaten = () => client.member.tallies.foodEaten ?? 0;
  const drinks = [[I.SARADOMIN_BREW_4_, I.SARADOMIN_BREW_3_], [I.SARADOMIN_BREW_2_, I.SARADOMIN_BREW_1_], [I.SARADOMIN_BREW_1_, I.VIAL]];
  for (const [full, after] of drinks) {
    const drunk = await use(client, full);
    // 15% of 99, rounded down, and 2.
    assert.deepEqual([drunk.healed, drunk.left], [16, after], `${full} heals and loses its dose`);
    assert.ok(!drunk.lines.some((line) => NO_FOOD.includes(line)), "and nothing is refused");
  }
  assert.equal(eaten(), 3, "each counts as food");
  for (const [itemId, option] of [[I.GUTHIX_REST_4_, "Drink"], [I.SHARK, "Eat"], [I.PRAYER_MIX_2_, "Drink"]]) {
    const refused = await use(client, itemId, option);
    assert.deepEqual([refused.healed, refused.left], [0, itemId], `${itemId} is kept`);
    assert.ok(refused.lines.includes(NO_FOOD[0]), `${itemId}: ${refused.lines}`);
  }
  assert.equal(eaten(), 3);
});

for (const invocations of [["ON_A_DIET"], []]) {
  test(`brews count by the dose, not by the click, ${invocations[0] ?? "with no invocation"}`, async (t) => {
    const client = await raiding(t, invocations);
    const { player, member } = client;
    await use(client, I.SARADOMIN_BREW_4_);
    for (let i = 0; i < 5; i++) await click(client, held(player)); // still busy with the first dose
    assert.deepEqual([held(player), member.tallies.foodEaten], [I.SARADOMIN_BREW_3_, 1], "one dose of six clicks");
    player.getTimers().registers(core.TimerKey.STUN, 20);
    const stunned = await use(client, I.SARADOMIN_BREW_4_);
    assert.deepEqual([stunned.healed, stunned.left, member.tallies.foodEaten], [0, I.SARADOMIN_BREW_4_, 1], "stunned: nothing drunk");
  });
}

test("On a Diet: a refused Guthix rest doesn't count as supplies used, a brew does", async (t) => {
  const client = await raiding(t, ["ON_A_DIET"]);
  const failed = () => client.member.failedTasks.has("You are not prepared");
  for (const [itemId, option] of [[I.GUTHIX_REST_4_, "Drink"], [I.PRAYER_MIX_2_, "Drink"], [I.SHARK, "Eat"]]) {
    assert.equal((await use(client, itemId, option)).left, itemId);
    assert.equal(failed(), false, `${itemId} was kept`);
  }
  await use(client, I.SARADOMIN_BREW_4_);
  assert.equal(failed(), true);
  const without = await raiding(t, []);
  assert.equal((await use(without, I.BEER)).left, I.BEER_GLASS);
  assert.ok(without.member.failedTasks.has("You are not prepared"), "a drink that counts as food is still noted once it is allowed");
  assert.equal(without.member.tallies.foodEaten, 1);
});

test("On a Diet: the phoenix necklace stays blocked", async (t) => {
  const { player, lines } = await raiding(t, ["ON_A_DIET"]);
  player.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(I.PHOENIX_NECKLACE, 1));
  player.setHitpoints(30);
  lines.length = 0;
  player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(20, core.HitMask.RED)]);
  ticks(2);
  assert.equal(player.getHitpoints(), 10, "nothing heals");
  assert.deepEqual(lines, [], "and nothing is said about food");
  assert.equal(player.getEquipment().getItems()[core.Equipment.AMULET_SLOT].getId(), I.PHOENIX_NECKLACE, "and it isn't used up");
});

for (const invocations of [["DEHYDRATION"], ["ON_A_DIET", "DEHYDRATION"]]) {
  test(`${invocations.join(" and ")}: brews and Guthix rest are refused as potions`, async (t) => {
    const client = await raiding(t, invocations);
    for (const itemId of [I.SARADOMIN_BREW_4_, I.SARADOMIN_BREW_1_, I.GUTHIX_REST_4_]) {
      const refused = await use(client, itemId);
      assert.deepEqual([refused.healed, refused.left, refused.lines], [0, itemId, NO_POTION], `${itemId} is kept`);
    }
  });
}

test("wherever else food is forbidden, so are brews", async (t) => {
  const { player, connection, lines } = await raider();
  t.after(() => { player.getForcedLogoutTimer().start(0); player.requestLogout(); ticks(3); });
  // A rule like the Duel Arena's or Clan Wars': no food, potions allowed.
  const emitCanEat = PM.emitCanEat;
  t.mock.method(PM, "emitCanEat", (who, itemId) => (who === player ? false : emitCanEat.call(PM, who, itemId)));
  const refused = await use({ player, connection, lines }, I.SARADOMIN_BREW_4_);
  assert.deepEqual([refused.healed, refused.left, refused.lines], [0, I.SARADOMIN_BREW_4_, [NO_FOOD[1]]]);
});
