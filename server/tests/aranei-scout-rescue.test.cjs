// The Aranei scout attacked by three Sanguidae, whose rescue unlocks the scouts' trips across Vampyrium.
// Real player, plugins, cache, map and deaths. From server/: node --test tests/aranei-scout-rescue.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SCOUT = 15755, SANGUIDAE = 15756, GUIDE = 15751;
const SAVED = 15446, THANKED = 15447;
const AWAY = [2658, 7770, 0], NEAR = [2658, 7789, 0];

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[2658, 7792], [2658, 7770], [2577, 7818]], { definitions: true });
});
after(() => h.teardown());

function player(t, options = {}) {
  const f = h.actor(t, { at: AWAY, stage: h.quest().completionValue, ...options });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.tick(f);
  return f;
}
function goTo(f, tile) {
  f.player.moveTo(new h.core.Location(...tile));
  h.ticks(f, 2);
}
function own(f, id) {
  const found = [];
  h.core.World.getNpcs().forEach((npc) => { if (npc?.getId() === id && npc.getOwner() === f.player) found.push(npc); });
  return found;
}
const there = (f) => [own(f, SCOUT).length, own(f, SANGUIDAE).length];
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
/** The player's killing blow and the death it starts; the world's own turn, not run here, takes the body away. */
function kill(f, npc) {
  npc.getCombat().addDamage(f.player, npc.getHitpoints());
  npc.setHitpoints(0);
  const gone = h.core.World.getRemoveNPCQueue();
  for (let i = 0; i < 12 && !gone.includes(npc); i++) h.tick(f);
  assert.ok(gone.includes(npc), "dead and gone");
  gone.splice(gone.indexOf(npc), 1);
  h.core.World.getNpcs().remove(npc);
}
test("killing all three saves the scout: his thanks, the talk, and the guides from then on", async (t) => {
  const f = player(t);
  assert.deepEqual(there(f), [0, 0], "nobody while the player is far off");
  goTo(f, NEAR);
  assert.deepEqual(there(f), [1, 3]);
  const [scout] = own(f, SCOUT);
  const shouts = [];
  const shout = scout.forceChat.bind(scout);
  scout.forceChat = (text) => { shouts.push(text); return shout(text); };
  const guide = h.spawn(f, GUIDE, [2577, 7818, 0]);
  const shown = () => guide.getContentId(f.player);
  const hidden = shown();
  const items = h.core.World.getItems().length;
  assert.deepEqual(await h.converse(f, () => h.talk(f, scout)), [], "no talk while they attack him");
  for (const left of [2, 1]) {
    kill(f, own(f, SANGUIDAE)[0]);
    assert.deepEqual([own(f, SANGUIDAE).length, varbit(f, SAVED), shouts.length], [left, 0, 0]);
  }
  kill(f, own(f, SANGUIDAE)[0]);
  assert.equal(varbit(f, SAVED), 1);
  assert.deepEqual(shouts, ["Thank you."]);
  assert.notEqual(hidden, 15752);
  assert.equal(shown(), 15752, "the guide by Sangvesti's bank shows");
  assert.equal(h.core.World.getItems().length, items, "no drops");
  assert.deepEqual(await h.converse(f, () => h.talk(f, scout)), ["PLAYER: Are you okay?",
    "Aranei: I am now. Thank you, friend. Now, I must get going, but come talk with me when we next meet. I think I might be able to repay you for your help..."]);
  h.ticks(f, 2);
  assert.deepEqual(there(f), [0, 0], "he has gone");
  goTo(f, AWAY);
  goTo(f, NEAR);
  assert.deepEqual(there(f), [0, 0], "once only");
});

test("nobody is there before the quest is complete", (t) => {
  const f = player(t, { stage: 50 });
  goTo(f, NEAR);
  assert.deepEqual(there(f), [0, 0]);
});

test("leaving, dying or logging out before the last kill starts it over", (t) => {
  for (const [how, leave] of [
    ["leaving", (f) => goTo(f, AWAY)],
    ["dying", (f) => h.PM.emitCustomEvent("player:death-began", { player: f.player, killer: null })],
    ["logging out", (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() })],
  ]) {
    const f = player(t);
    goTo(f, NEAR);
    kill(f, own(f, SANGUIDAE)[0]);
    kill(f, own(f, SANGUIDAE)[0]);
    leave(f);
    assert.deepEqual(there(f), [0, 0], how);
    assert.equal(varbit(f, SAVED), 0, how);
    goTo(f, AWAY);
    goTo(f, NEAR);
    assert.deepEqual(there(f), [1, 3], `after ${how}`);
  }
});

test("each player has their own, which others neither see nor lose", (t) => {
  const one = player(t), two = player(t);
  goTo(one, NEAR);
  goTo(two, NEAR);
  assert.deepEqual([there(one), there(two)], [[1, 3], [1, 3]]);
  for (const npc of [...own(one, SCOUT), ...own(one, SANGUIDAE)]) assert.equal(npc.canBeObservedBy(two.player), false);
  for (const npc of own(one, SANGUIDAE)) kill(one, npc);
  assert.deepEqual([varbit(one, SAVED), varbit(two, SAVED)], [1, 0]);
  assert.deepEqual(there(two), [1, 3]);
});

test("a saved player's login shows the guides, whose first talk is their thanks", async (t) => {
  const f = player(t, { at: [2574, 7818, 0], attributes: { "aranei-scout:saved": true } });
  assert.deepEqual([varbit(f, SAVED), varbit(f, THANKED)], [1, 0]);
  const guide = h.spawn(f, GUIDE, [2577, 7818, 0]);
  const first = await h.converse(f, () => h.talk(f, guide), ["I'm good, thanks."]);
  assert.match(first[0], /^PLAYER: Hi there\. You're that aranei I saved before/);
  assert.equal(varbit(f, THANKED), 1);
  const later = await h.converse(f, () => h.talk(f, guide), ["I'm good, thanks."]);
  assert.equal(later[0], "Aranei scout: Would you like me to take you to the forest?");
});
