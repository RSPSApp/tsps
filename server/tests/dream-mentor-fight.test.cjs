// Run after `yarn build`: node --test tests/dream-mentor-fight.test.cjs
//
// Dream Mentor's courage fight (Wiki: Dream Mentor walkthrough; Transcript:
// Dream Mentor, "Cyrisus' Courage" overhead section; Wiki: The Inadequacy,
// A Doubt): The Inadequacy roars overhead as it spawns, summons Doubts while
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

test("the Inadequacy spawns roaring, summons Doubts, and they vanish with it; Cyrisus stands by", async (t) => {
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
    assert.ok(chats.includes("Graaaaarrr!"), `its spawn roar is overhead: ${JSON.stringify(chats)}`);
    assert.equal(owned(f, BATTLE_CYRISUS_MELEE).length, 1, "battle-form Cyrisus (melee) stands in the dream");
    assert.equal(owned(f, A_DOUBT).length, 0, "no Doubt yet");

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
