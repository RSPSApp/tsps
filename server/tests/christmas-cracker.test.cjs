// Run after `yarn build`: node --test tests/christmas-cracker.test.cjs
const assert = require("node:assert/strict");
const { test, before, beforeEach } = require("node:test");
const path = require("node:path");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Item } = require("../dist/game/model/Item");
const { Inventory } = require("../dist/game/model/container/impl/Inventory");
const ChristmasCracker = require("../plugins/items/ChristmasCracker.plugin");
const { start, useCrackerOnPlayer, BUSY_VARBIT, PULL_ANIMATION, WISH_MENU_MODE } = ChristmasCracker._test;

const realCore = PluginManager.getCoreApi();
const ID = realCore.ItemIdentifiers;
const drops = [];
const saves = [];
/** Ironman modes and Group Ironman groups, answered as the Ironman and Grouping plugins answer them. */
const modes = new Map();
const groups = new Map();
const api = {
  core: { ...realCore, ItemOnGroundManager: { registerLocation: (owner, item, location) => drops.push({ owner, id: item.getId(), amount: item.getAmount(), location }) } },
  emitCustomEvent(name, payload) {
    if (name === "ironman:mode") payload.mode = modes.get(payload.player) ?? "none";
    if (name === "grouping:same-group") {
      const group = groups.get(payload.player);
      payload.same = group != null && group === groups.get(payload.other);
      payload.ironman = payload.same;
    }
    if (name === "persistence:save") saves.push(payload.players);
  },
};

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  start(api);
});

beforeEach(() => {
  drops.length = 0;
  saves.length = 0;
  modes.clear();
  groups.clear();
});

let nextIndex = 30000;

/** A player whose inventory is the real one; the packet sender records menus, varbits and messages. */
function createPlayer(name, { x = 3222, y = 3218, slots = {}, fill = null } = {}) {
  let location = new realCore.Location(x, y, 0);
  let menu = null;
  const attributes = new Map();
  const index = nextIndex++;
  const player = {
    name, messages: [], varbits: [], animations: [], faced: [], menus: [], refreshes: 0,
    registered: true, hitpoints: 10, interfaceId: -1, inDuel: false, tradeState: realCore.TradeState.NONE, pronouns: 0, privateArea: null,
    /** As Player.busy() (teleporting, banking, a blocking main interface) and hasBlockingInterface(); null follows interfaceId. */
    busyState: false, blocking: null, dialogue: false,
    getIndex: () => index,
    getDisplayName: () => name,
    getLocation: () => location,
    moveTo: (to) => { location = to; },
    getPrivateArea: () => player.privateArea,
    isRegistered: () => player.registered,
    getHitpoints: () => player.hitpoints,
    getInterfaceId: () => player.interfaceId,
    busy: () => player.busyState,
    hasBlockingInterface: () => player.blocking ?? player.interfaceId > 0,
    getDialogueManager: () => ({ isActive: () => player.dialogue }),
    getDueling: () => ({ inDuel: () => player.inDuel }),
    getTrading: () => ({ getState: () => player.tradeState }),
    getAppearance: () => ({ getPronouns: () => player.pronouns }),
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    sendMessage: (text) => player.messages.push(text),
    performAnimation: (animation) => player.animations.push(animation.getId()),
    setPositionToFace: (to) => player.faced.push(to),
    menu: () => menu,
    getCreationMenu: () => menu,
    /** As Player.setCreationMenu: the menu replaced or cleared runs its onClose. */
    setCreationMenu: (next) => {
      const previous = menu;
      menu = next;
      if (previous && previous !== next) previous.close();
    },
    getPacketSender: () => ({
      sendVarbit: (id, value) => { player.varbits.push([id, value]); },
      sendCreationMenu: (next) => { player.setCreationMenu(next); player.menus.push(next); },
      closeCreationMenu: () => player.setCreationMenu(null),
    }),
  };
  const inventory = new Inventory(player);
  inventory.resetItems();
  inventory.refreshItems = () => { player.refreshes++; return inventory; };
  player.getInventory = () => inventory;
  if (fill != null) for (let slot = 0; slot < 28; slot++) inventory.setItem(slot, new Item(fill, 1));
  for (const [slot, [id, amount = 1]] of Object.entries(slots)) inventory.setItem(Number(slot), new Item(id, amount));
  return player;
}

const ids = (player) => player.getInventory().getItems().map((item) => item.getId());
const amount = (player, id) => player.getInventory().getAmount(id);
const busy = (player) => player.varbits.filter(([id]) => id === BUSY_VARBIT).map(([, value]) => value);

/** The captured pull: a cracker in slot 3 after three filled slots (the first free one is 4), the target next to the puller. */
function pair(options = {}) {
  const player = createPlayer("Bruh Zerk", { slots: { 0: [ID.COINS, 1000], 1: [ID.BRONZE_DAGGER], 2: [ID.BRONZE_DAGGER], 3: [ID.CHRISTMAS_CRACKER] }, ...options.player });
  const target = createPlayer("Peter Weber", { x: 3223, ...options.target });
  return { player, target };
}

function use(player, target, { slot = 3, itemId = ID.CHRISTMAS_CRACKER } = {}) {
  const event = { player, target, itemId, slot, item: player.getInventory().getItems()[slot], handled: false };
  useCrackerOnPlayer(event);
  return event;
}

/** As NetworkBuilder answers a skillmulti click: the menu closes first, then its action runs. */
function choose(player, itemId) {
  const menu = player.menu();
  assert.ok(menu, "a wish menu is open");
  player.getPacketSender().closeCreationMenu();
  menu.execute(itemId, 1);
}

function pull(player, target, hat, trinketIcon) {
  use(player, target);
  choose(player, hat);
  choose(player, trinketIcon);
}

test("as captured: the partyhat menu - title, six hats in order, their names, mode 26, one at a time", () => {
  const { player, target } = pair();
  const event = use(player, target);
  assert.equal(event.handled, true);
  const menu = player.menu();
  assert.equal(menu.getTitle(), "Which colour of party hat do you wish for?");
  assert.deepEqual(menu.getItems(), [1038, 1040, 1044, 1042, 1046, 1048]);
  assert.deepEqual(menu.getOptions().labels, ["Red partyhat", "Yellow partyhat", "Green partyhat", "Blue partyhat", "Purple partyhat", "White partyhat"]);
  assert.deepEqual([menu.getOptions().mode, menu.getOptions().maxAmount, menu.getOptions().lastAmount], [26, 1, 1]);
  assert.equal(WISH_MENU_MODE, 26);
  assert.deepEqual(busy(player), [1], "busy while the menu is up");
  assert.deepEqual(player.messages, []);
});

test("as captured: the trinket menu - title, ten trinkets in order (iron ore shown unnoted), mode 26", () => {
  const { player, target } = pair();
  use(player, target);
  choose(player, ID.GREEN_PARTYHAT);
  const menu = player.menu();
  assert.equal(menu.getTitle(), "What trinket do you wish for?");
  assert.deepEqual(menu.getItems(), [1973, 1897, 1635, 440, 1217, 563, 1969, 950, 1718, 2355]);
  assert.deepEqual(menu.getOptions().labels, ["Chocolate bar", "Chocolate cake", "Gold ring", "Iron ore", "Black dagger", "Law rune", "Spinach roll", "Silk", "Holy symbol", "Silver bar"]);
  assert.deepEqual([menu.getOptions().mode, menu.getOptions().maxAmount, menu.getOptions().lastAmount], [26, 1, 1]);
  assert.deepEqual(busy(player), [1, 0, 1], "cleared as the first menu closes, set again for the second");
});

test("as captured (tick 134): green partyhat and a law rune - the cracker's slot becomes the hat, both get both", () => {
  const { player, target } = pair();
  pull(player, target, ID.GREEN_PARTYHAT, ID.LAW_RUNE);
  assert.deepEqual(ids(player).slice(0, 6), [ID.COINS, ID.BRONZE_DAGGER, ID.BRONZE_DAGGER, ID.GREEN_PARTYHAT, ID.LAW_RUNE, -1]);
  assert.equal(amount(player, ID.CHRISTMAS_CRACKER), 0);
  assert.deepEqual([amount(target, ID.GREEN_PARTYHAT), amount(target, ID.LAW_RUNE)], [1, 1]);
  assert.deepEqual(player.animations, [PULL_ANIMATION]);
  assert.equal(PULL_ANIMATION, 365);
  assert.deepEqual(target.animations, [], "no animation on the target");
  assert.ok(player.faced.at(-1).equals(target.getLocation()), "faces the target");
  assert.deepEqual(player.messages, ["You pull a Christmas cracker...", "Hey! You both got prizes!"]);
  assert.deepEqual(target.messages, ["Bruh Zerk pulls a Christmas cracker with you.", "Hey! You both got prizes!"]);
  assert.deepEqual(busy(player), [1, 0, 1, 0]);
  assert.equal(player.menu(), null);
  assert.ok(player.refreshes > 0 && target.refreshes > 0);
  assert.deepEqual(saves, [[player, target]]);
  assert.deepEqual(drops, []);
});

test("Wiki: the iron ore trinket is five noted iron ore, for both", () => {
  const { player, target } = pair();
  pull(player, target, ID.RED_PARTYHAT, ID.IRON_ORE);
  assert.deepEqual([amount(player, ID.IRON_ORE_2), amount(player, ID.IRON_ORE)], [5, 0]);
  assert.deepEqual([amount(target, ID.IRON_ORE_2), amount(target, ID.IRON_ORE)], [5, 0]);
  assert.equal(ids(player)[3], ID.RED_PARTYHAT);
});

test("as captured (tick 120): the target moved before the trinket was chosen - 'The other player has moved.', cracker kept", () => {
  const moves = {
    walked: (target) => target.moveTo(new realCore.Location(3224, 3218, 0)),
    "stepped next to the puller still": (target) => target.moveTo(new realCore.Location(3222, 3219, 0)),
    teleported: (target) => target.moveTo(new realCore.Location(3093, 3493, 0)),
    "changed plane": (target) => target.moveTo(new realCore.Location(3223, 3218, 1)),
    "entered an instance": (target) => { target.privateArea = {}; },
    "logged out": (target) => { target.registered = false; },
  };
  for (const [name, move] of Object.entries(moves)) {
    const { player, target } = pair();
    use(player, target);
    move(target);
    choose(player, ID.BLUE_PARTYHAT);
    assert.equal(player.menu()?.getTitle(), "What trinket do you wish for?", `${name}: the second menu still opens`);
    choose(player, ID.SILK);
    assert.deepEqual(player.messages, ["The other player has moved."], name);
    assert.equal(ids(player)[3], ID.CHRISTMAS_CRACKER, `${name}: the cracker is kept`);
    assert.deepEqual([amount(player, ID.BLUE_PARTYHAT), amount(target, ID.BLUE_PARTYHAT), amount(target, ID.SILK)], [0, 0, 0], name);
    assert.deepEqual(player.animations, [], name);
    assert.equal(busy(player).at(-1), 0, `${name}: busy cleared`);
  }
});

test("the puller walking away from a target that stayed put is also 'moved'", () => {
  const { player, target } = pair();
  use(player, target);
  choose(player, ID.WHITE_PARTYHAT);
  player.moveTo(new realCore.Location(3218, 3218, 0));
  choose(player, ID.GOLD_RING);
  assert.deepEqual(player.messages, ["The other player has moved."]);
  assert.equal(ids(player)[3], ID.CHRISTMAS_CRACKER);
});

test("as captured: an Ironman stands alone (by pronouns), a Group Ironman with their group", () => {
  const cases = [
    ["ironman", "puller", 0, "You are an Ironman. You stand alone."],
    ["group", "puller", 0, "You are an Ironman. You stand with your group."],
    ["ironman", "target", 0, "Peter Weber is an Ironman. He stands alone."],
    ["hardcore", "target", 1, "Peter Weber is an Ironman. She stands alone."],
    ["ultimate", "target", 2, "Peter Weber is an Ironman. They stand alone."],
    ["group", "target", 0, "Peter Weber is an Ironman. He stands with his group."],
    ["group-hardcore", "target", 1, "Peter Weber is an Ironman. She stands with her group."],
    ["group-unranked", "target", 2, "Peter Weber is an Ironman. They stand with their group."],
  ];
  for (const [mode, who, pronouns, line] of cases) {
    modes.clear();
    const { player, target } = pair();
    target.pronouns = pronouns;
    modes.set(who === "puller" ? player : target, mode);
    use(player, target);
    assert.deepEqual(player.messages, [line], `${mode} ${who}`);
    assert.equal(player.menu(), null, `${mode} ${who}: no menu`);
    assert.deepEqual(busy(player), []);
  }
});

test("as captured (ticks 30, 43): a Group Ironman's refusal comes before Accept Aid's", () => {
  const { player, target } = pair();
  modes.set(target, "group");
  target.setAttribute("accept-aid", false);
  use(player, target);
  assert.deepEqual(player.messages, ["Peter Weber is an Ironman. He stands with his group."]);
});

test("Wiki: two Group Ironmen of one group pull a cracker together, Accept Aid (always off for them) aside", () => {
  const { player, target } = pair();
  modes.set(player, "group");
  modes.set(target, "group-hardcore");
  groups.set(player, "Team").set(target, "Team");
  target.setAttribute("accept-aid", false);
  pull(player, target, ID.PURPLE_PARTYHAT, ID.SPINACH_ROLL);
  assert.deepEqual(player.messages, ["You pull a Christmas cracker...", "Hey! You both got prizes!"]);
  assert.deepEqual([amount(target, ID.PURPLE_PARTYHAT), amount(target, ID.SPINACH_ROLL)], [1, 1]);

  const other = pair();
  modes.set(other.player, "group");
  modes.set(other.target, "group");
  groups.set(other.player, "Team").set(other.target, "Rivals");
  use(other.player, other.target);
  assert.deepEqual(other.player.messages, ["You are an Ironman. You stand with your group."], "another group is refused");
});

test("as captured (tick 76): a target with Accept Aid off is not accepting aid", () => {
  const { player, target } = pair();
  target.setAttribute("accept-aid", false);
  use(player, target);
  assert.deepEqual(player.messages, ["Peter Weber is not accepting aid."]);
  assert.equal(player.menu(), null);
});

test("a dead, dueling, trading or otherwise busy target is busy at the moment", () => {
  const states = {
    dead: (target) => { target.hitpoints = 0; },
    dueling: (target) => { target.inDuel = true; },
    trading: (target) => { target.tradeState = realCore.TradeState.TRADE_SCREEN; },
    "in an interface": (target) => { target.interfaceId = 12; },
    "teleporting or banking (busy())": (target) => { target.busyState = true; },
    "behind a blocking modal": (target) => { target.blocking = true; },
    "in a dialogue": (target) => { target.dialogue = true; },
    "in a skillmulti menu": (target) => { target.getPacketSender().sendCreationMenu(new realCore.CreationMenu("Other", [ID.COINS], { execute() {} })); },
    "in an interface, a bare player": (target) => { delete target.hasBlockingInterface; target.interfaceId = 12; },
  };
  for (const [name, set] of Object.entries(states)) {
    const { player, target } = pair();
    set(target);
    target.setAttribute("accept-aid", false);
    modes.set(target, "ironman");
    use(player, target);
    assert.deepEqual(player.messages, ["Peter Weber is busy at the moment."], `${name}, before the Ironman and Accept Aid checks`);
    modes.clear();
  }
});

test("a refusal that arises while the menus are up stops the pull at the trinket's choice", () => {
  const { player, target } = pair();
  use(player, target);
  choose(player, ID.RED_PARTYHAT);
  target.setAttribute("accept-aid", false);
  choose(player, ID.CHOCOLATE_BAR);
  assert.deepEqual(player.messages, ["Peter Weber is not accepting aid."]);
  assert.equal(ids(player)[3], ID.CHRISTMAS_CRACKER);
});

test("full inventories: what does not fit lands under its owner; stackables still join their stacks", () => {
  // Puller: 27 bronze daggers plus the cracker; target: 28 bronze daggers.
  const { player, target } = pair({ player: { fill: ID.BRONZE_DAGGER }, target: { fill: ID.BRONZE_DAGGER } });
  pull(player, target, ID.YELLOW_PARTYHAT, ID.BLACK_DAGGER);
  assert.equal(ids(player)[3], ID.YELLOW_PARTYHAT);
  assert.deepEqual(drops.map(({ owner, id, amount: n }) => [owner.name, id, n]), [
    ["Bruh Zerk", ID.BLACK_DAGGER, 1],
    ["Peter Weber", ID.YELLOW_PARTYHAT, 1],
    ["Peter Weber", ID.BLACK_DAGGER, 1],
  ]);
  assert.ok(drops[0].location.equals(player.getLocation()));
  assert.ok(drops[1].location.equals(target.getLocation()));

  drops.length = 0;
  const stacked = pair({
    player: { fill: ID.BRONZE_DAGGER, slots: { 3: [ID.CHRISTMAS_CRACKER], 5: [ID.LAW_RUNE, 100] } },
    target: { fill: ID.BRONZE_DAGGER, slots: { 7: [ID.LAW_RUNE, 3] } },
  });
  pull(stacked.player, stacked.target, ID.GREEN_PARTYHAT, ID.LAW_RUNE);
  assert.deepEqual([amount(stacked.player, ID.LAW_RUNE), amount(stacked.target, ID.LAW_RUNE)], [101, 4], "law runes join the stack with no free slot");
  assert.deepEqual(drops.map(({ owner, id }) => [owner.name, id]), [["Peter Weber", ID.GREEN_PARTYHAT]], "only the hat falls");

  drops.length = 0;
  const ore = pair({
    player: { fill: ID.BRONZE_DAGGER, slots: { 3: [ID.CHRISTMAS_CRACKER], 9: [ID.IRON_ORE_2, 20] } },
    target: { fill: ID.BRONZE_DAGGER, slots: { 1: [ID.IRON_ORE_2, 1] } },
  });
  pull(ore.player, ore.target, ID.BLUE_PARTYHAT, ID.IRON_ORE);
  assert.deepEqual([amount(ore.player, ID.IRON_ORE_2), amount(ore.target, ID.IRON_ORE_2)], [25, 6], "noted ore joins its stack");
  assert.deepEqual(drops.map(({ owner, id }) => [owner.name, id]), [["Peter Weber", ID.BLUE_PARTYHAT]]);
});

test("a cracker gone before the trinket is chosen gives nothing; one moved to another slot is still used", () => {
  const { player, target } = pair();
  use(player, target);
  choose(player, ID.RED_PARTYHAT);
  player.getInventory().setItem(3, new Item(-1, 0));
  choose(player, ID.SILVER_BAR);
  assert.deepEqual(player.messages, []);
  assert.deepEqual([amount(player, ID.RED_PARTYHAT), amount(target, ID.RED_PARTYHAT), amount(target, ID.SILVER_BAR)], [0, 0, 0]);
  assert.equal(busy(player).at(-1), 0);

  const moved = pair();
  use(moved.player, moved.target);
  choose(moved.player, ID.RED_PARTYHAT);
  moved.player.getInventory().swap(3, 10);
  choose(moved.player, ID.HOLY_SYMBOL);
  assert.equal(ids(moved.player)[10], ID.RED_PARTYHAT, "the cracker's new slot becomes the hat");
  assert.equal(amount(moved.target, ID.HOLY_SYMBOL), 1);
});

test("Esc or a walk click on either menu clears busy and keeps the cracker", () => {
  for (const atTrinkets of [false, true]) {
    const { player, target } = pair();
    use(player, target);
    if (atTrinkets) choose(player, ID.RED_PARTYHAT);
    player.getPacketSender().closeCreationMenu();
    assert.equal(busy(player).at(-1), 0);
    assert.equal(ids(player)[3], ID.CHRISTMAS_CRACKER);
    assert.deepEqual([player.messages, target.messages], [[], []]);
  }
  const { player, target } = pair();
  use(player, target);
  player.getPacketSender().sendCreationMenu(new realCore.CreationMenu("Other", [ID.COINS], { execute() {} }));
  assert.deepEqual(busy(player), [1, 0], "replaced by another menu: cleared once, not left set");
});

test("only the cracker, used on someone else who is still here", () => {
  const { player, target } = pair();
  const other = use(player, target, { itemId: ID.COINS, slot: 0 });
  assert.equal(other.handled, false);
  use(player, player);
  target.registered = false;
  use(player, target);
  assert.equal(player.menu(), null);
  assert.deepEqual(player.messages, []);
});

test("register: one item-on-player hook, unnoted crackers only, and not members content", () => {
  const hooks = [];
  ChristmasCracker.register({ ...api, onItemOnPlayer: (handler, filter) => hooks.push([handler, filter]) });
  assert.deepEqual(hooks, [[useCrackerOnPlayer, { noted: false }]]);
  assert.equal(ChristmasCracker.members, undefined);
});

test("a custom interface that does not block gameplay is not busy", () => {
  const { player, target } = pair();
  target.interfaceId = 30157;
  target.blocking = false;
  pull(player, target, ID.RED_PARTYHAT, ID.SILK);
  assert.deepEqual(player.messages, ["You pull a Christmas cracker...", "Hey! You both got prizes!"]);
  assert.deepEqual([amount(target, ID.RED_PARTYHAT), amount(target, ID.SILK)], [1, 1]);
});

test("a target who dies in place before the trinket is chosen is busy, not moved; cracker kept", () => {
  const { player, target } = pair();
  use(player, target);
  choose(player, ID.GREEN_PARTYHAT);
  target.hitpoints = 0;
  choose(player, ID.LAW_RUNE);
  assert.deepEqual(player.messages, ["Peter Weber is busy at the moment."]);
  assert.equal(ids(player)[3], ID.CHRISTMAS_CRACKER);
  assert.deepEqual([amount(target, ID.GREEN_PARTYHAT), amount(target, ID.LAW_RUNE)], [0, 0]);
});

test("a puller who entered another instance at the same coordinates is 'moved'; cracker kept", () => {
  const { player, target } = pair();
  use(player, target);
  choose(player, ID.GREEN_PARTYHAT);
  player.privateArea = {};
  choose(player, ID.LAW_RUNE);
  assert.deepEqual(player.messages, ["The other player has moved."]);
  assert.equal(ids(player)[3], ID.CHRISTMAS_CRACKER);
  assert.equal(amount(target, ID.GREEN_PARTYHAT), 0);
});

test("a puller dead or logged out at the trinket's choice gets nothing and gives nothing", () => {
  const states = {
    dead: (player) => { player.hitpoints = 0; },
    "logged out": (player) => { player.registered = false; },
  };
  for (const [name, set] of Object.entries(states)) {
    const { player, target } = pair();
    use(player, target);
    choose(player, ID.GREEN_PARTYHAT);
    set(player);
    choose(player, ID.LAW_RUNE);
    assert.equal(ids(player)[3], ID.CHRISTMAS_CRACKER, `${name}: cracker kept`);
    assert.deepEqual([amount(player, ID.LAW_RUNE), amount(target, ID.GREEN_PARTYHAT), amount(target, ID.LAW_RUNE)], [0, 0, 0], name);
    assert.deepEqual([player.messages, target.messages, player.animations, saves, drops], [[], [], [], [], []], name);
    assert.equal(busy(player).at(-1), 0, `${name}: busy cleared`);
  }
});

test("a stack near its maximum takes what fits; the rest lands under its owner", () => {
  const MAX = 2147483647;
  const { player, target } = pair({ target: { slots: { 0: [ID.IRON_ORE_2, MAX - 2] } } });
  pull(player, target, ID.WHITE_PARTYHAT, ID.IRON_ORE);
  assert.equal(amount(target, ID.IRON_ORE_2), MAX);
  assert.equal(amount(target, ID.WHITE_PARTYHAT), 1);
  assert.deepEqual(drops.map(({ owner, id, amount: n }) => [owner.name, id, n]), [["Peter Weber", ID.IRON_ORE_2, 3]]);
  assert.ok(drops[0].location.equals(target.getLocation()));
});
