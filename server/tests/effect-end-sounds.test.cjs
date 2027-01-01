// Run after `yarn build`: node --test tests/effect-end-sounds.test.cjs
//
// The chat lines that say an effect is about to end, or has ended, play a sound on live OSRS. In the rsprox recordings
// each sound below is in the tick of its line every time the line comes; here only the stamina potion's lines had
// theirs. Every plugin is loaded, players click the real items, and the sound packets their clients get are read. The
// server's clock is moved on instead of waiting for the longer effects.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const boss = require("./helpers/boss-world.cjs");
const { encodeSound } = require("../dist/net/protocol/ClientProtocol");

const TICK = 600;
const MINUTE = 60_000;
const HOME = [3222, 3218, 0];
const WILDERNESS = [[3100, 3600, 0], [3103, 3600, 0]];
const SOUND = encodeSound(1);
const HEADER = SOUND.length - 8;

const realNow = Date.now;
let skipped = 0;
let core, I;

before(async () => {
  Date.now = () => realNow() + skipped;
  const started = await boss.start([HOME, ...WILDERNESS]);
  core = started.core;
  I = core.ItemIdentifiers;
  // Inside the raid, for its own potions: the answer the Chambers of Xeric plugin gives a member.
  started.api.onCustomEvent("potions:area", (request) => { if (request.player?.inTestRaid) request.inside = true; });
});
after(() => { boss.stop(); Date.now = realNow; });

/** A player at `tile` whose sound packets fill `heard`, each as [id, loops, delay]. */
function player(t, tile = HOME) {
  const it = boss.player(t, tile);
  const session = it.getSession();
  const send = session.sendClientPacket.bind(session);
  it.heard = [];
  session.sendClientPacket = (frame) => {
    if (frame[0] === SOUND[0]) it.heard.push([frame.readUInt16BE(HEADER), frame[HEADER + 3], frame.readUInt16BE(HEADER + 4)]);
    return send(frame);
  };
  boss.tick(3);
  return it;
}

/** Gives the player `itemId` and clicks its option; the click is acted on in the next tick. */
async function use(it, itemId, option) {
  it.getInventory().adds(itemId, 1);
  await boss.clickItem(it, itemId, option);
  boss.tick();
}

const skip = (ms) => { skipped += ms; };

/** Ticks until a line with `text` arrives; the sounds of that tick alone. */
function soundsWith(it, text, limit = 60) {
  for (let i = 0; i < limit; i++) {
    it.heard.length = 0;
    it.messages.length = 0;
    skip(TICK);
    boss.tick();
    if (it.messages.some((line) => String(line).includes(text))) return [...it.heard];
  }
  return assert.fail(`"${text}" never came`);
}

const WARNING = [[3120, 3, 0]]; // clock_tick_1, three times
const ENDED = [[2607, 1, 0]]; // dragon_potion_finished

for (const [name, item, minutes] of [
  ["antifire potion", "ANTIFIRE_POTION_4_", 6],
  ["super antifire potion", "SUPER_ANTIFIRE_POTION_4_", 3],
]) {
  test(`${name}: the warning ticks three times and the end has its sound`, async (t) => {
    const it = player(t);
    await use(it, I[item], "Drink");
    skip(minutes * MINUTE - 40 * TICK);
    assert.deepEqual(soundsWith(it, `Your ${name} is about to expire.`), WARNING);
    assert.deepEqual(soundsWith(it, `Your ${name} has expired.`), ENDED);
  });
}

for (const [name, item, line] of [
  ["divine super combat potion", "DIVINE_SUPER_COMBAT_POTION_4_", "Your divine potion effect is about to expire."],
  ["divine ranging potion", "DIVINE_RANGING_POTION_4_", "Your divine ranging potion is about to expire."],
]) {
  test(`${name}: the warning ticks three times and the end has its sound, once for all its skills`, async (t) => {
    const it = player(t);
    await use(it, I[item], "Drink");
    skip(5 * MINUTE - 40 * TICK);
    assert.deepEqual(soundsWith(it, line), [[4195, 3, 0]]);
    assert.deepEqual(soundsWith(it, "The effects of the divine potion have worn off."), ENDED);
  });
}

test("poison resistance: the warning ticks three times and the end has its sound", async (t) => {
  const it = player(t);
  await use(it, I.ANTIPOISON_4_, "Drink");
  assert.deepEqual(soundsWith(it, "Your poison resistance is about to wear off.", 200), WARNING);
  assert.deepEqual(soundsWith(it, "Your poison resistance has worn off."), [[1792, 1, 0]]);
});

test("venom resistance: the same two sounds", async (t) => {
  const it = player(t);
  await use(it, 12913, "Drink"); // Anti-venom+(4)
  assert.deepEqual(soundsWith(it, "Your venom resistance is about to wear off.", 400), WARNING);
  assert.deepEqual(soundsWith(it, "Your venom resistance has worn off, but you are still resistant to poison."), [[1792, 1, 0]]);
});

test("goading and Prayer Regeneration potions: no sound with the \"almost run out\" line, one with the end", async (t) => {
  for (const [name, item] of [["Goading", "GOADING_POTION_4_"], ["Prayer Regeneration", "PRAYER_REGENERATION_POTION_4_"]]) {
    const it = player(t);
    await use(it, I[item], "Drink");
    assert.deepEqual(soundsWith(it, `Your ${name} potion has almost run out!`, 900), [], name);
    assert.deepEqual(soundsWith(it, `The effects of your ${name} potion have worn off.`), ENDED, name);
  }
});

test("a cup of tea that ends a Goading potion ends it with the sound too", async (t) => {
  const it = player(t);
  await use(it, I.GOADING_POTION_4_, "Drink");
  boss.tick(5);
  it.getInventory().adds(I.CUP_OF_TEA, 1);
  await boss.clickItem(it, I.CUP_OF_TEA, "Drink");
  assert.ok(soundsWith(it, "The effects of your Goading potion have worn off.", 5).some(([id]) => id === 2607));
});

test("the raid's overload and prayer enhance end with the sound", async (t) => {
  const it = player(t);
  it.inTestRaid = true;
  await use(it, 20996, "Drink"); // Overload (+)(4)
  skip(5 * MINUTE - 30 * TICK);
  assert.deepEqual(soundsWith(it, "The effects of overload have worn off, and you feel normal again."), ENDED);
  await use(it, 20972, "Drink"); // Prayer enhance (+)(4)
  skip(4 * MINUTE);
  assert.deepEqual(soundsWith(it, "Your prayer enhance effect has worn off.", 500), ENDED);
});

test("saturated heart: one sound when it wears off; the imbued heart's line has none", async (t) => {
  const saturated = player(t);
  await use(saturated, I.SATURATED_HEART, "Invigorate");
  skip(5 * MINUTE - 20 * TICK);
  assert.deepEqual(soundsWith(saturated, "The effects of the saturated heart have worn off."), [[228, 1, 0]]);
  assert.ok(saturated.messages.some((line) => line.includes("Your saturated heart has regained its magical power.")), "both lines in one tick");

  const imbued = player(t);
  await use(imbued, I.IMBUED_HEART, "Invigorate");
  skip(7 * MINUTE - 20 * TICK);
  assert.deepEqual(soundsWith(imbued, "Your imbued heart has regained its magical power."), []);
});

for (const [name, spell, line] of [
  ["Ice Barrage", "ICE_BARRAGE", "The freeze cast upon you is beginning to thaw."],
  ["Entangle", "ENTANGLE", "The holding effect is beginning to fade."],
]) {
  test(`${name} on a player: the warning before it ends has its sound`, async (t) => {
    const [caster, target] = WILDERNESS.map((tile) => player(t, tile));
    if (spell === "ICE_BARRAGE") caster.setSpellbook(core.MagicSpellbook.ANCIENT);
    for (const skill of ["DEFENCE", "MAGIC"]) target.getSkillManager().setCurrentLevel(core.Skill[skill], 1, false);
    for (let i = 0; i < 40 && !target.getTimers().has(core.TimerKey.FREEZE); i++) {
      boss.castNext(caster, spell);
      caster.getCombat().attack(target);
      for (let j = 0; j < 8 && !target.getTimers().has(core.TimerKey.FREEZE); j++) { skip(TICK); boss.tick(); }
      target.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
    }
    assert.ok(target.getTimers().has(core.TimerKey.FREEZE), "frozen");
    caster.getCombat().reset();
    assert.deepEqual(soundsWith(target, line).filter(([id]) => id === 2380), [[2380, 1, 0]]);
  });
}
