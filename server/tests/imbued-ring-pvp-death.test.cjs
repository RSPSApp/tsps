// Run after `yarn build`: node --test tests/imbued-ring-pvp-death.test.cjs
// An imbued ring lost to another player (Wiki, Berserker ring (i), revision 15345632, and the other rings' pages): "If not
// protected, dying to another player will cause the imbued ring to lose its imbued status, but the player will be reimbursed
// the Nightmare Zone points, Zeal Tokens or Scroll of imbuing to re-imbue it". Every plugin loaded, players who logged in,
// the imbue, the attack and the pick-up as the client sends them, and real World ticks from the first blow to the respawn.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("imbued-ring-pvp-death");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");

const WILDERNESS = [3100, 3580], REVENANT_CAVES = [3213, 10191];
/** The Nightmare Zone price of a berserker ring (650,000 points) and the Soul Wars one (260 Zeal Tokens). */
const POINTS = 650_000, TOKENS = 260;
let core, I, id, points, tokens;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  id = (name) => core.CacheDefinitions.getObjId(name);
  core.RegionManager.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  points = require("../plugins/minigames/nightmarezone/Common.NightmareZone").points;
  tokens = (player) => require("../plugins/minigames/soulwars/Common.SoulWars").getVarp(player, "zeal_tokens");
});

const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };
const channel = () => ({
  kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true, isOpen() { return this.readyState === 1; },
  send: () => true, onData() {}, onError() {}, onClose() {}, close() { this.readyState = 3; this.connected = false; }, disconnect() { this.close(); },
});

function enter(t, dx = 0, [x, y] = WILDERNESS) {
  const name = `imbued${next++}`;
  const connection = new ClientConnection(channel());
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: true, profile: "main",
    passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  t.after(() => { World.getPlayers().remove(player); core.TaskManager.cancelTasks(player); });
  PM.emitCustomEvent("account:skip-onboarding", { player });
  player.setAttribute("tutorial-island:progress", 1000);
  player.setAttribute("gravestones:met-death", true);
  for (const skill of ["ATTACK", "STRENGTH", "HITPOINTS"]) player.getSkillManager().setMaxLevels(core.Skill[skill], 99, false).setCurrentLevels(core.Skill[skill], 99, false);
  core.RegionManager.loadMapFiles(x, y, true);
  player.moveTo(new core.Location(x + dx, y, 0));
  player.needsPlacement = false;
  player.setAutoRetaliate(false);
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  return { connection, player, inventory: player.getInventory() };
}

/** The three more valuable items an unskulled player keeps, so that the ring is lost. */
const KEPT = () => [I.ABYSSAL_WHIP, I.ABYSSAL_WHIP, I.ABYSSAL_WHIP];

/** Another player attacks `victim` once a tick from a click until they die, and picks up what is theirs there. */
async function killedByPlayer(t, victim, killer = enter(t, 1)) {
  const at = victim.player.getLocation().clone();
  victim.player.setHitpoints(1);
  await killer.connection.dispatch([{ type: "player_option", index: victim.player.getIndex(), option: 1 }]);
  for (let tick = 0; tick < 200 && !victim.player.isDyingReturn(); tick++) ticks(1);
  assert.ok(victim.player.isDyingReturn(), "killed");
  for (let tick = 0; tick < 20 && victim.player.isDyingReturn(); tick++) ticks(1);
  assert.ok(!victim.player.isDyingReturn() && victim.player.getHitpoints() > 1, "respawned");
  return { killer, at };
}

async function pickUp({ killer, at }, itemId) {
  await killer.connection.dispatch([{ type: "ground_item_action", itemId, x: at.getX(), y: at.getY(), option: "Take", optionIndex: 3 }]);
  ticks(6);
  return killer.inventory.getAmount(itemId);
}

/** Whose the plain rings on the ground at `at` are. */
const ringOwnersAt = (at) => [...World.getItems().values()]
  .filter((ground) => ground?.getItem().getId() === I.BERSERKER_RING && ground.getPosition().equals(at)).map((ground) => ground.getOwner());

const graved = (player) => (player.getAttribute("gravestones:grave")?.items ?? []).map((item) => item.id);

test("a ring imbued with the scroll: the killer takes the plain ring and the victim has the scroll again", async (t) => {
  const victim = enter(t);
  [I.SCROLL_OF_IMBUING, I.BERSERKER_RING, ...KEPT()].forEach((item, slot) => victim.inventory.setItem(slot, new core.Item(item, 1)));
  await victim.connection.dispatch([{ type: "inventory_use_on", slot: 0, itemId: I.SCROLL_OF_IMBUING, target: { kind: "inventory", slot: 1, itemId: I.BERSERKER_RING } }]);
  ticks(1);
  const imbued = id("pvpa_berzerker_ring");
  assert.deepEqual([victim.inventory.getAmount(imbued), victim.inventory.getAmount(I.SCROLL_OF_IMBUING)], [1, 0], "imbued");
  const death = await killedByPlayer(t, victim);
  assert.deepEqual([victim.inventory.getAmount(I.ABYSSAL_WHIP), victim.inventory.getAmount(I.SCROLL_OF_IMBUING), victim.inventory.getAmount(imbued)], [3, 1, 0]);
  assert.deepEqual(graved(victim.player), []);
  assert.equal(await pickUp(death, I.BERSERKER_RING), 1);
});

test("a worn ring imbued at the Nightmare Zone or Soul Wars: the killer takes the plain ring, the victim has the points or tokens again", async (t) => {
  for (const [form, paid] of [["nzone_berzerker_ring", [POINTS, 0]], ["sw_berzerker_ring", [0, TOKENS]]]) {
    const victim = enter(t);
    KEPT().forEach((item, slot) => victim.inventory.setItem(slot, new core.Item(item, 1)));
    const ring = new core.Item(id(form), 1);
    // As the Nightmare Zone's shop says when it has imbued it.
    if (form.startsWith("nzone")) PM.emitCustomEvent("nightmare-zone:imbued", { player: victim.player, baseItemId: I.BERSERKER_RING, imbuedItemId: id(form), item: ring });
    victim.player.getEquipment().setItem(core.Equipment.RING_SLOT, ring);
    const before = [points(victim.player), tokens(victim.player)];
    const death = await killedByPlayer(t, victim);
    assert.deepEqual([points(victim.player) - before[0], tokens(victim.player) - before[1]], paid, form);
    assert.deepEqual([victim.inventory.getAmount(I.SCROLL_OF_IMBUING), victim.player.getEquipment().getAmount(id(form)), graved(victim.player)], [0, 0, []], form);
    assert.equal(await pickUp(death, I.BERSERKER_RING), 1, form);
    const [taken] = death.killer.inventory.getValidItems();
    assert.equal(taken.getMetaValue("scroll-of-imbuing:nmz-imbued"), undefined, "no mark that would pay the killer");
  }
});

test("a ring of suffering (ri) loses its imbue but not its charges, and goes to the victim's grave: charged, it is untradeable", async (t) => {
  const victim = enter(t);
  KEPT().forEach((item, slot) => victim.inventory.setItem(slot, new core.Item(item, 1)));
  const [uncharged, charged] = [id("sw_zenyte_ring_enchanted"), I.RING_OF_SUFFERING_R_];
  victim.inventory.setItem(3, new core.Item(uncharged, 1));
  victim.inventory.setItem(4, new core.Item(I.RING_OF_RECOIL, 1));
  await victim.connection.dispatch([{ type: "inventory_use_on", slot: 4, itemId: I.RING_OF_RECOIL, target: { kind: "inventory", slot: 3, itemId: uncharged } }]);
  ticks(2);
  assert.equal(core.CacheDefinitions.getItem(victim.inventory.getItems()[3].getId()).name, "Ring of suffering (ri)");
  const meta = JSON.stringify(victim.inventory.getItems()[3].getMeta());
  const before = tokens(victim.player);
  const death = await killedByPlayer(t, victim);
  assert.ok(tokens(victim.player) > before, "its Zeal Tokens are back");
  const grave = victim.player.getAttribute("gravestones:grave").items;
  assert.deepEqual(grave.map((item) => [item.id, JSON.stringify(item.meta)]), [[charged, meta]]);
  assert.equal(await pickUp(death, charged), 0);
});

test("a skulled victim's two rings: both plain ones are the killer's, and both imbues are paid back", async (t) => {
  const victim = enter(t);
  const scroll = id("pvpa_berzerker_ring"), soulWars = id("sw_warrior_ring");
  victim.inventory.setItem(0, new core.Item(scroll, 1));
  victim.inventory.setItem(1, new core.Item(soulWars, 1));
  victim.player.setSkullType(core.SkullType.WHITE_SKULL);
  victim.player.setSkullTimer(2000);
  assert.ok(victim.player.isSkulled(), "skulled");
  const before = tokens(victim.player);
  const death = await killedByPlayer(t, victim);
  assert.deepEqual([victim.inventory.getAmount(I.SCROLL_OF_IMBUING), tokens(victim.player) - before, graved(victim.player)], [1, TOKENS, []]);
  assert.deepEqual([await pickUp(death, I.BERSERKER_RING), await pickUp(death, I.WARRIOR_RING)], [1, 1]);
});

test("a killer with loot keys on has the plain ring in the key; an Ironman's kill leaves it to the victim", async (t) => {
  const LootKeys = require("../plugins/items/LootKeys.plugin");
  for (const mode of [null, "ironman"]) {
    const victim = enter(t), killer = enter(t, 1);
    [...KEPT(), id("pvpa_berzerker_ring")].forEach((item, slot) => victim.inventory.setItem(slot, new core.Item(item, 1)));
    LootKeys.setLootKeysEnabled(killer.player, true);
    if (mode) killer.player.setAttribute("ironman:mode", mode);
    const death = await killedByPlayer(t, victim, killer);
    const key = killer.inventory.getValidItems().find((item) => LootKeys.isLootKey(item));
    const inKey = key ? LootKeys.keyItems(key).map((item) => item.id) : [];
    const owners = ringOwnersAt(death.at);
    if (mode) assert.deepEqual([inKey, owners], [[], [victim.player.getUsername()]], "Ironman");
    else assert.deepEqual([inKey, owners], [[I.BERSERKER_RING], []], "main account");
    assert.equal(victim.inventory.getAmount(I.SCROLL_OF_IMBUING), 1);
  }
});

test("a protected ring, a monster's kill outside the Revenant Caves and a ring nobody can be paid back for stay imbued", async (t) => {
  const scroll = id("pvpa_berzerker_ring");
  const kept = enter(t);
  kept.inventory.setItem(0, new core.Item(scroll, 1));
  await killedByPlayer(t, kept);
  assert.deepEqual([kept.inventory.getAmount(scroll), kept.inventory.getAmount(I.SCROLL_OF_IMBUING)], [1, 0], "one of the three kept");

  const monster = enter(t);
  [...KEPT(), scroll].forEach((item, slot) => monster.inventory.setItem(slot, new core.Item(item, 1)));
  monster.player.setHitpoints(0);
  for (let tick = 0; tick < 20 && (tick < 2 || monster.player.isDyingReturn()); tick++) ticks(1);
  assert.deepEqual([graved(monster.player), monster.inventory.getAmount(I.SCROLL_OF_IMBUING)], [[scroll], 0], "in the grave as it was");

  // "Dying to a revenant in the caves ... will be considered a player-versus-player death" (Wiki, Revenant Caves).
  const caves = enter(t, 0, REVENANT_CAVES);
  const at = caves.player.getLocation().clone();
  [...KEPT(), scroll].forEach((item, slot) => caves.inventory.setItem(slot, new core.Item(item, 1)));
  caves.player.setHitpoints(0);
  for (let tick = 0; tick < 20 && (tick < 2 || caves.player.isDyingReturn()); tick++) ticks(1);
  assert.deepEqual([graved(caves.player), caves.inventory.getAmount(I.SCROLL_OF_IMBUING), ringOwnersAt(at)], [[], 1, [caves.player.getUsername()]], "the caves");

  const unmarked = enter(t);
  const zone = id("nzone_berzerker_ring");
  [...KEPT(), zone].forEach((item, slot) => unmarked.inventory.setItem(slot, new core.Item(item, 1)));
  const before = points(unmarked.player);
  await killedByPlayer(t, unmarked);
  assert.deepEqual([graved(unmarked.player), points(unmarked.player) - before], [[zone], 0], "no mark: Uncharge pays nothing for it either");
});

test("the Items Kept on Death screen shows what the death does, for every imbued ring", () => {
  const { imbued } = require("../plugins/items/ScrollOfImbuing.plugin")._test;
  let seen = 0;
  for (const [base, form] of imbued()) {
    const query = { item: new core.Item(form, 1), wildernessLevel: 10, lost: false };
    PM.emitCustomEvent("items:lost-to-pvp-killer", query);
    assert.equal(query.lost, base !== I.RING_OF_SUFFERING_R_, core.CacheDefinitions.getItem(form).name);
    assert.equal(query.item.getId(), form, "asking changes nothing");
    seen++;
  }
  assert.equal(seen, 10);
});
