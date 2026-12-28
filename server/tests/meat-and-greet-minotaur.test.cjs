// Run after `yarn build`: node --test tests/meat-and-greet-minotaur.test.cjs
// The minotaur of Meat and Greet, tick by tick as recorded: rsprox.com d53c688b24434f6e8f477502f0e8de91 (t2398-2495),
// 8b105f45c5924287a09411ccef9d1f0d (t7779-7974), c610ddfe5d614d4bb1d40b25b10f4007 (t5550-6010) and rsprox.net 1695 (t8604-8705).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const m = require("./helpers/meat-and-greet.cjs");
const { h, rows, ticks, MINOTAUR } = m;

const LELIA = 13806, MINIMAP = 6719, STAGE = 11182;
const MELEE = 11584, MAGIC = 11585, SHOUT = 11586, DEATH = 11587;
const NAMES = { [MELEE]: "melee", [MAGIC]: "magic", [SHOUT]: "shout" };

before(m.setup);
after(h.teardown);

/** Into the fight from Lelia's menu; `f.start` is the tick of the fade. */
async function fight(t) {
  const f = m.join(t, { stage: 20, at: [1820, 9485, 0] });
  h.PM.emitCustomEvent("npc-dialogue:action", { player: f.player, npcId: LELIA, stepId: "mag:fight-again" });
  f.start = f.tick;
  return f;
}
/** Plays on to `tick` ticks after the start, the player kept alive; `each` runs before a tick. */
function play(f, tick, each = () => {}) {
  while (f.tick - f.start < tick) {
    f.player.setHitpoints(99);
    each(f.tick + 1 - f.start);
    m.tick(f);
  }
}
const swings = (f) => rows(f, "performAnimation", (id, { who }) => who === MINOTAUR && NAMES[id]).map((row) => `${row.tick - f.start} ${NAMES[row.args[0]]}`);
const said = (f, words) => ticks(f.start, rows(f, "forceChat", (text, { who }) => who === MINOTAUR && text === words));
const minotaur = (f) => m.npcOf(f, MINOTAUR);

test("it runs up and swings every five ticks: three times in melee, then the magic it warned of two ticks before", async (t) => {
  const f = await fight(t);
  play(f, 29);
  assert.deepEqual(f.moves.map((move) => [move.tick - f.start, ...move.at]), [[2, 1824, 3113], [4, 1824, 3111], [5, 1824, 3109], [6, 1824, 3107], [7, 1824, 3106]]);
  assert.deepEqual(swings(f), ["7 melee", "12 melee", "17 melee", "22 magic", "27 melee"]);
  assert.deepEqual(said(f, "Moo!"), [20]);
  assert.deepEqual(rows(f, "sendAreaSound", (id) => id === 370).map((row) => [row.tick - f.start, ...row.args]), [[20, 370, 1824, 3106, 0, 1, 0, 30, 15]]);
  assert.deepEqual(ticks(f.start, rows(f, "sendVarbit", (id, value) => id === MINIMAP && value === 2)), [1]);
  assert.deepEqual(ticks(f.start, rows(f, "sendVarbit", (id, value) => id === MINIMAP && value === 0)), [4]);
});

for (const [name, prayAt, graphic, sound] of [["no prayer", null, 2951, 219], ["Protect from Magic put up as it lands", 24, 85, 227], ["Protect from Magic dropped before it lands", -24, 2951, 219]]) {
  test(`the magic lands two ticks after the cast, and what counts is the prayer then: ${name}`, async (t) => {
    const { PrayerHandler, PendingHit } = h.core;
    t.mock.method(PendingHit.prototype, "isAccurate", () => true);
    const f = await fight(t), pray = PrayerHandler.PROTECT_FROM_MAGIC;
    play(f, 27, (tick) => {
      if (tick === (prayAt < 0 ? 10 : prayAt)) PrayerHandler.activatePrayerPrayerId(f.player, pray);
      if (tick === -prayAt) PrayerHandler.deactivatePrayer(f.player, pray);
    });
    const graphics = rows(f, "performGraphic", (id, { who }) => who === "player");
    assert.deepEqual(graphics.map((row) => [row.tick - f.start, row.args[0]]), [[24, graphic]]);
    assert.deepEqual(rows(f, "sendSound", (id) => [219, 227].includes(id)).map((row) => [row.tick - f.start, row.args[0]]), [[24, sound]]);
  });
}

/** What it does, in order, and the ticks between: but for those after a magic swing, which a hit of the player's shortens. */
const order = (list) => list.map((swing) => swing.split(" ")[1]);
function gaps(list) {
  const rows = list.map((swing) => swing.split(" "));
  return rows.slice(1).map(([tick], index) => rows[index][1] === "magic" ? null : tick - rows[index][0]).filter((gap) => gap !== null);
}
// Landing 0 to 4 ticks after the cast: rsprox 226/01695 t8666 and t8687, 242/911779 t2440 and t2466, 243/923870 t5632 (a splash).
for (const [after, next, splash = false] of [[0, 5], [1, 3], [2, 4], [3, 5], [4, 5], [1, 3, true]]) {
  test(`${splash ? "a splash" : "a hit"} landing ${after} after its magic: the next swing comes ${next} after it`, async (t) => {
    const f = await fight(t);
    f.player.setAutoRetaliate(false);
    play(f, 36, (tick) => {
      if (tick !== 22 + after) return;
      if (!splash) return m.hit(f, minotaur(f), 1);
      const { CombatFactory, PendingHit } = h.core;
      const spell = new PendingHit(f.player, minotaur(f), CombatFactory.MAGIC_COMBAT, { delay: 0, damage: 0 });
      spell.isAccurate = () => false;
      CombatFactory.addPendingHit(spell);
    });
    assert.deepEqual(swings(f).slice(3, 6), ["22 magic", `${22 + next} melee`, `${27 + next} melee`], "and five after that again");
  });
}

test("under half and under a quarter it shouts and starts its count again, a tick faster and with the magic every third swing", async (t) => {
  const f = await fight(t);
  play(f, 80, (tick) => {
    if (tick === 29) m.hit(f, minotaur(f), 121); // after the second swing of its count, as recorded
    if (tick === 50) m.hit(f, minotaur(f), 60);
  });
  const seen = swings(f).slice(4, 20);
  assert.deepEqual(order(seen).slice(0, 13), ["melee", "shout", "melee", "melee", "magic", "melee", "shout", "melee", "melee", "magic", "melee", "melee", "magic"]);
  assert.deepEqual(gaps(seen.slice(0, 13)), [5, 3, 4, 4, 4, 3, 3, 3, 3, 3]);
  assert.deepEqual(said(f, "Moooooo!"), [32, 51]);
  assert.equal(said(f, "Moo!").length, order(swings(f)).filter((kind) => kind === "magic").length, "one before each magic swing");
  assert.deepEqual(ticks(f.start, rows(f, "sendCameraShake")).slice(0, 3), [32, 32, 32]);
  assert.ok(ticks(f.start, rows(f, "sendCameraReset")).includes(34));
});

for (const [share, damage] of [["half", 120], ["a quarter", 180]]) test(`at exactly ${share} it does not shout; a hit further, it does`, async (t) => {
  // c610ddfe5d614d4bb1d40b25b10f4007 t5876-5887 (60 of 240: melee, then 59: the shout) and rsprox.net 1695 t8661-8671 (120, then 91).
  const f = await fight(t), before = share === "half" ? 0 : 1;
  t.mock.method(h.core.NPC.prototype, "heal", () => {});
  f.player.setAutoRetaliate(false);
  play(f, before ? 23 : 8, (tick) => { if (tick === 9) m.hit(f, minotaur(f), 121); });
  assert.equal(said(f, "Moooooo!").length, before);
  m.hit(f, minotaur(f), damage - (240 - minotaur(f).getHitpoints()));
  play(f, f.tick - f.start + 12, () => {});
  assert.equal(minotaur(f).getHitpoints(), 240 - damage);
  assert.equal(said(f, "Moooooo!").length, before, "not at it");
  m.hit(f, minotaur(f), 1);
  play(f, f.tick - f.start + 12, () => {});
  assert.equal(said(f, "Moooooo!").length, before + 1, "under it");
});

test("killed before its warning, it says nothing more", async (t) => {
  const f = await fight(t);
  play(f, 17);
  assert.deepEqual(swings(f).at(-1), "17 melee");
  m.reflect(minotaur(f), 240);
  m.tick(f, 8);
  assert.deepEqual([said(f, "Moo!"), rows(f, "sendAreaSound", (id) => id === 370)], [[], []]);
});

test("the way into the advert and the way back after the kill turn every prayer off, without a sound; the way into the fight does not", async (t) => {
  const { PrayerHandler } = h.core, on = (f) => f.player.getPrayerActive().flatMap((active, id) => active ? [id] : []);
  const melee = PrayerHandler.PROTECT_FROM_MELEE, sounds = (f, from) => rows(f, "sendSound").concat(rows(f, "sendSoundEffect")).filter((row) => row.tick >= from && row.args[0] === 2663);
  const g = m.join(t, { stage: 18, at: [1820, 9485, 0], items: [29899] });
  PrayerHandler.activatePrayerPrayerId(g.player, melee);
  h.PM.emitCustomEvent("npc-dialogue:action", { player: g.player, npcId: LELIA, stepId: "8544ms" });
  m.tick(g);
  assert.deepEqual(on(g), [melee]);
  m.tick(g);
  assert.deepEqual([m.where(g)[1] < 9000, on(g), sounds(g, 0)], [true, [], []]);
  const f = await fight(t);
  PrayerHandler.activatePrayerPrayerId(f.player, melee);
  play(f, 14);
  assert.deepEqual(on(f), [melee], "the fight keeps it");
  m.reflect(minotaur(f), 240);
  m.until(f, () => { const still = on(f).length > 0, back = m.where(f)[1] > 9000; assert.notEqual(still, back); return back; }, "the lobby");
  assert.deepEqual(sounds(f, f.start), []);
});

test("a magic swing already due goes before the shout", async (t) => {
  const f = await fight(t);
  play(f, 32, (tick) => { if (tick === 19) m.hit(f, minotaur(f), 125); });
  assert.deepEqual(swings(f), ["7 melee", "12 melee", "17 melee", "22 magic", "27 shout", "30 melee"]);
});

for (const [how, kill] of Object.entries({ "a swing": m.hit, "a recoil": (f, npc, damage) => m.reflect(npc, damage) })) {
  test(`killed by ${how}: the way back to Lelia, who speaks as the player steps up to her`, async (t) => {
    const f = await fight(t);
    const lelia = h.spawn(f, LELIA, [1820, 9486, 0]);
    play(f, 14);
    kill(f, minotaur(f), 240);
    const dead = m.until(f, () => minotaur(f).getHitpoints() <= 0, "the minotaur dead"), from = dead + 1;
    m.tick(f, 12);
    const at = (list) => ticks(from, list).filter((tick) => tick >= 0);
    assert.deepEqual(at(rows(f, "performAnimation", (id, { who }) => who === MINOTAUR && id === DEATH)), [0]);
    assert.equal(minotaur(f), undefined);
    assert.deepEqual(at(rows(f, "sendCameraReset")).slice(0, 1), [4], "the shake is over as it goes");
    assert.deepEqual(at(rows(f, "sendVarbit", (id, value) => id === STAGE && value === 22)), [5]);
    assert.deepEqual(at(rows(f, "mountSubInterface", (target) => target === ((161 << 16) | 1))), [5, 9]);
    assert.deepEqual(at(rows(f, "sendVarbit", (id, value) => id === MINIMAP && value === 2)), [6]);
    assert.deepEqual(at(rows(f, "sendVarbit", (id, value) => id === MINIMAP && value === 0)), [9]);
    assert.match(h.shown(f).text, /^You put on a good performance in there/);
    const [x, y] = m.where(f), to = lelia.getLocation();
    assert.equal(Math.abs(x - to.getX()) + Math.abs(y - to.getY()), 1, "beside her");
    assert.equal(h.stage(f), 22);
  });
}
