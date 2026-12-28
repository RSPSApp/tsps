// Run after `yarn build`: node --test tests/hazeel-cult-alomone.test.cjs
//
// Alomone's fight as four public rsprox.com recordings on normal worlds show it (27244c3571ca431f87a34e7dd54baf61 ticks
// 6052-6094): he turns on the player with his last line, strikes first two ticks after it is continued, and the stage
// moves on the tick he leaves the world, whatever killed him. Real packets, every plugin, the real combat.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { encodeVarbit, encodeVarp } = require("../dist/net/protocol/ClientProtocol");
const { h, HAZEEL, HIDEOUT, setup, enter, own, sentAt, play, walk } = require("./hazeel-cult-harness.cjs");

const QUEST_VARP = 223, VISIBLE = 14770, MET = 14771;
const HOSTILE = "hazeel-cult:alomone-hostile";
const STRIKE = 390, BLOCK = 388, DIE = 836;
const THREAT = "Well you won't live long enough", BEFORE_IT = "So the butler's part";
const RESPAWN_TICKS = 25;

before(setup);
after(h.teardown);

const alomone = (f) => own(f, h.core.NpcIdentifiers.ALOMONE) ?? own(f, h.core.NpcIdentifiers.ALOMONE_2);

/** A tick with the NPC's own process and the world's removals, as World.process runs them. */
function fightTick(f, npc) {
  h.tick(f);
  if (npc.isRegistered()) npc.process();
  const removed = h.core.World.getRemoveNPCQueue();
  while (removed.length) h.core.World.getNpcs().remove(removed.shift());
}

async function threatened(t, options = {}) {
  const f = enter(t, { stage: 4, at: HIDEOUT, ...options });
  const npc = alomone(f);
  npc.played = [];
  const perform = npc.performAnimation.bind(npc);
  npc.performAnimation = (animation) => { npc.played.push([f.tick, animation.getId()]); return perform(animation); };
  await h.talk(f, npc);
  return { f, npc };
}

async function provoke(t, options) {
  const { f, npc } = await threatened(t, options);
  await play(f, [], (line) => line.text.startsWith(THREAT));
  await h.continueLine(f);
  return { f, npc, continued: f.tick };
}

test("he turns on the player with his threat, not as the talk begins", async (t) => {
  const { f, npc } = await threatened(t);
  await play(f, [], (line) => line.text.startsWith(BEFORE_IT));
  assert.notEqual(npc.getNpcTransformationId(), h.core.NpcIdentifiers.ALOMONE_2);
  assert.deepEqual(sentAt(f, encodeVarbit(VISIBLE, 1)), []);
  await h.continueLine(f);
  assert.equal(npc.getNpcTransformationId(), h.core.NpcIdentifiers.ALOMONE_2);
  assert.deepEqual(sentAt(f, encodeVarbit(VISIBLE, 1)), [f.tick]);
  assert.deepEqual(sentAt(f, encodeVarbit(MET, 1)), [f.tick]);
});

test("he strikes first, two ticks after the threat is continued, with his recorded swing", async (t) => {
  const { f, npc, continued } = await provoke(t);
  for (let i = 0; i < 6; i++) fightTick(f, npc);
  assert.equal(npc.getCombat().getTarget(), f.player);
  assert.deepEqual(npc.played.slice(0, 1), [[continued + 2, STRIKE]]);
  const definition = npc.getCurrentDefinition();
  assert.deepEqual([definition.getAttackAnim(), definition.getDefenceAnim(), definition.getDeathAnim()], [STRIKE, BLOCK, DIE]);
});

test("a player who has gone by then is not struck, and finds him still hostile", async (t) => {
  const { f, npc } = await provoke(t);
  f.player.moveTo(new h.core.Location(2570, 9682, 0));
  for (let i = 0; i < 6; i++) fightTick(f, npc);
  assert.ok(!npc.getCombat().getTarget());
  assert.equal(npc.getNpcTransformationId(), h.core.NpcIdentifiers.ALOMONE_2);
  assert.equal(h.stage(f), 4);
});

test("walking off on his threat leaves him hostile without a blow", async (t) => {
  const { f, npc } = await threatened(t);
  await play(f, [], (line) => line.text.startsWith(THREAT));
  await walk(f, [2607, 9676]);
  for (let i = 0; i < 8; i++) fightTick(f, npc);
  assert.equal(h.shown(f), null);
  assert.ok(!npc.getCombat().getTarget());
  assert.equal(f.player.getAttribute(HOSTILE), true);
});

test("a player who dies meanwhile is not struck", async (t) => {
  const { f, npc } = await provoke(t);
  f.player.setHitpoints(0);
  h.ticks(f, 4);
  assert.ok(!npc.getCombat().getTarget());
});

for (const [name, kill] of [
  ["by the player", (f, npc) => npc.getCombat().addDamage(f.player, npc.getHitpoints())],
  ["with nobody credited", () => {}],
]) {
  test(`killed ${name}: the stage moves as he leaves, and he stays gone`, async (t) => {
    const { f, npc } = await provoke(t);
    kill(f, npc);
    npc.setHitpoints(0);
    if (!npc.isDyingFunction()) npc.appendDeath();
    let left = null;
    for (let i = 0; i < 12 && left === null; i++) {
      assert.equal(h.stage(f), 4, "not before he is gone");
      fightTick(f, npc);
      if (!npc.isRegistered()) left = f.tick;
    }
    assert.ok(left, "he has left the world");
    assert.equal(h.stage(f), 6);
    assert.deepEqual(sentAt(f, encodeVarp(QUEST_VARP, 6)), [left]);
    assert.deepEqual(sentAt(f, encodeVarbit(VISIBLE, 2)), [left]);
    h.ticks(f, RESPAWN_TICKS * 2);
    assert.equal(alomone(f), undefined);
  });
}

test("a hostile Alomone is hostile again after a relog", (t) => {
  const f = enter(t, { stage: 4, at: HIDEOUT, attributes: { [HOSTILE]: true } });
  assert.equal(alomone(f).getNpcTransformationId(), h.core.NpcIdentifiers.ALOMONE_2);
});

test("he does not turn on a player who joined Hazeel", (t) => {
  const f = enter(t, { stage: 7, side: HAZEEL, at: HIDEOUT, attributes: { [HOSTILE]: true } });
  assert.notEqual(alomone(f).getNpcTransformationId(), h.core.NpcIdentifiers.ALOMONE_2);
});
