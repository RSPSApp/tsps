// Run after `yarn build`: node --test tests/pete-kayers-prayer.test.cjs
//
// Pete Kayer's menu, the session a challenge runs in and Prayer Protection: every plugin loaded, clicks sent through
// ClientConnection.dispatch, and the challenge's own task run by TaskManager.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("pete-kayers-prayer");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
const Dragonfire = require("../plugins/combat/DragonfireProtection");

const Common = require("../plugins/minigames/petekayer/Common.PeteKayer");
const Session = require("../plugins/minigames/petekayer/Session.PeteKayer");
const { START_BUTTON, starters } = require("../plugins/minigames/petekayer/Menu.PeteKayer");
const Completion = require("../plugins/minigames/petekayer/Completion.PeteKayer");

const { data } = Common;
const PETE = [3139, 3630];
const BESIDE = [3139, 3631];
const CHALLENGES = 3;
const TALK_TO = 1;
const QUICK_EXIT = 3;
const PRAYER_INDEX = 0;
const MEDIUM_INDEX = 6;
const EXPERT_INDEX = 7;
const NO_CHALLENGE = -1;
const SPECIAL_VARP = 300;
const INVENTORY = 149;
const DRINK = 2;
const DIVINE = "potions:divine:state";
const STYLES = "combat:style-by-category";
const BARE_HANDS = 0;
const GUIDE_PRICES = [387, 3];
const ADD_ALL = [464, 10];
const WAITING = "inventory:window-items";
const PRAYERS = { MELEE: "PROTECT_FROM_MELEE", RANGED: "PROTECT_FROM_MISSILES", MAGIC: "PROTECT_FROM_MAGIC" };

let core;
let next = 5600;
const D = () => core.CacheDefinitions;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...PETE);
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
  p.setUsername("peteqa" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(BESIDE[0], BESIDE[1], 0));
  p.needsPlacement = false;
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

async function send(f, packet) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
}

function pete(t) {
  const npc = core.NPC.create(D().getNpcId("pvptut_tutor"), new core.Location(PETE[0], PETE[1], 0));
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  return npc;
}

function ticks(count = 1) {
  for (let i = 0; i < count; i++) core.TaskManager.process();
}

/** A move is sent with the next player update, which clears its flag; no update runs here. */
function arrive(f) {
  f.p.setNeedsPlacement(false);
}

const menuOpen = (f) => f.sender.isSubInterfaceOpen(D().getInterfaceId("pvptut_ui")) === true;
/** A boolean, because a failed assertion on the session itself would print the whole world. */
const inChallenge = (f) => Session.sessionOf(f.p) !== null;
const varbit = (f, name) => f.sender.getVarbit(D().getVarbitId(name));
const activeVarp = (f) => f.sender.getVarp(D().getVarpId(data.activeVarp));

async function openMenu(t, f) {
  arrive(f);
  await send(f, { type: "npc_option", index: pete(t).getIndex(), clickType: CHALLENGES });
  for (let i = 0; i < 6 && !menuOpen(f); i++) {
    core.TaskManager.processWalkTo(f.p.getIndex());
    ticks();
  }
}

function pressStart(f, slot) {
  const widgetId = D().getComponentId(START_BUTTON);
  return send(f, { type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, buttonNum: 1, opId: 1, slot, itemId: -1 });
}

async function startPrayer(t, f) {
  await openMenu(t, f);
  await pressStart(f, PRAYER_INDEX);
  const session = Session.sessionOf(f.p);
  assert.equal(session !== null, true, "the challenge is running");
  arrive(f);
  clickAway(f);
  return session;
}

/** Closes what Pete is saying, as walking off does. */
function clickAway(f) {
  if (f.sender.getChatboxGroupId() >= 0) f.sender.sendInterfaceRemoval();
}

const BESIDE_PARTNER = [2660, 5929];
const pace = (session) => (session.endless ? data.prayer.fasterTicks : data.prayer.everyTicks);

/** Runs to just after the partner's next attack, praying against it (or against nothing). */
function nextAttack(f, session, protect = true) {
  const { PrayerHandler } = core;
  clickAway(f);
  f.p.setLocation(session.area.at(BESIDE_PARTNER));
  do {
    ticks();
    PrayerHandler.deactivatePrayers(f.p);
    if (protect) PrayerHandler.activatePrayerPrayerId(f.p, PrayerHandler[PRAYERS[session.attack.style]]);
  } while (session.clock % pace(session) !== data.prayer.warningTicks);
  ticks();
}

test("Pete's Challenges opens the menu, and Start does nothing without it or on a locked fight", async (t) => {
  const f = actor(t);
  await pressStart(f, PRAYER_INDEX);
  assert.equal(inChallenge(f), false, "a Start sent with the menu closed");
  await openMenu(t, f);
  assert.equal(menuOpen(f), true);
  await pressStart(f, EXPERT_INDEX);
  assert.equal(inChallenge(f), false, "the final challenge is locked");
});

test("Start pressed twice at once, and on every tick after, starts one challenge", async (t) => {
  const f = actor(t);
  f.inv.setItem(0, new core.Item(core.ItemIdentifiers.COAL, 3));
  await openMenu(t, f);
  const widgetId = D().getComponentId(START_BUTTON);
  const press = { type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, buttonNum: 1, opId: 1, slot: PRAYER_INDEX, itemId: -1 };
  await f.c.dispatch([press, { ...press }]);
  f.c.processTurnPackets();
  const session = Session.sessionOf(f.p);
  assert.equal(session !== null, true);
  for (let i = 0; i < 4; i++) {
    ticks();
    await send(f, { ...press });
    assert.equal(Session.sessionOf(f.p) === session, true);
  }
  Session.end(f.p);
  assert.deepEqual([f.inv.getAmount(core.ItemIdentifiers.COAL), inChallenge(f)], [3, false]);
});

test("a challenge holds the player's things and stats, and gives them back at Pete's side", async (t) => {
  const f = actor(t);
  const { Skill, Item, ItemIdentifiers, Equipment } = core;
  const skills = f.p.getSkillManager();
  f.inv.setItem(3, new Item(ItemIdentifiers.SHARK, 1));
  f.p.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(ItemIdentifiers.ABYSSAL_WHIP, 1));
  skills.setMaxLevels(Skill.PRAYER, 31, false);
  skills.setCurrentLevel(Skill.PRAYER, 12, false);
  await startPrayer(t, f);
  assert.equal(menuOpen(f), false);
  assert.equal(f.inv.getFreeSlots(), 28);
  assert.equal(f.p.getEquipment().getItems()[Equipment.WEAPON_SLOT].getId(), -1);
  assert.equal(skills.getMaxLevel(Skill.PRAYER), 99, "the row raises Prayer to 99");
  assert.equal(skills.getMaxLevel(Skill.HITPOINTS), 99);
  assert.equal(activeVarp(f), D().getDbRowId("pvptut_prayer"));
  const attack = skills.getExperience(Skill.ATTACK);
  skills.addExperiences(Skill.ATTACK, 1000);
  assert.equal(skills.getExperience(Skill.ATTACK), attack, "no experience");

  const queue = f.p.getCombat().getHitQueue();
  queue.addPendingDamage([new core.HitDamage(40, core.HitMask.RED)]);
  assert.equal(queue.hasPendingWork(), true);
  assert.equal(Session.end(f.p), true);
  assert.equal(queue.hasPendingWork(), false, "no arena hit follows them out");
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], data.exit);
  assert.equal(f.inv.getItems()[3].getId(), ItemIdentifiers.SHARK, "back in its own slot");
  assert.equal(f.p.getEquipment().getItems()[Equipment.WEAPON_SLOT].getId(), ItemIdentifiers.ABYSSAL_WHIP);
  assert.deepEqual([skills.getCurrentLevel(Skill.PRAYER), skills.getMaxLevel(Skill.PRAYER)], [12, 31]);
  assert.equal(activeVarp(f), NO_CHALLENGE);
  assert.equal(Session.stashed(f.p), null);
});

test("he comes back to a free tile, with whatever reached him in the arena", async (t) => {
  const f = actor(t);
  const { ItemIdentifiers, Location, RegionManager } = core;
  assert.equal(RegionManager.blocked(new Location(data.exit[0], data.exit[1], 0), null), false);
  for (let slot = 0; slot < 27; slot++) f.inv.setItem(slot, new core.Item(ItemIdentifiers.SHARK, 1));
  await startPrayer(t, f);
  f.inv.adds(ItemIdentifiers.COINS, 500);
  Session.end(f.p);
  assert.equal(f.inv.getAmount(ItemIdentifiers.SHARK), 27);
  assert.equal(f.inv.getAmount(ItemIdentifiers.COINS), 500, "collected in the arena, and theirs");
});

test("poison, an unused Vengeance and a Tele Block wait outside, and nobody teleports out of them", async (t) => {
  const f = actor(t);
  const { Location, TeleportHandler } = core;
  f.p.setPoisonDamage(6);
  f.p.setSpecialPercentage(40);
  core.CombatSpecial.updateBar(f.p);
  f.p.setHasVengeance(true);
  f.p.getCombat().getTeleblockTimer().start(200);
  const session = await startPrayer(t, f);
  assert.equal(f.p.getPoisonDamage(), 0);
  assert.equal(f.p.hasVengeanceReturn(), false);
  assert.equal(TeleportHandler.destinationAllowed(f.p, new Location(3222, 3218, 0)), false);
  assert.equal(session.area.barsFollowers(f.p), true, "a pet waits outside");
  assert.equal(f.sender.getVarp(SPECIAL_VARP), 1000, "the special attack orb shows the full bar");
  Session.end(f.p);
  assert.equal(f.sender.getVarp(SPECIAL_VARP), 400);
  assert.equal(f.p.getPoisonDamage(), 6);
  assert.equal(f.p.hasVengeanceReturn(), true);
  assert.ok(f.p.getCombat().getTeleblockTimer().secondsRemaining() > 0);
});

test("the scoreboard has the slot beside the minimap, leaves the Wilderness block alone, and goes with the challenge", async (t) => {
  const f = actor(t);
  const open = (name) => f.sender.isSubInterfaceOpen(D().getInterfaceId(name));
  const slots = [];
  const mount = f.sender.sendSubInterface;
  f.sender.sendSubInterface = function (target, group, ...rest) {
    if (group === D().getInterfaceId("pvptut_scoreboard_ui")) slots.push(target);
    return mount.call(this, target, group, ...rest);
  };
  f.sender.sendSubInterface(D().getComponentId("toplevel_osrs_stretch:pvp_icons"), D().getInterfaceId("pvp_icons"), 1);
  await startPrayer(t, f);
  assert.deepEqual(slots, [D().getComponentId("toplevel_osrs_stretch:overlay_hud")]);
  assert.deepEqual([open("pvptut_scoreboard_ui"), open("pvp_icons")], [true, true]);
  Session.end(f.p);
  assert.deepEqual([open("pvptut_scoreboard_ui"), open("pvp_icons")], [false, true]);
});

test("a fight stays locked until the basics are complete, whatever the client sends", async (t) => {
  const f = actor(t);
  const MEDIUM = "pvptut_boss_medium";
  starters.set(MEDIUM, () => {});
  t.after(() => starters.delete(MEDIUM));
  const { count } = data.locks;
  const complete = (name) => f.sender.sendVarbit(D().getVarbitId(name), 1);
  count.slice(1).forEach(complete);
  await openMenu(t, f);
  await pressStart(f, MEDIUM_INDEX);
  assert.equal(inChallenge(f), false, "one basic short");
  complete(count[0]);
  await pressStart(f, MEDIUM_INDEX);
  assert.equal(inChallenge(f), true);
});

test("Start from away from Pete does nothing, even with his menu open", async (t) => {
  const f = actor(t);
  await openMenu(t, f);
  f.p.setLocation(new core.Location(3222, 3218, 0));
  assert.equal(menuOpen(f), true);
  await pressStart(f, PRAYER_INDEX);
  assert.equal(inChallenge(f), false);
});

test("logging out gives everything back too", async (t) => {
  const f = actor(t);
  f.inv.setItem(0, new core.Item(core.ItemIdentifiers.SHARK, 1));
  const session = await startPrayer(t, f);
  session.area.leave(f.p, true);
  assert.equal(f.inv.getItems()[0].getId(), core.ItemIdentifiers.SHARK);
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], data.exit, "saved beside Pete, not on the copy");
  assert.equal(inChallenge(f), false);
});

/** What a world that restarts now would read back: the save as its file holds it. */
function written(p) {
  const codec = new JsonPlayerPersistence();
  const text = JSON.stringify(PlayerSave.fromPlayer(p), codec.replacer.bind(codec));
  return { text, save: codec.hydratePlayerSave(JSON.parse(text, codec.reviver.bind(codec))) };
}

/** Loaded with no login event, so nothing of any plugin's runs. */
function reloaded(t, save) {
  const g = actor(t);
  save.applyToPlayer(g.p);
  return g;
}

test("a save made in a challenge holds the player's own character, and needs no plugin to be read", async (t) => {
  const f = actor(t);
  const { Item, ItemIdentifiers: Ids, Equipment, MagicSpellbook, Skill } = core;
  const skills = f.p.getSkillManager();
  const worn = Equipment.WEAPON_SLOT;
  f.inv.setItem(5, new Item(Ids.SHARK, 1));
  f.p.getEquipment().setItem(worn, new Item(Ids.ABYSSAL_WHIP, 1, { note: "kept" }));
  skills.setMaxLevels(Skill.PRAYER, 31, false);
  skills.setCurrentLevel(Skill.PRAYER, 12, false);
  f.p.setSpellbook(MagicSpellbook.LUNAR);
  f.p.setSpecialPercentage(40);
  f.p.setRunEnergy(33);
  f.p.setPoisonDamage(6);
  f.p.setHasVengeance(true);
  Dragonfire.setDragonfireProtection(f.p, { tier: Dragonfire.DragonfireProtectionTier.ANTIFIRE, seconds: 300, label: "antifire potion" });
  await startPrayer(t, f);
  // What the challenge leaves on them instead, none of which may be saved.
  f.p.setPoisonDamage(3);
  f.p.setSpellbook(MagicSpellbook.ANCIENT);
  Dragonfire.setDragonfireProtection(f.p, { tier: Dragonfire.DragonfireProtectionTier.SUPER_ANTIFIRE, seconds: 90, label: "super antifire" });
  const { text, save } = written(f.p);
  assert.equal(text.includes("pete-kayer"), false, "nothing in it is this plugin's");
  assert.equal(inChallenge(f), true, "a save doesn't end the challenge");
  assert.equal(f.inv.getFreeSlots(), 28);

  const { p, inv } = reloaded(t, save);
  assert.equal(inv.getItems()[5].getId(), Ids.SHARK, "in its own slot");
  assert.equal(inv.getFreeSlots(), 27);
  assert.deepEqual([p.getEquipment().getItems()[worn].getId(), p.getEquipment().getItems()[worn].getMeta()], [Ids.ABYSSAL_WHIP, { note: "kept" }]);
  assert.deepEqual([p.getSkillManager().getCurrentLevel(Skill.PRAYER), p.getSkillManager().getMaxLevel(Skill.PRAYER)], [12, 31]);
  assert.equal(p.getSpellbook() === MagicSpellbook.LUNAR, true);
  assert.deepEqual([p.getSpecialPercentage(), p.getRunEnergy(), p.getPoisonDamage()], [40, 33, 6]);
  assert.equal(p.hasVengeanceReturn(), false, "ends on logging out, as anywhere else");
  assert.equal(Dragonfire.getDragonfireProtectionTier(p), Dragonfire.DragonfireProtectionTier.ANTIFIRE);
  assert.equal(save.attributes[Dragonfire.ATTR_DRAGONFIRE_TIER]?.tier, Dragonfire.DragonfireProtectionTier.ANTIFIRE, "the tier a login rebuilds it from");
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], data.exit);
});

/** A save as plain data, without the tile, or the bare hands' attack style that taking off a weapon always sets. */
function plain(p) {
  const { position, fightType, ...save } = JSON.parse(written(p).text);
  delete save.attributes[STYLES][BARE_HANDS];
  return save;
}

/** Holds the clock still: the antifire and Vengeance timers run on real seconds, and a busy machine takes some. */
function holdClock(t) {
  for (const clock of [performance, Date]) {
    const at = clock.now();
    const own = Object.getOwnPropertyDescriptor(clock, "now");
    clock.now = () => at;
    t.after(() => (own ? Object.defineProperty(clock, "now", own) : delete clock.now));
  }
}

test("a save made in a challenge is the one made just before it, but for the tile", async (t) => {
  holdClock(t);
  const f = actor(t);
  const { Item, ItemIdentifiers: Ids, Skill, WeaponInterfaceManager } = core;
  const skills = f.p.getSkillManager();
  for (const skill of [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.HITPOINTS]) {
    skills.setMaxLevels(skill, 60, false);
    skills.setCurrentLevel(skill, 60, false);
  }
  f.inv.setItem(0, new Item(Ids.DIVINE_SUPER_ATTACK_POTION_4_, 1));
  await send(f, { type: "widget_action", widgetId: INVENTORY << 16, groupId: INVENTORY, childId: 0, buttonNum: DRINK, slot: 0, itemId: Ids.DIVINE_SUPER_ATTACK_POTION_4_ });
  assert.ok(f.p.getAttribute(DIVINE)?.targets.length > 0, "the potion's effect is running");
  assert.ok(skills.getCurrentLevel(Skill.ATTACK) > 60);
  Dragonfire.setDragonfireProtection(f.p, { tier: Dragonfire.DragonfireProtectionTier.ANTIFIRE, seconds: 300, label: "antifire potion" });
  f.p.setPoisonDamage(6);
  f.p.setHasVengeance(true);
  f.p.getVengeanceTimer().start(30);
  f.p.setSpecialPercentage(40);
  f.p.setRunEnergy(33);
  f.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new Item(Ids.ABYSSAL_WHIP, 1));
  WeaponInterfaceManager.assign(f.p);
  f.p.setAttribute(STYLES, { [f.p.getWeapon().getCategory()]: 1 });
  WeaponInterfaceManager.assign(f.p);
  const style = f.p.getFightType();
  f.p.getCombat().getPoisonClock().tickPulse(false);
  const outside = plain(f.p);
  await startPrayer(t, f);
  arrive(f);
  ticks(data.prayer.everyTicks);
  const during = written(f.p).save;
  assert.deepEqual(plain(f.p), outside);
  const { p } = reloaded(t, during);
  WeaponInterfaceManager.assign(p);
  assert.equal(p.getFightType() === style, true, "the login finds the whip's own style again");
});

/** Guide prices opened in the arena, with everything carried put in it. */
async function guidePrices(f) {
  const press = ([group, child]) => send(f, { type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child, buttonNum: 1, opId: 1, slot: -1, itemId: -1 });
  await press(GUIDE_PRICES);
  await press(ADD_ALL);
  assert.equal(f.p.getInterfaceId(), ADD_ALL[0]);
  assert.equal(f.inv.getValidItems().length, 0, "the window holds it all");
}

/** A rune 2h sword in Guide prices, and the inventory filled up with coal meanwhile. */
async function fullWithWindow(t) {
  const { Item, ItemIdentifiers: Ids } = core;
  const f = actor(t);
  await startPrayer(t, f);
  arrive(f);
  f.inv.setItem(0, new Item(Ids.RUNE_2H_SWORD, 1));
  await guidePrices(f);
  for (let slot = 0; slot < 28; slot++) f.inv.setItem(slot, new Item(Ids.COAL, 1));
  return f;
}
const swordsBeside = (p) => (p.getAttribute(WAITING) ?? []).map(({ id, amount }) => [id, amount]);

test("what Guide prices holds with a full inventory lands on Pete's side after Quick-exit", async (t) => {
  const { ItemIdentifiers: Ids, ItemOnGroundManager } = core;
  const f = await fullWithWindow(t);
  Session.end(f.p);
  assert.equal(f.inv.getAmount(Ids.COAL), 28);
  const dropped = ItemOnGroundManager.ownedBy(f.p.getUsername()).filter((ground) => ground.getItem().getId() === Ids.RUNE_2H_SWORD);
  t.after(() => dropped.forEach((ground) => ItemOnGroundManager.deregister(ground)));
  assert.deepEqual(dropped.map((ground) => [ground.getPosition().getX(), ground.getPosition().getY(), ground.getPrivateArea() == null]), [[...data.exit, true]]);
  assert.deepEqual(swordsBeside(f.p), []);
});

test("what doesn't fit at a logout from the arena waits for the next login", async (t) => {
  const { ItemIdentifiers: Ids, ItemOnGroundManager } = core;
  const f = await fullWithWindow(t);
  f.p.onLogout();
  assert.equal(inChallenge(f), false);
  assert.equal(ItemOnGroundManager.ownedBy(f.p.getUsername()).length, 0);
  const { p } = reloaded(t, written(f.p).save);
  assert.equal(p.getInventory().getAmount(Ids.COAL), 28);
  assert.deepEqual(swordsBeside(p), [[Ids.RUNE_2H_SWORD, 1]]);
});

test("a save made with Guide prices open in the arena has what it holds, once", async (t) => {
  const { Item, ItemIdentifiers: Ids } = core;
  const f = actor(t);
  await startPrayer(t, f);
  arrive(f);
  f.inv.setItem(0, new Item(Ids.RUNE_2H_SWORD, 1));
  await guidePrices(f);
  const { p } = reloaded(t, written(f.p).save);
  assert.equal(p.getInventory().getAmount(Ids.RUNE_2H_SWORD), 1);
  assert.deepEqual(swordsBeside(p), []);
  Session.end(f.p);
  assert.equal(f.inv.getAmount(Ids.RUNE_2H_SWORD), 1, "and the live window was not touched");
});

test("Guide prices open in the arena keeps nothing back, and none of it comes out twice", async (t) => {
  const { Item, ItemIdentifiers: Ids } = core;
  const f = actor(t);
  f.inv.setItem(0, new Item(Ids.SHARK, 1));
  await startPrayer(t, f);
  arrive(f);
  f.inv.setItem(3, new Item(Ids.COAL, 1));
  await guidePrices(f);
  Session.end(f.p);
  assert.equal(f.p.getInterfaceId() > 0, false);
  f.sender.sendInterfaceRemoval();
  const held = f.inv.getValidItems().map((item) => [item.getId(), item.getAmount()]);
  assert.deepEqual(held, [[Ids.SHARK, 1], [Ids.COAL, 1]]);
});

test("an item that reached the player in the arena is in the save as well, or in the bank when there's no room", async (t) => {
  const { Item, ItemIdentifiers: Ids } = core;
  const NOTED_SHARK = core.ItemDefinition.forId(Ids.SHARK).getNoteId();
  const bankOf = (g) => g.p.getBank(0).getValidItems().map((item) => [item.getId(), item.getAmount()]);
  const f = actor(t);
  f.inv.setItem(0, new Item(Ids.COINS, 5));
  await startPrayer(t, f);
  f.inv.adds(Ids.COINS, 500);
  f.inv.adds(NOTED_SHARK, 20);
  PM.emitServerShutdown({ timestamp: Date.now() });
  const roomy = reloaded(t, written(f.p).save);
  assert.deepEqual([roomy.inv.getAmount(Ids.COINS), roomy.inv.getAmount(NOTED_SHARK)], [505, 20]);
  assert.equal(roomy.inv.getFreeSlots(), 26, "one stack of coins");
  assert.deepEqual(bankOf(roomy), []);

  const g = actor(t);
  for (let slot = 0; slot < 28; slot++) g.inv.setItem(slot, new Item(Ids.LOBSTER, 1));
  g.p.getBank(0).setItem(0, new Item(Ids.SHARK, 7));
  await startPrayer(t, g);
  g.inv.adds(Ids.COINS, 500);
  g.inv.adds(NOTED_SHARK, 20);
  const full = reloaded(t, written(g.p).save);
  assert.equal(full.inv.getAmount(Ids.LOBSTER), 28);
  assert.deepEqual(bankOf(full), [[Ids.SHARK, 27], [Ids.COINS, 500]], "unnoted, on the stack that is there");
  assert.deepEqual(bankOf(g), [[Ids.SHARK, 7]], "the running world's bank is untouched");
});

test("an Ultimate Ironman's waits for the next login instead when there's no room, as after a logout", async (t) => {
  const { Item, ItemIdentifiers: Ids, ItemOnGroundManager } = core;
  const NOTED_SHARK = core.ItemDefinition.forId(Ids.SHARK).getNoteId();
  const f = actor(t);
  f.p.setAttribute("ironman:mode", "ultimate");
  for (let slot = 0; slot < 28; slot++) f.inv.setItem(slot, new Item(Ids.LOBSTER, 1));
  await startPrayer(t, f);
  f.inv.adds(Ids.COINS, 500);
  f.inv.adds(NOTED_SHARK, 20);
  f.p.keepForNextLogin([new Item(Ids.COAL, 1)]); // Waiting already: it must not come back twice.
  const said = t.mock.method(f.p, "sendMessage", () => {});
  PM.emitServerShutdown({ timestamp: Date.now() });
  const { save } = written(f.p);
  written(f.p); // Nor when a second save follows.
  assert.equal(said.mock.callCount(), 0, "a save tells the player nothing");
  assert.deepEqual(swordsBeside(f.p), [[Ids.COAL, 1]], "the running world's player is untouched");

  const g = reloaded(t, save);
  assert.equal(g.inv.getAmount(Ids.LOBSTER), 28);
  assert.deepEqual(g.p.getBanks().flatMap((bank) => bank?.getValidItems() ?? []), [], "nothing in a bank they can't open");
  assert.deepEqual(swordsBeside(g.p), [[Ids.COINS, 500], [NOTED_SHARK, 20], [Ids.COAL, 1]]);
  g.inv.deleteNumber(Ids.LOBSTER, 1);
  PM.emitPlayerLogin({ player: g.p, username: g.p.getUsername(), isNewAccount: false });
  ticks(2);
  const dropped = ItemOnGroundManager.ownedBy(g.p.getUsername());
  t.after(() => dropped.forEach((ground) => ItemOnGroundManager.deregister(ground)));
  assert.equal(g.inv.getAmount(Ids.COINS), 500, "into the free slot");
  assert.deepEqual(dropped.map((ground) => [ground.getItem().getId(), ground.getItem().getAmount()]), [[NOTED_SHARK, 20], [Ids.COAL, 1]]);
  assert.deepEqual(swordsBeside(g.p), [], "once");
});

test("the arena is a walled yard: everyone can reach each other, and nobody can walk out", async (t) => {
  const f = actor(t);
  const session = await startPrayer(t, f);
  const key = ([x, y]) => `${x},${y}`;
  const reached = new Set([key(data.arena.player)]);
  const next = [data.arena.player];
  while (next.length && reached.size < 1000) {
    const [x, y] = next.pop();
    const from = session.area.at([x, y]);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const to = [x + dx, y + dy];
      if (reached.has(key(to)) || !core.RegionManager.canMove(from.getX(), from.getY(), from.getX() + dx, from.getY() + dy, 0, 1, 1, session.area)) continue;
      reached.add(key(to));
      next.push(to);
    }
  }
  assert.ok(reached.size < 400, `${reached.size} tiles`);
  const spots = [data.arena.opponent, data.arena.pete, ...Object.values(data.combo.cast), ...data.freeze.stages.flatMap(({ partners }) => partners)];
  assert.deepEqual(spots.filter((spot) => !reached.has(key(spot))), []);
});

test("hitpoints and prayer points are back to full each tick", async (t) => {
  const f = actor(t);
  await startPrayer(t, f);
  const skills = f.p.getSkillManager();
  const points = () => [core.Skill.HITPOINTS, core.Skill.PRAYER].map((skill) => skills.getCurrentLevel(skill));
  const full = points();
  for (const skill of [core.Skill.HITPOINTS, core.Skill.PRAYER]) skills.setCurrentLevel(skill, 1, true);
  ticks();
  assert.deepEqual(points(), full);
});

test("the Pete in the arena doesn't start the conversation he has outside", async (t) => {
  const f = actor(t);
  arrive(f);
  await send(f, { type: "npc_option", index: pete(t).getIndex(), clickType: TALK_TO });
  for (let i = 0; i < 6 && f.sender.getChatboxGroupId() < 0; i++) {
    core.TaskManager.processWalkTo(f.p.getIndex());
    ticks();
  }
  assert.equal(f.sender.getChatboxGroupId() >= 0, true, "outside he talks");
  f.sender.sendInterfaceRemoval();
  const session = await startPrayer(t, f);
  const tutor = [...session.npcs].find((npc) => npc !== session.partner);
  f.p.setLocation(tutor.getLocation().transform(1, 0));
  await send(f, { type: "npc_option", index: tutor.getIndex(), clickType: TALK_TO });
  for (let i = 0; i < 6; i++) {
    core.TaskManager.processWalkTo(f.p.getIndex());
    ticks();
  }
  assert.equal(f.p.getDialogueManager().getCurrent().getText(), data.prayer.talk[1][1], "he explains the challenge again");
  assert.equal(inChallenge(f), true);
});

test("the Pete in the arena leads out, and the arena's NPCs go with it", async (t) => {
  const f = actor(t);
  const session = await startPrayer(t, f);
  arrive(f);
  assert.equal(session.npcs.size, 2);
  const tutor = [...session.npcs].find((npc) => npc !== session.partner);
  await send(f, { type: "npc_option", index: tutor.getIndex(), clickType: QUICK_EXIT });
  for (let i = 0; i < 12 && inChallenge(f); i++) {
    core.TaskManager.processWalkTo(f.p.getIndex());
    f.p.getMovementQueue().process();
    ticks();
  }
  assert.equal(inChallenge(f), false);
  assert.equal(session.area.isDestroyed(), true);
});

test("seven protected attacks complete Prayer Protection, and an unprotected one doesn't count", async (t) => {
  const f = actor(t);
  const session = await startPrayer(t, f);
  nextAttack(f, session, false);
  assert.equal(varbit(f, "pvptut_score_prayer_challenge"), 0);
  let last = session.attack;
  for (let i = 1; i <= data.prayer.goal; i++) {
    nextAttack(f, session);
    assert.notEqual(session.attack, last, "every attack is with another weapon");
    last = session.attack;
    assert.equal(varbit(f, "pvptut_score_prayer_challenge"), i);
  }
  assert.equal(varbit(f, "pvptut_prayer_complete"), 1);
  assert.equal(varbit(f, "pvptut_score_prayer_extended_stage"), 1, "the scoreboard turns to a score");
  nextAttack(f, session);
  nextAttack(f, session);
  assert.equal(varbit(f, "pvptut_score_prayer"), 2);
  nextAttack(f, session, false);
  assert.equal(varbit(f, "pvptut_score_prayer"), 0);
  assert.equal(varbit(f, "pvptut_prayer_switching_highest_count"), 2, "the best stays");
  assert.ok(f.p.getHitpoints() > 0);
});

test("the partner attacks only a player beside him, and faster once the seven are done", async (t) => {
  const f = actor(t);
  const session = await startPrayer(t, f);
  const queue = f.p.getCombat().getHitQueue();
  ticks(data.prayer.everyTicks * 5);
  assert.equal(queue.hasPendingWork(), false, "nothing from three tiles away");
  const between = () => {
    nextAttack(f, session);
    const from = session.tick;
    nextAttack(f, session);
    return session.tick - from;
  };
  assert.equal(between(), data.prayer.everyTicks);
  while (!session.endless) nextAttack(f, session);
  assert.equal(between(), data.prayer.fasterTicks);
  assert.ok(data.prayer.fasterTicks < data.prayer.everyTicks);
});

test("stepping away puts an attack off and doesn't call it off", async (t) => {
  const f = actor(t);
  const session = await startPrayer(t, f);
  const queue = f.p.getCombat().getHitQueue();
  f.p.setLocation(session.area.at(BESIDE_PARTNER));
  ticks();
  const shown = session.attack;
  f.p.setLocation(session.area.at(data.arena.player));
  ticks(data.prayer.everyTicks * 3);
  assert.equal(queue.hasPendingWork(), false);
  assert.equal(session.attack === shown, true, "still the weapon the player saw");
  f.p.setLocation(session.area.at(BESIDE_PARTNER));
  ticks(data.prayer.warningTicks);
  assert.equal(queue.hasPendingWork(), true);
});

test("the first completion's supplies are due from a total level of 750, and come once", async (t) => {
  const f = actor(t);
  const restore = D().getObjId("cert_blighted_4dose2restore");
  const finishOne = async () => {
    const session = await startPrayer(t, f);
    assert.equal(session.endless, false, "every visit counts to seven again");
    for (let i = 0; i < data.prayer.goal; i++) nextAttack(f, session);
    Session.end(f.p);
    assert.equal(f.inv.getAmount(restore), 0, "nothing on the way out");
    Completion.claim(f.p);
  };
  await finishOne();
  assert.equal(f.inv.getAmount(restore), 0, "below 750");
  const skills = f.p.getSkillManager();
  for (const skill of core.Skill.values()) if (skills.getTotalLevel() < data.claimTotalLevel) skills.setMaxLevels(skill, 99, false);
  assert.equal(Completion.due(f.p).length, 1, "it waited");
  Completion.claim(f.p);
  assert.equal(f.inv.getAmount(restore), 20);
  f.inv.delete(restore, 20);
  await finishOne();
  assert.equal(f.inv.getAmount(restore), 0, "once");
});
