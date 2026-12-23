// Run after `yarn build`: node --test tests/biohazard-headquarters.test.cjs
//
// Upstairs in the Mourner Headquarters: the cage gate and the sickest mourner, as public rsprox.com recordings on
// normal worlds show them (named at each test). Real packets, every plugin, the real transcript.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const POISONED = 6, GATE = 2058, GATE_AT = [2551, 3326], MOURNER = 9230;
const BOX = "You use the key to open the gate.", LOCKED = "The gate is locked. You need a key.";
const KEY_BOX = "The mourner drops a key as he dies.";
let I;

before(async () => {
  h.key = "biohazard";
  await h.setup([[2551, 3326]], { definitions: true });
  I = h.core.ItemIdentifiers;
  // The server's own turn: tasks, packets, steps, combat and NPCs in their real order.
  h.tick = (f) => {
    f.tick++;
    h.core.World.process();
  };
});
after(h.teardown);

const locked = (f) => f.messages.filter(({ text }) => text === LOCKED).length;
function actor(t, at, items = [], stage = POISONED) {
  const f = h.actor(t, { stage, at, items, done: ["plague_city"] });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  h.ticks(f, 2);
  return f;
}

const PRAY = "The best I can do is pray for you.";

// The Wiki's transcript; no public recording talks to him.
const SICKEST = [
  ["Just hold your breath and count to ten.", /^You're no doctor!$/],
  [PRAY, /^Pray for me\? You're no doctor/],
  ["There's nothing I can do, it's fatal.", /^You're no doctor!$/],
];
test("the sickest mourner asks for a doctor, and attacks on each answer", async (t) => {
  for (const [answer, last] of SICKEST) {
    const f = actor(t, [2550, 3327, 1]);
    const npc = h.spawn(f, MOURNER, [2551, 3327, 1]);
    const said = [];
    await h.talk(f, npc);
    for (let i = 0; i < 14 && h.shown(f); i++) {
      said.push(h.shown(f).text);
      if (h.shown(f).who === "menu") await h.choose(f, answer); else {
        assert.equal(npc.getCombat().getTarget(), null, "not before his last line is continued");
        await h.continueLine(f);
      }
    }
    assert.match(said[1], /^A doctor\? At last!/);
    assert.match(said.at(-1), last);
    assert.equal(npc.getCombat().getTarget(), f.player, answer);
  }
});

test("with the key he only wants to be left alone, and before the stew he turns the player away", async (t) => {
  for (const [stage, items, line] of [
    [POISONED, [I.KEY_2], "Sorry, I'd like to be left in peace."],
    [7, [], "Sorry, I'd like to be left in peace."],
    [5, [], "Stand back citizen, do not approach me."],
  ]) {
    const f = actor(t, [2550, 3327, 1], items, stage);
    const npc = h.spawn(f, MOURNER, [2551, 3327, 1]);
    await h.talk(f, npc);
    if (h.shown(f)?.who === "PLAYER") await h.continueLine(f);
    assert.equal(h.shown(f)?.text, line, `stage ${stage}`);
    await h.continueLine(f);
    assert.equal(npc.getCombat().getTarget(), null);
  }
});

// 3dbbd0ed20244e8bbb768da411822849 t822-825, a8eb6d7663f545469af0d2609e8a32c1 t972-976.
test("the cage gate opens with its box, and says it is locked as the box is continued", async (t) => {
  const f = actor(t, [2550, 3326, 1], [I.KEY_2]);
  await h.clickObject(f, GATE, GATE_AT);
  assert.equal(h.shown(f)?.text, BOX);
  h.ticks(f, 3);
  assert.deepEqual([f.player.getLocation().getX(), locked(f)], [2552, 0]);
  await h.continueLine(f);
  assert.deepEqual([h.shown(f), locked(f)], [null, 1]);
});

const amount = (f, id) => f.player.getInventory().getAmount(id);
const attack = (f, npc) => f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 2 }]);
const LONG_FIGHT_TICKS = 200;

/** The mourner upstairs, one hit from death, who no longer wanders. */
function sickest(f, at = [2551, 3327, 1]) {
  const npc = h.spawn(f, MOURNER, at);
  npc.setHitpoints(1);
  return npc;
}

function fit(f) {
  const skills = f.player.getSkillManager(), { Skill } = h.core;
  for (const skill of [Skill.HITPOINTS, Skill.ATTACK, Skill.STRENGTH]) {
    skills.setMaxLevels(skill, 99);
    skills.setCurrentLevel(skill, 99, false);
  }
}

/** Runs the fight until he is out of the world; the ticks he fell, and the key came, on. */
function fight(f, npc) {
  let fell = null, key = null;
  for (let i = 0; i < LONG_FIGHT_TICKS && (npc.isRegistered() || fell === null); i++) {
    h.tick(f);
    if (fell === null) f.player.setHitpoints(99);
    if (fell === null && npc.getHitpoints() <= 0) fell = f.tick;
    if (key === null && amount(f, I.KEY_2) > 0) key = f.tick;
  }
  h.ticks(f, 2);
  if (key === null && amount(f, I.KEY_2) > 0) key = f.tick;
  return { fell, key };
}

// a8eb6d7663f545469af0d2609e8a32c1: the last hit at t956, the key and its box at t959, with no talk first.
const KILLS = {
  "the player's own blows": async (f, npc) => attack(f, npc),
  "a ring of recoil": async (f, npc) => {
    f.player.getEquipment().setItem(h.core.Equipment.RING_SLOT, new h.core.Item(I.RING_OF_RECOIL, 1));
    await provoke(f, npc);
  },
  "Vengeance": async (f, npc) => {
    f.player.setHasVengeance(true);
    await provoke(f, npc);
  },
};

async function provoke(f, npc) {
  f.player.setAutoRetaliate(false);
  await h.talk(f, npc);
  for (let i = 0; i < 12 && h.shown(f); i++) {
    (f.log ??= []).push(h.shown(f).text);
    if (h.shown(f).who === "menu") await h.choose(f, PRAY); else await h.continueLine(f);
  }
  assert.ok(npc.getCombat().getTarget() === f.player || npc.getHitpoints() <= 0, `he attacks once told: ${JSON.stringify(f.log)} ${npc.getHitpoints()} ${npc.isRegistered()}`);
}

for (const [what, start] of Object.entries(KILLS)) {
  test(`the sickest mourner killed by ${what}: the key and its box, three ticks after`, async (t) => {
    const f = actor(t, [2550, 3327, 1], []);
    fit(f);
    const npc = sickest(f);
    await start(f, npc);
    const { fell, key } = fight(f, npc);
    assert.ok(fell !== null, "he fell");
    assert.deepEqual([amount(f, I.KEY_2), key - fell, h.shown(f)?.text], [1, 3, KEY_BOX], `fell ${fell}, key ${key}`);
  });
}

test("no key for a player whose quest does not want it, nor for one who died with him", async (t) => {
  for (const stage of [5, 16]) {
    const f = actor(t, [2550, 3327, 1], [], stage);
    fit(f);
    const npc = sickest(f);
    f.player.getEquipment().setItem(h.core.Equipment.RING_SLOT, new h.core.Item(I.RING_OF_RECOIL, 1));
    f.player.setAutoRetaliate(false);
    npc.getCombat().attack(f.player);
    assert.deepEqual([fight(f, npc).key, h.shown(f)], [null, null], `stage ${stage}`);
  }
  const f = actor(t, [2550, 3327, 1], []);
  const npc = sickest(f);
  h.core.TaskManager.submit(new h.core.CountdownTask(npc, 1, () => { f.player.appendDeath(); }));
  await attack(f, npc);
  npc.appendDeath();
  h.ticks(f, 8);
  assert.equal(amount(f, I.KEY_2), 0);
});

test("with a second player fighting him, the key is the one's who hurt him most", async (t) => {
  const f = actor(t, [2550, 3327, 1], []), other = actor(t, [2552, 3327, 1], []);
  const npc = sickest(f);
  npc.getCombat().addDamage(f.player, 12);
  npc.getCombat().addDamage(other.player, 6);
  npc.appendDeath();
  h.ticks(f, 8);
  assert.deepEqual([amount(f, I.KEY_2), amount(other, I.KEY_2)], [1, 0]);
});
