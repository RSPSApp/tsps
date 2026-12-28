// Run after `yarn build`: node --test tests/mourning-device-state.test.cjs
//
// Mourning's End Part I, the fixed device (maintainer notes on #2642) and the Arandar mourner's vial.
// The Wiki's Fixed device page says "Only one toad may be placed in the device at a time", "the device can
// only be wielded when filled with ammo" and "To hit a specific object, aim at the square it's on"; the quest
// page fires it from Aim and Fire in the Combat Options, at a sheep of the flock, and a miss uses the toad up.
// The cache's mourning_gun (143) is the scope: Aim left/right/up/down, FIRE!, Close. The refusal lines, the
// aim's one tile per arrow and Empty giving the toad back are ours. The Mourner page: the level 11 mourners
// drain all combat stats to 20 when attacked, "The Mourner throws a vial at you. You feel weakened.", and the
// quest page: not when the first hit kills it.
//
// Native fixture: real inventory_use_on packets through ClientConnection.dispatch, item options as the
// decoded frame the client sends, combat tab, scope and worn-tab clicks as widget_action packets, and a
// save/load through PlayerSave. The mourner's hits go through CombatFactory.addPendingHit and its hit queue.
// The quest stage is set directly. No client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const JsonPersistence = require("../plugins/persistence/JsonPlayerPersistence.plugin");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const HOME = [2609, 3344];
const WORLD_RED_SHEEP = 6179;
const ARANDAR_MOURNER = 9013;
const RED_VARBIT = 801;
const GREEN_VARBIT = 803;
const AMMO_VARBIT = 804;
const STAGE_FIXED_DEVICE = 7;
const STAGE_SHEEP = 8;
const WEAPON = 3;
// ClientPacketId.INVENTORY_USE: a const enum, so it has no object at runtime. The decoder checks it.
const INVENTORY_USE_OPCODE = 240;
// The worn tab's weapon slot (wornitems 387, slots from child 15: EquipPacketListener.resolveEquipmentSlot).
const WORN_WEAPON = (387 << 16) | (15 + WEAPON);
const REMOVE = 1;
const WORN_EMPTY = 2;
const SECOND = /already holds a toad/;
const NEEDS_TOAD = /only be wielded when it holds a toad/;
const DYED = /sheep is already dyed/;
const RED_DYED = "You re-dye the red sheep.";
const AIMING = "Use the arrows to aim at your target. Once you have it lined up, press the red 'Fire' button.";
const VIAL = "The Mourner throws a vial at you. You feel weakened.";
const COMBAT_SKILLS = ["ATTACK", "STRENGTH", "DEFENCE", "RANGED", "MAGIC", "PRAYER", "HITPOINTS"];

let core;
let I;
let codec;
let next = 8700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...HOME);
  JsonPersistence.register({
    getSkillManager: () => require("../dist/game/content/skill/SkillManager").SkillManager,
    setPlayerPersistence: (backend) => { codec = backend; }, log() {},
  });
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, stage) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("devstate" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(HOME[0], HOME[1], 0));
  p.needsPlacement = false;
  for (const name of COMBAT_SKILLS) {
    p.getSkillManager().setMaxLevels(core.Skill[name], 99, false).setCurrentLevels(core.Skill[name], 99, false);
  }
  const messages = [];
  const camera = { looks: [], resets: 0 };
  const sender = p.getPacketSender();
  t.mock.method(sender, "sendMessage", (message) => {
    messages.push(message);
    return sender;
  });
  t.mock.method(sender, "sendCameraLookAt", (x, y) => {
    camera.looks.push([x, y]);
    return sender;
  });
  t.mock.method(sender, "sendCameraReset", () => {
    camera.resets++;
    return sender;
  });
  const c = new ClientConnection(channel);
  c.player = p;
  // No world sync runs here: the player's view (getLocalNpcs) is the NPCs this file spawns, as sync would list them.
  const view = [];
  t.mock.method(p, "getLocalNpcs", () => view);
  viewers.add(view);
  t.after(() => {
    viewers.delete(view);
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  QuestRuntime.getRegisteredQuests().find((quest) => quest.key === "mournings_end_part_i").setStage(p, stage);
  p.getInventory().adds(I.FIXED_DEVICE, 1);
  return { p, c, inv: p.getInventory(), eq: p.getEquipment(), messages, camera, view };
}

/** The live players' views: a spawned NPC goes into each. */
const viewers = new Set();

function spawn(t, id, dx, dy) {
  const npc = core.NPC.create(id, new core.Location(HOME[0] + dx, HOME[1] + dy, 0));
  core.World.getNpcs().add(npc);
  for (const view of viewers) view.push(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  return npc;
}

async function send(f, packet) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
  await ticks(f);
}

/** Game ticks with nobody moving: a sheep left to wander could step off the aimed tile. */
async function ticks(f, count = 6) {
  for (let i = 0; i < count; i++) {
    core.TaskManager.process();
    f.p.needsPlacement = false;
  }
}

function loadToad(f, toadId) {
  return send(f, {
    type: "inventory_use_on", slot: f.inv.getSlotForItemId(toadId), itemId: toadId,
    target: { kind: "inventory", slot: f.inv.getSlotForItemId(I.FIXED_DEVICE), itemId: I.FIXED_DEVICE },
  });
}

/** The frame ClientBinaryEncoder.encodeInventoryUse builds for an item option click, through the real decoder. */
async function itemOption(f, pick, item = I.FIXED_DEVICE) {
  const slot = f.inv.getSlotForItemId(item);
  const held = f.inv.getItems()[slot];
  const option = core.CacheDefinitions.getItem(held.getId()).inventoryActions.find((name) => pick.test(name ?? ""));
  assert.ok(option, `item ${item} has a ${pick} option`);
  const body = Buffer.alloc(8 + option.length + 1);
  body.writeUInt16BE(slot, 0);
  body.writeUInt16BE(held.getId(), 2);
  body.writeInt32BE(held.getAmount(), 4);
  body.write(option, 8, "latin1");
  const packets = decodeClientPackets(Buffer.concat([Buffer.from([INVENTORY_USE_OPCODE, body.length]), body]));
  assert.equal(packets.length, 1);
  await f.c.dispatch(packets);
  f.c.processTurnPackets();
}

const wield = (f) => itemOption(f, /^(Wield|Wear)$/);

async function click(f, widgetId, buttonNum = 1) {
  await f.c.dispatch([{
    type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff,
    buttonNum, opId: buttonNum, slot: -1, itemId: -1,
  }]);
  f.c.processTurnPackets();
}

const press = (f, name) => click(f, core.CacheDefinitions.getComponentId(name));
const scopeOpen = (f) => f.p.getInterfaceId() === core.CacheDefinitions.getInterfaceId("mourning_gun");
const worn = (f) => f.eq.getItems()[WEAPON]?.getId();
const ammo = (f) => f.p.getPacketSender().getVarbit(AMMO_VARBIT);

/** Aim and Fire from the combat tab, the scope's arrows, then FIRE! and the toad's flight. */
async function shoot(f, arrows) {
  if (worn(f) !== I.FIXED_DEVICE) await wield(f);
  await press(f, "combat_interface:0");
  assert.ok(scopeOpen(f), "Aim and Fire opens the scope");
  for (const arrow of arrows) await press(f, `mourning_gun:${arrow}`);
  await press(f, "mourning_gun:fire");
  await ticks(f);
}

test("a second toad is refused and kept, not used up", async (t) => {
  const f = actor(t, STAGE_FIXED_DEVICE);
  f.inv.adds(I.RED_TOAD, 1);
  f.inv.adds(I.BLUE_TOAD, 1);
  await loadToad(f, I.RED_TOAD);
  assert.equal(f.inv.getAmount(I.RED_TOAD), 0, "control: the first toad loads");
  await loadToad(f, I.BLUE_TOAD);
  t.diagnostic(`messages ${f.messages}`);
  assert.equal(f.inv.getAmount(I.BLUE_TOAD), 1, "the second toad stays in the pack");
  assert.ok(f.messages.some((message) => SECOND.test(message)), "the player is told");
  assert.equal(ammo(f), 1, "control: still loaded");
});

test("Aim and Fire opens the scope; the arrows move the aim a tile, and a hit on the flock's tile re-dyes it", async (t) => {
  const f = actor(t, STAGE_FIXED_DEVICE);
  spawn(t, WORLD_RED_SHEEP, 1, 0);
  f.inv.adds(I.RED_TOAD, 1);
  await loadToad(f, I.RED_TOAD);
  await wield(f);
  await press(f, "combat_interface:0");
  assert.ok(scopeOpen(f), "the scope is open");
  assert.ok(f.p.getPacketSender().isSubInterfaceOpen(core.CacheDefinitions.getInterfaceId("mourning_gun_side")), "with its side text");
  assert.deepEqual(f.camera.looks.at(-1), HOME, "aimed at the player's own tile first");
  await press(f, "mourning_gun:right");
  assert.deepEqual(f.camera.looks.at(-1), [HOME[0] + 1, HOME[1]], "one tile east");
  assert.equal(f.p.getPacketSender().getVarbit(RED_VARBIT), 0, "control: nothing dyed while aiming");

  await press(f, "mourning_gun:fire");
  assert.ok(!scopeOpen(f), "firing closes the scope");
  assert.equal(f.camera.resets, 1, "and gives the camera back");
  assert.equal(ammo(f), 0, "the toad is fired");
  await ticks(f);
  t.diagnostic(`messages ${f.messages}`);
  assert.equal(f.p.getPacketSender().getVarbit(RED_VARBIT), 1, "the red flock is re-dyed");
  assert.ok(f.messages.includes(RED_DYED), "the transcript's line");
});

/** Every projectile sent, and every graphic the sheep shows, while `f` shoots. */
function watchShot(t, sheep) {
  const sent = [], graphics = [];
  const send = core.Projectile.prototype.sendProjectile;
  t.mock.method(core.Projectile.prototype, "sendProjectile", function () {
    sent.push(this);
    return send.call(this);
  });
  const perform = sheep.performGraphic.bind(sheep);
  t.mock.method(sheep, "performGraphic", (graphic) => {
    graphics.push({ id: graphic.getId(), delay: graphic.delay, height: graphic.height });
    return perform(graphic);
  });
  return { sent, graphics };
}

test("the shot is judged as it leaves: a sheep that steps off the aimed tile after FIRE! is still hit (rsprox 243/921028 tick 18446)", async (t) => {
  const f = actor(t, STAGE_FIXED_DEVICE);
  const sheep = spawn(t, WORLD_RED_SHEEP, 2, 0);
  const seen = watchShot(t, sheep);
  f.inv.adds(I.RED_TOAD, 1);
  await loadToad(f, I.RED_TOAD);
  await wield(f);
  await press(f, "combat_interface:0");
  await press(f, "mourning_gun:right");
  await press(f, "mourning_gun:right");
  await press(f, "mourning_gun:fire");
  sheep.moveTo(new core.Location(HOME[0] + 2, HOME[1] + 1, 0));
  await ticks(f);
  assert.equal(f.p.getPacketSender().getVarbit(RED_VARBIT), 1, "the red flock is re-dyed all the same");
  assert.equal(seen.sent.length, 1, "one projectile");
  const [shot] = seen.sent;
  assert.ok(shot.lockon === sheep, "locked on to the sheep");
  // Recorded: start 11, end 11 + 5 a tile (21 at 2 tiles), angle 2, progress 60, heights 40 to 30.
  assert.deepEqual([shot.delay, shot.speed, shot.angle, shot.progress, shot.startHeight, shot.endHeight], [11, 21, 2, 60, 40, 30]);
  assert.deepEqual(seen.graphics.map(({ delay, height }) => [delay, height]), [[21, 50]], "the impact on the sheep at launch, at height 50, delayed to the landing");
});

test("a sheep that steps on to the aimed tile after FIRE! is not hit", async (t) => {
  const f = actor(t, STAGE_FIXED_DEVICE);
  const sheep = spawn(t, WORLD_RED_SHEEP, 2, 1);
  f.inv.adds(I.RED_TOAD, 1);
  await loadToad(f, I.RED_TOAD);
  await wield(f);
  await press(f, "combat_interface:0");
  await press(f, "mourning_gun:right");
  await press(f, "mourning_gun:right");
  await press(f, "mourning_gun:fire");
  sheep.moveTo(new core.Location(HOME[0] + 2, HOME[1], 0));
  await ticks(f);
  assert.equal(ammo(f), 0, "control: the toad is fired");
  assert.equal(f.p.getPacketSender().getVarbit(RED_VARBIT), 0, "the tile was bare as it left");
});

test("a miss, or a toad of the wrong colour, uses the toad up and dyes nothing", async (t) => {
  const f = actor(t, STAGE_FIXED_DEVICE);
  spawn(t, WORLD_RED_SHEEP, 1, 0);
  f.inv.adds(I.RED_TOAD, 1);
  f.inv.adds(I.GREEN_TOAD, 1);
  await loadToad(f, I.RED_TOAD);
  await shoot(f, ["up"]);
  assert.equal(ammo(f), 0, "the red toad is gone");
  assert.equal(f.p.getPacketSender().getVarbit(RED_VARBIT), 0, "an empty tile dyes nothing");

  await click(f, WORN_WEAPON, REMOVE);
  await loadToad(f, I.GREEN_TOAD);
  await shoot(f, ["right"]);
  assert.equal(ammo(f), 0, "the green toad is gone");
  assert.equal(f.p.getPacketSender().getVarbit(RED_VARBIT), 0, "a green toad doesn't dye the red flock");
  assert.equal(f.p.getPacketSender().getVarbit(GREEN_VARBIT), 0, "nor the green one, which isn't there");
});

test("a sheep outside the player's view is not hit", async (t) => {
  const f = actor(t, STAGE_FIXED_DEVICE);
  spawn(t, WORLD_RED_SHEEP, 1, 0);
  f.view.length = 0;
  f.inv.adds(I.RED_TOAD, 1);
  await loadToad(f, I.RED_TOAD);
  await shoot(f, ["right"]);
  assert.equal(ammo(f), 0, "control: the toad is fired");
  assert.equal(f.p.getPacketSender().getVarbit(RED_VARBIT), 0, "the shot only meets NPCs the player sees");
});

test("closing the scope, by its Close or the client's close, uses nothing up", async (t) => {
  const f = actor(t, STAGE_FIXED_DEVICE);
  spawn(t, WORLD_RED_SHEEP, 1, 0);
  f.inv.adds(I.RED_TOAD, 1);
  await loadToad(f, I.RED_TOAD);
  await wield(f);
  await press(f, "combat_interface:0");
  await press(f, "mourning_gun:right");
  await press(f, "mourning_gun:close");
  assert.ok(!scopeOpen(f), "Close closes it");
  assert.equal(f.camera.resets, 1, "the camera comes back");
  assert.equal(ammo(f), 1, "still loaded");

  await press(f, "combat_interface:0");
  assert.ok(scopeOpen(f), "control: it opens again");
  await send(f, { type: "interface_close" });
  assert.ok(!scopeOpen(f));
  assert.equal(f.camera.resets, 2);
  assert.equal(ammo(f), 1, "still loaded");
  assert.equal(f.p.getPacketSender().getVarbit(RED_VARBIT), 0, "nothing dyed");

  await press(f, "mourning_gun:fire");
  assert.equal(ammo(f), 1, "a FIRE! click after the scope closed fires nothing");
});

test("an empty device opens no scope", async (t) => {
  const f = actor(t, STAGE_SHEEP);
  await wield(f);
  assert.equal(worn(f), I.FIXED_DEVICE, "control: wielded empty outside the loading stages");
  await press(f, "combat_interface:0");
  assert.ok(!scopeOpen(f));
});

test("Empty, in the pack or worn, gives the loaded toad back", async (t) => {
  const f = actor(t, STAGE_FIXED_DEVICE);
  f.inv.adds(I.RED_TOAD, 1);
  await loadToad(f, I.RED_TOAD);
  await itemOption(f, /^Empty$/);
  assert.equal(f.inv.getAmount(I.RED_TOAD), 1, "the toad is back in the pack");
  assert.equal(ammo(f), 0, "and the device is empty");

  await loadToad(f, I.RED_TOAD);
  await wield(f);
  await click(f, WORN_WEAPON, WORN_EMPTY);
  assert.equal(f.inv.getAmount(I.RED_TOAD), 1, "worn Empty gives it back too");
  assert.equal(ammo(f), 0);
  assert.equal(worn(f), I.FIXED_DEVICE, "the device stays wielded");

  await click(f, WORN_WEAPON, REMOVE);
  await loadToad(f, I.RED_TOAD);
  while (f.inv.getFreeSlots() > 0) f.inv.adds(I.BRONZE_DAGGER, 1);
  await itemOption(f, /^Empty$/);
  assert.equal(ammo(f), 1, "with a full pack the toad stays in the device");
});

test("the loaded colour survives a save and load, and still dyes its sheep", async (t) => {
  const f = actor(t, STAGE_FIXED_DEVICE);
  f.inv.adds(I.RED_TOAD, 1);
  await loadToad(f, I.RED_TOAD);
  PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() });

  const g = actor(t, STAGE_FIXED_DEVICE);
  const raw = JSON.parse(JSON.stringify(PlayerSave.fromPlayer(f.p), codec.replacer.bind(codec)), codec.reviver.bind(codec));
  codec.hydratePlayerSave(raw).applyToPlayer(g.p);
  PM.emitPlayerLogin({ player: g.p, username: g.p.getUsername(), isNewAccount: false });
  assert.equal(ammo(g), 1, "the ammo varbit shows loaded after login");

  spawn(t, WORLD_RED_SHEEP, 1, 0);
  await shoot(g, ["right"]);
  assert.equal(g.p.getPacketSender().getVarbit(RED_VARBIT), 1, "the saved red toad re-dyes the red sheep");
  assert.equal(ammo(g), 0, "and is used");
});

test("the empty device can't be wielded; loaded, it can", async (t) => {
  const f = actor(t, STAGE_FIXED_DEVICE);
  await wield(f);
  t.diagnostic(`messages ${f.messages}`);
  assert.notEqual(worn(f), I.FIXED_DEVICE, "not wielded empty");
  assert.equal(f.inv.getAmount(I.FIXED_DEVICE), 1, "still in the pack");
  assert.ok(f.messages.some((message) => NEEDS_TOAD.test(message)), "the player is told");

  f.inv.adds(I.RED_TOAD, 1);
  await loadToad(f, I.RED_TOAD);
  await wield(f);
  assert.equal(worn(f), I.FIXED_DEVICE, "control: loaded, it is wielded");
});

test("a toad for an already dyed sheep is refused and kept, so the other three sheep can still be dyed", async (t) => {
  const f = actor(t, STAGE_FIXED_DEVICE);
  const sheep = [
    [I.RED_TOAD, 6179, 801],
    [I.BLUE_TOAD, 6181, 800],
    [I.YELLOW_TOAD, 6182, 802],
    [I.GREEN_TOAD, 6180, 803],
  ];
  sheep.forEach(([, id], n) => spawn(t, id, 1, n));
  const arrows = (n) => ["right", ...Array(n).fill("up")];
  f.inv.adds(I.RED_TOAD, 2);
  await loadToad(f, I.RED_TOAD);
  await shoot(f, arrows(0));
  assert.equal(f.p.getPacketSender().getVarbit(801), 1, "control: red is dyed");

  await click(f, WORN_WEAPON, REMOVE);
  await loadToad(f, I.RED_TOAD);
  t.diagnostic(`messages ${f.messages}`);
  assert.equal(f.inv.getAmount(I.RED_TOAD), 1, "the spare red toad stays in the pack");
  assert.ok(f.messages.some((message) => DYED.test(message)), "the player is told");

  for (const n of [1, 2, 3]) {
    f.inv.adds(sheep[n][0], 1);
    await loadToad(f, sheep[n][0]);
    await shoot(f, arrows(n));
    assert.equal(f.p.getPacketSender().getVarbit(sheep[n][2]), 1, `sheep ${n} is dyed`);
    await click(f, WORN_WEAPON, REMOVE);
  }
  assert.equal(QuestRuntime.getRegisteredQuests().find((q) => q.key === "mournings_end_part_i").getStage(f.p), STAGE_SHEEP, "the quest moves on");
});

test("outside the loading stages the wield rule stays out of the way", async (t) => {
  const f = actor(t, STAGE_SHEEP);
  await wield(f);
  assert.equal(worn(f), I.FIXED_DEVICE, "no loading is possible here, so the rule doesn't apply");
});

/** The player's hits on the mourner: each queued and landed through the mourner's hit queue, on a clock of its own. */
function hitsOn(t, f, npc) {
  let cycle = core.World.getProcessCycle();
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  const { CombatFactory, PendingHit } = core;
  return (damage) => {
    CombatFactory.addPendingHit(new PendingHit(f.p, npc, CombatFactory.MELEE_COMBAT, { delay: 0, damage, rollAccuracy: false }));
    for (let i = 0; i < 2; i++) npc.getCombat().getHitQueue().process(++cycle);
  };
}

const level = (f, name) => f.p.getSkillManager().getCurrentLevel(core.Skill[name]);

test("the Arandar mourner's vial drains the attacker's combat stats to 20 once its first hit lands", async (t) => {
  const f = actor(t, STAGE_FIXED_DEVICE);
  f.p.getSkillManager().setCurrentLevels(core.Skill.MAGIC, 15, false);
  const npc = spawn(t, ARANDAR_MOURNER, 1, 0);
  npc.setHitpoints(19);
  const hit = hitsOn(t, f, npc);
  hit(1);
  assert.equal(npc.getHitpoints(), 18, "control: the hit landed");
  await ticks(f, 2);
  t.diagnostic(`messages ${f.messages}`);
  for (const name of COMBAT_SKILLS.filter((name) => name !== "MAGIC")) assert.equal(level(f, name), 20, name);
  assert.equal(level(f, "MAGIC"), 15, "a level already under 20 stays");
  assert.equal(f.messages.filter((message) => message === VIAL).length, 1, "the Wiki's message");

  hit(1);
  await ticks(f, 2);
  assert.equal(f.messages.filter((message) => message === VIAL).length, 1, "one vial a fight: the next hit throws none");
});

test("while the mourner lives a super restore or food does not bring the stats back; after its death they do", async (t) => {
  const f = actor(t, STAGE_FIXED_DEVICE);
  const npc = spawn(t, ARANDAR_MOURNER, 1, 0);
  npc.setHitpoints(19);
  hitsOn(t, f, npc)(1);
  await ticks(f, 2);
  assert.equal(level(f, "ATTACK"), 20, "control: drained");

  f.inv.adds(I.SUPER_RESTORE_4_, 1);
  await itemOption(f, /^Drink$/, I.SUPER_RESTORE_4_);
  assert.equal(f.inv.getAmount(I.SUPER_RESTORE_3_), 1, "control: a dose was drunk");
  await ticks(f, 3);
  for (const name of COMBAT_SKILLS) assert.equal(level(f, name), 20, name);
  f.p.setHitpoints(38);
  await ticks(f, 2);
  assert.equal(level(f, "HITPOINTS"), 20, "nor does food");

  npc.setHitpoints(0);
  await ticks(f, 2);
  f.p.getTimers().cancel(core.TimerKey.POTION); // the clock stands still here
  await itemOption(f, /^Drink$/, I.SUPER_RESTORE_3_);
  await ticks(f, 3);
  assert.ok(level(f, "ATTACK") > 40, `the next dose works again: ${level(f, "ATTACK")}`);
});

test("leaving the mourner or dying ends the hold and gets a new vial on returning; 100 ticks only end the hold", async (t) => {
  const f = actor(t, STAGE_FIXED_DEVICE);
  const npc = spawn(t, ARANDAR_MOURNER, 1, 0);
  npc.setHitpoints(19);
  const hit = hitsOn(t, f, npc), home = f.p.getLocation().clone();
  const vials = () => f.messages.filter((message) => message === VIAL).length;
  const at = (dx, dy = 0) => f.p.moveTo(new core.Location(home.getX() + dx, home.getY() + dy, home.getZ()));
  const restored = async () => {
    f.p.getSkillManager().setCurrentLevels(core.Skill.ATTACK, 99, false);
    await ticks(f, 4);
    return level(f, "ATTACK") === 99;
  };
  const die = async () => {
    f.p.setHitpoints(0);
    await ticks(f, 12);
    assert.ok(level(f, "HITPOINTS") > 0 && !f.p.getLocation().isWithinDistance(home, 30), "control: respawned far away");
  };
  let thrown = 0;
  for (const [what, leave] of [["a teleport", () => at(0, 700)], ["a walk", () => at(-20)], ["a death", die]]) {
    hit(1);
    await ticks(f, 2);
    assert.equal(vials(), ++thrown, `${what}: a vial`);
    assert.equal(level(f, "ATTACK"), 20);
    at(-8);
    assert.equal(await restored(), false, `${what}: a few tiles off it still holds`);
    await leave();
    assert.equal(await restored(), true, what);
    f.p.moveTo(home);
    assert.equal(await restored(), true, `${what}: and coming back alone drains nothing`);
  }

  hit(1);
  await ticks(f, 2);
  assert.deepEqual([vials(), level(f, "ATTACK")], [4, 20], "thrown at again after the death");
  await ticks(f, 102);
  assert.equal(await restored(), true, "after 100 ticks the stats are let go");
  hit(1);
  await ticks(f, 2);
  assert.deepEqual([vials(), level(f, "ATTACK")], [4, 99], "it is still the same fight");
  at(-20);
  await ticks(f, 2);
  f.p.moveTo(home);
  hit(1);
  await ticks(f, 2);
  assert.deepEqual([vials(), level(f, "ATTACK")], [5, 20], "the next one gets a new vial");
});

test("a first hit that kills the mourner gets no vial", async (t) => {
  const f = actor(t, STAGE_FIXED_DEVICE);
  const npc = spawn(t, ARANDAR_MOURNER, 1, 0);
  npc.setHitpoints(19);
  hitsOn(t, f, npc)(19);
  await ticks(f, 2);
  assert.equal(level(f, "ATTACK"), 99);
  assert.equal(level(f, "HITPOINTS"), 99);
  assert.ok(!f.messages.includes(VIAL));
});

test("a first hit of 0 still sets off the vial", async (t) => {
  const f = actor(t, STAGE_FIXED_DEVICE);
  const npc = spawn(t, ARANDAR_MOURNER, 1, 0);
  npc.setHitpoints(19);
  hitsOn(t, f, npc)(0);
  assert.equal(npc.getHitpoints(), 19, "control: nothing dealt");
  await ticks(f, 2);
  assert.equal(level(f, "ATTACK"), 20, "the Mourner page drains when attacked");
  assert.equal(f.messages.filter((message) => message === VIAL).length, 1);
});

test("the scope's side text is the transcript's aiming line", async (t) => {
  const f = actor(t, STAGE_FIXED_DEVICE);
  const texts = [];
  const sender = f.p.getPacketSender();
  const sendString = sender.sendString.bind(sender);
  t.mock.method(sender, "sendString", (text, id, ...rest) => {
    texts.push([text, id]);
    return sendString(text, id, ...rest);
  });
  f.inv.adds(I.RED_TOAD, 1);
  await loadToad(f, I.RED_TOAD);
  await wield(f);
  await press(f, "combat_interface:0");
  assert.deepEqual(texts.find(([, id]) => id === core.CacheDefinitions.getComponentId("mourning_gun_side:text")), [
    AIMING, core.CacheDefinitions.getComponentId("mourning_gun_side:text"),
  ]);
});
