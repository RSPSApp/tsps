// Run after `yarn build`: node --test tests/wilderness-teleport-warnings.test.cjs
// The Wilderness teleport spells and tablets warn before they teleport while their All Settings row is on (the
// default), and take runes or the tablet only once the player says yes. The spellbook's op10 and the All Settings
// row change the same saved value, and the four enable/disable-all buttons set every row. Ordinary teleports never
// warn. Real Player, Inventory and ClientConnection, with every plugin loaded.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("./helpers/isolated-plugin-runtime.cjs")("wilderness-teleport-warnings");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const drainStaleReply = require("./helpers/queued-teleport-reply.cjs");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const settingsJson = require("../plugins/interface/data/settings.json").settings;

const SPELL_PROMPT = { title: "Are you sure you wish to teleport to the Wilderness?", options: ["Yes, teleport me now.", "No, I want to stay here."] };
const SPELLS = [
  { name: "Dareeyak Teleport", setting: 61, varbit: "dareeyak_teleport_warning" },
  { name: "Carrallanger Teleport", setting: 62, varbit: "carrallagar_teleport_warning" },
  { name: "Annakarl Teleport", setting: 63, varbit: "annakarl_teleport_warning" },
  { name: "Ghorrock Teleport", setting: 64, varbit: "ghorrock_teleport_warning" },
];
const TARGET = { name: "Teleport to Target", setting: 60, varbit: "bounty_teleport_warning" };
const DEEP = "Teleport into the DEEP wilderness?";
const TABLETS = [
  { name: "Ice plateau teleport", setting: 67, varbit: "teletab_ice_plateau_warning", title: DEEP },
  { name: "Cemetery teleport", setting: 68, varbit: "teletab_cemetery_warning", title: DEEP },
  { name: "Wilderness crabs teleport", setting: 69, varbit: "teletab_wildycrabs_warning", title: DEEP },
  { name: "Dareeyak teleport", setting: 70, varbit: "teletab_dareeyak_warning", title: "Teleport into the wilderness?" },
  { name: "Carrallanger teleport", setting: 71, varbit: "teletab_carrallangar_warning", title: "Teleport into the wilderness?" },
  { name: "Annakarl teleport", setting: 72, varbit: "teletab_annakarl_warning", title: DEEP },
  { name: "Ghorrock teleport", setting: 73, varbit: "teletab_ghorrock_warning", title: DEEP },
];
const RUNES = [554, 555, 556, 557, 560, 561, 562, 563, 565, 566];
const LAW_RUNE = 563;

let core;
let playerIndex = 2400;
const settingRows = [];
const settingStructs = new Map();

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  PluginManager.emitServerStartup({});
  after(() => PluginManager.emitServerShutdown({}));
  // All Settings' search view lists every row, categories and rows in key order (Settings.plugin.js catalog()).
  for (const [, structId] of [...CacheDefinitions.getEnumValues(422)].sort(([a], [b]) => a - b)) {
    const category = CacheDefinitions.getStructParams(Number(structId));
    const enumId = Number(category.get(745));
    for (const [, s] of [...CacheDefinitions.getEnumValues(enumId)].sort(([a], [b]) => a - b)) {
      const params = CacheDefinitions.getStructParams(Number(s));
      settingRows.push(Number(params.get(1077)));
      settingStructs.set(Number(params.get(1077)), params);
    }
    // The browser's Chat category also lists the dialogue-display row (setting 303, struct 4452) when the cache lacks it
    // (Settings.plugin.js settingsEnumEntries); it comes after the category's own rows and shifts every later slot.
    if (enumId === 1561 && !settingRows.includes(303)) settingRows.push(303);
  }
});

function createPlayer(t, { spellbook } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(playerIndex++);
  player.setUsername(`wildy-warn-${playerIndex}`);
  player.setRegistered(true);
  player.needsPlacement = false;
  player.getSkillManager().setCurrentLevel(core.Skill.MAGIC, 99, false);
  if (spellbook) player.setSpellbook(spellbook);
  const connection = new ClientConnection(channel);
  connection.player = player;
  t.after(() => {
    PluginManager.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
  });
  PluginManager.emitPlayerLogin({ player, username: player.getUsername() });
  return { player, connection };
}

const varbit = (player, name) => player.getPacketSender().getVarbit(CacheDefinitions.getVarbitId(name));
const saved = (player, name) => player.getAttribute("settings:values")?.[`varbit:${CacheDefinitions.getVarbitId(name)}`];
const teleporting = (player) => player.isTeleportingReturn();

function giveRunes(player) {
  for (const id of RUNES) player.getInventory().add(new core.Item(id, 100), false);
}

function lunarCaster(t) {
  const fixture = createPlayer(t, { spellbook: core.MagicSpellbook.LUNAR });
  const { player } = fixture;
  player.getSkillManager().setMaxLevels(core.Skill.DEFENCE, 99, false);
  player.getSkillManager().setMaxLevels(core.Skill.MAGIC, 99, false);
  const quest = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find(q => q.key === "lunar_diplomacy");
  quest.setStage(player, quest.completionValue);
  giveRunes(player);
  player.getInventory().add(new core.Item(9075, 100), false);
  return fixture;
}

const chooseYes = () => ({ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 });

for (const name of ["Ice Plateau Teleport", "Tele Group Ice Plateau"]) {
  test(`${name} warns before payment and pays once on Yes`, async t => {
    const { player, connection } = lunarCaster(t);
    const xp = [];
    t.mock.method(player.getSkillManager(), "addExperiences", (skill, amount) => {
      if (skill === core.Skill.MAGIC) xp.push(amount);
    });
    await castSpell(connection, name);
    assert.deepEqual(MultiChatboxPrompt.getPending(player), { title: DEEP, options: ["Yes", "No"] });
    answer(player, 2);
    assert.equal(teleporting(player), false);
    assert.deepEqual(xp, []);
    await castSpell(connection, name);
    assert.equal(player.getInventory().getAmount(LAW_RUNE), 100);
    await connection.dispatch([chooseYes(), chooseYes()]);
    connection.processTurnPackets();
    assert.equal(teleporting(player), true);
    assert.deepEqual(xp, [name.startsWith("Tele Group") ? 99 : 96]);
    for (const rune of CacheDefinitions.getSpellRequirements(name).runes) {
      assert.equal(player.getInventory().getAmount(rune.id), 100 - rune.amount);
    }
  });
}

for (const lunar of [false, true]) {
  test(`queued Yes cannot cast a replacement ${lunar ? "Lunar" : "Ancient"} spell`, async t => {
    const { player, connection } = lunar ? lunarCaster(t) : createPlayer(t, { spellbook: core.MagicSpellbook.ANCIENT });
    if (!lunar) giveRunes(player);
    await castSpell(connection, lunar ? "Ice Plateau Teleport" : "Dareeyak Teleport");
    assert.ok(MultiChatboxPrompt.getPending(player));
    await connection.dispatch([chooseYes()]);
    answer(player, 2);
    const second = new ClientConnection(player.getSession().getChannel());
    second.player = player;
    await castSpell(second, lunar ? "Tele Group Ice Plateau" : "Ghorrock Teleport");
    const prompt = MultiChatboxPrompt.getPending(player);
    assert.ok(prompt);
    drainStaleReply(t, connection, 219);
    assert.deepEqual(MultiChatboxPrompt.getPending(player), prompt);
    assert.equal(player.getInventory().getAmount(LAW_RUNE), 100);
    await second.dispatch([chooseYes()]);
    second.processTurnPackets();
    assert.equal(teleporting(player), true);
  });
}

async function castSpell(connection, name, op = 1) {
  const spell = CacheDefinitions.getSpellByName(name);
  assert.ok(spell, name);
  await connection.dispatch([{ type: "widget_action", widgetId: spell.widgetId, groupId: spell.widgetId >>> 16, childId: spell.widgetId & 0xffff, slot: -1, buttonNum: op, itemId: spell.itemId }]);
  connection.processTurnPackets();
}

function tabletId(name) {
  for (let id = 0; id < CacheDefinitions.getCounts().items; id++) {
    const item = CacheDefinitions.getItem(id);
    if (item?.name === name && item.noteTemplate < 0 && item.placeholderTemplate < 0 && (item.inventoryActions ?? []).includes("Break")) return id;
  }
  throw new Error(`no tablet ${name}`);
}

function breakTablet(player, itemId) {
  const items = player.getInventory().getItems();
  const slot = items.findIndex((item) => item?.getId() === itemId);
  assert.ok(slot >= 0, `tablet ${itemId} held`);
  PluginManager.emitItemAction({ player, interfaceId: 149, item: items[slot], itemId, slot, clickType: 1, option: "Break", handled: false });
}

/** Answers the open warning: 1 is the first option (yes), 2 the second (no). */
function answer(player, option) {
  assert.equal(MultiChatboxPrompt.handleInterfaceActionClick({ player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, childId: 1, action: 0, slot: option }), true);
}

/** A row clicked in All Settings' search results, through its clickzone. */
function clickSetting(player, settingId) {
  player.setAttribute("settings-view", -1);
  const slot = settingRows.indexOf(settingId);
  assert.ok(slot >= 0, `setting ${settingId} listed`);
  PluginManager.emitInterfaceActionClick({ player, buttonId: (134 << 16) | 20, groupId: 134, childId: 20, action: 1, slot, handled: false });
}

test("the warning rows are cache toggles over the spells' and tablets' varbits, on by default as live", () => {
  for (const row of [TARGET, ...SPELLS, ...TABLETS]) {
    const params = settingStructs.get(row.setting);
    assert.ok(params, `setting ${row.setting} in the cache`);
    assert.equal(Number(params.get(1078) ?? 0), 0, `setting ${row.setting} is a toggle`);
    assert.equal(settingsJson[row.setting]?.varbit, CacheDefinitions.getVarbitId(row.varbit), `setting ${row.setting} is ${row.varbit}`);
  }
  // A spell's row is on while its varbit is 1, and live sends 1 at login; a tablet's row reads its varbit inverted
  // (param 1084), so 0, never sent, is on.
  for (const row of [TARGET, ...SPELLS]) {
    assert.equal(settingsJson[row.setting].default, 1, `${row.name} defaults on`);
    assert.equal(settingStructs.get(row.setting).get(1084), undefined);
  }
  for (const row of TABLETS) {
    assert.equal(settingsJson[row.setting].default, undefined, `${row.name} defaults to 0, on`);
    assert.equal(Number(settingStructs.get(row.setting).get(1084)), 1, `${row.name} reads its varbit inverted`);
  }
  for (const id of [74, 75, 76, 77]) assert.equal(Number(settingStructs.get(id).get(1078)), 6, `setting ${id} is a button`);
});

test("a new account's spell warnings are on at login", (t) => {
  const { player } = createPlayer(t);
  for (const row of [TARGET, ...SPELLS]) assert.equal(varbit(player, row.varbit), 1, row.name);
  for (const row of TABLETS) assert.equal(varbit(player, row.varbit), 0, row.name);
});

test("each Wilderness spell warns first; No casts nothing and Yes casts, taking the runes then", async (t) => {
  for (const spell of SPELLS) {
    const { player, connection } = createPlayer(t, { spellbook: core.MagicSpellbook.ANCIENT });
    giveRunes(player);
    await castSpell(connection, spell.name);
    assert.deepEqual(MultiChatboxPrompt.getPending(player), SPELL_PROMPT, `${spell.name}: warning`);
    assert.equal(player.getInventory().getAmount(LAW_RUNE), 100, `${spell.name}: nothing taken while asked`);
    answer(player, 2);
    assert.equal(MultiChatboxPrompt.getPending(player), null);
    assert.equal(player.getInventory().getAmount(LAW_RUNE), 100, `${spell.name}: No takes nothing`);
    assert.equal(teleporting(player), false, `${spell.name}: No stays`);
    await castSpell(connection, spell.name);
    answer(player, 1);
    assert.equal(player.getInventory().getAmount(LAW_RUNE), 98, `${spell.name}: Yes takes the runes`);
    assert.equal(teleporting(player), true, `${spell.name}: Yes teleports`);
  }
});

test("queued Yes cannot break a replacement Wilderness tablet", async t => {
  const { player, connection } = createPlayer(t);
  const id = tabletId("Ice plateau teleport");
  player.getInventory().add(new core.Item(id, 2), false);
  breakTablet(player, id);
  await connection.dispatch([chooseYes()]);
  answer(player, 2);
  breakTablet(player, id);
  drainStaleReply(t, connection, 219);
  assert.equal(MultiChatboxPrompt.getPending(player)?.title, DEEP);
  assert.equal(player.getInventory().getAmount(id), 2);
  answer(player, 1);
  assert.equal(teleporting(player), true);
});

test("queued Configure cannot change the replacement Varrock default", async t => {
  const { player, connection } = createPlayer(t, { spellbook: core.MagicSpellbook.NORMAL });
  const emit = PluginManager.emitCustomEvent.bind(PluginManager);
  t.mock.method(PluginManager, "emitCustomEvent", (name, request) => {
    if (name === "diary:is-complete" && request.player === player) request.complete = true;
    else return emit(name, request);
  });
  await castSpell(connection, "Varrock Teleport", 10);
  await connection.dispatch([chooseYes()]);
  answer(player, 2);
  const second = new ClientConnection(player.getSession().getChannel());
  second.player = player;
  await castSpell(second, "Varrock Teleport", 10);
  drainStaleReply(t, connection, 219);
  assert.equal(varbit(player, "varrock_ge_teleport"), 0);
  assert.equal(MultiChatboxPrompt.getPending(player)?.title, "Spellbook/portal default: Varrock");
  await second.dispatch([chooseYes()]);
  second.processTurnPackets();
  assert.equal(varbit(player, "varrock_ge_teleport"), 1);
});

test("with its warning off, a Wilderness spell casts at once", async (t) => {
  for (const spell of SPELLS) {
    const { player, connection } = createPlayer(t, { spellbook: core.MagicSpellbook.ANCIENT });
    giveRunes(player);
    await castSpell(connection, spell.name, 10);
    assert.equal(varbit(player, spell.varbit), 0, `${spell.name}: op10 turns it off`);
    await castSpell(connection, spell.name);
    assert.equal(MultiChatboxPrompt.getPending(player), null, `${spell.name}: no warning`);
    assert.equal(player.getInventory().getAmount(LAW_RUNE), 98);
    assert.equal(teleporting(player), true);
  }
});

test("a spell that can't be cast is refused before any warning, and Yes checks again", async (t) => {
  const { player, connection } = createPlayer(t, { spellbook: core.MagicSpellbook.ANCIENT });
  await castSpell(connection, "Ghorrock Teleport");
  assert.equal(MultiChatboxPrompt.getPending(player), null, "no runes: refused, not warned");
  giveRunes(player);
  await castSpell(connection, "Ghorrock Teleport");
  player.getInventory().deleteNumber(LAW_RUNE, 100);
  answer(player, 1);
  assert.equal(teleporting(player), false, "the runes went while asked: refused on Yes");
});

test("Teleport to Target asks through the same warning while its row is on", (t) => {
  const { player } = createPlayer(t);
  let cast = 0;
  const request = { player, name: "teleport to target", proceed: () => { cast++; }, handled: false };
  PluginManager.emitCustomEvent("spell:teleport-confirm", request);
  assert.equal(request.handled, true);
  assert.deepEqual(MultiChatboxPrompt.getPending(player), SPELL_PROMPT);
  answer(player, 2);
  assert.equal(cast, 0);
  PluginManager.emitCustomEvent("spell:teleport-confirm", { ...request, handled: false });
  answer(player, 1);
  assert.equal(cast, 1);
  clickSetting(player, TARGET.setting);
  const off = { player, name: "teleport to target", proceed: () => {}, handled: false };
  PluginManager.emitCustomEvent("spell:teleport-confirm", off);
  assert.equal(off.handled, false, "off: the spell casts at once");
});

test("each Wilderness tablet warns first; No keeps the tablet and Yes breaks it", (t) => {
  for (const tablet of TABLETS) {
    const { player } = createPlayer(t);
    const id = tabletId(tablet.name);
    player.getInventory().add(new core.Item(id, 2), false);
    breakTablet(player, id);
    assert.deepEqual(MultiChatboxPrompt.getPending(player), { title: tablet.title, options: ["Yes", "No"] }, tablet.name);
    answer(player, 2);
    assert.equal(player.getInventory().getAmount(id), 2, `${tablet.name}: No keeps it`);
    assert.equal(teleporting(player), false, `${tablet.name}: No stays`);
    breakTablet(player, id);
    answer(player, 1);
    assert.equal(teleporting(player), true, `${tablet.name}: Yes teleports`);
  }
});

test("with its row off, a Wilderness tablet breaks at once", (t) => {
  for (const tablet of TABLETS) {
    const { player } = createPlayer(t);
    clickSetting(player, tablet.setting);
    assert.equal(varbit(player, tablet.varbit), 1, `${tablet.name}: row off sets 1`);
    const id = tabletId(tablet.name);
    player.getInventory().add(new core.Item(id, 1), false);
    breakTablet(player, id);
    assert.equal(MultiChatboxPrompt.getPending(player), null, `${tablet.name}: no warning`);
    assert.equal(teleporting(player), true, tablet.name);
  }
});

test("the spellbook's op10 and the All Settings row change the same saved value", async (t) => {
  for (const spell of SPELLS) {
    const { player, connection } = createPlayer(t, { spellbook: core.MagicSpellbook.ANCIENT });
    await castSpell(connection, spell.name, 10);
    assert.equal(varbit(player, spell.varbit), 0, `${spell.name}: op10 off`);
    assert.equal(saved(player, spell.varbit), 0, `${spell.name}: saved by All Settings`);
    clickSetting(player, spell.setting);
    assert.equal(varbit(player, spell.varbit), 1, `${spell.name}: row back on`);
    await castSpell(connection, spell.name, 10);
    assert.equal(varbit(player, spell.varbit), 0, `${spell.name}: op10 reads the row's value`);
    PluginManager.emitPlayerLogin({ player, username: player.getUsername() });
    assert.equal(varbit(player, spell.varbit), 0, `${spell.name}: kept over a relog`);
  }
});

test("the enable/disable-all buttons set every spell's and every tablet's warning", (t) => {
  const { player } = createPlayer(t);
  clickSetting(player, 76);
  for (const row of [TARGET, ...SPELLS]) assert.equal(varbit(player, row.varbit), 0, `76 turns off ${row.name}`);
  for (const row of TABLETS) assert.equal(varbit(player, row.varbit), 0, `76 leaves ${row.name}`);
  clickSetting(player, 74);
  for (const row of TABLETS) assert.equal(varbit(player, row.varbit), 1, `74 turns off ${row.name}`);
  clickSetting(player, 77);
  for (const row of [TARGET, ...SPELLS]) assert.equal(varbit(player, row.varbit), 1, `77 turns on ${row.name}`);
  for (const row of TABLETS) assert.equal(varbit(player, row.varbit), 1, `77 leaves ${row.name}`);
  clickSetting(player, 75);
  for (const row of TABLETS) assert.equal(varbit(player, row.varbit), 0, `75 turns on ${row.name}`);
  clickSetting(player, 74);
  PluginManager.emitPlayerLogin({ player, username: player.getUsername() });
  for (const row of TABLETS) assert.equal(varbit(player, row.varbit), 1, `${row.name} kept over a relog`);
  for (const row of [TARGET, ...SPELLS]) assert.equal(varbit(player, row.varbit), 1, `${row.name} kept over a relog`);
});

test("ordinary teleports never warn", async (t) => {
  for (const [name, spellbook] of [["Varrock Teleport", core.MagicSpellbook.NORMAL], ["Paddewwa Teleport", core.MagicSpellbook.ANCIENT], ["Lassar Teleport", core.MagicSpellbook.ANCIENT]]) {
    const { player, connection } = createPlayer(t, { spellbook });
    giveRunes(player);
    await castSpell(connection, name);
    assert.equal(MultiChatboxPrompt.getPending(player), null, `${name}: no warning`);
    assert.equal(teleporting(player), true, `${name}: teleports`);
  }
  for (const name of ["Varrock teleport", "Lassar teleport", "Lumbridge teleport"]) {
    const { player } = createPlayer(t);
    const id = tabletId(name);
    player.getInventory().add(new core.Item(id, 1), false);
    breakTablet(player, id);
    assert.equal(MultiChatboxPrompt.getPending(player), null, `${name} tablet: no warning`);
    assert.equal(teleporting(player), true, `${name} tablet: teleports`);
  }
});

test("the spells' old warning attribute is cleared at login", (t) => {
  const { player } = createPlayer(t);
  player.setAttribute("spell-teleports:wilderness-warnings", 0b10001);
  PluginManager.emitPlayerLogin({ player, username: player.getUsername() });
  assert.equal(player.getAttribute("spell-teleports:wilderness-warnings"), 0);
  for (const row of [TARGET, ...SPELLS]) assert.equal(varbit(player, row.varbit), 1, `${row.name} on`);
});

for (const source of ["staff", "pouch", "staff replaced by pouch", "Tele Block"]) {
  test(`Ghorrock rechecks ${source} on Yes`, async t => {
    const { player, connection } = createPlayer(t, { spellbook: core.MagicSpellbook.ANCIENT });
    player.setLocation(new core.Location(3241, 3610, 0));
    const I = core.ItemIdentifiers, inventory = player.getInventory();
    const pouch = require("../plugins/items/runepouch/Common.RunePouch");
    inventory.add(new core.Item(I.LAW_RUNE, 2), false);
    inventory.add(new core.Item(I.RUNE_POUCH), false);
    const weapon = core.Equipment.WEAPON_SLOT;
    if (source.startsWith("staff")) player.getEquipment().setItem(weapon, new core.Item(I.STAFF_OF_WATER));
    else pouch.store(player, I.WATER_RUNE, 8);
    await castSpell(connection, "Ghorrock Teleport");
    assert.equal(MultiChatboxPrompt.getPending(player)?.title, SPELL_PROMPT.title);
    if (source.startsWith("staff")) player.getEquipment().setItem(weapon, new core.Item(-1, 0));
    if (source === "staff replaced by pouch") pouch.store(player, I.WATER_RUNE, 8);
    if (source === "pouch") pouch.take(player, 0, 8);
    if (source === "Tele Block") core.TeleBlock.apply(player, "an Elder Chaos druid");
    await connection.dispatch([chooseYes()]);
    connection.processTurnPackets();
    const paid = source === "staff replaced by pouch";
    assert.equal(teleporting(player), paid);
    assert.equal(inventory.getAmount(I.LAW_RUNE), paid ? 0 : 2);
    assert.equal(pouch.amountOf(player, I.WATER_RUNE), source === "Tele Block" ? 8 : 0);
  });
}

for (const kind of ["Ancient", "tablet", "Configure"]) {
  for (const exit of ["cancelled force", "logout"]) {
    test(`${kind} ignores a queued Yes after ${exit}`, async t => {
      const { player, connection } = createPlayer(t, {
        spellbook: kind === "Ancient" ? core.MagicSpellbook.ANCIENT : core.MagicSpellbook.NORMAL,
      });
      const id = tabletId("Ice plateau teleport");
      giveRunes(player);
      player.getInventory().add(new core.Item(id, 1), false);
      if (kind === "Configure") {
        const emit = PluginManager.emitCustomEvent.bind(PluginManager);
        t.mock.method(PluginManager, "emitCustomEvent", (name, request) => {
          if (name === "diary:is-complete" && request.player === player) request.complete = true;
          else return emit(name, request);
        });
        await castSpell(connection, "Varrock Teleport", 10);
      } else if (kind === "tablet") breakTablet(player, id);
      else await castSpell(connection, "Ghorrock Teleport");
      assert.ok(MultiChatboxPrompt.getPending(player));
      await connection.dispatch([chooseYes()]);
      if (exit === "logout") {
        player.requestLogout();
        assert.ok(player.isLeavingWorld());
      } else {
        new core.ForceMovementTask(player, 3,
          new core.ForceMovement(player.getLocation().clone(), new core.Location(1, 0, 0), 0, 150, 1, 819)).stop();
      }
      connection.processTurnPackets();
      assert.equal(teleporting(player), false);
      assert.equal(player.getInventory().getAmount(id), 1);
      assert.equal(player.getInventory().getAmount(LAW_RUNE), 100);
      assert.equal(varbit(player, "varrock_ge_teleport"), 0);
    });
  }
}

for (const level of [20, 21]) {
  test(`Ghorrock checks Wilderness level ${level} before warning or payment`, async t => {
    const { player, connection } = createPlayer(t, { spellbook: core.MagicSpellbook.ANCIENT });
    giveRunes(player);
    const y = level === 20 ? 3679 : 3680;
    player.setLocation(new core.Location(3241, y, 0));
    player.setWildernessLevel(core.Wilderness.levelAt(3241, y));
    assert.equal(player.getWildernessLevel(), level);
    await castSpell(connection, "Ghorrock Teleport");
    assert.equal(!!MultiChatboxPrompt.getPending(player), level === 20);
    if (level === 20) answer(player, 1);
    assert.equal(teleporting(player), level === 20);
    assert.equal(player.getInventory().getAmount(LAW_RUNE), level === 20 ? 98 : 100);
  });
}

// All Settings (134) allows gameplay, so its open window must not end the warning.
for (const name of ["Dareeyak Teleport", "Ice Plateau Teleport"]) {
  test(`${name} still asks and casts with All Settings open`, async t => {
    const { player, connection } = name.startsWith("Ice") ? lunarCaster(t) : createPlayer(t, { spellbook: core.MagicSpellbook.ANCIENT });
    if (!name.startsWith("Ice")) giveRunes(player);
    await connection.dispatch([{ type: "widget_action", groupId: 116, childId: 32, widgetId: (116 << 16) | 32, buttonNum: 1 }]);
    connection.processTurnPackets();
    assert.equal(player.getInterfaceId(), 134, "All Settings open");
    await castSpell(connection, name);
    core.TaskManager.process();
    core.TaskManager.process();
    assert.ok(MultiChatboxPrompt.getPending(player), "the warning stays up");
    await connection.dispatch([chooseYes()]);
    connection.processTurnPackets();
    assert.equal(teleporting(player), true);
  });
}

for (const name of ["Cemetery teleport", "Annakarl teleport"]) {
  test(`${name}: a stack that grows while the warning is up keeps it, and Yes uses one`, async t => {
    const { player, connection } = createPlayer(t);
    const id = tabletId(name);
    player.getInventory().adds(id, 1);
    breakTablet(player, id);
    player.getInventory().adds(id, 1);
    core.TaskManager.process();
    core.TaskManager.process();
    assert.ok(MultiChatboxPrompt.getPending(player), "the warning stays up");
    await connection.dispatch([chooseYes()]);
    connection.processTurnPackets();
    assert.equal(teleporting(player), true);
    for (let tick = 0; tick < 3; tick++) core.TaskManager.process();
    assert.equal(player.getInventory().getAmount(id), 1);
  });
}
