"use strict";
// The combat tab's "Category: <name>" line (combat_interface:category, 593:5). Live writes it at login,
// on every weapon change and straight after a ship landing re-mounts the tab (rsprox 239/04283: login
// "Category: Spear", unequip "Category: Unarmed", landing tick 113 "Category: Unarmed"; the rev 243
// Entrana landings 920743, 921156, 922097, 923107, 923111 agree). Real Player, real packets.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver(); // Agility course files still require src/ paths
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { WeaponInterfaceManager } = require("../dist/game/content/combat/WeaponInterfaceManager");
const { WeaponInterfaces } = require("../dist/game/content/combat/WeaponInterfaces");
const { TaskManager } = require("../dist/game/task/TaskManager");

const CATEGORY = (593 << 16) | 5;
let core, I;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  I = core.ItemIdentifiers;
  require("../plugins/items/ItemDefinitionLoader.plugin").register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
});

const channel = () => ({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });
let nextIndex = 5300;

/** A real player whose outgoing packets are kept; `texts()` lists the 593:5 texts sent so far. */
function player(t, weapon = -1) {
  const p = new Player(new PlayerSession(channel()));
  p.setIndex(nextIndex++); p.setUsername("category" + p.getIndex()); p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(3222, 3218, 0)); p.needsPlacement = false;
  if (weapon > 0) p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(weapon, 1));
  const packets = [];
  const session = p.getSession();
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet) => { packets.push(Buffer.from(packet)); return send(packet); };
  const uid = Buffer.alloc(4); uid.writeInt32BE(CATEGORY);
  const texts = () => packets
    .filter((packet) => packet.includes(uid) && packet.includes(Buffer.from("Category: ")))
    .map((packet) => { const at = packet.indexOf("Category: "); return packet.subarray(at, packet.indexOf(0, at)).toString("latin1"); });
  t.after(() => { TaskManager.cancelTasks(p); p.setRegistered(false); });
  return { p, texts };
}

test("assign writes the weapon's category to 593:5, as live does at login and on equip", (t) => {
  const unarmed = player(t);
  WeaponInterfaceManager.assign(unarmed.p);
  assert.deepEqual(unarmed.texts(), ["Category: Unarmed"]);

  for (const [weapon, name] of [[I.ABYSSAL_WHIP, "Whip"], [I.DRAGON_DAGGER, "Stab Sword"], [I.RUNE_SCIMITAR, "Slash Sword"], [I.MAGIC_SHORTBOW, "Bow"]]) {
    const armed = player(t, weapon);
    WeaponInterfaceManager.assign(armed.p);
    assert.deepEqual(armed.texts(), [`Category: ${name}`], `weapon ${weapon}`);
  }
});

test("the category is sent again on every assign and after a combat tab re-mount, not deduped", (t) => {
  const { p, texts } = player(t, I.ABYSSAL_WHIP);
  WeaponInterfaceManager.assign(p);
  WeaponInterfaceManager.assign(p); // live re-sends it when a weapon of the same category is wielded
  p.getPacketSender().closeSubInterface((161 << 16) | 76);
  p.getPacketSender().sendTabInterface(0, 593);
  WeaponInterfaceManager.sendCategoryText(p);
  assert.deepEqual(texts(), ["Category: Whip", "Category: Whip", "Category: Whip"]);
});

test("every weapon category the server uses has a category name", () => {
  for (const [key, weapon] of Object.entries(WeaponInterfaces)) {
    if (typeof weapon?.getCategory !== "function") continue;
    assert.ok(WeaponInterfaceManager.CATEGORY_NAMES[weapon.getCategory()], `${key} (category ${weapon.getCategory()}) has no name`);
  }
});

test("a ship landing re-mounts the combat tab and writes its category (real ferry path)", (t) => {
  const Ferries = require("../plugins/world/Ferries.plugin");
  Ferries.register(PluginManager.createApi("CategoryTextFerries"));
  const { Voyages, Common } = Ferries._test;
  const { p, texts } = player(t);
  WeaponInterfaceManager.assign(p);
  p.setLocation(new core.Location(3048, 3234, 0));
  t.after(() => Voyages.landNow({ player: p }));
  assert.equal(Voyages.travel(p, "entrana"), true, "the Entrana boat leaves");
  const before = texts().length;
  for (let n = 0; Common.travelling(p) && n < 40; n++) TaskManager.process();
  assert.equal(Common.travelling(p), false, "the boat landed");
  assert.deepEqual(texts().slice(before), ["Category: Unarmed"], "the landing writes the category once");
});

test("the other combat-tab restores (Temple Trekking, quest cutscenes) send the category line again", (t) => {
  // Live sends "Category: <name>" after every combat-tab mount; these restores re-mount 593 after a scene or minigame.
  const Common = require("../plugins/minigames/templetrekking/Common.TempleTrekking");
  Common.init({ core });
  const trek = player(t, I.ABYSSAL_WHIP);
  WeaponInterfaceManager.assign(trek.p);
  Common.restoreTabs(trek.p);
  assert.deepEqual(trek.texts(), ["Category: Whip", "Category: Whip"], "once at assign, again after the restore");

  const QuestScenes = require("../plugins/quests/QuestScenes");
  QuestScenes.init(core);
  const { restoreSideTabs } = QuestScenes;
  const scene = player(t);
  restoreSideTabs(scene.p);
  assert.deepEqual(scene.texts(), ["Category: Unarmed"]);
});

test("closing the autocast selector re-mounts the combat tab and sends the category again", (t) => {
  // rsprox 243/920609 (normal world): autocast 201 open, then 593 mounted and "Category: Staff" sent.
  const { Autocasting } = require("../dist/game/content/combat/magic/Autocasting");
  const caster = player(t, I.STAFF_OF_AIR);
  WeaponInterfaceManager.assign(caster.p);
  assert.equal(Autocasting.handleWidgetAction(caster.p, 201, 1, 0), true, "slot 0 closes the selector");
  assert.deepEqual(caster.texts(), ["Category: Staff", "Category: Staff"], "once at assign, again after the selector closes");
});

test("Agility alone (Quests plugin off) gives the shortcut tab restores their category line", (t) => {
  // The River Lum raft (Misthalin.Agility.js) and the Kandarin shortcut call QuestScenes.restoreSideTabs; with the
  // Quests plugin disabled only Agility's register can hand QuestScenes its core. Fresh modules, so no earlier init counts.
  for (const file of ["../plugins/quests/QuestScenes", "../plugins/skills/Agility.plugin"]) delete require.cache[require.resolve(file)];
  const QuestScenes = require("../plugins/quests/QuestScenes");
  const noop = () => {};
  const api = new Proxy({ core, log: noop, getItemOnGroundManager: () => ({}) }, {
    get: (target, name) => (name in target ? target[name] : noop),
  });
  require("../plugins/skills/Agility.plugin").register(api);
  QuestScenes.init(undefined); // a mock api without core does not clear it
  const shortcutUser = player(t);
  QuestScenes.restoreSideTabs(shortcutUser.p);
  assert.deepEqual(shortcutUser.texts(), ["Category: Unarmed"]);
});
