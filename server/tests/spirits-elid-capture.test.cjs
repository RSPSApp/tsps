// From server/ after `yarn build`: node --test tests/spirits-elid-capture.test.cjs
//
// Spirits of the Elid as public recordings on normal worlds play it (rsprox.com, revision 243, December 2026;
// docs/quests/spirits-of-the-elid/README.md): 3bcd4d934dca449cb8999543ee016750, 090b26996c5d49af911eafc5632da7ea and
// 3b14d17c959d451686c0a768c7e28eab. Real packets, every plugin, the cache map and the server's boot order.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
require("./helpers/clean-hook-log.cjs");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
const { GroundItemSpawnDefinitionLoader } = require("../dist/game/definition/loader/impl/GroundItemSpawnDefinitionLoader");

const ANCESTRAL_KEY = 6792, BALLAD = 6793, ROBE_TOP = 6786, ROBE_BOTTOM = 6787;
const INVISWALL = 38848;
const BITS = "quest.spirits_of_the_elid.bits";
const ALL_BITS = 0b1111111;

before(async () => {
  h.key = "spirits_of_the_elid";
  // These ticks land stars; none may reach the world's own save.
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
  await h.setup([[3354, 9558], [3347, 9533], [3371, 9311], [3424, 2930], [3371, 3129], [3374, 2905]], { definitions: true });
  new GroundItemSpawnDefinitionLoader().load();
});
after(h.teardown);

const tileOf = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const locAt = ([x, y], type = 0) => h.core.MapObjects.getType(new h.core.Location(x, y, 0), type, null)?.getId() ?? null;
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const said = (f) => f.messages.map((m) => m.text).filter((text) => !/music track/.test(text));

function actor(t, options) {
  const f = h.actor(t, { done: [], items: [], ...options });
  // The first tick unlocks the area's music; what follows is the test's own.
  h.tick(f);
  f.sounds = [];
  const sender = f.player.getPacketSender();
  const effect = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (id, ...rest) => { f.sounds.push({ tick: f.tick, id }); return effect(id, ...rest); };
  return f;
}

function wear(f, top = ROBE_TOP, bottom = ROBE_BOTTOM) {
  const { Equipment, Item } = h.core;
  if (top) f.player.getEquipment().setItem(Equipment.BODY_SLOT, new Item(top, 1));
  if (bottom) f.player.getEquipment().setItem(Equipment.LEG_SLOT, new Item(bottom, 1));
}

const click = (f, id, [x, y], clickType = 1) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);

/** Clicks a door and follows it: where the player ends, and what stood on the watched tiles while it was open. */
async function walkThrough(f, id, door, watched) {
  await click(f, id, door);
  let open = null, openTicks = 0;
  for (let i = 0; i < 8; i++) {
    h.tick(f);
    if (locAt(door) === INVISWALL) {
      openTicks++;
      open ??= watched.map((tile) => locAt(tile));
    }
  }
  return { at: tileOf(f), open, openTicks };
}

// [name, loc, its tile, from, to, the leaves' tiles, what stands there while open, sound]
// 3bcd4d93 t1012-1014, t1280-1282, t1086-1088/1104-1106, t1161-1163/1180-1182, t1249-1251/1265-1267, t1669-1671/1762-1764
const DOORS = [
  ["ancestral", 10427, [3353, 9544], [3353, 9543], [3353, 9545], [[3353, 9545], [3354, 9544], [3354, 9545]], [10428, INVISWALL, 10430], 62],
  ["ancestral (mirror)", 10429, [3354, 9544], [3354, 9543], [3354, 9545], [[3353, 9545], [3354, 9545]], [10428, 10430], 62],
  ["lake", 10423, [3354, 9558], [3354, 9557], [3354, 9559], [[3354, 9559], [3355, 9558], [3355, 9559]], [10424, INVISWALL, 10426], 62],
  ["lake (mirror)", 10425, [3355, 9558], [3355, 9557], [3355, 9559], [[3354, 9559], [3355, 9559]], [10424, 10426], 62],
  ["white golem's", 10420, [3365, 9542], [3365, 9543], [3365, 9542], [[3365, 9543]], [10422], 62],
  ["grey golem's", 10421, [3374, 9547], [3373, 9547], [3374, 9547], [[3373, 9547]], [10422], 62],
  ["black golem's", 10419, [3372, 9556], [3371, 9556], [3372, 9556], [[3371, 9556]], [10422], 62],
  ["genie's", 10431, [3371, 9312], [3371, 9311], [3371, 9313], [[3371, 9313]], [10432], 56],
];

for (const [name, id, door, from, to, watched, leaves, sound] of DOORS) {
  test(`the ${name} door is walked through, both ways, and is shut again two ticks later`, async (t) => {
    // A lit candle (33): the genie's cavern is dark, and its insects would be heard among the door's sounds.
    const f = actor(t, { stage: 27, at: [...from, 0], items: [ANCESTRAL_KEY, BALLAD, 33], attributes: { [BITS]: ALL_BITS } });
    wear(f);
    const back = String(to) === String(door) ? from : door; // out of a door that closes the far edge of its own tile
    for (const [start, end] of [[from, to], [to, back]]) {
      assert.deepEqual(tileOf(f), start);
      const passed = await walkThrough(f, id, door, watched);
      assert.deepEqual(passed, { at: end, open: leaves, openTicks: 2 });
      assert.equal(locAt(door), id, "shut");
    }
    assert.deepEqual(f.sounds.map((entry) => entry.id), [sound, sound]);
  });
}

test("the ancestral door, clicked or with the key used on it: the message, stage 27 and the step on one tick", async (t) => {
  for (const use of [false, true]) {
    const f = actor(t, { stage: 25, at: [3353, 9543, 0], items: [ANCESTRAL_KEY, BALLAD] });
    wear(f);
    if (use) await f.connection.dispatch([{ type: "inventory_use_on", slot: 0, itemId: ANCESTRAL_KEY, target: { kind: "loc", id: 10427, x: 3353, y: 9544 } }]);
    else await click(f, 10427, [3353, 9544]);
    for (let i = 0; i < 6 && h.stage(f) === 25; i++) h.tick(f);
    assert.equal(h.stage(f), 27);
    assert.deepEqual(said(f), ["You use your ancestral key to unlock the doors."]);
    assert.equal(locAt([3353, 9544]), INVISWALL);
    h.ticks(f, 3);
    assert.deepEqual(tileOf(f), [3353, 9545]);
  }
});

test("the ancestral door stays shut without the key, the robes or the ballad", async (t) => {
  const cases = [
    [[BALLAD], [ROBE_TOP, ROBE_BOTTOM], /^The door appears to be locked\.$/],
    [[ANCESTRAL_KEY, BALLAD], [ROBE_TOP, null], /seems to fit the lock perfectly/],
    [[ANCESTRAL_KEY, BALLAD], [null, ROBE_BOTTOM], /seems to fit the lock perfectly/],
    [[ANCESTRAL_KEY], [ROBE_TOP, ROBE_BOTTOM], /seems to fit the lock perfectly/],
  ];
  for (const [items, robes, refusal] of cases) {
    const f = actor(t, { stage: 25, at: [3353, 9543, 0], items });
    wear(f, ...robes);
    await click(f, 10427, [3353, 9544]);
    h.ticks(f, 6);
    assert.ok(tileOf(f)[1] <= 9544, String(tileOf(f)));
    assert.equal(h.stage(f), 25);
    // The locked door is a game message, the lock's line a box (rsprox.net 3023 t308, t13).
    const boxed = f.said.filter((line) => line.who === "StatementDialogue").map((line) => line.text);
    assert.ok(said(f).some((text) => refusal.test(text)), JSON.stringify(said(f))); // a box's words go to the chat too
    assert.equal(boxed.some((text) => refusal.test(text)), items.includes(ANCESTRAL_KEY), JSON.stringify(f.said));
  }
});

test("the lake doors stay locked until the last channel is clear, then set stage 30", async (t) => {
  const f = actor(t, { stage: 27, at: [3354, 9557, 0], attributes: { [BITS]: ALL_BITS & ~(1 << 6) } });
  await click(f, 10423, [3354, 9558]);
  h.ticks(f, 6);
  assert.deepEqual([h.stage(f), said(f)], [27, ["The door is locked."]]);
  assert.ok(tileOf(f)[1] <= 9558);
  f.player.setAttribute(BITS, ALL_BITS);
  await click(f, 10423, [3354, 9558]);
  h.ticks(f, 6);
  assert.deepEqual([h.stage(f), tileOf(f)], [30, [3354, 9559]]);
});

test("the Water Ravine Dungeon can be walked from the rope to the spirits, one door at a time", async (t) => {
  const f = actor(t, { stage: 25, at: [3349, 9536, 0], items: [ANCESTRAL_KEY, BALLAD], attributes: { [BITS]: ALL_BITS } });
  wear(f);
  for (const [id, door, beyond] of [[10427, [3353, 9544], [3353, 9545]], [10419, [3372, 9556], [3372, 9556]],
    [10419, [3372, 9556], [3371, 9556]], [10423, [3354, 9558], [3354, 9559]]]) {
    await click(f, id, door);
    for (let i = 0; i < 40 && String(tileOf(f)) !== String(beyond); i++) h.tick(f);
    assert.deepEqual(tileOf(f), beyond, `through ${id}`);
    h.ticks(f, 3);
  }
});

// --- The golems ---

const GOLEMS = [
  // [name, npc, door, the player's tile, where the recordings place it, its bit in the attribute, its varbit]
  ["white", 4743, 10420, [3365, 9542], [3365, 9543], [[3364, 9545], [3365, 9545], [3366, 9545]], 1 << 2, 1447],
  ["grey", 4744, 10421, [3374, 9547], [3373, 9547], [[3371, 9547], [3371, 9549]], 1 << 3, 1448],
  ["black", 4742, 10419, [3372, 9556], [3371, 9556], [[3369, 9555], [3370, 9555], [3370, 9556]], 1 << 1, 1446],
];
/** A real death: the blow now, the death hooks and the respawn seven ticks on. */
const die = (f) => { f.player.setHitpoints(0); f.player.appendDeath(); assert.equal(f.player.isDyingReturn(), true); };
const DEATH_TICKS = 8;
const golemsIn = (f, id) => [...h.core.World.getNpcs()].filter((npc) => npc?.getId?.() === id && npc.getOwner?.() === f.player);

async function summon(t, [, id, door, doorTile, at], options = {}) {
  const f = actor(t, { stage: 27, at: [...at, 0], ...options });
  f.arrows = [];
  const sender = f.player.getPacketSender();
  for (const name of ["sendEntityHint", "sendEntityHintRemoval"]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { f.arrows.push(name === "sendEntityHint" ? args[0].getId() : null); return send(...args); };
  }
  await click(f, door, doorTile);
  for (let i = 0; i < 5 && !golemsIn(f, id).length; i++) h.tick(f);
  return f;
}

for (const golem of GOLEMS) {
  const [name, id, door, doorTile, at, spawns, bit, varbitId] = golem;
  test(`the ${name} golem steps in at its door, warns, is pointed at and attacks (3bcd4d93)`, async (t) => {
    const f = await summon(t, golem);
    const [npc, ...more] = golemsIn(f, id);
    assert.equal(more.length, 0);
    const spot = [npc.getLocation().getX(), npc.getLocation().getY()];
    assert.ok(spawns.some((tile) => String(tile) === String(spot)), String(spot));
    assert.equal(npc.getForcedChat(), "You may not pass!");
    assert.deepEqual(f.arrows, [id]);
    assert.equal(varbit(f, 14192), 7);
    assert.ok(f.calls.some((call) => call.name === "sendGraphic" && call.args[0].getId() === 86 && call.args[1].getX() === spot[0]));
    assert.equal(npc.getCombat().getTarget(), f.player);
    assert.equal(locAt(doorTile), door, "the door stays shut");
    const definition = npc.getCurrentDefinition();
    assert.deepEqual([definition.getAttackAnim(), definition.getDefenceAnim(), definition.getDeathAnim()], [2917, 2918, 2919]);
    // It closes in on the next tick and strikes, unless it stands diagonally (3bcd4d93 t1112-1118: not until the player moves).
    h.tick(f);
    npc.process();
    const beside = [npc.getLocation().getX() - at[0], npc.getLocation().getY() - at[1]].map(Math.abs);
    assert.equal(Math.max(...beside), 1);
    assert.equal(npc.getAnimation()?.getId() === 2917, beside[0] + beside[1] === 1);
  });

  test(`the ${name} golem gone, however it died: both lines, its varbit and sound two ticks after it falls`, async (t) => {
    const f = await summon(t, golem);
    const [npc] = golemsIn(f, id);
    // No hitter, as with a ring of recoil or poison.
    npc.setHitpoints(0);
    npc.appendDeath();
    let fell = null, gone = null;
    for (let i = 0; i < 12 && gone === null; i++) {
      h.tick(f);
      if (fell === null && npc.getAnimation?.()?.getId?.() === 2919) fell = f.tick;
      if (!golemsIn(f, id).length) gone = f.tick;
    }
    assert.deepEqual(said(f), ["You hear a click from one of the doors.", "The Golem disappears, but will be back to defend his door."]);
    assert.equal(varbit(f, varbitId), 1);
    assert.equal(f.player.getAttribute(BITS) & bit, bit);
    assert.deepEqual(f.sounds.map((entry) => entry.id).filter((sound) => sound === 2400), [2400]);
    assert.deepEqual(f.arrows, [id, null]);
    assert.equal(gone - fell, 2);
    const passed = await walkThrough(f, door, doorTile, []);
    assert.deepEqual([passed.at, passed.openTicks], [doorTile, 2]);
  });
}

test("a second click while the golem stands brings no second one; leaving, dying or logging out sends it off", async (t) => {
  const golem = GOLEMS[0], [, id, door, doorTile] = golem;
  for (const leave of ["teleport", "death", "logout"]) {
    const f = await summon(t, golem);
    await click(f, door, doorTile);
    h.ticks(f, 2);
    assert.equal(golemsIn(f, id).length, 1);
    if (leave === "teleport") f.player.moveTo(new h.core.Location(3424, 2930, 0));
    if (leave === "death") die(f);
    if (leave === "logout") h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    h.ticks(f, leave === "death" ? DEATH_TICKS : 3);
    assert.equal(golemsIn(f, id).length, 0, leave);
    assert.deepEqual(said(f).filter((text) => /Golem|click from/.test(text)), []);
    assert.equal(f.player.getAttribute(BITS) || 0, 0);
    assert.equal(f.arrows.at(-1), null);
  }
});

test("a golem already falling as its player teleports away or dies still wins them the door (ours)", async (t) => {
  const golem = GOLEMS[0], [, id, , , , , bit] = golem;
  for (const leave of ["teleport", "death"]) {
    const f = await summon(t, golem);
    const [npc] = golemsIn(f, id);
    h.ticks(f, 2);
    npc.setHitpoints(0);
    npc.appendDeath();
    if (leave === "teleport") f.player.moveTo(new h.core.Location(3424, 2926, 0));
    else die(f);
    for (let i = 0; i < 12 && golemsIn(f, id).length; i++) h.tick(f);
    assert.deepEqual([golemsIn(f, id).length, f.player.getAttribute(BITS) & bit, f.arrows.at(-1)], [0, bit, null], leave);
  }
});

test("a door tried while its golem falls brings another (Wiki), and the first still wins the door", async (t) => {
  const golem = GOLEMS[0], [, id, door, doorTile, , , bit] = golem;
  const f = await summon(t, golem);
  const [first] = golemsIn(f, id);
  first.setHitpoints(0);
  first.appendDeath();
  h.tick(f);
  await click(f, door, doorTile);
  for (let i = 0; i < 3 && golemsIn(f, id).length < 2; i++) h.tick(f);
  const second = golemsIn(f, id).find((npc) => npc !== first);
  assert.ok(second);
  h.ticks(f, 6);
  assert.equal(f.player.getAttribute(BITS) & bit, bit);
  // The arrow is the second's now, until it goes too.
  assert.deepEqual([golemsIn(f, id), varbit(f, 14192), f.arrows], [[second], 7, [id, id]]);
  second.setHitpoints(0);
  second.appendDeath();
  for (let i = 0; i < 12 && golemsIn(f, id).length; i++) h.tick(f);
  assert.deepEqual([varbit(f, 14192), f.arrows], [0, [id, id, null]]);
});

test("two golems at once: the arrow of the one that falls goes to the one still standing", async (t) => {
  const [white, grey] = GOLEMS;
  const f = await summon(t, white);
  // The grey one's door, within the white one's reach.
  f.player.moveTo(new h.core.Location(...grey[4], 0));
  h.ticks(f, 2);
  await click(f, grey[2], grey[3]);
  for (let i = 0; i < 5 && !golemsIn(f, grey[1]).length; i++) h.tick(f);
  const [first] = golemsIn(f, white[1]), [last] = golemsIn(f, grey[1]);
  assert.ok(first && last);
  last.setHitpoints(0);
  last.appendDeath();
  for (let i = 0; i < 12 && golemsIn(f, grey[1]).length; i++) h.tick(f);
  assert.deepEqual([golemsIn(f, white[1]).length, varbit(f, 14192), f.arrows], [1, 7, [white[1], grey[1], white[1]]]);
});

// --- The water channels ---

const BRONZE_PICKAXE = 1265, DRAGON_PICKAXE = 11920, SHORTBOW = 841, BRONZE_ARROW = 882;
const GOLEMS_BEATEN = 0b1110;
const WHIRR = "You hear the whirr of machinery.";
const heard = (f, text) => f.messages.find((m) => m.text === text)?.tick ?? null;
const animated = (f, id) => f.animations.filter((a) => a.id === id).map((a) => a.tick);
const sounded = (f, id) => f.sounds.filter((entry) => entry.id === id).map((entry) => entry.tick);
const xp = (f, skill) => f.player.getSkillManager().getSkills().getExperiences()[h.core.Skill[skill].getIndex()];
/** The tick the player reaches `tile` after a click, as Player.process counts it: it checks a walk's arrival after the tick's step, the harness before the next. */
async function arrive(f, tile, start) {
  await start();
  for (let i = 0; i < 10 && String(tileOf(f)) !== String(tile); i++) h.tick(f);
  assert.deepEqual(tileOf(f), tile);
  return f.tick + 1;
}
function level(f, skill, value, boosted = value) {
  f.player.getSkillManager().setMaxLevels(h.core.Skill[skill], value);
  f.player.getSkillManager().setCurrentLevel(h.core.Skill[skill], boosted, false);
}

test("the southern channel: the block comes out two ticks after arriving, the water a tick on, the machinery three more (3bcd4d93 t1090-1096)", async (t) => {
  const f = actor(t, { stage: 27, at: [3365, 9541, 0], attributes: { [BITS]: GOLEMS_BEATEN } });
  level(f, "THIEVING", 37);
  const before = xp(f, "THIEVING");
  const at = await arrive(f, [3365, 9539], () => click(f, 10399, [3365, 9538]));
  h.ticks(f, 8);
  assert.deepEqual([
    heard(f, "You use your Thieving skills to remove the block without triggering the spikes.") - at,
    animated(f, 832)[0] - at, sounded(f, 2581)[0] - at,
    heard(f, "The water flows into the hole.") - at, sounded(f, 1260)[0] - at, heard(f, WHIRR) - at,
  ], [2, 2, 2, 3, 3, 6]);
  assert.equal(varbit(f, 1450), 1);
  assert.equal(xp(f, "THIEVING") - before, 17.5);
  assert.deepEqual(tileOf(f), [3365, 9539], "the player stays in the room");
});

test("the eastern channel: the pick swings, and the rocks give way 5 to 7 ticks in (3bcd4d93 t1164-1174, 090b2699 t3496-3505, 3b14d17c t8231-8242)", async (t) => {
  for (const [roll, ticks] of [[0, 5], [0.5, 6], [0.99, 7]]) {
    const f = actor(t, { stage: 27, at: [3375, 9547, 0], items: [DRAGON_PICKAXE], attributes: { [BITS]: GOLEMS_BEATEN } });
    level(f, "MINING", 61);
    const before = xp(f, "MINING");
    const random = t.mock.method(Math, "random", () => roll);
    const at = await arrive(f, [3377, 9547], () => click(f, 10396, [3378, 9547]));
    h.ticks(f, 13);
    random.mock.restore();
    const swings = animated(f, 7139);
    assert.equal(swings[0] - at, 1);
    assert.equal(heard(f, "You swing your pick at the rock.") - at, 2);
    assert.deepEqual([
      heard(f, "You manage to clear the channel of rocks.") - swings[0], heard(f, "The water flows into the hole.") - swings[0],
      sounded(f, 1257)[0] - swings[0], sounded(f, 1260)[0] - swings[0], heard(f, WHIRR) - swings[0],
    ], [ticks, ticks, ticks, ticks, ticks + 3]);
    assert.equal(varbit(f, 1449), 1);
    assert.equal(xp(f, "MINING") - before, 17.5);
  }
});

test("the player is held from the spikes, or from the water, until the machinery, and clicks are dropped (busy: 3bcd4d93 t1092-1096, t1172-1174, t1257-1260)", async (t) => {
  const BUSY = 12393;
  const f = actor(t, { stage: 27, at: [3365, 9539, 0], attributes: { [BITS]: GOLEMS_BEATEN } });
  level(f, "THIEVING", 37);
  await click(f, 10399, [3365, 9538]);
  for (let i = 0; i < 5 && !varbit(f, BUSY); i++) h.tick(f);
  const held = f.tick;
  await f.connection.dispatch([{ type: "move", worldX: 3365, worldY: 9541, modifierFlags: 0, run: false }]);
  while (varbit(f, BUSY) && f.tick - held < 12) h.tick(f);
  assert.deepEqual([f.tick - held, heard(f, WHIRR) - held, tileOf(f)], [4, 4, [3365, 9539]]);
  await f.connection.dispatch([{ type: "move", worldX: 3365, worldY: 9541, modifierFlags: 0, run: false }]);
  h.ticks(f, 3);
  assert.deepEqual(tileOf(f), [3365, 9541], "free again");

  const g = actor(t, { stage: 27, at: [3377, 9547, 0], items: [BRONZE_PICKAXE], attributes: { [BITS]: GOLEMS_BEATEN } });
  level(g, "MINING", 37);
  await click(g, 10396, [3378, 9547]);
  while (heard(g, "The water flows into the hole.") === null && g.tick < 30) { assert.equal(varbit(g, BUSY), 0); h.tick(g); }
  assert.equal(varbit(g, BUSY), 0);
  h.tick(g);
  assert.equal(varbit(g, BUSY), 1);
  h.ticks(g, 2);
  assert.deepEqual([varbit(g, BUSY), heard(g, WHIRR)], [0, g.tick]);
});

const widget = (groupId, childId, extra = {}) => ({ type: "widget_action", groupId, childId, widgetId: (groupId << 16) | childId, slot: -1, itemId: -1, buttonNum: 1, opId: 1, ...extra });
const BRONZE_SWORD = 1277;
/** Every click a scene holds, each with what it would change. The player wears the mended robe and carries a sword in slot 0. */
const HELD_CLICKS = [
  ["emote", widget(216, 2, { slot: 0 }), (f) => animated(f, 855).length],
  ["run orb", { type: "varp_transmit", varpId: 173, value: 0 }, (f) => f.player.isRunningReturn()],
  ["take off", widget(387, 19), (f) => f.player.getEquipment().getItems()[h.core.Equipment.BODY_SLOT].getId()],
  ["wield", { type: "inventory_action", widgetId: 149 << 16, slot: 0, itemId: BRONZE_SWORD, option: "Wield" }, (f) => f.player.getEquipment().getItems()[h.core.Equipment.WEAPON_SLOT].getId()],
  ["drop", { type: "inventory_action", widgetId: 149 << 16, slot: 0, itemId: BRONZE_SWORD, option: "Drop" }, (f) => f.player.getInventory().getAmount(BRONZE_SWORD)],
  ["prayer", widget(541, 9), (f) => f.player.getPrayerActive().filter(Boolean).length],
  ["Varrock Teleport", () => { const spell = h.core.CacheDefinitions.getSpellByName("Varrock Teleport"); return { ...widget(spell.widgetId >>> 16, spell.widgetId & 0xffff), widgetId: spell.widgetId }; }, (f) => f.player.isTeleportingReturn()],
  ["Varrock tablet", { type: "inventory_action", widgetId: 149 << 16, slot: 1, itemId: 8007, option: "Break" }, (f) => f.player.getInventory().getAmount(8007)],
  ["walk", { type: "move", worldX: 3365, worldY: 9541, modifierFlags: 0, run: false }, (f) => String(tileOf(f))],
  ["Escape", { type: "interface_close" }, () => 0],
];
const send = (f, packet) => f.connection.dispatch([typeof packet === "function" ? packet() : packet]);
/** What an actor needs for each of those clicks to do something when nobody holds them. */
const RUNES = [556, 556, 556, 554, 563];
const HOLDABLE = [BRONZE_SWORD, 8007, ...RUNES];
function dressed(f) {
  wear(f);
  level(f, "MAGIC", 40);
  level(f, "PRAYER", 40);
  f.player.setRunEnergy(100);
  f.player.setRunning(true);
  return f;
}
test("the clicks a scene holds do something to a player nobody holds", async (t) => {
  for (const [name, packet, read] of HELD_CLICKS) {
    if (name === "Escape") continue;
    const f = dressed(actor(t, { stage: 27, at: [3365, 9539, 0], items: HOLDABLE, attributes: { [BITS]: GOLEMS_BEATEN } }));
    const before = read(f);
    await send(f, packet);
    let changed = read(f) !== before;
    for (let i = 0; i < 3 && !changed; i++) { h.tick(f); changed = read(f) !== before; }
    assert.ok(changed, name);
  }
});

test("held at a channel: no emote, run orb, worn item, prayer, drop, teleport, walk or Escape gets through (ours; live marks the player busy)", async (t) => {
  const starts = [
    async () => { const f = actor(t, { stage: 27, at: [3365, 9539, 0], items: HOLDABLE, attributes: { [BITS]: GOLEMS_BEATEN } }); level(f, "THIEVING", 37); await click(f, 10399, [3365, 9538]); return f; },
    async () => { const f = actor(t, { stage: 27, at: [3377, 9547, 0], items: [...HOLDABLE, BRONZE_PICKAXE], attributes: { [BITS]: GOLEMS_BEATEN } }); level(f, "MINING", 37); await click(f, 10396, [3378, 9547]); return f; },
    async () => { const f = archer(t); HOLDABLE.forEach((id) => f.player.getInventory().adds(id, 1)); await shoot(f); return f; },
  ];
  const busy = (f) => varbit(f, 12393);
  for (const [i, start] of starts.entries()) {
    // A click acts on the turn after it is sent, so one sent on the last held tick comes too late to be held.
    for (let wait = 0; wait < [3, 1, 2][i]; wait++) {
      for (const [name, packet, read] of HELD_CLICKS) {
        const label = `${name}, channel ${i}, tick ${wait}`;
        const f = dressed(await start());
        for (let n = 0; n < 20 && !busy(f); n++) h.tick(f);
        h.ticks(f, wait);
        const before = read(f), at = tileOf(f);
        await send(f, packet);
        h.tick(f);
        assert.deepEqual([read(f), busy(f)], [before, 1], label);
        h.ticks(f, 5);
        assert.ok(heard(f, WHIRR), label);
        assert.deepEqual([read(f), tileOf(f), busy(f), f.player.getMovementQueue().isMovementBlocked()], [before, at, 0, false], label);
      }
    }
  }
});

test("a teleport cast before the hold ends the work, on any tick, and keeps its own hold on the player", async (t) => {
  const cast = HELD_CLICKS.find(([name]) => name === "Varrock Teleport")[1];
  const tablet = HELD_CLICKS.find(([name]) => name === "Varrock tablet")[1];
  for (const packet of [cast, () => tablet]) {
    for (let wait = 0; wait <= 7; wait++) { // on the last the rocks have gone before the turn that casts it
      const f = dressed(actor(t, { stage: 27, at: [3377, 9547, 0], items: [...HOLDABLE, BRONZE_PICKAXE], attributes: { [BITS]: GOLEMS_BEATEN } }));
      level(f, "MINING", 37);
      const random = t.mock.method(Math, "random", () => 0.99);
      await click(f, 10396, [3378, 9547]);
      h.ticks(f, wait);
      await f.connection.dispatch([packet()]);
      for (let i = 0; i < 14; i++) {
        h.tick(f);
        if (f.player.isTeleportingReturn()) assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, `${wait}, ${i}`);
      }
      random.mock.restore();
      assert.ok(tileOf(f)[1] < 9000, `${wait}: ${tileOf(f)}`);
      assert.deepEqual([varbit(f, 1449), varbit(f, 12393), f.player.getMovementQueue().isMovementBlocked()], [wait === 7 ? 1 : 0, 0, false], `cast after ${wait}`);
    }
    // The same with an arrow in the air: it lands, and holds nobody. A cast a tick later comes as the water runs, and is held.
    for (let wait = 0; wait <= 4; wait++) {
      const f = dressed(archer(t));
      HOLDABLE.forEach((id) => f.player.getInventory().adds(id, 1));
      await shoot(f);
      h.ticks(f, wait);
      await f.connection.dispatch([packet()]);
      for (let i = 0; i < 14; i++) {
        h.tick(f);
        if (f.player.isTeleportingReturn()) assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, `arrow ${wait}, ${i}`);
      }
      assert.ok(tileOf(f)[1] < 9000, `arrow ${wait}: ${tileOf(f)}`);
      assert.deepEqual([varbit(f, 1451), varbit(f, 12393), f.player.getMovementQueue().isMovementBlocked()], [1, 0, false], `arrow ${wait}`);
    }
  }
});

test("a teleport, a death or a logout lets go of a held player at once, and no machinery is heard by the dying", async (t) => {
  for (const leave of ["teleport", "death", "logout"]) {
    for (const wait of [0, 1, 2, 3]) {
      const f = actor(t, { stage: 27, at: [3365, 9539, 0], attributes: { [BITS]: GOLEMS_BEATEN } });
      level(f, "THIEVING", 37);
      await click(f, 10399, [3365, 9538]);
      for (let i = 0; i < 5 && !varbit(f, 12393); i++) h.tick(f);
      h.ticks(f, wait);
      assert.equal(varbit(f, 12393), 1);
      if (leave === "teleport") f.player.moveTo(new h.core.Location(3424, 2926, 0));
      if (leave === "death") {
        die(f);
        for (let i = 0; i < DEATH_TICKS; i++) { assert.equal(varbit(f, 12393), 0, `after ${wait}, tick ${i}`); h.tick(f); }
        assert.equal(heard(f, WHIRR), null, `death after ${wait}`);
        assert.equal(varbit(f, 1450), wait === 0 ? 0 : 1, "a block still in place stays, water already running is won");
        assert.equal(f.player.isDyingReturn(), false);
      }
      if (leave === "logout") h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
      if (leave !== "death") h.tick(f);
      assert.deepEqual([varbit(f, 12393), f.player.getMovementQueue().isMovementBlocked()], [0, false], `${leave} after ${wait}`);
    }
  }
});

test("walking off, a teleport, a death or a logout leaves the rocks as they are", async (t) => {
  for (const leave of ["walk", "teleport", "death", "logout", "drop"]) {
    const f = actor(t, { stage: 27, at: [3377, 9547, 0], items: [BRONZE_PICKAXE], attributes: { [BITS]: GOLEMS_BEATEN } });
    level(f, "MINING", 37);
    await click(f, 10396, [3378, 9547]);
    h.ticks(f, 3);
    assert.ok(heard(f, "You swing your pick at the rock."));
    if (leave === "walk") await f.connection.dispatch([{ type: "move", worldX: 3376, worldY: 9547, modifierFlags: 0, run: false }]);
    if (leave === "teleport") f.player.moveTo(new h.core.Location(3424, 2930, 0));
    if (leave === "death") die(f);
    if (leave === "logout") h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    if (leave === "drop") f.player.getInventory().deleteNumber(BRONZE_PICKAXE, 1);
    h.ticks(f, 12);
    assert.equal(heard(f, "The water flows into the hole."), null, leave);
    assert.equal(f.player.getAttribute(BITS), GOLEMS_BEATEN);
  }
});

function target() {
  return [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === 4765);
}

async function shoot(f) {
  await f.connection.dispatch([{ type: "npc_option", index: target().getIndex(), clickType: 2 }]);
  for (let i = 0; i < 5 && !animated(f, 426).length; i++) h.tick(f);
  return animated(f, 426)[0] ?? null;
}

test("the northern target: shot across the channel, down six ticks on (3bcd4d93 t1251-1260, 090b2699 t3278-3287, 3b14d17c t8535-8544)", async (t) => {
  const f = actor(t, { stage: 27, at: [3372, 9556, 0], attributes: { [BITS]: GOLEMS_BEATEN } });
  h.spawn(f, 4765, [3379, 9556, 0]);
  level(f, "RANGED", 37);
  const { Equipment, Item } = h.core;
  f.player.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(SHORTBOW, 1));
  f.player.getEquipment().setItem(Equipment.AMMUNITION_SLOT, new Item(BRONZE_ARROW, 10));
  f.player.setWeapon(h.core.WeaponInterfaces.SHORTBOW);
  const before = xp(f, "RANGED"), hitpoints = xp(f, "HITPOINTS");
  const shot = await shoot(f);
  assert.equal(xp(f, "RANGED") - before, 4);
  assert.ok(Math.abs(xp(f, "HITPOINTS") - hitpoints - 4 / 3) < 0.1, String(xp(f, "HITPOINTS") - hitpoints));
  assert.equal(f.player.getEquipment().getItems()[Equipment.AMMUNITION_SLOT].getAmount(), 9);
  assert.equal(varbit(f, 1451), 0, "not before the arrow lands");
  await shoot(f); // another while it flies is not a second shot
  h.ticks(f, 10);
  assert.deepEqual([
    heard(f, "You manage to shoot down the target.") - shot, heard(f, "The water flows into the hole.") - shot,
    sounded(f, 1260)[0] - shot, heard(f, WHIRR) - shot,
  ], [6, 6, 6, 9]);
  assert.equal(varbit(f, 1451), 1);
  assert.equal(xp(f, "RANGED") - before, 21.5);
  assert.deepEqual(tileOf(f), [3372, 9556]);
});

function archer(t) {
  const { Equipment, Item } = h.core;
  const f = actor(t, { stage: 27, at: [3372, 9556, 0], attributes: { [BITS]: GOLEMS_BEATEN } });
  if (!target()) h.spawn(f, 4765, [3379, 9556, 0]);
  level(f, "RANGED", 37);
  arm(f);
  return f;
  function arm(actor) {
    actor.player.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(SHORTBOW, 1));
    actor.player.getEquipment().setItem(Equipment.AMMUNITION_SLOT, new Item(BRONZE_ARROW, 10));
    actor.player.setWeapon(h.core.WeaponInterfaces.SHORTBOW);
    f.arm = () => arm(f);
  }
}

/** A spell cast on the target by packet, from the player's spellbook. */
async function castAtTarget(f, name) {
  const { widgetId, itemId } = h.core.CacheDefinitions.getSpellByName(name);
  await f.connection.dispatch([{ type: "spell_on_npc", targetIndex: target().getIndex(), spellWidget: widgetId, spellChild: -1, spellItemId: itemId }]);
  f.connection.processTurnPackets();
}

test("a combat spell brings the target down too, with 37 Ranged and only if it can do damage (Wiki)", async (t) => {
  const { ItemIdentifiers: I } = h.core;
  const mage = (ranged) => {
    const f = actor(t, { stage: 27, at: [3372, 9556, 0], items: [], attributes: { [BITS]: GOLEMS_BEATEN } });
    f.player.getInventory().adds(I.AIR_RUNE, 10).adds(I.MIND_RUNE, 10).adds(I.WATER_RUNE, 10).adds(I.EARTH_RUNE, 10).adds(I.BODY_RUNE, 10);
    if (!target()) h.spawn(f, 4765, [3379, 9556, 0]);
    level(f, "RANGED", ranged);
    level(f, "MAGIC", 50);
    return f;
  };
  const minds = (f) => f.player.getInventory().getAmount(I.MIND_RUNE);

  const low = mage(36);
  await castAtTarget(low, "Wind Strike");
  h.ticks(low, 10);
  assert.deepEqual([minds(low), varbit(low, 1451)], [10, 0]);
  assert.ok(heard(low, "You need a Ranged level of at least 37 to clear this channel.") !== null);

  const f = mage(37), before = ["RANGED", "MAGIC", "HITPOINTS"].map((skill) => xp(f, skill));
  await castAtTarget(f, "Confuse");
  h.ticks(f, 10);
  assert.deepEqual([f.player.getInventory().getAmount(I.BODY_RUNE), varbit(f, 1451)], [10, 0], "a spell that does no damage");

  const cast = f.tick;
  await castAtTarget(f, "Wind Strike");
  await castAtTarget(f, "Wind Strike"); // another while it flies is not a second one
  assert.deepEqual([minds(f), varbit(f, 1451)], [9, 0]);
  h.ticks(f, 12);
  assert.equal(heard(f, "You manage to shoot down the target.") - cast, 6);
  assert.equal(varbit(f, 1451), 1);
  const gained = ["RANGED", "MAGIC", "HITPOINTS"].map((skill, i) => xp(f, skill) - before[i]);
  assert.deepEqual(gained.slice(0, 2), [17.5, 7.5]);
  assert.ok(Math.abs(gained[2] - 4 / 3) < 0.1, String(gained[2]));

  await castAtTarget(f, "Wind Strike");
  h.ticks(f, 3);
  assert.equal(minds(f), 9, "the channel is clear: nothing is spent");
});

test("a level-up from the spell's base experience does not stop the shot, and Crumble Undead does nothing (Wiki)", async (t) => {
  const { ItemIdentifiers: I, Skill, SkillManager } = h.core;
  const f = actor(t, { stage: 27, at: [3372, 9556, 0], items: [], attributes: { [BITS]: GOLEMS_BEATEN } });
  const pack = f.player.getInventory();
  pack.adds(I.AIR_RUNE, 10).adds(I.MIND_RUNE, 10).adds(I.EARTH_RUNE, 10).adds(I.CHAOS_RUNE, 10);
  if (!target()) h.spawn(f, 4765, [3379, 9556, 0]);
  level(f, "RANGED", 37);
  level(f, "MAGIC", 40);

  await castAtTarget(f, "Crumble Undead");
  h.ticks(f, 10);
  assert.ok(heard(f, "This spell only affects skeletons, zombies, ghosts and shades.") !== null);
  assert.deepEqual([pack.getAmount(I.CHAOS_RUNE), pack.getAmount(I.EARTH_RUNE), varbit(f, 1451)], [10, 10, 0]);

  // Three short of level 41: the 5.5 the cast itself pays brings the level.
  f.player.getSkillManager().setExperience(Skill.MAGIC, SkillManager.getExperienceForLevel(41) - 3);
  await castAtTarget(f, "Wind Strike");
  assert.deepEqual([pack.getAmount(I.MIND_RUNE), f.player.getSkillManager().getMaxLevel(Skill.MAGIC)], [9, 41]);
  h.ticks(f, 12);
  assert.ok(heard(f, "You manage to shoot down the target.") !== null);
  assert.equal(varbit(f, 1451), 1);
});

test("an arrow in flight: a teleport is not held where it lands", async (t) => {
  const f = archer(t);
  assert.ok(await shoot(f));
  h.ticks(f, 2);
  f.player.moveTo(new h.core.Location(3424, 2926, 0));
  for (let i = 0; i < 10; i++) {
    h.tick(f);
    assert.deepEqual([varbit(f, 12393), f.player.getMovementQueue().isMovementBlocked()], [0, false], `tick ${i}`);
  }
  assert.equal(varbit(f, 1451), 1);
});

test("an arrow in flight counts for nothing once its player dies, on any tick, and the target can be shot again", async (t) => {
  for (let wait = 0; wait <= 5; wait++) {
    const f = archer(t), before = xp(f, "RANGED");
    assert.ok(await shoot(f));
    h.ticks(f, wait);
    die(f);
    h.ticks(f, DEATH_TICKS + 4);
    assert.equal(f.player.isDyingReturn(), false);
    assert.deepEqual([varbit(f, 1451), f.player.getAttribute(BITS), xp(f, "RANGED") - before], [0, GOLEMS_BEATEN, 4], `tick ${wait}`);
    assert.deepEqual(["You manage to shoot down the target.", "The water flows into the hole.", WHIRR].map((text) => heard(f, text)), [null, null, null]);
    f.player.moveTo(new h.core.Location(3372, 9556, 0));
    f.arm();
    h.ticks(f, 2);
    f.animations.length = 0;
    assert.ok(await shoot(f));
    h.ticks(f, 10);
    assert.equal(varbit(f, 1451), 1, `shot again after tick ${wait}`);
  }
});

test("a player who dies as the water runs keeps the channel, and hears no machinery", async (t) => {
  const water = "The water flows into the hole.";
  const starts = [
    async () => { const f = actor(t, { stage: 27, at: [3365, 9539, 0], attributes: { [BITS]: GOLEMS_BEATEN } }); level(f, "THIEVING", 37); await click(f, 10399, [3365, 9538]); return f; },
    async () => { const f = actor(t, { stage: 27, at: [3377, 9547, 0], items: [BRONZE_PICKAXE], attributes: { [BITS]: GOLEMS_BEATEN } }); level(f, "MINING", 37); await click(f, 10396, [3378, 9547]); return f; },
    async () => { const f = archer(t); await shoot(f); return f; },
  ];
  for (const [i, start] of starts.entries()) {
    for (let wait = 0; wait <= 2; wait++) {
      const f = await start();
      for (let n = 0; n < 15 && heard(f, water) === null; n++) h.tick(f);
      h.ticks(f, wait);
      die(f);
      for (let n = 0; n < DEATH_TICKS; n++) { assert.equal(varbit(f, 12393), 0); h.tick(f); }
      assert.deepEqual([heard(f, WHIRR), varbit(f, [1450, 1449, 1451][i])], [null, 1], `channel ${i}, ${wait} ticks after the water`);
    }
  }
});

test("a channel takes level 37, boosts counted (Wiki)", async (t) => {
  const refused = /^You need a Thieving level of at least 37/;
  for (const [base, boosted, clears] of [[36, 36, false], [34, 37, true], [40, 36, false]]) {
    const f = actor(t, { stage: 27, at: [3365, 9539, 0], attributes: { [BITS]: GOLEMS_BEATEN } });
    level(f, "THIEVING", base, boosted);
    await click(f, 10399, [3365, 9538]);
    h.ticks(f, 6);
    assert.equal(varbit(f, 1450), clears ? 1 : 0, `${boosted}/${base}`);
    assert.equal(said(f).some((text) => refused.test(text)), !clears);
  }
});

test("a boost that runs out during the work stops it, held or not, with no water and no experience, and the channel can be worked again", async (t) => {
  // [the skill, its varbit, the start, the ticks in on which the boost runs out, those too late to matter]
  const works = [
    ["THIEVING", 1450, () => actor(t, { stage: 27, at: [3365, 9539, 0], attributes: { [BITS]: GOLEMS_BEATEN } }), (f) => click(f, 10399, [3365, 9538]), [0, 1, 2], 3],
    ["MINING", 1449, () => actor(t, { stage: 27, at: [3377, 9547, 0], items: [BRONZE_PICKAXE], attributes: { [BITS]: GOLEMS_BEATEN } }), (f) => click(f, 10396, [3378, 9547]), [1, 3, 5], null],
    ["RANGED", 1451, () => archer(t), shoot, [0, 3, 5], 6],
  ];
  // The Potions plugin's own decay, a minute after the last, on this tick.
  const runOut = (f) => { f.player.setAttribute("potions:drain-timer", 25); f.player.setAttribute("potions:boost-cycle", 1); h.PM.emitCustomEvent("stats:restore-timer-sent", { player: f.player }); h.PM.emitPlayerProcess({ player: f.player }); };
  for (const [skill, bit, actorFor, start, waits, late] of works) {
    const current = (f) => f.player.getSkillManager().getCurrentLevel(h.core.Skill[skill]);
    for (const wait of [...waits, ...(late === null ? [] : [late])]) {
      const f = actorFor(), label = `${skill}, out after ${wait}`, clears = wait === late;
      level(f, skill, 36, 37);
      await start(f);
      h.ticks(f, wait);
      const before = xp(f, skill), saidBefore = said(f).length;
      runOut(f);
      assert.equal(current(f), 36, label);
      h.ticks(f, 14);
      assert.deepEqual([varbit(f, bit), xp(f, skill) - before > 0, heard(f, WHIRR) !== null], clears ? [1, false, true] : [0, false, false], label);
      assert.equal(heard(f, "The water flows into the hole.") !== null, clears, label);
      assert.deepEqual([varbit(f, 12393) || 0, f.player.getMovementQueue().isMovementBlocked()], [0, false], label);
      const refusals = said(f).slice(saidBefore).filter((text) => /^You need a \w+ level of at least 37 to clear this channel\.$/.test(text));
      assert.equal(refusals.length, clears ? 0 : 1, `${label}: ${said(f)}`);
      if (clears) continue;
      if (skill === "MINING") assert.equal(f.animations.at(-1).id, h.core.Animation.DEFAULT_RESET_ANIMATION.getId(), label);
      // Boosted again, the same work goes through.
      level(f, skill, 36, 37);
      f.animations.length = 0;
      await start(f);
      h.ticks(f, 14);
      assert.deepEqual([varbit(f, bit), heard(f, WHIRR) !== null], [1, true], `${label}, again`);
      assert.ok(xp(f, skill) - before >= 17.5, `${label}, again`);
    }
  }
});

// --- The shrine, the robes, the key and the shoes ---

const NEEDLE = 1733, THREAD = 1734, TORN_TOP = 6788, TORN_BOTTOM = 6789, SHOES = 6790, SOLE = 6791, KNIFE = 946, STATUETTE = 6785;
const CUPBOARD = [3420, 2930];
const has = (f, id) => f.player.getInventory().getAmount(id);
/** The item boxes (objectbox, 193) the player was sent: [item, words]. */
const shownBox = (f) => {
  const current = f.player.getDialogueManager().getCurrent?.();
  return current?.constructor?.name === "ItemStatementDialogue" ? [current.itemId, current.getText()] : null;
};
/** The chat box is gone from the client: its slot (162:568) closed on the last tick, and no talk left behind it. */
const { encodeWidgetCloseSub } = require("../dist/net/protocol/ClientProtocol");
const CHAT_CLOSED = encodeWidgetCloseSub((162 << 16) | 568).toString("hex");
function watchChat(f) {
  const session = f.player.getSession(), send = session.sendClientPacket.bind(session);
  f.closes = [];
  session.sendClientPacket = (packet, ...rest) => { if (Buffer.from(packet).toString("hex") === CHAT_CLOSED) f.closes.push(f.tick); return send(packet, ...rest); };
}
function assertChatClosed(f, label) {
  assert.ok(f.closes.length > 0, `${label}: if_closesub 162:568 was sent`);
  assert.deepEqual([f.player.getPacketSender().getChatboxGroupId(), f.player.getDialogueManager().isActive()], [-1, false], label);
}
const useOn = (f, a, b) => f.connection.dispatch([{ type: "inventory_use_on", slot: f.player.getInventory().getSlotForItemId(a), itemId: a,
  target: { kind: "inventory", slot: f.player.getInventory().getSlotForItemId(b), itemId: b } }]);
/** Continues every box, listing each. */
async function boxes(f) {
  const seen = [];
  for (let i = 0; i < 6 && shownBox(f); i++) {
    seen.push(shownBox(f));
    await h.continueLine(f);
  }
  return seen;
}

test("the shrine cupboard opens, and gives the torn robes one box at a time (3bcd4d93 t878-889)", async (t) => {
  const f = actor(t, { stage: 20, at: [3422, 2930, 0] });
  const at = await arrive(f, [3421, 2930], () => click(f, 10384, CUPBOARD));
  h.ticks(f, 4);
  assert.deepEqual([animated(f, 536)[0] - at, sounded(f, 58)[0] - at], [2, 2]);
  assert.equal(locAt(CUPBOARD, 10), 10385);
  await click(f, 10385, CUPBOARD, 2);
  h.ticks(f, 3);
  assert.deepEqual(shownBox(f), [TORN_TOP, "You find a torn robe top."]);
  assert.deepEqual([has(f, TORN_TOP), has(f, TORN_BOTTOM)], [1, 0], "the bottoms come with their own box");
  await h.continueLine(f);
  assert.deepEqual(shownBox(f), [TORN_BOTTOM, "You find some torn robe bottoms."]);
  await h.continueLine(f);
  assert.deepEqual([has(f, TORN_TOP), has(f, TORN_BOTTOM), h.stage(f)], [1, 1, 20]);
  assert.equal(locAt(CUPBOARD, 10), 10385, "searching leaves it as it was, for the next player too");
  await click(f, 10385, CUPBOARD, 2);
  h.ticks(f, 3);
  assert.equal(shownBox(f), null);
  assert.equal(said(f).at(-1), "You search the cupboard but find nothing.");
});

test("a search gives only the pieces the player lacks (79a10e32 t3402), wherever they keep the others", async (t) => {
  const both = [[TORN_TOP, "You find a torn robe top."], [TORN_BOTTOM, "You find some torn robe bottoms."]];
  const open = async (f) => { await click(f, locAt(CUPBOARD, 10), CUPBOARD); h.ticks(f, 4); await click(f, 10385, CUPBOARD, 2); h.ticks(f, 3); };
  const search = async (f) => { if (locAt(CUPBOARD, 10) === 10385) { await click(f, 10385, CUPBOARD, 2); h.ticks(f, 3); } else await open(f); return boxes(f); };
  assert.deepEqual(await search(actor(t, { stage: 20, at: [3421, 2930, 0], items: [TORN_TOP] })), [both[1]]);
  assert.deepEqual(await search(actor(t, { stage: 20, at: [3421, 2930, 0], items: [ROBE_BOTTOM] })), [both[0]]);
  const worn = actor(t, { stage: 20, at: [3421, 2930, 0] });
  wear(worn);
  assert.deepEqual(await search(worn), []);
  const banked = actor(t, { stage: 20, at: [3421, 2930, 0] });
  banked.player.getBank(0).adds(ROBE_TOP, 1);
  assert.deepEqual(await search(banked), [both[1]]);
  assert.deepEqual(await search(actor(t, { stage: 0, at: [3421, 2930, 0] })), [], "not before the quest");
});

test("with room for one piece the other falls at the player's feet, and another search finds another (6c40d2b0 t1374-1392)", async (t) => {
  const f = actor(t, { stage: 20, at: [3421, 2930, 0], items: Array(27).fill(BUCKET) });
  if (locAt(CUPBOARD, 10) !== 10385) { await click(f, 10384, CUPBOARD); h.ticks(f, 4); }
  const fallen = () => ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((item) => item.getItem().getId() === TORN_BOTTOM && String([item.getPosition().getX(), item.getPosition().getY()]) === "3421,2930").length;
  await click(f, 10385, CUPBOARD, 2);
  h.ticks(f, 3);
  assert.deepEqual((await boxes(f)).map(([item]) => item), [TORN_TOP, TORN_BOTTOM]);
  assert.deepEqual([has(f, TORN_TOP), has(f, TORN_BOTTOM), fallen()], [1, 0, 1]);
  await click(f, 10385, CUPBOARD, 2);
  h.ticks(f, 3);
  assert.deepEqual((await boxes(f)).map(([item]) => item), [TORN_BOTTOM]);
  assert.equal(fallen(), 2);
});

test("the needle mends each robe: box, animation, sound and 4 Crafting experience, one reel for both (3bcd4d93 t900, t914)", async (t) => {
  for (const [torn, mended, sequence] of [[TORN_TOP, ROBE_TOP, 2913], [TORN_BOTTOM, ROBE_BOTTOM, 2914]]) {
    for (const swap of [false, true]) {
      const f = actor(t, { stage: 20, at: [3421, 2930, 0], items: [NEEDLE, THREAD, torn] });
      const before = xp(f, "CRAFTING");
      await useOn(f, swap ? torn : NEEDLE, swap ? NEEDLE : torn);
      h.tick(f);
      assert.deepEqual(shownBox(f), [mended, "You mend the robes."]);
      assert.deepEqual([has(f, torn), has(f, mended), has(f, THREAD)], [0, 1, 1]);
      assert.deepEqual([animated(f, sequence).length, sounded(f, 2591).length, xp(f, "CRAFTING") - before], [1, 1, 4]);
    }
  }
  const f = actor(t, { stage: 20, at: [3421, 2930, 0], items: [NEEDLE, TORN_TOP] });
  await useOn(f, NEEDLE, TORN_TOP);
  h.tick(f);
  assert.deepEqual([has(f, TORN_TOP), has(f, ROBE_TOP)], [1, 0], "not without thread");
});

const groundAt = (id) => h.core.World.getItems().filter((item) => item.getItem().getId() === id && !item.isPendingRemoval?.())
  .map((item) => [item.getPosition().getX(), item.getPosition().getY()].join());

test("one key on the shrine's table and one pair of shoes by the mayor's door, whatever the stage", (t) => {
  for (const stage of [0, 20, 40, 55, 60]) {
    const f = actor(t, { stage, at: [3432, 2925, 0] });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    h.ticks(f, 2);
    assert.deepEqual(groundAt(ANCESTRAL_KEY), ["3432,2928"], `stage ${stage}`);
    assert.deepEqual(groundAt(SHOES), ["3439,2913"], `stage ${stage}`);
  }
});

test("the key is telegrabbed at any stage, never taken by hand, and is back three ticks later (3bcd4d93 t934-937) (#5275)", async (t) => {
  const { CacheDefinitions, ItemIdentifiers, Location } = h.core;
  const spell = CacheDefinitions.getSpellByName("Telekinetic Grab");
  const table = () => ItemOnGroundManager.getGroundItem(null, ANCESTRAL_KEY, new Location(3432, 2928, 0), null);
  const pass = (f) => { h.tick(f); ItemOnGroundManager.process(); };
  for (const stage of [20, 25, 60]) {
    const f = actor(t, { stage, at: [3429, 2928, 0], items: [ItemIdentifiers.LAW_RUNE, ItemIdentifiers.AIR_RUNE] });
    level(f, "MAGIC", 33);
    await f.connection.dispatch([{ type: "ground_item_action", itemId: ANCESTRAL_KEY, x: 3432, y: 2928, option: "Take" }]);
    for (let i = 0; i < 6; i++) pass(f);
    assert.equal(has(f, ANCESTRAL_KEY), 0);
    f.player.moveTo(new Location(3429, 2928, 0));
    await f.connection.dispatch([{ type: "spell_on_ground", spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId, groundItemId: ANCESTRAL_KEY, x: 3432, y: 2928 }]);
    for (let i = 0; i < 12 && !has(f, ANCESTRAL_KEY); i++) pass(f);
    assert.equal(has(f, ANCESTRAL_KEY), 1, `stage ${stage}`);
    assert.equal(table(), null);
    let back = 0;
    while (!table() && back < 10) { pass(f); back++; }
    assert.equal(back, 3);
    assert.equal(h.stage(f), stage);
  }
});

test("the knife takes two soles from the shoes, in a box (3bcd4d93 t1611)", async (t) => {
  const f = actor(t, { stage: 40, at: [3431, 2915, 0], items: [KNIFE, SHOES] });
  await useOn(f, KNIFE, SHOES);
  h.tick(f);
  assert.deepEqual(shownBox(f), [SOLE, "You remove the soles from the shoes."]);
  assert.deepEqual([has(f, SHOES), has(f, SOLE)], [0, 2]);
});

test("the ballad and the statuette are handed over in boxes (3bcd4d93 t858, t1737)", async (t) => {
  const f = actor(t, { stage: 10, at: [3441, 2932, 0] });
  await h.talk(f, h.spawn(f, 4745, [3442, 2932, 0]));
  const picks = ["I am trying to find out the cause of this town's curse.", "River spirits, what are they?"];
  for (let i = 0; i < 20 && !shownBox(f); i++) h.shown(f).who === "menu" ? await h.choose(f, picks.shift()) : await h.continueLine(f);
  assert.deepEqual([shownBox(f), has(f, BALLAD), h.stage(f)], [[BALLAD, "Ghaslor hands you a scroll."], 1, 20]);

  const g = actor(t, { stage: 50, at: [3371, 9319, 0], items: [SOLE, SOLE], attributes: { [BITS]: ALL_BITS | (1 << 7) } });
  await h.talk(g, h.spawn(g, 4738, [3371, 9320, 0]));
  for (let i = 0; i < 6 && !shownBox(g); i++) await h.continueLine(g);
  assert.deepEqual([shownBox(g), has(g, SOLE), has(g, STATUETTE), h.stage(g)], [[STATUETTE, "You trade the sole for the statuette."], 1, 1, 55]);
});

const BUCKET = 1925;
const fallenAt = (f, id) => ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((item) => item.getItem().getId() === id
  && String([item.getPosition().getX(), item.getPosition().getY()]) === String(tileOf(f))).length;

test("Ghaslor's scroll falls at the feet of a player with no room; one who has it, in the bag, the bank or on the ground, gets neither another nor the box", async (t) => {
  const ask = async (f) => {
    watchChat(f);
    await h.talk(f, h.spawn(f, 4745, [3442, 2932, 0]));
    const picks = ["I am trying to find out the cause of this town's curse.", "River spirits, what are they?"], shown = [];
    for (let i = 0; i < 30 && h.shown(f); i++) {
      if (shownBox(f)) shown.push([...shownBox(f), h.stage(f), has(f, BALLAD), fallenAt(f, BALLAD)]);
      if (h.shown(f).who === "menu") await h.choose(f, picks.shift()); else await h.continueLine(f);
    }
    assertChatClosed(f, "Ghaslor");
    return shown;
  };
  const full = actor(t, { stage: 10, at: [3441, 2932, 0], items: Array(28).fill(BUCKET) });
  assert.deepEqual(await ask(full), [[BALLAD, "Ghaslor hands you a scroll.", 20, 0, 1]]);
  assert.deepEqual(await ask(full), [], "one lies at their feet");
  full.player.getInventory().deleteNumber(BUCKET, 2);
  assert.deepEqual(await ask(full), [], "with room too");
  assert.deepEqual([has(full, BALLAD), fallenAt(full, BALLAD)], [0, 1]);
  const banked = actor(t, { stage: 20, at: [3441, 2932, 0] });
  banked.player.getBank(0).adds(BALLAD, 1);
  assert.deepEqual(await ask(banked), []);
  assert.deepEqual([has(banked, BALLAD), banked.player.getBank(0).getAmount(BALLAD)], [0, 1]);
  assert.deepEqual(await ask(actor(t, { stage: 20, at: [3441, 2932, 0] })), [[BALLAD, "Ghaslor hands you a scroll.", 20, 1, 0]], "a lost one is given again");
  const carried = actor(t, { stage: 20, at: [3441, 2932, 0], items: [BALLAD] });
  assert.deepEqual(await ask(carried), []);
  assert.deepEqual([has(carried, BALLAD), fallenAt(carried, BALLAD)], [1, 0]);
});

test("a torn robe (6c40d2b0 t1379-1590), and Ghaslor's scroll as they do (ours), lies there for its owner alone, and is gone after 200 ticks", async (t) => {
  const { State } = require("../dist/game/entity/impl/grounditem/ItemOnGround");
  const search = async (f) => {
    if (locAt(CUPBOARD, 10) !== 10385) { await click(f, 10384, CUPBOARD); h.ticks(f, 4); }
    await click(f, 10385, CUPBOARD, 2);
    h.ticks(f, 3);
    await boxes(f);
  };
  const ask = async (f) => {
    await h.talk(f, h.spawn(f, 4745, [3442, 2932, 0]));
    const picks = ["I am trying to find out the cause of this town's curse.", "River spirits, what are they?"];
    for (let i = 0; i < 30 && h.shown(f); i++) if (h.shown(f).who === "menu") await h.choose(f, picks.shift()); else await h.continueLine(f);
  };
  for (const [start, options, ids] of [[search, { stage: 20, at: [3421, 2930, 0] }, [TORN_TOP, TORN_BOTTOM]], [ask, { stage: 10, at: [3441, 2932, 0] }, [BALLAD]]]) {
    const f = actor(t, { ...options, items: Array(28).fill(BUCKET) });
    await start(f);
    const lying = () => ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((item) => ids.includes(item.getItem().getId()));
    const drops = lying();
    assert.deepEqual(drops.map((item) => item.getItem().getId()), ids);
    for (const item of drops) assert.deepEqual([item.getOwner(), item.getgoesGlobal(), item.getDespawnDelay()], [f.player.getUsername(), false, 200]);
    const other = actor(t, { stage: 20, at: [...tileOf(f), 0] });
    for (let i = 1; i <= 200; i++) {
      ItemOnGroundManager.process();
      if (i === 199) assert.equal(lying().length, ids.length, "still there");
      for (const item of lying()) {
        assert.equal(item.getState(), State.SEEN_BY_PLAYER, `tick ${i}`);
        assert.equal(ItemOnGroundManager.getGroundItem(other.player.getUsername(), item.getItem().getId(), item.getPosition(), null), null);
      }
    }
    assert.deepEqual(lying(), []);
  }
});

test("the genie trades with a full pack, and not at all without the sole", async (t) => {
  const deal = { [BITS]: ALL_BITS | (1 << 7) };
  for (const stage of [50, 55]) {
    for (const sole of [true, false]) {
      const f = actor(t, { stage, at: [3371, 9319, 0], items: [SOLE, ...Array(27).fill(BUCKET)], attributes: deal });
      watchChat(f);
      await h.talk(f, h.spawn(f, 4738, [3371, 9320, 0]));
      let box = null;
      for (let i = 0; i < 12 && h.shown(f); i++) {
        box ??= shownBox(f);
        // The sole gone at the line before the trade.
        if (!sole && /here's the statuette then/.test(h.shown(f).text)) f.player.getInventory().deleteNumber(SOLE, 1);
        await h.continueLine(f);
      }
      const label = `stage ${stage}, ${sole ? "with" : "without"} the sole`;
      assert.deepEqual([box, has(f, SOLE), has(f, STATUETTE), fallenAt(f, STATUETTE), h.stage(f)],
        sole ? [[STATUETTE, "You trade the sole for the statuette."], 0, 1, 0, 55] : [null, 0, 0, 0, stage], label);
      assertChatClosed(f, label);
    }
  }
});

test("the boxes of the cupboard, the needle and the knife close as they are continued", async (t) => {
  const cases = [
    [{ stage: 20, at: [3421, 2930, 0], items: [NEEDLE, THREAD, TORN_TOP] }, (f) => useOn(f, NEEDLE, TORN_TOP), 1],
    [{ stage: 40, at: [3431, 2915, 0], items: [KNIFE, SHOES] }, (f) => useOn(f, KNIFE, SHOES), 1],
    [{ stage: 20, at: [3421, 2930, 0] }, async (f) => {
      if (locAt(CUPBOARD, 10) !== 10385) { await click(f, 10384, CUPBOARD); h.ticks(f, 4); }
      await click(f, 10385, CUPBOARD, 2);
      h.ticks(f, 3);
    }, 2],
  ];
  for (const [i, [options, start, count]] of cases.entries()) {
    const f = actor(t, options);
    watchChat(f);
    await start(f);
    h.tick(f);
    assert.equal((await boxes(f)).length, count);
    assertChatClosed(f, `case ${i}`);
  }
});

// --- The crevice ---

const ROPE = 954, LIT_CANDLE = 33;
const stood = (f) => f.said.map((line) => line.text);
const useRope = (f) => f.connection.dispatch([{ type: "inventory_use_on", slot: f.player.getInventory().getSlotForItemId(ROPE), itemId: ROPE,
  target: { kind: "loc", id: 10416, x: 3373, y: 2905 } }]);

test("the crevice: down on a carried rope, clicked or used, and up again with it (3bcd4d93 t1654-1659, t1770-1771)", async (t) => {
  for (const use of [false, true]) {
    const f = actor(t, { stage: 40, at: [3372, 2905, 0], items: [ROPE, LIT_CANDLE] });
    watchChat(f);
    await (use ? useRope(f) : click(f, 10416, [3373, 2905]));
    for (let i = 0; i < 4 && !h.shown(f); i++) h.tick(f);
    h.ticks(f, 8);
    assert.equal(h.shown(f).text, "You climb down the rope.");
    assert.deepEqual([tileOf(f)[1], has(f, ROPE)], [2905, 1], "nothing until the box is continued");
    f.closes.length = 0;
    await h.continueLine(f);
    assert.deepEqual([tileOf(f), has(f, ROPE)], [[3374, 9305], 0]);
    assertChatClosed(f, "landed"); // 3bcd4d93 t1659
    await click(f, 10434, [3373, 9305]);
    for (let i = 0; i < 8 && tileOf(f)[1] > 9000; i++) h.tick(f);
    assert.deepEqual([tileOf(f), has(f, ROPE), said(f).at(-1)], [[3375, 2904], 1, "You climb up the rope."]);
    assert.equal(animated(f, 828).length, 1);
    // The one rope: climbing up again without having come down on one gives none.
    f.player.moveTo(new h.core.Location(3373, 9306, 0));
    await click(f, 10434, [3373, 9305]);
    for (let i = 0; i < 8 && tileOf(f)[1] > 9000; i++) h.tick(f);
    assert.equal(has(f, ROPE), 1);
  }
});

test("the crevice without a rope is too steep, also after teleporting out and leaving the rope there (Wiki)", async (t) => {
  const f = actor(t, { stage: 40, at: [3372, 2905, 0], items: [ROPE, LIT_CANDLE] });
  await click(f, 10416, [3373, 2905]);
  h.ticks(f, 3);
  await h.continueLine(f);
  assert.equal(tileOf(f)[1], 9305);
  f.player.moveTo(new h.core.Location(3372, 2905, 0));
  h.tick(f);
  await click(f, 10416, [3373, 2905]);
  h.ticks(f, 8);
  assert.equal(stood(f).at(-1), "That looks too steep to safely climb down with just your bare hands.");
  assert.deepEqual(tileOf(f), [3372, 2905]);
  watchChat(f);
  await h.continueLine(f);
  assertChatClosed(f, "too steep");
});

test("a teleport while the box is up stays where it took the player, rope and all", async (t) => {
  const f = actor(t, { stage: 40, at: [3372, 2905, 0], items: [ROPE, LIT_CANDLE] });
  await click(f, 10416, [3373, 2905]);
  h.ticks(f, 3);
  f.player.moveTo(new h.core.Location(3424, 2926, 0));
  h.ticks(f, 8);
  assert.deepEqual([tileOf(f), has(f, ROPE), f.player.getMovementQueue().isMovementBlocked()], [[3424, 2926], 1, false]);
});

const dropRope = (f) => f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: f.player.getInventory().getSlotForItemId(ROPE), itemId: ROPE, option: "Drop" }]);

test("the rope gone, or the player moved or dead, with the box up: no descent, and the box closes", async (t) => {
  for (const leave of ["drop", "lost", "walk", "teleport", "death"]) {
    const f = actor(t, { stage: 40, at: [3372, 2905, 0], items: [ROPE, LIT_CANDLE] });
    await click(f, 10416, [3373, 2905]);
    h.ticks(f, 3);
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), 229);
    watchChat(f);
    if (leave === "drop") await dropRope(f);
    if (leave === "lost") f.player.getInventory().deleteNumber(ROPE, 1);
    if (leave === "walk") await f.connection.dispatch([{ type: "move", worldX: 3370, worldY: 2905, modifierFlags: 0, run: false }]);
    if (leave === "teleport") f.player.moveTo(new h.core.Location(3424, 2926, 0));
    if (leave === "death") die(f);
    h.tick(f);
    await h.continueLine(f);
    assertChatClosed(f, leave);
    h.ticks(f, 10);
    assert.ok(tileOf(f)[1] < 9000, `${leave}: ${tileOf(f)}`);
    assert.equal(f.player.getAttribute(BITS) || 0, 0);
  }
});

const yes = (f) => f.connection.dispatch([{ type: "widget_action", groupId: 570, childId: 17, widgetId: (570 << 16) | 17, slot: -1, itemId: -1, buttonNum: 1 }]);
async function warned(t) {
  const f = actor(t, { stage: 40, at: [3372, 2905, 0], items: [ROPE] });
  watchChat(f);
  await click(f, 10416, [3373, 2905]);
  h.ticks(f, 3);
  assert.equal(f.player.getInterfaceId(), 570, "screen 570");
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1);
  return f;
}

test("without a light the warning screen comes first, and Yes brings the rope's box (rsprox.net 3199 t10383-10386)", async (t) => {
  const f = await warned(t);
  assert.equal(varbit(f, 3867), 1);
  await yes(f);
  h.ticks(f, 2);
  assert.equal(h.shown(f)?.text, "You climb down the rope.");
  f.closes.length = 0;
  await h.continueLine(f);
  assert.deepEqual(tileOf(f), [3374, 9305]);
  assertChatClosed(f, "landed");
});

test("the rope gone, or the player moved or dead, with the warning screen up: Yes brings no box", async (t) => {
  for (const leave of ["lost", "teleport", "death"]) {
    const f = await warned(t);
    if (leave === "lost") f.player.getInventory().deleteNumber(ROPE, 1);
    if (leave === "teleport") f.player.moveTo(new h.core.Location(3424, 2926, 0));
    if (leave === "death") die(f);
    await yes(f);
    h.ticks(f, 2);
    assert.deepEqual([stood(f), f.player.getPacketSender().getChatboxGroupId(), f.player.getDialogueManager().isActive()], [[], -1, false], leave);
    h.ticks(f, 10);
    assert.ok(tileOf(f)[1] < 9000, `${leave}: ${tileOf(f)}`);
  }
});

test("a player who dies on the climb up stays below, and the rope with them", async (t) => {
  const f = actor(t, { stage: 40, at: [3373, 9306, 0], items: [LIT_CANDLE], attributes: { [BITS]: 1 << 8 } });
  await click(f, 10434, [3373, 9305]);
  for (let i = 0; i < 4 && !animated(f, 828).length; i++) h.tick(f);
  assert.equal(animated(f, 828).length, 1);
  die(f);
  h.ticks(f, DEATH_TICKS);
  assert.deepEqual([has(f, ROPE), f.player.getAttribute(BITS), said(f).includes("You climb up the rope.")], [0, 1 << 8, false]);
});

test("the genie's cavern is dark (Wiki, Light source): no light is no bar to going down, but the insects come", () => {
  const { darkAreaAt } = require("../plugins/world/Darkness.plugin.js");
  for (const tile of [[3374, 9305], [3371, 9312], [3371, 9320]]) assert.equal(darkAreaAt(new h.core.Location(...tile, 0))?.name, "Genie's cavern");
  assert.equal(darkAreaAt(new h.core.Location(3372, 2905, 0)), null);
});

test("the cavern darkens by the light carried (278: 3bcd4d93 t1659-1771; rsprox.net 3199 t10389 without one)", (t) => {
  for (const [items, level, minimap] of [[[LIT_CANDLE], 2, 0], [[], 3, 2]]) {
    const f = actor(t, { stage: 40, at: [3374, 9305, 0], items });
    h.ticks(f, 2);
    assert.deepEqual([varbit(f, 278), varbit(f, 6719) || 0], [level, minimap]);
    f.player.moveTo(new h.core.Location(3372, 2905, 0));
    h.ticks(f, 2);
    assert.deepEqual([varbit(f, 278), varbit(f, 6719) || 0], [0, 0]);
  }
});

// --- The rope down the root ---

test("a player who dies on the rope down the root is let go at once, on any tick, and never reaches the cave", async (t) => {
  for (let wait = 1; wait <= 12; wait++) {
    const f = actor(t, { stage: 20, at: [3371, 3129, 0], items: [ROPE] });
    const uses = ropeUses(t, f);
    await f.connection.dispatch([{ type: "inventory_use_on", slot: 0, itemId: ROPE, target: { kind: "loc", id: 6382, x: 3369, y: 3132 } }]);
    for (let i = 0; i < 6 && !uses.length; i++) h.tick(f);
    assert.equal(uses.length, 1, "the rope is used on the root");
    h.ticks(f, wait);
    if (tileOf(f)[1] > 9000) { assert.ok(wait >= 12, `landed after ${wait}`); continue; }
    const stage = h.stage(f);
    die(f);
    for (let i = 0; i < DEATH_TICKS + 6; i++) {
      assert.equal(varbit(f, 12393), 0, `busy ${i} ticks into a death after ${wait}`);
      h.tick(f);
      assert.ok(tileOf(f)[1] < 9000, `death after ${wait}: ${tileOf(f)}`);
    }
    assert.deepEqual([h.stage(f), f.player.getMovementQueue().isMovementBlocked(), f.player.getForceMovement()], [stage, false, null], `death after ${wait}`);
  }
});

/** Notes the tick on which each rope is really used on the root, as the server hands the use to the plugins. */
function ropeUses(t, f) {
  const uses = [];
  const { PluginManager: PM } = require("../dist/plugins/PluginManager");
  const emit = PM.emitItemOnObject;
  PM.emitItemOnObject = function (event) {
    if (event.player === f.player && event.itemId === ROPE && event.objectId === 6382) uses.push(f.tick);
    return emit.call(this, event);
  };
  t.after(() => { PM.emitItemOnObject = emit; });
  return uses;
}

/** The rope used on the root from `from`: that tick is tick 0. */
async function onTheRope(t, from = [3371, 3129], items = [ROPE]) {
  const f = dressed(actor(t, { stage: 20, at: [...from, 0], items }));
  f.cameras = [];
  const uses = ropeUses(t, f);
  const sender = f.player.getPacketSender(), move = sender.sendCameraMoveTo.bind(sender);
  sender.sendCameraMoveTo = (...args) => { f.cameras.push(f.tick); return move(...args); };
  await f.connection.dispatch([{ type: "inventory_use_on", slot: f.player.getInventory().getSlotForItemId(ROPE), itemId: ROPE, target: { kind: "loc", id: 6382, x: 3369, y: 3132 } }]);
  for (let i = 0; i < 6 && !uses.length; i++) h.tick(f);
  assert.equal(uses.length, 1, "the rope is used on the root");
  return f;
}
const free = (f) => [varbit(f, 12393), f.player.getMovementQueue().isMovementBlocked(), f.player.getForceMovement() ?? null];

test("on the rope down the root: no emote, run orb, worn item, prayer, drop, teleport, walk or Escape gets through (ours; live marks the player busy)", async (t) => {
  const clicks = [...HELD_CLICKS, ["drop the rope", { type: "inventory_action", widgetId: 149 << 16, slot: 2, itemId: ROPE, option: "Drop" }, (f) => has(f, ROPE)]];
  for (const from of [[3371, 3129], [3372, 3129]]) {
    for (let wait = 1; wait <= 11; wait++) {
      for (const [name, packet, read] of clicks) {
        if (name === "walk") continue; // below: the descent itself moves the player
        const f = await onTheRope(t, from, [BRONZE_SWORD, 8007, ROPE, ...RUNES]);
        h.ticks(f, wait);
        assert.equal(varbit(f, 12393), 1);
        const before = read(f), label = `${name}, tick ${wait}`;
        await send(f, packet);
        h.ticks(f, 13 - wait);
        assert.deepEqual([read(f), tileOf(f), h.stage(f), has(f, ROPE)], [before, [3349, 9536], 25, 1], label);
        assert.deepEqual(free(f), [0, false, null], label);
        assert.equal(f.cameras.length, 1, label);
      }
      const f = await onTheRope(t, from);
      h.ticks(f, wait);
      await send(f, { type: "move", worldX: 3374, worldY: 3128, modifierFlags: 0, run: false });
      h.ticks(f, 13 - wait);
      assert.deepEqual([tileOf(f), h.stage(f)], [[3349, 9536], 25], `walk, tick ${wait}`);
    }
  }
});

test("the rope dropped, or a teleport cast, on the tick it is used: no descent, no stage and no camera", async (t) => {
  const teleports = ["Varrock Teleport", "Varrock tablet"].map((name) => HELD_CLICKS.find((entry) => entry[0] === name)[1]);
  for (const from of [[3371, 3129], [3372, 3129]]) {
    for (const packet of [dropRope, ...teleports]) {
      const f = await onTheRope(t, from, [BRONZE_SWORD, 8007, ROPE, ...RUNES]);
      if (packet === dropRope) await dropRope(f); else await send(f, packet);
      for (let i = 0; i < 20; i++) {
        h.tick(f);
        if (f.player.isTeleportingReturn()) assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, "the teleport's own hold stays");
      }
      assert.deepEqual([f.cameras, h.stage(f), has(f, ROPE)], [[], 20, packet === dropRope ? 0 : 1]);
      assert.deepEqual(free(f), [0, false, null]);
      if (packet === dropRope) assert.ok(Math.abs(tileOf(f)[0] - 3371) <= 1 && tileOf(f)[1] === 3129, String(tileOf(f)));
      else assert.ok(Math.abs(tileOf(f)[1] - 3424) <= 3, String(tileOf(f)));
    }
  }
});

// --- Another chat during a timed step ---

/** Closes whatever is open and at once opens a line of somebody else's; whether it is still the one shown. */
function otherChat(f) {
  const { DialogueChainBuilder, StatementDialogue } = h.core, line = new StatementDialogue(0, "Another chat.");
  f.player.getPacketSender().sendInterfaceRemoval();
  f.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(line));
  return () => f.player.getDialogueManager().getCurrent() === line && f.player.getPacketSender().getChatboxGroupId() === 229;
}
const spikes = async (t) => { const f = actor(t, { stage: 27, at: [3365, 9539, 0], attributes: { [BITS]: GOLEMS_BEATEN } }); level(f, "THIEVING", 37); await click(f, 10399, [3365, 9538]); return f; };
const rocks = async (t) => { const f = actor(t, { stage: 27, at: [3377, 9547, 0], items: [BRONZE_PICKAXE], attributes: { [BITS]: GOLEMS_BEATEN } }); level(f, "MINING", 37); await click(f, 10396, [3378, 9547]); return f; };
const arrow = async (t) => { const f = archer(t); assert.ok(await shoot(f)); return f; };

test("another chat opened during a channel's work, its arrow or its hold, or on the rope down the root, ends the step and is left alone (ours)", async (t) => {
  // [the step, the ticks in on which the other chat opens]
  for (const [name, start, waits] of [["spikes", spikes, [1, 2, 3, 4, 5]], ["rocks", rocks, [1, 2, 3, 4]], ["arrow", arrow, [0, 1, 2, 3, 4, 5, 6, 7]],
    ["rope", (test) => onTheRope(test), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]], ["rope, after a step", (test) => onTheRope(test, [3372, 3129]), [0, 1, 2]]]) {
    for (const wait of waits) {
      const f = await start(t), label = `${name}, tick ${wait}`;
      h.ticks(f, wait);
      const before = [h.stage(f), f.player.getAttribute(BITS) || 0, has(f, ROPE)], messages = f.messages.length, climbing = tileOf(f)[1] === 3132;
      const at = climbing ? [3371, 3129] : tileOf(f); // nobody can walk off the climb's tile
      const shown = otherChat(f);
      for (let i = 0; i < 25; i++) { h.tick(f); assert.ok(shown(), `${label}: the other chat, ${i} ticks on`); }
      assert.deepEqual([h.stage(f), f.player.getAttribute(BITS) || 0, has(f, ROPE)], before, label);
      assert.deepEqual([tileOf(f), ...free(f)], [at, 0, false, null], label);
      assert.deepEqual(f.messages.slice(messages).map((m) => m.text).filter((text) => text !== "Another chat."), [], label);
    }
  }
});

/** Every kind of chat somebody else can open, over whatever is there; whether it is still shown. */
const OTHER_CHATS = {
  "a talk": otherChat,
  "a lone message (229)": (f) => {
    h.core.StatementDialogue.send(f.player, "Another chat.");
    const box = f.player.getPacketSender().getSubInterfaceAt((162 << 16) | 568);
    return () => box.groupId === 229 && f.player.getPacketSender().getSubInterfaceAt((162 << 16) | 568) === box;
  },
  "a menu (219)": (f) => {
    assert.equal(h.MultiChatboxPrompt.showPrompt("test", f.player, "Another chat?", ["Yes.", () => {}, "No.", () => {}]), true);
    return () => f.player.getPacketSender().getChatboxGroupId() === 219;
  },
  "an item box (193)": (f) => {
    const { DialogueChainBuilder, ItemStatementDialogue } = h.core, box = new ItemStatementDialogue(0, BUCKET, "Another chat.");
    f.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(box));
    return () => f.player.getDialogueManager().getCurrent() === box;
  },
};
const LEVEL_UP = 233, SHOWS_UNLOCKS = 4371;
/** `skill` one experience short of `level`. */
function shortOf(f, skill, level) {
  const { SkillManager } = require("../dist/game/content/skill/SkillManager");
  f.player.getSkillManager().setExperience(h.core.Skill[skill], SkillManager.getExperienceForLevel(level) - 1);
}
const chatGroup = (f) => f.player.getPacketSender().getChatboxGroupId();
const continueLevel = (f) => f.connection.dispatch([{ type: "dialogue_continue", widgetId: (LEVEL_UP << 16) | 3, childIndex: -1 }]);

test("no step begins behind a chat opened on the way to it, of any kind, and none by another box in its place", async (t) => {
  const useRoot = (f) => f.connection.dispatch([{ type: "inventory_use_on", slot: 0, itemId: ROPE, target: { kind: "loc", id: 6382, x: 3369, y: 3132 } }]);
  const walks = [
    ["spikes", { stage: 27, at: [3365, 9542, 0], attributes: { [BITS]: GOLEMS_BEATEN } }, (f) => { level(f, "THIEVING", 37); return click(f, 10399, [3365, 9538]); }],
    ["rocks", { stage: 27, at: [3374, 9547, 0], items: [BRONZE_PICKAXE], attributes: { [BITS]: GOLEMS_BEATEN } }, (f) => { level(f, "MINING", 37); return click(f, 10396, [3378, 9547]); }],
    ["rope", { stage: 20, at: [3380, 3123, 0], items: [ROPE] }, useRoot],
  ];
  for (const [name, options, start] of walks) {
    for (const [kind, open] of Object.entries(OTHER_CHATS)) {
      for (const replaced of [false, true]) {
        const f = actor(t, options), label = `${name}, ${kind}${replaced ? ", then a lone message" : ""}`;
        await start(f);
        h.tick(f);
        let shown = open(f);
        for (let i = 0; i < 35; i++) {
          if (replaced && i === 5) { f.player.getPacketSender().sendInterfaceRemoval(); shown = OTHER_CHATS["a lone message (229)"](f); }
          h.tick(f);
          assert.ok(shown(), `${label}, tick ${i}`);
        }
        assert.deepEqual([h.stage(f), f.player.getAttribute(BITS) || 0, tileOf(f)[1] > 9000], [options.stage, options.attributes?.[BITS] ?? 0, name !== "rope"], label);
        assert.deepEqual(free(f), [0, false, null], label);
        assert.deepEqual(said(f).filter((text) => !/Another chat|music/.test(text)), [], label);
      }
    }
  }
});

test("each kind of other chat ends a step under way", async (t) => {
  for (const [name, start] of Object.entries({ spikes, rocks, arrow, rope: (test) => onTheRope(test) })) {
    for (const [kind, open] of Object.entries(OTHER_CHATS)) {
      const f = await start(t), label = `${name}, ${kind}`;
      h.ticks(f, 1);
      const before = [h.stage(f), f.player.getAttribute(BITS) || 0, tileOf(f)], shown = open(f);
      for (let i = 0; i < 25; i++) { h.tick(f); assert.ok(shown(), label); }
      assert.deepEqual([h.stage(f), f.player.getAttribute(BITS) || 0, tileOf(f)], before, label);
      assert.deepEqual(free(f), [0, false, null], label);
    }
  }
});

test("a chat opened and gone again while the arrow flies has ended it too", async (t) => {
  const f = await arrow(t);
  h.tick(f);
  otherChat(f);
  h.ticks(f, 2);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 12);
  assert.equal(varbit(f, 1451), 0);
});

test("the level a step's own experience brings, its pop-up and the box of what it unlocks, stops nothing", async (t) => {
  for (const [start, skill, reached, bit] of [[spikes, "THIEVING", 38, 1450], [rocks, "MINING", 41, 1449], [archer, "RANGED", 40, 1451]]) {
    // Continued on every tick it can be, one or more after the pop-up opens.
    for (let wait = 0; wait <= (skill === "RANGED" ? 8 : 2); wait++) {
      const f = await start(t), label = `${skill}, continued after ${wait}`;
      f.player.getPacketSender().sendVarbit(SHOWS_UNLOCKS, 1);
      level(f, skill, reached - 1);
      shortOf(f, skill, reached);
      if (skill === "RANGED") assert.ok(await shoot(f));
      for (let i = 0; i < 12 && chatGroup(f) !== LEVEL_UP; i++) h.tick(f);
      assert.equal(chatGroup(f), LEVEL_UP, `${label}: the pop-up`);
      h.ticks(f, wait);
      await continueLevel(f);
      h.tick(f);
      assert.ok([193, 11, 229].includes(chatGroup(f)), `${label}: the box, ${chatGroup(f)}`);
      h.ticks(f, 14);
      assert.equal(varbit(f, bit), 1, label);
      assert.ok(heard(f, WHIRR), label);
      assert.deepEqual(free(f), [0, false, null], label);
    }
  }
});

test("another chat in place of that pop-up, or of its box, ends the step all the same", async (t) => {
  for (const [kind, open] of Object.entries(OTHER_CHATS)) {
    for (const continued of [false, true]) {
      const label = `${kind}, over the ${continued ? "box" : "pop-up"}`;
      // The shot's level comes with its arrow in the air, the water's with the player held.
      const f = archer(t);
      f.player.getPacketSender().sendVarbit(SHOWS_UNLOCKS, 1);
      level(f, "RANGED", 39);
      shortOf(f, "RANGED", 40);
      assert.ok(await shoot(f));
      assert.equal(chatGroup(f), LEVEL_UP);
      if (continued) await continueLevel(f);
      h.tick(f);
      const shown = open(f);
      for (let i = 0; i < 25; i++) { h.tick(f); assert.ok(shown(), label); }
      assert.deepEqual([varbit(f, 1451), ...free(f), heard(f, WHIRR)], [0, 0, false, null, null], label);

      const g = await spikes(t);
      g.player.getPacketSender().sendVarbit(SHOWS_UNLOCKS, 1);
      shortOf(g, "THIEVING", 38);
      for (let i = 0; i < 8 && chatGroup(g) !== LEVEL_UP; i++) h.tick(g);
      if (continued) { await continueLevel(g); h.tick(g); }
      const still = open(g);
      h.tick(g);
      assert.deepEqual(free(g), [0, false, null], label);
      for (let i = 0; i < 25; i++) { h.tick(g); assert.ok(still(), label); }
      assert.deepEqual([varbit(g, 1450), heard(g, WHIRR)], [1, null], label);
    }
  }
});

test("a level from elsewhere is another chat: it ends the spikes and the rope down the root", async (t) => {
  for (const [name, start] of Object.entries({ spikes, rope: (test) => onTheRope(test) })) {
    const f = await start(t);
    shortOf(f, "PRAYER", 43);
    h.tick(f);
    f.player.getSkillManager().addExperiences(h.core.Skill.PRAYER, 5);
    assert.equal(chatGroup(f), LEVEL_UP);
    const before = [h.stage(f), f.player.getAttribute(BITS) || 0, tileOf(f)];
    h.ticks(f, 25);
    assert.deepEqual([h.stage(f), f.player.getAttribute(BITS) || 0, tileOf(f)], before, name);
    assert.deepEqual(free(f), [0, false, null], name);
  }
});

const ROOT_USE = { type: "inventory_use_on", slot: 0, itemId: ROPE, target: { kind: "loc", id: 6382, x: 3369, y: 3132 } };

test("a level the spikes brought is over with them: neither that skill's next level nor a combat level carries the rope down the root on", async (t) => {
  for (const kind of ["Thieving", "combat"]) {
    for (const wait of [1, 3, 5]) { // before the lasso, and after it
      const f = await spikes(t), label = `${kind}, tick ${wait}`;
      shortOf(f, "THIEVING", 38);
      for (let i = 0; i < 12 && heard(f, WHIRR) === null; i++) h.tick(f);
      assert.equal(chatGroup(f), LEVEL_UP, label);
      f.player.getPacketSender().sendInterfaceRemoval();
      f.player.getInventory().adds(ROPE, 1);
      f.player.moveTo(new h.core.Location(3371, 3129, 0));
      h.quest().setStage(f.player, 20);
      h.tick(f);
      if (kind === "combat") {
        for (const skill of ["ATTACK", "STRENGTH", "DEFENCE", "HITPOINTS"]) level(f, skill, 40);
        h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() }); // the combat level it counts from
      }
      await f.connection.dispatch([ROOT_USE]);
      h.ticks(f, wait);
      if (kind === "Thieving") {
        shortOf(f, "THIEVING", 39);
        f.player.getSkillManager().addExperiences(h.core.Skill.THIEVING, 5);
      } else {
        const { SkillManager } = require("../dist/game/content/skill/SkillManager");
        f.player.getSkillManager().addExperiences(h.core.Skill.ATTACK, SkillManager.getExperienceForLevel(44));
        assert.equal(chatGroup(f), LEVEL_UP, label);
        await continueLevel(f); // the combat level's own pop-up
      }
      h.tick(f);
      assert.equal(chatGroup(f), LEVEL_UP, label);
      h.ticks(f, 25);
      assert.deepEqual([h.stage(f), tileOf(f), chatGroup(f)], [20, [3371, 3129], LEVEL_UP], label);
      assert.deepEqual(free(f), [0, false, null], label);
    }
  }
});

test("within one shot, another Ranged level after the shot's own pop-up is closed ends the arrow and the hold", async (t) => {
  for (const wait of [1, 3, 6, 7]) { // in the air, and as the water runs
    const f = archer(t);
    level(f, "RANGED", 39);
    shortOf(f, "RANGED", 40);
    assert.ok(await shoot(f));
    assert.equal(chatGroup(f), LEVEL_UP);
    f.player.getPacketSender().sendInterfaceRemoval();
    h.ticks(f, wait);
    const cleared = varbit(f, 1451);
    shortOf(f, "RANGED", 41);
    f.player.getSkillManager().addExperiences(h.core.Skill.RANGED, 5);
    assert.equal(chatGroup(f), LEVEL_UP);
    h.ticks(f, 20);
    assert.deepEqual([varbit(f, 1451), heard(f, WHIRR), chatGroup(f), ...free(f)], [cleared, null, LEVEL_UP, 0, false, null], `tick ${wait}`);
  }
});

test("a level from elsewhere behind the work's own pop-up ends the work once that one is continued", async (t) => {
  const f = archer(t);
  level(f, "RANGED", 39);
  shortOf(f, "RANGED", 40);
  shortOf(f, "PRAYER", 43);
  assert.ok(await shoot(f));
  f.player.getSkillManager().addExperiences(h.core.Skill.PRAYER, 5);
  h.tick(f);
  await continueLevel(f);
  h.ticks(f, 20);
  assert.deepEqual([varbit(f, 1451), heard(f, WHIRR), chatGroup(f)], [0, null, LEVEL_UP]);
});

test("a combat level that comes with the work's own stops nothing", async (t) => {
  const f = archer(t);
  for (const skill of ["ATTACK", "STRENGTH", "DEFENCE"]) level(f, skill, 1);
  // The Ranged level that brings a combat level with it.
  let from = 39;
  const combat = (value) => { level(f, "RANGED", value); return f.player.getSkillManager().getCombatLevel(); };
  while (combat(from) === combat(from + 1)) from++;
  level(f, "RANGED", from);
  shortOf(f, "RANGED", from + 1);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.ok(await shoot(f));
  h.tick(f);
  await continueLevel(f);
  h.tick(f);
  assert.equal(chatGroup(f), LEVEL_UP, "the combat level's pop-up");
  h.ticks(f, 14);
  assert.deepEqual([varbit(f, 1451), heard(f, WHIRR) !== null], [1, true]);
});

test("a gameframe redrawn while the box of what the level unlocks is up stops nothing, and redraws the box", async (t) => {
  for (const wait of [1, 3, 5, 6]) {
    const f = archer(t);
    f.player.getPacketSender().sendVarbit(SHOWS_UNLOCKS, 1);
    level(f, "RANGED", 39);
    shortOf(f, "RANGED", 40);
    assert.ok(await shoot(f));
    await continueLevel(f);
    h.ticks(f, wait);
    const slot = () => f.player.getPacketSender().getSubInterfaceAt((162 << 16) | 568), group = chatGroup(f), mount = slot();
    assert.notEqual(group, LEVEL_UP);
    f.player.getDialogueManager().refreshCurrent();
    assert.equal(chatGroup(f), group);
    assert.notEqual(slot(), mount, "sent again");
    h.ticks(f, 14);
    assert.deepEqual([varbit(f, 1451), heard(f, WHIRR) !== null], [1, true], `tick ${wait}`);
  }
});

test("every box of a level-up of many levels is the work's own", async (t) => {
  const { SkillManager } = require("../dist/game/content/skill/SkillManager");
  const f = await spikes(t);
  f.player.getPacketSender().sendVarbit(SHOWS_UNLOCKS, 1);
  // As on a world of high rates: the water takes a player boosted to 37 from 1 to 20.
  level(f, "THIEVING", 1, 37);
  const skills = f.player.getSkillManager(), give = skills.addExperiences.bind(skills);
  skills.addExperiences = (skill, amount, ...rest) => give(skill, skill === h.core.Skill.THIEVING ? SkillManager.getExperienceForLevel(20) : amount, ...rest);
  for (let i = 0; i < 8 && chatGroup(f) !== LEVEL_UP; i++) h.tick(f);
  await continueLevel(f);
  h.tick(f);
  const first = f.player.getDialogueManager().getCurrent();
  assert.ok(first);
  await h.continueLine(f);
  const second = f.player.getDialogueManager().getCurrent();
  assert.ok(second && second !== first, "the second box");
  assert.equal(heard(f, WHIRR), null);
  h.ticks(f, 4);
  assert.equal(f.player.getDialogueManager().getCurrent(), second);
  assert.ok(heard(f, WHIRR));
});

test("the pick stops swinging as the rocks are given up", async (t) => {
  const RESET = h.core.Animation.DEFAULT_RESET_ANIMATION.getId(), away = (f) => f.connection.dispatch([{ type: "move", worldX: 3376, worldY: 9547, modifierFlags: 0, run: false }]);
  for (const [name, stop] of Object.entries({ "another chat": otherChat, "a walk": away, "a move": (f) => f.player.moveTo(new h.core.Location(3424, 2930, 0)) })) {
    const f = await rocks(t);
    h.ticks(f, 3);
    assert.ok(animated(f, 625).length > 0);
    const from = f.animations.length;
    await stop(f);
    h.ticks(f, 3);
    assert.deepEqual(f.animations.slice(from).map((a) => a.id), [RESET], name);
  }
});

test("one who logged out on the rope's climb is put back where the rope was thrown; nobody near it is moved", (t) => {
  for (const [at, to] of [[[3371, 3132], [3371, 3129]], [[3371, 3131], null], [[3371, 3130], null], [[3372, 3130], null], [[3371, 3129], null]]) {
    const f = actor(t, { stage: 20, at: [...at, 0] });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    h.ticks(f, 3);
    assert.deepEqual(tileOf(f), to ?? at, String(at));
  }
});

// --- The end ---

test("the statuette on its plinth completes the quest: the scroll, its jingle and what is taken (3bcd4d93 t1816, 090b2699 t3997, 3b14d17c t9014, 79a10e32 t4491)", async (t) => {
  const f = actor(t, { stage: 55, at: [3425, 2930, 0], items: [STATUETTE, SOLE, BALLAD, ANCESTRAL_KEY], attributes: { [BITS]: ALL_BITS } });
  f.player.getBank(0).adds(STATUETTE, 1);
  const before = Object.fromEntries(["PRAYER", "THIEVING", "MAGIC"].map((skill) => [skill, xp(f, skill)]));
  const jingles = [], positions = [], sender = f.player.getPacketSender();
  for (const [name, list] of [["sendJingle", jingles], ["sendInterfacePosition", positions]]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { list.push(args); return send(...args); };
  }
  await f.connection.dispatch([{ type: "inventory_use_on", slot: 0, itemId: STATUETTE, target: { kind: "loc", id: 10389, x: 3426, y: 2930 } }]);
  for (let i = 0; i < 6 && h.stage(f) !== 60; i++) h.tick(f);
  h.ticks(f, 2);
  assert.equal(h.stage(f), 60);
  const SCROLL = 153;
  const line = (child) => f.calls.filter((call) => call.name === "sendString" && call.args[1] === ((SCROLL << 16) | child)).at(-1)?.args[0];
  assert.equal(line(4), "You have completed Spirits of the Elid!");
  assert.deepEqual([9, 10, 11, 12, 13, 14, 15].map(line), ["2 Quest Points", "8,000 Prayer XP", "1,000 Thieving XP", "1,000 Magic XP", "Access to Nardah's Shrine", "", ""]);
  const model = f.calls.find((call) => call.name === "sendItemOnInterfaces" && call.args[0] === ((SCROLL << 16) | 5));
  assert.deepEqual(model.args.slice(1), [STATUETTE, 400]);
  assert.deepEqual(positions, [[(SCROLL << 16) | 5, 78, 128]]);
  assert.deepEqual(jingles[0], [152, 6325]);
  assert.equal(jingles.filter(([id]) => id === 152).length, 1);
  assert.deepEqual([STATUETTE, SOLE, BALLAD, ANCESTRAL_KEY].map((id) => has(f, id)), [0, 0, 0, 1]);
  assert.equal(f.player.getBank(0).getAmount(STATUETTE), 0);
  assert.deepEqual(Object.keys(before).map((skill) => xp(f, skill) - before[skill]), [8000, 1000, 1000]);
});

// --- Talks that follow the Wiki ---

/** Plays a talk with `npcId`, answering its menus with `picks`; every line shown. */
async function talk(f, npcId, picks = [], until = null) {
  const [x, y] = tileOf(f);
  await h.talk(f, h.spawn(f, npcId, [x, y + 1, 0]));
  const seen = [];
  for (let i = 0; i < 40 && h.shown(f); i++) {
    const line = h.shown(f);
    if (until?.test(line.text)) break;
    if (line.who === "menu") {
      if (!picks.length) break;
      await h.choose(f, picks.shift());
      continue;
    }
    seen.push(line.text);
    await h.continueLine(f);
  }
  return seen;
}
const AWUSAH = 4756, SHIRATTI = 4760;

test("the quest starts at any level: its four skills are not needed to start (Wiki)", async (t) => {
  const f = actor(t, { stage: 0, at: [3439, 2911, 0] });
  await talk(f, AWUSAH, ["I am an adventurer in search of quests.", "Any idea how you got this curse?", "Yes."]);
  assert.equal(h.stage(f), 10);
  assert.ok(said(f).some((text) => /^You've started a new quest/.test(text)), JSON.stringify(said(f)));
});

test("a player who has lost the statuette is told so by Awusah and Shiratti (Wiki transcript)", async (t) => {
  for (const [npc, withIt, without] of [[AWUSAH, /^Yes I finally got it/, /^Well I did, but I lost it again\.$/], [SHIRATTI, /^I have got the statuette\.$/, /^Well I found the statuette, but I lost it again\.$/]]) {
    for (const [items, words] of [[[STATUETTE], withIt], [[], without]]) {
      const f = actor(t, { stage: 55, at: [3439, 2911, 0], items });
      const lines = await talk(f, npc);
      assert.ok(lines.some((line) => words.test(line)), JSON.stringify(lines));
    }
  }
});

// [what, the actor, how it starts, menu picks, the line or menu it stops at, the last pick there if a menu, stage]
const VARROCK = [3213, 3424];
const DEAL = "Ok I agree to the deal.";
const MOVES = [
  ["the start", { stage: 0 }, 4756, ["I am an adventurer in search of quests.", "Any idea how you got this curse?"], null, "Yes.", 10],
  ["Ghaslor's ballad", { stage: 10 }, 4745, ["I am trying to find out the cause of this town's curse.", "River spirits, what are they?"], BALLAD, null, 20],
  ["the spirits", { stage: 30 }, 4741, ["I come as an emissary from the people of Nardah.", "Is there anything they can do to get their fountain working again?"], /^them turned away from her/, null, 35],
  ["Awusah's crevice", { stage: 35 }, 4756, [], /^Where did you throw the statuette/, null, 40],
  ["the genie's deal", { stage: 40 }, 4738, ["I'm after a statue that was thrown down here.", "Maybe I can make a deal for it?"], null, DEAL, 50],
  ["the genie's trade", { stage: 50, items: [SOLE], attributes: { [BITS]: ALL_BITS | (1 << 7) } }, 4738, [], /here's the statuette then/, null, 55],
  ["the genie's second trade", { stage: 55, items: [SOLE], attributes: { [BITS]: ALL_BITS | (1 << 7) } }, 4738, [], /here's the statuette then/, null, 55],
  ["the cupboard's second box", { stage: 20, at: [3421, 2930, 0] }, null, [], TORN_BOTTOM, null, 20],
];
const QUEST_ITEMS = [BALLAD, TORN_BOTTOM, STATUETTE, SOLE];
const owned = (f) => QUEST_ITEMS.map((id) => has(f, id) + ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((item) => item.getItem().getId() === id).length);

/** Plays a talk up to the click that moves the quest; that click. */
async function toTheChange(t, [, options, npcId, picks, until, last]) {
  const f = actor(t, { at: [3439, 2911, 0], ...options });
  watchChat(f);
  if (npcId === null) {
    if (locAt(CUPBOARD, 10) !== 10385) { await click(f, 10384, CUPBOARD); h.ticks(f, 4); }
    await click(f, 10385, CUPBOARD, 2);
    h.ticks(f, 3);
    assert.deepEqual(shownBox(f)?.[0], TORN_TOP);
    return { f, change: () => h.continueLine(f) };
  }
  const [x, y] = tileOf(f), left = [...picks];
  await h.talk(f, h.spawn(f, npcId, [x, y + 1, 0]));
  for (let i = 0; i < 60 && h.shown(f); i++) {
    const line = h.shown(f);
    if (line.who === "menu") {
      if (!left.length) return { f, change: () => h.choose(f, last) };
      await h.choose(f, left.shift());
      continue;
    }
    if (until instanceof RegExp && until.test(line.text)) return { f, change: () => h.continueLine(f) };
    if (until === BALLAD && /scroll|ballad/i.test(line.text) && !left.length) return { f, change: () => h.continueLine(f) };
    await h.continueLine(f);
  }
  assert.fail("the talk ended first");
}

for (const move of MOVES) {
  const [name, options, , , , , to] = move;
  test(`a talk its player was moved away from, or died in, changes nothing: ${name}`, async (t) => {
    const from = options.stage;
    for (const leave of ["stay", "moved", "died"]) {
      const { f, change } = await toTheChange(t, move);
      const before = owned(f), bits = f.player.getAttribute(BITS) || 0;
      assert.equal(h.stage(f), from, "not before");
      if (leave === "moved") { f.player.moveTo(new h.core.Location(...VARROCK, 0)); h.tick(f); }
      // Continued to its end, whichever line the change is on; after the blow the click is still sent, box or no box.
      if (leave === "died") {
        const sent = change().catch(() => {}); // a menu the death has closed offers nothing to choose
        die(f); // before the turn that takes the click
        await sent;
        h.ticks(f, DEATH_TICKS);
        assert.deepEqual([h.stage(f), f.player.getAttribute(BITS) || 0], [from, bits], leave);
        assert.deepEqual([BALLAD, STATUETTE, TORN_BOTTOM].map((id) => has(f, id)), [0, 0, 0], leave);
        continue;
      }
      await change();
      for (let i = 0; i < 40 && h.shown(f) && h.shown(f).who !== "menu"; i++) await h.continueLine(f);
      if (leave === "stay") {
        assert.equal(h.stage(f), to);
        assert.notDeepEqual([h.stage(f), owned(f)], [from, before], "stays: it does move on");
        continue;
      }
      assert.deepEqual([h.stage(f), owned(f), f.player.getAttribute(BITS) || 0], [from, before, bits], leave);
      assertChatClosed(f, `${name}, ${leave}`);
    }
  });
}

// Every other talk of the quest, with nothing to give: [what, the actor, how it starts (an NPC, or a click), the picks to its last menu]
const DEAL_MENU = ["I'm after a statue that was thrown down here.", "Maybe I can make a deal for it?"];
const LISTENING = [
  ["Awusah, before", { stage: 0 }, AWUSAH, ["I am an adventurer in search of quests."]],
  ["Awusah, asked again", { stage: 10 }, AWUSAH, []],
  ["Awusah, after the crevice", { stage: 40 }, AWUSAH, []],
  ["Awusah, with the statuette", { stage: 55, items: [STATUETTE] }, AWUSAH, []],
  ["Awusah, without it", { stage: 55 }, AWUSAH, []],
  ["Awusah after the quest", { stage: 60 }, AWUSAH, []],
  ["Ghaslor", { stage: 20, items: [BALLAD] }, 4745, []],
  ["Ghaslor, after the spirits", { stage: 35 }, 4745, []],
  ["Shiratti", { stage: 10 }, SHIRATTI, []],
  ["Shiratti, of the statuette", { stage: 35 }, SHIRATTI, []],
  ["Shiratti, without it", { stage: 55 }, SHIRATTI, []],
  ["Shiratti after the quest", { stage: 60 }, SHIRATTI, []],
  ["the spirits", { stage: 30 }, 4741, []],
  ["the spirits, asked", { stage: 30 }, 4741, ["I come as an emissary from the people of Nardah."]],
  ["the spirits, again", { stage: 35 }, 4741, []],
  ["a spirit after the quest", { stage: 60 }, 4740, []],
  ["the genie", { stage: 40 }, 4738, []],
  ["the genie's deal", { stage: 40 }, 4738, DEAL_MENU],
  ["the genie, waiting for a sole", { stage: 50, attributes: { [BITS]: 1 << 7 } }, 4738, []],
  ["the genie, no sole to trade again", { stage: 55, attributes: { [BITS]: 1 << 7 } }, 4738, []],
  ["the genie before the quest", { stage: 0 }, 4738, []],
  ...[["Ali the Carter", 4746], ["Rokuh", 4761], ["Nkuku", 4748], ["Garai", 4749], ["Usi", 4747], ["Habibah", 4750], ["Meskhenet", 4751], ["Zahra", 4752]]
    .map(([name, id]) => [name, { stage: 10 }, id, []]),
  ["Habibah, after the spirits", { stage: 35 }, 4750, []],
  ["the mayor's shoes, cut", { stage: 40, at: [3431, 2915, 0], items: [KNIFE, SHOES] }, (f) => useOn(f, KNIFE, SHOES), []],
  ["the ancestral lock", { stage: 25, at: [3353, 9543, 0], items: [ANCESTRAL_KEY] }, (f) => click(f, 10427, [3353, 9544]), []],
];

/** Starts a talk and goes on for `steps` clicks: whether it is still open. */
async function listen(t, [, options, start, picks], steps) {
  const f = actor(t, { at: [3439, 2911, 0], ...options });
  watchChat(f);
  if (typeof start === "number") await h.talk(f, h.spawn(f, start, [tileOf(f)[0], tileOf(f)[1] + 1, 0]));
  else await start(f);
  for (let i = 0; i < 8 && !h.shown(f); i++) h.tick(f);
  assert.ok(h.shown(f), "it starts");
  const left = [...picks];
  for (let i = 0; i < steps && h.shown(f); i++) {
    if (h.shown(f).who !== "menu") await h.continueLine(f);
    else if (left.length) await h.choose(f, left.shift());
    else return { f, last: true };
  }
  return { f, last: !h.shown(f) || (h.shown(f).who === "menu" && !left.length) };
}

for (const place of LISTENING) {
  test(`left at any line, menu or option, a talk opens and changes nothing more: ${place[0]}`, async (t) => {
    let checked = 0;
    for (let steps = 0, last = false; !last; steps++) {
      assert.ok(steps < 40);
      const seen = await listen(t, place, steps);
      last = seen.last;
      if (!h.shown(seen.f)) break;
      const options = h.shown(seen.f).who === "menu" ? h.MultiChatboxPrompt.getPending(seen.f.player).options : [null];
      for (const option of options) {
        const { f } = await listen(t, place, steps);
        f.player.moveTo(new h.core.Location(...VARROCK, 0));
        h.tick(f);
        const label = `${steps}: ${option ?? h.shown(f).text}`, lines = f.said.length;
        const before = [h.stage(f), owned(f), f.player.getAttribute(BITS) || 0, varbit(f, 1445)];
        f.closes.length = 0;
        await (option === null ? h.continueLine(f) : h.choose(f, option));
        assert.equal(h.shown(f), null, label);
        assertChatClosed(f, label);
        assert.deepEqual([h.stage(f), owned(f), f.player.getAttribute(BITS) || 0, varbit(f, 1445)], before, label);
        assert.equal(f.said.length, lines, label);
        checked++;
      }
    }
    assert.ok(checked > 0);
  });
}

test("Shiratti's words set his varbit for one who stays (1445)", async (t) => {
  const f = actor(t, { stage: 10, at: [3439, 2911, 0] });
  await talk(f, SHIRATTI, ["Good day to you."]);
  assert.deepEqual([varbit(f, 1445), f.player.getAttribute(BITS)], [1, 1]);
});

test("a statuette in the bank is not lost: Awusah, Shiratti and the genie know of it; a dropped one is, and the genie trades for a second (Wiki, the drop trick)", async (t) => {
  const deal = { [BITS]: ALL_BITS | (1 << 7) }, lost = /lost (it again|my statuette)/;
  for (const place of ["bank", "ground"]) {
    const start = () => {
      const f = actor(t, { stage: 55, at: [3439, 2911, 0], items: place === "bank" ? [SOLE] : [SOLE, STATUETTE], attributes: deal });
      if (place === "bank") f.player.getBank(0).adds(STATUETTE, 1);
      return f;
    };
    for (const npc of [AWUSAH, SHIRATTI, 4738]) {
      const f = start();
      if (place === "ground") {
        await f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: f.player.getInventory().getSlotForItemId(STATUETTE), itemId: STATUETTE, option: "Drop" }]);
        h.tick(f);
        assert.deepEqual([has(f, STATUETTE), fallenAt(f, STATUETTE)], [0, 1]);
      }
      const lines = await talk(f, npc);
      assert.ok(lines.length > 0);
      assert.equal(lines.some((line) => lost.test(line)), place === "ground", `${npc}, ${place}: ${JSON.stringify(lines)}`);
      const traded = npc === 4738 && place === "ground";
      assert.deepEqual([has(f, SOLE), has(f, STATUETTE), h.stage(f)], traded ? [0, 1, 55] : [1, 0, 55], `${npc}, ${place}`);
    }
  }
});

test("the talks move the quest on at the line live does, and one broken off before it does not (3bcd4d93 t1370, t1588)", async (t) => {
  const emissary = ["I come as an emissary from the people of Nardah.", "Is there anything they can do to get their fountain working again?"];
  for (const [npc, picks, from, to, line, earlier] of [
    [4741, emissary, 30, 35, /^Well that's all very interesting/, /^them turned away from her/],
    [AWUSAH, [], 35, 40, /strange deep crevice in the desert/, /^Where did you throw the statuette/],
  ]) {
    const f = actor(t, { stage: from, at: [3439, 2911, 0] });
    await talk(f, npc, [...picks], earlier);
    assert.match(h.shown(f).text, earlier);
    assert.equal(h.stage(f), from);
    const lines = await (async () => { await h.continueLine(f); return h.shown(f).text; })();
    assert.match(lines, line);
    assert.equal(h.stage(f), to);
  }
});
