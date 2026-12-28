// Run after `yarn build`: node --test tests/akd-xamphur-fight.test.cjs
//
// A Kingdom Divided's Xamphur against RSProx recording 9405d6837b8244138374f753124a1f84 (rev 243, ticks 7666-8285): the
// first visit, his turns, both kinds of hands, how he moves, his ending, and every way out of the fight. Real Player,
// PlayerSession and ClientConnection, the real plugins, cache and map; clicks are packets and every tick is
// World.process. Ticks count from the one the player can act on (recorded: 7930). No client ran.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const XAMPHUR = 10955, HANDLESS = 10956, LEFT = 10957, RIGHT = 10958, LIZARDMAN = 10948, VEOS = 10949;
const DOOR = 42459, DAMP_KEY = 25810, GATE = 41878, OUTER_GATE = 41877, CLOSED_GATE = 41903, DOORWAY = 41872, MARK = 41881, TABLE = 42463;
const OUTSIDE = [1323, 10079, 0];
const HUD_NPC = 1683, HUD_HP = 6099, HUD_BASE = 6100, HUD_BOSS = 12401;
const CORRUPTION_BASE = 12140;
const TAUNTS = ["The end for you is at hand.", "Your death is at hand.", "By my hand, your doom approaches.", "You will fall by my hand.", "Your fate is in my hands."];
const unregistered = [];
let CombatType, CombatFactory, PendingHit, CombatMethod;

before(async () => {
  const warn = console.warn;
  console.warn = (...args) => {
    if (String(args[0]).includes("remove_queue_unregistered")) unregistered.push(args);
    warn(...args);
  };
  h.key = "a_kingdom_divided";
  await h.setup([[1323, 10080], [3032, 5930], [3032, 5900], [3222, 3218], [3213, 3424]], { definitions: true });
  ({ CombatType, CombatFactory, PendingHit, CombatMethod } = h.core);
});
after(() => h.teardown());

const steady = (t, roll = 0.5) => t.mock.method(Math, "random", () => roll);
const config = (f, id) => f.calls.filter((c) => c.name === "sendConfig" && c.args[0] === id).map((c) => [c.tick - f.start, c.args[1]]);
const inCopy = (f) => area(f) !== null; // for asserts: an area is far too big to print
const area = (f) => (f.player.getArea()?.getName?.() === "xamphur scene" ? f.player.getArea() : null);
const tileOf = (f, mobile = f.player) => {
  const at = area(f) ? area(f).toSource(mobile.getLocation()) : mobile.getLocation();
  return [at.getX(), at.getY()];
};
const npcs = (f, id) => [...h.core.World.getNpcs()].filter((n) => n?.getId?.() === id && n.getOwner?.() === f.player && n.isRegistered());
const boss = (f) => [10951, 10953, 10954, XAMPHUR, HANDLESS].flatMap((id) => npcs(f, id))[0] ?? null; // getId() is the form shown
const hands = (f) => [...npcs(f, LEFT), ...npcs(f, RIGHT)];
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const hp = (f) => f.player.getHitpoints();
const at = (f) => f.tick - f.start;
const sounds = (f, id) => f.calls.filter((c) => c.name === "sendSoundEffect" && c.args[0] === id).map((c) => c.tick - f.start);
const mapSpots = (f) => f.calls.filter((c) => c.name === "sendGraphic").map((c) => [c.tick - f.start, c.args[0].getId?.() ?? c.args[0].id, ...tile(f, c.args[1])]);
const tile = (f, location) => { const s = area(f).toSource(location); return [s.getX(), s.getY()]; };
const locs = (f, id) => area(f).entities.filter((e) => e?.getId?.() === id && !e.isNpc?.()).map((e) => tileOf(f, e)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);

async function send(f, packet) {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
}
function process_(f, count = 1) {
  for (let i = 0; i < count; i++) {
    f.tick++;
    h.core.World.process();
  }
}
function until(f, done, limit, what) {
  for (let i = 0; i <= limit; i++) {
    if (done()) return i;
    process_(f);
  }
  assert.fail(`${what} within ${limit} ticks`);
}
const stand = (f, x, y) => f.player.moveTo(area(f).sourceTile(x, y, 0));
const walk = (f, x, y, run = false) => {
  const to = area(f).sourceTile(x, y, 0);
  return send(f, { type: "move", worldX: to.getX(), worldY: to.getY(), modifierFlags: 0, run });
};
function pray(f, prayer) {
  const { PrayerHandler } = h.core;
  PrayerHandler.activatePrayerPrayerId(f.player, PrayerHandler[prayer]);
  assert.equal(PrayerHandler.isActivated(f.player, PrayerHandler[prayer]), true);
}
const read = (f) => {
  const group = f.player.getPacketSender().getChatboxGroupId();
  return send(f, { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : group === 229 ? 4 : 0), childIndex: -1 });
};
const line = (f) => { const s = h.shown(f); return s?.text ? `${s.who}: ${s.text}` : null; };

const V = 10950, X = 10952, C = 10951; // akd_veos_anon, akd_xamphur_anon, akd_xamphur_cutscene
/** Recorded, 7748-7917 and 8249-8282. */
const FIRST_VISIT_FACES = [
  [V, 589], [X, 9080], [V, 588], [X, 9080], [V, 588], [X, 9080], [X, 9080], [V, 555], [X, 9080], [V, 590], [X, 9080], [V, 589], [X, 9080], [V, 590],
  [X, 9080], [V, 589], [X, 9080], [V, 589], [V, 590], [V, 589], [V, 589], [V, 589], [X, 9080],
  ["me", 575], ["me", 575], ["me", 575], ["me", 576], [C, 9084], [C, 9085], ["me", 555], [C, 9081], [C, 9082], ["me", 588],
];
const ENDING_FACES = [[LIZARDMAN, 554], [LIZARDMAN, 588], [LIZARDMAN, 554], [LIZARDMAN, 588], ["me", 575], [LIZARDMAN, 571], ["me", 575], ["me", 575]];

async function readUntil(f, done, said = []) {
  for (let i = 0; !done(); i++) {
    assert.ok(i < 40, `still at "${line(f)}" after ${JSON.stringify(said.slice(0, 12))}`);
    said.push(line(f));
    await read(f);
    process_(f);
  }
}

function actor(t, stage) {
  const f = h.actor(t, { at: OUTSIDE, stage, done: [] });
  for (const skill of h.core.Skill.values()) f.player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  f.copies = [];
  f.start = 0;
  f.spots = [];
  const graphic = f.player.performGraphic.bind(f.player);
  f.player.performGraphic = (g) => { f.spots.push([f.tick, g.getId?.() ?? g.id]); return graphic(g); };
  // The standing animation of each appearance block sent, by tick.
  f.poses = [];
  const flags = f.player.getUpdateFlag(), flag = flags.flag.bind(flags);
  flags.flag = (type) => {
    if (type === h.core.Flag.APPEARANCE) f.poses.push([f.tick, f.player.getRenderAnimations()?.[0] ?? null]);
    return flag(type);
  };
  // Each chatbox line's [chathead NPC or "me", its animation], in order.
  f.faces = [];
  const sender = f.player.getPacketSender();
  for (const [method, note] of [["sendNpcHeadOnInterface", (npc) => f.faces.push([npc])], ["sendPlayerHeadOnInterface", () => f.faces.push(["me"])],
    ["sendInterfaceAnimation", (_, id) => { if (f.faces.at(-1)?.length === 1) f.faces.at(-1).push(id); }]]) {
    const original = sender[method];
    sender[method] = function (...args) { note(...args); return original.apply(this, args); };
  }
  return f;
}
function click(f, objectId, location, clickType = 1) {
  const object = h.core.MapObjects.get(objectId, location, f.player.getPrivateArea?.() ?? null);
  assert.ok(object, `object ${objectId} is there`);
  const event = { player: f.player, object, objectId, location, clickType, handled: false };
  h.PM.emitObjectInteraction(event);
  return event.handled;
}
const clickDoor = async (f) => {
  for (let i = 0; i < 10 && f.player.busy(); i++) process_(f);
  assert.equal(click(f, DOOR, new h.core.Location(1323, 10080, 0)), true);
};

/** What a mobile does, as [tick, value], from now on. */
function follow(t, f, npc) {
  const log = { animations: [], said: [], spots: [], forms: [] };
  for (const [method, list, value] of [["performAnimation", log.animations, (a) => a.getId()], ["forceChat", log.said, (s) => s],
    ["performGraphic", log.spots, (g) => g.getId?.() ?? g.id], ["setNpcTransformationId", log.forms, (id) => id]]) {
    const original = npc[method].bind(npc);
    t.mock.method(npc, method, (arg) => { list.push([at(f), value(arg)]); return original(arg); });
  }
  return log;
}

/** Into the fight as a player who has met him; tick 0 is the one they can act on. */
async function enter(t, f) {
  await clickDoor(f);
  await clickDoor(f); // a second click in the dark is nothing
  process_(f, 2);
  assert.equal(boss(f) !== null, false);
  process_(f);
  assert.ok(boss(f), "3 ticks on he is there");
  f.copies.push(area(f));
  f.log = follow(t, f, boss(f));
  assert.equal(varbit(f, HUD_BOSS), 0);
  process_(f, 2);
  f.start = f.tick;
  return boss(f);
}
const hitBoss = (f, amount) => {
  const { HitDamage, HitMask } = h.core;
  boss(f).getCombat().getHitQueue().addPendingDamage([new HitDamage(amount, HitMask.RED)]);
};
/** The player's own hit, for all it has left. */
const kill = (f, npc) => {
  const method = new (class extends CombatMethod { type() { return CombatType.MELEE; } hits() { return []; } })();
  CombatFactory.addPendingHit(new PendingHit(f.player, npc, method, { delay: 0, damage: npc.getHitpoints(), rollAccuracy: false }));
};
const graspTicks = (f) => f.log.animations.filter(([, id]) => id === 9064).map(([tick]) => tick);
function gone(f, what) {
  assert.equal(inCopy(f), false, `${what}: out of the copy`);
  assert.deepEqual([XAMPHUR, HANDLESS, LEFT, RIGHT, LIZARDMAN, VEOS].flatMap((id) => npcs(f, id)), [], `${what}: nobody is left`);
  assert.ok(f.copies.length > 0 && f.copies.every((copy) => copy.isDestroyed()), `${what}: every copy is destroyed`);
  assert.equal(varbit(f, HUD_BOSS), 0, `${what}: no boss bar`);
  assert.deepEqual(unregistered, [], `${what}: nothing is taken out twice`);
}
/** Alive whatever lands. */
const keepAlive = (f) => { if (hp(f) < 60) f.player.setHitpoints(99); };

const minimap = (f) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === 6719 && c.args[1] !== 0).map((c) => c.tick - f.start).filter((tick) => tick >= 0);
/** Through the door as one who has yet to meet him; tick 0 is the one the door takes (recorded: 7680). */
async function visit(f) {
  await clickDoor(f);
  f.start = f.tick;
  await clickDoor(f); // a second click in the dark is nothing
  process_(f);
  assert.equal(inCopy(f), false);
  process_(f);
  assert.equal(inCopy(f), true, "2 ticks on");
  f.copies.push(area(f));
  assert.deepEqual([tileOf(f), f.player.getMovementQueue().isMovementBlocked()], [[3043, 5895], true]);
  process_(f);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "free on 3, as the light comes back");
  assert.deepEqual(minimap(f), [], "the minimap is on throughout");
}
/** A click on a loc of the copy, as the client sends it. */
const clickIn = (f, id, x, y, clickType = 1) => {
  const at = area(f).sourceTile(x, y, 0);
  return send(f, { type: "object_option", id, x: at.getX(), y: at.getY(), clickType });
};
async function clickOuterGate(f) {
  stand(f, 3042, 5912);
  process_(f);
  await clickIn(f, OUTER_GATE, 3043, 5912);
  until(f, () => f.player.getMovementQueue().isMovementBlocked(), 4, "the gate"); // it is dark from here
  f.start = f.tick; // recorded: 7733
}

test("the temple door: the key's box, whether to go in, and the laboratory's entrance", async (t) => {
  const f = actor(t, 92);
  await clickDoor(f);
  assert.equal(h.stage(f), 92, "locked without the key");
  f.player.getInventory().add(new h.core.Item(DAMP_KEY, 1), false);
  await clickDoor(f);
  f.start = f.tick;
  assert.equal(h.stage(f), 94);
  assert.equal(f.player.getInventory().contains(DAMP_KEY), false);
  assert.deepEqual([sounds(f, 2419), sounds(f, 54)], [[0], [0]]);
  assert.equal(h.shown(f).text, "You use the key to unlock the door.");
  await read(f);
  assert.deepEqual([h.shown(f).title, h.shown(f).text], ["Go through the door?", "Yes.|No."]);
  await h.choose(f, "No.");
  process_(f, 5);
  assert.deepEqual([inCopy(f), h.stage(f)], [false, 94]);
  // Unlocked: straight in from here on (ours).
  await visit(f);
  assert.equal(h.stage(f), 96);
  assert.deepEqual([locs(f, OUTER_GATE), locs(f, CLOSED_GATE), locs(f, 28366)], [[[3043, 5912]], [[3032, 5925]], [[3037, 5926]]]);
  assert.equal(boss(f), null);
  // The map's own gate, which opens, is not under ours.
  const own = area(f).sourceTile(3043, 5912, 0);
  assert.equal(h.core.MapObjects.getPrivateArea(f.player, 41902, own), null);
  stand(f, 3043, 5911);
  process_(f);
  await clickIn(f, 41902, 3043, 5912);
  process_(f, 4);
  assert.deepEqual(tileOf(f), [3043, 5911]);
  await walk(f, 3043, 5913);
  process_(f, 3);
  assert.equal(tileOf(f)[1], 5912, "and ours is shut");
  stand(f, 3043, 5895);
  process_(f);
  await walk(f, 3043, 5897);
  process_(f, 3);
  assert.deepEqual(tileOf(f), [3043, 5897], "free to walk");
  await clickIn(f, DOORWAY, 3043, 5894);
  process_(f, 6);
  gone(f, "the doorway");
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], OUTSIDE.slice(0, 2));
  // "Yes." goes in too.
  const g = actor(t, 92);
  g.player.getInventory().add(new h.core.Item(DAMP_KEY, 1), false);
  await clickDoor(g);
  await read(g);
  await h.choose(g, "Yes.");
  until(g, () => inCopy(g), 4, "in");
  assert.equal(h.stage(g), 96);
});

test("the first visit: the voices behind the gate, Veos, and Xamphur changing in front of the player", async (t) => {
  const f = actor(t, 94);
  await visit(f);
  pray(f, "PROTECT_FROM_MAGIC");
  f.player.setRunning(true);
  await clickOuterGate(f);
  assert.equal(h.stage(f), 98);
  assert.equal(click(f, OUTER_GATE, area(f).sourceTile(3043, 5912, 0)), false, "a second click is nothing");
  process_(f, 2);
  f.copies.push(area(f));
  assert.equal(f.copies[0].isDestroyed(), true, "a new copy on 2");
  assert.deepEqual([tileOf(f), locs(f, CLOSED_GATE)], [[3040, 5921], [[3032, 5925], [3043, 5912]]]);
  assert.equal(h.core.PrayerHandler.isActivated(f.player, h.core.PrayerHandler.PROTECT_FROM_MAGIC), false, "prayers off");
  assert.deepEqual([varbit(f, 542), varbit(f, 6719)], [1, 2], "a cutscene, without the minimap");
  assert.deepEqual(minimap(f), [2], "from the new copy on");
  const path = [];
  while (!/\S/.test(line(f)?.split(": ")[1] ?? "")) {
    assert.ok(at(f) < 15, "the voices");
    await walk(f, 3043, 5921); // clicks change nothing
    process_(f);
    path.push([at(f), ...tileOf(f)]);
  }
  assert.deepEqual(path.slice(0, 6), [[3, 3039, 5921], [4, 3038, 5921], [5, 3037, 5921], [6, 3036, 5921], [7, 3035, 5921], [8, 3034, 5922]]);
  assert.deepEqual(path.at(-1), [11, 3034, 5922], "recorded: 7744");
  const said = [];
  for (let i = 0; i < 60 && !/It will be done, my lord/.test(line(f) ?? ""); i++) { said.push(line(f)); await read(f); process_(f); }
  assert.match(said[0], /You hear a conversation taking place in the next room/);
  assert.deepEqual(tileOf(f), [3034, 5922]);
  await read(f);
  process_(f); // recorded: 7862
  f.start = f.tick;
  process_(f, 3);
  assert.deepEqual(tileOf(f), [3034, 5922]);
  process_(f);
  assert.deepEqual([sounds(f, 199), sounds(f, 200)], [[0], [1]]);
  assert.equal(area(f), f.copies[1], "brought in within the same copy");
  assert.deepEqual(tileOf(f), [3032, 5934]);
  const xamphur = boss(f), [veos] = npcs(f, VEOS);
  const log = follow(t, f, xamphur);
  assert.deepEqual([tileOf(f, veos), tileOf(f, xamphur), xamphur.getNpcTransformationId()], [[3032, 5938], [3031, 5928], 10951]);
  until(f, () => /Veos/.test(line(f)), 5, "Veos?");
  assert.deepEqual([line(f), at(f)], ["PLAYER: Veos?", 7]);
  await read(f);
  let mark = f.tick;
  until(f, () => !veos.isRegistered(), 6, "Veos gone");
  assert.equal(f.tick - mark, 4, "recorded: 7871 to 7875");
  until(f, () => line(f), 3, "What the...");
  assert.deepEqual([line(f), f.tick - mark], ["PLAYER: What the...", 5]);
  await read(f);
  mark = f.tick;
  const way = [];
  until(f, () => { way.push(tileOf(f, xamphur)[1]); return line(f); }, 12, "Oh...");
  assert.equal(f.tick - mark, 10);
  assert.equal(way.at(-1), 5931, "he has come up to the player");
  const talk = [];
  await readUntil(f, () => /Uh oh\./.test(line(f)), talk);
  assert.deepEqual([talk[0], talk.length], ["PLAYER: Oh... Hi there.", 7]);
  assert.deepEqual(f.faces, FIRST_VISIT_FACES);
  assert.equal(h.stage(f), 98);
  await read(f);
  process_(f); // recorded: 7920
  f.start = f.tick + 10;
  assert.equal(h.stage(f), 100);
  assert.equal(varbit(f, HUD_BOSS), 0);
  process_(f, 10);
  assert.deepEqual(log.forms, [[-9, 10953], [-5, 10954], [-1, -1]]);
  assert.deepEqual(log.animations, [[-9, 9060], [-5, 9062], [-1, -1]]);
  assert.deepEqual(sounds(f, 5006), [-9]);
  assert.deepEqual([varbit(f, HUD_HP), varbit(f, HUD_BASE), varbit(f, HUD_BOSS)], [450, 450, 1]);
  assert.deepEqual([varbit(f, 542), varbit(f, 6719)], [0, 0]);
  assert.equal(locs(f, MARK).length, 18);
  assert.equal(h.shown(f)?.text || null, null, "the chatbox is free");
  await walk(f, 3032, 5936);
  process_(f, 2);
  assert.deepEqual(log.animations.at(-1), [2, 9064], "his first grasp 2 ticks on");
  assert.deepEqual(tileOf(f), [3032, 5936], "free to walk");
  assert.deepEqual(f.messages.filter((m) => /Xamphur/.test(m.text) && m.type === undefined), [], "no line live does not have");
});

test("leaving before meeting him: the door leads to the entrance again; one saved in the real laboratory is brought out", async (t) => {
  const f = actor(t, 94);
  await visit(f);
  await clickOuterGate(f);
  process_(f, 4);
  f.copies.push(area(f));
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  f.player.getArea()?.leave(f.player, true);
  process_(f, 3);
  gone(f, "a logout");
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY(), h.stage(f)], [...OUTSIDE.slice(0, 2), 98]);
  const again = actor(t, 98);
  await visit(again);
  assert.equal(h.stage(again), 98, "never back");
  await clickOuterGate(again);
  process_(again, 2);
  assert.deepEqual(tileOf(again), [3040, 5921]);
  for (const [stage, expected] of [[94, [1323, 10079]], [100, [1323, 10079]], [102, [1323, 10079]], [104, [3032, 5938]]]) {
    const old = actor(t, stage);
    old.player.moveTo(new h.core.Location(3032, 5938, 0));
    h.PM.emitPlayerLogin({ player: old.player, username: old.player.getUsername() });
    process_(old);
    assert.deepEqual([old.player.getLocation().getX(), old.player.getLocation().getY()], expected, `stage ${stage}`);
  }
});

test("his turns as recorded: 7 grasps, pursuing hands, 9 grasps, summoned hands, 9 grasps, pursuing hands", async (t) => {
  steady(t);
  const f = actor(t, 100);
  await enter(t, f);
  assert.deepEqual([tileOf(f), tileOf(f, boss(f))], [[3032, 5934], [3031, 5931]]);
  assert.deepEqual(locs(f, GATE), [[3032, 5925]]);
  f.player.setFlag("combat:no-retaliate", true);
  // The recording's last hand dies at 8041, 111 ticks after the start.
  const swings = [];
  while (at(f) < 192) {
    keepAlive(f);
    if (at(f) === 100) kill(f, hands(f)[0]);
    if (at(f) === 109) kill(f, hands(f)[0]);
    process_(f);
    if (hands(f).length && !swings.length) swings.push(at(f));
  }
  const special = f.log.animations.filter(([, id]) => [9065, 9066, 9068].includes(id));
  assert.deepEqual(special, [[37, 9068], [87, 9065], [111, 9066], [139, 9068], [189, 9065]]);
  // 7932-7962, 7972-8012, 8022-8037, 8044-8064, 8074-8114, less 7930. 8069 and 8119 are the casts.
  const every = (from, to) => Array.from({ length: (to - from) / 5 + 1 }, (_, i) => from + i * 5);
  assert.deepEqual(graspTicks(f), [...every(2, 32), ...every(42, 82), ...every(92, 107), ...every(114, 134), ...every(144, 184)]);
  assert.deepEqual(f.log.said.map(([tick]) => tick), [37, 87, 139, 189]);
  assert.ok(f.log.said.every(([, text]) => TAUNTS.includes(text)));
  assert.deepEqual(f.log.forms, [[89, HANDLESS], [111, -1], [191, HANDLESS]]);
  assert.deepEqual([sounds(f, 5021), sounds(f, 5008), sounds(f, 5019), sounds(f, 5017)], [[37, 139], [87, 189], [87, 189], [111]]);
  assert.deepEqual(sounds(f, 5002), graspTicks(f));
  assert.deepEqual(sounds(f, 5014), graspTicks(f));
  assert.deepEqual(sounds(f, 5003), [102, 111], "a hand's death is heard the tick after the hit");
  assert.deepEqual(config(f, HUD_NPC), [[0, XAMPHUR], [89, HANDLESS], [111, XAMPHUR], [191, HANDLESS]], "the bar's name follows his form");
});

test("a grasp does up to 18, a fifth of it through Protect from Magic, on the tick it is cast", async (t) => {
  for (const [prayed, most] of [[false, 18], [true, 3]]) {
    const f = actor(t, 100);
    await enter(t, f);
    if (prayed) pray(f, "PROTECT_FROM_MAGIC");
    const taken = [];
    for (let i = 0; i < 33; i++) {
      f.player.setHitpoints(99);
      process_(f);
      if (f.log.animations.at(-1)?.[0] === at(f)) taken.push(99 - hp(f));
      else assert.equal(hp(f), 99, "nothing between grasps");
    }
    assert.equal(taken.length, 7);
    assert.ok(taken.every((damage) => damage >= 0 && damage <= most), `${taken} within ${most}`);
  }
});

test("a grasp that hurts binds one time in ten, two in ten once marked, and shows another graphic", async (t) => {
  for (const [marked, roll, binds] of [[false, 0.09, true], [false, 0.15, false], [true, 0.15, true], [true, 0.25, false]]) {
    const before = steady(t); // the first grasp binds nobody
    const f = actor(t, 100);
    await enter(t, f);
    process_(f, 3);
    stand(f, 3033, 5936);
    process_(f);
    await walk(f, marked ? 3032 : 3033, marked ? 5936 : 5937); // onto a Mark of Darkness, or not
    process_(f, 2);
    f.spots.length = 0;
    before.mock.restore();
    const hits = t.mock.method(PendingHit.prototype, "getTotalDamage", () => 5);
    const mock = t.mock.method(Math, "random", () => roll);
    process_(f);
    assert.equal(at(f), 7);
    mock.mock.restore();
    hits.mock.restore();
    assert.deepEqual(f.spots.map(([, id]) => id), [binds ? 1914 : 1915], `marked ${marked}, roll ${roll}`);
    assert.equal(f.player.getTimers().has(h.core.TimerKey.FREEZE), binds);
  }
});

test("pursuing hands: 14 of them, one a tick where the player was; who stays is hit for 6-10, who walks on is not", async (t) => {
  steady(t);
  const f = actor(t, 100);
  await enter(t, f);
  const { PrayerHandler } = h.core;
  process_(f, 36);
  const tiles = [];
  const lost = [];
  // Ends each tick from the cast on a new tile, except the two after the fifth hand.
  for (let i = 0; i < 22; i++) {
    f.player.setHitpoints(99);
    const x = 3030 + (i % 2), y = 5934 + (i % 4 < 2 ? 1 : 0);
    if (![9, 10].includes(i)) stand(f, x, y);
    tiles[at(f) + 1] = tileOf(f);
    process_(f);
    if (![42, 47, 52, 57].includes(at(f))) lost.push([at(f), 99 - hp(f)]);
  }
  const spots = mapSpots(f);
  assert.deepEqual(spots.map(([tick]) => tick), Array.from({ length: 14 }, (_, i) => 40 + i));
  assert.deepEqual(spots.map(([, id]) => id), Array.from({ length: 14 }, (_, i) => (i % 2 ? 1918 : 1919)));
  assert.deepEqual(sounds(f, 5004), spots.map(([tick]) => tick));
  const hit = lost.filter(([, damage]) => damage > 0);
  assert.ok(hit.length >= 1 && hit.length <= 2 && hit.every(([, damage]) => damage === 8), JSON.stringify(lost));
});

test("the summoned hands: at his sides, on the player's heels, a swing every 4 ticks; one waits behind the other", async (t) => {
  steady(t);
  const f = actor(t, 100);
  await enter(t, f);
  f.player.setFlag("combat:no-retaliate", true);
  const pass = (to) => { while (at(f) < to) { keepAlive(f); process_(f); } };
  pass(88);
  stand(f, 3032, 5937); // north of him; four tiles off
  assert.equal(hands(f).length, 0);
  const [x, y] = tileOf(f, boss(f));
  process_(f);
  const [left] = npcs(f, LEFT), [right] = npcs(f, RIGHT);
  assert.deepEqual([tileOf(f, left), tileOf(f, right)], [[x, y + 1], [x + 2, y + 1]], "either side of his middle, facing north");
  assert.deepEqual([left.getHitpoints(), right.getHitpoints()], [12, 12]);
  const logs = [follow(t, f, left), follow(t, f, right)];
  const swings = (j) => logs[j].animations.filter(([, id]) => id === 9076 + j).map(([tick]) => tick);
  process_(f);
  assert.equal(tileOf(f, left)[1], y + 2, "off after the player on the next tick, out through him");
  pass(103);
  assert.deepEqual([swings(0), swings(1)], [[93, 97, 101], []], "the right one is behind the left");
  kill(f, left);
  until(f, () => !left.isRegistered(), 5, "the left one gone");
  assert.equal(at(f), 107, "recorded: 3 ticks after the hit");
  assert.deepEqual(swings(1), [107], "recorded, 8031: it steps up and swings on the tick the other is gone");
  assert.equal(sounds(f, 5005).length, 4);
  pass(108);
  kill(f, right);
  pass(114);
  assert.deepEqual(f.log.animations.slice(-2), [[110, 9066], [113, 9064]], "his hands back, and a turn 3 ticks later");
});

test("a hand's hit corrupts one time in two, and for certain after a Mark of Darkness", async (t) => {
  for (const [marked, roll, corrupts] of [[false, 0.4, true], [false, 0.6, false], [true, 0.6, true]]) {
    const f = actor(t, 100);
    await enter(t, f);
    f.player.setFlag("combat:no-retaliate", true);
    while (at(f) < 89) { keepAlive(f); process_(f); }
    const [left] = npcs(f, LEFT);
    for (const hand of hands(f)) { hand.getCombat().reset(); hand.setScriptedMovement(true); }
    if (marked) { stand(f, 3033, 5936); process_(f); await walk(f, 3032, 5936); process_(f); }
    const mock = t.mock.method(Math, "random", () => roll);
    const method = CombatFactory.getMethod(left);
    const hit = new PendingHit(left, f.player, method, { delay: 0, damage: 3, rollAccuracy: false });
    f.player.getPacketSender().sendVarbit(CORRUPTION_BASE, 0);
    kill(f, npcs(f, RIGHT)[0]);
    CombatFactory.addPendingHit(hit);
    process_(f);
    mock.mock.restore();
    assert.equal(varbit(f, CORRUPTION_BASE), corrupts ? 2 : 0, `marked ${marked}, roll ${roll}`);
  }
});

test("he steps after a player 4 tiles off and out from over one, never on a turn or the tick after", async (t) => {
  const f = actor(t, 100);
  await enter(t, f);
  f.player.setFlag("combat:no-retaliate", true);
  stand(f, 3027, 5941);
  const moved = [];
  let was = tileOf(f, boss(f));
  for (let i = 0; i < 20; i++) {
    keepAlive(f);
    process_(f);
    const is = tileOf(f, boss(f));
    if (is.join() !== was.join()) moved.push([at(f), is[0] - was[0], is[1] - was[1]]);
    was = is;
  }
  assert.deepEqual(moved.map(([tick]) => tick), [4, 5, 6, 9, 10], "8 rows off: 5 steps, none on a turn (2, 7) or the tick after");
  assert.ok(moved.every(([, dx, dy]) => dx <= 0 && dx >= -1 && dy === 1));
  until(f, () => (at(f) - 2) % 5 === 1, 6, "between turns");
  const [x, y] = tileOf(f, boss(f));
  stand(f, x + 1, y + 1);
  process_(f, 2);
  const [a, b] = tileOf(f, boss(f));
  assert.equal(Math.abs(a - x) + Math.abs(b - y), 1, "one step out");
});

test("he prays Protect from Magic, and rings of recoil do nothing to him", async (t) => {
  const f = actor(t, 100);
  const xamphur = await enter(t, f);
  f.player.setFlag("combat:no-retaliate", true);
  const method = (type) => new (class extends CombatMethod { type() { return type; } hits() { return []; } })();
  const dealt = (type) => {
    const was = xamphur.getHitpoints();
    CombatFactory.addPendingHit(new PendingHit(f.player, xamphur, method(type), { delay: 1, damage: 10, rollAccuracy: false }));
    process_(f, 3);
    return was - xamphur.getHitpoints();
  };
  assert.deepEqual([dealt(CombatType.MAGIC), dealt(CombatType.MELEE), dealt(CombatType.RANGED)], [0, 10, 10]);
  assert.equal(varbit(f, HUD_HP), 430, "the bar follows");
  assert.equal(xamphur.getAttribute("combat:recoil-immune"), true);
});

test("his ending as recorded: healed, the player knocked out, the lizardmen, and the real laboratory", async (t) => {
  steady(t);
  const f = actor(t, 100);
  const xamphur = await enter(t, f);
  f.player.setFlag("combat:no-retaliate", true);
  pray(f, "PROTECT_FROM_MAGIC");
  while (at(f) < 92) { keepAlive(f); process_(f); } // both hands out
  const [left, right] = [npcs(f, LEFT)[0], npcs(f, RIGHT)[0]];
  const swings = [follow(t, f, left), follow(t, f, right)];
  hitBoss(f, 450);
  process_(f);
  f.start = f.tick; // recorded: 8225
  assert.deepEqual([xamphur.getHitpoints(), varbit(f, HUD_HP)], [0, 0]);
  f.log.animations.length = f.log.said.length = 0;
  f.spots.length = 0;
  f.animations.length = 0;
  process_(f);
  assert.deepEqual([xamphur.getHitpoints(), varbit(f, HUD_HP)], [450, 450]);
  assert.deepEqual(f.log.said, [[1, "Really now? You actually thought you could defeat me?"]]);
  while (at(f) < 6) { keepAlive(f); process_(f); }
  assert.deepEqual(f.log.animations, [[5, 9069]]);
  assert.deepEqual(f.log.spots, [[5, 1916]]);
  assert.deepEqual(f.spots.map(([tick, id]) => [tick - f.start, id]), [[5, 1917]]);
  assert.deepEqual([sounds(f, 5013), sounds(f, 5024), sounds(f, 4999)], [[1], [5], [5]]);
  assert.equal(h.stage(f), 100);
  process_(f);
  assert.equal(h.stage(f), 102);
  assert.deepEqual(f.animations.filter((a) => a.id === 836).map((a) => a.tick - f.start), [7]);
  assert.equal(varbit(f, 6719) ?? 0, 0, "the minimap goes with the new copy");
  const fell = tileOf(f);
  await walk(f, 3035, 5938);
  process_(f, 2);
  assert.deepEqual(tileOf(f), fell);
  const swung = swings.flatMap((log) => log.animations.map(([tick]) => tick));
  assert.ok(swung.includes(5), "his hands go on through his cast (recorded: 5)");
  assert.ok(swung.every((tick) => tick < 7), "and stop when the player falls");
  assert.equal(varbit(f, HUD_BOSS), 0, "the bar goes on 9");
  process_(f, 2);
  f.copies.push(area(f));
  assert.equal(f.copies[0].isDestroyed(), true, "a new copy on 11");
  assert.deepEqual([XAMPHUR, LEFT, RIGHT].flatMap((id) => npcs(f, id)), []);
  assert.deepEqual(tileOf(f), [3032, 5938]);
  assert.equal(h.core.PrayerHandler.isActivated(f.player, h.core.PrayerHandler.PROTECT_FROM_MAGIC), false, "prayers off");
  assert.deepEqual(f.poses.at(-1), [f.tick, 9056], "shown unconscious");
  const men = npcs(f, LIZARDMAN);
  assert.deepEqual(men.map((n) => tileOf(f, n)).sort(), [[3031, 5932], [3033, 5932]]);
  assert.deepEqual(locs(f, MARK), []);
  until(f, () => men.every((n) => tileOf(f, n)[1] === 5936), 15, "over to the player");
  const came = at(f);
  assert.ok(came >= 22 && came <= 23, `recorded 22 (8247), here ${came}`);
  until(f, () => line(f), 5, "their first line");
  assert.equal(at(f), 24);
  const said = [];
  await readUntil(f, () => /zombie/.test(line(f)), said);
  assert.deepEqual(said, ["First Lizardman: What are we sssupposssed to be doing?", "Second Lizardman: The Yo'kal ahk wantsss thisss corpssse removing.",
    "First Lizardman: Are you sssure it'sss dead?", "Second Lizardman: It looksss dead.", "PLAYER: Eugh..."]);
  assert.equal(h.shown(f).npcId, LIZARDMAN);
  assert.equal(h.stage(f), 102);
  await read(f);
  process_(f); // recorded: 8269
  f.start = f.tick;
  assert.equal(f.animations.at(-1).id, 9057);
  process_(f, 2);
  assert.equal(h.stage(f), 102);
  process_(f);
  assert.equal(h.stage(f), 104);
  assert.equal(inCopy(f), true);
  process_(f, 2);
  gone(f, "awake");
  assert.deepEqual(tileOf(f), [3032, 5938]);
  assert.equal(f.player.getRenderAnimations(), null);
  assert.deepEqual(f.poses.at(-1), [f.tick, null], "and shown on their feet again");
  assert.deepEqual([varbit(f, 542), varbit(f, 6719)], [0, 0]);
  process_(f, 5);
  assert.equal(line(f), "PLAYER: Huh? What happened?");
  await read(f);
  process_(f);
  assert.equal(line(f), "PLAYER: I guess I should have a look around.");
  assert.deepEqual(f.faces, ENDING_FACES);
  await read(f);
  process_(f, 2);
  click(f, TABLE, new h.core.Location(3031, 5943, 0));
  assert.match(line(f), /I should tell Lydia about this/);
});

test("every way out leaves nothing behind, and the door leads back to where the player was", async (t) => {
  // The gate behind him.
  let f = actor(t, 100);
  await enter(t, f);
  click(f, GATE, area(f).sourceTile(3032, 5925, 0), 2);
  gone(f, "the gate");
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], OUTSIDE.slice(0, 2));
  process_(f, 3);
  await enter(t, f); // and in again
  // A move out with a hand dying.
  f.player.setFlag("combat:no-retaliate", true);
  while (at(f) < 92) { keepAlive(f); process_(f); }
  kill(f, npcs(f, LEFT)[0]);
  process_(f);
  f.player.moveTo(new h.core.Location(3222, 3218, 0));
  process_(f, 6);
  gone(f, "a teleport");
  assert.equal(varbit(f, CORRUPTION_BASE) ?? 0, 0);
  assert.equal(h.stage(f), 100);
  // Both hands dead, and out while they still fall.
  for (const wait of [1, 2]) {
    f = actor(t, 100);
    await enter(t, f);
    f.player.setFlag("combat:no-retaliate", true);
    while (at(f) < 92) { keepAlive(f); process_(f); }
    for (const hand of hands(f)) kill(f, hand);
    process_(f, 1 + wait);
    f.player.moveTo(new h.core.Location(3222, 3218, 0));
    process_(f, 6);
    gone(f, `both hands dying, ${wait}`);
  }
  // A death.
  f = actor(t, 100);
  await enter(t, f);
  f.player.setHitpoints(0);
  until(f, () => !area(f), 20, "out");
  process_(f, 5);
  gone(f, "a death");
  assert.equal(h.stage(f), 100);
  // A logout.
  f = actor(t, 100);
  await enter(t, f);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  f.player.getArea()?.leave(f.player, true);
  process_(f, 3);
  gone(f, "a logout");
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], OUTSIDE.slice(0, 2));
});

test("beaten and gone before the end: he is still to beat; knocked out and gone: the lizardmen again", async (t) => {
  let f = actor(t, 100);
  await enter(t, f);
  hitBoss(f, 450);
  process_(f, 3);
  f.player.setHitpoints(0);
  process_(f, 20);
  gone(f, "a death after his");
  assert.equal(h.stage(f), 100);
  f = actor(t, 102);
  await clickDoor(f);
  process_(f, 3);
  f.copies.push(area(f));
  assert.deepEqual([tileOf(f), npcs(f, LIZARDMAN).length, boss(f) !== null], [[3032, 5938], 2, false]);
  until(f, () => line(f), 20, "their first line");
  assert.match(line(f), /First Lizardman/);
  await readUntil(f, () => !line(f));
  process_(f, 5);
  gone(f, "awake");
  assert.equal(h.stage(f), 104);
  // The table is there to be searched: the door still opens.
  f = actor(t, 104);
  await clickDoor(f);
  assert.deepEqual([tileOf(f), inCopy(f)], [[3032, 5938], false]);
});
