// Run after `yarn build`: node --test tests/boat-teleport-warning-items.test.cjs
// All Settings "Show warning when teleporting from your boat at sea" (471) for every kind of teleport the player picks:
// tablets and scrolls, jewellery and the other teleport items, capes, quest items and the spells outside the spell
// engine. Aboard your boat with the row on, each asks first and uses nothing up until the player says yes; with the
// row off, or ashore, each goes at once. Real engine: every plugin loaded, a real Player, the items' own handlers
// through PluginManager.emitItemAction and the real multi-choice prompt.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const TeleportWarning = require("../plugins/skills/sailing/TeleportWarning.Sailing");

let core;
let I;
let next = 9620;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  // As the server's start does: Sailing's own hooks (a teleport off your boat at sea sinks it).
  core.Sailing.initialize();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const START = [3200, 3200, 0];

/** A player at sea aboard their boat (with `aboard`), the warning row on (with `warning`). */
function actor(t, { aboard = true, warning = true } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("boatwarn" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  core.RegionManager.loadMapFiles(START[0], START[1]);
  p.setLocation(new core.Location(...START));
  p.needsPlacement = false;
  const conn = new ClientConnection(channel);
  conn.player = p;
  const messages = [];
  t.mock.method(p.getPacketSender(), "sendMessage", (m) => { messages.push(m); return p.getPacketSender(); });
  const state = { aboard };
  const aboardOf = core.Sailing.instanceAboard;
  // A stand-in boat (Sailing's own sinking is left to the real-boat tests below): every tile is its deck.
  const boat = { containsDeckTile: () => true };
  t.mock.method(core.Sailing, "instanceAboard", (player) => (player === p ? (state.aboard ? boat : undefined) : aboardOf.call(core.Sailing, player)));
  const teleports = [];
  const real = core.TeleportHandler.teleport;
  t.mock.method(core.TeleportHandler, "teleport", (...args) => {
    if (args[0] === p) {
      teleports.push(args[1]);
      state.aboard = false;
    }
    return real.apply(core.TeleportHandler, args);
  });
  // The row is ticked while the varbit is 0 (the default); 1 turns the warning off.
  if (!warning) p.getPacketSender().sendVarbit(TeleportWarning.WARNING_VARBIT, 1);
  t.after(() => { PM.emitPlayerLogout({ player: p, username: p.getUsername() }); core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex()); p.setRegistered(false); });
  return { t, p, conn, messages, state, teleports };
}

/** Whether the boat warning's message box is up (it comes before the question, as live). */
const boatBox = (f) => f.p.getDialogueManager().getCurrent()?.text === TeleportWarning.TEXT_BOX;
/** The pending question, past the boat warning's message box (continued, as the player does). */
const pending = (f) => {
  if (boatBox(f)) f.p.getDialogueManager().advance();
  return MultiChatboxPrompt.getPending(f.p);
};
const choose = (f, index) => MultiChatboxPrompt.handleInterfaceActionClick({ player: f.p, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, slot: index });
const settle = (ticks = 12) => { for (let i = 0; i < ticks; i++) core.TaskManager.process(); };
const carried = (f) => [...f.p.getInventory().getItems(), ...f.p.getEquipment().getItems()]
  .map((item) => (item && item.getId() > 0 ? `${item.getId()}x${item.getAmount()}` : "")).join(",");

/** The item's inventory option (or, `worn`, an option the cache gives it worn), through the item action hooks. */
function use(f, itemId, option, { worn = false } = {}) {
  const slot = f.p.getInventory().getSlotForItemId(itemId);
  assert.ok(slot >= 0, `carries ${itemId}`);
  const clickType = (core.CacheDefinitions.getItem(itemId).inventoryActions ?? []).indexOf(option) + 1;
  assert.ok(worn || clickType > 0, `the cache's ${option} option on ${itemId}`);
  PM.emitItemAction({ player: f.p, itemId, slot, item: f.p.getInventory().getItems()[slot], option, clickType, handled: false });
}

/** Picks the first destination when the item opened its chat menu before the warning. */
function menu(f) {
  if (pending(f) && pending(f).title !== TeleportWarning.QUESTION) pick(f, /./);
}

/** The item's chat menu (a destination, before the warning): picks the option matching `pattern`. */
function pick(f, pattern) {
  const menu = pending(f);
  assert.ok(menu, "the destination menu");
  const index = menu.options.findIndex((option) => pattern.test(option));
  assert.notEqual(index, -1, menu.options.join(" | "));
  choose(f, index + 1);
}

const questComplete = (keys) => PM.createApi("BoatTeleportWarningQuests" + next).onCustomEvent("quest:is-complete", (query) => {
  if (keys.includes(query.key)) query.complete = true;
});
/** Every Combat Achievements tier's rewards claimed, its points met, for one player. */
const caTiers = (player) => PM.createApi("BoatTeleportWarningTiers" + next).onCustomEvent("combat-achievements:tier", (query) => {
  if (query.player === player) Object.assign(query, { unlocked: true, claimed: true, currentThresholdMet: true });
});

/**
 * Each teleport: `give` sets the player up (and returns the item to use), `start` begins it up to the point the
 * teleport would go, and `went` says whether it went (default: TeleportHandler.teleport ran).
 */
const CASES = [
  {
    name: "a teleport tablet", give: (f) => give(f, I.VARROCK_TELEPORT, 2), start: (f, id) => use(f, id, "Break"),
  },
  {
    name: "a teleport scroll", give: (f) => give(f, I.NARDAH_TELEPORT, 2), start: (f, id) => use(f, id, "Teleport"),
  },
  {
    name: "an Oldak sphere (Dorgesh-kaan sphere)", give: (f) => give(f, I.DORGESH_KAAN_SPHERE, 2), start: (f, id) => use(f, id, "Break"),
  },
  {
    name: "teleport jewellery (amulet of glory)", give: (f) => give(f, I.AMULET_OF_GLORY_4_),
    start: (f, id) => { use(f, id, "Rub"); pick(f, /^Edgeville/); },
  },
  {
    name: "an enchanted lyre, before its strum", give: (f) => give(f, I.ENCHANTED_LYRE_2_), start: (f, id) => use(f, id, "Play"),
    went: (f) => { settle(3); return f.teleports.length > 0; }, // it casts three ticks after the strum starts
  },
  {
    name: "a ring of wealth", give: (f) => give(f, I.RING_OF_WEALTH_5_),
    start: (f, id) => { use(f, id, "Rub"); pick(f, /^Grand Exchange/); },
  },
  {
    name: "a skill cape", give: (f) => { f.p.getSkillManager().setMaxLevel(core.Skill.CRAFTING, 99); return give(f, I.CRAFTING_CAPE); },
    start: (f, id) => use(f, id, "Teleport"),
  },
  {
    name: "the music cape", give: (f) => {
      f.t.mock.method(require("../plugins/world/Progress.Music"), "allUnlocked", () => true);
      return give(f, I.MUSIC_CAPE);
    },
    start: (f, id) => use(f, id, "Teleport"),
  },
  {
    name: "a diary cloak", give: (f) => give(f, I.ARDOUGNE_CLOAK_1), start: (f, id) => use(f, id, "Monastery Teleport"),
  },
  {
    name: "a Ghommal's hilt",
    give: (f) => { caTiers(f.p); return give(f, I.GHOMMALS_HILT_1); }, start: (f, id) => use(f, id, "Trollheim"),
  },
  {
    name: "a Ghommal's avernic defender's Destinations", give: (f) => { caTiers(f.p); return give(f, I.GHOMMALS_AVERNIC_DEFENDER_6); },
    start: (f, id) => { use(f, id, "Destinations"); pick(f, /^Trollheim/); },
  },
  {
    name: "the Amulet of the Eye", give: (f) => give(f, I.AMULET_OF_THE_EYE), start: (f, id) => use(f, id, "Teleport"),
  },
  {
    name: "the ectophial", give: (f) => give(f, I.ECTOPHIAL), start: (f, id) => use(f, id, "Empty"),
    went: (f) => f.p.getInventory().contains(I.ECTOPHIAL_2),
  },
  {
    name: "a royal seed pod", give: (f) => give(f, I.ROYAL_SEED_POD), start: (f, id) => use(f, id, "Commune"),
  },
  {
    name: "a grand seed pod", give: (f) => give(f, I.GRAND_SEED_POD), start: (f, id) => use(f, id, "Squash"),
  },
  {
    name: "a teleport crystal", give: (f) => give(f, I.TELEPORT_CRYSTAL_1_), start: (f, id) => use(f, id, "Lletya"),
  },
  {
    name: "a teleport crystal to Prifddinas", give: (f) => { questComplete(["song_of_the_elves"]); return give(f, I.TELEPORT_CRYSTAL_5_); },
    start: (f, id) => use(f, id, "Prifddinas"),
  },
  {
    name: "an Iorwerth camp teleport", give: (f) => give(f, I.IORWERTH_CAMP_TELEPORT, 2), start: (f, id) => use(f, id, "Teleport"),
  },
  {
    name: "a Drakan's medallion", give: (f) => { questComplete(["sins_of_the_father"]); return give(f, I.DRAKANS_MEDALLION); },
    start: (f, id) => { use(f, id, "Teleport"); pick(f, /^Ver Sinhaza/); },
  },
  {
    name: "the Sailing cape", give: (f) => give(f, I.SAILING_CAPE),
    start: (f, id) => { use(f, id, "Teleport"); pick(f, /Pandemonium/); },
  },
  {
    name: "a charged item (giantsoul amulet)", give: (f) => charged(f, I.GIANTSOUL_AMULET, "giantsoul-amulet:charges", 5),
    start: (f, id) => { use(f, id, "Rub"); pick(f, /./); },
  },
  {
    name: "the sailors' amulet", give: (f) => charged(f, I.SAILORS_AMULET, "sailors-amulet:charges", 5),
    start: (f, id) => use(f, id, "The Pandemonium", { worn: true }),
  },
  {
    name: "Xeric's talisman", give: (f) => charged(f, I.XERICS_TALISMAN, "xerics-talisman:charges", 5),
    start: (f, id) => { use(f, id, "Rub"); pick(f, /Lookout/); },
  },
  {
    name: "a ring of shadows", give: (f) => charged(f, I.RING_OF_SHADOWS, "ring-of-shadows:charges", 5),
    start: (f, id) => { use(f, id, "Teleport"); pick(f, /./); },
  },
  {
    name: "a cowbell amulet", give: (f) => charged(f, I.COWBELL_AMULET_2, "cowbell-amulet:charges", 5),
    start: (f, id) => use(f, id, "Teleport", { worn: true }),
  },
  {
    name: "the Chronicle", give: (f) => { f.p.setAttribute("chronicle:charges", 5); return give(f, I.CHRONICLE); },
    start: (f, id) => use(f, id, "Teleport"),
  },
  {
    name: "the Camulet", give: (f) => give(f, I.CAMULET), start: (f, id) => { use(f, id, "Rub"); menu(f); },
  },
  {
    name: "the skull sceptre", give: (f) => give(f, I.SKULL_SCEPTRE), start: (f, id) => use(f, id, "Invoke"),
  },
  {
    name: "a quetzal whistle", give: (f) => {
      f.p.setAttribute("quetzals:whistle-charges", { basic: 5 });
      f.p.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId("settings_quetzalwhistle_default_tp"), 1);
      return give(f, I.BASIC_QUETZAL_WHISTLE);
    },
    start: (f, id) => use(f, id, "Signal"),
    went: (f) => { settle(); return f.p.getLocation().getX() !== START[0]; },
  },
  {
    name: "a Hallowed crystal shard", give: (f) => { questComplete(["sins_of_the_father"]); return give(f, I.HALLOWED_CRYSTAL_SHARD, 2); },
    start: (f, id) => use(f, id, "Activate"),
  },
  {
    name: "the Archivist's folio", give: (f) => charged(f, I.ARCHIVISTS_FOLIO, "fractured-archive:folio-charges", 5),
    start: (f, id) => use(f, id, "Read"),
  },
  {
    name: "a teleport scroll with its own plugin (Guthixian temple teleport)",
    give: (f) => { questComplete(["while_guthix_sleeps"]); return give(f, 29684, 2); }, start: (f, id) => use(f, id, "Teleport"),
  },
  {
    name: "the escape crystal's Teleport (where it works: a Hardcore World)", give: (f) => {
      escapeAnywhere();
      return give(f, require("../plugins/items/escapecrystal/Common.EscapeCrystal").crystalId());
    },
    start: (f, id) => use(f, id, "Teleport"),
    went: (f) => f.p.getLocation().getX() !== START[0],
  },
  {
    name: "a league relic's teleport item (the relics' shared teleport, using up what it spends as it starts)",
    give: (f) => give(f, I.COINS, 1),
    start: (f) => require("../plugins/modes/leaguerelics/Teleports.LeagueRelics").go(f.p, "boat-warning",
      { label: "Lumbridge", location: new core.Location(3222, 3218, 0), remember: false },
      { onStart: () => f.p.getInventory().deleteNumber(I.COINS, 1) }),
  },
  {
    name: "a Lunar teleport spell", give: (f) => {
      questComplete(["lunar_diplomacy", "dream_mentor"]);
      return caster(f, core.MagicSpellbook.LUNAR, [[9075, 10], [563, 10], [557, 10], [555, 10], [554, 10]]);
    },
    start: (f) => cast(f, "Moonclan Teleport"),
  },
  {
    name: "an Arceuus teleport spell", give: (f) => caster(f, core.MagicSpellbook.ARCEUUS, [[563, 10], [557, 10]]),
    start: (f) => cast(f, "Arceuus Library Teleport"),
  },
  {
    name: "a home teleport", give: (f) => caster(f, core.MagicSpellbook.NORMAL, []), start: (f) => cast(f, "Lumbridge Home Teleport"),
    went: (f) => { settle(40); return f.p.getLocation().getX() !== START[0]; },
  },
];

let anywhere = false;
/** The escape crystal works anywhere a teleport is allowed, as on a Hardcore World. */
function escapeAnywhere() {
  if (anywhere) return;
  anywhere = true;
  PM.createApi("BoatTeleportWarningEscape").onCustomEvent("escape-crystal:anywhere", (query) => { query.allowed = true; });
}

function give(f, itemId, amount = 1) {
  f.p.getInventory().add(new core.Item(itemId, amount), false);
  return itemId;
}

function charged(f, itemId, key, charges) {
  give(f, itemId);
  f.p.getInventory().getItems()[f.p.getInventory().getSlotForItemId(itemId)].setMetaValue(key, charges);
  return itemId;
}

function caster(f, book, runes) {
  f.p.setSpellbook(book);
  f.p.getSkillManager().setMaxLevels(core.Skill.MAGIC, 99, false);
  f.p.getSkillManager().setCurrentLevel(core.Skill.MAGIC, 99, false);
  f.p.getSkillManager().setMaxLevels(core.Skill.DEFENCE, 99, false);
  f.p.getSkillManager().setCurrentLevel(core.Skill.DEFENCE, 99, false);
  for (const [id, amount] of runes) give(f, id, amount);
  return -1;
}

/** The spell's own button on the spellbook, as the client's click is. */
async function cast(f, name) {
  const spell = core.CacheDefinitions.getSpellByName(name);
  assert.ok(spell, name);
  const { widgetId } = spell;
  await f.conn.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, slot: -1, buttonNum: 1 }]);
  f.conn.processTurnPackets();
}

for (const teleport of CASES) {
  test(`${teleport.name} aboard your boat asks first with the warning on, uses nothing on no, and goes on yes`, async (t) => {
    const f = actor(t);
    const went = () => (teleport.went ? teleport.went(f) : f.teleports.length > 0);
    const id = teleport.give(f);
    const before = carried(f);
    await teleport.start(f, id);
    assert.equal(pending(f)?.title, TeleportWarning.QUESTION, `the warning (${f.messages.join(" | ")})`);
    assert.equal(went(), false, "not gone yet");
    assert.equal(carried(f), before, "nothing used up yet");
    choose(f, 3);
    settle();
    assert.equal(went(), false, "no: stays aboard");
    assert.equal(carried(f), before, "no: nothing used up");

    await teleport.start(f, id);
    assert.equal(pending(f)?.title, TeleportWarning.QUESTION);
    choose(f, 1);
    assert.equal(went(), true, `yes: the teleport goes (${f.messages.join(" | ")})`);
  });

  test(`${teleport.name} goes at once with the warning off, or ashore`, async (t) => {
    for (const setup of [{ warning: false }, { aboard: false }]) {
      const f = actor(t, setup);
      const id = teleport.give(f);
      await teleport.start(f, id);
      assert.notEqual(pending(f)?.title, TeleportWarning.QUESTION, JSON.stringify(setup));
      assert.equal(teleport.went ? teleport.went(f) : f.teleports.length > 0, true, `${JSON.stringify(setup)}: ${f.messages.join(" | ")}`);
    }
  });
}

test("a tablet's yes still goes when the player gained an item while the warning was open (a catch, salvage)", (t) => {
  const f = actor(t);
  give(f, I.VARROCK_TELEPORT, 2);
  use(f, I.VARROCK_TELEPORT, "Break");
  assert.equal(pending(f)?.title, TeleportWarning.QUESTION);
  give(f, I.RAW_SHRIMPS);
  choose(f, 1);
  assert.equal(f.teleports.length, 1);
});

test("a tablet's yes does nothing once the tablet has gone", (t) => {
  const f = actor(t);
  give(f, I.VARROCK_TELEPORT);
  use(f, I.VARROCK_TELEPORT, "Break");
  assert.equal(pending(f)?.title, TeleportWarning.QUESTION);
  f.p.getInventory().deleteNumber(I.VARROCK_TELEPORT, 1);
  choose(f, 1);
  assert.equal(f.teleports.length, 0);
});

test("a Lunar group teleport asks a passenger aboard their own boat before taking them, and takes them on yes", async (t) => {
  const passenger = actor(t);
  const casterPlayer = actor(t, { aboard: false });
  const spell = core.LunarSpells.GROUP_TELEPORTS.get("tele group catherby");
  t.mock.method(spell, "pay", () => true);
  t.mock.method(spell, "castable", () => true);
  t.mock.method(core.LunarSpells, "forNearbyPlayers", (source, radius, visit) => visit(passenger.p));
  core.LunarSpells.castGroupTeleport(casterPlayer.p, spell);
  assert.equal(casterPlayer.teleports.length, 1, "the caster goes");
  assert.equal(passenger.teleports.length, 0, "the passenger is asked first");
  assert.equal(passenger.p.getInterfaceId(), 326, "whether they wish to be teleported");
  const accept = core.CacheDefinitions.getComponentId("teleport_other:teleport_accept");
  await passenger.conn.dispatch([{ type: "widget_action", widgetId: accept, groupId: accept >>> 16, childId: accept & 65535, buttonNum: 1 }]);
  passenger.conn.processTurnPackets();
  assert.equal(passenger.teleports.length, 0, "then about their boat");
  assert.equal(pending(passenger)?.title, TeleportWarning.QUESTION);
  choose(passenger, 1);
  assert.equal(passenger.teleports.length, 1);
});

test("Teleother asks a target aboard their boat before taking them, and takes them on yes", async (t) => {
  const target = actor(t);
  const caster = actor(t, { aboard: false });
  caster.p.setSpellbook(core.MagicSpellbook.NORMAL);
  caster.p.getSkillManager().setMaxLevels(core.Skill.MAGIC, 99, false);
  caster.p.getSkillManager().setCurrentLevel(core.Skill.MAGIC, 99, false);
  for (const [id, amount] of [[563, 10], [566, 10], [557, 10]]) {
    caster.p.getInventory().add(new core.Item(id, amount), false);
  }
  const players = [caster.p, target.p];
  t.mock.method(core.World, "getPlayers", () => ({
    get: (index) => players[index],
    forEach: (fn) => players.forEach(fn),
    [Symbol.iterator]: function* () { yield* players; },
  }));
  const spell = core.CacheDefinitions.getSpellByName("Teleother Lumbridge");
  await caster.conn.dispatch([{
    type: "spell_on_player",
    targetIndex: 1,
    spellWidget: spell.widgetId,
    spellChild: spell.widgetId & 65535,
    spellItemId: spell.itemId,
  }]);
  caster.conn.processTurnPackets();
  assert.equal(target.p.getInterfaceId(), 326, target.messages.join(" | "));
  assert.equal(target.teleports.length, 0);
  const accept = core.CacheDefinitions.getComponentId("teleport_other:teleport_accept");
  await target.conn.dispatch([{
    type: "widget_action",
    widgetId: accept,
    groupId: accept >>> 16,
    childId: accept & 65535,
    buttonNum: 1,
  }]);
  target.conn.processTurnPackets();
  assert.equal(pending(target)?.title, TeleportWarning.QUESTION, target.messages.join(" | "));
  assert.equal(target.teleports.length, 0);
  choose(target, 1);
  assert.equal(target.teleports.length, 1);
});

test("the escape crystal's Auto-afk and ring of life still save the player at once, aboard with the warning on", (t) => {
  const f = actor(t);
  escapeAnywhere();
  const Activation = require("../plugins/items/escapecrystal/Activation.EscapeCrystal");
  give(f, require("../plugins/items/escapecrystal/Common.EscapeCrystal").crystalId());
  assert.equal(Activation.activate(f.p, "ring", 10), true);
  assert.notEqual(pending(f)?.title, TeleportWarning.QUESTION);
  assert.notEqual(f.p.getLocation().getX(), START[0], "saved at once");
});

// ---------------------------------------------------------------- what the teleport spends, at the yes

const GIANTSOUL_CHARGES = "giantsoul-amulet:charges";
const chargesOf = (item) => item.getMetaValue(GIANTSOUL_CHARGES);

/** A giantsoul amulet rubbed aboard, its lair picked: the warning is up. */
function rubbedGiantsoul(t) {
  const f = actor(t);
  charged(f, I.GIANTSOUL_AMULET, GIANTSOUL_CHARGES, 5);
  const amulet = f.p.getInventory().getItems()[f.p.getInventory().getSlotForItemId(I.GIANTSOUL_AMULET)];
  use(f, I.GIANTSOUL_AMULET, "Rub");
  pick(f, /./);
  assert.equal(pending(f)?.title, TeleportWarning.QUESTION);
  return { f, amulet };
}

test("a charged item worn while the warning is open pays from the worn copy on yes", (t) => {
  const { f, amulet } = rubbedGiantsoul(t);
  // Wearing it puts a copy in the slot (with its own charges), as equipping does.
  const worn = amulet.clone();
  f.p.getInventory().deleteNumber(I.GIANTSOUL_AMULET, 1);
  f.p.getEquipment().setItem(core.Equipment.AMULET_SLOT, worn);
  choose(f, 1);
  assert.equal(f.teleports.length, 1, `it goes (${f.messages.join(" | ")})`);
  assert.equal(chargesOf(worn), 4, "the amulet the player wears paid");
});

test("a charged item gone by the yes stays: no teleport, and the player is told", (t) => {
  const { f, amulet } = rubbedGiantsoul(t);
  f.p.getInventory().deleteNumber(I.GIANTSOUL_AMULET, 1);
  choose(f, 1);
  assert.equal(f.teleports.length, 0);
  assert.ok(f.messages.includes("You no longer have the item you were teleporting with."), f.messages.join(" | "));
});

test("a charged item emptied by the yes (Uncharge meanwhile) doesn't teleport for free", (t) => {
  const { f, amulet } = rubbedGiantsoul(t);
  amulet.setMetaValue(GIANTSOUL_CHARGES, 0);
  choose(f, 1);
  assert.equal(f.teleports.length, 0);
});

test("anything else used up while the warning is open doesn't cancel the yes (food eaten, salvage deposited)", (t) => {
  const f = actor(t);
  give(f, I.VARROCK_TELEPORT, 2);
  give(f, I.SHRIMPS);
  use(f, I.VARROCK_TELEPORT, "Break");
  assert.equal(pending(f)?.title, TeleportWarning.QUESTION);
  f.p.getInventory().deleteNumber(I.SHRIMPS, 1);
  choose(f, 1);
  assert.equal(f.teleports.length, 1);
});

test("a teleport item that is used up (a scroll) and gone by the yes stays, and the player is told", (t) => {
  const f = actor(t);
  give(f, I.NARDAH_TELEPORT);
  use(f, I.NARDAH_TELEPORT, "Teleport");
  assert.equal(pending(f)?.title, TeleportWarning.QUESTION);
  f.p.getInventory().deleteNumber(I.NARDAH_TELEPORT, 1);
  choose(f, 1);
  assert.equal(f.teleports.length, 0);
  assert.ok(f.messages.includes("You no longer have the item you were teleporting with."), f.messages.join(" | "));
});

// ---------------------------------------------------------------- combat begun while the warning is open

test("a home teleport refuses on a yes once combat has begun while the warning was open", async (t) => {
  const f = actor(t);
  caster(f, core.MagicSpellbook.NORMAL, []);
  await cast(f, "Lumbridge Home Teleport");
  assert.equal(pending(f)?.title, TeleportWarning.QUESTION);
  t.mock.method(core.CombatFactory, "inCombat", (player) => player === f.p);
  choose(f, 1);
  settle(40);
  assert.equal(f.p.getLocation().getX(), START[0], "stays");
  assert.ok(f.messages.includes("You can't use this spell during combat."), f.messages.join(" | "));
});

function leagueArea() {
  const Common = require("../plugins/modes/leagueareas/Common.LeagueAreaUnlocks");
  const Teleport = require("../plugins/modes/leagueareas/Teleport.LeagueAreaUnlocks");
  const type = Number(Object.keys(Common.data.leagues)[0]);
  return { Common, cast: (player) => Teleport.cast(player, type, { teleport: { x: 3222, y: 3218, z: 0 } }) };
}

test("a league area teleport refuses on a yes once combat has begun while the warning was open", (t) => {
  const f = actor(t);
  const { Common, cast: areaCast } = leagueArea();
  assert.equal(areaCast(f.p), true);
  assert.equal(pending(f)?.title, TeleportWarning.QUESTION);
  t.mock.method(core.CombatFactory, "inCombat", (player) => player === f.p);
  choose(f, 1);
  settle(40);
  assert.equal(f.p.getLocation().getX(), START[0], "stays");
  assert.ok(f.messages.includes(Common.message("inCombat")), f.messages.join(" | "));
});

test("a league area teleport goes on a yes when out of combat", (t) => {
  const f = actor(t);
  leagueArea().cast(f.p);
  assert.equal(pending(f)?.title, TeleportWarning.QUESTION);
  choose(f, 1);
  settle(40);
  assert.notEqual(f.p.getLocation().getX(), START[0]);
});

// ---------------------------------------------------------------- a real boat at sea

/** A real sloop of the player's, boarded at the Pandemonium (`guests` board it there too), then out to open sea. */
function atSea(f, guests = []) {
  core.Sailing.giveBoat(f.p, "sloop", "the_pandemonium");
  assert.equal(core.Sailing.board(f.p, "the_pandemonium"), null, "boards");
  const boat = core.Sailing.instanceAboard(f.p);
  assert.ok(boat, "aboard");
  const { landing } = core.Sailing.getDock("the_pandemonium");
  for (const guest of guests) {
    guest.p.setLocation(new core.Location(landing.x, landing.y, landing.z));
    const refusal = core.Sailing.boardAsGuest(guest.p, f.p, "the_pandemonium", 5);
    assert.equal(refusal, null, `boards as a guest: ${JSON.stringify(refusal)}`);
    guest.p.needsPlacement = false;
  }
  core.BoatManager.teleport(boat, { fineX: 3035 * 128, fineY: 2915 * 128 });
  // The move aboard is placed on the next tick, as the world would.
  f.p.needsPlacement = false;
  return boat;
}

/** A player with no mocked boat: the real Sailing state decides. */
function sailor(t, { warning = true } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("sailor" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  core.RegionManager.loadMapFiles(3035, 2915);
  p.setLocation(new core.Location(...START));
  p.needsPlacement = false;
  const messages = [];
  t.mock.method(p.getPacketSender(), "sendMessage", (m) => { messages.push(m); return p.getPacketSender(); });
  // The row is ticked while the varbit is 0 (the default); 1 turns the warning off.
  if (!warning) p.getPacketSender().sendVarbit(TeleportWarning.WARNING_VARBIT, 1);
  t.after(() => { PM.emitPlayerLogout({ player: p, username: p.getUsername() }); core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex()); p.setRegistered(false); });
  return { t, p, messages, teleports: [] };
}

const owned = (f) => f.p.getSailing().boats[0];

test("aboard a real boat at sea: a tablet asks; no keeps the boat and the tablet, yes teleports and the boat is lost at sea", (t) => {
  const f = sailor(t);
  atSea(f);
  give(f, I.VARROCK_TELEPORT);
  use(f, I.VARROCK_TELEPORT, "Break");
  assert.equal(pending(f)?.title, TeleportWarning.QUESTION, f.messages.join(" | ") + " busy=" + f.p.busy() + " status=" + f.p.status + " iface=" + f.p.getInterfaceId?.());
  choose(f, 3); // No, stay on the boat.
  settle();
  assert.ok(core.Sailing.instanceAboard(f.p), "no: still aboard");
  assert.notEqual(owned(f).location.kind, "sunk");
  assert.equal(f.p.getInventory().getAmount(I.VARROCK_TELEPORT), 1, "no: the tablet kept");

  use(f, I.VARROCK_TELEPORT, "Break");
  assert.equal(pending(f)?.title, TeleportWarning.QUESTION);
  choose(f, 1);
  settle();
  assert.equal(core.Sailing.instanceAboard(f.p), undefined, "yes: off the boat");
  assert.equal(owned(f).location.kind, "sunk", "the boat is lost at sea");
  assert.equal(f.p.getInventory().getAmount(I.VARROCK_TELEPORT), 0, "the tablet used");
  assert.ok(Math.abs(f.p.getLocation().getX() - 3213) <= 2, `in Varrock (${f.p.getLocation().getX()})`);
});

test("aboard a real boat at sea with the warning off, a tablet teleports at once and the boat is lost", (t) => {
  const f = sailor(t, { warning: false });
  atSea(f);
  give(f, I.VARROCK_TELEPORT);
  use(f, I.VARROCK_TELEPORT, "Break");
  assert.notEqual(pending(f)?.title, TeleportWarning.QUESTION);
  settle();
  assert.equal(owned(f).location.kind, "sunk");
});

test("aboard a real boat at sea, an item teleport (glory) asks before it goes", (t) => {
  const f = sailor(t);
  atSea(f);
  give(f, I.AMULET_OF_GLORY_4_);
  use(f, I.AMULET_OF_GLORY_4_, "Rub");
  pick(f, /^Edgeville/);
  assert.equal(pending(f)?.title, TeleportWarning.QUESTION);
  choose(f, 3); // No, stay on the boat.
  settle();
  assert.ok(core.Sailing.instanceAboard(f.p), "no: still aboard");
  assert.equal(f.p.getInventory().contains(I.AMULET_OF_GLORY_4_), true, "no charge used");
});

test("a guest on someone else's boat isn't asked: their own boat isn't the one at risk", (t) => {
  const owner = sailor(t);
  const guest = sailor(t);
  atSea(owner, [guest]);
  assert.ok(core.Sailing.guestBoat(guest.p), "aboard as a guest");
  give(guest, I.VARROCK_TELEPORT);
  use(guest, I.VARROCK_TELEPORT, "Break");
  assert.notEqual(pending(guest)?.title, TeleportWarning.QUESTION);
});

test("the escape crystal's Teleport reports what happened: saved at once ashore, not yet while the warning asks", (t) => {
  escapeAnywhere();
  const Activation = require("../plugins/items/escapecrystal/Activation.EscapeCrystal");
  const crystal = require("../plugins/items/escapecrystal/Common.EscapeCrystal").crystalId();
  const ashore = actor(t, { aboard: false });
  give(ashore, crystal);
  assert.equal(Activation.activate(ashore.p, "teleport"), true, "ashore: saved");
  const aboard = actor(t);
  give(aboard, crystal);
  assert.equal(Activation.activate(aboard.p, "teleport"), false, "asked: not saved yet");
  assert.equal(pending(aboard)?.title, TeleportWarning.QUESTION);
  assert.equal(aboard.p.getInventory().contains(crystal), true, "the crystal kept until the yes");
});

test("a Lunar teleport the player can't cast (no runes, or under 40 Defence) says why and doesn't ask, aboard with the warning on", async (t) => {
  questComplete(["lunar_diplomacy", "dream_mentor"]);
  const noRunes = actor(t);
  caster(noRunes, core.MagicSpellbook.LUNAR, []);
  await cast(noRunes, "Moonclan Teleport");
  assert.notEqual(pending(noRunes)?.title, TeleportWarning.QUESTION, "not asked");
  assert.ok(noRunes.messages.length > 0, "told why");
  assert.equal(noRunes.teleports.length, 0);

  const weak = actor(t);
  caster(weak, core.MagicSpellbook.LUNAR, [[9075, 10], [563, 10], [557, 10], [555, 10], [554, 10]]);
  weak.p.getSkillManager().setMaxLevels(core.Skill.DEFENCE, 1, false);
  await cast(weak, "Moonclan Teleport");
  assert.notEqual(pending(weak)?.title, TeleportWarning.QUESTION, "not asked");
  assert.ok(weak.messages.includes("You need at least level 40 Defence to cast Lunar spells."), weak.messages.join(" | "));
});

// ---------------------------------------------------------------- an item moved to another slot while the warning asks

const slotOf = (f, id) => f.p.getInventory().getSlotForItemId(id);
/** Moves the item to the last inventory slot, as dragging it there does. */
function drag(f, id) {
  const from = slotOf(f, id);
  const to = f.p.getInventory().capacity() - 1;
  f.p.getInventory().swap(from, to);
  assert.equal(slotOf(f, id), to, "moved");
}

test("a revenant cave teleport asks its own question, then the boat warning; moved to another slot meanwhile, yes still teleports and uses it", (t) => {
  const f = actor(t);
  give(f, I.REVENANT_CAVE_TELEPORT, 2);
  use(f, I.REVENANT_CAVE_TELEPORT, "Teleport");
  assert.notEqual(pending(f)?.title, TeleportWarning.QUESTION, "its own question first");
  choose(f, 1);
  assert.equal(pending(f)?.title, TeleportWarning.QUESTION, "then the boat warning");
  drag(f, I.REVENANT_CAVE_TELEPORT);
  choose(f, 1);
  assert.equal(f.teleports.length, 1, `it goes (${f.messages.join(" | ")})`);
  assert.equal(f.p.getInventory().getAmount(I.REVENANT_CAVE_TELEPORT), 1, "one scroll used");
});

test("a revenant cave teleport goes at once after its own question with the warning off", (t) => {
  const f = actor(t, { warning: false });
  give(f, I.REVENANT_CAVE_TELEPORT);
  use(f, I.REVENANT_CAVE_TELEPORT, "Teleport");
  choose(f, 1);
  assert.notEqual(pending(f)?.title, TeleportWarning.QUESTION);
  assert.equal(f.teleports.length, 1);
});

test("the ectophial moved to another slot while the warning asks still pours on yes", (t) => {
  const f = actor(t);
  give(f, I.ECTOPHIAL);
  use(f, I.ECTOPHIAL, "Empty");
  assert.equal(pending(f)?.title, TeleportWarning.QUESTION);
  drag(f, I.ECTOPHIAL);
  choose(f, 1);
  assert.equal(f.p.getInventory().contains(I.ECTOPHIAL_2), true, "poured");
  assert.equal(f.p.getInventory().contains(I.ECTOPHIAL), false);
});

// ---------------------------------------------------------------- the row's own sense

test("row 471 is ticked while varbit 16620 is 0 (struct param 1084): a new account is warned, and unticking it stops the warning", (t) => {
  const struct = (() => {
    for (let id = 0; id < 20000; id++) {
      let params;
      try { params = core.CacheDefinitions.getStructParams(id); } catch { continue; }
      if (params?.get?.(1077) === 471) return params;
    }
    return null;
  })();
  assert.ok(struct, "row 471's setting struct");
  assert.equal(struct.get(1084), 1, "ticked while its varbit is 0");

  const fresh = actor(t);
  assert.equal(fresh.p.getPacketSender().getVarbit(TeleportWarning.WARNING_VARBIT), 0, "a new account's varbit");
  give(fresh, I.VARROCK_TELEPORT);
  use(fresh, I.VARROCK_TELEPORT, "Break");
  assert.equal(pending(fresh)?.title, TeleportWarning.QUESTION, "warned by default");

  const unticked = actor(t, { warning: false });
  give(unticked, I.VARROCK_TELEPORT);
  use(unticked, I.VARROCK_TELEPORT, "Break");
  assert.notEqual(pending(unticked)?.title, TeleportWarning.QUESTION);
  assert.equal(unticked.teleports.length, 1, "unticked: goes at once");
});

// ---------------------------------------------------------------- the warning as live shows it

test("the warning is live's: the message box (and its mesbox line) first, then the question with its three options", (t) => {
  const f = actor(t);
  const mesbox = [];
  t.mock.method(f.p.getPacketSender(), "sendTypedMessage", (type, text) => { mesbox.push([type, text]); return f.p.getPacketSender(); });
  give(f, I.VARROCK_TELEPORT);
  use(f, I.VARROCK_TELEPORT, "Break");
  assert.equal(boatBox(f), true, "the message box first");
  assert.equal(MultiChatboxPrompt.getPending(f.p), null, "no question until it is continued");
  assert.deepEqual(mesbox, [[core.ChatType.MESBOX, TeleportWarning.TEXT]], "its mesbox chat line");
  f.p.getDialogueManager().advance();
  assert.deepEqual(MultiChatboxPrompt.getPending(f.p), {
    title: "Accept that your boat will be lost at sea?",
    options: ["Yes, teleport away from it.", "Yes, teleport away and don't ask this again.", "No, stay on the boat."],
  });
  assert.equal(f.teleports.length, 0);
});

test("\"Yes, teleport away and don't ask this again.\" teleports and unticks the row, so the next teleport aboard doesn't ask", (t) => {
  const f = actor(t);
  give(f, I.VARROCK_TELEPORT, 2);
  use(f, I.VARROCK_TELEPORT, "Break");
  pending(f);
  choose(f, 2);
  assert.equal(f.teleports.length, 1, "it goes");
  assert.equal(f.p.getPacketSender().getVarbit(TeleportWarning.WARNING_VARBIT), 1, "row 471 unticked");
  assert.equal(TeleportWarning.warns(f.p), false);
  settle();
  f.p.needsPlacement = false; // landed: placed, as the next world tick would
  f.state.aboard = true;
  use(f, I.VARROCK_TELEPORT, "Break");
  assert.equal(boatBox(f), false);
  assert.notEqual(MultiChatboxPrompt.getPending(f.p)?.title, TeleportWarning.QUESTION);
  assert.equal(f.teleports.length, 2, "the next one goes at once");
});

const drainStaleReply = require("./helpers/queued-teleport-reply.cjs");
const boatContinue = { type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 };
const boatYes = { type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 };
const chargesKey = "ring-of-elements:charges";

async function replyToBoat(f, reply) {
  await f.conn.dispatch([reply]);
  f.conn.processTurnPackets();
}

for (const [piece, destination, slot, spent] of [
  ["AMULET_OF_GLORY_4_", "Edgeville", "AMULET_SLOT", "AMULET_OF_GLORY_3_"],
  ["RING_OF_WEALTH_5_", "Grand Exchange", "RING_SLOT", "RING_OF_WEALTH_4_"],
  ["RING_OF_THE_ELEMENTS_4", "Air Altar", "RING_SLOT", "RING_OF_THE_ELEMENTS"],
]) {
  function open(f) {
    use(f, I[piece], "Rub");
    pick(f, new RegExp("^" + destination));
    assert.ok(boatBox(f));
  }

  function start(t) {
    const f = actor(t);
    f.p.setAttribute(chargesKey, 1);
    give(f, I[piece]);
    open(f);
    return f;
  }

  const button = { type: "widget_action", groupId: 219, childId: 1, widgetId: boatYes.widgetId,
    slot: 1, itemId: -1, buttonNum: 1, opId: 1 };
  const continueButton = { ...button, groupId: 229, childId: 4, widgetId: boatContinue.widgetId, slot: -1 };
  for (const reply of [boatContinue, continueButton]) {
    test(piece + " leaves a replacement statement open after queued " + reply.type, async t => {
      const f = start(t), { p, conn } = f;
      const sender = p.getPacketSender();
      const chatbox = () => sender.getSubInterfaceAt((162 << 16) | 568);
      const warning = chatbox();
      await conn.dispatch([reply]);
      p.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(
        new core.StatementDialogue(0, "Unrelated statement"),
        new core.EndDialogue(1),
      ));
      const replacement = chatbox();
      assert.equal(replacement.groupId, 229);
      assert.notEqual(replacement, warning);
      conn.processTurnPackets();
      assert.equal(chatbox(), replacement);
      await replyToBoat(f, boatContinue);
      assert.notEqual(sender.getChatboxGroupId(), 229);
      assert.equal(f.teleports.length, 0);
    });
  }

  for (const reply of [boatYes, button]) {
    test("Native replacement ignores " + reply.type + " from " + piece, async t => {
      const f = start(t), { p, conn } = f;
      await replyToBoat(f, boatContinue);
      await conn.dispatch([reply]);
      let selections = 0;
      const chain = new core.DialogueChainBuilder().add(new core.OptionDialogue(0, {
        executeOption() { selections++; },
      }, "Yes", "No"));
      p.getDialogueManager().startDialogues(chain, {});
      conn.processTurnPackets();
      assert.equal(selections, 0);
      await replyToBoat(f, reply);
      assert.equal(selections, 1);
    });
  }

  for (const group of [229, 219]) {
    const statement = group === 229;
    const reply = statement ? boatContinue : boatYes;
    for (const worn of [false, true]) {
      for (const transfer of [false, true]) {
        const action = transfer ? "moves" : "disappears";
        test("Boat spare stays intact when " + piece + " " + action + " from " +
          (worn ? "equipment" : "inventory") + " at " + group, async t => {
          const f = actor(t), { p } = f;
          const id = I[piece], equipment = p.getEquipment(), inventory = p.getInventory();
          const index = core.Equipment[slot];
          p.setAttribute(chargesKey, 2);
          if (!worn) give(f, id);
          give(f, id);
          const spare = inventory.getItems()[worn ? 0 : 1];
          if (worn) {
            equipment.setItem(index, new core.Item(id, 1));
            PM.emitItemAction({ player: p, itemId: id, item: equipment.get(index), slot: index,
              interfaceId: core.Equipment.INVENTORY_INTERFACE_ID, option: destination,
              clickType: 3, handled: false });
            assert.ok(boatBox(f));
          } else open(f);
          if (!statement) await replyToBoat(f, boatContinue);
          await f.conn.dispatch([reply]);
          if (worn) equipment.setItem(index, new core.Item(-1, 0));
          else inventory.deleteNumber(id, 1);
          const target = worn ? inventory : equipment, targetSlot = worn ? 1 : index;
          if (transfer) target.setItem(targetSlot, new core.Item(id, 1));
          f.conn.processTurnPackets();
          if (statement && transfer) await replyToBoat(f, boatYes);
          assert.equal(f.teleports.length, transfer ? 1 : 0);
          settle();
          assert.ok(inventory.getItems().includes(spare));
          assert.equal(spare.getId(), id);
          const elements = piece === "RING_OF_THE_ELEMENTS_4";
          assert.equal(p.getAttribute(chargesKey), elements && transfer ? 1 : 2);
          if (transfer) assert.equal(target.get(targetSlot).getId(), elements ? id : I[spent]);
          else assert.equal(MultiChatboxPrompt.getPending(p), null);
        });
      }
    }

    test(piece + " keeps a replacement boat prompt usable at " + group, async t => {
      const f = start(t);
      if (!statement) await replyToBoat(f, boatContinue);
      await f.conn.dispatch([reply]);
      open(f);
      if (!statement) f.p.getDialogueManager().advance();
      drainStaleReply(t, f.conn, group);
      assert.equal(f.teleports.length, 0);
      if (statement) {
        assert.ok(boatBox(f));
        await replyToBoat(f, boatContinue);
      }
      assert.equal(MultiChatboxPrompt.getPending(f.p)?.title, TeleportWarning.QUESTION);
      await replyToBoat(f, boatYes);
      assert.equal(f.teleports.length, 1);
    });

    for (const reason of ["force", "leaving", "shutdown", "duplicate", "lost item"]) {
      test(piece + " rejects a boat reply at " + group + " after " + reason, async t => {
        const f = start(t), { p } = f;
        if (!statement) await replyToBoat(f, boatContinue);
        assert.equal(p.getPacketSender().getChatboxGroupId(), group);
        await f.conn.dispatch([statement ? reply : { ...reply, childIndex: 2 }]);
        if (reason === "force") {
          const task = new core.ForceMovementTask(p, 3,
            new core.ForceMovement(p.getLocation().clone(), new core.Location(1, 0), 0, 150, 1, 819));
          core.TaskManager.submit(task);
          task.stop();
        }
        if (reason === "leaving") p.setRemovingNow();
        if (reason === "shutdown") PM.emitServerShutdown({});
        if (reason === "lost item") p.getInventory().deleteNumber(I[piece], 1);
        if (reason === "duplicate") p.getInventory().setItem(0, new core.Item(I[piece], 1));
        f.conn.processTurnPackets();
        assert.equal(MultiChatboxPrompt.getPending(p), null);
        assert.equal(boatBox(f), false);
        assert.equal(f.teleports.length, 0);
        assert.ok(TeleportWarning.warns(p));
        assert.equal(p.getInventory().getAmount(I[piece]), reason === "lost item" ? 0 : 1);
        assert.equal(p.getAttribute(chargesKey), 1);
      });
    }
  }

  test(piece + " pays from the worn copy after accepting the boat warning", async t => {
    const f = start(t), { p } = f;
    await replyToBoat(f, boatContinue);
    p.getInventory().deleteNumber(I[piece], 1);
    p.getEquipment().setItem(core.Equipment[slot], new core.Item(I[piece], 1));
    await replyToBoat(f, boatYes);
    assert.equal(f.teleports.length, 1);
    settle();
    assert.equal(p.getEquipment().get(core.Equipment[slot]).getId(), I[spent]);
  });
}

test("an altar cannot spend a refunded charge at the boat warning", async t => {
  const f = actor(t), id = I.RING_OF_THE_ELEMENTS_4;
  f.p.setAttribute(chargesKey, 1);
  give(f, id);
  use(f, id, "Rub");
  pick(f, /^Air Altar/);
  await replyToBoat(f, boatContinue);
  f.p.setAttribute(chargesKey, 0);
  await replyToBoat(f, boatYes);
  assert.equal(f.teleports.length, 0);
});

test("the boat warning survives the Burning amulet releasing busy", async t => {
  const f = actor(t), id = give(f, I.BURNING_AMULET_5_);
  use(f, id, "Rub");
  pick(f, /Lava Maze/);
  pick(f, /^Okay/);
  assert.ok(boatBox(f));
  settle(2);
  await replyToBoat(f, boatContinue);
  assert.equal(MultiChatboxPrompt.getPending(f.p)?.title, TeleportWarning.QUESTION);
  await replyToBoat(f, boatYes);
  assert.equal(f.teleports.length, 1);
  settle();
  assert.equal(f.p.getInventory().getAmount(I.BURNING_AMULET_4_), 1);
});

// A confirmation belongs to the click, including across a Welcome Play redraw.
function playAgain(player) {
  player.getPacketSender().forgetClosedSubInterfaces();
  player.getDialogueManager().refreshCurrent();
  PM.emitCustomEvent("gameframe:ready", { player });
}

function chatMount(player) {
  return player.getPacketSender().getSubInterfaceAt((162 << 16) | 568);
}

for (const [name, option] of [
  ["VARROCK_TELEPORT", "Break"],
  ["NARDAH_TELEPORT", "Teleport"],
  ["TELEPORT_CRYSTAL_1_", "Lletya"],
  ["DORGESH_KAAN_SPHERE", "Break"],
]) {
  test(`Travel custody: replace ${name} before Yes`, async t => {
    const f = actor(t), id = give(f, I[name]);
    use(f, id, option);
    await replyToBoat(f, boatContinue);
    assert.equal(pending(f)?.title, TeleportWarning.QUESTION);
    const inv = f.p.getInventory();
    inv.setItem(0, new core.Item(id, 1));
    await replyToBoat(f, boatYes);
    settle();
    assert.equal(f.teleports.length, 0);
    assert.equal(inv.getAmount(id), 1);
    assert.equal(MultiChatboxPrompt.getPending(f.p), null);
  });

  for (const [move, [from, to]] of Object.entries({
    "dragged to a free slot": [0, 9], "dragged onto another item": [0, 1], "with another item dragged onto it": [1, 0],
    "dragged onto an equal one": [0, 2], "with an equal one dragged onto it": [2, 0],
  })) for (const when of ["box", "question"]) {
    test(`Dragged item: ${name} ${move} on the ${when} still goes on Yes, and pays once`, async t => {
      const f = actor(t), id = give(f, I[name]), inv = f.p.getInventory(), clicked = inv.getItems()[0];
      const spare = new core.Item(id, 1);
      inv.setItem(1, new core.Item(I.TINDERBOX, 1));
      inv.setItem(2, spare);
      async function drag() {
        const item = inv.getItems()[from];
        // INVENTORY_MOVE, as the client sends it.
        await f.conn.dispatch(decodeClientPackets(Buffer.from([242, 0, from, 0, to])));
        f.conn.processTurnPackets();
        assert.ok(inv.getItems()[to] === item, "the item moved");
        settle(2);
      }
      use(f, id, option);
      if (when === "box") await drag();
      await replyToBoat(f, boatContinue);
      assert.equal(pending(f)?.title, TeleportWarning.QUESTION);
      if (when === "question") await drag();
      const at = inv.getItems().indexOf(clicked);
      await replyToBoat(f, boatYes);
      settle();
      assert.equal(f.teleports.length, 1);
      assert.equal(inv.getAmount(id), 1);
      assert.equal(inv.getAmount(I.TINDERBOX), 1);
      if (name === "TELEPORT_CRYSTAL_1_") assert.ok(at >= 0 && inv.getItems()[at] !== clicked && inv.getItems().includes(spare));
      assert.equal(MultiChatboxPrompt.getPending(f.p), null);
    });
  }
}

for (const reply of [boatContinue, { type: "widget_action", groupId: 229, childId: 4,
    slot: -1, itemId: -1, buttonNum: 1, opId: 1 }]) {
  test("Travel custody: Play redraw and replacement statement via " + reply.type, async t => {
    const f = actor(t), { p, conn } = f;
    use(f, give(f, I.VARROCK_TELEPORT, 2), "Break");
    const first = chatMount(p);
    await conn.dispatch([reply]);
    playAgain(p);
    const second = chatMount(p);
    assert.notEqual(second, first);
    drainStaleReply(t, conn, 229);
    assert.equal(chatMount(p), second);
    await conn.dispatch([reply]);
    p.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(
      new core.StatementDialogue(0, "Another statement"), new core.EndDialogue(1)));
    const replacement = chatMount(p);
    drainStaleReply(t, conn, 229);
    settle(2);
    assert.equal(chatMount(p), replacement);
    await replyToBoat(f, boatContinue);
    assert.notEqual(chatMount(p), replacement);
    assert.equal(f.teleports.length, 0);
  });
}

for (const reply of [boatYes, { type: "widget_action", groupId: 219, childId: 1,
    slot: 1, itemId: -1, buttonNum: 1, opId: 1 }]) {
  test("Travel custody: Play redraws the live tablet question via " + reply.type, async t => {
    const f = actor(t), { p, conn } = f;
    const id = give(f, I.VARROCK_TELEPORT, 2);
    use(f, id, "Break");
    playAgain(p);
    await replyToBoat(f, boatContinue);
    const menu = chatMount(p);
    assert.equal(menu.groupId, 219);
    await conn.dispatch([reply]);
    playAgain(p);
    assert.notEqual(chatMount(p), menu);
    const emit = t.mock.method(PM, "emitCustomEvent");
    conn.processTurnPackets();
    const inputs = emit.mock.calls.filter(call => call.arguments[0] === "player:input");
    emit.mock.restore();
    assert.equal(inputs.length, 1);
    assert.equal(inputs[0].arguments[1].clickedMount, menu);
    assert.equal(inputs[0].arguments[1].handled, false);
    assert.equal(f.teleports.length, 0);
    await replyToBoat(f, boatYes);
    assert.equal(f.teleports.length, 1);
    settle(1);
    assert.equal(p.getInventory().getAmount(id), 2);
    settle(1);
    assert.equal(p.getInventory().getAmount(id), 1);
    settle(2);
    assert.equal(p.isTeleportingReturn(), false);
    settle(2);
    assert.equal(core.TaskManager.hasActiveTask(p), false);
  });
}

for (const [reason, interrupt] of [
  ["force", p => new core.ForceMovementTask(p, 3,
    new core.ForceMovement(p.getLocation().clone(), new core.Location(1, 0, 0), 0, 150, 1, 819)).stop()],
  ["logout", p => p.requestLogout()],
  ["death", p => { p.isDying = true; }],
  ["task cancellation", p => core.TaskManager.cancelTasks(p)],
  ["teleport", p => { p.setTeleporting(true); p.setTeleporting(false); }],
  ["modal", p => { p.setInterfaceId(12); p.setInterfaceId(-1); }],
]) {
  test("Travel custody: pending tablet ends on " + reason, t => {
    const f = actor(t), { p } = f;
    const id = give(f, I.VARROCK_TELEPORT);
    use(f, id, "Break");
    assert.equal(pending(f)?.title, TeleportWarning.QUESTION);
    interrupt(p);
    settle(2);
    assert.equal(MultiChatboxPrompt.getPending(p), null);
    assert.equal(f.teleports.length, 0);
    assert.equal(p.getInventory().getAmount(id), 1);
    assert.equal(core.TaskManager.hasActiveTask(p), false);
  });
}

for (const [name, option] of [
  ["VARROCK_TELEPORT", "Break"],
  ["NARDAH_TELEPORT", "Teleport"],
  ["DORGESH_KAAN_SPHERE", "Break"],
  ["TELEPORT_CRYSTAL_2_", "Lletya"],
]) {
  for (const packed of [false, true]) {
    const click = { type: "widget_action", groupId: 229, childId: 4, slot: -1, itemId: -1, buttonNum: 1, opId: 1 };
    if (packed) click.widgetId = boatContinue.widgetId;
    const label = name + (packed ? " packed" : " omitted");
    test("Travel custody: queued 229 preserves bank " + label, async t => {
      const f = actor(t), { p, conn } = f;
      use(f, give(f, I[name]), option);
      assert.equal(chatMount(p).groupId, 229);
      await conn.dispatch([click]);
      p.getPacketSender().sendInterface(12);
      conn.processTurnPackets();
      assert.equal(p.getInterfaceId(), 12);
      assert.equal(MultiChatboxPrompt.getPending(p), null);
      assert.equal(f.teleports.length, 0);
      assert.equal(core.TaskManager.hasActiveTask(p, "TeleportQuestion"), false);
    });
    test("Travel custody: fresh 229 after Play " + label, async t => {
      const f = actor(t), { p } = f;
      use(f, give(f, I[name]), option);
      const first = chatMount(p);
      playAgain(p);
      assert.notEqual(chatMount(p), first);
      assert.equal(chatMount(p).groupId, 229);
      await replyToBoat(f, click);
      assert.equal(chatMount(p)?.groupId, 219);
      assert.equal(MultiChatboxPrompt.getPending(p)?.title, TeleportWarning.QUESTION);
      assert.equal(f.teleports.length, 0);
      await replyToBoat(f, boatYes);
      assert.equal(f.teleports.length, 1);
      settle();
    });
  }
}

for (const childIndex of [1, 2]) {
  test("Travel custody: missing scroll queued Yes " + childIndex, async t => {
    const f = actor(t), { p, conn } = f;
    use(f, give(f, I.NARDAH_TELEPORT), "Teleport");
    await replyToBoat(f, boatContinue);
    await conn.dispatch([{ ...boatYes, childIndex }]);
    p.getInventory().deleteNumber(I.NARDAH_TELEPORT, 1);
    const remove = t.mock.method(p.getPacketSender(), "sendInterfaceRemoval");
    conn.processTurnPackets();
    assert.equal(p.getPacketSender().getVarbit(16620), 0);
    assert.equal(remove.mock.callCount(), 0, "reject before closing interfaces");
    assert.ok(f.messages.includes("You no longer have the item you were teleporting with."));
    assert.equal(f.teleports.length, 0);
    assert.equal(MultiChatboxPrompt.getPending(p), null);
    assert.equal(core.TaskManager.hasActiveTask(p, "TeleportQuestion"), false);
  });
}

test("Travel custody: scroll withdrawn before Play", async t => {
  const f = actor(t), { p } = f;
  use(f, give(f, I.NARDAH_TELEPORT), "Teleport");
  await replyToBoat(f, boatContinue);
  assert.equal(MultiChatboxPrompt.getPending(p)?.title, TeleportWarning.QUESTION);
  p.getInventory().deleteNumber(I.NARDAH_TELEPORT, 1);
  playAgain(p);
  assert.equal(MultiChatboxPrompt.getPending(p), null);
  settle(6);
  assert.equal(core.TaskManager.hasActiveTask(p, "TeleportQuestion"), false);
  assert.equal(f.messages.includes("You no longer have the item you were teleporting with."), false);
  assert.equal(f.teleports.length, 0);
});

const openSettings = { type: "widget_action", groupId: 116, childId: 32, widgetId: (116 << 16) | 32, buttonNum: 1 };

/** "Max hit hitsplats threshold" (280) clicked in All Settings: it asks for an amount and waits. */
async function askThreshold(f) {
  for (const [, structId] of core.CacheDefinitions.getEnumValues(422)) {
    const category = core.CacheDefinitions.getStructParams(Number(structId));
    const slot = [...core.CacheDefinitions.getEnumValues(Number(category.get(745)))].sort(([a], [b]) => a - b)
      .findIndex(([, row]) => Number(core.CacheDefinitions.getStructParams(Number(row)).get(1077)) === 280);
    if (slot < 0) continue;
    // The category tab shown decides which row a slot is.
    f.p.setAttribute("settings-view", Number(category.get(743)));
    await replyToBoat(f, { type: "widget_action", groupId: 134, childId: 20, widgetId: (134 << 16) | 20, slot, buttonNum: 1 });
  }
  assert.equal(f.p.getPacketSender().hasInputPrompt(), true, "an amount prompt waits");
}

// All Settings (134) allows gameplay (Player.mainInterfaceAllowsGameplay), so a teleport can be started beside it.
for (const [name, option] of [
  ["VARROCK_TELEPORT", "Break"],
  ["NARDAH_TELEPORT", "Teleport"],
  ["DORGESH_KAAN_SPHERE", "Break"],
  ["TELEPORT_CRYSTAL_2_", "Lletya"],
]) for (const prompt of [false, true]) {
  test(`All Settings: left open${prompt ? " on an amount prompt" : ""} keeps the question ${name}`, async t => {
    const f = actor(t), { p } = f;
    await replyToBoat(f, openSettings);
    assert.equal(p.getInterfaceId(), 134, "All Settings open");
    if (prompt) await askThreshold(f);
    use(f, give(f, I[name]), option);
    settle(2);
    assert.equal(chatMount(p)?.groupId, 229);
    await replyToBoat(f, boatContinue);
    settle(2);
    assert.equal(MultiChatboxPrompt.getPending(p)?.title, TeleportWarning.QUESTION);
    await replyToBoat(f, boatYes);
    assert.equal(f.teleports.length, 1);
    settle();
  });
}

test("All Settings: a custom window that allows gameplay keeps the tablet question", async t => {
  const f = actor(t), { p } = f;
  const groupId = require("../plugins/tools/adminpanel/Layout.AdminPanel").GROUP_ID;
  assert.equal(core.CustomInterfaceRegistry.get(groupId)?.lifecycle?.blocksGameplay, false);
  p.getPacketSender().sendInterface(groupId);
  use(f, give(f, I.VARROCK_TELEPORT), "Break");
  await replyToBoat(f, boatContinue);
  settle(2);
  assert.equal(MultiChatboxPrompt.getPending(p)?.title, TeleportWarning.QUESTION);
  await replyToBoat(f, boatYes);
  assert.equal(f.teleports.length, 1);
  settle();
});

test("All Settings: an open bank refuses the tablet, and All Settings opened later ends the question", async t => {
  const banked = actor(t);
  banked.p.getPacketSender().sendInterface(12);
  use(banked, give(banked, I.VARROCK_TELEPORT), "Break");
  assert.equal(chatMount(banked.p), undefined);
  assert.equal(banked.teleports.length, 0);

  const f = actor(t), { p } = f;
  use(f, give(f, I.VARROCK_TELEPORT), "Break");
  await replyToBoat(f, boatContinue);
  await replyToBoat(f, openSettings);
  settle(1);
  assert.equal(MultiChatboxPrompt.getPending(p), null);
  await replyToBoat(f, boatYes);
  assert.equal(p.getInterfaceId(), 134, "the newer window stays");
  assert.equal(f.teleports.length, 0);
});

test("All Settings: an amount prompt opened later ends the question", async t => {
  const f = actor(t), { p } = f;
  await replyToBoat(f, openSettings);
  use(f, give(f, I.VARROCK_TELEPORT), "Break");
  await replyToBoat(f, boatContinue);
  settle(2);
  assert.equal(MultiChatboxPrompt.getPending(p)?.title, TeleportWarning.QUESTION);
  await askThreshold(f);
  await replyToBoat(f, boatYes);
  assert.equal(f.teleports.length, 0);
  assert.equal(MultiChatboxPrompt.getPending(p), null);
  assert.equal(p.getPacketSender().hasInputPrompt(), true, "the newer prompt stays");
});

// ---------------------------------------------------------------- the clicked stack changes while the question is up

const CLICKED = [
  ["VARROCK_TELEPORT", "Break"],
  ["NARDAH_TELEPORT", "Teleport"],
  ["DORGESH_KAAN_SPHERE", "Break"],
  ["TELEPORT_CRYSTAL_1_", "Lletya"],
  ["ZUL_ANDRA_TELEPORT", "Teleport"],
  ["GUTHIXIAN_TEMPLE_TELEPORT", "Teleport"],
  ["REVENANT_CAVE_TELEPORT", "Teleport"],
  ["ICY_BASALT", "Weiss"],
  ["STONY_BASALT", "Troll Stronghold entrance"],
  ["CALCIFIED_MOTH", "Crush"],
  ["GRAND_SEED_POD", "Squash"],
];
const OWN_ID = { ZUL_ANDRA_TELEPORT: 12938, GUTHIXIAN_TEMPLE_TELEPORT: 29684 };
const ITEM_GONE = "You no longer have the item you were teleporting with.";

/** The clicked item, with the quest the Guthixian temple scroll asks for. */
function carry(f, name, amount = 1) {
  if (name === "GUTHIXIAN_TEMPLE_TELEPORT") questComplete(["while_guthix_sleeps"]);
  if (name.endsWith("_BASALT")) questComplete(["making_friends_with_my_arm"]);
  if (name === "CALCIFIED_MOTH") registered("perilous_moons").setStage(f.p, 5);
  return give(f, OWN_ID[name] ?? I[name], amount);
}
const registered = (key) => require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((quest) => quest.key === key);

/** The click, and for the Revenant cave teleport the yes to its own question: the boat warning's box is up. */
async function useAboard(f, name, id, option) {
  use(f, id, option);
  if (name === "REVENANT_CAVE_TELEPORT") await replyToBoat(f, boatYes);
  assert.ok(boatBox(f), f.messages.join(" | "));
}

for (const [name, option] of CLICKED) {
  // Crystals do not stack: another one takes its own slot and the clicked one still pays.
  const stacks = name !== "TELEPORT_CRYSTAL_1_";

  for (const when of ["box", "question"]) {
    test(`Grown stack: ${name} gained another on the ${when} still goes on Yes, and pays once`, async t => {
      const f = actor(t), { p } = f, inv = p.getInventory();
      const id = carry(f, name), clicked = inv.getItems()[0];
      await useAboard(f, name, id, option);
      if (when === "question") await replyToBoat(f, boatContinue);
      inv.adds(id, 1);
      assert.equal(inv.getAmount(id), 2);
      assert.equal(clicked.getAmount(), stacks ? 2 : 1);
      settle(2);
      assert.equal(chatMount(p)?.groupId, when === "box" ? 229 : 219, "still asked");
      if (when === "box") await replyToBoat(f, boatContinue);
      assert.equal(MultiChatboxPrompt.getPending(p)?.title, TeleportWarning.QUESTION);
      await replyToBoat(f, boatYes);
      settle();
      assert.equal(f.teleports.length, 1, f.messages.join(" | "));
      assert.equal(inv.getAmount(id), 1);
      if (!stacks) assert.notEqual(inv.getItems()[0].getId(), id, "the clicked crystal paid");
    });
  }

  test(`Grown stack: a Telekinetic Grab of ${name} that lands on the question leaves it up`, async t => {
    const f = actor(t), { p } = f, inv = p.getInventory();
    const id = carry(f, name);
    caster(f, core.MagicSpellbook.NORMAL, [[I.LAW_RUNE, 1], [I.AIR_RUNE, 1]]);
    const at = new core.Location(START[0] + 2, START[1], 0);
    core.ItemOnGroundManager.registerLocation(p, new core.Item(id, 1), at);
    const spell = core.CacheDefinitions.getSpellByName("Telekinetic Grab");
    await replyToBoat(f, { type: "spell_on_ground", spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId,
      groundItemId: id, x: at.getX(), y: at.getY() });
    assert.equal(inv.getAmount(I.LAW_RUNE), 0, `cast (${f.messages.join(" | ")})`);
    await useAboard(f, name, id, option);
    await replyToBoat(f, boatContinue);
    assert.equal(inv.getAmount(id), 1, "still flying");
    settle(4);
    assert.equal(inv.getAmount(id), 2, `landed (${f.messages.join(" | ")})`);
    assert.equal(MultiChatboxPrompt.getPending(p)?.title, TeleportWarning.QUESTION);
    await replyToBoat(f, boatYes);
    settle();
    assert.equal(f.teleports.length, 1);
    assert.equal(inv.getAmount(id), 1);
  });

  for (const childIndex of [1, 2]) {
    test(`Missing item: ${name} gone at Yes ${childIndex} says so`, async t => {
      const f = actor(t), { p, conn } = f;
      const id = carry(f, name);
      await useAboard(f, name, id, option);
      await replyToBoat(f, boatContinue);
      await conn.dispatch([{ ...boatYes, childIndex }]);
      p.getInventory().deleteNumber(id, 1);
      conn.processTurnPackets();
      assert.deepEqual(f.messages.filter(message => message === ITEM_GONE), [ITEM_GONE]);
      assert.equal(p.getPacketSender().getVarbit(TeleportWarning.WARNING_VARBIT), 0, "the warning stays on");
      assert.equal(f.teleports.length, 0);
      assert.equal(MultiChatboxPrompt.getPending(p), null);
    });
  }

  if (!stacks) continue;
  test(`Shrunk stack: ${name} down to one goes once for two Yes replies, and leaves none`, async t => {
    const f = actor(t), { p, conn } = f, inv = p.getInventory();
    const id = carry(f, name, 2);
    await useAboard(f, name, id, option);
    await replyToBoat(f, boatContinue);
    inv.deleteNumber(id, 1);
    settle(2);
    await conn.dispatch([boatYes, boatYes]);
    conn.processTurnPackets();
    settle();
    assert.equal(f.teleports.length, 1);
    assert.equal(inv.getAmount(id), 0);
  });
}

for (const [name, option] of CLICKED.slice(4)) {
  test(`Replaced item: another ${name} in its place does not pay`, async t => {
    const f = actor(t), { p } = f, inv = p.getInventory();
    const id = carry(f, name);
    await useAboard(f, name, id, option);
    await replyToBoat(f, boatContinue);
    inv.setItem(0, new core.Item(id, 1));
    await replyToBoat(f, boatYes);
    settle();
    assert.equal(f.teleports.length, 0);
    assert.equal(inv.getAmount(id), 1);
    assert.equal(MultiChatboxPrompt.getPending(p), null);
  });
}

for (const replaced of [false, true]) {
  test(`Another Slice of H.A.M.'s sphere with Zanik along: ${replaced ? "another one in its place does not pay" : "the clicked one pays on Yes"}`, async t => {
    const f = actor(t), { p } = f, inv = p.getInventory(), ham = registered("another_slice_of_ham");
    ham.setStage(p, 4);
    p.setAttribute("quest.another_slice_of_ham.zanik-following", true);
    PM.emitPlayerProcess({ player: p });
    const id = give(f, I.GOBLIN_VILLAGE_SPHERE);
    use(f, id, "Break");
    await replyToBoat(f, boatContinue);
    if (replaced) inv.setItem(0, new core.Item(id, 1));
    await replyToBoat(f, boatYes);
    settle();
    assert.equal(ham.getStage(p), replaced ? 4 : 5);
    assert.equal(f.teleports.length, replaced ? 0 : 1);
    assert.equal(inv.getAmount(id), replaced ? 1 : 0);
  });
}

const BUSY = 12393;
const revenantQuestion = (f) => MultiChatboxPrompt.getPending(f.p)?.title === "Teleport to the Wilderness?" || /deep Wilderness/.test(MultiChatboxPrompt.getPending(f.p)?.title ?? "");

for (const [how, lose] of Object.entries({
  "another scroll in its place": (f, id) => f.p.getInventory().setItem(0, new core.Item(id, 1)),
  "the bank opened over it": (f) => f.p.getPacketSender().sendInterface(12),
  "a forced move": (f) => f.p.moveTo(new core.Location(START[0] + 5, START[1], 0)),
})) for (const aboard of [false, true]) {
  test(`Revenant cave teleport: ${how} on ${aboard ? "the boat question" : "its own question"} ends it and frees the player`, async t => {
    const f = actor(t, { aboard }), { p } = f, id = carry(f, "REVENANT_CAVE_TELEPORT");
    use(f, id, "Teleport");
    assert.ok(revenantQuestion(f));
    assert.equal(p.getPacketSender().getVarbit(BUSY), 1);
    if (aboard) {
      await replyToBoat(f, boatYes);
      await replyToBoat(f, boatContinue);
      assert.equal(MultiChatboxPrompt.getPending(p)?.title, TeleportWarning.QUESTION);
    }
    lose(f, id);
    await replyToBoat(f, boatYes);
    settle();
    assert.equal(f.teleports.length, 0);
    assert.equal(p.getInventory().getAmount(id), 1);
    assert.equal(MultiChatboxPrompt.getPending(p), null);
    assert.equal(p.getPacketSender().getVarbit(BUSY), 0);
  });
}

test("Revenant cave teleport: No to either question keeps the scroll and frees the player", async t => {
  for (const aboard of [false, true]) {
    const f = actor(t, { aboard }), { p } = f, id = carry(f, "REVENANT_CAVE_TELEPORT");
    use(f, id, "Teleport");
    if (aboard) {
      await replyToBoat(f, boatYes);
      await replyToBoat(f, boatContinue);
    }
    await replyToBoat(f, { ...boatYes, childIndex: aboard ? 3 : 2 });
    settle();
    assert.equal(f.teleports.length, 0);
    assert.equal(p.getInventory().getAmount(id), 1);
    assert.equal(p.getPacketSender().getVarbit(BUSY), 0);
  }
});

test("Grown stack: the house tablet's Group still goes to the chosen house when the stack grew on the choice", t => {
  const f = actor(t, { aboard: false }), { p } = f, inv = p.getInventory();
  const id = give(f, I.TELEPORT_TO_HOUSE), owner = {};
  let choice;
  const api = PM.createApi("BoatTeleportWarningGroupHouse");
  api.onCustomEvent("teleports:group-house", request => {
    if (request.player !== p) return;
    request.handled = true;
    choice = request;
  });
  api.onCustomEvent("construction:group-house", house => {
    if (house.owner === owner) house.destination = new core.Location(2954, 3224, 0);
  });
  use(f, id, "Group");
  assert.ok(choice, "whose house");
  inv.adds(id, 1);
  choice.pick(owner);
  settle();
  assert.equal(f.teleports.length, 1, f.messages.join(" | "));
  assert.equal(inv.getAmount(id), 1);
});
