// Run after `yarn build`: node --test tests/elvarg-under.test.cjs
//
// #2386. Standing under Elvarg: she has to move before she can hit again (Wiki: Dragon Slayer I,
// "You may consider standing under Elvarg while eating, as it takes her a moment to move and hit you again").
// It's the combat core's rule for every NPC now (Wiki, Aggressiveness: "The tile underneath the NPC
// itself is not part of the attack range"): boxed in, she waits rather than fighting on from under the player.
// Each tick she picks a cardinal direction at random and steps it if she can (large-npc-under-target.test.cjs);
// here her pick is held east, open in her lair, so the ticks to clear are known.
//
// Native fixture: the real plugins, Combat and movement, the real elvarg:enter and lair area, and a real move
// packet. Ticks are driven by hand, and the quest stage is set directly. No client ran. The tick figures follow from her size
// and a window long enough to see her clear, not from a source; the Wiki says only "a moment".
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
// The bots rewrite their tracked object index on load, and nothing here needs them.
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { Combat } = require("../dist/game/content/combat/Combat");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const WALL = [2847, 9636];
const SPAWN = [2852, 9637];
const STAGE_CRANDOR = 9;
const BREATH = 81;
const MELEE = 80;
const UNDER_BOUND = 8;

let core;
let next = 7700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...WALL);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function fixture(t, [x, y]) {
  let cycle = 1000;
  t.mock.method(Combat, "pickStepOffDirection", () => [1, 0]);
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("elvargqa" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(x, y, 0));
  p.needsPlacement = false;
  const animations = [];
  const original = p.performAnimation.bind(p);
  t.mock.method(p, "performAnimation", (animation) => {
    animations.push([animation.getId(), cycle]);
    return original(animation);
  });
  const c = new ClientConnection(channel);
  c.player = p;
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  QuestRuntime.getRegisteredQuests().find((quest) => quest.key === "dragon_slayer_i").setStage(p, STAGE_CRANDOR);
  const entered = { player: p, handled: false, aggressive: true };
  PM.emitCustomEvent("elvarg:enter", entered);
  assert.equal(entered.handled, true, "the lair opened");
  const npc = entered.npc;
  assert.ok(npc, "Elvarg spawned");
  const seen = [];
  const npcOriginal = npc.performAnimation.bind(npc);
  t.mock.method(npc, "performAnimation", (animation) => {
    seen.push(animation.getId());
    return npcOriginal(animation);
  });
  // World's order: tasks, NPCs, then each player: combat and movement, walk-to, then the area.
  const tick = ({ fights = false } = {}) => {
    cycle++;
    core.TaskManager.process();
    if (npc.isRegistered()) npc.process();
    if (fights) p.getCombat().preMovementProcess();
    p.getMovementQueue().process();
    if (fights) p.getCombat().postMovementProcess();
    core.TaskManager.processWalkTo(p.getIndex());
    p.getArea()?.process(p);
  };
  return { p, c, npc, seen, animations, tick, cycle: () => cycle };
}

const at = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];

function overlapped(f) {
  const [nx, ny] = at(f.npc);
  const [px, py] = at(f.p);
  const size = f.npc.getSize();
  return px >= nx && px < nx + size && py >= ny && py < ny + size;
}

const attacks = (ids) => ids.filter((id) => id === BREATH || id === MELEE).length;

// ------------------------------------------------------------------ standing under her

test("Elvarg: out from under her, she attacks from where she stands", (t) => {
  const f = fixture(t, WALL);
  assert.deepEqual(at(f.npc), SPAWN, "she starts at her spawn");
  assert.equal(overlapped(f), false);
  for (let i = 0; i < 8; i++) f.tick();
  assert.ok(attacks(f.seen) > 0, `she attacks: ${f.seen}`);
  assert.equal(f.npc.getCombat().getTarget(), f.p, "the player is her target");
});

test("Elvarg: under her she stops attacking and moves, then attacks again once clear", (t) => {
  const f = fixture(t, WALL);
  assert.equal(f.npc.getSize(), 4, "a 4x4 dragon");
  under(f);
  assert.equal(overlapped(f), true, "the player stands under her");
  const start = at(f.npc);

  let hitWhileUnder = 0;
  let clearedAfter = -1;
  for (let i = 0; i < 40; i++) {
    const before = attacks(f.seen);
    const wasUnder = overlapped(f);
    f.tick();
    if (wasUnder && attacks(f.seen) > before) hitWhileUnder++;
    if (clearedAfter < 0 && !overlapped(f)) clearedAfter = i + 1;
  }
  t.diagnostic(`attacks while under ${hitWhileUnder}; moved ${start} to ${at(f.npc)}; clear after ${clearedAfter} ticks; attacks ${attacks(f.seen)}`);
  assert.equal(hitWhileUnder, 0, "no attack while the player is under her");
  assert.notDeepEqual(at(f.npc), start, "she moved");
  assert.ok(clearedAfter > 0, "she came clear of the player");
  assert.equal(clearedAfter, 2, `a tile a tick east, two to clear the player: ${clearedAfter}`);
  assert.ok(attacks(f.seen) > 0, "and attacks again");
});

// ------------------------------------------------------------------ not bringing back #489's deadlock

/** Puts the player under her at the end of a player phase, as walking there would. */
const under = (f, [x, y] = [SPAWN[0] + 1, SPAWN[1] + 1]) => {
  f.p.setLocation(new core.Location(x, y, 0));
  f.p.getArea().process(f.p);
};

test("Elvarg: boxed in, she can't step off, so she waits and never attacks from under the player", (t) => {
  const f = fixture(t, WALL);
  t.mock.method(f.npc.getMovementQueue(), "canWalkTo", () => false);
  under(f);
  const start = at(f.npc);
  for (let i = 0; i < UNDER_BOUND + 10; i++) f.tick();
  t.diagnostic(`attacks ${attacks(f.seen)}; at ${at(f.npc)}`);
  assert.deepEqual(at(f.npc), start, "she couldn't move");
  assert.equal(overlapped(f), true, "the player is still under her");
  assert.equal(attacks(f.seen), 0, "no attack from under the player (Wiki: Aggressiveness)");
});

test("Elvarg: under her a second time, she moves off again", (t) => {
  const f = fixture(t, WALL);
  under(f);
  for (let i = 0; i < UNDER_BOUND; i++) f.tick();
  assert.equal(overlapped(f), false, "clear the first time");

  const moved = at(f.npc);
  under(f, [moved[0] + 1, moved[1] + 1]);
  assert.equal(overlapped(f), true, "under her again");
  f.tick();
  const before = attacks(f.seen);
  let hitWhileUnder = 0;
  for (let i = 0; i < UNDER_BOUND - 2; i++) {
    const wasUnder = overlapped(f);
    const count = attacks(f.seen);
    f.tick();
    if (wasUnder && attacks(f.seen) > count) hitWhileUnder++;
  }
  t.diagnostic(`attacks before ${before}; while under again ${hitWhileUnder}; at ${at(f.npc)}`);
  assert.equal(hitWhileUnder, 0, "no attack while under her again");
  assert.notDeepEqual(at(f.npc), moved, "she moved again");
});

test("Elvarg: a player attacking from under her: nobody is stuck", (t) => {
  const f = fixture(t, WALL);
  f.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.ABYSSAL_WHIP, 1));
  under(f);
  f.p.getCombat().attack(f.npc);
  let hitWhileUnder = 0;
  for (let i = 0; i < UNDER_BOUND; i++) {
    const wasUnder = overlapped(f);
    const count = attacks(f.seen);
    f.tick({ fights: true });
    if (wasUnder && attacks(f.seen) > count) hitWhileUnder++;
  }
  for (let i = 0; i < 20; i++) f.tick({ fights: true });
  const swings = f.animations.length;
  t.diagnostic(`attacks while under ${hitWhileUnder}; hers ${attacks(f.seen)}; player swings ${swings}; player ${at(f.p)}; her ${at(f.npc)}`);
  assert.equal(hitWhileUnder, 0, "she doesn't hit them under her");
  assert.equal(overlapped(f), false, "they came apart");
  assert.ok(attacks(f.seen) > 0, "she attacks again");
  assert.ok(swings > 0, "and so do they");
});

test("Elvarg: a player walking under her: she moves off and attacks once they stop", async (t) => {
  const f = fixture(t, WALL);
  const stand = [SPAWN[0] + 1, SPAWN[1] + 1];
  await f.c.dispatch([{ type: "move", worldX: stand[0], worldY: stand[1], modifierFlags: 0 }]);
  f.c.processTurnPackets();
  let hitWhileUnder = 0;
  let arrived = -1;
  let underTicks = 0;
  for (let i = 0; i < 40; i++) {
    const wasUnder = overlapped(f);
    const count = attacks(f.seen);
    f.tick();
    if (wasUnder) underTicks++;
    if (wasUnder && underTicks <= UNDER_BOUND && attacks(f.seen) > count) hitWhileUnder++;
    if (arrived < 0 && at(f.p)[0] === stand[0] && at(f.p)[1] === stand[1]) arrived = i + 1;
  }
  t.diagnostic(`arrived after ${arrived}; ticks under ${underTicks}; attacks under ${hitWhileUnder}; hers ${attacks(f.seen)}; her ${at(f.npc)}`);
  assert.ok(arrived > 0, "the player got there");
  assert.equal(hitWhileUnder, 0, "no attack while they're under her");
  assert.equal(overlapped(f), false, "she came clear once they stopped");
  assert.ok(attacks(f.seen) > 0, "and attacks");
});

// RSProx ad3d17b3bc2a41959eb0c3ca0f646ab4, t20291/20295/20299/20303.
test("Elvarg's shield line is filterable once per breath in the quest lair", t => {
  const { encodeChatMessage } = require("../dist/net/protocol/ClientProtocol");
  const f = fixture(t, [2847, 9635]);
  f.p.getEquipment().set(core.Equipment.SHIELD_SLOT, new core.Item(core.ItemIdentifiers.ANTI_DRAGON_SHIELD));
  const wire = t.mock.method(f.p.getSession(), "sendClientPacket");
  for (let i = 0; i < 8 && !attacks(f.seen); i++) f.tick();
  assert.deepEqual(f.seen.filter(id => id === BREATH || id === MELEE), [BREATH]);
  const line = "Your shield absorbs most of the dragon fire.";
  const count = packet => wire.mock.calls.filter(call => packet.equals(call.arguments[0])).length;
  assert.deepEqual({
    spam: count(encodeChatMessage("game", line, "", "", -1, 105)),
    ordinary: count(encodeChatMessage("game", line)),
  }, { spam: 1, ordinary: 0 });
});

// Live 900232 t3489–3600, 923265 t5538–5626, 923385 t764–843 (quest lair, anti-dragon shield worn).
async function protectedBreath(t, { superAntifire = false, prayer = false }) {
  const { encodeChatMessage } = require("../dist/net/protocol/ClientProtocol");
  const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");
  const f = fixture(t, [2847, 9635]);
  f.p.getEquipment().set(core.Equipment.SHIELD_SLOT, new core.Item(core.ItemIdentifiers.ANTI_DRAGON_SHIELD));
  const native = async (packet) => { await f.c.dispatch([packet]); f.c.processTurnPackets(); };
  if (superAntifire) {
    const itemId = core.ItemIdentifiers.EXTENDED_SUPER_ANTIFIRE_4_;
    f.p.getInventory().set(0, new core.Item(itemId));
    const op = [2, 3, 4, 5, 6, 7].find((n) => ItemActionPacketListener.resolveInventoryWidgetAction(itemId, n)?.option === "Drink");
    await native({ type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: op, slot: 0, itemId });
  }
  if (prayer) {
    f.p.getSkillManager().setMaxLevels(core.Skill.PRAYER, 70, false);
    const childId = core.PrayerHandler.childForPrayer(core.PrayerHandler.PROTECT_FROM_MAGIC, f.p);
    await native({ type: "widget_action", widgetId: (541 << 16) | childId, groupId: 541, childId, buttonNum: 1 });
    assert.equal(core.PrayerHandler.isActivated(f.p, core.PrayerHandler.PROTECT_FROM_MAGIC), true, "Protect from Magic is on");
  }
  const wire = t.mock.method(f.p.getSession(), "sendClientPacket");
  for (let i = 0; i < 8 && !attacks(f.seen); i++) f.tick();
  assert.deepEqual(f.seen.filter((id) => id === BREATH || id === MELEE), [BREATH]);
  const lines = [
    "Your shield absorbs most of the dragon fire.",
    "Your prayers resist some of the dragon fire!",
    "Your super antifire potion protects you from the dragon fire!",
    "You are completely protected from the dragon fire.",
  ];
  const sent = [];
  for (const call of wire.mock.calls) {
    for (const line of lines) {
      if (encodeChatMessage("game", line, "", "", -1, 105).equals(call.arguments[0])) sent.push(`spam: ${line}`);
      if (encodeChatMessage("game", line).equals(call.arguments[0])) sent.push(`game: ${line}`);
    }
  }
  return sent;
}

test("Elvarg: with the shield and a super antifire, only the potion's line, filterable", async (t) => {
  assert.deepEqual(await protectedBreath(t, { superAntifire: true }),
    ["spam: Your super antifire potion protects you from the dragon fire!"]);
});

test("Elvarg: with the shield, a super antifire and Protect from Magic, still only the potion's line", async (t) => {
  assert.deepEqual(await protectedBreath(t, { superAntifire: true, prayer: true }),
    ["spam: Your super antifire potion protects you from the dragon fire!"]);
});

test("Elvarg: with the shield and Protect from Magic, the shield's line then the prayer's, both filterable", async (t) => {
  assert.deepEqual(await protectedBreath(t, { prayer: true }),
    ["spam: Your shield absorbs most of the dragon fire.", "spam: Your prayers resist some of the dragon fire!"]);
});
