// Run after `yarn build`: node --test tests/dream-mentor-fight.test.cjs
//
// Dream Mentor's courage fight (Wiki: Dream Mentor walkthrough; Transcript:
// Dream Mentor, "Cyrisus' Courage" overhead section; Wiki: The Inadequacy,
// A Doubt): The Inadequacy roars overhead 10 ticks into the fight, summons Doubts while
// it lives, every Doubt vanishes when it dies, battle-form Cyrisus stands in
// the arena with the dreamer, and every exit (kill order, lectern, death,
// logout, relog) leaves no owned fight NPC behind. Real plugins, map and
// Player; entry is a login inside the arena, as the game respawns the fight.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const ENTRY = [1824, 5156, 2];
const LECTERN = 11398;
const LECTERN_TILE = [1824, 5166];
const INADEQUACY = 3473, EVERLASTING = 3474, A_DOUBT = 3477;
const BATTLE_CYRISUS_MELEE = 3463;
const FIGHT_IDS = [INADEQUACY, EVERLASTING, 3475, 3476, A_DOUBT, 3462, 3463, 3464];

const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };

before(async () => {
  h.key = "dream_mentor";
  await h.setup([[1824, 5156], [2074, 3913]], { definitions: true });
});
after(h.teardown);

/** A dreamer standing in the arena at stage 26, melee-styled. */
function dreamer(t) {
  const f = h.actor(t, {
    at: ENTRY, stage: 26, done: ["lunar_diplomacy"],
    attributes: { "quest.dream_mentor.armour-style": "melee" },
  });
  for (const skill of [h.core.Skill.ATTACK, h.core.Skill.STRENGTH, h.core.Skill.HITPOINTS]) {
    f.player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  }
  return f;
}

const owned = (f, id) => [...h.core.World.getNpcs()].filter(
  (npc) => npc.getId?.() === id && npc.getOwner?.() === f.player && npc.isRegistered?.() === true
);
const login = (f) => h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });

/** The blow that kills, as the game attributes it to the dreamer. */
function slay(f, npc) {
  npc.getCombat().addDamage(f.player, npc.getMaxHitpoints());
  npc.setHitpoints(0);
  h.ticks(f, 3);
}

test("the Inadequacy roars, summons Doubts, and they vanish with it; Cyrisus stands by", async (t) => {
  const f = dreamer(t);
  // Record overhead speech on any NPC from here on.
  const chats = [];
  const npcProto = h.core.NPC.prototype;
  const original = npcProto.forceChat;
  npcProto.forceChat = function (text) { chats.push(text); return original?.apply(this, [text]); };

  try {
    login(f);
    h.ticks(f, 3);
    const boss = owned(f, INADEQUACY);
    assert.equal(boss.length, 1, "the Inadequacy is spawned for the dreamer");
    assert.ok(!chats.includes("Graaaaarrr!"), `no roar before ten ticks (975051: the bar at t3881, the roar at t3891): ${JSON.stringify(chats)}`);
    assert.equal(owned(f, BATTLE_CYRISUS_MELEE).length, 1, "battle-form Cyrisus (melee) stands in the dream");
    assert.equal(owned(f, A_DOUBT).length, 0, "no Doubt yet");
    h.ticks(f, 8);
    assert.ok(chats.includes("Graaaaarrr!"), `its roar is overhead: ${JSON.stringify(chats)}`);

    h.ticks(f, 45);
    assert.ok(owned(f, A_DOUBT).length >= 1, "a Doubt is summoned while the Inadequacy lives");

    slay(f, boss[0]);
    assert.equal(owned(f, A_DOUBT).length, 0, "every Doubt vanishes when the Inadequacy dies");
    assert.equal(owned(f, EVERLASTING).length, 1, "the Everlasting follows");
    assert.equal(owned(f, BATTLE_CYRISUS_MELEE).length, 1, "Cyrisus remains for the next boss");

    // The lectern is the only way out, and it takes every fight NPC with it.
    // Leave is the lectern's second option (Read is the first); converse plays its talk to the choice.
    await h.converse(f, () => h.clickObject(f, LECTERN, LECTERN_TILE, 2), ["Leave"]);
    h.ticks(f, 2);
    assert.deepEqual(at(f), [2074, 3913, 0], "left by the lectern");
    for (const id of FIGHT_IDS) assert.equal(owned(f, id).length, 0, `no owned ${id} left behind`);
  } finally {
    npcProto.forceChat = original;
  }
});

test("logout takes the fight with it, a relog restarts it with fresh Doubts, and death clears it", async (t) => {
  const f = dreamer(t);
  login(f);
  h.ticks(f, 45);
  assert.ok(owned(f, INADEQUACY).length === 1 && owned(f, A_DOUBT).length >= 1, "fight running");

  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  for (const id of FIGHT_IDS) assert.equal(owned(f, id).length, 0, `logout leaves no owned ${id}`);

  login(f);
  h.ticks(f, 3);
  assert.equal(owned(f, INADEQUACY).length, 1, "the boss is respawned on relog");
  assert.equal(owned(f, BATTLE_CYRISUS_MELEE).length, 1, "Cyrisus is respawned on relog");
  assert.equal(owned(f, A_DOUBT).length, 0, "Doubts restart fresh, not carried over");

  h.PM.emitPlayerDeath({ player: f.player });
  for (const id of FIGHT_IDS) assert.equal(owned(f, id).length, 0, `death leaves no owned ${id}`);
});

// The fight values below are from rsprox_transcripts/243/975051.txt, as quoted
// in PR #10642's review (the transcript itself is not in this repository).
const COURAGE = "quest.dream_mentor.courage";

/** Ticks with the dreamer kept alive, so the fight outlasts the bosses' blows. */
/**
 * Ticks with the dreamer kept alive. The harness runs no NPC turns, so the
 * NPCs passed in take theirs here: walking, attacking, taking their hits.
 */
function endure(f, count, npcs = []) {
  for (let i = 0; i < count; i++) {
    h.ticks(f, 1);
    for (const npc of npcs) if (npc.isRegistered()) npc.process();
    f.player.setHitpoints(99);
  }
}

const blow = (attacker, target, damage) => h.PM.emitCombatHitResolved({ attacker, target, hit: {
  getTotalDamage: () => damage, isAccurate: () => damage > 0, getCombatType: () => h.core.CombatType.MELEE,
  getCombatMethod: () => null, getHandleAfterHitEffects: () => false, getHits: () => [],
} });

// 975051: roars at t3891, 3901, 3911 and 3921, each with a Doubt 4 to 5 ticks later; with four Doubts standing,
// none from t3921 to the boss's death at t3966.
test("the arena is multi-combat; roars ten ticks apart bring four walking Doubts, then he is silent", (t) => {
  const f = dreamer(t);
  const roars = [];
  const npcProto = h.core.NPC.prototype;
  const original = npcProto.forceChat;
  npcProto.forceChat = function (text) { if (text === "Graaaaarrr!") roars.push(f.tick); return original?.apply(this, [text]); };
  t.after(() => { npcProto.forceChat = original; });

  login(f);
  const start = f.tick;
  endure(f, 90);
  assert.equal(f.player.getArea()?.isMulti(f.player), true, "multi-combat in the dream");
  assert.equal(roars.length, 4, `four roars, one for each Doubt: ${roars}`);
  assert.equal(roars[0] - start, 10, `the first ten ticks into the fight: ${roars}`);
  assert.deepEqual(roars.slice(1).map((at, i) => at - roars[i]), [10, 10, 10]);
  const summoned = owned(f, A_DOUBT);
  assert.equal(summoned.length, 4, "four Doubts");
  assert.ok(summoned.every((npc) => npc.getWalkingDistance?.() !== 0), "the Doubts walk");

  // One Doubt falls: the next ten-tick check roars again and brings one more.
  summoned[0].setHitpoints(0);
  const before = roars.length;
  endure(f, 20);
  assert.equal(roars.length, before + 1, `one roar for the one missing Doubt: ${roars}`);
});

test("250 damage fills his courage; he walks to the boss, strikes once, and it empties", (t) => {
  const f = dreamer(t);
  login(f);
  endure(f, 3);
  const [boss] = owned(f, INADEQUACY);
  const [friend] = owned(f, BATTLE_CYRISUS_MELEE);

  blow(f.player, boss, 249);
  endure(f, 12, [friend]);
  assert.equal(f.player.getAttribute(COURAGE), 249);
  assert.notEqual(friend.getCombat().getTarget(), boss, "he holds back until it is full");

  blow(f.player, boss, 10);
  assert.equal(f.player.getAttribute(COURAGE), 250, "full at 250");
  let struck = null;
  for (let i = 0; i < 40 && struck === null; i++) {
    endure(f, 1, [friend, boss]);
    if (f.player.getAttribute(COURAGE) === 0) struck = i;
  }
  assert.notEqual(struck, null, "his blow lands on the boss from his own corner of the arena");
  endure(f, 8, [friend]);
  assert.notEqual(friend.getCombat().getTarget(), boss, "one blow, then he waits for the bar again");
});

test("a boss only Cyrisus hurt still falls to the next; one dying as the dreamer leaves brings none", async (t) => {
  const f = dreamer(t);
  login(f);
  endure(f, 3);
  const [boss] = owned(f, INADEQUACY);
  const [friend] = owned(f, BATTLE_CYRISUS_MELEE);
  blow(friend, boss, boss.getMaxHitpoints());
  boss.setHitpoints(0);
  h.ticks(f, 3);
  assert.equal(owned(f, EVERLASTING).length, 1, "the Everlasting follows his kill");

  // The Everlasting is dying as the dreamer leaves; its death event (NPCDeathTask) lands after the lectern took them out.
  const [next] = owned(f, EVERLASTING);
  await h.converse(f, () => h.clickObject(f, LECTERN, LECTERN_TILE, 2), ["Leave"]);
  h.ticks(f, 2);
  h.PM.emitNpcDeath({ killer: f.player, damagers: [f.player], npc: next, npcId: EVERLASTING, location: { x: 1824, y: 5144, z: 2 }, remains: null });
  h.ticks(f, 2);
  assert.deepEqual(at(f), [2074, 3913, 0], "left by the lectern");
  for (const id of FIGHT_IDS) assert.equal(owned(f, id).length, 0, `no owned ${id} after leaving`);
  assert.equal(f.player.getAttribute("quest.dream_mentor.boss-index"), 0, "the fight starts over next time");
});
