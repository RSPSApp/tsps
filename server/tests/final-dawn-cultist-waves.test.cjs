// The Final Dawn: where the cultists of the crypt assault come from. rsprox 1162 (ticks 9590-9660) and 3128 (2273-2447):
// the first wave stands in the hall, at the same four tiles in both; every later one comes in at 1311,9346 and 1312,9346,
// the foot of the hall's south way, wherever the player is.
// From server/: node --test tests/final-dawn-cultist-waves.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const CULTISTS = new Set([14401, 14402, 14403, 14404, 14405, 14406, 14407, 14408]);
const ENTRANCE = 56636, STAGE_CRYPT = 46, STAGE_WAVES = 47, STAGE_WAVES_WON = 48, STAGE_WAVES_END = 50, WAVES = 6;
const FIRST = ["1310,9356", "1312,9356", "1314,9355", "1315,9353"], SOUTH_WAY = new Set(["1311,9346", "1312,9346"]);
// Beside the hall's east wall: a wave placed round a player here puts a cultist into it.
const BY_THE_WALL = [1329, 9355, 2];

before(async () => {
  h.key = "the_final_dawn";
  await h.setup([[1306, 3036], [1335, 9353], [1310, 9353], [1310, 9340]], { definitions: true });
});
after(() => h.teardown());

const cultists = (f) => [...h.core.World.getNpcs()].filter((npc) => CULTISTS.has(npc?.getId?.())
  && npc.getPrivateArea() === f.player.getPrivateArea() && npc.getHitpoints() > 0);
const tile = (npc) => `${npc.getSpawnPosition().getX()},${npc.getSpawnPosition().getY()}`;
const kill = (f, npc) => {
  npc.getCombat().addDamage(f.player, npc.getHitpoints());
  npc.setHitpoints(0);
};

test("each wave of cultists comes from its recorded tiles, never out of a wall beside the player", async (t) => {
  const f = h.actor(t, { stage: STAGE_CRYPT, at: [1306, 3036, 0], done: ["the_heart_of_darkness", "perilous_moons"] });
  await h.dispatch(f, { type: "object_option", id: ENTRANCE, x: 1305, y: 3033, clickType: 1 });
  for (let i = 0; i < 20 && !cultists(f).length; i++) h.tick(f);
  assert.equal(h.stage(f), STAGE_WAVES);
  assert.deepEqual(cultists(f).map(tile).sort(), FIRST);

  for (let wave = 2; wave <= WAVES; wave++) {
    f.player.moveTo(new h.core.Location(...BY_THE_WALL));
    const before = new Set(cultists(f));
    for (const npc of before) kill(f, npc);
    for (let i = 0; i < 20 && !cultists(f).some((npc) => !before.has(npc)); i++) h.tick(f);
    const now = cultists(f).filter((npc) => !before.has(npc));
    assert.ok(now.length > 0, `wave ${wave} came`);
    assert.deepEqual(now.map(tile).filter((at) => !SOUTH_WAY.has(at)), [], `wave ${wave}`);
  }
  for (const npc of cultists(f)) kill(f, npc);
  for (let i = 0; i < 20 && h.stage(f) !== STAGE_WAVES_WON; i++) h.tick(f);
  assert.equal(h.stage(f), STAGE_WAVES_WON);
});

const OUTSIDE = [1306, 3036, 0], IN_HALL = [1331, 9353, 2], ENNIUS = 14331, WAVE = "the-final-dawn:wave";
const STAGE_ENNIUS = 51, STAGE_ENNIUS_DEAD = 52;
const everyCultist = (f) => [...h.core.World.getNpcs()].filter((npc) => CULTISTS.has(npc?.getId?.())
  && npc.getOwner?.() === f.player && npc.isRegistered() && npc.getHitpoints() > 0);
const enter = async (f) => {
  await h.dispatch(f, { type: "object_option", id: ENTRANCE, x: 1305, y: 3033, clickType: 1 });
  for (let i = 0; i < 6; i++) h.tick(f);
};
function saved(t, stage, at, wave = 1) {
  const f = h.actor(t, { stage, at, attributes: { [WAVE]: wave }, done: ["the_heart_of_darkness", "perilous_moons"] });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  for (let i = 0; i < 3; i++) h.tick(f);
  return f;
}
// rsprox 3128 (2273-2447) and 1162 (9590-9660), the same by weapon in both: [melee, magic, ranged] of each wave.
const BY_WEAPON = [[4, 0, 0], [3, 0, 0], [2, 0, 1], [2, 1, 1], [2, 1, 1], [2, 2, 0]];
const byWeapon = (npcs) => [[14401, 14404], [14405, 14406], [14407, 14408]]
  .map(([from, to]) => npcs.filter((npc) => npc.getId() >= from && npc.getId() <= to).length);

test("each wave has its recorded brawlers, conjurers and archers", (t) => {
  for (let wave = 1; wave <= WAVES; wave++) {
    const f = saved(t, STAGE_WAVES, IN_HALL, wave);
    assert.deepEqual(byWeapon(everyCultist(f)), BY_WEAPON[wave - 1], `wave ${wave}`);
    if (wave === 1) assert.deepEqual(everyCultist(f).map((npc) => npc.getId()).sort(), [14401, 14402, 14403, 14404]);
  }
});

test("a conjurer casts Fire Blast at the player, for eight at most", (t) => {
  const f = saved(t, STAGE_WAVES, IN_HALL, WAVES);
  const mage = everyCultist(f).find((npc) => [14405, 14406].includes(npc.getId()));
  const { CombatFactory, CombatSpells, MagicCombatMethod } = h.core;
  const method = CombatFactory.getMethod(mage);
  method.start(mage, f.player);
  const spell = mage.getCombat().getCastSpell();
  assert.equal(spell.spellId(), CombatSpells.FIRE_BLAST.spellId());
  assert.equal(spell.maximumHit(), 8);
  assert.equal(spell.castAnimation().getId(), 11423);
  assert.equal(MagicCombatMethod.hitDelay(mage, f.player, spell), 3);
  assert.equal(method.attackSpeed(mage), 5);
});

/** In the hall's own scene with one wave of `count`, every cultist in it. */
function inAssault(f, count) {
  assert.equal(f.player.getLocation().getZ(), 2, "in the hall");
  assert.ok(f.player.getPrivateArea(), "in a scene of their own");
  assert.equal(everyCultist(f).length, count, "one wave");
  assert.equal(cultists(f).length, count, "all of it in the player's scene");
}

test("a login outside places no cultists; the entrance leads back to the saved wave, and it can be won", async (t) => {
  const f = saved(t, STAGE_WAVES, OUTSIDE, WAVES);
  assert.equal(everyCultist(f).length, 0);
  await enter(f);
  inAssault(f, 4);
  for (const npc of cultists(f)) kill(f, npc);
  for (let i = 0; i < 20 && h.stage(f) !== STAGE_WAVES_WON; i++) h.tick(f);
  assert.equal(h.stage(f), STAGE_WAVES_WON);
});

test("a player the first wave killed goes back in to that wave, once", async (t) => {
  const f = h.actor(t, { stage: STAGE_CRYPT, at: OUTSIDE, done: ["the_heart_of_darkness", "perilous_moons"] });
  await enter(f);
  inAssault(f, 4);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  for (let i = 0; i < 40 && (f.player.getHitpoints() <= 0 || f.player.isDyingFunction?.()); i++) h.tick(f);
  for (let i = 0; i < 5; i++) h.tick(f);
  assert.notEqual(f.player.getLocation().getZ(), 2, "respawned elsewhere");
  f.player.moveTo(new h.core.Location(...OUTSIDE));
  h.tick(f);
  await enter(f);
  inAssault(f, 4);
});

test("a cultist left over from before the login does not keep the wave from coming", async (t) => {
  const f = saved(t, STAGE_WAVES, OUTSIDE);
  // As the server knew the player before: another Player of the same name.
  const before = Object.create(f.player);
  const left = h.spawn(f, 14401, [1310, 9356, 2]);
  left.setOwner(before);
  await enter(f);
  inAssault(f, 4);
  assert.equal(left.isRegistered(), false, "it is gone");
});

test("a login in the hall takes the assault up where it was", (t) => {
  inAssault(saved(t, STAGE_WAVES, IN_HALL, 2), 3);
});

for (const [where, at] of [["outside", OUTSIDE], ["in the hall", IN_HALL]]) {
  test(`left ${where} after the waves or after Ennius, the talk that leads on plays again`, async (t) => {
    for (const stage of [STAGE_WAVES_END, STAGE_ENNIUS_DEAD]) {
      const f = saved(t, stage, at);
      if (at === OUTSIDE) await enter(f);
      assert.equal(f.player.getLocation().getZ(), 2);
      for (let i = 0; i < 12 && !h.shown(f)?.text; i++) h.tick(f);
      assert.ok(h.shown(f)?.text, `somebody speaks at ${stage}`);
    }
  });
  test(`left ${where} during his fight, Ennius is there again`, async (t) => {
    const f = saved(t, STAGE_ENNIUS, at);
    if (at === OUTSIDE) await enter(f);
    const his = [...h.core.World.getNpcs()].filter((npc) => npc?.getId?.() === ENNIUS && npc.getOwner?.() === f.player && npc.isRegistered());
    assert.equal(his.length, 1);
    assert.equal(his[0].getPrivateArea(), f.player.getPrivateArea());
    assert.ok(f.player.getPrivateArea());
  });
}

test("a logout looks only at the player's own NPCs, not at every one in the world, and takes their cultists along", (t) => {
  const f = saved(t, STAGE_WAVES, IN_HALL);
  assert.equal(everyCultist(f).length, 4);
  const npcs = h.core.World.getNpcs(), each = npcs[Symbol.iterator];
  let scans = 0;
  npcs[Symbol.iterator] = function () {
    if (/TheFinalDawn\.Quest/.test(new Error().stack)) scans++;
    return each.call(this);
  };
  t.after(() => delete npcs[Symbol.iterator]);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.equal(scans, 0);
  assert.equal(everyCultist(f).length, 0);
});

// rsprox 237/01162 (Leagues VI world) ticks 9590-9682 and 232/03128 (world 367) ticks 2273-2511: the Queen, Captain Vibia
// and the hall's defenders stand with the player, every wave opens with a red "Wave: N/6", the first with the Queen's
// shout naming the player as they are shown; the Queen's party leaves after the sixth and the kualti stay.
const ALLIES = ["14395@1313,9355", "14396@1314,9353", "14397@1309,9356", "14398@1315,9355", "14399@1312,9357",
  "14400@1316,9353", "14457@1309,9361", "14458@1312,9366", "14459@1306,9358"];
const allies = (f) => [...h.core.World.getNpcs()].filter((npc) => npc?.isRegistered?.() && npc.getId() >= 14395
  && npc.getId() <= 14459 && !CULTISTS.has(npc.getId()) && npc.getPrivateArea() === f.player.getPrivateArea())
  .map((npc) => `${npc.getId()}@${tile(npc)}`).sort();
const texts = (f) => f.messages.map((m) => m.text);

test("the hall's defenders stand with the player, and each wave is announced as live", async (t) => {
  const f = h.actor(t, { stage: STAGE_CRYPT, at: OUTSIDE, done: ["the_heart_of_darkness", "perilous_moons"] });
  f.player.setDisplayName("Shown Name");
  const NPC = h.core.NPC, forceChat = NPC.prototype.forceChat, overhead = [];
  NPC.prototype.forceChat = function (text) { overhead.push([this.getId(), text]); return forceChat.call(this, text); };
  t.after(() => { NPC.prototype.forceChat = forceChat; });
  await enter(f);
  inAssault(f, 4);
  assert.deepEqual(allies(f), ALLIES);
  const shout = "Defend the warriors, Shown Name! We can't let too many fall!";
  assert.ok(f.messages.some((m) => m.text === shout && m.type === h.core.ChatType.NPC_SAY),
    "the Queen's shout in the chatbox, as her npc_say line");
  assert.deepEqual(overhead.filter(([, text]) => text.startsWith("Defend the warriors")), [[14396, shout]],
    "and over her head");
  assert.ok(texts(f).includes("<col=ff3045>Wave: 1/6"));
  for (let wave = 2; wave <= WAVES + 1; wave++) {
    for (const npc of cultists(f)) kill(f, npc);
    for (let i = 0; i < 20 && !cultists(f).length && h.stage(f) === STAGE_WAVES; i++) h.tick(f);
    if (wave <= WAVES) assert.ok(texts(f).includes(`<col=ff3045>Wave: ${wave}/6`), `wave ${wave}`);
  }
  assert.equal(h.stage(f), STAGE_WAVES_WON);
  assert.equal(texts(f).filter((text) => text === shout).length, 1, "shouted once");
  assert.ok(!texts(f).includes("Another wave of cultists charges in!"));
  for (let i = 0; i < 2; i++) h.tick(f); // they go as the screen is dark
  assert.deepEqual(allies(f).filter((ally) => ALLIES.includes(ally)), ALLIES.filter((ally) => ally.startsWith("1445")));
});

// 03128 ticks 2511, 2617-3104 and 3235: the kualti stand in the hall after the waves, through Ennius and the talk after.
test("a login in the hall after the waves or in Ennius's fight finds the kualti there, and only them, once", (t) => {
  const kualti = ALLIES.filter((ally) => ally.startsWith("1445"));
  for (const stage of [STAGE_WAVES_END, STAGE_ENNIUS]) {
    const f = saved(t, stage, IN_HALL);
    assert.deepEqual(allies(f), kualti, `at stage ${stage}`);
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    for (let i = 0; i < 3; i++) h.tick(f);
    assert.deepEqual(allies(f), kualti, `not doubled at stage ${stage}`);
  }
});
