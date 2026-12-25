// Run after `yarn build`: node --test tests/pete-kayers-loadouts.test.cjs
//
// The load-out menu (971): every plugin loaded, opened and used by client packets through ClientConnection.dispatch, and
// read back from the varbits the client draws it from.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("pete-kayers-loadouts");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");

const Common = require("../plugins/minigames/petekayer/Common.PeteKayer");
const Session = require("../plugins/minigames/petekayer/Session.PeteKayer");
const Combo = require("../plugins/minigames/petekayer/Combo.PeteKayer");
const Loadouts = require("../plugins/minigames/petekayer/Loadouts.PeteKayer");
const Menu = require("../plugins/minigames/petekayer/Menu.PeteKayer");

const { data } = Common;
const { wornSlots } = data.loadouts;
const [EXPERT, INTERMEDIATE, COMBO] = data.loadouts.tabs;
const { component, menuId } = Loadouts._test;
const BESIDE_PETE = [3139, 3631];
const CRATE = [3138, 3633];
const OPTIONS = 219;
const INVENTORY = 149;
const ADD = 1;
const EXAMINE = 10;
const LUNAR = 2;
const ANCIENT = 1;
const MOST_SHARKS = 10;

let core;
let next = 6900;
const D = () => core.CacheDefinitions;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...BESIDE_PETE);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("loadoutqa" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(BESIDE_PETE[0], BESIDE_PETE[1], 0));
  p.setNeedsPlacement(false);
  const c = new ClientConnection(channel);
  c.player = p;
  t.after(() => {
    Session.end(p);
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { p, c, inv: p.getInventory(), sender: p.getPacketSender() };
}

const id = (name) => D().getObjId(name);
const varbit = (f, name) => f.sender.getVarbit(D().getVarbitId(name));
const isOpen = (f) => f.sender.isSubInterfaceOpen(menuId());
const list = (tab) => D().getEnumValues(tab.items);
const value = (tab, name) => [...list(tab)].find(([, item]) => Number(item) === id(name))[0];
const carried = (f, tab, slot) => list(tab).get(varbit(f, `pvptut_loadout_${tab.letter}_inv_${String(slot).padStart(2, "0")}`));
const worn = (f, tab, name) => list(tab).get(varbit(f, `pvptut_loadout_${tab.letter}_worn_${name}`));
const all = (f, tab) => Array.from({ length: 28 }, (_, slot) => Number(carried(f, tab, slot)));

async function send(f, packet) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
}

function press(f, uid, slot, buttonNum = 1) {
  return send(f, { type: "widget_action", widgetId: uid, groupId: uid >> 16, childId: uid & 0xffff, buttonNum, slot, itemId: -1 });
}

const dragOnto = (f, sourceWidgetId, sourceSlot, targetWidgetId, targetSlot) =>
  send(f, { type: "widget_drag", sourceWidgetId, sourceSlot, sourceItemId: -1, targetWidgetId, targetSlot, targetItemId: -1 });

function opened(t, tab = 0) {
  const f = actor(t);
  Loadouts.open(f.p, tab);
  assert.equal(isOpen(f), true);
  return f;
}

const sorted = (items) => items.map(Number).sort((a, b) => a - b);

test("each tab starts as the Wiki's kit: the cache's items, but no more sharks than the limit", (t) => {
  const f = opened(t);
  for (const tab of [EXPERT, INTERMEDIATE, COMBO]) {
    assert.deepEqual(all(f, tab), tab.starts.inventory.map(id));
    for (const [name, item] of Object.entries(tab.starts.worn)) assert.equal(worn(f, tab, name), id(item), name);
  }
  const fights = [[EXPERT, "pvptut_boss_expert", ["br_anglerfish"]], [INTERMEDIATE, "pvptut_boss_medium", ["br_anglerfish", "br_mithril_seed"]]];
  for (const [tab, row, instead] of fights) {
    assert.deepEqual(Object.keys(tab.starts.worn).sort(), Object.keys(wornSlots).sort());
    const kit = Common.row(row).items.map(([, , item]) => item);
    const isShark = (item) => item === id("br_shark");
    assert.equal(kit.filter(isShark).length, MOST_SHARKS + instead.length, "the cache's own kit is over the limit");
    const wanted = [...kit.filter((item) => !isShark(item)), ...Array(MOST_SHARKS).fill(id("br_shark")), ...instead.map(id)];
    assert.deepEqual(sorted([...tab.starts.inventory, ...Object.values(tab.starts.worn)].map(id)), sorted(wanted), tab.name);
  }
  assert.deepEqual(sorted(all(f, COMBO)), sorted([...D().getEnumValues(6008).values()]));
});

test("Pete's menu, his crate and the supply crate each open it, on the tab they are for", async (t) => {
  const f = actor(t);
  await press(f, D().getComponentId(Menu.LOADOUT_BUTTON), 1);
  assert.equal(isOpen(f), false, "his menu isn't open");
  for (const tab of [0, 1, 2]) {
    Menu.open(f.p);
    await press(f, D().getComponentId(Menu.LOADOUT_BUTTON), tab);
    assert.equal(isOpen(f), true);
    assert.equal(varbit(f, "pvptut_loadout_default_tab"), tab);
  }
  f.sender.sendInterfaceRemoval();

  assert.equal(isOpen(f), false);
  await send(f, { type: "object_option", id: D().getLocId("pvptut_reward_crate"), x: CRATE[0], y: CRATE[1], clickType: 2 });
  for (let i = 0; i < 12 && !isOpen(f); i++) {
    core.TaskManager.processWalkTo(f.p.getIndex());
    f.p.getMovementQueue().process();
    core.TaskManager.process();
  }
  assert.equal(isOpen(f), true, "his crate");
  assert.equal(varbit(f, "pvptut_loadout_default_tab"), 0);
  f.sender.sendInterfaceRemoval();

  Session.start(f.p, Common.row(Combo.NAME), Combo.begin);
  f.sender.sendInterfaceRemoval();
  const slot = 27;
  const crate = f.inv.getItems()[slot].getId();
  const op = D().getItem(crate).inventoryActions.indexOf("Load-out");
  assert.ok(op > 0);
  await send(f, { type: "widget_action", widgetId: INVENTORY << 16, groupId: INVENTORY, childId: 0, buttonNum: op + 2, slot, itemId: crate });
  assert.equal(isOpen(f), true, "the supply crate");
  assert.equal(varbit(f, "pvptut_loadout_default_tab"), 2);
});

test("asked about customising load-outs, Pete opens it", async (t) => {
  const f = actor(t);
  const pete = core.NPC.create(D().getNpcId(data.outside.npc), new core.Location(3139, 3630, 0));
  PM.emitCustomEvent("npc-dialogue:start", {
    player: f.p, npc: pete, npcId: pete.getId(), variant: "standard-dialogue-right-click-information-option", exact: true, handled: false,
  });
  for (let i = 0; i < 6 && f.sender.getChatboxGroupId() !== OPTIONS; i++) {
    await send(f, { type: "dialogue_continue", widgetId: f.sender.getChatboxGroupId() << 16, childIndex: -1 });
  }
  assert.equal(f.sender.getChatboxGroupId(), OPTIONS);
  await send(f, { type: "dialogue_continue", widgetId: (OPTIONS << 16) | 1, childIndex: 1 });
  for (let i = 0; i < 4 && !isOpen(f); i++) core.TaskManager.process();
  assert.equal(isOpen(f), true);
});

test("a click in the list adds to the first free slot, and a click on what is held discards it", async (t) => {
  const f = opened(t);
  const [bag, menu] = [component(EXPERT, "inventory"), component(EXPERT, "menu")];
  const fish = value(EXPERT, "br_anglerfish");
  await press(f, bag, 16);
  await press(f, menu, fish);
  assert.deepEqual([carried(f, EXPERT, 16), varbit(f, "pvptut_loadout_a_inv_04") > 0], [id("br_anglerfish"), true], "where the eleventh shark was");
  const full = all(f, EXPERT);
  await press(f, menu, fish);
  assert.deepEqual(all(f, EXPERT), full, "no room");
  await press(f, bag, 9);
  await press(f, bag, 4);
  assert.deepEqual([4, 9].map((slot) => varbit(f, `pvptut_loadout_a_inv_0${slot}`)), [0, 0]);
  await press(f, menu, fish);
  assert.deepEqual([carried(f, EXPERT, 4), varbit(f, "pvptut_loadout_a_inv_09")], [id("br_anglerfish"), 0]);
  await press(f, component(EXPERT, "slot0"), 1);
  assert.equal(varbit(f, "pvptut_loadout_a_worn_hat"), 0);
  await press(f, menu, 0);
  await press(f, menu, 200);
  assert.equal(varbit(f, "pvptut_loadout_a_inv_09"), 0, "nothing in the list there");
});

test("drags move things as the client's own copy does", async (t) => {
  const f = opened(t);
  const part = (name) => component(EXPERT, name);
  const bag = part("inventory");
  const from = (name) => value(EXPERT, name);
  const [helm, sword, legs] = ["br_torva_helm", "br_voidwaker", "br_virtus_legs"].map(id);
  const [LEGS, HALBERD, WARD, SWORD] = [12, 13, 20, 21];

  await dragOnto(f, bag, WARD, bag, SWORD);
  assert.deepEqual([carried(f, EXPERT, WARD), carried(f, EXPERT, SWORD)], [sword, id("br_elidinis_ward_fortified")], "swapped");
  await dragOnto(f, bag, WARD, part("slot3"), 1);
  assert.deepEqual([worn(f, EXPERT, "rhand"), carried(f, EXPERT, WARD)], [sword, id("br_sotd")], "worn, for what was there");
  await dragOnto(f, bag, LEGS, part("slot0"), 1);
  assert.deepEqual([worn(f, EXPERT, "hat"), carried(f, EXPERT, LEGS)], [helm, legs], "legs aren't a hat");
  assert.equal(carried(f, EXPERT, HALBERD), id("br_noxious_halberd"));
  await dragOnto(f, bag, HALBERD, part("slot3"), 1);
  assert.equal(worn(f, EXPERT, "rhand"), sword, "a two-handed weapon is only carried");
  await dragOnto(f, part("slot0"), 1, bag, LEGS);
  assert.deepEqual([worn(f, EXPERT, "hat"), carried(f, EXPERT, LEGS)], [helm, legs], "nor would the legs fit back");
  await dragOnto(f, bag, LEGS, part("trash"), -1);
  await dragOnto(f, part("slot0"), 1, bag, LEGS);
  assert.deepEqual([varbit(f, "pvptut_loadout_a_worn_hat"), carried(f, EXPERT, LEGS)], [0, helm], "taken off");
  await dragOnto(f, part("slot5"), 1, part("trash"), -1);
  assert.equal(varbit(f, "pvptut_loadout_a_worn_lhand"), 0);

  await dragOnto(f, part("menu"), from("br_dragonfire_shield"), part("slot5"), 1);
  assert.equal(worn(f, EXPERT, "lhand"), id("br_dragonfire_shield"), "from the list");
  await dragOnto(f, part("menu"), from("br_shark"), part("slot0"), 1);
  assert.equal(varbit(f, "pvptut_loadout_a_worn_hat"), 0);
  await dragOnto(f, bag, 20, part("trash"), -1);
  await dragOnto(f, bag, 3, part("trash"), -1);
  await dragOnto(f, part("menu"), from("br_anglerfish"), bag, 18);
  assert.equal(carried(f, EXPERT, 20), id("br_anglerfish"), "onto something: the next free slot after it");
  assert.equal(varbit(f, "pvptut_loadout_a_inv_03"), 0);
  await dragOnto(f, part("menu"), from("br_anglerfish"), bag, 25);
  assert.equal(carried(f, EXPERT, 3), id("br_anglerfish"), "and round to the top");

  const before = all(f, EXPERT);
  await dragOnto(f, bag, 0, component(INTERMEDIATE, "inventory"), 1);
  await dragOnto(f, bag, 0, bag, 28);
  await dragOnto(f, bag, 40, bag, 0);
  await dragOnto(f, bag, 0, INVENTORY << 16, 0);
  assert.deepEqual(all(f, EXPERT), before);
  assert.deepEqual(all(f, INTERMEDIATE), INTERMEDIATE.starts.inventory.map(id));
});

test("nothing changes while it is closed", async (t) => {
  const f = opened(t);
  f.sender.sendInterfaceRemoval();
  const before = all(f, EXPERT);
  await press(f, component(EXPERT, "inventory"), 0);
  await dragOnto(f, component(EXPERT, "inventory"), 0, component(EXPERT, "inventory"), 1);
  assert.deepEqual(all(f, EXPERT), before);
  assert.equal(f.p.getAttribute(Loadouts._test.LOADOUTS_ATTRIBUTE) ?? null, null);
});

test("each fight's spellbook is where the client looks for it, and Combo Eating has none to pick", async (t) => {
  const f = opened(t);
  const pick = async (tab, option) => {
    await press(f, component(tab, "spellbook_menu"), option);
    // pvptut_loadout_spellbook_write reads the third tab's varbit for the first tab.
    return [varbit(f, "pvptut_loadout_c_spellbook"), varbit(f, "pvptut_loadout_b_spellbook")];
  };
  assert.deepEqual(await pick(EXPERT, 3), [LUNAR, ANCIENT]);
  assert.equal(varbit(f, "pvptut_loadout_a_spellbook"), LUNAR);
  assert.deepEqual(await pick(INTERMEDIATE, 1), [LUNAR, ANCIENT]);
  assert.deepEqual(await pick(COMBO, 1), [LUNAR, ANCIENT]);
  assert.deepEqual(await pick(EXPERT, 9), [LUNAR, ANCIENT]);
  // For a 0 the client writes Ancient Magicks; for a value enum 4208 has no name for, Standard Spellbook.
  const [standard] = await pick(EXPERT, 2);
  assert.notEqual(standard, 0);
  assert.equal(core.CacheDefinitions.getEnumValues(4208).get(standard), undefined);
  assert.equal(f.p.getAttribute(Loadouts._test.LOADOUTS_ATTRIBUTE).expert.spellbook, 0);
});

test("Examine names the item, whichever part of the menu it is in", async (t) => {
  const f = opened(t);
  const said = [];
  t.mock.method(f.p.getPacketSender(), "sendMessage", (text) => void said.push(String(text)));
  const before = all(f, EXPERT);
  await press(f, component(EXPERT, "menu"), value(EXPERT, "br_shark"), EXAMINE);
  await press(f, component(EXPERT, "inventory"), 0, EXAMINE);
  await press(f, component(EXPERT, "slot0"), 1, EXAMINE);
  const examines = ["br_shark", "br_4doserangerspotion", "br_torva_helm"].map((name) => D().getItem(id(name)).examine);
  assert.deepEqual(examines.map((text) => said.some((line) => line.includes(text))), [true, true, true], said.join("\n"));
  assert.deepEqual(all(f, EXPERT), before);
});

test("a changed load-out is saved, and the others stay as they were", async (t) => {
  const f = opened(t);
  await press(f, component(COMBO, "inventory"), 0);
  await press(f, component(INTERMEDIATE, "inventory"), 6);
  const reloaded = JSON.parse(JSON.stringify(PlayerSave.fromPlayer(f.p).attributes));
  const g = actor(t);
  g.p.setAttribute(Loadouts._test.LOADOUTS_ATTRIBUTE, reloaded[Loadouts._test.LOADOUTS_ATTRIBUTE]);
  Loadouts.open(g.p);
  assert.deepEqual([varbit(g, "pvptut_loadout_b_inv_06"), varbit(g, "pvptut_loadout_c_inv_00")], [0, 0]);
  assert.equal(carried(g, INTERMEDIATE, 7), id("br_tbwt_cooked_karambwan"));
  assert.deepEqual(all(g, EXPERT), EXPERT.starts.inventory.map(id));
});

test("Combo Eating hands out the player's load-out, and an opened crate puts it back as it is then", async (t) => {
  const f = opened(t, 2);
  const bag = component(COMBO, "inventory");
  await dragOnto(f, bag, 0, bag, 1);
  await press(f, bag, 2);
  Session.start(f.p, Common.row(Combo.NAME), Combo.begin);
  const held = (slot) => f.inv.getItems()[slot]?.getId() ?? -1;
  const [shark, brew] = ["br_shark", "br_1dosepotionofsaradomin"].map(id);
  assert.deepEqual([held(0), held(1), held(2), held(3)], [brew, shark, -1, shark]);

  Loadouts.open(f.p, 2);
  await press(f, bag, 3);
  f.sender.sendInterfaceRemoval();
  assert.equal(held(3), shark, "not before the crate is opened");
  f.inv.setItem(0, new core.Item(-1, 0));
  const crate = held(27);
  await send(f, { type: "widget_action", widgetId: INVENTORY << 16, groupId: INVENTORY, childId: 0, buttonNum: 2, slot: 27, itemId: crate });
  assert.deepEqual([held(0), held(1), held(2), held(3), held(27)], [brew, shark, -1, -1, crate]);
});

test("what is over its limit isn't handed out: the later ones, counting what is worn first", async (t) => {
  const f = opened(t, 2);
  const bag = component(COMBO, "inventory");
  for (const slot of [1, 2]) {
    await press(f, bag, slot);
    await press(f, component(COMBO, "menu"), value(COMBO, "br_shark"));
  }
  const sharks = (kit) => kit.inventory.filter(([, item]) => item === id("br_shark")).map(([slot]) => slot);
  assert.deepEqual(sharks(Loadouts.kit(f.p, "combo")), [0, 1, 2, 3, 4, 8, 12, 15, 16], "nine");

  const fight = component(EXPERT, "inventory");
  await press(f, fight, 16);
  await press(f, component(EXPERT, "menu"), value(EXPERT, "br_torva_helm"));
  assert.equal(carried(f, EXPERT, 16), id("br_torva_helm"));
  const { worn: on, inventory } = Loadouts.kit(f.p, "expert");
  assert.equal(on.some(([slot, item]) => slot === 0 && item === id("br_torva_helm")), true);
  assert.equal(inventory.some(([slot]) => slot === 16), false);
  assert.equal(inventory.filter(([, item]) => item === id("br_shark")).length, MOST_SHARKS);
  await press(f, fight, 16);
  await press(f, component(EXPERT, "menu"), value(EXPERT, "br_shark"));
  assert.equal(all(f, EXPERT).filter((item) => item === id("br_shark")).length, MOST_SHARKS + 1, "the menu takes it, and marks it");
  assert.equal(Loadouts.kit(f.p, "expert").inventory.filter(([, item]) => item === id("br_shark")).length, MOST_SHARKS);
});

test("a saved slot the list no longer has, or no longer lets be worn, is empty", async (t) => {
  const f = opened(t, 2);
  await press(f, component(COMBO, "inventory"), 5);
  await press(f, component(EXPERT, "inventory"), 5);
  const saved = f.p.getAttribute(Loadouts._test.LOADOUTS_ATTRIBUTE);
  saved.combo.inventory[0] = id("coins");
  saved.expert.worn[wornSlots.hat] = id("br_shark");
  await press(f, component(COMBO, "menu"), value(COMBO, "br_shark"));
  assert.equal(Number(carried(f, COMBO, 0)), id("br_shark"), "the first free slot, as the client has it");
  assert.equal(Loadouts.kit(f.p, "expert").worn.some(([slot]) => slot === wornSlots.hat), false);
});

test("a stage begun again draws an open menu again, for a click the server dropped at 0 hitpoints", async (t) => {
  const f = opened(t, 2);
  Session.start(f.p, Common.row(Combo.NAME), Combo.begin);
  const session = Session.sessionOf(f.p);
  const name = "pvptut_loadout_" + COMBO.letter + "_inv_00";
  const drawn = [];
  const sendVarbit = f.sender.sendVarbit;
  f.sender.sendVarbit = function (varbitId, ...rest) {
    drawn.push(varbitId);
    return sendVarbit.call(this, varbitId, ...rest);
  };
  const beginAgain = () => {
    drawn.length = 0;
    session.fallen = true;
    session.process(session);
    return drawn.includes(D().getVarbitId(name));
  };
  f.sender.sendInterfaceRemoval();
  assert.equal(beginAgain(), false, "closed");
  Loadouts.open(f.p, 2);
  assert.equal(beginAgain(), true);
});

test("a click elsewhere never has the menu's components looked up", async (t) => {
  const f = opened(t);
  const lookUp = D().getComponentId;
  let lookedUp = 0;
  t.after(() => { D().getComponentId = lookUp; });
  D().getComponentId = function (name) {
    if (String(name).startsWith("pvp_tut_2026_setup_interface")) lookedUp++;
    return lookUp.apply(this, arguments);
  };
  await press(f, (541 << 16) | 9, -1);
  await dragOnto(f, INVENTORY << 16, 0, INVENTORY << 16, 1);
  await dragOnto(f, INVENTORY << 16, 0, INVENTORY << 16, 1);
  assert.ok(lookedUp <= 45, `${lookedUp} look-ups`);
  const once = lookedUp;
  await press(f, (541 << 16) | 9, -1);
  await dragOnto(f, INVENTORY << 16, 0, INVENTORY << 16, 1);
  assert.equal(lookedUp, once);
});

const saved = (f) => JSON.parse(JSON.stringify(PlayerSave.fromPlayer(f.p).attributes))[Loadouts._test.LOADOUTS_ATTRIBUTE];
const drawn = (f, tab) => [all(f, tab), Object.keys(wornSlots).map((name) => Number(worn(f, tab, name)))];
const twice = async (f, packet) => {
  await f.c.dispatch([packet, { ...packet }]);
  f.c.processTurnPackets();
};
const clickOn = (uid, slot, buttonNum = 1) => ({ type: "widget_action", widgetId: uid, groupId: uid >> 16, childId: uid & 0xffff, buttonNum, slot, itemId: -1 });
const dragOf = (sourceWidgetId, sourceSlot, targetWidgetId, targetSlot) =>
  ({ type: "widget_drag", sourceWidgetId, sourceSlot, sourceItemId: -1, targetWidgetId, targetSlot, targetItemId: -1 });

/** A player beside Pete who logs in with these load-outs in the save. */
function loggedInWith(t, loadouts) {
  const save = PlayerSave.fromPlayer(actor(t).p);
  save.attributes[Loadouts._test.LOADOUTS_ATTRIBUTE] = JSON.parse(JSON.stringify(loadouts));
  const f = actor(t);
  save.applyToPlayer(f.p);
  return f;
}

test("a saved tab that isn't a whole load-out is as if never changed, and the other tabs are kept", async (t) => {
  const first = opened(t, 2);
  await press(first, component(COMBO, "inventory"), 3);
  await press(first, component(INTERMEDIATE, "inventory"), 6);
  const whole = saved(first);
  const { worn: on, inventory, spellbook } = whole.combo;
  const damaged = {
    "no inventory": { worn: on, spellbook },
    "nothing worn": { inventory, spellbook },
    "an inventory that is no list": { worn: on, inventory: { ...inventory }, spellbook },
    "an inventory of 27": { worn: on, inventory: inventory.slice(1), spellbook },
    "an inventory of 29": { worn: on, inventory: [...inventory, 0], spellbook },
    "worn is a list": { worn: [1, 2], inventory, spellbook },
    "worn is null": { worn: null, inventory, spellbook },
    "empty": {}, "a list": [], "a number": 7, "a text": "combo", "true": true, "null": null,
  };
  const start = COMBO.starts.inventory.map(id);
  const row = Common.menuRows().indexOf(Combo.NAME);
  for (const [what, combo] of Object.entries(damaged)) {
    const f = loggedInWith(t, { ...whole, combo });
    Menu.open(f.p);
    await press(f, D().getComponentId(Menu.LOADOUT_BUTTON), 2);
    assert.equal(isOpen(f), true, what);
    assert.deepEqual(all(f, COMBO), start, what);
    assert.equal(varbit(f, "pvptut_loadout_b_inv_06"), 0, `${what}: the Intermediate tab is kept`);

    Menu.open(f.p);
    await press(f, D().getComponentId(Menu.START_BUTTON), row);
    const session = Session.sessionOf(f.p);
    for (let i = 0; i < 3; i++) core.TaskManager.process();
    assert.ok(session.tick > 0, `${what}: the challenge runs`);
    assert.deepEqual(f.inv.getItems().slice(0, 27).map((item) => item.getId()), start.slice(0, 27), what);
    Session.end(f.p);

    Loadouts.open(f.p, 2);
    await press(f, component(COMBO, "inventory"), 4);
    const { combo: mended, intermediate } = saved(f);
    assert.deepEqual(intermediate, whole.intermediate, what);
    const g = loggedInWith(t, { combo: mended });
    Loadouts.open(g.p, 2);
    assert.deepEqual(all(g, COMBO), start.with(4, -1), `${what}: a change is saved whole`);
  }
  for (const nothing of ["text", 7, [], [1, 2], true]) {
    const f = loggedInWith(t, nothing);
    Loadouts.open(f.p, 2);
    assert.deepEqual(all(f, COMBO), start);
    await press(f, component(COMBO, "inventory"), 4);
    assert.deepEqual(Object.keys(saved(f)), [COMBO.name]);
  }
});

test("a saved spellbook that is none, or a slot that holds no item id, costs nothing but itself", async (t) => {
  const first = opened(t);
  await press(first, component(EXPERT, "spellbook_menu"), 3);
  await press(first, component(EXPERT, "inventory"), 3);
  const { expert } = saved(first);
  assert.equal(expert.spellbook, LUNAR);
  // Comparing this with a number throws, since neither of the two is a function.
  const noText = { toString: 1, valueOf: 1 };
  for (const spellbook of [undefined, null, 3, -1, 0.5, "2", {}, noText, [noText]]) {
    const f = loggedInWith(t, { expert: { ...expert, spellbook } });
    Loadouts.open(f.p);
    assert.equal(varbit(f, "pvptut_loadout_a_spellbook"), ANCIENT, JSON.stringify(spellbook));
    assert.deepEqual(drawn(f, EXPERT), drawn(first, EXPERT));
  }
  const slots = [null, "23533", -5, -1, 0.5, 1e9, {}, [], true, noText, [noText], { 0: 23533 }];
  const start = COMBO.starts.inventory.map(id);
  const combo = { worn: {}, inventory: start, spellbook: ANCIENT };
  const damagedIn = ({ inventory, ...rest }) => ({ ...rest, inventory: [...slots, ...inventory.slice(slots.length)] });
  for (const hat of slots) {
    const f = loggedInWith(t, { expert: { ...damagedIn(expert), worn: { ...expert.worn, [wornSlots.hat]: hat, 99: noText } }, combo: damagedIn(combo) });
    Menu.open(f.p);
    await press(f, D().getComponentId(Menu.LOADOUT_BUTTON), 0);
    assert.equal(isOpen(f), true, JSON.stringify(hat));
    assert.deepEqual(all(f, EXPERT), [...slots.map(() => -1), ...all(first, EXPERT).slice(slots.length)]);
    assert.deepEqual([varbit(f, "pvptut_loadout_a_worn_hat"), varbit(f, "pvptut_loadout_a_spellbook")], [0, LUNAR]);
    Menu.open(f.p);
    await press(f, D().getComponentId(Menu.START_BUTTON), Common.menuRows().indexOf(Combo.NAME));
    const session = Session.sessionOf(f.p);
    for (let i = 0; i < 3; i++) core.TaskManager.process();
    assert.ok(session.tick > 0, "the challenge runs");
    assert.deepEqual(f.inv.getItems().slice(0, 27).map((item) => item.getId()), [...slots.map(() => -1), ...start.slice(slots.length, 27)]);
    Session.end(f.p);
  }
});

test("a load-out is saved by item, so it is the same one when the cache has its list in another order", async (t) => {
  const first = opened(t);
  await dragOnto(first, component(EXPERT, "inventory"), 0, component(EXPERT, "inventory"), 9);
  await press(first, component(EXPERT, "slot0"), 1);
  await press(first, component(COMBO, "inventory"), 3);
  const kits = (f) => [EXPERT, COMBO].map((tab) => Loadouts.kit(f.p, tab.name));
  const before = kits(first);
  assert.deepEqual(saved(first).combo.inventory, all(first, COMBO).map((item) => Math.max(0, item)));

  const values = D().getEnumValues;
  t.mock.method(D(), "getEnumValues", function (name) {
    const entries = [...values.call(this, name)];
    if (![EXPERT.items, COMBO.items].includes(name)) return new Map(entries);
    const items = entries.slice(1).map(([, item]) => item).reverse();
    return new Map([entries[0], ...items.map((item, i) => [i + 1, item])]);
  });
  assert.notEqual(value(COMBO, "br_shark"), [...values.call(D(), COMBO.items)].find(([, item]) => Number(item) === id("br_shark"))[0], "control");
  assert.deepEqual(kits(loggedInWith(t, saved(first))), before);
});

test("only a click or a drag that changes something is saved, and only for its own tab", async (t) => {
  const part = (tab, name) => component(tab, name);
  const [bag, menu, hat] = ["inventory", "menu", "slot0"].map((name) => part(EXPERT, name));
  const shark = value(EXPERT, "br_shark");
  const spellbooks = [...D().getEnumValues(data.loadouts.spellbooks)];
  const picked = spellbooks.find(([, book]) => Number(book) === data.loadouts.startingSpellbook)[0] + 1;
  const nothing = {
    "opening it": () => {},
    "Examine": (f) => press(f, bag, 0, EXAMINE),
    "a thing added to a full inventory": (f) => press(f, menu, shark),
    "the same on Combo Eating's tab": (f) => press(f, part(COMBO, "menu"), value(COMBO, "br_shark")),
    "a slot dragged onto itself": (f) => dragOnto(f, bag, 0, bag, 0),
    "a shark dragged onto the head": (f) => dragOnto(f, bag, EXPERT.starts.inventory.indexOf("br_shark"), hat, 1),
    "a shark dragged from the list onto the head": (f) => dragOnto(f, menu, shark, hat, 1),
    "a thing dragged from the list onto a full inventory": (f) => dragOnto(f, menu, shark, bag, 0),
    "the spellbook it has": (f) => press(f, part(EXPERT, "spellbook_menu"), picked),
    "an empty slot of the equipment": (f) => press(f, part(COMBO, "slot0"), 1),
  };
  assert.deepEqual(COMBO.starts.worn, {}, "control");
  for (const [what, act] of Object.entries(nothing)) {
    const f = opened(t);
    const before = [EXPERT, INTERMEDIATE, COMBO].map((tab) => drawn(f, tab));
    await act(f);
    assert.equal(saved(f) ?? null, null, what);
    assert.deepEqual([EXPERT, INTERMEDIATE, COMBO].map((tab) => drawn(f, tab)), before, what);
  }
  const f = opened(t);
  await press(f, hat, 1);
  assert.deepEqual(Object.keys(saved(f)), [EXPERT.name]);
  assert.equal(saved(f)[EXPERT.name].worn[wornSlots.hat], 0);
});

test("the same click twice in a tick is two clicks, and a second one on what is gone is none", async (t) => {
  const f = opened(t);
  const [bag, menu] = [component(EXPERT, "inventory"), component(EXPERT, "menu")];
  const before = all(f, EXPERT);
  await twice(f, clickOn(bag, 4));
  assert.deepEqual(all(f, EXPERT), before.with(4, -1), "only that one is discarded");
  await press(f, bag, 9);
  await twice(f, clickOn(menu, value(EXPERT, "br_anglerfish")));
  assert.deepEqual([4, 9].map((slot) => carried(f, EXPERT, slot)), [id("br_anglerfish"), id("br_anglerfish")]);
  const full = all(f, EXPERT);
  await twice(f, dragOf(bag, 0, bag, 1));
  assert.deepEqual(all(f, EXPERT), full, "there and back");
  await twice(f, clickOn(component(EXPERT, "slot0"), 1));
  assert.equal(varbit(f, "pvptut_loadout_a_worn_hat"), 0);
  await twice(f, dragOf(menu, value(EXPERT, "br_torva_helm"), component(EXPERT, "slot0"), 1));
  assert.equal(worn(f, EXPERT, "hat"), id("br_torva_helm"));
  assert.deepEqual(all(f, EXPERT), full, "none of it went into the inventory");
  Menu.open(f.p);
  await twice(f, clickOn(D().getComponentId(Menu.LOADOUT_BUTTON), 1));
  assert.deepEqual([isOpen(f), varbit(f, "pvptut_loadout_default_tab")], [true, 1]);
  await send(f, { type: "move", worldX: BESIDE_PETE[0], worldY: BESIDE_PETE[1] - 2, modifierFlags: 0 });
  assert.equal(isOpen(f), false, "a walk closes it");
  const kept = drawn(f, EXPERT);
  await twice(f, clickOn(bag, 0));
  assert.deepEqual(drawn(f, EXPERT), kept);
});

const CHANGED = 6;
const LEFT_AT = {
  "with it open beside Pete": (f) => Loadouts.open(f.p, 2),
  "with it open in a challenge": (f) => {
    Session.start(f.p, Common.row(Combo.NAME), Combo.begin);
    Loadouts.open(f.p, 2);
  },
};
const LEFT_BY = {
  "a logout": (f) => f.p.onLogout(),
  "being moved elsewhere": (f) => { f.p.moveTo(new core.Location(3222, 3218, 0)); core.AreaManager.process(f.p); },
  "the end of a challenge": (f) => { Session.end(f.p); },
  "another challenge": (f) => { Session.end(f.p); Session.start(f.p, Common.row(Combo.NAME), Combo.begin); },
};
for (const [state, begin] of Object.entries(LEFT_AT)) {
  test(`left ${state}, what was changed is kept, and the next challenge hands it out`, async (t) => {
    for (const [way, leave] of Object.entries(LEFT_BY)) {
      const f = actor(t);
      begin(f);
      await press(f, component(COMBO, "inventory"), CHANGED);
      const expected = drawn(f, COMBO);
      assert.equal(varbit(f, "pvptut_loadout_c_inv_06"), 0);
      leave(f);
      const g = actor(t);
      PlayerSave.fromPlayer(f.p).applyToPlayer(g.p);
      Session.end(g.p);
      Loadouts.open(g.p, 2);
      assert.deepEqual(drawn(g, COMBO), expected, `${way}: ${state}`);
      assert.deepEqual(drawn(g, EXPERT), drawn(opened(t), EXPERT), `${way}: the other tabs`);
      g.p.setLocation(new core.Location(BESIDE_PETE[0], BESIDE_PETE[1], 0));
      assert.ok(Session.start(g.p, Common.row(Combo.NAME), Combo.begin), `${way}: another challenge`);
      assert.equal(g.inv.getItems()[CHANGED]?.getId() > 0, false, `${way}: handed out as changed`);
      Session.end(g.p);
    }
  });
}

test("the first and last thing of every list fits every slot it can go in, and comes back from a save", async (t) => {
  const f = opened(t);
  for (const tab of [EXPERT, INTERMEDIATE, COMBO]) {
    const last = Math.max(...list(tab).keys());
    const [bag, menu] = [component(tab, "inventory"), component(tab, "menu")];
    for (const edge of [1, last]) {
      for (let slot = 0; slot < 28; slot++) await press(f, bag, slot);
      for (let slot = 0; slot < 28; slot++) await press(f, menu, edge);
      assert.deepEqual(all(f, tab), Array(28).fill(Number(list(tab).get(edge))), `${tab.name}: ${edge}`);
    }
    for (const [name, slot] of Object.entries(wornSlots)) {
      const wearable = [...list(tab)].filter(([, item]) => D().getItem(Number(item))?.params?.get(1564) === slot).map(([place]) => place);
      for (const edge of new Set([Math.min(...wearable), Math.max(...wearable)].filter(Number.isFinite))) {
        await dragOnto(f, menu, edge, component(tab, `slot${slot}`), 1);
        assert.equal(worn(f, tab, name), list(tab).get(edge), `${tab.name}: ${name} ${edge}`);
      }
    }
    const before = drawn(f, tab);
    for (const outside of [-1, 28, 65535]) {
      await press(f, bag, outside);
      await dragOnto(f, bag, 0, bag, outside);
      await dragOnto(f, bag, outside, bag, 0);
    }
    for (const outside of [-1, 0, last + 1, 65535]) await press(f, menu, outside);
    assert.deepEqual(drawn(f, tab), before, `${tab.name}: nothing outside the list or the slots does anything`);
    assert.equal(saved(f)[tab.name].inventory.length, 28);
    const g = actor(t);
    PlayerSave.fromPlayer(f.p).applyToPlayer(g.p);
    Loadouts.open(g.p);
    assert.deepEqual(drawn(g, tab), before, `${tab.name}: after a save`);
  }
});
