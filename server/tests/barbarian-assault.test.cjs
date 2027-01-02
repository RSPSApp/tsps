// Run after `yarn build`: node --test tests/barbarian-assault.test.cjs
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PlayerStatus } = require("../dist/game/model/PlayerStatus");
const { Trading, TradeState } = require("../dist/game/content/Trading");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Inventory } = require("../dist/game/model/container/impl/Inventory");
const { Equipment } = require("../dist/game/model/container/impl/Equipment");
const { Item } = require("../dist/game/model/Item");
const { UpdateFlag } = require("../dist/game/model/UpdateFlag");
const { EquipPacketListener } = require("../dist/net/packet/impl/EquipPacketListener");
const { BonusManager } = require("../dist/game/model/equipment/BonusManager");

const core = PluginManager.getCoreApi();
const data = require("../plugins/minigames/barbarianassault/Data.BarbarianAssault");
const Items = require("../plugins/minigames/barbarianassault/Items.BarbarianAssault");
const Match = require("../plugins/minigames/barbarianassault/Match.BarbarianAssault");
const Shop = require("../plugins/minigames/barbarianassault/Shop.BarbarianAssault");
const Points = require("../plugins/minigames/barbarianassault/Points.BarbarianAssault");
const Gambles = require("../plugins/minigames/barbarianassault/Gambles.BarbarianAssault");
const BarbarianAssault = require("../plugins/minigames/BarbarianAssault.plugin");

const { Ammunition } = require("../dist/game/content/combat/ranged/RangedData");
const { RangedWeapon } = require("../dist/game/content/combat/ranged/RangedData");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");

const SHORTBOW = 841;
const BRONZE_SWORD = 1277;
const BRONZE_ARROW = 882;
const SURFACE = data.SURFACE_RETURN;

let registeredAmmoHandler = null;
let nextIndex = 1;

function createPlayer(name) {
  const attributes = new Map();
  const messages = [];
  let status = PlayerStatus.NONE;
  let interfaceId = -1;
  const sender = new Proxy({}, {
    get: (_target, key) => {
      if (key === "sendInterfaceRemoval") {
        return () => {
          status = PlayerStatus.NONE;
          interfaceId = -1;
          return sender;
        };
      }
      return () => sender;
    },
  });
  const player = {
    messages,
    getUsername: () => name, getDisplayName: () => name,
    getIndex: () => player.index,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    sendMessage: (message) => messages.push(message),
    getPacketSender: () => sender,
    getSession: () => ({ sendClientPacket: () => true }),
    getFrameUpdater: () => ({ clear() {} }),
    getStatus: () => status,
    setStatus: (next) => { status = next; },
    getInterfaceId: () => interfaceId,
    setInterfaceId: (next) => { interfaceId = next; },
    isPlayerBot: () => false,
    getHitpoints: () => player.hitpoints,
    setHitpoints: (hp) => { player.hitpoints = hp; },
    heal: (amount) => { player.hitpoints = Math.min(99, player.hitpoints + amount); },
    setPoisonDamage: () => {},
    setRunEnergy: () => {},
    getRunEnergy: () => 100,
    getLocation: () => player.location,
    getArea: () => player.area,
    setArea: (area) => { player.area = area; },
    moveTo: (location) => { player.location = location; },
    isPlayer: () => true,
    getAsPlayer: () => player,
    isSpecialActivated: () => false,
    getCombat: () => player.combat,
    getEquipment: () => player.equipment,
    getWeapon: () => undefined,
    getUpdateFlag: () => player.updateFlag,
    getNpcTransformationId: () => -1,
    onEquipmentChanged() {},
    setSpecialActivated() {},
    getFightType: () => ({ getStyle: () => 0 }),
    getSkillManager: () => ({
      getMaxLevel: () => 99,
      getCombatLevel: () => 126,
      stopSkillable() {},
    }),
    hitpoints: 99,
    area: null,
    index: nextIndex++,
  };
  player.location = new core.Location(1889, 5458, 0);
  player.inventory = new Inventory(player);
  player.inventory.resetItems();
  player.getInventory = () => player.inventory;
  player.equipment = new Equipment(player);
  player.equipment.resetItems();
  player.updateFlag = new UpdateFlag();
  player.combat = {
    ammunition: null,
    rangedWeapon: null,
    getAmmunition() { return this.ammunition; },
    setAmmunition(ammunition) { this.ammunition = ammunition; },
    getRangedWeapon() { return this.rangedWeapon; },
    setRangedWeapon(weapon) { this.rangedWeapon = weapon; },
    getCastSpell() { return null; },
    getAutocastSpell() { return null; },
    getSelectedSpell() { return null; },
    getHitQueue: () => ({ addPendingDamage() {} }),
    reset() {},
  };
  player.trading = new Trading(player);
  player.getTrading = () => player.trading;
  return player;
}

/** Puts `itemId` on the player and wields/wears it through the real equip listener. */
function equipFromInventory(player, itemId, amount = 1) {
  if (!player.getInventory().contains(itemId)) player.getInventory().adds(itemId, amount);
  const slot = player.getInventory().getSlotForItemId(itemId);
  EquipPacketListener.equip(player, itemId, slot, Inventory.INTERFACE_ID);
  return player.getEquipment().get(Equipment.AMMUNITION_SLOT).getId() === itemId
    || player.getEquipment().get(Equipment.WEAPON_SLOT).getId() === itemId;
}

const api = {
  core,
  persistAttribute() {},
  registerShopCurrency() {},
  registerDefinitionSource() {},
  sendMultiChatboxPrompt() {},
  registerNpcCombatMethodProvider() {},
  registerRangedAmmoHandler(handler) {
    registeredAmmoHandler = handler;
  },
  onCustomEvent() {},
  emitCustomEvent() {},
  onServerStartup(handler) {
    startupHooks.push(handler);
  },
};
const startupHooks = [];

function createMatch(roles) {
  const team = roles.map((role, index) => [createPlayer(`player${index}`), role]);
  const match = new Match.BarbarianAssaultMatch(api, team, () => {});
  for (const [player] of team) player.area = match.area;
  return { match, players: team.map(([player]) => player) };
}

function offer(player, itemId, amount) {
  const inventory = player.getInventory();
  const slot = inventory.getSlotForItemId(itemId);
  player.getTrading().handleItem(itemId, amount, slot, inventory, player.getTrading().getContainer());
}

before(async () => {
  await CachePipeline.initialize(process.cwd());
  // The engine side of wielding (weapon tab, bonuses) is not under test here.
  core.WeaponInterfaceManager.assign = () => {};
  BonusManager.update = () => {};
  BarbarianAssault.register(api);
  // Core dispatches to the plugin handlers it registered; this suite installs only BA's.
  PluginManager.checkRangedAmmo = (player, amountRequired, silent) =>
    registeredAmmoHandler.checkAmmo(player, amountRequired, silent);
  PluginManager.decrementRangedAmmo = (player, pos, amount, delayTicks) =>
    registeredAmmoHandler.decrementAmmo(player, pos, amount, delayTicks);
});

test("at startup Barbarian Assault tells the Grouping plugin a team takes 5 players", (t) => {
  const announced = [];
  const original = api.emitCustomEvent;
  api.emitCustomEvent = (name, payload) => announced.push([name, payload]);
  t.after(() => { api.emitCustomEvent = original; });
  assert.equal(startupHooks.length, 1);
  startupHooks[0]({ timestamp: Date.now() });
  assert.deepEqual(announced, [["grouping:activity", { name: "Barbarian Assault", maxSize: data.TEAM_SIZE }]]);
});

test("the lobby forms one team at a time: queued group-mates start together, in joining order", (t) => {
  const { Lobby } = BarbarianAssault._test;
  const { ATTACKER, COLLECTOR, DEFENDER, HEALER } = data.ROLE;
  const roles = [ATTACKER, COLLECTOR, DEFENDER, HEALER, ATTACKER];
  const visitor = (name) => Object.assign(createPlayer(name), { location: new core.Location(2534, 3570, 0) });
  const team = roles.map((_role, index) => visitor(`lobby${index}`));
  t.after(() => {
    Lobby.cancelCountdown();
    for (const player of team) Lobby.leave(player);
  });
  team.forEach((player, index) => assert.equal(Lobby.join(player, roles[index]), true));
  assert.ok(Lobby.queue.length === data.TEAM_SIZE && team.every((player, index) => Lobby.queue[index].player === player));
  assert.ok(data.ROLES.every((role) => !Lobby.canAdd(role)), "a full team takes nobody else");
  const groupMate = visitor("lobby-mate");
  assert.equal(Lobby.join(groupMate, HEALER), false, "a sixth player waits for the next team");
  assert.ok(!Lobby.inQueue(groupMate), "so the starting team is the whole queue: no pick can split a group");
});

test("the reward shop stock comes from the plugin source, not shops.json", () => {
  const shops = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/definitions/shops.json"), "utf8"));
  const generated = shops.find((shop) => shop.id === Shop.SHOP_ID);
  assert.ok(generated, "the generated shop row still exists");
  assert.deepEqual(generated.originalStock, [], "the generated row keeps its canonical empty stock");

  const source = Shop.shopSource();
  assert.equal(source.length, 1);
  const [shop] = source;
  assert.equal(shop.id, Shop.SHOP_ID);
  assert.equal(shop.currency, "HONOUR POINTS");
  assert.equal(shop.originalStock.length, data.SHOP_STOCK.length);
  for (const expected of data.SHOP_STOCK) {
    const entry = shop.originalStock.find((item) => item.id === expected.id);
    assert.ok(entry, `plugin source stocks ${expected.id}`);
    assert.equal(entry.price, expected.price);
    assert.equal(entry.amount, 100);
  }
});

test("shop purchases cannot leave a second balance for high gambles", () => {
  const player = createPlayer("shop-spender");
  Points.setQueenKilled(player, true);
  for (const role of data.ROLES) Points.award(player, role, 500);
  player.setAttribute("barbarian-assault:honour", 2000); // A pre-fix save's duplicated total.
  assert.equal(Points.roleCurrency.remove(player, 375), true);
  assert.deepEqual(data.ROLES.map((role) => Points.points(player, role)), [125, 125, 125, 125]);
  assert.equal(Gambles.gamble(player, "high", undefined, () => 0).reason, "points");
  assert.equal(Points.roleCurrency.remove(player, 125), true);
  assert.equal(Points.honourOf(player), 0);
  assert.equal(Gambles.gamble(player, "high", undefined, () => 0).allowed, false);
});

test("upgrading a role tells the league the level and the lowest of the four", (t) => {
  const player = createPlayer("role-lowest");
  const announced = [];
  const original = api.emitCustomEvent;
  api.emitCustomEvent = (name, payload) => announced.push([name, payload]);
  t.after(() => { api.emitCustomEvent = original; });
  for (const role of data.ROLES) Points.setLevel(player, role, 5);
  Points.setLevel(player, data.ROLE.HEALER, 4);
  Points.award(player, data.ROLE.HEALER, 2000);
  Points.setQueenKilled(player, true);
  assert.equal(Points.upgradeRole(player, data.ROLE.HEALER), true);
  const levelled = announced.filter(([name]) => name === "barbarian-assault:role-levelled").map(([, payload]) => payload);
  assert.deepEqual(levelled.map(({ level, lowest }) => [level, lowest]), [[5, 5]], "the last role to 5 makes the lowest 5");
  Points.setLevel(player, data.ROLE.HEALER, 3);
  Points.award(player, data.ROLE.HEALER, 2000);
  Points.upgradeRole(player, data.ROLE.HEALER);
  assert.equal(announced.filter(([name]) => name === "barbarian-assault:role-levelled").at(-1)[1].lowest, 4, "one role behind keeps the lowest there");
});

test("role upgrades and gambles spend the same role balance", () => {
  const player = createPlayer("role-spender");
  Points.setQueenKilled(player, true);
  Points.award(player, data.ROLE.ATTACKER, 700);
  assert.equal(Points.upgradeRole(player, data.ROLE.ATTACKER), true);
  assert.equal(Points.honourOf(player), 500);
  assert.equal(Gambles.gamble(player, "high", undefined, () => 1).allowed, true);
  assert.equal(Points.points(player, data.ROLE.ATTACKER), 0);
  assert.equal(Points.upgradeRole(player, data.ROLE.ATTACKER), false);
});

test("gambling debits only the chosen role and cannot spend it twice", () => {
  const player = createPlayer("gambler");
  Points.setQueenKilled(player, true);
  for (const role of data.ROLES) Points.award(player, role, 500);
  assert.equal(Gambles.gamble(player, "high", data.ROLE.HEALER, () => 1).allowed, true);
  assert.deepEqual(data.ROLES.map((role) => Points.points(player, role)), [500, 500, 500, 0]);
  assert.equal(Gambles.gamble(player, "high", data.ROLE.HEALER, () => 0).reason, "points");
  assert.equal(player.getAttribute("barbarian-assault:high-gambles"), 1);
  assert.equal(Points.roleCurrency.remove(player, 100), false);
});

test("a high gamble cannot combine points from different roles or use a legacy-only save", () => {
  const player = createPlayer("split-points");
  Points.setQueenKilled(player, true);
  player.setAttribute("barbarian-assault:honour", 2000);
  assert.equal(Gambles.gamble(player, "high", undefined, () => 0).allowed, false);
  Points.award(player, data.ROLE.ATTACKER, 300);
  Points.award(player, data.ROLE.HEALER, 300);
  assert.equal(Gambles.gamble(player, "high", undefined, () => 0).reason, "points");
  assert.equal(Points.honourOf(player), 600);
  assert.equal(player.getAttribute("barbarian-assault:high-gambles"), undefined);
});

test("legacy honour events credit one capped role balance, not a second wallet", () => {
  const player = createPlayer("honour-event");
  Points._test.addLegacyHonour({ player, points: 500 });
  assert.equal(Points.points(player, data.ROLE.ATTACKER), 500);
  Points.award(player, data.ROLE.HEALER, 4990);
  Points._test.addLegacyHonour({ player, points: 20 });
  assert.equal(Points.points(player, data.ROLE.HEALER), 5000);
  assert.equal(Points.honourOf(player), 5500);
});

test("a Queen victory records the kill and pays the role bonus only once", () => {
  const handlers = new Map();
  Points.attach({ ...api, onCustomEvent: (name, handler) => handlers.set(name, handler) });
  const previous = api.emitCustomEvent;
  api.emitCustomEvent = (name, event) => handlers.get(name)?.(event);
  try {
    const { match, players: [player] } = createMatch([data.ROLE.HEALER]);
    match.wave = 10;
    match.queenSpawned = true;
    match.queenDied();
    assert.equal(Points.queenKills(player), 1);
    assert.equal(Points.points(player, data.ROLE.HEALER), 80);
    assert.equal(Points.honourOf(player), 95, "80 in the played role and 5 in each other role");
  } finally {
    api.emitCustomEvent = previous;
    Points.attach(api);
  }
});

test("the plugin registers its reward shop as a shops definition source", () => {
  const sources = [];
  Shop.attach({
    registerDefinitionSource: (type, source) => sources.push({ type, source }),
    onCustomEvent() {},
  });
  assert.equal(sources.length, 1);
  assert.equal(sources[0].type, "shops");
  assert.equal(sources[0].source.name, "barbarian-assault");
  assert.equal(sources[0].source.load()[0].originalStock.length, data.SHOP_STOCK.length);
});

test("a match refuses teammate trades and arena runes cannot leave the match", () => {
  const { match, players } = createMatch([data.ROLE.ATTACKER, data.ROLE.COLLECTOR]);
  const [attacker, collector] = players;

  // A player's own runes are a separate, untagged stack.
  attacker.getInventory().adds(554, 500);
  Items.give(attacker, 554, 500);
  const runes = attacker.getInventory().getItems().filter((item) => item.getId() === 554)
    .find((item) => item.isUntradeable());
  assert.equal(runes.getAmount(), 500);
  assert.equal(runes.isUntradeable(), true, "arena supplies carry the untradeable meta");
  assert.equal(runes.getMetaValue(Items.ARENA_ITEM_META), true);
  assert.equal(Items.isTracked(attacker, 554), true);

  // The match area refuses the request before any trade state changes.
  attacker.getTrading().requestTrade(collector);
  assert.ok(!attacker.getTrading().getInteract(), "the request was refused before state changed");
  assert.ok(attacker.messages.includes("You cannot trade here."));

  // Even a trade opened outside the area cannot offer the arena copies.
  const outsider = createPlayer("outsider");
  Items.give(attacker, 555, 500);
  attacker.area = null;
  outsider.area = null;
  attacker.getTrading().requestTrade(outsider);
  outsider.getTrading().requestTrade(attacker);
  assert.equal(attacker.getTrading().getState(), TradeState.TRADE_SCREEN, "the trade window opened");
  offer(attacker, 555, 500);
  assert.equal(attacker.getInventory().getAmount(555), 500, "the untradeable runes stay put");
  assert.ok(attacker.messages.includes("You cannot trade that item."));

  Items.clear(attacker);
  assert.equal(attacker.getInventory().getAmount(554), 500, "cleanup leaves the player's own runes");
  assert.equal(attacker.getInventory().getAmount(555), 0, "cleanup removes every arena rune stack");

  Items.give(attacker, 556, 500);
  Items.stripRoleItems(attacker);
  assert.equal(attacker.getInventory().getAmount(554), 500, "reconnect cleanup leaves the player's own runes");
  assert.equal(attacker.getInventory().getAmount(556), 0, "reconnect cleanup removes arena runes");

  attacker.getTrading().closeTrade();
  match.finish(false);
});

test("the Queen egg chain passes each egg to the next role and fires an omega shot", () => {
  const { match, players } = createMatch([
    data.ROLE.ATTACKER,
    data.ROLE.COLLECTOR,
    data.ROLE.DEFENDER,
    data.ROLE.HEALER,
  ]);
  const [attacker, collector, defender, healer] = players;
  match.wave = 10;

  Items.give(collector, data.ITEM.YELLOW_EGG, 1);
  assert.equal(match.handleItemOnPlayer(collector, healer, data.ITEM.YELLOW_EGG), true);
  assert.equal(collector.getInventory().getAmount(data.ITEM.YELLOW_EGG), 0);
  assert.equal(healer.getInventory().getAmount(data.ITEM.YELLOW_EGG), 1);
  assert.equal(Items.isTracked(collector, data.ITEM.YELLOW_EGG), false);
  assert.equal(Items.isTracked(healer, data.ITEM.YELLOW_EGG), true);
  // Cleanup follows the holder, not the collector who first picked the egg up.
  Items.clear(collector);
  assert.equal(healer.getInventory().getAmount(data.ITEM.YELLOW_EGG), 1);

  assert.equal(match.handleItemOnObject(healer, data.ITEM.YELLOW_EGG, data.OBJECT.POISON_CRATER[0]), true);
  assert.equal(healer.getInventory().getAmount(data.ITEM.POISONED_EGG), 1);

  assert.equal(match.handleItemOnPlayer(healer, attacker, data.ITEM.POISONED_EGG), true);
  Items.give(attacker, data.ITEM.SPIKES, 1);
  assert.equal(match.handleItemOnItem(attacker, data.ITEM.SPIKES, data.ITEM.POISONED_EGG), true);
  assert.equal(attacker.getInventory().getAmount(data.ITEM.SPIKED_POISONED_EGG), 1);

  assert.equal(match.handleItemOnPlayer(attacker, defender, data.ITEM.SPIKED_POISONED_EGG), true);
  assert.equal(match.handleItemOnObject(defender, data.ITEM.SPIKED_POISONED_EGG, data.OBJECT.LAVA_CRATER[0]), true);
  assert.equal(defender.getInventory().getAmount(data.ITEM.OMEGA_EGG), 1);

  assert.equal(match.handleItemOnPlayer(defender, collector, data.ITEM.OMEGA_EGG), true);
  assert.equal(collector.getInventory().getAmount(data.ITEM.OMEGA_EGG), 1);
  assert.equal(match.handleItemOnObject(collector, data.ITEM.OMEGA_EGG, data.OBJECT.EGG_HOPPER[0]), true);
  assert.equal(match.cannon.omega, 1);

  const queen = {
    __baType: "queen",
    hitpoints: 250,
    getHitpoints() { return queen.hitpoints; },
    setHitpoints(hp) { queen.hitpoints = hp; },
    getLocation: () => new core.Location(1886, 5408, 0),
    getDefinition: () => ({ getHitpoints: () => 250 }),
    getAttackAnim: () => -1,
    performAnimation() {},
  };
  match.queen = queen;
  match.queenSpawned = true;
  match.npcs.add(queen);
  match.npcMeta.set(queen, { type: "queen", hp: 250 });

  assert.equal(match.fireCannon(collector), true);
  assert.equal(match.cannon.omega, 0);
  assert.equal(match.queenHits, 1);
  assert.ok(queen.hitpoints < 250, "the omega egg damages the Queen");

  match.finish(false);
});

test("every supplied arrow resolves as bow ammunition and the shot consumes it", () => {
  assert.ok(registeredAmmoHandler, "the plugin registered its ranged ammunition handler");
  const { match, players } = createMatch([data.ROLE.ATTACKER, data.ROLE.COLLECTOR]);
  const [attacker] = players;

  assert.equal(equipFromInventory(attacker, SHORTBOW), true, "the attacker wields a shortbow");

  // Nothing may reach the floor untagged: a dropped arena item loses its arena meta.
  const drops = [];
  const registerLocation = ItemOnGroundManager.registerLocation;
  ItemOnGroundManager.registerLocation = (...args) => { drops.push(args); };

  const expected = [
    [data.ITEM.BULLET_ARROW, data.CALL.CONTROLLED],
    [data.ITEM.FIELD_ARROW, data.CALL.ACCURATE],
    [data.ITEM.BLUNT_ARROW, data.CALL.AGGRESSIVE],
    [data.ITEM.BARBED_ARROW, data.CALL.DEFENSIVE],
  ];
  for (const [arrowId, call] of expected) {
    assert.equal(Items.give(attacker, arrowId, 5), true);
    assert.equal(equipFromInventory(attacker, arrowId, 5), true, `arrow ${arrowId} equips`);
    const held = attacker.getEquipment().get(Equipment.AMMUNITION_SLOT);
    assert.equal(held.getId(), arrowId);
    assert.equal(held.getMetaValue(Items.ARENA_ITEM_META), true, "the worn copy stays arena-owned");

    const ammo = Ammunition.getFor(attacker);
    assert.ok(ammo, `Ammunition.getFor resolves ${arrowId}`);
    assert.equal(ammo.getItemId(), arrowId);
    assert.equal(ammo.getProjectileId(), Ammunition.BRONZE_ARROW.getProjectileId(), "fires a real arrow projectile");
    assert.ok(ammo.getStartGraphic(), "the launch graphic is set");

    assert.equal(CombatFactory.getMethod(attacker), CombatFactory.RANGED_COMBAT);
    assert.equal(attacker.getCombat().getAmmunition().getItemId(), arrowId, "combat holds the BA ammunition");
    assert.equal(CombatFactory.checkAmmo(attacker, 1), true, `checkAmmo accepts ${arrowId}`);
    assert.equal(CombatFactory.RANGED_COMBAT.shouldRenew(attacker), true, `renew keeps firing ${arrowId}`);
    assert.equal(Items.attackStyle(attacker), call, `arrow ${arrowId} satisfies ${call}`);

    CombatFactory.decrementAmmo(attacker, null, 1);
    assert.equal(attacker.getEquipment().get(Equipment.AMMUNITION_SLOT).getAmount(), 4, "the shot consumes one arrow");
  }
  assert.equal(drops.length, 0, "arena arrows are consumed, never left on the floor");

  CombatFactory.decrementAmmo(attacker, null, 4);
  assert.equal(attacker.getEquipment().get(Equipment.AMMUNITION_SLOT).getId(), -1, "the quiver empties");
  assert.equal(attacker.messages.includes("You have run out of ammunition!"), false, "the last arrow goes silently");
  ItemOnGroundManager.registerLocation = registerLocation;
  match.finish(false);
});

// Arena arrows are taken when the shot is fired, like worn ammunition.
for (const [change, move] of [
  ["left alone", () => {}],
  ["taken off", (player) => EquipPacketListener.unequip(player, Equipment.AMMUNITION_SLOT)],
  ["swapped", (player) => { Items.give(player, data.ITEM.FIELD_ARROW, 3); equipFromInventory(player, data.ITEM.FIELD_ARROW, 3); }],
]) {
  test(`an arena arrow is used once, on the shot's own tick: stack ${change}`, (t) => {
    const { match, players: [attacker] } = createMatch([data.ROLE.ATTACKER, data.ROLE.COLLECTOR]);
    t.after(() => match.finish(false));
    const arrow = data.ITEM.BULLET_ARROW;
    const left = () => attacker.getInventory().getAmount(arrow)
      + attacker.getEquipment().getItems().filter((item) => item.getId() === arrow).reduce((sum, item) => sum + item.getAmount(), 0);
    assert.equal(equipFromInventory(attacker, SHORTBOW), true);
    Items.give(attacker, arrow, 5);
    assert.equal(equipFromInventory(attacker, arrow, 5), true);
    assert.equal(CombatFactory.getMethod(attacker), CombatFactory.RANGED_COMBAT);
    CombatFactory.decrementAmmo(attacker, null, 1, 3);
    const fired = left();
    move(attacker);
    if (change !== "left alone") assert.notEqual(attacker.getEquipment().get(Equipment.AMMUNITION_SLOT).getId(), arrow, "moved");
    for (let tick = 0; tick < 4; tick++) core.TaskManager.process();
    assert.deepEqual([fired, left()], [4, 4]);
  });
}

test("the active combat method, not leftover arrows, decides an attacker's style", () => {
  const { match, players } = createMatch([data.ROLE.ATTACKER, data.ROLE.COLLECTOR]);
  const [attacker] = players;
  const fighter = {
    __baType: "fighter",
    hitpoints: 5,
    getHitpoints() { return this.hitpoints; },
    setHitpoints(hp) { this.hitpoints = hp; },
  };
  match.npcs.add(fighter);
  match.npcMeta.set(fighter, { type: "fighter", hp: 5 });
  match.phase = Match.PHASE.WAVE;
  match.calls[data.ROLE.ATTACKER] = { heard: data.CALL.ACCURATE };

  assert.equal(equipFromInventory(attacker, SHORTBOW), true);
  assert.equal(Items.give(attacker, data.ITEM.BULLET_ARROW, 5), true);
  assert.equal(equipFromInventory(attacker, data.ITEM.BULLET_ARROW, 5), true);
  assert.equal(CombatFactory.getMethod(attacker), CombatFactory.RANGED_COMBAT);
  assert.equal(Items.attackStyle(attacker), data.CALL.CONTROLLED, "the bow's bullet arrow is the ranged style");

  // Bow -> sword without unequipping the arena arrows: the native method decides.
  assert.equal(equipFromInventory(attacker, BRONZE_SWORD), true);
  attacker.getFightType = () => ({ getStyle: () => core.FightStyle.ACCURATE });
  assert.equal(attacker.getEquipment().get(Equipment.AMMUNITION_SLOT).getId(), data.ITEM.BULLET_ARROW);
  assert.equal(CombatFactory.getMethod(attacker), CombatFactory.MELEE_COMBAT, "the native method is melee");
  assert.equal(Items.attackStyle(attacker), data.CALL.ACCURATE, "the sword's Accurate style wins over the arrow");
  assert.equal(match.handleCanAttack(attacker, fighter, CombatFactory.MELEE_COMBAT), true, "the called Accurate melee attack is allowed");
  assert.equal(match.players.get(attacker).stats.wrongAttacks, 0);

  // The reverse hole: the leftover bullet arrow says Controlled, but a Controlled melee swing is still wrong.
  attacker.getFightType = () => ({ getStyle: () => core.FightStyle.CONTROLLED });
  assert.equal(Items.attackStyle(attacker), data.CALL.CONTROLLED);
  assert.equal(match.handleCanAttack(attacker, fighter, CombatFactory.MELEE_COMBAT), false, "a wrong melee style is refused even with a matching arrow");
  assert.equal(match.players.get(attacker).stats.wrongAttacks, 1);

  // A selected spell owns the style the same way, even with the arrows still worn.
  const water = core.CombatSpells.WATER_STRIKE;
  attacker.getCombat().getCastSpell = () => water;
  attacker.getCombat().getSelectedSpell = () => water;
  assert.equal(CombatFactory.getMethod(attacker), CombatFactory.MAGIC_COMBAT);
  assert.equal(Items.attackStyle(attacker), data.CALL.ACCURATE, "the water spell wins over the bullet arrow");
  match.finish(false);
});

test("a check with no combat method refuses a wrong-style attacker quietly, with no penalty", () => {
  const { match, players } = createMatch([data.ROLE.ATTACKER, data.ROLE.COLLECTOR]);
  const [attacker] = players;
  const fighter = { __baType: "fighter", hitpoints: 5, getHitpoints() { return this.hitpoints; }, setHitpoints(hp) { this.hitpoints = hp; } };
  match.npcs.add(fighter);
  match.npcMeta.set(fighter, { type: "fighter", hp: 5 });
  match.phase = Match.PHASE.WAVE;
  match.calls[data.ROLE.ATTACKER] = { heard: data.CALL.ACCURATE };
  assert.equal(equipFromInventory(attacker, BRONZE_SWORD), true);
  attacker.getFightType = () => ({ getStyle: () => core.FightStyle.CONTROLLED });
  const hits = [];
  attacker.getCombat().getHitQueue = () => ({ addPendingDamage(list) { hits.push(...list); } });
  const before = attacker.messages.length;

  // Retribution's isEnemy and a splash's secondary target ask with no method.
  assert.equal(match.handleCanAttack(attacker, fighter), false, "still refused");
  assert.equal(match.players.get(attacker).stats.wrongAttacks, 0, "no wrong attack is counted");
  assert.equal(hits.length, 0, "no penalty hit is queued");
  assert.equal(attacker.messages.length, before, "and nothing is said");

  // The player's own wrong-style swing still takes the penalty.
  assert.equal(match.handleCanAttack(attacker, fighter, CombatFactory.MELEE_COMBAT), false);
  assert.equal(match.players.get(attacker).stats.wrongAttacks, 1);
  assert.equal(hits.length, 1);
  assert.ok(attacker.messages.some((line) => line.startsWith("You used the wrong attack style.")));
  match.finish(false);
});

test("equipped arena arrows are cleaned up on finish and reconnect", () => {
  const { match, players } = createMatch([data.ROLE.ATTACKER, data.ROLE.COLLECTOR]);
  const [attacker] = players;

  attacker.getInventory().adds(BRONZE_ARROW, 5); // the player's own stack
  assert.equal(equipFromInventory(attacker, SHORTBOW), true);
  assert.equal(Items.give(attacker, data.ITEM.BARBED_ARROW, 100), true);
  assert.equal(equipFromInventory(attacker, data.ITEM.BARBED_ARROW, 100), true);
  assert.equal(attacker.getEquipment().get(Equipment.AMMUNITION_SLOT).getAmount(), 100);

  match.finish(false);

  assert.equal(attacker.getEquipment().get(Equipment.AMMUNITION_SLOT).getId(), -1, "worn arena arrows are removed");
  assert.equal(attacker.getEquipment().get(Equipment.WEAPON_SLOT).getId(), SHORTBOW, "the player's own bow stays worn");
  assert.equal(attacker.getInventory().getAmount(BRONZE_ARROW), 5, "the player's own arrows are untouched");
  assert.equal(attacker.getInventory().getAmount(data.ITEM.BARBED_ARROW), 0);
  assert.deepEqual(
    [attacker.location.getX(), attacker.location.getY(), attacker.location.getZ()],
    [SURFACE.x, SURFACE.y, SURFACE.z],
    "the player returns to the outpost",
  );

  // Reconnect cleanup has no match object, so it scans for the arena marker directly.
  const { match: reconnect, players: [returning] } = createMatch([data.ROLE.ATTACKER, data.ROLE.COLLECTOR]);
  returning.getInventory().adds(BRONZE_ARROW, 7);
  assert.equal(equipFromInventory(returning, SHORTBOW), true);
  assert.equal(Items.give(returning, data.ITEM.BULLET_ARROW, 50), true);
  assert.equal(equipFromInventory(returning, data.ITEM.BULLET_ARROW, 50), true);

  Items.stripRoleItems(returning);

  assert.equal(returning.getEquipment().get(Equipment.AMMUNITION_SLOT).getId(), -1, "reconnect cleanup empties the ammo slot");
  assert.equal(returning.getEquipment().get(Equipment.WEAPON_SLOT).getId(), SHORTBOW);
  assert.equal(returning.getInventory().getAmount(BRONZE_ARROW), 7);
  reconnect.finish(false);
});

// Wiki Imcando_hammer and Barbarian_Assault/Strategies: the Defender can use either
// Imcando hammer variant, carried or equipped, to repair runner traps.
test("the north wall supplies the hammer and two logs for trap repairs", (t) => {
  const { match } = createMatch([data.ROLE.DEFENDER]);
  t.after(() => match.finish(false));
  match.arena = data.ARENA.normal;
  match.spawnRepairSupplies();
  const logs = [...match.groundItems].filter((item) => item.getItem().getId() === data.ITEM.LOGS);
  assert.equal(logs.length, 2);
  // Wiki tile markers: both logs share the one log tile on the normal arena's north wall.
  assert.ok(logs.every((log) => log.getPosition().getX() === 1885 && log.getPosition().getY() === 5486));
  const supplied = [...match.groundItems].map((item) => item.getItem().getId());
  assert.equal(supplied.filter((id) => id === data.ITEM.HAMMER).length, 1);
  assert.equal(supplied.filter((id) => id === data.ITEM.LOGS).length, 2);
  assert.ok([...match.groundItems].every((item) => item.getDespawnDelay() > ItemOnGroundManager.DESPAWN_DELAY),
    "the supplies last longer than the world's 300-tick ground despawn");
});

test("a picked-up repair supply comes back after ten ticks", (t) => {
  const { match, players } = createMatch([data.ROLE.DEFENDER]);
  t.after(() => match.finish(false));
  match.arena = data.ARENA.normal;
  match.phase = Match.PHASE.WAVE;
  match.spawnRepairSupplies();
  const player = players[0];
  const logsOnGround = () =>
    [...match.groundItems].filter((item) => item.getItem().getId() === data.ITEM.LOGS).length;
  assert.equal(logsOnGround(), 2);

  const log = [...match.groundItems].find((item) => item.getItem().getId() === data.ITEM.LOGS);
  const held = player.getInventory().getAmount(data.ITEM.LOGS);
  assert.equal(match.handleGroundItem({ player, groundItem: log, groundItemId: data.ITEM.LOGS, handled: false }), true);
  assert.equal(player.getInventory().getAmount(data.ITEM.LOGS), held + 1);
  assert.equal(Items.isTracked(player, data.ITEM.LOGS), true, "the arena tracks the copy it gave");
  assert.equal(logsOnGround(), 1, "the picked-up log leaves the ground");

  for (let tick = 1; tick < 10; tick++) core.TaskManager.process();
  assert.equal(logsOnGround(), 1, "it does not return early");
  core.TaskManager.process();
  assert.equal(logsOnGround(), 2, "the tenth tick puts a fresh log back");
  assert.ok([...match.groundItems].every((item) => item.getDespawnDelay() > ItemOnGroundManager.DESPAWN_DELAY),
    "the returned log also outlives the world despawn");
});

test("bait lies until a runner eats it: its tile would refuse new bait long after it was gone from sight", (t) => {
  const { match, players: [defender] } = createMatch([data.ROLE.DEFENDER]);
  t.after(() => match.finish(false));
  match.arena = data.ARENA.normal;
  match.phase = Match.PHASE.WAVE;
  defender.location = new core.Location(1889, 5460, 0);
  Items.give(defender, data.ITEM.TOFU, 1);
  assert.equal(match.handleBaitDrop(defender, data.ITEM.TOFU), true);
  const [bait] = match.groundBait.values();
  assert.ok(bait.groundItem.getDespawnDelay() > ItemOnGroundManager.DESPAWN_DELAY);
});

test("a poisoned food does 54 damage to a Penance Healer over 60 seconds", (t) => {
  const { match, players: [healer] } = createMatch([data.ROLE.HEALER]);
  t.after(() => match.finish(false));
  match.phase = Match.PHASE.WAVE;
  const food = Number(Object.keys(data.POISON_CALL)[0]);
  match.calls[data.ROLE.HEALER] = { ...match.calls[data.ROLE.HEALER], heard: data.POISON_CALL[food] };
  const npc = {};
  match.npcs.add(npc);
  match.npcMeta.set(npc, { type: "healer" });
  const hits = [];
  match.damageNpc = (_npc, damage) => hits.push([match.elapsedTicks, damage]);
  Items.give(healer, food, 1);
  const fed = match.elapsedTicks;
  assert.equal(match.handleItemOnNpc(healer, npc, food), true);
  for (let tick = 1; tick <= 120; tick++) {
    match.elapsedTicks = fed + tick;
    match.processPoison(npc);
  }
  assert.deepEqual(hits.map(([, damage]) => damage), [4, ...[4, 3, 2, 1].flatMap((damage) => Array(5).fill(damage))]);
  assert.equal(hits.at(-1)[0] - fed, 100);
  match.npcs.delete(npc);
});

test("a green egg's poison runs beside poisoned food and is slower on a Healer", (t) => {
  const { match, players: [healer] } = createMatch([data.ROLE.HEALER]);
  t.after(() => match.finish(false));
  match.phase = Match.PHASE.WAVE;
  const food = Number(Object.keys(data.POISON_CALL)[0]);
  match.calls[data.ROLE.HEALER] = { ...match.calls[data.ROLE.HEALER], heard: data.POISON_CALL[food] };
  Items.give(healer, food, 1);
  for (const [type, every, fed] of [["healer", 30, true], ["runner", 5, false]]) {
    const npc = {};
    match.npcs.add(npc);
    match.npcMeta.set(npc, { type });
    const hits = [];
    match.damageNpc = (_npc, damage) => hits.push([match.elapsedTicks, damage]);
    const start = match.elapsedTicks;
    if (fed) assert.equal(match.handleItemOnNpc(healer, npc, food), true);
    match.applyEggEffect(data.CALL.GREEN, npc, healer);
    for (let tick = 1; tick <= 160; tick++) {
      match.elapsedTicks = start + tick;
      match.processPoison(npc);
    }
    const total = hits.reduce((sum, [, damage]) => sum + damage, 0);
    assert.equal(total, fed ? 54 + 6 : 6);
    assert.equal(hits.at(-1)[0] - start, fed ? 150 : 25);
    match.npcs.delete(npc);
  }
});

test("a runner that comes to a stand at the cave in the south has escaped", (t) => {
  const { match } = createMatch([data.ROLE.DEFENDER]);
  t.after(() => match.finish(false));
  match.arena = data.ARENA.normal;
  match.phase = Match.PHASE.WAVE;
  const escaped = [];
  match.runnerEscaped = (npc) => escaped.push(npc);
  match.route = () => {};
  const cave = data.ARENA.normal.lureCave;
  const runner = (y) => ({ getLocation: () => new core.Location(cave.x, y, 0) });
  match.processRunner(runner(cave.y + 3));
  assert.equal(escaped.length, 0, "still on its way");
  match.processRunner(runner(cave.y + 2));
  assert.equal(escaped.length, 1, "the cave itself can't be walked on: this is as near as it gets");
});

test("runner trap repairs accept carried and equipped Imcando hammers", async (t) => {
  const I = core.ItemIdentifiers;
  const variants = [
    ["main-hand", I.IMCANDO_HAMMER, Equipment.WEAPON_SLOT],
    ["off-hand", I.IMCANDO_HAMMER_OFF_HAND_, Equipment.SHIELD_SLOT],
  ];

  function scenario(run) {
    const { match, players: [player] } = createMatch([data.ROLE.DEFENDER]);
    const tile = data.ARENA.normal.traps[0];
    const trap = { location: new core.Location(tile.x, tile.y, tile.z ?? 0), charges: 0, object: null };
    match.traps.push(trap);
    try {
      match.refreshTrap(trap);
      assert.equal(trap.object.getId(), data.OBJECT.RUNNER_TRAP_0);
      assert.equal(trap.object.getPrivateArea(), match.area);
      run({ match, player, trap, inventory: player.getInventory() });
    } finally {
      match.finish(false);
    }
  }

  await t.test("ordinary hammer and logs repair a broken trap", () => scenario(({ match, player, trap, inventory }) => {
    inventory.adds(I.HAMMER, 1);
    inventory.adds(I.LOGS, 1);
    assert.equal(inventory.getAmount(I.HAMMER), 1);
    assert.equal(inventory.getAmount(I.LOGS), 1);
    assert.equal(match.handleObject(player, trap.object, 1), true);
    assert.equal(trap.charges, 2);
    assert.equal(trap.object.getId(), data.OBJECT.RUNNER_TRAP_2);
    assert.equal(inventory.getAmount(I.LOGS), 0);
    assert.equal(inventory.getAmount(I.HAMMER), 1, "the hammer is a reusable tool, not a repair ingredient");
  }));

  await t.test("a hammer without logs leaves the broken trap unchanged", () => scenario(({ match, player, trap, inventory }) => {
    inventory.adds(I.HAMMER, 1);
    assert.equal(inventory.getAmount(I.LOGS), 0);
    assert.equal(match.handleObject(player, trap.object, 1), true);
    assert.equal(trap.charges, 0);
    assert.equal(inventory.getAmount(I.HAMMER), 1);
  }));

  for (const [name, id, slot] of variants) {
    for (const worn of [false, true]) {
      await t.test(`${name} Imcando hammer ${worn ? "equipped" : "in inventory"}`, () => scenario(({ match, player, trap, inventory }) => {
        assert.ok(Number.isInteger(id) && id > 0, "the canonical hammer identifier exists");
        assert.match(core.ItemDefinition.forId(id).getName(), /Imcando hammer/);
        inventory.adds(id, 1);
        if (worn) equipFromInventory(player, id); // Its legacy boolean omits shield-slot successes.
        assert.equal(player.getEquipment().get(slot).getId(), worn ? id : -1, "native equipment state");
        assert.equal(inventory.getAmount(id), worn ? 0 : 1, "native inventory state");
        assert.equal(inventory.getAmount(I.HAMMER), 0, "no ordinary hammer can satisfy the repair gate");
        inventory.adds(I.LOGS, 1);
        assert.equal(inventory.getAmount(I.LOGS), 1);
        assert.equal(match.handleObject(player, trap.object, 1), true);
        assert.equal(trap.charges, 2, "the Imcando hammer repairs the broken trap");
        assert.equal(trap.object.getId(), data.OBJECT.RUNNER_TRAP_2);
        assert.equal(inventory.getAmount(I.LOGS), 0);
        assert.equal(player.getEquipment().get(slot).getId(), worn ? id : -1, "the tool stays equipped");
        assert.equal(inventory.getAmount(id), worn ? 0 : 1, "the carried tool is retained");
      }));
    }
  }
});

test("content's minigame:points reaches the Queen's kill count and her honour bonus", () => {
  Points.attach({ ...api, onCustomEvent() {}, emitCustomEvent: (name, request) => { if (name === "minigame:points") request.points *= 4; } });
  try {
    const { players: [player] } = createMatch([data.ROLE.HEALER]);
    const kills = Points.queenKills(player);
    const honour = Points.honourOf(player);
    Points.recordQueenKill(player, { awardPoints: false });
    assert.equal(Points.queenKills(player) - kills, 4);
    Points.awardQueen(player, data.ROLE.HEALER);
    assert.equal(Points.honourOf(player) - honour, 380, "four times 80 and three 5s");
    const unpaid = Points.honourOf(player);
    Points.recordQueenKill(player);
    assert.equal(Points.honourOf(player) - unpaid, 320, "a kill outside a match pays four times its 80 too");
  } finally {
    Points.attach(api);
  }
});

test("the wave's closing line names the boosted Honour Points", () => {
  const boosting = { ...api, emitCustomEvent: (name, request) => { if (name === "minigame:points") request.points *= 4; } };
  Points.attach({ ...boosting, onCustomEvent() {} });
  try {
    for (const wave of [1, 10]) {
      const { match, players: [player] } = createMatch([data.ROLE.HEALER]);
      const lines = [];
      player.sendMessage = (line) => lines.push(line);
      match.api = boosting;
      match.wave = wave;
      match.scoreWave = () => new Map([[player, wave === 10 ? 80 : 20]]);
      try {
        match.completeWave(true);
        assert.ok(lines.includes(`Wave ${wave} complete. You receive ${wave === 10 ? 320 : 80} Honour Points in the Healer role.`), lines.join(" | "));
      } finally {
        match.finish(false);
      }
    }
  } finally {
    Points.attach(api);
  }
});

test("the saved wave: the one being played, one more after a win, wave 1 after wave 10, unchanged by a loss", () => {
  // Wiki (Gambles oldid 15338353, Honour points oldid 15300924): low and medium gambles need wave 3
  // and 6 reached "without resetting or completing Wave 10"; completing wave 10 resets to wave 1.
  for (const [wave, next] of [[1, 2], [2, 3], [5, 6], [9, 10], [10, 1]]) {
    const { match, players: [player] } = createMatch([data.ROLE.HEALER]);
    match.wave = wave;
    match.scoreWave = () => new Map([[player, 0]]);
    try {
      match.completeWave(true);
      assert.equal(Points.wave(player), next, `after winning wave ${wave}`);
    } finally {
      match.finish(false);
    }
  }
  const { match, players: [player, partner] } = createMatch([data.ROLE.HEALER, data.ROLE.DEFENDER]);
  Points.setWave(player, 9);
  match.spawnWave = () => {};
  match.wave = 4;
  match.beginWave();
  assert.deepEqual([Points.wave(player), Points.wave(partner)], [4, 4], "every player is on the wave being played");
  match.completeWave(false);
  assert.deepEqual([Points.wave(player), Points.wave(partner)], [4, 4], "a lost wave keeps it");
  assert.equal(Points.wave(createPlayer("fresh")), 1, "a player who never played is on wave 1");
});

test("the arena is multi-combat: a player under attack can still hit a second Penance", (t) => {
  const { AreaManager } = require("../dist/game/model/areas/AreaManager");
  const { match, players } = createMatch([data.ROLE.ATTACKER, data.ROLE.DEFENDER]);
  t.after(() => match.finish(false));
  const [one, two] = players;
  for (const player of players) player.isNpc = () => false;
  assert.equal(match.area.isMulti(), true, "the match area is multi-combat");
  assert.equal(AreaManager.inMulti(one), true);
  assert.equal(AreaManager.inMulti(two), true);
  const penance = () => ({ isNpc: () => true, getAsNpc: () => ({ isMultiCombat: () => false }), getArea: () => match.area, getLocation: () => new core.Location(1889, 5460, 0) });
  assert.equal(CombatFactory.multiCombatBetween(one, penance()), true, "a player can hit a second Penance");
  assert.equal(CombatFactory.multiCombatBetween(penance(), two), true, "a Penance can hit a player another Penance is on");
  const outside = { isNpc: () => false, getArea: () => null, getLocation: () => new core.Location(3200, 3200, 0) };
  assert.equal(CombatFactory.multiCombatBetween(outside, penance()), false, "outside the arena the single-combat rules are unchanged");
});

// Eggs belong to the team: ItemOnGroundManager.canSee shows a revealed stack to a non-owner only if it is ownerless,
// static, or tradeable and droppable. Eggs are none of those, so an egg owned by one player was invisible to the Collector.
function eggChecks(t, spawn) {
  const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
  const { State } = require("../dist/game/entity/impl/grounditem/ItemOnGround");
  const { match, players } = createMatch([data.ROLE.ATTACKER, data.ROLE.COLLECTOR]);
  t.after(() => match.finish(false));
  match.arena = data.ARENA.normal;
  match.phase = Match.PHASE.WAVE;
  const [first, collector] = players;
  for (const player of players) {
    player.getPrivateArea = () => player.area;
    player.location = new core.Location(1889, 5460, 0);
  }
  const egg = spawn(match);
  assert.ok(egg, "the egg is on the ground");
  assert.equal(egg.getState(), State.SEEN_BY_EVERYONE);
  assert.ok(!egg.getOwner(), "no owner: the egg is the team's");
  assert.equal(ItemOnGroundManager.canSee(first, egg), true, "the first player sees it");
  assert.equal(ItemOnGroundManager.canSee(collector, egg), true, "the Collector sees it the moment it drops");
  const takeOp = ItemOnGroundManager.takeOperation(egg.getItem().getId());
  assert.equal(ItemOnGroundManager.canOperate(collector, egg, takeOp), true, "the Collector may take it");
  return { match, collector, egg };
}

test("a dropped coloured egg is visible to and takeable by a Collector who is not the first player", (t) => {
  const { match, collector, egg } = eggChecks(t, (m) => {
    m.dropEgg({ getLocation: () => new core.Location(1889, 5460, 0) });
    return [...m.groundItems].find((item) => data.EGG_CALL[item.getItem().getId()]);
  });
  const call = data.EGG_CALL[egg.getItem().getId()];
  match.calls[data.ROLE.COLLECTOR] = { heard: call };
  assert.equal(match.handleGroundItem({ player: collector, groundItem: egg, groundItemId: egg.getItem().getId(), handled: false }), true);
  assert.equal(match.players.get(collector).bag[call], 1, "the Collector has the egg in the bag");
});

test("a killed Penance monster drops two eggs of each colour", (t) => {
  const { match } = eggChecks(t, (m) => {
    m.reserve = { fighter: 0, ranger: 0, healer: 0, runner: 0 };
    const npc = { getLocation: () => new core.Location(1889, 5460, 0) };
    m.npcs.add(npc);
    m.npcMeta.set(npc, { type: "fighter" });
    m.killNpc(npc, null);
    return [...m.groundItems].find((item) => data.EGG_CALL[item.getItem().getId()]);
  });
  const dropped = {};
  for (const item of match.groundItems) {
    const call = data.EGG_CALL[item.getItem().getId()];
    if (call) dropped[call] = (dropped[call] ?? 0) + item.getItem().getAmount();
  }
  assert.deepEqual(dropped, { [data.CALL.RED]: 2, [data.CALL.GREEN]: 2, [data.CALL.BLUE]: 2 });
});

test("the Queen's yellow egg is visible to and takeable by the whole team", (t) => {
  eggChecks(t, (m) => {
    m.arena = data.ARENA.queen;
    m.queen = { getHitpoints: () => 100, getLocation: () => new core.Location(1889, 5400, 0) };
    m.wave = 10; m.queenSpawned = true; m.elapsedTicks = 1e6; m.queenNextEgg = 0; m.queenNextSpawn = Infinity;
    m.processQueen();
    return [...m.groundItems].find((item) => item.getItem().getId() === data.ITEM.YELLOW_EGG);
  });
});

test("an egg a Collector has no room for stays on the ground", (t) => {
  const { match, collector, egg } = eggChecks(t, (m) => {
    m.dropEgg({ getLocation: () => new core.Location(1889, 5460, 0) });
    return [...m.groundItems].find((item) => data.EGG_CALL[item.getItem().getId()]);
  });
  const call = data.EGG_CALL[egg.getItem().getId()];
  match.calls[data.ROLE.COLLECTOR] = { heard: call };
  const state = match.players.get(collector);
  state.bag[call] = Items.collectorCapacity(collector);
  collector.getInventory().adds(BRONZE_SWORD, 28);
  assert.equal(match.handleGroundItem({ player: collector, groundItem: egg, groundItemId: egg.getItem().getId(), handled: false }), true);
  assert.ok(collector.messages.some((m) => m.includes("no room")), "the Collector is told there is no room");
  assert.ok(match.groundItems.has(egg), "the egg is still tracked on the ground");
  assert.equal(ItemOnGroundManager.canSee(collector, egg), true, "and still visible");
  assert.equal(state.stats.eggsCollected, 0, "it was not counted as collected");
});

test("the Queen's yellow egg a Collector has no room for stays on the ground", (t) => {
  const { match, collector, egg } = eggChecks(t, (m) => {
    m.arena = data.ARENA.queen;
    m.queen = { getHitpoints: () => 100, getLocation: () => new core.Location(1889, 5400, 0) };
    m.wave = 10; m.queenSpawned = true; m.elapsedTicks = 1e6; m.queenNextEgg = 0; m.queenNextSpawn = Infinity;
    m.processQueen();
    return [...m.groundItems].find((item) => item.getItem().getId() === data.ITEM.YELLOW_EGG);
  });
  collector.getInventory().adds(BRONZE_SWORD, 28);
  const take = () => match.handleGroundItem({ player: collector, groundItem: egg, groundItemId: data.ITEM.YELLOW_EGG, handled: false });
  assert.equal(take(), true);
  assert.equal(take(), true, "a second click is still refused");
  assert.ok(collector.messages.some((m) => m.includes("no room")), "the Collector is told there is no room");
  assert.ok(match.groundItems.has(egg), "the egg is still tracked on the ground");
  assert.equal(ItemOnGroundManager.canSee(collector, egg), true, "and still visible");
  assert.equal(collector.getInventory().getAmount(data.ITEM.YELLOW_EGG), 0);
  collector.getInventory().delete(BRONZE_SWORD, 1);
  assert.equal(take(), true);
  assert.ok(!match.groundItems.has(egg), "with room the egg is taken");
  assert.equal(collector.getInventory().getAmount(data.ITEM.YELLOW_EGG), 1);
});
