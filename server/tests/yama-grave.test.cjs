// Run after `yarn build`: node --test tests/yama-grave.test.cjs
// A death in Yama's Domain leaves everything lost in a normal grave by the Voice of Yama, or in a pile there for an
// Ultimate Ironman and for anyone with graves off (docs/yama.md, A death). Wiki, Yama: "Their grave is also located
// there"; rsprox 940003 has a grave on this tile. Real engine: every plugin loaded, the real Travel, fight and death task.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const Common = require("../plugins/bosses/yama/Common.Yama");
require("../plugins/bosses/yama/Records.Yama").resetWorld();
const Domain = require("../plugins/bosses/yama/Domain.Yama");
const Fight = require("../plugins/bosses/yama/Fight.Yama");
const Grave = require("../plugins/world/gravestones/Grave.Gravestones");
const Gravestones = require("../plugins/world/gravestones/Common.Gravestones");

const WHIP = 4151, SHARK = 385, BONES = 526, HELM = 1163, DEATH_RUNE = 560, COINS = 995;
const BAG = 22586, BRACELET = 21816, DEFENDER = 12954, BONECRUSHER = 13116;
const CHASM = [1440, 10080, 0], BY_THE_VOICE = [1439, 10076, 0];
/** The looting bag itself goes with the death; its contents and the charged bracelet are lost like the rest. */
const LOST = { [WHIP]: 1, [HELM]: 1, [DEATH_RUNE]: 500, [SHARK]: 5, [BRACELET]: 1, [DEFENDER]: 1 };
const KEPT = { [BONECRUSHER]: 1 };

let core;
let nextIndex = 1500;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function tick(n = 1) {
  for (let i = 0; i < n; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    for (const [queue, add] of [[core.World.getAddNPCQueue(), true], [core.World.getRemoveNPCQueue(), false]]) {
      while (queue.length > 0) {
        const npc = queue.shift();
        if (!npc || npc.isRegistered() === add) continue;
        core.World.getNpcs()[add ? "add" : "remove"](npc);
        npc.setRegistered(add);
      }
    }
  }
}

function makePlayer(t, { mode = "none", metDeath = true } = {}) {
  const player = new Player(null);
  const vars = new Map();
  const sender = new Proxy({}, { get: (_target, key) => (...args) => {
    if (key === "getVarbit" || key === "getVarp") return vars.get(args[0]) ?? 0;
    if (key === "sendVarbit") vars.set(args[0], args[1]);
    return key === "isSubInterfaceOpen" ? false : key === "getChatboxGroupId" ? -1 : sender;
  } });
  player.getPacketSender = () => sender;
  player.getSession = () => ({ sendClientPacket: () => true, write: () => true, getChannel: () => null });
  player.setIndex(nextIndex++);
  player.setUsername(`yamagrave${player.getIndex()}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setRegistered(true);
  player.needsPlacement = false;
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  player.resetAttributes();
  player.setHitpoints(99);
  player.setAttribute("ironman:mode", mode);
  if (metDeath) PM.emitCustomEvent("gravestones:met-death", { player });
  core.RegionManager.loadMapFiles(CHASM[0], CHASM[1], true);
  player.setLocation(new core.Location(...CHASM));
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(player.getIndex());
    player.setRegistered(false);
  });
  return player;
}

function akdDone(t) {
  const entry = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find(({ key }) => key === "a_kingdom_divided");
  t.mock.method(entry, "isComplete", () => true);
}

function gravesOff(t) {
  const config = Gravestones.api().getPluginConfig;
  t.mock.method(Gravestones.api(), "getPluginConfig", (key, fallback) => (key === "Gravestones:enabled" ? false : config(key, fallback)));
}

/** The Voice's `option` (Talk-to, Travel), as a click on it. */
function voice(player, option) {
  const npc = core.NPC.create(Common.data.npcs.voiceVariants[2], player.getLocation().clone());
  const definition = npc.getDefinition();
  const event = { player, npc, npcId: npc.getId(), definition, clickType: definition.getActions().indexOf(option) + 1, handled: false };
  assert.ok(event.clickType > 0, option);
  return PM.emitNpcInteraction(event);
}

/** In by Travel, and Yama challenged. */
function startFight(player) {
  voice(player, "Travel");
  tick(3);
  const session = Domain.sessionOf(player);
  assert.equal(player.getPrivateArea(), session.area, "in the domain");
  player.setNeedsPlacement(false); // the client has drawn it
  player.getPacketSender().sendVarbit(Common.data.varbits.busy, 0); // and the player continued past the box
  Fight.challenge(session);
  assert.ok(session.fight, "the fight is on");
  tick(3);
  return session;
}

function load(player) {
  const { store } = require("../plugins/items/LootingBag.plugin")._test;
  const bag = new core.Item(BAG, 1);
  for (const [id, amount] of [[HELM, 1], [DEATH_RUNE, 500], [SHARK, 2]]) store(bag, new core.Item(id, amount));
  const bracelet = new core.Item(BRACELET, 1);
  bracelet.setMetaValue("charges", 100);
  const inventory = player.getInventory().resetItems();
  [new core.Item(WHIP, 1), bag, new core.Item(DEFENDER, 1), new core.Item(BONECRUSHER, 1)].forEach((item, slot) => inventory.setItem(slot, item));
  inventory.adds(SHARK, 3);
  player.getEquipment().setItem(9, bracelet);
  player.setSkullTimer(100); // none of the three most valuable kept
}

/** Dies where they are: what it left on the floor, and its grave. */
function die(player) {
  const floor = new Set(core.World.getItems());
  player.setHitpoints(0);
  tick(9);
  AreaManager.process(player);
  tick(3);
  assert.ok(player.getHitpoints() > 0, "alive again");
  return {
    grave: player.getAttribute("gravestones:grave") ?? null,
    items: [...core.World.getItems()].filter((item) => !floor.has(item) && !item.isPendingRemoval()
      && item.getItem().getId() !== BONES && item.getOwner() === player.getUsername()),
  };
}

const tileOf = (location) => [location.getX(), location.getY(), location.getZ()];
function count(entries) {
  const total = {};
  for (const [id, amount] of entries) total[id] = (total[id] ?? 0) + amount;
  return total;
}
const pile = (items) => count(items.map((item) => [item.getItem().getId(), item.getItem().getAmount()]));
const inGrave = (grave) => count(grave.items.map(({ id, amount }) => [id, amount]));
const holds = (player) => count([...player.getInventory().getValidItems(), ...player.getEquipment().getValidItems()]
  .map((item) => [item.getId(), item.getAmount()]));
const heldElsewhere = (player) => {
  const request = { player, items: [] };
  PM.emitCustomEvent("item-retrieval:items", request);
  return count(request.items.map(({ itemId, amount }) => [itemId, amount]));
};

/** The player's save, through JSON, on a new player. */
function reload(t, player) {
  const saved = PlayerSave.fromPlayer(player);
  saved.attributes = JSON.parse(JSON.stringify(saved.attributes));
  const again = makePlayer(t, { mode: player.getAttribute("ironman:mode") });
  saved.applyToPlayer(again);
  again.setLocation(new core.Location(...BY_THE_VOICE));
  return again;
}

for (const mode of ["none", "ironman", "group"]) {
  test(`${mode === "none" ? "a normal player" : `an Ironman (${mode})`}: everything lost is in a grave by the Voice, once, through a save`, (t) => {
    akdDone(t);
    const player = makePlayer(t, { mode });
    load(player);
    const session = startFight(player);
    const { grave, items } = die(player);

    assert.deepEqual(tileOf(player.getLocation()), BY_THE_VOICE, "wakes by the Voice");
    assert.ok(session.ended && session.area.isDestroyed(), "the domain is gone");
    assert.deepEqual([grave.x, grave.y, grave.z], BY_THE_VOICE);
    assert.deepEqual(inGrave(grave), LOST);
    assert.equal(grave.items.find(({ id }) => id === BRACELET).meta.charges, 100, "the bracelet still charged");
    assert.deepEqual(pile(items), {}, "no supply pile: the domain is gone");
    assert.deepEqual(holds(player), KEPT);
    assert.deepEqual(heldElsewhere(player), {}, "nothing with the Voice");
    assert.equal(player.getAttribute(Common.SOUL_DEBT_ATTRIBUTE), 1);
    assert.equal(player.getAttribute(Common.LAST_RESULT_ATTRIBUTE), "defeated");

    const again = reload(t, player);
    const held = again.getAttribute("gravestones:grave");
    assert.deepEqual(inGrave(held), LOST, "after a save and reload");
    const usual = { player: again, items: held.items, fee: 0 };
    PM.emitCustomEvent("gravestones:fee", usual);
    assert.ok(usual.fee > 0);
    assert.equal(Grave.fee(again, held), Math.floor(usual.fee / 4), "the grave's own fee, 75% off");
    again.getInventory().adds(COINS, 1_000_000);
    Grave.loot(again);
    Grave.payOrTake(again);
    Grave.payOrTake(again);
    const { [COINS]: left, ...got } = holds(again);
    assert.deepEqual(got, { ...LOST, ...KEPT }, "all back, once");
    assert.equal(left, 1_000_000 - Math.floor(usual.fee / 4));
    assert.equal(again.getAttribute("gravestones:grave") ?? null, null);
  });
}

test("an Ultimate Ironman's items, and a normal player's with graves off, lie by the Voice", (t) => {
  akdDone(t);
  const dies = (mode) => {
    const player = makePlayer(t, { mode });
    load(player);
    startFight(player);
    const { grave, items } = die(player);
    assert.equal(grave, null);
    assert.deepEqual(count([...Object.entries(pile(items)), ...Object.entries(holds(player))]), { ...LOST, ...KEPT }, "each once");
    for (const id of Object.keys(LOST)) if (mode === "ultimate") assert.equal(pile(items)[id], LOST[id]);
    assert.equal(pile(items)[WHIP], 1);
    for (const item of items) {
      assert.deepEqual(tileOf(item.getPosition()), BY_THE_VOICE);
      assert.equal(item.getPrivateArea() ?? null, null, "in the open world");
    }
    assert.deepEqual(heldElsewhere(player), {});
  };
  dies("ultimate");
  gravesOff(t);
  dies("none");
});

test("from 10 successes the grave costs its usual fee", (t) => {
  akdDone(t);
  const player = makePlayer(t);
  player.setAttribute(Common.SUCCESS_COUNT_ATTRIBUTE, 10);
  load(player);
  startFight(player);
  const { grave } = die(player);
  assert.deepEqual(inGrave(grave), LOST);
  const usual = { player, items: grave.items, fee: 0 };
  PM.emitCustomEvent("gravestones:fee", usual);
  assert.ok(usual.fee > 0);
  assert.equal(Grave.fee(player, grave), usual.fee);
});

test("a player's first grave takes them to Death's Office, and the death still counts at Yama", (t) => {
  akdDone(t);
  const player = makePlayer(t, { metDeath: false });
  load(player);
  const session = startFight(player);
  const { grave } = die(player);
  assert.ok(require("../plugins/areas/deathsoffice/Instance.DeathsOffice").inOffice(player), "in Death's Office");
  assert.deepEqual([grave.x, grave.y, grave.z], BY_THE_VOICE);
  assert.deepEqual(inGrave(grave), LOST);
  assert.ok(session.ended);
  assert.equal(player.getAttribute(Common.SOUL_DEBT_ATTRIBUTE), 1);
  assert.equal(player.getAttribute(Common.LAST_RESULT_ATTRIBUTE), "defeated");
});

/** Clicks the glowing portal's Leave. */
function leaveByPortal(player) {
  const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
  const { id, tile } = Common.data.domain.portal;
  const [x, y] = tileOf(Domain.sessionOf(player).tile(tile));
  new ObjectActionPacketListener().executeAction(player, id, x, y, 1);
  core.TaskManager.processWalkTo(player.getIndex());
  assert.equal(player.getPacketSender().getVarbit(Common.data.varbits.busy), 1, "the way out has started");
}

test("dying on the way in is a death in the Chasm; on the way out, one in the domain", (t) => {
  akdDone(t);
  const entering = makePlayer(t);
  load(entering);
  voice(entering, "Travel");
  tick();
  assert.ok(Domain.sessionOf(entering) && !entering.getPrivateArea(), "on the way, still in the Chasm");
  const inside = die(entering);
  assert.deepEqual([inside.grave.x, inside.grave.y, inside.grave.z], CHASM, "where they died");
  assert.equal(inside.grave.feeMultiplier, 1);
  assert.equal(entering.getAttribute(Common.SOUL_DEBT_ATTRIBUTE) ?? 0, 0);
  assert.equal(Domain.sessionOf(entering), null);

  const alive = makePlayer(t);
  startFight(alive);
  leaveByPortal(alive);
  tick(3);
  assert.deepEqual(tileOf(alive.getLocation()), BY_THE_VOICE, "the portal leads out");
  assert.equal(Domain.sessionOf(alive), null);

  const leaving = makePlayer(t);
  load(leaving);
  startFight(leaving);
  leaveByPortal(leaving);
  tick();
  const outside = die(leaving);
  assert.deepEqual([outside.grave.x, outside.grave.y, outside.grave.z], BY_THE_VOICE);
  assert.deepEqual(inGrave(outside.grave), LOST);
  assert.equal(outside.grave.feeMultiplier, 0.25);
  assert.equal(leaving.getAttribute(Common.SOUL_DEBT_ATTRIBUTE), 1);
});

const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
/** What another player did to them in the Chasm just before Travel, credited to that player once inside; what it returns happens inside. */
const HURT = {
  "a hit that landed": (player, other) => player.getCombat().addDamage(other, 50),
  "a hit still in the air": (player, other) => {
    CombatFactory.addPendingHit(new core.PendingHit(other, player, CombatFactory.MAGIC_COMBAT,
      { damage: 10, delay: 5, rollAccuracy: false, experience: false }));
  },
  "a burn": (player, other) => PM.emitCustomEvent("combat:burn", { attacker: other, target: player, damage: 10 }),
  // Their own last hit lands on the other player after they went in.
  "a vengeance": (player, other) => () => CombatFactory.handleVengeance(other, player, 20),
  "a thrall's hit": (player, other) => () => player.getCombat().getHitQueue().addPendingDamage([
    new core.HitDamage(3, core.HitMask.RED).setSource(other).setOrigin("thrall").onApplied((damage) => player.getCombat().addDamage(other, damage))]),
};
for (const [name, hurt] of Object.entries(HURT)) {
  test(`${name} by a player in the Chasm gives them neither the loot nor the kill of a death to Yama`, (t) => {
    akdDone(t);
    const [player, other] = [makePlayer(t), makePlayer(t)];
    load(player);
    const defeated = t.mock.method(PM, "emitPlayerDefeated");
    const inside = hurt(player, other);
    startFight(player);
    inside?.();
    for (let i = 0; i < 6; i++) {
      tick();
      player.getCombat().getHitQueue().process(core.World.getProcessCycle());
    }
    assert.deepEqual(player.getCombat().getRecentDamagers(), [other], "it counts as theirs until the death");
    const { grave } = die(player);
    assert.deepEqual(inGrave(grave), LOST);
    assert.deepEqual(defeated.mock.calls.map(({ arguments: [killer, victim] }) => [killer, victim]), [[null, player]]);
    assert.equal(player.getAttribute(Common.SOUL_DEBT_ATTRIBUTE), 1, "Yama's");
  });
}

test("a player who kills them in the Chasm, on their way in, keeps the kill and the loot", (t) => {
  akdDone(t);
  const [player, other] = [makePlayer(t), makePlayer(t)];
  load(player);
  const defeated = t.mock.method(PM, "emitPlayerDefeated");
  voice(player, "Travel");
  tick();
  assert.ok(Domain.sessionOf(player) && !player.getPrivateArea());
  player.getCombat().addDamage(other, 99);
  const floor = new Set(core.World.getItems());
  const { grave } = die(player);
  assert.ok(!grave.items.some(({ id }) => id === WHIP), "the grave has only what no player can take");
  assert.deepEqual(defeated.mock.calls.map(({ arguments: [killer, victim] }) => [killer, victim]), [[other, player]]);
  const whip = [...core.World.getItems()].find((item) => !floor.has(item) && item.getItem().getId() === WHIP);
  assert.equal(whip.getOwner(), other.getUsername());
  assert.deepEqual(tileOf(whip.getPosition()), CHASM);
  assert.equal(player.getAttribute(Common.SOUL_DEBT_ATTRIBUTE) ?? 0, 0);
});

test("logging out in the fight loses nothing and leaves no grave", (t) => {
  akdDone(t);
  const player = makePlayer(t);
  load(player);
  const session = startFight(player);
  const carried = holds(player);
  PM.callArea(player.getArea(), "leave", player, true);
  assert.deepEqual(tileOf(player.getLocation()), BY_THE_VOICE);
  assert.ok(session.ended);
  assert.deepEqual(holds(reload(t, player)), carried);
  assert.equal(player.getAttribute("gravestones:grave") ?? null, null);
});

test("what an older save left with the Voice is given back free, in parts, and no death takes it", (t) => {
  akdDone(t);
  let player = makePlayer(t);
  const old = [...Array.from({ length: 30 }, () => [WHIP, 1, null]), [BRACELET, 1, { charges: 7 }]];
  player.setAttribute(Common.HELD_ITEMS_ATTRIBUTE, { items: old, paid: false, feeMultiplier: 1, announce: true });
  player = reload(t, player);
  load(player);
  startFight(player);
  const { grave } = die(player);
  assert.deepEqual(inGrave(grave), LOST, "a new death goes to the grave alone");
  assert.deepEqual(heldElsewhere(player), { [WHIP]: 30, [BRACELET]: 1 }, "a pet or clue there still counts as owned");

  player.getInventory().resetItems();
  voice(player, "Talk-to");
  assert.deepEqual(holds(player), { [WHIP]: 28 }, "no coins needed");
  player = reload(t, player);
  assert.deepEqual(heldElsewhere(player), { [WHIP]: 2, [BRACELET]: 1 });
  player.getInventory().resetItems();
  voice(player, "Talk-to");
  assert.deepEqual(holds(player), { [WHIP]: 2, [BRACELET]: 1 });
  assert.equal(player.getInventory().getValidItems().find((item) => item.getId() === BRACELET).getMetaValue("charges"), 7);
  assert.equal(player.getAttribute(Common.HELD_ITEMS_ATTRIBUTE), null);
  assert.deepEqual(heldElsewhere(reload(t, player)), {}, "gone for good");
  voice(player, "Talk-to");
  assert.deepEqual(holds(player), { [WHIP]: 2, [BRACELET]: 1 }, "nothing twice");
});
