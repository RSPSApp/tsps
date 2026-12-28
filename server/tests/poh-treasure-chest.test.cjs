// Run after `yarn build`: node --test tests/poh-treasure-chest.test.cjs
// A guest who beats a POH dungeon in challenge mode opens the treasure chest. Only what the inventory can hold
// comes out; the rest stays in the chest (it was zeroed first, so a full inventory lost it all). Real engine:
// every plugin loaded, a real Player and inventory; the house is a stand-in from House.houseFor.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, I, House, Dungeon;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  House = require("../plugins/skills/construction/House.Construction");
  Dungeon = require("../plugins/skills/construction/Dungeon.Construction");
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

let next = 9730;
function guest(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("pohguest" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  t.after(() => p.setRegistered(false));
  return p;
}

function houseWithTreasure(t, player, coins) {
  const house = {
    owner: guest(t),
    save: { treasure: { coins, addedAt: 0 } },
    getFurnitureAt: () => ({ buildableKey: "MAGIC_CHEST" }),
    getRoomPositionAt: () => ({ x: 0, y: 0, plane: 0 }),
    furnitureEntries: () => [],
  };
  t.mock.method(House, "houseFor", (who) => (who === player ? house : null));
  t.mock.method(House, "saveHouse", () => {});
  Dungeon.setChallengeMode(house, true);
  return house;
}

const open = (player) => Dungeon.openChest({ player, location: new core.Location(0, 0, 0), objectId: 1, object: null });

test("a full inventory takes nothing from the treasure chest, and the treasure stays", (t) => {
  const player = guest(t);
  const house = houseWithTreasure(t, player, 100000);
  for (let slot = 0; slot < 28; slot++) player.getInventory().setItem(slot, new core.Item(I.BRONZE_SHORTSWORD, 1));
  assert.equal(open(player), true);
  assert.equal(house.save.treasure.coins, 100000, "the treasure is still in the chest");
  assert.equal(player.getInventory().getAmount(I.COINS), 0);
});

test("a coin stack near the cap takes only what fits; the rest stays in the chest", (t) => {
  const player = guest(t);
  const house = houseWithTreasure(t, player, 100000);
  player.getInventory().setItem(0, new core.Item(I.COINS, 2147483647 - 40000));
  open(player);
  assert.equal(player.getInventory().getAmount(I.COINS), 2147483647);
  assert.equal(house.save.treasure.coins, 60000);
});

test("room for it all empties the chest", (t) => {
  const player = guest(t);
  const house = houseWithTreasure(t, player, 75000);
  open(player);
  assert.equal(player.getInventory().getAmount(I.COINS), 75000);
  assert.equal(house.save.treasure.coins, 0);
});


// Real Player.appendDeath and PlayerDeathTask: a death in an active house keeps everything, on every floor and for both
// occupants, and takes as long as any other death.
const DEATH_TICKS = 7;
const HOUSE_KICK_OPTION = 7;
const tick = (times) => { for (let i = 0; i < times; i++) core.TaskManager.process(); };
function die(p) {
  p.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, 0);
  p.appendDeath();
}
function activeHouse(t, owner, visitor) {
  const Instance = require("../plugins/skills/construction/Instance.Construction");
  const save = Instance.createDefaultHouseSave();
  save.owned = true;
  save.location = 1;
  const house = new Instance.PlayerHouseInstance(save);
  house.owner = owner;
  house.enter(owner);
  if (visitor !== owner) house.enter(visitor);
  visitor.setLocation(new core.Location(house.allocation.baseX + 52, house.allocation.baseY + 52, 0));
  t.after(() => { if (!house.isDestroyed()) house.destroy(); });
  return house;
}

test("a house death plays human_death on the third tick, and on the seventh says so and leaves by the portal with everything", (t) => {
  for (const ownerDies of [false, true]) for (const plane of [0, 1, 2, 3]) {
    const owner = guest(t), p = ownerDies ? owner : guest(t);
    const house = activeHouse(t, owner, p);
    p.setLocation(new core.Location(house.allocation.baseX + 52, house.allocation.baseY + 52, plane));
    p.getInventory().setItem(0, new core.Item(I.COINS, 123));
    p.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(I.IRON_FULL_HELM, 1));
    p.getSkillManager().setCurrentLevels(core.Skill.ATTACK, 0);
    const animations = [], messages = [], jingles = [];
    t.mock.method(p, "performAnimation", (animation) => { animations.push(animation.getId()); });
    t.mock.method(p, "sendMessage", (text) => { messages.push(text); });
    t.mock.method(p.getPacketSender(), "sendJingle", (id) => { jingles.push(id); });
    die(p);
    p.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(50, core.HitMask.RED)]);
    tick(2);
    assert.ok(!animations.includes(836), "rsprox 237/01087: 0 hitpoints at 1375, human_death at 1378");
    tick(1);
    assert.ok(animations.includes(836));
    assert.equal(p.getMovementQueue().isMovementBlocked(), true);
    tick(DEATH_TICKS - 4);
    assert.ok(p.getPrivateArea() === house, "still in the house the tick before");
    assert.deepEqual(messages, []);
    tick(1);
    assert.deepEqual(messages, ["Oh dear, you are dead!"], "rsprox 237/01087 tick 1382");
    assert.deepEqual(jingles, [90]);
    assert.equal(p.getPrivateArea(), null);
    assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [2954, 3224, 0]);
    assert.equal(p.getInventory().getAmount(I.COINS), 123);
    assert.equal(p.getEquipment().get(core.Equipment.HEAD_SLOT).getId(), I.IRON_FULL_HELM);
    for (const skill of core.Skill.values()) assert.equal(p.getSkillManager().getCurrentLevel(skill), p.getSkillManager().getRestingLevel(skill));
    assert.equal(p.getCombat().getHitQueue().hasPendingWork(), false);
    assert.equal(p.isDying, false);
    assert.equal(p.getMovementQueue().isMovementBlocked(), false);
  }
});

test("a guest put out of the house mid-death stays outside it, and still keeps everything", (t) => {
  const owner = guest(t), p = guest(t);
  activeHouse(t, owner, p);
  p.getInventory().setItem(0, new core.Item(I.COINS, 31));
  die(p);
  tick(4);
  PM.emitCustomEvent("player:option-route", { player: owner, target: p, option: HOUSE_KICK_OPTION, handled: false });
  assert.equal(p.getPrivateArea(), null);
  const outside = p.getLocation().clone();
  tick(DEATH_TICKS);
  assert.ok(p.getLocation().equals(outside), "not sent on to the world's respawn point");
  assert.equal(p.getInventory().getAmount(I.COINS), 31);
  assert.equal(p.getHitpoints(), p.getSkillManager().getRestingLevel(core.Skill.HITPOINTS));
  assert.equal(p.isDying, false);
});

test("a kill in a house counts for no PvP statistics, and the next death elsewhere does again", (t) => {
  const owner = guest(t), p = guest(t);
  activeHouse(t, owner, p);
  p.getCombat().addDamage(owner, 10);
  const counts = () => { const event = { killer: owner, victim: p, allow: true }; PM.emitCustomEvent("pvp:count-stats", event); return event.allow; };
  die(p);
  assert.equal(counts(), false);
  tick(DEATH_TICKS);
  assert.equal(counts(), true);
});

test("a house death keeps a gnome delivery and a stolen artefact, which the same death outside the house takes", (t) => {
  const Gnome = require("../plugins/minigames/GnomeRestaurant.plugin")._test;
  const Stealing = require("../plugins/minigames/stealingartefacts/Common.StealingArtefacts");
  const owner = guest(t), p = guest(t);
  activeHouse(t, owner, p);
  // Trained by both Giannes' tutors and level enough to deliver.
  p.setAttribute("gnome-restaurant:tutorial-aluft", 6);
  p.setAttribute("gnome-restaurant:tutorial-blurberry", 6);
  p.getSkillManager().setMaxLevel(core.Skill.COOKING, 99).setCurrentLevels(core.Skill.COOKING, 99);
  Gnome.acceptOrder(p, Gnome.rollOrder("easy"));
  assert.ok(Gnome.sessionOf(p), "an order to lose");
  p.setAttribute("stealing-artefacts:task", { house: "north" });
  const artefact = I.STOLEN_PENDANT;
  Stealing.giveArtefact(p, artefact);
  const held = () => [p.getInventory().getAmount(I.ALUFT_ALOFT_BOX), p.getInventory().getAmount(artefact)];

  die(p);
  tick(DEATH_TICKS);
  assert.equal(p.getPrivateArea(), null);
  assert.deepEqual(held(), [1, 1]);
  assert.ok(Gnome.sessionOf(p), "the order goes on");
  assert.ok(Stealing.taskOf(p), "and so does Khaled's task");

  die(p);
  tick(DEATH_TICKS);
  assert.deepEqual(held(), [0, 0]);
  assert.ok(!Gnome.sessionOf(p));
  assert.ok(!Stealing.taskOf(p));
});

test("outside a house still runs the actual unsafe death task and drops items", (t) => {
  const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");
  const p = guest(t), killer = guest(t);
  p.setLocation(new core.Location(3100, 3600, 0));
  p.setAttribute("ironman:mode", "hardcore");
  p.getCombat().addDamage(killer, 10);
  for (let slot = 0; slot < 8; slot++) p.getInventory().setItem(slot, new core.Item(I.IRON_PLATEBODY, 1));
  const drops = [];
  const original = PlayerDeathTask.dropItems;
  t.mock.method(PlayerDeathTask, "dropItems", function(...args) { drops.push(args); return original.apply(this, args); });
  const tasks = [];
  const submit = core.TaskManager.submit;
  t.mock.method(core.TaskManager, "submit", function(task) { if (task instanceof PlayerDeathTask) tasks.push(task); return submit.call(this, task); });
  p.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, 0);
  p.appendDeath();
  assert.equal(tasks.length, 1);
  for (let tick = 0; tick < 8; tick++) core.TaskManager.process();
  assert.equal(drops.length, 1);
  assert.ok(p.getInventory().getAmount(I.IRON_PLATEBODY) < 8);
  assert.equal(p.getAttribute("ironman:mode"), "ironman", "unsafe Hardcore observer still runs");
});


test("the existing combat-ring defeat stays inside the house and does not run the whole-house reset", (t) => {
  const owner = guest(t), p = guest(t);
  const house = activeHouse(t, owner, p);
  const mat = require("../plugins/skills/construction/Ids.Construction").loc("poh_combat_mat_middle");
  const at = p.getLocation().clone();
  house.furnitureObjects.push(new core.GameObject(mat, at, 10, 0, house));
  p.getInventory().setItem(0, new core.Item(I.COINS, 77));
  p.getSkillManager().setCurrentLevels(core.Skill.ATTACK, 0);
  p.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, 0);
  p.appendDeath();
  assert.equal(p.getPrivateArea(), house);
  assert.equal(p.getHitpoints(), 0, "rsprox.net 2773 tick 8616 stays at 0 until the respawn");
  assert.equal(p.getInventory().getAmount(I.COINS), 77);
  assert.notEqual(p.isDying, true);
  for (let tick = 0; tick < 7; tick++) core.TaskManager.process();
  assert.equal(p.getPrivateArea(), house);
  assert.equal(p.getHitpoints(), p.getSkillManager().getMaxLevel(core.Skill.HITPOINTS));
  assert.equal(p.getSkillManager().getCurrentLevel(core.Skill.ATTACK), p.getSkillManager().getRestingLevel(core.Skill.ATTACK));
  assert.equal(p.getInventory().getAmount(I.COINS), 77);
});

test("a house death leaves no bones and does not cost a solo Hardcore Ironman the status", (t) => {
  const owner = guest(t), p = guest(t);
  activeHouse(t, owner, p);
  p.setAttribute("ironman:mode", "hardcore");
  const bones = [];
  const emit = PM.emitCustomEvent;
  t.mock.method(PM, "emitCustomEvent", function(name, event, ...args) {
    const result = emit.call(this, name, event, ...args);
    if (name === "player:death-bones") bones.push(event.allow);
    return result;
  });
  die(p);
  tick(DEATH_TICKS);
  assert.deepEqual(bones, [false]);
  assert.equal(p.getAttribute("ironman:mode"), "hardcore");
  assert.equal(p.getPrivateArea(), null);
});

test("a house death still reaches player:died as a safe death in the house, which a Hardcore group counts (Wiki: Ironman Mode)", (t) => {
  const GroupDeaths = require("../plugins/modes/hardcore/GroupDeaths.Hardcore");
  const owner = guest(t), p = guest(t);
  const house = activeHouse(t, owner, p);
  p.setAttribute("ironman:mode", "hardcore");
  p.getInventory().setItem(0, new core.Item(I.COINS, 55));
  const died = [];
  const emit = PM.emitCustomEvent;
  t.mock.method(PM, "emitCustomEvent", function(name, event, ...args) {
    if (name === "player:died") died.push(event);
    return emit.call(this, name, event, ...args);
  });
  p.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, 0);
  p.appendDeath();
  for (let tick = 0; tick < 8; tick++) core.TaskManager.process();
  assert.equal(died.length, 1, "one death, heard once");
  assert.equal(died[0].player, p);
  assert.equal(died[0].itemsLost, false, "items are kept");
  assert.ok(died[0].area === house);
  assert.equal(GroupDeaths.counts(died[0]), true, "a Hardcore group and a Hardcore World count it");
  assert.equal(p.getAttribute("ironman:mode"), "hardcore", "a solo Hardcore Ironman keeps the status");
  assert.equal(p.getInventory().getAmount(I.COINS), 55);
  assert.equal(p.getPrivateArea(), null);
});

test("destroyed or nonmember house pointers do not suppress the ordinary death task", (t) => {
  const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");
  const owner = guest(t), p = guest(t);
  const house = activeHouse(t, owner, owner);
  const tasks = [];
  t.after(() => tasks.forEach(task => task.stop()));
  const submit = core.TaskManager.submit;
  t.mock.method(core.TaskManager, "submit", function(task) { if (task instanceof PlayerDeathTask) tasks.push(task); return submit.call(this, task); });
  p.setArea(house);
  p.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, 0);
  p.appendDeath();
  assert.equal(tasks.length, 1, "a nonmember pointer is not a house occupant");
  core.TaskManager.cancelTasks(p);
  house.destroy();
  const other = guest(t);
  other.setArea(house);
  other.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, 0);
  other.appendDeath();
  assert.equal(tasks.length, 2, "a destroyed house is not safe");
  core.TaskManager.cancelTasks(other);
});


test("a queued second lethal hit cannot follow the restored guest outside", (t) => {
  const owner = guest(t), p = guest(t);
  activeHouse(t, owner, p);
  const queue = p.getCombat().getHitQueue();
  p.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, 1);
  queue.addPendingDamage([new core.HitDamage(50, core.HitMask.RED), new core.HitDamage(50, core.HitMask.RED)]);
  queue.process(90001); // setHitpoints invokes appendDeath on the first lethal hit.
  tick(DEATH_TICKS);
  assert.equal(p.getPrivateArea(), null);
  queue.process(90002);
  assert.equal(p.getHitpoints(), p.getSkillManager().getRestingLevel(core.Skill.HITPOINTS));
  assert.equal(queue.hasPendingWork(), false);
});
