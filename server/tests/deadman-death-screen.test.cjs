// Run after `yarn build`: node --test tests/deadman-death-screen.test.cjs
//
// Permanent Deadman: the Items Kept on Death screen against real deaths, item by item, on a world with
// DeadmanMode:enabled. The screen is opened by its button, and the items go through PlayerDeathTask.dropItems and the
// graves, with every plugin loaded.
//
// Wiki, Deadman Mode#Death: "Upon PvM death outside of instances [...] All unprotected tradeable items drop to the floor
// [...] All unprotected untradeable items go to a gravestone"; "Upon PvP death, all tradeable items and untradeable items
// that can revert to a tradeable form drop to the floor for the killer. Other untradeable items go to a gravestone";
// changelog: "Items with a broken variant will now break upon death".
// Recorded on world 345, "Deadman mode" (rsprox.com, rev 241, 387b0757f46c45e29ae209dbb689dc90@3146): a monster's kill.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("deadman-death-screen");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");
const { PrivateArea } = require("../dist/game/model/areas/impl/PrivateArea");
const Broken = require("../plugins/items/brokenitems/Common.BrokenItems");
const Graves = require("../plugins/world/gravestones/Common.Gravestones");

const LUMBRIDGE = [3222, 3218, 0], FIELDS = [3190, 3270, 0], WARRIORS = [3023, 3626, 0], DEEP = [3100, 3750, 0], CAVES = [3200, 10060, 0];
const OPEN_SCREEN = (387 << 16) | 5, SETTINGS = (4 << 16) | 12, PVP_TOGGLE = 2;
const KEPT = 323, GRAVE = 367, DELETED = 368, LOST = 1991;
const COINS = 995, BLOOD_MONEY = 13307;
let core, I, next = 7300;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.pluginConfigCache = { "DeadmanMode:enabled": true };
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.ObjectDefinition.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function character(t, at, { profile = "deadman", instance = false } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`dmmscreen${next}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(...at));
  player.setProfile(profile);
  if (profile === "deadman") player.setAttribute("deadman:protection-end-online", 0);
  if (instance) {
    const area = new PrivateArea([]);
    player.getPrivateArea = () => area;
  }
  const sender = player.getPacketSender();
  const send = sender.sendInterfaceScript;
  sender.sendInterfaceScript = function (id, args, _varps, _varbits, inventories) {
    if (id === 972) player.screen = { byPlayer: args[3] === 1, items: inventories[584].slots, markers: inventories[468].slots };
    return send.apply(this, arguments);
  };
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  return player;
}

function carry(player, items, { skulled = true } = {}) {
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  player.setAttribute("gravestones:grave", null);
  player.setAttribute("dizanas-quiver", null);
  player.setSkullType(core.SkullType.WHITE_SKULL);
  player.setSkullTimer(skulled ? 5000 : 0);
  items.forEach((item, slot) => player.getInventory().setItem(slot, item.clone()));
}

/** The screen's marker of each item it lists, `byPlayer` with its "killed by a player" toggle on. */
function screen(player, byPlayer) {
  PM.emitInterfaceActionClick({ player, buttonId: OPEN_SCREEN, action: 1, opId: 1, slot: -1, handled: false });
  if (player.screen.byPlayer !== byPlayer) PM.emitInterfaceActionClick({ player, buttonId: SETTINGS, action: PVP_TOGGLE, opId: 1, slot: PVP_TOGGLE, handled: false });
  assert.equal(player.screen.byPlayer, byPlayer);
  player.setInterfaceId(-1);
  return player.screen.items.map(({ itemId }, i) => [itemId, player.screen.markers[i].itemId, player.screen.markers[i].quantity]);
}

/** What a death does with what the player carries: the floor (and what the killer is handed), the grave and its fee, and what stays. */
function die(t, player, killer) {
  const floor = [];
  const drop = t.mock.method(core.ItemOnGroundManager, "registerLocation", (owner, item) => { floor.push([owner, item.getId(), item.getAmount()]); return null; });
  if (killer) {
    killer.getInventory().resetItems();
    player.getCombat().addDamage(killer, 10);
  } else PM.emitCustomEvent("player:death-began", { player, killer: null });
  const kept = PlayerDeathTask.dropItems(player, killer, player.getLocation()).map((item) => item.getId());
  drop.mock.restore();
  if (killer) for (const item of killer.getInventory().getValidItems()) floor.push([killer, item.getId(), item.getAmount()]);
  const query = { player };
  PM.emitCustomEvent("gravestones:state", query);
  return { floor, kept, fee: query.grave?.fee ?? 0, grave: (query.grave?.items ?? []).map(({ id, amount }) => [id, amount]) };
}

/** Every item that breaks, comes apart, turns tradeable or wears down as it is lost, and some of the rest. */
function items() {
  const list = [];
  for (const id of Array.from({ length: 34000 }, (_, i) => i + 1)) {
    const definition = core.ItemDefinition.forId(id);
    const name = definition?.getName?.();
    if (!name || name === "null" || definition.isNoted?.()) continue;
    const item = new core.Item(id, 1);
    const special = Broken.lookup(id) || core.Barrows.isBarrowsItem(id) || PlayerDeathTask.deathComponents(null, null, item).length > 0
      || /^(Ring of wealth ?\(|Bracelet of ethereum|Sara(domin)?'s blessed sword|Bolt pouch|Phoenix necklace)/.test(name);
    if (special || id % 97 === 0) list.push(item);
  }
  return list;
}

/**
 * What the screen gets wrong on an ordinary world as well, so not this mode's: untradeable food, potions and phoenix
 * necklaces, which any death in the Wilderness destroys, and the fee of an unlocked Dizana's quiver, which a monster's
 * kill breaks there too.
 */
function wrongEverywhere(player, item, byPlayer) {
  if (!core.Wilderness.isIn(player) || item.isPlayerTradeable()) return false;
  const name = item.getDefinition().getName();
  return Graves.isSupply(item.getId()) || name === "Phoenix necklace" || (!byPlayer && /Dizana's quiver/.test(name));
}

/**
 * Whether the death did what the marker says. `pvp`: it costs what a player's kill does, so what breaks or comes apart
 * leaves coins and tradeable parts on the floor beside what the grave gets.
 */
function agree(item, row, { floor, grave, kept, fee }, pvp) {
  if (!row || row[1] === KEPT) return kept.length > 0 && grave.length === 0 && floor.length === 0;
  const [, marker, quantity] = row;
  if (kept.length > 0) return false;
  if (marker === GRAVE) return grave.length > 0 && quantity === 1 + fee && (pvp || floor.length === 0);
  if (marker === DELETED) return grave.length === 0 && floor.length === 0;
  if (marker !== LOST) return false;
  // A player's kill destroys the pouches.
  if (pvp) return !grave.some(([id]) => id === item.getId()) && (floor.length > 0 || /pouch$/.test(item.getDefinition().getName()));
  return grave.length === 0 && floor.length === 1 && floor[0][1] === item.getId();
}

const DEATHS = [
  ["a monster's kill at Lumbridge", LUMBRIDGE, false],
  ["a monster's kill at level 14 Wilderness", WARRIORS, false],
  ["a monster's kill in the Revenant Caves", CAVES, false],
  ["a monster's kill in an instance", LUMBRIDGE, false, { instance: true }],
  ["a player's kill in the fields", FIELDS, true],
  ["a player's kill at level 14 Wilderness", WARRIORS, true],
  ["a player's kill at level 29 Wilderness", DEEP, true],
];

for (const [name, at, byPlayer, options] of DEATHS) {
  test(`${name}: the screen says of every item what the death does with it`, (t) => {
    const victim = character(t, at, options);
    const killer = byPlayer ? character(t, at) : null;
    const wrong = [];
    let compared = 0;
    for (const item of items()) {
      if (wrongEverywhere(victim, item, byPlayer)) continue;
      carry(victim, [item]);
      const [row] = screen(victim, byPlayer);
      carry(victim, [item]);
      const death = die(t, victim, killer);
      compared++;
      if (!agree(item, row, death, byPlayer || at === CAVES)) {
        const { floor, grave, kept, fee } = death;
        wrong.push(`${item.getId()} ${item.getDefinition().getName()}: marker ${row?.slice(1)}; floor ${floor.map(([, id]) => id)}, grave ${grave.map(([id]) => id)} for ${fee}, kept ${kept}`);
      }
    }
    assert.ok(compared > 700, `${compared} items`);
    assert.deepEqual(wrong, [], `${wrong.length} of ${compared}`);
  });
}

const ids = (list) => list.map((item) => item.getId()).sort((a, b) => a - b);
const onFloor = (death, owner) => death.floor.filter(([to, id]) => to === owner && id !== I.BONES && id !== BLOOD_MONEY).map(([, id]) => id).sort((a, b) => a - b);
const make = (...list) => list.map((id) => new core.Item(id, 1));

test("the recorded death at level 14 Wilderness: the three best stay, the rest lies on the floor with the shrimps, and there is no grave", (t) => {
  const victim = character(t, WARRIORS);
  const kept = make(I.MITHRIL_SCIMITAR, I.ANTI_DRAGON_SHIELD, I.BRONZE_PLATELEGS);
  const lost = make(I.BRONZE_CHAINBODY, I.BRONZE_FULL_HELM, I.BUCKET, I.LEATHER_BOOTS, I.LEATHER_GLOVES, ...Array(12).fill(I.SHRIMPS));
  carry(victim, [...kept, ...lost], { skulled: false });
  assert.deepEqual(new Set(screen(victim, false).map(([, marker]) => marker)), new Set([LOST]));
  assert.equal(victim.screen.items.length, lost.length, "the kept three are in the top row");
  const death = die(t, victim, null);
  assert.deepEqual(death.kept.sort((a, b) => a - b), ids(kept));
  assert.deepEqual(onFloor(death, victim), ids(lost));
  assert.deepEqual(death.grave, []);
});

test("a monster's kill sends to the grave what an untradeable turns into, with its coins, and floors the tradeable rest", (t) => {
  const victim = character(t, FIELDS);
  const carried = make(I.RING_OF_WEALTH_I_, I.SARADOMINS_BLESSED_SWORD, I.DHAROKS_GREATAXE_50, I.BRACELET_OF_ETHEREUM, I.DHAROKS_HELM, I.RING_OF_WEALTH, I.SHARK);
  carry(victim, carried);
  assert.deepEqual(screen(victim, false).map(([, marker]) => marker), [GRAVE, GRAVE, GRAVE, GRAVE, LOST, LOST, LOST]);
  const death = die(t, victim, null);
  assert.deepEqual(death.grave.sort(([a], [b]) => a - b), [[COINS, 50_000], [I.RING_OF_WEALTH, 1], [I.DHAROKS_GREATAXE_50, 1], [I.SARADOMINS_TEAR, 1], [I.BRACELET_OF_ETHEREUM, 1]].sort(([a], [b]) => a - b));
  assert.deepEqual(onFloor(death, victim), ids(make(I.DHAROKS_HELM, I.RING_OF_WEALTH, I.SHARK)));
});

test("a player's kill outside the Wilderness breaks and reverts as one in it", (t) => {
  const victim = character(t, FIELDS);
  const killer = character(t, FIELDS);
  const carried = make(I.FIRE_CAPE, I.BLACK_MASK_I_, I.DHAROKS_GREATAXE_50, I.TOKKUL, I.SHARK);
  carry(victim, carried);
  assert.deepEqual(screen(victim, true).map(([, marker, quantity]) => [marker, quantity]), [[GRAVE, 1], [LOST, 1], [LOST, 1], [GRAVE, 1], [LOST, 1]]);
  const death = die(t, victim, killer);
  assert.deepEqual(death.grave, [[I.FIRE_CAPE_BROKEN_, 1], [I.TOKKUL, 1]]);
  assert.deepEqual(onFloor(death, killer), ids(make(COINS, I.BLACK_MASK, I.DHAROKS_GREATAXE_0, I.SHARK)));
  assert.deepEqual(onFloor(death, victim), []);
});

test("the ground outside the Wilderness counts as level 1 for a Deadman character alone, and the Wilderness keeps its own", (t) => {
  const level = (player) => [PlayerDeathTask.isPvpDeath(player, character(t, FIELDS)), PlayerDeathTask.deathWildernessLevel(player, true)];
  assert.deepEqual(level(character(t, FIELDS)), [true, 1]);
  assert.deepEqual(level(character(t, WARRIORS)), [true, 14]);
  assert.deepEqual(level(character(t, DEEP)), [true, 29]);
  assert.equal(PlayerDeathTask.isPvpDeath(character(t, FIELDS), null), false, "a monster's kill");
  // Another character on that world has the usual rules.
  const other = character(t, FIELDS, { profile: "main" });
  assert.deepEqual(level(other), [false, 0]);
  carry(other, make(I.DHAROKS_HELM));
  assert.deepEqual(screen(other, false).map(([, marker]) => marker), [GRAVE]);
  assert.deepEqual(die(t, other, null).grave, [[I.DHAROKS_HELM, 1]]);
});
