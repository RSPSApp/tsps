// From server/ after `yarn build`: node --test tests/spirits-elid-capture.test.cjs
//
// Spirits of the Elid as public recordings on normal worlds play it (rsprox.com, revision 243, December 2026;
// docs/quests/spirits-of-the-elid/README.md): 3bcd4d934dca449cb8999543ee016750, 090b26996c5d49af911eafc5632da7ea and
// 3b14d17c959d451686c0a768c7e28eab. Real packets, every plugin, the cache map and the server's boot order.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
require("./helpers/clean-hook-log.cjs");

const ANCESTRAL_KEY = 6792, BALLAD = 6793, ROBE_TOP = 6786, ROBE_BOTTOM = 6787;
const INVISWALL = 38848;
const BITS = "quest.spirits_of_the_elid.bits";
const ALL_BITS = 0b1111111;

before(async () => {
  h.key = "spirits_of_the_elid";
  // These ticks land stars; none may reach the world's own save.
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
  await h.setup([[3354, 9558], [3347, 9533], [3371, 9311], [3424, 2930], [3371, 3129], [3374, 2905]], { definitions: true });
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
    const f = actor(t, { stage: 27, at: [...from, 0], items: [ANCESTRAL_KEY, BALLAD], attributes: { [BITS]: ALL_BITS } });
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
