// Run after `yarn build`: node --test tests/akd-judge-of-yama-fight.test.cjs
//
// A Kingdom Divided's Judge of Yama against two RSProx recordings (rev 243; fight A ticks 2818-3162, fight B ticks
// 3936-4181): the pier, his turns, the waves of fire, who they burn, and every way out of the fight. Real Player,
// PlayerSession and ClientConnection, the real plugins, cache and map; clicks are packets and every tick is
// World.process, so his turn, the player's steps and the hits run in the engine's own order. No client ran.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const JUDGE = 10938, WAVE = 10939, HERBERT = 10933, PORTAL = 42442, BLOCKER = 26209;
const PORTAL_TILE = [1823, 3684], DOCKS = [1822, 3686, 0], AFTER_KILL = [1634, 3684, 0];
const ROWS = [5918, 5919, 5920, 5921];
const HUD_HP = 6099, HUD_BASE = 6100, HUD_BOSS = 12401;
const LAST_LINE = "Now, in the name of Yama, let us begin.";
const GRAVE = "gravestones:grave";

before(async () => {
  h.key = "a_kingdom_divided";
  await h.setup([[1823, 3684], [1823, 3712], [1634, 3684], [3222, 3218], [3213, 3424], [1620, 5900], [1660, 5920], [1700, 5920], [1620, 5960], [1660, 5960], [1700, 5960]]);
  // His animations, sounds and death timing come from the definitions the server loads at boot.
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
});
after(() => h.teardown());

/** Everything random at its middle: the gap is row 5920, a fire deals 18 and a burn 2. */
const steady = (t) => t.mock.method(Math, "random", () => 0.5);

function actor(t, stage = 18, at = DOCKS) {
  const f = h.actor(t, { at, stage, done: [] });
  for (const skill of h.core.Skill.values()) f.player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  f.judgeAnimations = [];
  return f;
}

/** The pier's copy; a first death ends in Death's Office, an instance too. */
const area = (f) => (f.player.getArea()?.getName?.() === "judge-of-yama scene" ? f.player.getArea() : null);
const tileOf = (f, mobile = f.player) => {
  const at = area(f) ? area(f).toSource(mobile.getLocation()) : mobile.getLocation();
  return [at.getX(), at.getY()];
};
const real = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const npcs = (f, id) => [...h.core.World.getNpcs()].filter((n) => n?.getId?.() === id && n.getOwner?.() === f.player && n.isRegistered());
const judge = (f) => npcs(f, JUDGE)[0] ?? null;
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const hp = (f) => f.player.getHitpoints();
const sounds = (f, id) => f.calls.filter((c) => c.name === "sendSoundEffect" && c.args[0] === id).map((c) => c.tick);

/** A click: the packet waits for the player's turn, which the test connection takes at once. */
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

const answer = (f, option) => send(f, { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: option });

/** In through the portal by its real click and answer, then the tick the fight starts on is 0. */
async function enter(t, f) {
  for (let i = 0; i < 10 && f.player.busy(); i++) process_(f);
  await send(f, { type: "object_option", id: PORTAL, x: PORTAL_TILE[0], y: PORTAL_TILE[1], clickType: 1 });
  for (let i = 0; i < 12 && !h.MultiChatboxPrompt.getPending(f.player); i++) process_(f);
  assert.deepEqual(h.MultiChatboxPrompt.getPending(f.player), { title: "Are you sure you want to enter the portal?", options: ["Yes.", "No."] });
  assert.equal(judge(f), null, "it asks first");
  await answer(f, 1);
  // A second click on the portal, answered in the dark, doesn't start a second fight.
  h.PM.emitObjectInteraction({ player: f.player, objectId: PORTAL, clickType: 1, location: { x: 1823, y: 3684, z: 0 }, handled: false });
  await answer(f, 1);
  process_(f, 2);
  assert.equal(judge(f), null);
  process_(f);
  assert.ok(judge(f), "Yes opens the fight, 3 ticks on");
  assert.deepEqual(tileOf(f), [1676, 5920]);
  // Held there in the dark for 2 ticks, without the bar; the ticks below count from when the player can act.
  assert.equal(varbit(f, HUD_BOSS), 0);
  process_(f, 2);
  const j = judge(f);
  const animate = j.performAnimation.bind(j);
  t.mock.method(j, "performAnimation", (animation) => { f.judgeAnimations.push([f.tick - f.start, animation.getId()]); return animate(animation); });
  f.start = f.tick;
  return j;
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
/** Ticks until `done()`, at most `limit`; how many it took. */
function until(f, done, limit, what) {
  for (let i = 0; i <= limit; i++) {
    if (done()) return i;
    process_(f);
  }
  assert.fail(`${what} within ${limit} ticks`);
}
function gone(f, what) {
  assert.equal(area(f), null, `${what}: out of the copy`);
  assert.deepEqual([...npcs(f, JUDGE), ...npcs(f, WAVE)], [], `${what}: he and his fires are gone`);
}

test("his last line, once continued, starts the fight on the pier", async (t) => {
  const f = actor(t, 12, [1822, 3690, 0]);
  const herbert = h.spawn(f, HERBERT, [1822, 3691, 0]);
  await h.talk(f, herbert);
  for (let i = 0; i < 200 && h.shown(f)?.text !== LAST_LINE; i++) {
    const line = h.shown(f);
    if (line?.who === "menu") await h.choose(f, line.text.split("|").find((o) => /councillor/i.test(o)) ?? line.text.split("|")[0]);
    else if (line) await h.continueLine(f);
    else h.tick(f);
  }
  assert.equal(h.shown(f)?.text, LAST_LINE);
  assert.equal(h.stage(f), 18);
  process_(f, 5);
  assert.equal(judge(f), null, "he waits for the line to be continued (recorded: 3 ticks unread)");
  await h.continueLine(f);
  const took = until(f, () => judge(f), 3, "the fight");
  assert.ok(took <= 2);
  assert.deepEqual(tileOf(f), [1676, 5920]);
  assert.deepEqual([varbit(f, HUD_HP), varbit(f, HUD_BASE), varbit(f, HUD_BOSS)], [260, 260, 1], "the bar is up at once");
  assert.equal(sounds(f, 198).length, 1, "the throw's own sound");
  const seen = f.tick;
  until(f, () => npcs(f, WAVE).length === 3, 4, "his first wave");
  assert.equal(f.tick - seen, 2);
  assert.deepEqual(f.messages.filter((m) => m.type === undefined && /Judge of Yama/.test(m.text)), [], "no line live does not have");
});

test("the pier as recorded: him, the locs under him, the boss bar and the arrival", async (t) => {
  steady(t);
  const f = actor(t);
  const j = await enter(t, f);
  assert.deepEqual(tileOf(f), [1676, 5920]);
  assert.deepEqual(tileOf(f, j), [1658, 5918]);
  const blockers = area(f).entities.filter((e) => e?.getId?.() === BLOCKER && !e.isNpc?.()).map((e) => tileOf(f, e).join());
  assert.equal(new Set(blockers).size, 16);
  assert.equal(sounds(f, 198).length, 0, "no throw by the portal");
  assert.equal(j.getInteractingMobile(), f.player, "turned to the player");
  await walk(f, 1676, 5919);
  process_(f);
  assert.deepEqual(tileOf(f), [1676, 5919], "free to walk");
  assert.equal(varbit(f, HUD_BOSS), 0);
  process_(f);
  assert.deepEqual([varbit(f, HUD_HP), varbit(f, HUD_BASE), varbit(f, HUD_BOSS)], [260, 260, 1], "the bar comes with the first wave");
  assert.equal(area(f).isMulti(f.player), true);
  // The pier's edges hold: a click past its south edge stays on it.
  await walk(f, 1676, 5916);
  process_(f, 4);
  assert.ok(ROWS.includes(tileOf(f)[1]));
});

test("a wave every 6 ticks from the second: three fires on four rows, a tile a tick from 1663 to 1688", async (t) => {
  steady(t);
  const f = actor(t);
  await enter(t, f);
  stand(f, 1689, 5920); // past their end, in the gap's row
  process_(f, 2);
  const first = npcs(f, WAVE);
  assert.deepEqual(first.map((n) => tileOf(f, n)).sort(), [[1663, 5918], [1663, 5919], [1663, 5921]]);
  for (let i = 1; i <= 25; i++) {
    process_(f);
    assert.deepEqual(first.map((n) => tileOf(f, n)[0]), Array(3).fill(1663 + i), `${i} ticks on`);
  }
  process_(f);
  assert.ok(first.every((n) => n.isRegistered() && tileOf(f, n)[0] === 1688), "their end plays at 1688");
  process_(f);
  assert.ok(first.every((n) => !n.isRegistered()));
  assert.deepEqual(f.judgeAnimations.filter(([, id]) => id === 69).map(([at]) => at), [2, 8, 14, 20, 26]);
  assert.equal(hp(f), 99, "nothing in the gap's row");
});

test("the row left out is any of the four", async (t) => {
  const f = actor(t);
  await enter(t, f);
  stand(f, 1689, 5920);
  const gaps = new Set();
  for (let wave = 0; wave < 80 && gaps.size < 4; wave++) {
    process_(f, wave === 0 ? 2 : 6);
    const rows = npcs(f, WAVE).map((n) => tileOf(f, n)).filter(([x]) => x === 1663).map(([, y]) => y);
    assert.equal(rows.length, 3);
    gaps.add(ROWS.find((row) => !rows.includes(row)));
    f.player.setHitpoints(99);
  }
  assert.deepEqual([...gaps].sort(), ROWS);
});

test("a fire that reaches the player hits the tick after, through Protect from Melee, and burns for five more", async (t) => {
  steady(t);
  const f = actor(t);
  await enter(t, f);
  stand(f, 1670, 5919);
  pray(f, "PROTECT_FROM_MELEE");
  process_(f, 9); // cast on 2, on the player's tile at 9
  assert.equal(hp(f), 99);
  const seen = [];
  for (let i = 0; i < 7; i++) {
    const was = hp(f);
    process_(f);
    if (i === 0) stand(f, 1689, 5920); // clear of the next wave
    seen.push(was - hp(f));
  }
  assert.deepEqual(seen, [18, 2, 2, 2, 2, 2, 0]);
  assert.equal(sounds(f, 5020).length, 1);
  assert.equal(sounds(f, 4827).length, 5);
});

test("a fire's damage is 16 to 20 and a burn's 1 or 2", async (t) => {
  for (const [roll, hit, burn] of [[0, 16, 1], [0.999, 20, 2]]) {
    const f = actor(t);
    await enter(t, f);
    const mock = t.mock.method(Math, "random", () => roll);
    stand(f, 1670, 5919);
    process_(f, 9);
    const was = hp(f);
    process_(f);
    stand(f, 1689, 5920);
    assert.equal(was - hp(f), hit);
    process_(f);
    assert.equal(was - hit - hp(f), burn);
    mock.mock.restore();
  }
});

test("running through the wall on a fire's row burns; through the gap it does not", async (t) => {
  steady(t);
  for (const [row, hits] of [[5919, 1], [5920, 0]]) {
    const f = actor(t);
    await enter(t, f);
    stand(f, 1675, row);
    process_(f, 5);
    stand(f, 1669, row);
    process_(f, 1); // the fires stand on 1667
    await walk(f, 1665, row, true);
    process_(f, 1); // player 1669 -> 1667, fires 1667 -> 1668: past each other
    assert.deepEqual(tileOf(f), [1667, row]);
    process_(f, 1);
    assert.equal(sounds(f, 5020).length, hits, `row ${row}`);
  }
});

test("beside him he swings every 4 ticks, and Protect from Melee stops it; away again, he casts", async (t) => {
  steady(t);
  const f = actor(t);
  await enter(t, f);
  stand(f, 1662, 5920);
  pray(f, "PROTECT_FROM_MELEE");
  process_(f, 15);
  assert.deepEqual(f.judgeAnimations, [[2, 9043], [6, 9043], [10, 9043], [14, 9043]]);
  assert.equal(sounds(f, 5018).length, 4);
  assert.equal(hp(f), 99);
  assert.equal(npcs(f, WAVE).length, 0);
  await walk(f, 1664, 5920);
  process_(f, 4);
  assert.deepEqual(f.judgeAnimations.at(-1), [18, 69]);
});

test("he prays Protect from Missiles and Magic at once: only melee hurts him", async (t) => {
  const f = actor(t);
  const j = await enter(t, f);
  const { CombatFactory, CombatMethod, CombatType, PendingHit, PrayerHandler } = h.core;
  assert.equal(PrayerHandler.isActivated(j, PrayerHandler.PROTECT_FROM_MISSILES), true);
  assert.equal(PrayerHandler.isActivated(j, PrayerHandler.PROTECT_FROM_MAGIC), true);
  /** A 10 hit of `type` from the player, queued and played until it lands; the damage dealt. */
  const dealt = (type) => {
    const method = new (class extends CombatMethod { type() { return type; } hits() { return []; } })();
    j.setHitpoints(200);
    CombatFactory.addPendingHit(new PendingHit(f.player, j, method, { delay: 1, damage: 10, rollAccuracy: false }));
    process_(f, 3);
    return 200 - j.getHitpoints();
  };
  assert.equal(dealt(CombatType.RANGED), 0, "ranged blocked");
  assert.equal(dealt(CombatType.MAGIC), 0, "magic blocked");
  assert.equal(dealt(CombatType.MELEE), 10, "melee lands");
});

test("killed: the boss bar empties, the fires go and the quest moves on outside the copy", async (t) => {
  const calm = steady(t);
  const f = actor(t);
  const j = await enter(t, f);
  f.player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(4151, 1));
  stand(f, 1662, 5920);
  pray(f, "PROTECT_FROM_MELEE");
  j.setHitpoints(1);
  await send(f, { type: "npc_option", index: j.getIndex(), clickType: 1 });
  calm.mock.restore();
  for (let i = 0; i < 300 && j.getHitpoints() > 0; i++) process_(f);
  assert.equal(j.getHitpoints(), 0, "a real melee attack reaches him over the locs");
  const killed = f.tick - f.start;
  assert.equal(varbit(f, HUD_HP), 0);
  assert.ok(sounds(f, 4997).length > 0, "his own hurt sound");
  until(f, () => h.stage(f) === 24, 8, "stage 24");
  assert.equal(f.judgeAnimations.find(([, id]) => id === 9042)[0], killed + 1);
  assert.equal(f.tick - f.start, killed + 5, "recorded: 4 ticks after the death animation");
  assert.deepEqual(real(f), AFTER_KILL);
  process_(f, 6);
  gone(f, "killed");
  assert.equal(varbit(f, HUD_BOSS), 0);
});

test("dead: the grave is by the portal, the stage stays, and the portal opens a new fight", async (t) => {
  steady(t);
  const f = actor(t);
  const first = await enter(t, f);
  f.player.getInventory().add(new h.core.Item(4151, 1), false);
  f.player.getInventory().add(new h.core.Item(4587, 1), false);
  for (const id of [1127, 1079, 3751, 11840]) f.player.getInventory().add(new h.core.Item(id, 1), false);
  stand(f, 1670, 5919);
  f.player.setHitpoints(5);
  until(f, () => hp(f) <= 0, 15, "the fire kills");
  until(f, () => !area(f), 15, "out of the copy");
  process_(f, 6);
  gone(f, "dead");
  assert.equal(h.stage(f), 18);
  const grave = f.player.getAttribute(GRAVE);
  assert.ok(grave, "a grave");
  const tile = grave.tile ?? grave.location ?? grave;
  assert.ok(Math.abs(tile.x - DOCKS[0]) <= 3 && Math.abs(tile.y - DOCKS[1]) <= 3, JSON.stringify(tile));
  f.player.moveTo(new h.core.Location(...DOCKS));
  process_(f, 2);
  const again = await enter(t, f);
  assert.notEqual(again, first);
  assert.equal(again.getHitpoints(), 260);
  process_(f, 2);
  assert.equal(varbit(f, HUD_BOSS), 1);
});

test("an open conversation, a click elsewhere or being moved on the pier leaves the fight going", async (t) => {
  steady(t);
  const f = actor(t);
  await enter(t, f);
  h.core.StatementDialogue.send(f.player, "Still here.");
  process_(f, 3);
  await walk(f, 1680, 5920);
  process_(f, 3);
  stand(f, 1689, 5920);
  process_(f, 14);
  assert.ok(area(f));
  assert.deepEqual(f.judgeAnimations.map(([at]) => at), [2, 8, 14, 20]);
});

test("a teleport out ends the fight and the portal still leads back in", async (t) => {
  steady(t);
  const f = actor(t);
  await enter(t, f);
  process_(f, 5);
  f.player.getInventory().add(new h.core.Item(8007, 1), false); // Varrock teleport tablet
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === 8007);
  await send(f, { type: "inventory_action", itemId: 8007, slot, widgetId: 3214, option: "Break" });
  until(f, () => !area(f), 12, "the teleport");
  process_(f, 6);
  gone(f, "teleported");
  assert.equal(varbit(f, HUD_BOSS), 0);
  assert.equal(h.stage(f), 18);
  assert.equal(hp(f), 99);
});

test("a logout is saved by the portal, and a login there starts nothing by itself", async (t) => {
  steady(t);
  const f = actor(t);
  await enter(t, f);
  process_(f, 3);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(real(f), DOCKS);
  gone(f, "logged out");
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  process_(f, 4);
  assert.equal(judge(f), null);
});

test("moved away, or the stage gone, in the portal's dark: no fight, and the controls come back", async (t) => {
  for (const interrupt of [(f) => f.player.moveTo(new h.core.Location(3213, 3424, 0)), (f) => h.quest().setStage(f.player, 24)]) {
    const f = actor(t);
    for (let i = 0; i < 10 && f.player.busy(); i++) process_(f);
    await send(f, { type: "object_option", id: PORTAL, x: PORTAL_TILE[0], y: PORTAL_TILE[1], clickType: 1 });
    for (let i = 0; i < 12 && !h.MultiChatboxPrompt.getPending(f.player); i++) process_(f);
    await answer(f, 1);
    process_(f);
    interrupt(f);
    process_(f, 5);
    assert.equal(judge(f), null);
    const [x, y] = real(f);
    f.player.getMovementQueue().reset();
    await send(f, { type: "move", worldX: x, worldY: y - 1, modifierFlags: 0, run: false });
    process_(f, 2);
    assert.deepEqual(real(f).slice(0, 2), [x, y - 1], "free to walk");
  }
});

test("No leaves the player outside, and the portal does nothing at another stage", async (t) => {
  const refused = actor(t);
  for (let i = 0; i < 10 && refused.player.busy(); i++) process_(refused);
  await send(refused, { type: "object_option", id: PORTAL, x: PORTAL_TILE[0], y: PORTAL_TILE[1], clickType: 1 });
  for (let i = 0; i < 12 && !h.MultiChatboxPrompt.getPending(refused.player); i++) process_(refused);
  await answer(refused, 2);
  process_(refused, 3);
  assert.equal(judge(refused), null);
  assert.deepEqual(real(refused), DOCKS);
  const f = actor(t, 24);
  h.PM.emitObjectInteraction({ player: f.player, objectId: PORTAL, clickType: 1, location: { x: 1823, y: 3684, z: 0 }, handled: false });
  process_(f, 3);
  assert.equal(judge(f), null);
  assert.deepEqual(real(f), DOCKS);
});
