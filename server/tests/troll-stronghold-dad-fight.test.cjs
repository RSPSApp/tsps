// Run after `yarn build`: node --test tests/troll-stronghold-dad-fight.test.cjs
//
// Dad's fight, from the first Attack to his surrender, against the four public rsprox.com recordings of the quest
// (docs/quests/troll-stronghold/README.md). Real packets, whole world ticks, every plugin, cache and map;
// hits of a set size go through CombatFactory, and the played fights are fought out.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");
const { HitDamage } = require("../dist/game/content/combat/hit/HitDamage");
const { HitMask } = require("../dist/game/content/combat/hit/HitMask");

const ACCEPTED_VARBIT = 3, BEATEN_VARBIT = 5, HINT_VARBIT = 14192;
const ACCEPTED = "troll-stronghold:dad-accepted";
const ANSWER = "Tiny human brave. Dad squish!";
const YIELD = "Stop! You win. Not hurt Dad.";
const FIGHT_SOUND = 167;
const LUMBRIDGE = [3222, 3218, 0];
let core;

before(async () => {
  h.key = "troll_stronghold";
  await h.setup([[2897, 3618], [2911, 3612], [2916, 3629]], { definitions: true });
  core = h.core;
  core.CombatPoisonData.init(); // GameBuilder does this at startup
});
after(() => h.teardown());

async function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    f.tick++;
    await core.World.process();
    f.each?.();
  }
}
/** Attack, clicked and read on the next tick. */
async function attackClick(f) {
  await f.connection.dispatch([{ type: "npc_option", index: f.dad.getIndex(), clickType: 2 }]);
  await tick(f);
}
const move = (f, [x, y]) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false }]);
const varbits = (f) => f.calls.filter(({ name, args }) => name === "sendVarbit" && [ACCEPTED_VARBIT, BEATEN_VARBIT].includes(args[0]))
  .map(({ args }) => args.slice(0, 2));
const fighting = (f) => ({ dad: f.dad.getCombat().getTarget() === f.player, player: f.player.getCombat().getTarget() === f.dad });
async function continueLine(f) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 }]);
  await tick(f);
}

async function actor(t, { dad = null, ...options } = {}) {
  const f = h.actor(t, { stage: 10, at: [2905, 3612, 0], done: ["death_plateau"], ...options });
  const link = f.connection;
  f.player.getSession().setTurnPacketProcessor(() => link.processTurnPackets(), () => link.hasTurnInput(), () => link.lastQueuedWorldClick());
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.HITPOINTS]) {
    f.player.getSkillManager().setMaxLevels(skill, 99);
    f.player.getSkillManager().setCurrentLevel(skill, 99, false);
  }
  f.player.setAutoRetaliate(false);
  f.dad = dad ?? h.spawn(f, core.NpcIdentifiers.DAD, [2911, 3612, 0]);
  f.dad.__skipDefaultRespawn = true; // a killed one must not come back into the next test
  f.arrow = null;
  f.hints = [];
  f.roars = [];
  const sender = f.player.getPacketSender();
  for (const [name, note] of [
    ["sendEntityHint", (npc) => { f.arrow = npc === f.dad ? "Dad" : "another"; f.hints.push("set"); }],
    ["clearHintArrow", () => { f.arrow = null; f.hints.push("reset"); }],
    ["sendVarbit", (id, value) => { if (id === HINT_VARBIT) f.hints.push(value); }],
    ["sendAreaSound", (id, x, y) => { if (id === FIGHT_SOUND) f.roars.push([f.tick, x, y]); }],
  ]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { note(...args); return send(...args); };
  }
  await tick(f, 6); // a fresh login is busy for its first ticks
  f.calls.length = 0;
  f.hints.length = 0;
  t.after(() => { f.dad.getCombat().reset(); f.player.getCombat().reset(); });
  return f;
}
const SET = [0, "reset", 7, "set"]; // the arrow set (again): current_hint_arrow 0, reset, 7, on Dad
const GONE = [0, "reset"];
/** Melee hits of [player, damage], landing in one turn of Dad's. */
function hit(f, ...hits) {
  core.World.processCycle++;
  for (const [player, damage] of hits) {
    const pending = new PendingHit(player, f.dad, CombatFactory.getMethod(player));
    pending.setTotalDamage(damage);
    CombatFactory.executeHit(pending);
  }
  f.dad.getCombat().getHitQueue().process(core.World.getProcessCycle());
}

// ddea51bf t515, t522-523; eccb0e89 t479, t487-488; 13e499ba t7433, t7436-7437: the continue is clicked a tick before
// the line goes, and the fight starts on the tick it goes.
test("the first Attack: his answer, and the fight on the tick it is continued", async (t) => {
  const f = await actor(t, { at: [2909, 3612, 0] });
  await attackClick(f);
  assert.deepEqual(h.shown(f), { who: "Dad", text: ANSWER, npcId: core.NpcIdentifiers.DAD });
  assert.deepEqual(varbits(f), [[ACCEPTED_VARBIT, 1], [BEATEN_VARBIT, 0]]);
  await tick(f, 7);
  assert.deepEqual(fighting(f), { dad: false, player: false }, "nobody fights while the line is up");
  assert.deepEqual([f.hints, f.roars], [[], []]);
  await continueLine(f);
  assert.equal(h.shown(f), null);
  assert.deepEqual(fighting(f), { dad: true, player: true });
  assert.deepEqual(f.hints, SET);
  assert.equal(f.arrow, "Dad");
  assert.deepEqual(f.roars, [[f.tick, 2911, 3612]]);
});

// 6246aaf5 t22032-22046: the line closed by something else; Dad comes, the player stands until the next Attack.
test("closing his answer starts Dad only, on that tick, and the next Attack just attacks", async (t) => {
  const f = await actor(t);
  await attackClick(f);
  await tick(f, 2);
  await move(f, [2904, 3612]);
  await tick(f);
  assert.equal(h.shown(f), null);
  assert.deepEqual(fighting(f), { dad: true, player: false });
  assert.deepEqual(f.roars.map(([when]) => when), [f.tick]);
  await attackClick(f);
  assert.equal(h.shown(f), null, "no second answer");
  assert.equal(fighting(f).player, true);
  await tick(f, 3);
  assert.equal(f.roars.length, 1);
});

// 6246aaf5 t22030-22032: clicked from 14 tiles off, he answers on the tick the run comes within 10.
test("an Attack from 14 tiles off is answered on the tick the player comes within 10", async (t) => {
  const f = await actor(t, { at: [2897, 3618, 0] });
  f.player.setRunning(true);
  const seen = [];
  await attackClick(f);
  for (let i = 0; i < 6 && !h.shown(f); i++) {
    seen.push(f.player.getLocation().getX());
    assert.deepEqual(varbits(f), []);
    await tick(f);
  }
  assert.deepEqual(seen, [2899]);
  assert.equal(f.player.getLocation().getX(), 2901);
  assert.equal(h.shown(f).text, ANSWER);
  await tick(f, 3);
  assert.equal(f.player.getLocation().getX(), 2901, "and no step more");
});

test("taking up the challenge in his talk starts Dad the same way", async (t) => {
  const f = await actor(t, { at: [2910, 3612, 0] });
  await h.converse(f, () => h.talk(f, f.dad), ["I accept your challenge!"]);
  assert.deepEqual(varbits(f), [[ACCEPTED_VARBIT, 1], [BEATEN_VARBIT, 0]]);
  assert.deepEqual(fighting(f), { dad: true, player: false });
  assert.equal(f.arrow, "Dad");
  assert.equal(f.roars.length, 1);
});

test("before the quest is started, taking it up in his talk is not remembered", async (t) => {
  const f = await actor(t, { at: [2910, 3612, 0], stage: 0 });
  await h.converse(f, () => h.talk(f, f.dad), ["I accept your challenge!"]);
  assert.equal(fighting(f).dad, true);
  assert.equal(f.player.getAttribute(ACCEPTED) === true, false);
  assert.deepEqual(varbits(f), []);
  h.quest().setStage(f.player, 10);
  f.dad.getCombat().reset();
  await attackClick(f);
  assert.equal(h.shown(f).text, ANSWER, "so the first Attack of the quest is answered");
});

test("an Attack clicked while walking stops the walk", async (t) => {
  const f = await actor(t, { at: [2900, 3612, 0] });
  await move(f, [2907, 3612]);
  await tick(f);
  await attackClick(f);
  const at = f.player.getLocation().getX();
  await tick(f, 3);
  assert.equal(f.player.getLocation().getX(), at);
  assert.equal(h.shown(f).text, ANSWER);
});

// The bar gives ranges. Fights on with 19 or 20: ddea51bf t606, eccb0e89 t596. Gives in with 19 or 20: 13e499ba t7474; 17 to 20:
// 6246aaf5 t22137; 9 to 12: eccb0e89 t601, ddea51bf t611.
for (const [left, stops] of [[20, false], [19, true], [17, true], [10, true], [9, true]]) {
  test(`a hit that leaves him ${left} hitpoints ${stops ? "ends" : "doesn't end"} the fight`, async (t) => {
    const f = await actor(t, { at: [2910, 3612, 0], attributes: { [ACCEPTED]: true } });
    f.player.getCombat().attack(f.dad);
    f.dad.setHitpoints(left + 7);
    hit(f, [f.player, 7]);
    assert.equal(f.dad.getHitpoints(), left, "his bar shows what the hit left");
    assert.equal(h.stage(f), stops ? 20 : 10);
    assert.equal(h.shown(f)?.text, stops ? YIELD : undefined);
    if (!stops) return;
    assert.deepEqual(varbits(f).at(-1), [BEATEN_VARBIT, 1]);
    await tick(f, 2);
    assert.deepEqual(fighting(f), { dad: false, player: false });
    assert.equal(f.dad.getHitpoints(), f.dad.getMaxHitpoints(), "ready for the next challenger");
    assert.equal(h.shown(f).text, YIELD);
  });
}

/** On to the fight, from his answer; then both stand still, with no blow in the air. */
async function challenged(t, options) {
  const f = await actor(t, options);
  await attackClick(f);
  await continueLine(f);
  assert.equal(f.arrow, "Dad");
  for (let i = 0; i < 3; i++) {
    f.player.getCombat().reset();
    f.dad.getCombat().reset();
    await tick(f);
  }
  f.player.setHitpoints(99);
  f.dad.getCombat().clearDamageMap();
  f.dad.setHitpoints(f.dad.getMaxHitpoints());
  f.hints.length = 0;
  return f;
}

test("the arrow is set again on every hit, a 0 too, and not on a splash; it goes with his surrender", async (t) => {
  const f = await challenged(t);
  hit(f, [f.player, 5]);
  assert.deepEqual(f.hints.splice(0), SET);
  hit(f, [f.player, 0]);
  assert.deepEqual(f.hints.splice(0), SET);
  const splash = new PendingHit(f.player, f.dad, CombatFactory.MAGIC_COMBAT);
  splash.setTotalDamage(0);
  splash.accurate = false; // however it was rolled
  CombatFactory.executeHit(splash);
  assert.deepEqual(f.hints, []);
  f.dad.setHitpoints(22);
  hit(f, [f.player, 5]);
  assert.deepEqual(f.hints, [...SET, ...GONE]); // ddea51bf t611, eccb0e89 t601: set again on that hit, then gone
  assert.equal(f.arrow, null);
});

test("a hit big enough to kill him ends it the same way", async (t) => {
  const f = await actor(t, { at: [2910, 3612, 0], attributes: { [ACCEPTED]: true } });
  f.dad.setHitpoints(25);
  hit(f, [f.player, 40]);
  assert.equal(h.stage(f), 20);
  assert.ok(f.dad.getHitpoints() > 0);
  assert.equal(h.shown(f).text, YIELD);
});

test("several hits in one tick: one surrender, for the player who hurt him most", async (t) => {
  const f = await actor(t, { at: [2910, 3612, 0], attributes: { [ACCEPTED]: true } });
  const other = await actor(t, { at: [2910, 3613, 0], attributes: { [ACCEPTED]: true }, dad: f.dad });
  f.dad.setHitpoints(24);
  hit(f, [f.player, 6], [f.player, 3], [other.player, 4], [f.player, 30]);
  assert.deepEqual([h.stage(f), h.stage(other)], [20, 10]);
  assert.equal(h.shown(other), null);
  assert.equal(f.said.concat(h.shown(f)).filter(({ text }) => text === YIELD).length, 1);
  assert.equal(varbits(f).length, 2, "sent once");
  assert.ok(f.dad.getHitpoints() > 0);
  await tick(f, 2);
  assert.equal(f.dad.getHitpoints(), f.dad.getMaxHitpoints());
  f.dad.setHitpoints(24);
  hit(f, [other.player, 6]);
  assert.equal(h.stage(other), 20, "and he gives in to the next one");
});

test("Prepare to die! still kills him", async (t) => {
  const f = await actor(t, { at: [2910, 3612, 0], attributes: { [ACCEPTED]: true } });
  f.dad.setHitpoints(24);
  hit(f, [f.player, 6]);
  await h.converse(f, () => tick(f, 2), ["I'm not done yet! Prepare to die!"]);
  await tick(f, 2);
  assert.equal(f.dad.getHitpoints(), 0);
});

const LEAVE = {
  "a teleport": (f) => core.TeleportHandler.teleport(f.player, new core.Location(...LUMBRIDGE), core.TeleportType.NORMAL, false),
  "being moved": (f) => f.player.moveTo(new core.Location(...LUMBRIDGE)),
  "a death": (f) => f.player.setHitpoints(0),
  "a logout": (f) => {
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    f.player.setRegistered(false);
  },
};
for (const [what, leave] of Object.entries(LEAVE)) {
  test(`${what} under his answer: no fight`, async (t) => {
    const f = await actor(t);
    await attackClick(f);
    leave(f);
    await tick(f, 8);
    assert.deepEqual([fighting(f).dad, f.roars, f.arrow], [false, [], null]);
  });
}

test("leaving the arena takes the arrow away, and the next hit after coming back sets it again", async (t) => {
  const f = await challenged(t);
  f.player.moveTo(new core.Location(...LUMBRIDGE));
  await tick(f, 2);
  assert.deepEqual([f.arrow, f.hints], [null, GONE]);
  f.hints.length = 0;
  f.player.moveTo(new core.Location(2910, 3612, 0));
  await tick(f, 2);
  hit(f, [f.player, 5]);
  assert.deepEqual(f.hints, SET);
});

test("the player's tasks cancelled under his answer: the fight still starts", async (t) => {
  const f = await actor(t);
  await attackClick(f);
  core.TaskManager.cancelTasks(f.player);
  await continueLine(f);
  assert.deepEqual(fighting(f), { dad: true, player: true });
});

const wearRing = (f) => f.player.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(core.ItemIdentifiers.RING_OF_RECOIL, 1));

/** Fought out until he gives in; only what is named may hurt him. */
const FIGHTS = {
  "a weapon": async (f) => {
    f.dad.setHitpoints(21);
    await attackClick(f);
  },
  "a ring of recoil alone": async (f) => {
    wearRing(f);
    f.dad.setHitpoints(20);
  },
  "Vengeance alone": async (f) => {
    f.player.setHasVengeance(true);
    f.dad.setHitpoints(20);
  },
  poison: async (f) => {
    f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.DRAGON_DAGGER_P_PLUS_PLUS_, 1));
    f.each = () => { f.player.setHitpoints(99); f.dad.setHitpoints(f.dad.getMaxHitpoints()); };
    await attackClick(f);
    for (let i = 0; i < 200 && !f.dad.isPoisoned(); i++) await tick(f);
    assert.ok(f.dad.isPoisoned(), "the dagger poisoned him");
    f.each = () => f.player.setHitpoints(99);
    await move(f, [2904, 3614]);
    await tick(f, 3);
    assert.equal(fighting(f).player, false);
    f.dad.setHitpoints(20);
  },
};
for (const [how, fight] of Object.entries(FIGHTS)) {
  test(`he gives in to ${how}, once, and the arrow goes`, async (t) => {
    const f = await actor(t, { at: [2909, 3612, 0] });
    f.each = () => f.player.setHitpoints(99);
    await attackClick(f);
    await move(f, [2908, 3612]); // closes the line: Dad comes, the player has not swung
    await tick(f);
    await fight(f);
    for (let i = 0; i < 120 && h.stage(f) === 10; i++) await tick(f);
    assert.equal(h.stage(f), 20);
    assert.equal(varbits(f).filter(([id, value]) => id === BEATEN_VARBIT && value === 1).length, 1);
    assert.equal(f.arrow, null);
    assert.deepEqual(f.hints.slice(-2), GONE);
    await tick(f, 3);
    assert.deepEqual(fighting(f), { dad: false, player: false });
    assert.equal(f.dad.getHitpoints() > 0, true);
    assert.equal(f.roars.length, 1);
  });
}

test("two challengers: one's win leaves the other's arrow, which goes when the winner kills Dad", async (t) => {
  const f = await challenged(t, { at: [2910, 3612, 0] });
  const other = await challenged(t, { at: [2910, 3613, 0], dad: f.dad });
  f.dad.setHitpoints(24);
  hit(f, [f.player, 6]);
  assert.deepEqual([h.stage(f), h.stage(other), f.arrow, other.arrow], [20, 10, null, "Dad"]);
  other.hints.length = 0;
  await h.converse(f, () => tick(f, 2), ["I'm not done yet! Prepare to die!"]);
  assert.equal(f.dad.getHitpoints(), 0);
  await tick(f, 10);
  assert.deepEqual([other.arrow, other.hints], [null, GONE]);
});

// Dad stays on the first challenger. Ours: no public recording has two.
const TAKEN = "Someone else is fighting that.";
const told = (f) => f.messages.filter(({ text }) => text === TAKEN).length;
/** The first challenger is fighting; the second stands by, with everything sent so far forgotten. */
async function twoChallengers(t, { swings = true, ...options } = {}) {
  const f = await actor(t, { at: [2909, 3612, 0] });
  await attackClick(f);
  if (swings) await continueLine(f);
  else {
    await move(f, [2908, 3612]); // the line closed: Dad comes, and this player never hits him
    await tick(f);
  }
  const other = await actor(t, { at: [2909, 3613, 0], dad: f.dad, ...options });
  f.each = () => { for (const { player } of [f, other]) if (player.isRegistered()) player.setHitpoints(99); f.dad.setHitpoints(f.dad.getMaxHitpoints()); };
  other.each = f.each;
  await tick(f, 6);
  assert.equal(fighting(f).dad, true);
  other.messages.length = other.calls.length = 0;
  return [f, other];
}
function nothingHappened(f, other) {
  assert.ok(told(other) > 0);
  assert.equal(h.shown(other), null);
  assert.deepEqual([varbits(other), other.roars, other.arrow, h.stage(other)], [[], [], null, 10]);
  assert.deepEqual(fighting(other), { dad: false, player: false });
  assert.equal(fighting(f).dad, true, "he stays on the first");
}

for (const swings of [true, false]) {
  for (const accepted of [false, true]) {
    test(`a second player's Attack while he ${swings ? "fights" : "is after"} the first${accepted ? ", having taken up the challenge before" : ""}: refused`, async (t) => {
      const [f, other] = await twoChallengers(t, { swings, attributes: accepted ? { [ACCEPTED]: true } : {} });
      for (let i = 0; i < 3; i++) {
        await attackClick(other);
        for (let n = 0; n < 5; n++) {
          await tick(other);
          assert.equal(fighting(f).dad, true);
        }
      }
      nothingHappened(f, other);
      if (!accepted) assert.equal(other.player.getAttribute(ACCEPTED) === true, false);
      assert.equal(fighting(f).player, swings);
    });
  }
}

test("a second player taking up the challenge in his talk while he fights the first: refused", async (t) => {
  const [f, other] = await twoChallengers(t);
  await h.dispatch(other, { type: "npc_option", index: f.dad.getIndex(), clickType: 1 });
  await tick(other, 3);
  if (h.shown(other)) {
    await h.converse(other, () => {}, ["I accept your challenge!"]);
    await tick(other, 2);
    nothingHappened(f, other);
  } else assert.fail("no talk");
});

test("two answers up at once: he fights whoever closes theirs first, and the other is refused", async (t) => {
  const f = await actor(t, { at: [2909, 3612, 0] });
  const other = await actor(t, { at: [2909, 3613, 0], dad: f.dad });
  await attackClick(f);
  await attackClick(other);
  assert.deepEqual([h.shown(f).text, h.shown(other).text], [ANSWER, ANSWER]);
  await continueLine(f);
  assert.equal(fighting(f).dad, true);
  await continueLine(other);
  assert.deepEqual([h.shown(other), told(other) > 0, other.roars, other.arrow], [null, true, [], null]);
  assert.deepEqual([fighting(f).dad, fighting(other)], [true, { dad: false, player: false }]);
});

const FIRST_LEAVES = {
  ...LEAVE,
  "a win": (f) => { f.each = null; f.dad.setHitpoints(24); hit(f, [f.player, 6]); },
};
for (const [what, leave] of Object.entries(FIRST_LEAVES)) {
  test(`the first challenger gone by ${what}: the second fights him`, async (t) => {
    const [f, other] = await twoChallengers(t);
    await attackClick(other);
    assert.ok(told(other) > 0);
    f.each = other.each = () => other.player.setHitpoints(99);
    leave(f);
    await tick(other, 12); // the engine keeps him taken for 8 ticks after the last hit
    other.messages.length = 0;
    await attackClick(other);
    assert.equal(h.shown(other)?.text, ANSWER);
    await continueLine(other);
    assert.deepEqual(fighting(other), { dad: true, player: true });
    assert.deepEqual([told(other), other.arrow, other.roars.length], [0, "Dad", 1]);
  });
}

test("poison left by a player who has beaten him, or logged out, wins nothing and lets nobody kill him", async (t) => {
  for (const gone of [(f) => h.quest().setStage(f.player, 20), (f) => { f.player.setRegistered(false); t.after(() => f.player.setRegistered(true)); }]) {
    const f = await actor(t, { at: [2905, 3614, 0], attributes: { [ACCEPTED]: true } });
    gone(f);
    f.calls.length = 0;
    for (const left of [21, 4]) {
      f.dad.setHitpoints(left);
      const poison = new HitDamage(6, HitMask.GREEN);
      poison.setSource(f.player);
      f.dad.getCombat().getHitQueue().addPendingDamage([poison]);
      await tick(f);
      assert.ok(f.dad.getHitpoints() > 0);
      await tick(f, 3);
      assert.equal(f.dad.getHitpoints(), f.dad.getMaxHitpoints(), "he is ready for the next challenger");
    }
    assert.deepEqual([h.shown(f), varbits(f)], [null, []]);
  }
});

test("the challenger dying on the tick of the last hit wins, without his talk", async (t) => {
  const f = await challenged(t, { at: [2910, 3612, 0] });
  f.player.setHitpoints(0);
  f.dad.setHitpoints(22);
  const recoil = new HitDamage(5, HitMask.RED);
  recoil.setSource(f.player);
  f.dad.getCombat().getHitQueue().addPendingDamage([recoil]);
  await tick(f);
  assert.equal(h.stage(f), 20);
  assert.equal(h.shown(f), null);
  await tick(f, 12);
  assert.equal(h.stage(f), 20);
  assert.equal(f.arrow, null);
});

test("the challenger logged out on the tick of the last hit: nobody wins, and he is ready for the next", async (t) => {
  const f = await challenged(t, { at: [2910, 3612, 0] });
  f.dad.setHitpoints(22);
  const pending = new PendingHit(f.player, f.dad, CombatFactory.getMethod(f.player));
  pending.setTotalDamage(5);
  f.player.setRegistered(false);
  t.after(() => f.player.setRegistered(true));
  CombatFactory.executeHit(pending);
  f.dad.getCombat().getHitQueue().process(core.World.getProcessCycle());
  assert.equal(h.stage(f), 10);
  assert.equal(h.shown(f), null);
  for (let i = 0; i < 3; i++) await core.World.process();
  assert.equal(f.dad.getHitpoints(), f.dad.getMaxHitpoints());
});

test("the Nightmare Zone's Dads are others: none of this reaches them", async (t) => {
  const forms = ["normal", "hard"].map((difficulty) => core.CacheDefinitions.getNpcId(`nzone_troll_champion_${difficulty}`));
  assert.ok(forms.every((id) => Number.isInteger(id) && id !== core.NpcIdentifiers.DAD), String(forms));
  for (const id of new Set([...forms, core.NpcIdentifiers.DAD_2])) {
    const f = await actor(t);
    const dream = h.spawn(f, id, [2911, 3614, 0]);
    dream.setHitpoints(25);
    const at = { ...f, dad: dream };
    hit(at, [f.player, 10]);
    assert.equal(dream.getHitpoints(), 15);
    assert.deepEqual([h.stage(f), h.shown(f), f.hints], [10, null, []]);
    hit(at, [f.player, 15]);
    assert.equal(dream.getHitpoints(), 0, "a last hit kills this one");
    const event = { player: f.player, npc: dream, npcId: id, clickType: 2, handled: false };
    h.PM.emitNpcAttackOption(event);
    assert.equal(event.handled, false);
  }
});

test("the varbits at login", async (t) => {
  for (const [stage, attributes, accepted, beaten] of [[10, {}, 0, 0], [10, { [ACCEPTED]: true }, 1, 0], [20, {}, 1, 1], [50, {}, 1, 1]]) {
    const f = await actor(t, { stage, attributes });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    assert.deepEqual(varbits(f), [[ACCEPTED_VARBIT, accepted], [BEATEN_VARBIT, beaten]], `stage ${stage}`);
  }
});
