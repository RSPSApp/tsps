// Run after `yarn build`: node --test tests/skill-guide.test.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { Gamevals } = require("../dist/game/cache/Gamevals");
const SkillGuide = require("../plugins/interface/SkillGuide.plugin");

const { GUIDE_SKILL_BY_STAT, SKILL_GUIDE_V2_INIT, SKILL_GUIDE_CONTENT_INIT } = SkillGuide._test;
const FLOATER_UID = (161 << 16) | 18;
const GUIDE = 860;
const OLD_GUIDE = 214;
const NEW_STYLE_VARBIT = 15321;

const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Skill } = require("../dist/game/model/Skill");
const { ChatTextLayout } = require("../dist/game/model/dialogues/ChatTextLayout");
const { ItemIds: ItemIdentifiers } = require("../dist/util/IdEnums");

let clickHandler;
let levelUpAnnounced;
let claim = () => {};
SkillGuide.register({
  core: { CacheDefinitions, Skill, ItemIdentifiers, ChatTextLayout },
  onInterfaceActionClick(handler) {
    clickHandler = handler;
  },
  onCustomEvent(name, handler) {
    if (name === "level-up:announced") levelUpAnnounced = handler;
  },
  emitCustomEvent(name, payload) {
    if (name === "skills:stat-clicked") claim(payload);
  },
});

let interfaces;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  interfaces = new Gamevals().allInterfaces();
});

/** A player whose sent packets are recorded; the new-style guide row is on unless `newStyle` is 0. */
function player(newStyle = 1, items = new Map()) {
  const sent = [];
  const sender = new Proxy({}, {
    get: (_, method) => method === "getVarbit"
      ? (id) => (id === NEW_STYLE_VARBIT ? newStyle : 0)
      : (...args) => sent.push([method, ...args]),
  });
  let mounted;
  return {
    sent,
    mount: (group) => { mounted = group; },
    getPacketSender: () => Object.assign(Object.create(sender), { isSubInterfaceOpen: (group) => group === mounted }),
    getInventory: () => ({ getAmount: (id) => items.get(id) ?? 0 }),
    sendMessage: (text) => sent.push(["message", text]),
  };
}

/** A player whose varbits are kept and whose sends are recorded, at the given levels. */
function levelledPlayer(levels = {}) {
  const sent = [];
  const values = new Map([[NEW_STYLE_VARBIT, 1]]);
  const sender = new Proxy({}, {
    get: (_, method) => {
      if (method === "getVarbit") return (id) => values.get(id) ?? 0;
      return (...args) => {
        if (method === "sendVarbit") values.set(args[0], args[1]);
        sent.push([method, ...args]);
      };
    },
  });
  const skills = { getMaxLevel: (skill) => levels[skill.getName()] ?? 1 };
  return { sent, values, getPacketSender: () => sender, getSkillManager: () => skills };
}

function levelUp(account, skillName, oldLevel, newLevel, unlocks = true) {
  const skill = Skill.VALUES.find((stat) => stat.getName() === skillName);
  levelUpAnnounced({ player: account, skill, oldLevel, newLevel, unlocks });
}

const varbit = (name) => CacheDefinitions.getVarbitId(name);
const FLASHSIDE = 3756; // flashside, as captured

function click(account, groupId, childId, extra = {}) {
  const event = { player: account, groupId, childId, buttonId: (groupId << 16) | childId, action: 2, handled: false, ...extra };
  clickHandler(event);
  return event;
}

/** if_triggeroplocal's encoding of one int: a zigzag varint. */
function triggerInt(value) {
  let zigzag = (value << 1) ^ (value >> 31);
  const bytes = [];
  do {
    bytes.push((zigzag & 0x7f) | (zigzag > 0x7f ? 0x80 : 0));
    zigzag >>>= 7;
  } while (zigzag > 0);
  return Buffer.from(bytes);
}

test("the components are the cache's: the Skills tab's stats and the guide's close, tabs, list, quest and skill links", () => {
  const stats = interfaces.get(320).components;
  const guide = interfaces.get(GUIDE);
  assert.equal(guide.name, "skill_guide_v2");
  assert.deepEqual([4, 7, 17, 18, 21].map((child) => guide.components.get(child)),
    ["close", "tabs", "quest_journal_button_trigger", "skill_guide_button_trigger", "list"]);
  assert.equal(GUIDE_SKILL_BY_STAT.size, 24);
  for (const child of GUIDE_SKILL_BY_STAT.keys()) assert.match(stats.get(child), /^[a-z]+$/, `stats component ${child}`);
  assert.equal(new Set(GUIDE_SKILL_BY_STAT.values()).size, 24, "one guide number per skill");
});

test("View guide opens skill_guide_v2 in the floater with the skill's number, as captured", () => {
  const account = player();
  // Captured numbers: Attack 1, Strength 2, Thieving 10, Sailing 24.
  for (const [child, skill] of [[1, 1], [2, 2], [12, 10], [24, 24]]) {
    account.sent.length = 0;
    assert.equal(click(account, 320, child).handled, true);
    assert.deepEqual(account.sent, [
      ["sendSubInterface", FLOATER_UID, GUIDE, 1],
      ["sendInterfaceFlagsRange", (GUIDE << 16) | 21, -1, -1, skill === 24 ? 1 << 23 : 0],
      ["sendInterfaceFlagsRange", (GUIDE << 16) | 7, 0, 200, 1 << 1],
      ["sendInterfaceScript", SKILL_GUIDE_V2_INIT, [skill, 0, 0, 0]],
    ]);
  }
});

test("with the new-style guide row off, View guide opens the old skill_guide with the same skill number, as captured", () => {
  const old = interfaces.get(OLD_GUIDE);
  assert.equal(old.name, "skill_guide");
  assert.deepEqual([30, 32].map((child) => old.components.get(child)), ["close", "icons"]);
  const account = player(0);
  // Captured: Farming 21, Magic 4, Construction 22.
  for (const [child, skill] of [[23, 21], [6, 4], [8, 22]]) {
    account.sent.length = 0;
    assert.equal(click(account, 320, child).handled, true);
    assert.deepEqual(account.sent, [
      ["sendSubInterface", FLOATER_UID, OLD_GUIDE, 1],
      ["sendInterfaceScript", SKILL_GUIDE_CONTENT_INIT, [skill, 0, 0, 0]],
      ["sendInterfaceFlagsRange", (OLD_GUIDE << 16) | 32, -1, -1, skill === 22 ? 1 << 23 : 0],
    ]);
  }
  account.sent.length = 0;
  assert.equal(click(account, OLD_GUIDE, 30, { action: 1 }).handled, true);
  assert.deepEqual(account.sent, [["closeInterface", OLD_GUIDE]]);
});

test("both Construction guides list materials for the display item sent by script 9345", () => {
  // Surfaces and Rooms emit their display items, which are different from the build rows.
  const chair = Buffer.concat([triggerInt(22), triggerInt(8309)]);
  const parlour = Buffer.concat([triggerInt(22), triggerInt(8395)]);
  for (const [group, child, newStyle] of [[860, 21, 1], [214, 32, 0]]) {
    const account = player(newStyle);
    assert.equal(click(account, group, child, { scriptTrigger: true, argsData: chair }).handled, false);
    click(account, 320, 8);
    account.mount(group);
    assert.ok(account.sent.some(([name, uid, , , flags]) => name === "sendInterfaceFlagsRange" && uid === ((group << 16) | child) && flags === 1 << 23));
    assert.equal(click(account, group, child, { scriptTrigger: true, argsData: chair }).handled, true);
    assert.match(account.sent.at(-1)[1], /^crude wooden chair: <col=ef1020>2\u00a0x\u00a0plank<\/col>/i);
    assert.equal(click(account, group, child, { scriptTrigger: true, argsData: parlour }).handled, true);
    assert.match(account.sent.at(-1)[1], /^parlour: <col=ef1020>1000\u00a0x\u00a0coins<\/col>$/i);
  }
});

test("Construction material replies match the rug and armour checks in RSProx 3947, tick 634", () => {
  const rug = Buffer.from([44, 0xa8, 0x8c, 0x03]);
  const armour = Buffer.from([44, 0xaa, 0x7e]);
  for (const [group, child, newStyle] of [[860, 21, 1], [214, 32, 0]]) {
    const account = player(newStyle);
    account.mount(group);
    assert.equal(click(account, group, child, { scriptTrigger: true, argsData: rug }).handled, true);
    assert.deepEqual(account.sent, [["message", "Trailblazer rug: <col=ef1020>4\u00a0x\u00a0Bolt of cloth</col>, <col=ef1020>1\u00a0x\u00a0Trailblazer rug</col>"]]);
    account.sent.length = 0;
    assert.equal(click(account, group, child, { scriptTrigger: true, argsData: armour }).handled, true);
    assert.deepEqual(account.sent, [
      ["message", "Suit of armour: <col=ef1020>2\u00a0x\u00a0Oak plank</col>, <col=ef1020>1\u00a0x\u00a0Mithril platebody</col>, <col=ef1020>1\u00a0x\u00a0Mithril plateskirt</col>, <col=ef1020>1\u00a0x\u00a0Mithril"],
      ["message", "<col=ef1020>full helm</col>"],
    ]);
  }
});

test("Construction checks distinguish enough carried materials from a short stack", () => {
  const account = player(1, new Map([[8790, 4], [25096, 0]]));
  account.mount(GUIDE);
  assert.equal(click(account, GUIDE, 21, { scriptTrigger: true, argsData: Buffer.from([44, 0xa8, 0x8c, 0x03]) }).handled, true);
  assert.deepEqual(account.sent, [["message", "Trailblazer rug: 4\u00a0x\u00a0Bolt of cloth, <col=ef1020>1\u00a0x\u00a0Trailblazer rug</col>"]]);
});

/** What Check materials says for a display item; `request` is the guide script's first int, 23 on the Sailing guide's rows. */
function materialsOf(itemId, { items, request = 23, group = GUIDE, child = 21 } = {}) {
  const account = player(1, items);
  account.mount(group);
  const { handled } = click(account, group, child, { scriptTrigger: true, argsData: Buffer.concat([triggerInt(request), triggerInt(itemId)]) });
  assert.equal(handled, account.sent.length > 0);
  return account.sent.map(([, text]) => text.replaceAll("\u00a0", " "));
}

const words = (lines) => lines.join(" ").replace(/<[^>]*>/g, "");
/** Where the cache has changed since the recordings (rev 235); the longer titles move line breaks, so only the words are compared. */
const CHANGED = new Map([
  [32208, (text) => text.replace("8 x Steel bar", "6 x Steel bar")],
  [32166, (text) => text.replaceAll("linen sails", "canvas sails")],
  [32172, (text) => text.replaceAll("linen sails", "canvas sails")],
  [32195, (text) => text.replace("10 x Cupronickel bar", "6 x Runite bar, 6 x Cupronickel bar")],
]);

test("the Sailing guide's materials are the recorded ones, a line for each boat type that has the part", () => {
  const { replies } = require("./fixtures/skill-guide-boat-materials.json");
  assert.equal(replies.length, 33);
  for (const { item, from, held = {}, lines } of replies) {
    const items = new Map(Object.entries(held).map(([id, amount]) => [Number(id), amount]));
    const said = materialsOf(item, { items });
    if (!CHANGED.has(item)) assert.deepEqual(said, lines, from);
    else assert.equal(words(said), CHANGED.get(item)(words(lines)), from);
  }
});

test("Mithril nails count for a boat's Steel nails, only when there are enough, and no other nails do", () => {
  const { STEEL_NAILS, MITHRIL_NAILS, BRONZE_NAILS, IRON_NAILS, BLACK_NAILS, ADAMANTITE_NAILS, RUNE_NAILS, DRAGON_NAILS } = ItemIdentifiers;
  const station = (...held) => materialsOf(32224, { items: new Map(held) })[0].replace(/^.*plank<\/col>, /, "");
  const plain = "16 x Steel nails", red = `<col=ef1020>${plain}</col>`;
  assert.equal(station([MITHRIL_NAILS, 16]), plain);
  assert.equal(station([MITHRIL_NAILS, 15]), red);
  assert.equal(station([STEEL_NAILS, 16]), plain);
  assert.equal(station([STEEL_NAILS, 15]), red);
  for (const nails of [BRONZE_NAILS, IRON_NAILS, BLACK_NAILS, ADAMANTITE_NAILS, RUNE_NAILS, DRAGON_NAILS]) assert.equal(station([nails, 1000]), red);
});

test("every item the Sailing guide checks has materials, from the Construction guide too", () => {
  const table = CacheDefinitions.getDbTableId("skill_features");
  const column = CacheDefinitions.getDbColumn(table, "otherdata_sailing");
  const checked = CacheDefinitions.getDbTableRows(table).map((row) => row.int(column, -1)).filter((item) => item >= 0);
  assert.ok(checked.length >= 70, `${checked.length} items`);
  for (const item of checked) {
    const said = materialsOf(item);
    assert.match(said[0] ?? "", /^[A-Z][^:]*: <col=ef1020>\d+ x \S/, CacheDefinitions.getItem(item).name);
    assert.doesNotMatch(said.join(" "), /undefined|null/);
    assert.deepEqual(materialsOf(item, { request: 22 }), said);
  }
  assert.deepEqual(materialsOf(32213), ["Wooden cargo hold: <col=ef1020>8 x Plank</col>, <col=ef1020>32 x Bronze nails</col>"]);
  assert.deepEqual(materialsOf(33421), ["Recolour sails: <col=ef1020>10 x Dyes</col>"]);
  assert.deepEqual(materialsOf(32299, { group: OLD_GUIDE, child: 32 }), ["Trims: <col=ef1020>1 x Mystery ingredient</col>"]);
  assert.deepEqual(materialsOf(32299, { request: 21 }), [], "no other guide asks");
});

test("op 2 is offered first: a click another plugin claims (the PvP level prompt) opens no guide", (t) => {
  const account = player();
  claim = (offer) => {
    assert.equal(offer.childId, 1);
    offer.handled = true;
  };
  t.after(() => { claim = () => {}; });
  assert.equal(click(account, 320, 1).handled, true);
  assert.deepEqual(account.sent, []);
});

test("op 3, where SetSkillLevel moves View guide on PvP worlds, always opens the guide; op 1 is left alone", (t) => {
  const account = player();
  let offered = 0;
  claim = (offer) => {
    offered++;
    offer.handled = true;
  };
  t.after(() => { claim = () => {}; });
  assert.equal(SkillGuide.MOVED_VIEW_GUIDE_OP, 3);
  assert.equal(click(account, 320, 1, { action: 3 }).handled, true);
  assert.equal(offered, 0, "never offered to the level prompt");
  assert.deepEqual(account.sent[0], ["sendSubInterface", FLOATER_UID, GUIDE, 1]);
  account.sent.length = 0;
  assert.equal(click(account, 320, 1, { action: 1 }).handled, false, "option 1 is Toggle XP on some worlds");
  assert.equal(click(account, 320, 25).handled, false);
  assert.deepEqual(account.sent, []);
});

test("statOps gives a stat the ops script 393 draws: Toggle XP only where proc 1972 holds, then View guide", () => {
  const { MOBILE_CLIENT_ATTRIBUTE } = require("../dist/net/protocol/ClientProtocol");
  const core = { CacheDefinitions, MOBILE_CLIENT_ATTRIBUTE };
  const osmSimulate = varbit("osm_simulate");
  const account = (attributes = {}, varbits = {}) => ({
    getAttribute: (key) => attributes[key],
    getPacketSender: () => ({ getVarbit: (id) => varbits[id] ?? 0 }),
  });
  assert.deepEqual(SkillGuide.statOps(core, account(), 1), ["", "View <col=ff981f>Attack</col> guide"]);
  assert.deepEqual(SkillGuide.statOps(core, account({ [MOBILE_CLIENT_ATTRIBUTE]: true }), 1),
    ["Toggle <col=ff981f>Attack</col> XP", "View <col=ff981f>Attack</col> guide"]);
  assert.deepEqual(SkillGuide.statOps(core, account({}, { [osmSimulate]: 1 }), 20),
    ["Toggle <col=ff981f>Cooking</col> XP", "View <col=ff981f>Cooking</col> guide"]);
  // Enum 108's names, keyed by the guide number each stat gives script 393.
  const names = [...GUIDE_SKILL_BY_STAT.keys()].map((child) => SkillGuide.statName(core, child));
  assert.deepEqual(names, [
    "Attack", "Strength", "Defence", "Ranged", "Prayer", "Magic", "Runecraft", "Construction",
    "Hitpoints", "Agility", "Herblore", "Thieving", "Crafting", "Fletching", "Slayer", "Hunter",
    "Mining", "Smithing", "Fishing", "Cooking", "Firemaking", "Woodcutting", "Farming", "Sailing",
  ]);
});

test("the guide's skill link reopens it on that skill, and its close button closes it", () => {
  const account = player();
  assert.equal(click(account, GUIDE, 18, { scriptTrigger: true, argsData: triggerInt(21) }).handled, true);
  assert.deepEqual(account.sent.at(-1), ["sendInterfaceScript", SKILL_GUIDE_V2_INIT, [21, 0, 0, 0]]);
  account.sent.length = 0;
  assert.equal(click(account, GUIDE, 18, { scriptTrigger: true, argsData: triggerInt(99) }).handled, false, "not a guide skill");
  assert.equal(click(account, GUIDE, 18).handled, false, "only the script trigger");
  assert.deepEqual(account.sent, []);
  assert.equal(click(account, GUIDE, 4, { action: 1 }).handled, true);
  assert.deepEqual(account.sent, [["closeInterface", GUIDE]]);
});

/** A real player whose packet sender records what opens and what closes. */
function questPlayer(t, stage) {
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const account = new Player(new PlayerSession(channel));
  account.setUsername("skillguidequest");
  account.setAttribute("quest.pirates_treasure.stage", stage);
  const sender = account.getPacketSender();
  const sent = [];
  for (const method of ["sendSubInterface", "closeInterface", "sendConfig"]) {
    const original = sender[method].bind(sender);
    t.mock.method(sender, method, (...args) => { sent.push([method, ...args]); return original(...args); });
  }
  return { account, sent };
}

test("View-journal on a Quest XP row closes the guide and opens that quest's journal, as the quest list does", (t) => {
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const { questRowById } = require("../plugins/quests/QuestList.QuestRuntime");
  require("../plugins/quests/quests/PiratesTreasure.Quest")(PluginManager.createApi("SkillGuideQuestTest"));
  const cache = PluginManager.getCoreApi().CacheDefinitions;
  const rowNamed = (name) => [...require("../plugins/quests/QuestList.QuestRuntime").metadata(cache).values()].find((row) => row.displayname?.[0] === name);
  const pirates = rowNamed("Pirate's Treasure");
  const cooks = rowNamed("Cook's Assistant");
  const waterfall = rowNamed("Waterfall Quest");
  assert.equal(pirates.id[0], 16);
  assert.equal(questRowById(pirates.id[0], cache), pirates, "the trigger int is the quest table's id column");
  const LATEST_QUEST_JOURNAL = 3679;

  for (const [stage, group] of [[1, 119], [0, 782]]) {
    const { account, sent } = questPlayer(t, stage);
    account.getPacketSender().sendSubInterface(FLOATER_UID, GUIDE, 1);
    sent.length = 0;
    assert.equal(click(account, GUIDE, 17, { scriptTrigger: true, argsData: triggerInt(pirates.id[0]) }).handled, true);
    assert.deepEqual(sent[0], ["closeInterface", GUIDE], "the guide closes first");
    assert.deepEqual(sent.find(([method, id]) => method === "sendConfig" && id === LATEST_QUEST_JOURNAL), ["sendConfig", LATEST_QUEST_JOURNAL, pirates.rowId]);
    assert.deepEqual(sent.filter(([method]) => method === "sendSubInterface").map((args) => args.slice(1, 3)), [[FLOATER_UID, group]],
      stage ? "a started quest opens its journal" : "a quest not started opens its overview");
    assert.equal(account.getAttribute("quest.pirates_treasure.stage"), stage, "viewing changes no progress");
  }

  // A quest tsps doesn't define but has start text for opens its overview, as in the quest list.
  const cooksPlayer = questPlayer(t, 0);
  assert.equal(click(cooksPlayer.account, GUIDE, 17, { scriptTrigger: true, argsData: triggerInt(cooks.id[0]) }).handled, true);
  assert.deepEqual(cooksPlayer.sent.filter(([method]) => method === "sendSubInterface").map((args) => args[2]), [782]);

  // Nothing to open (no quest, no start text, an id no quest has, a plain click): the guide stays.
  const { account, sent } = questPlayer(t, 0);
  for (const extra of [
    { scriptTrigger: true, argsData: triggerInt(waterfall.id[0]) },
    { scriptTrigger: true, argsData: triggerInt(65000) },
    { scriptTrigger: true },
    { action: 1 },
  ]) assert.equal(click(account, GUIDE, 17, extra).handled, false);
  assert.deepEqual(sent, []);
});

test("every stat's levelup_list varbit is in the cache, and every server skill has one", () => {
  const { LEVELUP_LIST_BY_STAT } = SkillGuide._test;
  assert.deepEqual([...LEVELUP_LIST_BY_STAT.keys()], [...GUIDE_SKILL_BY_STAT.keys()]);
  const stats = interfaces.get(320).components;
  for (const [child, name] of LEVELUP_LIST_BY_STAT) {
    assert.ok(Number.isInteger(varbit(`levelup_list_${name}`)), name);
    // The stat components carry the same names, but Runecraft's is "runecrafting".
    assert.equal(stats.get(child).replace(/^runecrafting$/, "runecraft"), name);
  }
  assert.equal(CacheDefinitions.getVarbitId("flashside"), FLASHSIDE);
  // Captured ids: farming 20179, woodcutting 20169, crafting 20177.
  assert.deepEqual(["farming", "woodcutting", "crafting"].map((name) => varbit(`levelup_list_${name}`)), [20179, 20169, 20177]);
  const account = levelledPlayer();
  for (const skill of Skill.VALUES) {
    account.values.clear();
    levelUpAnnounced({ player: account, skill, oldLevel: 4, newLevel: 5, unlocks: true });
    assert.equal([...account.values.values()].filter((value) => value === 5).length, 1, skill.getName());
  }
});

test("a level-up sets the skill's levelup_list to the first new level and flashes the Skills tab, as captured", () => {
  const account = levelledPlayer();
  // rsprox 1001453 t3791 (rev 241): Woodcutting 40 -> 41 sets levelup_list_woodcutting 41, then flashside 2.
  levelUp(account, "Woodcutting", 40, 41);
  assert.deepEqual(account.sent, [["sendVarbit", 20169, 41], ["sendVarbit", FLASHSIDE, 2]]);
  // A second level before the guide is viewed keeps the first (no capture changes a set value).
  account.sent.length = 0;
  levelUp(account, "Woodcutting", 41, 42);
  assert.deepEqual(account.sent, []);
  // Another skill gets its own, with the tab already flashing.
  levelUp(account, "Cooking", 14, 15);
  assert.deepEqual(account.sent, [["sendVarbit", varbit("levelup_list_cooking"), 15]]);
});

test("a level-up that unlocks nothing sets no list and flashes nothing, unless a list is waiting, as captured", () => {
  // rsprox 1001336 (rev 240): Attack 1 -> 2, 3, 4 (t3686, t3829, t3873) send neither var;
  // Attack 4 -> 5 (t3924) sets levelup_list_attack 5, then flashside 2.
  const account = levelledPlayer();
  levelUp(account, "Attack", 1, 2, false);
  assert.deepEqual(account.sent, []);
  levelUp(account, "Attack", 4, 5, true);
  assert.deepEqual(account.sent, [["sendVarbit", varbit("levelup_list_attack"), 5], ["sendVarbit", FLASHSIDE, 2]]);
  // With a level waiting, a later level-up flashes the tab again after it was clicked.
  click(account, 161, 60, { action: 1 });
  account.sent.length = 0;
  levelUp(account, "Attack", 5, 6, false);
  assert.deepEqual(account.sent, [["sendVarbit", FLASHSIDE, 2]]);
});

test("View guide with a level-up waiting clears it and highlights from that level to the current one, as captured", () => {
  // rsprox 1001445 t869 (rev 241): Farming 1 -> 9 left levelup_list_farming 2; View guide cleared it
  // and ran skill_guide_v2_init [21, 31, 2, 9].
  const account = levelledPlayer({ Farming: 9 });
  levelUp(account, "Farming", 1, 9);
  account.sent.length = 0;
  assert.equal(click(account, 320, 23).handled, true);
  assert.deepEqual(account.sent, [
    ["sendVarbit", 20179, 0],
    ["sendSubInterface", FLOATER_UID, GUIDE, 1],
    ["sendInterfaceFlagsRange", (GUIDE << 16) | 21, -1, -1, 0],
    ["sendInterfaceFlagsRange", (GUIDE << 16) | 7, 0, 200, 1 << 1],
    ["sendInterfaceScript", SKILL_GUIDE_V2_INIT, [21, 31, 2, 9]],
  ]);
  // Viewed: the next look highlights nothing.
  account.sent.length = 0;
  click(account, 320, 23);
  assert.deepEqual(account.sent.at(-1), ["sendInterfaceScript", SKILL_GUIDE_V2_INIT, [21, 0, 0, 0]]);
  // Another skill's waiting level stays until its own guide is viewed.
  levelUp(account, "Crafting", 8, 9);
  click(account, 320, 23);
  assert.equal(account.values.get(20177), 9);
});

test("with Level-up guide list off, a level-up remembers nothing and View guide highlights nothing", () => {
  // All Settings row 494 "Level-up guide list" sets option_level_up_guide_list_disabled (20159)
  // when off (rsprox settings capture: 0 -> 1); the setting and the Wiki tie the new-unlock list to it.
  const account = levelledPlayer({ Farming: 9 });
  account.values.set(20159, 1);
  levelUp(account, "Farming", 1, 9);
  assert.equal(account.values.get(20179) ?? 0, 0);
  account.sent.length = 0;
  click(account, 320, 23);
  assert.deepEqual(account.sent.at(-1), ["sendInterfaceScript", SKILL_GUIDE_V2_INIT, [21, 0, 0, 0]]);
  // A level left waiting from before it was turned off is cleared without a highlight.
  account.values.set(20179, 2);
  account.sent.length = 0;
  click(account, 320, 23);
  assert.equal(account.values.get(20179), 0);
  assert.deepEqual(account.sent.at(-1), ["sendInterfaceScript", SKILL_GUIDE_V2_INIT, [21, 0, 0, 0]]);
});

test("clicking the Skills tab stops its flash on every gameframe; other tabs and flashes are left alone", () => {
  const account = levelledPlayer();
  for (const [root, child] of [[161, 60], [548, 65], [164, 53]]) {
    levelUp(account, "Attack", 1, 2);
    account.values.set(varbit("levelup_list_attack"), 0);
    assert.equal(account.values.get(FLASHSIDE), 2);
    click(account, root, child - 1, { action: 1 });
    assert.equal(account.values.get(FLASHSIDE), 2, "the Combat tab");
    click(account, root, child, { action: 1 });
    assert.equal(account.values.get(FLASHSIDE), 0, `stone1 on ${root}`);
  }
  // A tutorial pointing at another tab keeps its flash through a level-up and a Skills click.
  account.values.set(FLASHSIDE, 4);
  levelUp(account, "Attack", 2, 3);
  click(account, 161, 60, { action: 1 });
  assert.equal(account.values.get(FLASHSIDE), 4);
});
