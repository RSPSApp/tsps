// Run after `yarn build`: node --test tests/akd-judge-of-yama-fight.test.cjs
//
// A Kingdom Divided's Judge of Yama against two RSProx recordings (rev 243; fight A ticks 2818-3162, fight B ticks
// 3936-4181): the pier, his turns, the waves of fire, who they burn, and every way out of the fight. Real Player,
// PlayerSession and ClientConnection, the real plugins, cache and map; clicks are packets and every tick is
// World.process, so his turn, the player's steps and the hits run in the engine's own order. What the player sees is
// read from the NPC_INFO packets their session sends, as a client reads them. No client ran.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const JUDGE = 10938, WAVE = 10939, HERBERT = 10933, PORTAL = 42442, BLOCKER = 26209;
// After the kill the meeting with Councillor Andrews follows without a talk (9405d683 ticks 4179-4300).
const PORTAL_TILE = [1823, 3684], DOCKS = [1822, 3686, 0], MEETING = [1620, 3669, 0], MEETING_EXIT = [1615, 3669, 0];
const ROWS = [5918, 5919, 5920, 5921];
const HUD_HP = 6099, HUD_BASE = 6100, HUD_BOSS = 12401;
const LAST_LINE = "Now, in the name of Yama, let us begin.";
const GRAVE = "gravestones:grave";
const NPC_INFO = 21;
/** Set before each fight, to be found again after it: short of the 18 tiles from the arrival to him. */
const OWN_VIEW = 17;
/** What the world logs when something takes out an NPC already gone. */
const unregistered = [];

before(async () => {
  const warn = console.warn;
  console.warn = (...args) => {
    if (String(args[0]).includes("remove_queue_unregistered")) unregistered.push(args);
    warn(...args);
  };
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
  f.copies = [];
  f.seen = watchNpcs(f.player);
  f.player.setNpcViewDistance(OWN_VIEW);
  return f;
}

/**
 * The NPCs a client has, by index: every NPC_INFO packet the player's session sends, read as the client does. `how`
 * is what the last packet did with one: "add", "teleport" (in view, no jump flag), "jump", "walk" or "still".
 */
function watchNpcs(player) {
  const seen = new Map();
  const session = player.getSession();
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet) => {
    if (packet[0] === NPC_INFO) readNpcInfo(seen, packet.subarray(3));
    return send(packet);
  };
  return seen;
}

function readNpcInfo(seen, payload) {
  const large = (payload[4] & 1) === 1, crossFloor = (payload[4] & 2) !== 0;
  const base = { x: payload.readUInt16BE(5), y: payload.readUInt16BE(7) };
  const data = payload.subarray(11);
  let bit = 0;
  const bits = (count) => {
    let value = 0;
    for (; count > 0; count--, bit++) value = value * 2 + ((data[bit >> 3] >> (7 - (bit & 7))) & 1);
    return value;
  };
  const signed = (count) => { const value = bits(count); return value >= 1 << (count - 1) ? value - (1 << count) : value; };
  const had = new Map(seen), order = [...seen.keys()];
  const count = bits(8);
  assert.equal(count, order.length, "the packet and the client agree on what is in view");
  seen.clear();
  for (const index of order) {
    const npc = had.get(index);
    const kind = bits(1) ? bits(2) : -1;
    if (kind === 3) continue; // gone, or put back below
    if (kind === 1) bits(4);
    if (kind === 2) bits(bits(1) ? 7 : 4);
    seen.set(index, { ...npc, how: kind > 0 ? "walk" : "still" });
  }
  for (let index = bits(16); index !== 0xffff; index = bits(16)) {
    bits(1);
    if (bits(1)) bits(32);
    const jump = bits(1);
    const dy = signed(large ? 8 : 5), dx = signed(large ? 8 : 5);
    bits(3);
    const id = bits(16);
    if (crossFloor) bits(2);
    seen.set(index, { id, x: base.x + dx, y: base.y + dy, how: jump ? "jump" : had.has(index) ? "teleport" : "add" });
  }
}

/** Where the client shows one of the pier's NPCs, on the pier's own tiles, and how it got there; null when it doesn't. */
function shownAt(f, npc) {
  const view = f.seen.get(npc.getIndex());
  if (!view || view.id !== npc.getId()) return null;
  assert.ok(f.player.getLocalNpcs().includes(npc));
  const at = area(f).toSource(new h.core.Location(view.x, view.y, 0));
  return [at.getX(), at.getY(), view.how];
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
  assert.deepEqual(shownAt(f, judge(f)), [1658, 5918, "add"], "the client has him on the arrival tick");
  f.copies.push(area(f));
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
  assert.ok(f.copies.length > 0 && f.copies.every((copy) => copy.isDestroyed()), `${what}: every copy is destroyed`);
  assert.equal(f.player.getNpcViewDistance(), OWN_VIEW, `${what}: the player's own view distance is back`);
  assert.deepEqual(unregistered, [], `${what}: nothing is taken out twice`);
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
  assert.deepEqual(shownAt(f, judge(f)), [1658, 5918, "add"], "and he is in view at once");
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
  const rows = first.map((n) => tileOf(f, n)[1]);
  assert.deepEqual(first.map((n) => shownAt(f, n)), rows.map((row) => [1663, row, "add"]));
  for (let i = 1; i <= 25; i++) {
    process_(f);
    assert.deepEqual(first.map((n) => shownAt(f, n)), rows.map((row) => [1663 + i, row, "teleport"]), `the client moves them, ${i} ticks on`);
    assert.deepEqual(first.map((n) => tileOf(f, n)[0]), Array(3).fill(1663 + i));
    assert.equal(shownAt(f, judge(f))?.[2], "still", "he stays in view from the pier's far end");
  }
  process_(f);
  assert.deepEqual(first.map((n) => shownAt(f, n)), rows.map((row) => [1688, row, "still"]), "their end plays at 1688");
  process_(f);
  assert.ok(first.every((n) => !n.isRegistered() && shownAt(f, n) === null));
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
  const [hit, ...more] = sounds(f, 5020);
  assert.deepEqual(more, []);
  assert.equal(hit - f.start, 10);
  // Recorded: with the hit, a tick before the burn it goes with, and none on the last burn (fight A, ticks 2842-2847).
  assert.deepEqual(sounds(f, 4827), [0, 1, 2, 3, 4].map((after) => hit + after));
});

test("his fire sets off a ring of life, its burn does not", async (t) => {
  steady(t);
  for (const [left, burnt, off] of [[24, 6, true], [30, 8, false]]) {
    const f = actor(t);
    f.player.getEquipment().setItem(h.core.Equipment.RING_SLOT, new h.core.Item(h.core.ItemIdentifiers.RING_OF_LIFE, 1));
    await enter(t, f);
    stand(f, 1670, 5919);
    process_(f, 9);
    f.player.setHitpoints(left);
    process_(f); // the fire, for 18
    stand(f, 1689, 5920); // clear of the next wave
    if (!off) process_(f, 2); // two of its burns, for 2 each
    assert.deepEqual([hp(f), f.player.isTeleportingReturn()], [burnt, off]);
  }
});

test("a second fire while the first burns starts the burn again, with one burn sound a tick", async (t) => {
  steady(t);
  const f = actor(t);
  await enter(t, f);
  stand(f, 1670, 5919);
  process_(f, 10); // hit on 10
  stand(f, 1669, 5919);
  process_(f, 5); // the next wave, cast on 8, is on 1669 at 14: hit on 15, as the first one's last burn lands
  stand(f, 1689, 5920);
  const hit = sounds(f, 5020)[0];
  process_(f, 7);
  assert.deepEqual(sounds(f, 5020), [hit, hit + 5]);
  assert.deepEqual(sounds(f, 4827), Array.from({ length: 10 }, (_, i) => hit + i));
  assert.equal(hp(f), 99 - 2 * 18 - 10 * 2);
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

test("killed: the boss bar empties, the fires go, and the meeting with Councillor Andrews plays as recorded", async (t) => {
  const calm = steady(t);
  const f = actor(t);
  const j = await enter(t, f);
  f.player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(4151, 1));
  stand(f, 1662, 5920);
  pray(f, "PROTECT_FROM_MELEE");
  j.setHitpoints(1);
  await send(f, { type: "npc_option", index: j.getIndex(), clickType: 1 });
  calm.mock.restore();
  for (let i = 0; i < 300 && j.getHitpoints() > 0; i++) {
    process_(f);
    if (tileOf(f)[0] !== 1676) continue;
    stand(f, 1662, 5920); // he threw the player back
    await send(f, { type: "npc_option", index: j.getIndex(), clickType: 1 });
  }
  assert.equal(j.getHitpoints(), 0, "a real melee attack reaches him over the locs");
  const killed = f.tick - f.start;
  assert.equal(varbit(f, HUD_HP), 0);
  assert.ok(sounds(f, 4997).length > 0, "his own hurt sound");
  until(f, () => h.stage(f) === 22, 8, "stage 22: the Judge is dead, the meeting to come");
  assert.equal(f.judgeAnimations.find(([, id]) => id === 9042)[0], killed + 1);
  assert.equal(f.tick - f.start, killed + 5, "recorded: 4 ticks after the death animation");
  const dark = f.tick;
  process_(f, 2);
  assert.deepEqual(real(f), MEETING, "set down for the meeting 2 ticks after the fade (tick 4181)");
  process_(f, 4);
  gone(f, "killed");
  assert.equal(varbit(f, HUD_BOSS), 0);
  until(f, () => /^Here he is, the hero of the hour\./.test(h.shown(f)?.text ?? ""), 8, "Councillor Andrews' first line");
  assert.equal(f.tick - dark, 13, "recorded: his first line 13 ticks after the fade (4179 to 4192)");
  assert.deepEqual(real(f), MEETING_EXIT, "the player has walked up to him (4188-4192)");
  assert.equal(h.shown(f).npcId, 10926);
  const lines = [];
  for (let i = 0; i < 120; i++) {
    const line = h.shown(f);
    if (line) {
      lines.push(line.text);
      const group = f.player.getPacketSender().getChatboxGroupId();
      await send(f, { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : 0), childIndex: -1 });
    }
    process_(f);
    if (!line && !f.player.getMovementQueue().isMovementBlocked()) break;
  }
  assert.equal(lines.at(-1), "*whispers* Meet me just south of the castle.");
  assert.deepEqual(real(f), MEETING_EXIT, "the scene ends at 1615,3669 (tick 4300)");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.deepEqual([varbit(f, 6719), varbit(f, 12393)], [0, 0], "minimap and busy given back");
  process_(f, 3); // the fade-in's overlay closes 3 ticks after it starts (recorded 4300 to 4303)
  assert.equal(f.player.getPacketSender().subInterfaceTargets.has(174), false, "no fade left over");
  assert.equal(h.stage(f), 24);
});

/** More than a death keeps, so there is a grave. */
function carry(f) {
  for (const id of [4151, 4587, 1127, 1079, 3751, 11840]) f.player.getInventory().add(new h.core.Item(id, 1), false);
}
function assertGraveAtDocks(f) {
  const grave = f.player.getAttribute(GRAVE);
  assert.ok(grave, "a grave");
  const tile = grave.tile ?? grave.location ?? grave;
  assert.ok(Math.abs(tile.x - DOCKS[0]) <= 3 && Math.abs(tile.y - DOCKS[1]) <= 3, JSON.stringify(tile));
}

/** A melee hit of the player's, queued to land on him in the next tick. */
function strike(f, damage) {
  const { CombatFactory, CombatMethod, CombatType, PendingHit } = h.core;
  const method = new (class extends CombatMethod { type() { return CombatType.MELEE; } hits() { return []; } })();
  CombatFactory.addPendingHit(new PendingHit(f.player, judge(f), method, { delay: 0, damage, rollAccuracy: false }));
}

// The fire that kills the player lands on tick 10; he takes his last hit on the same tick, or up to 4 before it.
for (const before of [0, 1, 2, 3, 4]) {
  const when = before === 0 ? "on the same tick as him" : `${before} tick${before > 1 ? "s" : ""} into his death`;
  test(`the player killed ${when}: the death runs its course, with its grave by the portal, and the kill counts`, async (t) => {
    steady(t);
    const f = actor(t);
    const j = await enter(t, f);
    carry(f);
    h.PM.emitCustomEvent("gravestones:met-death", { player: f.player }); // so not to Death's Office, as a first death goes
    stand(f, 1670, 5919);
    f.player.setHitpoints(5);
    process_(f, 9 - before);
    j.setHitpoints(1); // only now: his next turn with so few would be a throw
    strike(f, 5);
    process_(f);
    assert.equal(j.getHitpoints(), 0, "he is killed");
    assert.equal(hp(f) <= 0, before === 0);
    process_(f, before);
    assert.equal(hp(f), 0, "the fire kills the player");
    const at = real(f), world = require("../dist/game/GameConstants").GameConstants.DEFAULT_LOCATION;
    const spawn = [world.getX(), world.getY(), world.getZ()];
    let ticks = 0;
    while (f.player.isDyingReturn() && ticks < 12) {
      assert.deepEqual(real(f), at, "where they fell");
      if (ticks > 0) assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, "held");
      process_(f);
      ticks++;
    }
    assert.equal(ticks, 7, "an ordinary death's length");
    assert.deepEqual(real(f), spawn);
    assertGraveAtDocks(f);
    process_(f, 6);
    gone(f, when);
    assert.deepEqual(real(f), spawn, "and not moved again");
    assert.equal(h.stage(f), 22, "the kill counts; the meeting is still to come");
    assert.equal(varbit(f, HUD_BOSS), 0);
  });
}

test("a teleport out while he dies: the kill counts, and the player stays where it took them", async (t) => {
  steady(t);
  const f = actor(t);
  await enter(t, f);
  judge(f).setHitpoints(1);
  await breakTablet(f);
  process_(f);
  strike(f, 5);
  until(f, () => !area(f), 5, "the teleport");
  assert.equal(h.stage(f), 18, "he is still dying");
  const at = real(f);
  process_(f, 8);
  gone(f, "teleported as he died");
  assert.equal(h.stage(f), 22, "the kill counts; the meeting is still to come");
  assert.deepEqual(real(f), at);
});

/** Beside him with Protect from Melee, his turns at 2, 6, 10...; from 3 on he has `left` hitpoints. */
async function besideHim(t, f, left) {
  const j = await enter(t, f);
  stand(f, 1662, 5919);
  pray(f, "PROTECT_FROM_MELEE");
  process_(f, 3); // his swing on 2
  j.setHitpoints(left);
  return j;
}

test("three times, on his turn at a quarter less of his hitpoints, he throws the player up the pier past Protect from Melee", async (t) => {
  steady(t);
  for (const [above, below] of [[196, 195], [131, 130], [66, 65]]) {
    const f = actor(t);
    const j = await besideHim(t, f, above);
    if (above < 190) {
      until(f, () => tileOf(f)[0] === 1676, 8, "the throw for the quarters above this one");
      stand(f, 1662, 5919);
    }
    const swings = sounds(f, 5018).length;
    until(f, () => sounds(f, 5018).length === swings + 1, 5, `a swing, not a throw, at ${above}`);
    const casts = sounds(f, 201).length;
    j.setHitpoints(below);
    until(f, () => sounds(f, 201).length === casts + 1, 5, `the throw at ${below}`);
    const cast = f.tick - f.start;
    assert.deepEqual(f.judgeAnimations.at(-1), [cast, 69]);
    assert.deepEqual(tileOf(f), [1662, 5919], "a tick before it lands");
    process_(f);
    assert.deepEqual(tileOf(f), [1676, 5920]);
    assert.equal(sounds(f, 198).at(-1), f.tick);
    process_(f, 2);
    assert.deepEqual(f.judgeAnimations.at(-1), [cast + 3, 69], "a wave 3 ticks after the cast");
    assert.equal(npcs(f, WAVE).length, 3);
    process_(f, 13);
    assert.ok(hp(f) === 99 && sounds(f, 201).length === casts + 1, "once each, and safe only in the gap's row");
    stand(f, 1670, 5919);
    until(f, () => hp(f) < 99, 10, "the fires reach a player who prays");
  }
});

test("a hit that lands on his turn does not count for that turn", async (t) => {
  steady(t);
  const f = actor(t);
  const j = await besideHim(t, f, 200);
  process_(f, 2);
  strike(f, 20);
  process_(f); // 6: recorded, fight B tick 4058
  assert.equal(j.getHitpoints(), 180);
  assert.deepEqual(f.judgeAnimations.at(-1), [6, 9043]);
  process_(f, 4);
  assert.deepEqual(f.judgeAnimations.at(-1), [10, 69]);
  assert.equal(sounds(f, 201).length, 1);
});

test("a hit past two of the quarters is one throw, and the last one still comes", async (t) => {
  steady(t);
  const f = actor(t);
  const j = await besideHim(t, f, 260);
  strike(f, 135);
  until(f, () => tileOf(f)[0] === 1676, 6, "the throw");
  stand(f, 1662, 5919);
  process_(f, 14);
  assert.equal(j.getHitpoints(), 125);
  assert.equal(sounds(f, 201).length, 1);
  strike(f, 60);
  until(f, () => tileOf(f)[0] === 1676, 6, "the last throw");
  stand(f, 1662, 5919);
  strike(f, 60);
  process_(f, 14);
  assert.equal(j.getHitpoints(), 5);
  assert.equal(sounds(f, 201).length, 2);
});

test("thrown on any of the four rows, an attack or a walk under way is over", async (t) => {
  const rows = new Set();
  for (let i = 0; i < 60 && rows.size < 4; i++) {
    const f = actor(t);
    const j = await besideHim(t, f, 195);
    f.player.setHitpoints(99);
    await send(f, { type: "npc_option", index: j.getIndex(), clickType: 1 });
    until(f, () => sounds(f, 201).length === 1, 6, "the cast");
    await walk(f, 1664, 5919);
    process_(f);
    const at = tileOf(f);
    assert.equal(at[0], 1676);
    rows.add(at[1]);
    process_(f, 2);
    assert.deepEqual(tileOf(f), at, "stays there until told otherwise");
  }
  assert.deepEqual([...rows].sort(), ROWS);
});

test("thrown over the fires on the pier: they go on, and only one that reaches the player burns", async (t) => {
  const calm = steady(t);
  const f = actor(t);
  const j = await enter(t, f);
  stand(f, 1689, 5920);
  process_(f, 6); // a wave on 2, on 1667 at 6
  j.setHitpoints(195);
  process_(f, 2); // 8: he throws a player who isn't beside him too
  assert.deepEqual(f.judgeAnimations.at(-1), [8, 69]);
  assert.equal(sounds(f, 201).length, 1);
  stand(f, 1665, 5919); // behind the fire on this row, and thrown over it
  calm.mock.mockImplementation(() => 0.3);
  process_(f);
  calm.mock.mockImplementation(() => 0.5);
  assert.deepEqual(tileOf(f), [1676, 5919]);
  assert.deepEqual(npcs(f, WAVE).map((n) => tileOf(f, n)[0]), [1670, 1670, 1670]);
  process_(f, 6);
  assert.equal(hp(f), 99, "not burnt by the one passed over");
  process_(f); // it is on 1676 at 15, and hits the tick after
  assert.equal(sounds(f, 5020).length, 1);
  assert.equal(hp(f), 99 - 18);
});

test("dead, logged out or him killed before the throw lands: no throw", async (t) => {
  steady(t);
  const dead = actor(t);
  await besideHim(t, dead, 195);
  until(dead, () => sounds(dead, 201).length === 1, 6, "the cast");
  const at = tileOf(dead);
  dead.player.setHitpoints(0);
  process_(dead);
  assert.deepEqual(tileOf(dead), at, "dies where they stand");
  assert.equal(sounds(dead, 198).length, 0);

  const out = actor(t);
  await besideHim(t, out, 195);
  until(out, () => sounds(out, 201).length === 1, 6, "the cast");
  h.PM.emitPlayerLogout({ player: out.player, username: out.player.getUsername() });
  assert.deepEqual(real(out), DOCKS);
  process_(out, 4);
  assert.deepEqual(real(out), DOCKS);
  gone(out, "logged out as thrown");

  const won = actor(t);
  const j = await besideHim(t, won, 65);
  until(won, () => sounds(won, 201).length === 1, 6, "the cast");
  j.setHitpoints(1);
  strike(won, 5);
  process_(won);
  assert.deepEqual(tileOf(won), [1662, 5919]);
  until(won, () => h.stage(won) === 22, 8, "the kill counts");
  process_(won, 2);
  assert.deepEqual(real(won), MEETING);
});

test("dead: the grave is by the portal, the stage stays, and the portal opens a new fight", async (t) => {
  steady(t);
  const f = actor(t);
  const first = await enter(t, f);
  carry(f);
  stand(f, 1670, 5919);
  f.player.setHitpoints(5);
  until(f, () => hp(f) <= 0, 15, "the fire kills");
  until(f, () => !area(f), 15, "out of the copy");
  // Recorded (fight A, ticks 3155-3159): the burn is still heard while they die.
  const [lethal] = sounds(f, 5020);
  assert.deepEqual(sounds(f, 4827).slice(0, 5), [0, 1, 2, 3, 4].map((after) => lethal + after));
  process_(f, 6);
  gone(f, "dead");
  assert.equal(h.stage(f), 18);
  assertGraveAtDocks(f);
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

/** A Varrock teleport tablet, broken. */
async function breakTablet(f) {
  f.player.getInventory().add(new h.core.Item(8007, 1), false);
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === 8007);
  await send(f, { type: "inventory_action", itemId: 8007, slot, widgetId: 3214, option: "Break" });
}

test("a teleport out ends the fight and the portal still leads back in", async (t) => {
  steady(t);
  const f = actor(t);
  await enter(t, f);
  process_(f, 5);
  await breakTablet(f);
  until(f, () => !area(f), 12, "the teleport");
  process_(f, 6);
  gone(f, "teleported");
  assert.equal(varbit(f, HUD_BOSS), 0);
  assert.equal(h.stage(f), 18);
  assert.equal(hp(f), 99);
});

test("moved out on the tick a throw lands, or on any tick around it, the player stays out", async (t) => {
  steady(t);
  // He swings on 2, 6 and 10, casts on 14 and the throw lands on 15.
  const outAt = [];
  for (let broken = 8; broken <= 13; broken++) {
    const f = actor(t);
    const j = await enter(t, f);
    stand(f, 1662, 5919);
    pray(f, "PROTECT_FROM_MELEE");
    let out = null;
    for (let at = 1; at <= 24; at++) {
      process_(f);
      if (at === 11) j.setHitpoints(195);
      if (at === broken) await breakTablet(f);
      if (area(f)) assert.equal(out, null, `broken on ${broken}: put back on the pier`);
      else out ??= at;
    }
    assert.notEqual(out, null, `broken on ${broken}: the teleport works`);
    assert.ok(real(f)[0] > 3000 && real(f)[1] < 3500, `broken on ${broken}: in Varrock, not ${real(f)}`);
    outAt.push(out);
    gone(f, "teleported");
  }
  for (const at of [14, 15, 16]) assert.ok(outAt.includes(at), `out on ${at}: ${outAt}`);

  // Moved by anything else before his turn on that tick.
  const moved = actor(t);
  await besideHim(t, moved, 195);
  until(moved, () => sounds(moved, 201).length === 1, 6, "the cast");
  moved.player.moveTo(new h.core.Location(...DOCKS));
  process_(moved);
  assert.deepEqual(real(moved), DOCKS);
  assert.equal(sounds(moved, 198).length, 0);
  process_(moved, 3);
  gone(moved, "moved out");
});

test("back from a death on the tick of his turn, the player is left alone", async (t) => {
  steady(t);
  // Six deaths a tick apart, so one comes back on every tick of his six between two waves.
  for (let dies = 3; dies <= 8; dies++) {
    const f = actor(t);
    const j = await enter(t, f);
    h.PM.emitCustomEvent("gravestones:met-death", { player: f.player });
    stand(f, 1689, 5920);
    process_(f, dies);
    j.setHitpoints(195);
    f.player.setHitpoints(0);
    until(f, () => !area(f), 12, "back from the death");
    const at = real(f), back = f.tick;
    process_(f, 4);
    assert.deepEqual(real(f), at, `dead on ${dies}: stays where they came back`);
    for (const id of [201, 198, 5007, 5018]) assert.ok(sounds(f, id).every((tick) => tick < back), `dead on ${dies}: sound ${id} after it`);
    gone(f, "dead");
  }
});

test("back from a death, no fire or burn that was due then hurts the player", async (t) => {
  steady(t);
  // On the row of a fire that comes by every 6 ticks, dead a tick later each time.
  const heard = new Set();
  for (let dies = 3; dies <= 14; dies++) {
    const f = actor(t);
    await enter(t, f);
    h.PM.emitCustomEvent("gravestones:met-death", { player: f.player });
    stand(f, 1670, 5919);
    process_(f, dies);
    f.player.setHitpoints(0);
    until(f, () => !area(f), 12, "back from the death");
    const back = f.tick;
    assert.equal(hp(f), 99, `dead on ${dies}: whole on the tick they are back`);
    process_(f, 8);
    assert.equal(hp(f), 99, `dead on ${dies}: and after it`);
    assert.ok([5020, 4827].every((id) => sounds(f, id).every((tick) => tick < back)), `dead on ${dies}: and hears no fire`);
    for (const tick of sounds(f, 5020)) heard.add(back - tick);
    gone(f, "dead");
  }
  assert.ok(heard.has(1) && heard.has(5), `fires met just before the return, and burns due on it: ${[...heard]}`);
});

test("a fire and its burn count as combat for a logout, as his melee does", async (t) => {
  steady(t);
  const f = actor(t);
  await enter(t, f);
  stand(f, 1670, 5919);
  process_(f, 9);
  assert.equal(f.player.inLogoutCombat(), false, "not hurt yet");
  process_(f);
  assert.equal(hp(f), 81, "the fire");
  assert.equal(f.player.inLogoutCombat(), true);
  stand(f, 1689, 5920); // the row left out
  until(f, () => sounds(f, 4827).length === 5, 8, "the burn's last");
  process_(f);
  const last = hp(f), burnt = f.tick;
  assert.equal(last, 99 - 18 - 5 * 2);
  process_(f, 15);
  assert.equal(hp(f), last);
  assert.ok(area(f), "still in the fight");
  assert.equal(f.player.inLogoutCombat(), true, "15 ticks after the last burn");
  process_(f);
  assert.equal(f.player.inLogoutCombat(), false, `16 ticks after the last burn, on ${burnt}`);
  assert.equal(f.player.getCombat().getAttacker(), null, "no one to hit back");

  const lost = actor(t);
  await enter(t, lost);
  stand(lost, 1670, 5919);
  process_(lost, 10);
  assert.equal(hp(lost), 81);
  lost.player.requestLogout(); // the connection drops
  process_(lost, 3);
  assert.ok(h.core.World.getPlayers().contains?.(lost.player) ?? lost.player.isRegistered(), "still in the world");
  assert.ok(area(lost) && hp(lost) < 81, "in the fight, and burning");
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

test("the logout button mid-fight: out at once, saved by the portal, and the save goes back in", async (t) => {
  steady(t);
  const f = actor(t);
  await enter(t, f);
  stand(f, 1689, 5920);
  process_(f, 5);
  await send(f, { type: "logout" });
  until(f, () => !f.player.isRegistered(), 3, "the logout");
  assert.deepEqual(real(f), DOCKS);
  gone(f, "logged out");
  const back = actor(t, 0);
  require("../dist/game/entity/impl/player/persistence/PlayerSave").PlayerSave.fromPlayer(f.player).applyToPlayer(back.player);
  h.PM.emitPlayerLogin({ player: back.player, username: back.player.getUsername() });
  process_(back, 4);
  assert.deepEqual(real(back), DOCKS);
  assert.equal(h.stage(back), 18);
  assert.equal(judge(back), null);
  await enter(t, back);
});

/** What a death by his swings leaves. `drop`: the connection is lost "before" it, in the hold his first hit gives, or "in" it. */
async function die(t, { drop = null, first = false, respawn = null }) {
  const f = actor(t);
  await enter(t, f);
  carry(f);
  if (!first) h.PM.emitCustomEvent("gravestones:met-death", { player: f.player });
  if (respawn) f.player.setAttribute("quest.a_kingdom_divided.respawn", respawn);
  stand(f, 1662, 5920);
  until(f, () => hp(f) < 99, 10, "his first hit");
  if (drop === "before") f.player.requestLogout();
  process_(f);
  f.player.setHitpoints(1);
  until(f, () => hp(f) <= 0, 20, "his swings kill");
  if (drop === "in") f.player.requestLogout();
  assert.equal(f.player.isRegistered(), true, "held while they die");
  process_(f, 7);
  assert.equal(f.player.isRegistered(), !drop, "the death over, one with no connection leaves");
  const at = real(f);
  if (!drop) process_(f, 2);
  if (!first) gone(f, drop ? "died with no connection" : "died");
  if (!first) assert.deepEqual(real(f), at, "and not moved again");
  const grave = f.player.getAttribute(GRAVE);
  const ids = (container) => container.getValidItems().map((item) => [item.getId(), item.getAmount()]);
  return {
    f,
    left: {
      at, hp: hp(f), stage: h.stage(f), kept: ids(f.player.getInventory()), worn: ids(f.player.getEquipment()),
      grave: { x: grave.x, y: grave.y, z: grave.z, items: grave.items },
      exit: f.player.getAttribute("quest.a_kingdom_divided.judge-exit") ?? null,
    },
  };
}

for (const [where, options] of [["the world's respawn", {}], ["the world's respawn, lost as they die", { drop: "in" }], ["the quest's own respawn", { respawn: "kourend" }], ["Death's Office, a first death", { first: true }]]) {
  test(`dead with the connection lost: saved as the same death with it up, at ${where}`, async (t) => {
    steady(t);
    const up = await die(t, { ...options, drop: null });
    const lost = await die(t, { drop: "before", ...options });
    assertGraveAtDocks(lost.f);
    assert.notDeepEqual(lost.left.at, DOCKS);
    if (options.first) { // each has an office of their own
      delete up.left.at;
      delete lost.left.at;
    }
    assert.deepEqual(lost.left, up.left);
    if (options.first) return;
    const back = actor(t, 0);
    require("../dist/game/entity/impl/player/persistence/PlayerSave").PlayerSave.fromPlayer(lost.f.player).applyToPlayer(back.player);
    h.PM.emitPlayerLogin({ player: back.player, username: back.player.getUsername() });
    process_(back, 4);
    assert.deepEqual(real(back), up.left.at, "and the next login leaves them there");
  });
}

test("the connection lost and the fight lived through: saved by the portal", async (t) => {
  steady(t);
  const f = actor(t);
  await enter(t, f);
  stand(f, 1662, 5920);
  until(f, () => hp(f) < 99, 10, "his first hit");
  stand(f, 1689, 5920);
  f.player.requestLogout();
  process_(f, 5);
  assert.equal(f.player.isRegistered(), true, "held for the combat");
  until(f, () => !f.player.isRegistered(), 30, "the hold's end");
  assert.deepEqual(real(f), DOCKS);
  gone(f, "left alive");
});

test("two players at once: each has a copy, and sees only their own Judge and fires", async (t) => {
  steady(t);
  const pair = [actor(t), actor(t)];
  for (const f of pair) {
    await enter(t, f);
    stand(f, 1689, 5920);
  }
  assert.notDeepEqual(real(pair[0]), real(pair[1]));
  for (let i = 0; i < 20; i++) {
    process_(pair[0]);
    for (const f of pair) {
      const own = [judge(f), ...npcs(f, WAVE)].map((n) => n.getIndex()).sort((a, b) => a - b);
      assert.deepEqual([...f.seen.keys()].sort((a, b) => a - b), own);
    }
  }
  const [left, stays] = pair;
  h.PM.emitPlayerLogout({ player: left.player, username: left.player.getUsername() });
  process_(stays, 3);
  gone(left, "one left");
  assert.ok(judge(stays) && !stays.copies[0].isDestroyed());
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
