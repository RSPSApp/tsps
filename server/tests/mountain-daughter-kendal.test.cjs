// Run after `yarn build`: node --test tests/mountain-daughter-kendal.test.cjs
// The Kendal's cave as four public recordings show it: rsprox.com a9ef97797f5b42799d7db87cf93980b7 (t537-t725, the
// ticks below), ef167fcf0e574c6e8a2779b2f3f738b0, 3ac3fac39b014acebf189be44eec969e and 53fafec2fb674c3eb73e5a90199f92af.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "mountain_daughter";

const SHARED = 2019, FIGHTER = 1378, CORPSE = 4488, BEARHEAD = 4502, BONES = 526;
const LAIR = [2787, 10082, 0], KENDAL = [2785, 10079, 0], CORPSE_TILE = [2784, 10078], LUMBRIDGE = [3222, 3218, 0];
const VARBIT = { met: 274, unmasked: 267, challenged: 268, fighting: 269 };
const CHALLENGED = { "mountain-daughter:kendal-challenged": true };
const OPENING = ["It's just me, no one special.", "You mean a sacrifice?", "You look like a man in a bearsuit!"];
const CLOSING = ["Can I see that corpse?", "I humbly request to be given the remains.", "I will kill you myself!"];

const GROUND = () => require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");

before(async () => {
  await h.setup([[2784, 10078], [2752, 10112], [2752, 10048], [2816, 10112]], { definitions: true });
  new (require("../dist/game/definition/loader/impl/GroundItemSpawnDefinitionLoader").GroundItemSpawnDefinitionLoader)().load();
});
after(() => h.teardown());

function visitor(t, options = {}) {
  const f = h.actor(t, { stage: 30, at: LAIR, done: [], ...options });
  f.player.setHitpoints(60);
  f.player.getSkillManager().setMaxLevels(h.core.Skill.HITPOINTS, 60);
  f.hints = [];
  const sender = f.player.getPacketSender(), hint = sender.sendEntityHint.bind(sender), clear = sender.clearHintArrow.bind(sender);
  sender.sendEntityHint = (npc) => { f.hints.push(npc.getId()); return hint(npc); };
  sender.clearHintArrow = () => { f.hints.push(null); return clear(); };
  h.tick(f);
  return f;
}
const texts = (f) => f.messages.filter((m) => m.type === undefined && !/music track/.test(m.text)).map((m) => m.text);
const bit = (f, id) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === id).at(-1)?.args[1] ?? 0;
const stage = (f) => h.quest().getStage(f.player);
const fighters = () => { const all = []; for (const npc of h.core.World.getNpcs()) if (npc?.getId() === FIGHTER) all.push(npc); return all; };
const fighterOf = (f) => fighters().find((npc) => npc.isRegistered() && npc.getCombat().getTarget() === f.player);
const attack = (f, npc) => f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 2 }]);
const speech = (lines) => lines.map((l) => l.replace(/^[^:]*: /, ""));

/** One world tick with the NPC's own turn in it, and the dead taken out, as World.process gives. */
function tick(f, npc) {
  if (npc?.isRegistered()) npc.process();
  h.tick(f);
  const gone = h.core.World.getRemoveNPCQueue();
  for (const dead of gone.splice(0)) if (dead.isRegistered()) h.core.World.getNpcs().remove(dead);
}

test("one Kendal: the shared one, and none of the player's own beside him", (t) => {
  const f = visitor(t);
  f.player.moveTo(new h.core.Location(...LUMBRIDGE)); h.tick(f);
  f.player.moveTo(new h.core.Location(...LAIR)); h.tick(f);
  const mine = [];
  for (const npc of h.core.World.getNpcs()) if (npc?.getId() === 1377 || (npc && npc.getOwner() === f.player)) mine.push(npc.getId());
  assert.deepEqual(mine, []);
});

test("his talk sets each varbit with its line, and the fight waits for the player's Attack", async (t) => {
  const f = visitor(t), kendal = h.spawn(f, SHARED, KENDAL);
  await h.converse(f, () => h.talk(f, kendal), [...OPENING, ...CLOSING]);
  assert.deepEqual(Object.values(VARBIT).map((id) => bit(f, id)), [1, 1, 1, 0]);
  assert.equal(stage(f), 40);
  assert.deepEqual(texts(f), ["The time for talk is over!"]);
  assert.deepEqual(f.hints, [SHARED]);
  h.ticks(f, 5);
  assert.equal(!!fighterOf(f), false, "he does not attack by himself");

  await h.talk(f, kendal);
  assert.equal(h.shown(f), null);
  assert.deepEqual(texts(f), ["The time for talk is over!", "The time for talk is over!"], "a later Talk-to (t686)");

  await attack(f, kendal); h.tick(f);
  const npc = fighterOf(f);
  assert.equal(!!npc, true, "the player's Attack brings him");
  assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()], KENDAL.slice(0, 2), "on the shared one's tile");
  assert.deepEqual([npc.getForcedChat() ?? null, kendal.getForcedChat() ?? null], ["Grrrr.", null], "the fighter says it: varbit 269 hides the shared one");
  assert.equal(bit(f, VARBIT.fighting), 1);
  assert.deepEqual(f.hints, [SHARED, FIGHTER]);
});

test("each line's own tick: met, unmasked, the corpse shown, the challenge", async (t) => {
  const f = visitor(t), kendal = h.spawn(f, SHARED, KENDAL);
  const at = {};
  const picks = [...OPENING, ...CLOSING];
  await h.talk(f, kendal);
  for (let i = 0; i < 200 && h.shown(f); i++) {
    const line = h.shown(f);
    for (const [name, id] of Object.entries(VARBIT)) if (bit(f, id) === 1) at[name] ??= line.text;
    if (stage(f) === 40) at.stage ??= line.text;
    if (line.who === "menu") await h.choose(f, picks.shift()); else await h.continueLine(f);
  }
  assert.deepEqual(at, {
    met: "Errr... hello?",
    unmasked: "I just said you looked like a man wearing a bearsuit, I didn't know you were!",
    stage: "Yes, she does match the description I was given, it is her after all!",
    challenged: "Come and try!",
  });
});

for (const [picks, last] of [[["Hand the body over to me!"], "I will not allow you to leave!"],
  [["I humbly request to be given the remains.", "Never mind then, I'd better leave"], "I'm afraid I can't allow you to leave either. You cannot tell anyone about me."]]) {
  test(`"${picks.at(-1)}" is a challenge too`, async (t) => {
    const f = visitor(t, { attributes: { "mountain-daughter:kendal-unmasked": true } }), kendal = h.spawn(f, SHARED, KENDAL);
    const said = speech(await h.converse(f, () => h.talk(f, kendal), ["Can I see that corpse?", ...picks]));
    assert.equal(said[0], "So what are you doing here, pretending to be a god?", "the wiki's resume point");
    assert.equal(said.at(-1), last);
    assert.equal(bit(f, VARBIT.challenged), 1);
    assert.deepEqual(texts(f), ["The time for talk is over!"]);
  });
}

test("an old save at stage 40 talks on from the unmasking, and can still open the fight", async (t) => {
  const f = visitor(t, { stage: 40 }), kendal = h.spawn(f, SHARED, KENDAL);
  assert.deepEqual([bit(f, VARBIT.met), bit(f, VARBIT.unmasked), bit(f, VARBIT.challenged), bit(f, VARBIT.fighting)], [1, 1, 0, 0]);
  const said = speech(await h.converse(f, () => h.talk(f, kendal), CLOSING));
  assert.equal(said[0], "So what are you doing here, pretending to be a god?");
  await attack(f, kendal); h.tick(f);
  assert.equal(!!fighterOf(f), true);
});

test("Attack before the talk: his warning, no fight", async (t) => {
  const f = visitor(t), kendal = h.spawn(f, SHARED, KENDAL);
  const cries = [];
  kendal.forceChat = (words) => cries.push(words);
  f.player.getLocalNpcs().push(kendal); // in view
  await attack(f, kendal); h.tick(f);
  assert.deepEqual(cries, [`Do not attack me, puny mortal ${f.player.getUsername()}!`], "said over his head, as the wiki marks it");
  assert.equal(!!fighterOf(f), false);
  assert.equal(h.PM.emitCanAttack(f.player, kendal), false);
});

async function fight(t, options = {}) {
  const f = visitor(t, { stage: 40, attributes: CHALLENGED, ...options }), kendal = h.spawn(f, SHARED, KENDAL);
  await attack(f, kendal); h.tick(f);
  const npc = fighterOf(f);
  assert.equal(!!npc, true);
  return { f, kendal, npc };
}

test("his first swing comes three ticks after he appears (t691-t694)", async (t) => {
  const { f, npc } = await fight(t, { at: [2787, 10080, 0] });
  const swings = [], animate = npc.performAnimation.bind(npc);
  npc.performAnimation = (a) => { swings.push([f.tick, a.getId()]); return animate(a); };
  const from = f.tick;
  for (let i = 0; i < 6 && !swings.length; i++) tick(f, npc);
  assert.deepEqual(swings[0], [from + 3, 1760]);
});

for (const how of ["the player's hit", "a recoil"]) {
  test(`killed by ${how}: stage, bearhead and message with his death animation, bones two ticks on (t711-t713)`, async (t) => {
    const { f, npc } = await fight(t);
    let died = null;
    const animate = npc.performAnimation.bind(npc);
    npc.performAnimation = (a) => { if (a.getId() === 1759) died = f.tick; return animate(a); };
    if (how === "the player's hit") npc.getCombat().addDamage(f.player, 50);
    npc.setHitpoints(0);
    for (let i = 0; i < 6 && died === null; i++) h.tick(f);
    assert.ok(died !== null);
    assert.equal(f.messages.find((m) => /trophy/.test(m.text))?.tick, died);
    assert.equal(stage(f), 50);
    assert.equal(f.player.getInventory().getAmount(BEARHEAD), 1);
    assert.equal(f.hints.at(-1), null);
    for (let i = 0; i < 4; i++) tick(f);
    const { ItemOnGroundManager: ground } = GROUND();
    assert.deepEqual(ground.ownedBy(f.player.getUsername()).map((g) => g.getItem().getId()).filter((id) => id !== CORPSE),
      how === "a recoil" ? [] : [BONES]);
    assert.equal(bit(f, VARBIT.fighting), 1, "the shared one stays hidden");
    assert.equal(!!fighterOf(f), false);
  });
}

test("a full pack: the bearhead falls at the player's feet", async (t) => {
  const { f, npc } = await fight(t, { items: Array(28).fill(BONES) });
  npc.setHitpoints(0);
  h.ticks(f, 6);
  const { ItemOnGroundManager } = GROUND();
  assert.equal(ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((g) => g.getItem().getId() === BEARHEAD).length, 1);
});

for (const [how, leave] of [
  ["a teleport", (f) => f.player.moveTo(new h.core.Location(...LUMBRIDGE))],
  ["a death", (f) => { f.player.setHitpoints(0); f.player.appendDeath(); }],
  ["a logout", (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() })],
]) {
  test(`${how} in the fight takes him away, and the shared one can be attacked again`, async (t) => {
    const { f, npc, kendal } = await fight(t);
    leave(f); h.tick(f);
    for (let i = 0; how === "a death" && i < 10 && npc.isRegistered(); i++) h.tick(f); // until the respawn
    assert.equal(npc.isRegistered(), false);
    assert.equal(bit(f, VARBIT.fighting), 0);
    assert.equal(stage(f), 40);
    if (how === "a logout") return;
    f.player.moveTo(new h.core.Location(...LAIR)); h.tick(f);
    await attack(f, kendal); h.tick(f);
    assert.equal(!!fighterOf(f), true);
  });
}

test("a second player sees him, is told he has no quarrel with them, and has a fight of their own", async (t) => {
  const { f, npc, kendal } = await fight(t);
  const other = visitor(t, { stage: 40, attributes: CHALLENGED });
  assert.equal(npc.canBeObservedBy(other.player), true);
  await attack(other, npc);
  for (let i = 0; i < 4 && !texts(other).length; i++) { h.tick(other); other.player.getCombat().preMovementProcess(); other.player.getCombat().postMovementProcess(); }
  assert.equal(texts(other)[0], "This bear has no quarrel with you.");
  other.player.getCombat().reset();
  await attack(other, kendal); h.tick(other);
  const second = fighterOf(other);
  assert.equal(!!second && second !== npc, true);
  assert.equal(h.PM.emitCanAttack(second, f.player), false, "nor does theirs turn on the first player");
  npc.setHitpoints(0); h.ticks(f, 5);
  assert.deepEqual([stage(f), stage(other)], [50, 40]);
});

const take = (f) => f.connection.dispatch([{ type: "ground_item_action", itemId: CORPSE, x: CORPSE_TILE[0], y: CORPSE_TILE[1], optionIndex: 3 }]);
const corpseThere = (f) => { const { ItemOnGroundManager } = GROUND();
  return ItemOnGroundManager.getGroundItem(f.player.getUsername(), CORPSE, new h.core.Location(...CORPSE_TILE, 0), null) != null; };

/** A tick with the floor's own pass, where a taken stack leaves and its return is set. */
const turn = (f) => { h.tick(f); GROUND().ItemOnGroundManager.process(); };

for (const [name, at, words] of [["before", 30, "I did not give you permission to touch that, mortal!"], ["after", 40, "Stay away from there!"]]) {
  test(`the corpse ${name} the talk`, async (t) => {
    const f = visitor(t, { stage: at });
    f.player.moveTo(new h.core.Location(...CORPSE_TILE, 0));
    f.player.moveTo(new h.core.Location(...LUMBRIDGE)); h.tick(f);
    f.player.moveTo(new h.core.Location(...CORPSE_TILE, 0)); h.tick(f);
    assert.ok(corpseThere(f));
    await take(f);
    for (let i = 0; i < 5 && !h.shown(f); i++) h.tick(f);
    assert.equal(h.shown(f)?.text, words);
    assert.equal(f.player.getInventory().getAmount(CORPSE), 0);
  });
}

test("the corpse is still there after a long talk and a long fight", async (t) => {
  const f = visitor(t, { stage: 50, attributes: { "mountain-daughter:kendal-dead": true } });
  f.player.moveTo(new h.core.Location(...LUMBRIDGE)); h.tick(f);
  f.player.moveTo(new h.core.Location(...CORPSE_TILE, 0)); h.tick(f);
  for (let i = 0; i < 320; i++) GROUND().ItemOnGroundManager.process(); // past an ordinary stack's 300 ticks
  assert.ok(corpseThere(f));
  await take(f); for (let i = 0; i < 5 && corpseThere(f); i++) turn(f);
  assert.equal(f.player.getInventory().getAmount(CORPSE), 1);
});

for (const [when, stage, attributes] of [["before the cairn", 60, {}], ["after the quest", 70, {}]]) {
  test(`a player who has buried Asleif takes no second corpse, ${when}`, async (t) => {
    const f = visitor(t, { stage, attributes: { "mountain-daughter:kendal-dead": true, "mountain-daughter:buried": true, ...attributes } });
    f.player.moveTo(new h.core.Location(...CORPSE_TILE, 0)); h.tick(f);
    for (let i = 0; i < 8 && !corpseThere(f); i++) turn(f);
    await take(f); for (let i = 0; i < 5; i++) turn(f);
    assert.equal(f.player.getInventory().getAmount(CORPSE), 0);
    assert.ok(corpseThere(f), "left for the others");
  });
}

test("a player whose grave holds the corpse takes no second one", async (t) => {
  const f = visitor(t, { stage: 50, attributes: { "mountain-daughter:kendal-dead": true } });
  f.player.moveTo(new h.core.Location(...CORPSE_TILE, 0)); h.tick(f);
  for (let i = 0; i < 8 && !corpseThere(f); i++) turn(f);
  f.player.setAttribute("gravestones:grave", { x: 2784, y: 10070, z: 0, duration: 1500, items: [{ id: CORPSE, amount: 1, fee: 0 }] });
  await take(f); for (let i = 0; i < 5; i++) turn(f);
  assert.equal(f.player.getInventory().getAmount(CORPSE), 0);
  assert.ok(corpseThere(f));
});

test("the corpse lies there again after it is taken, and a lost one can be fetched again", async (t) => {
  const f = visitor(t, { stage: 50, attributes: { "mountain-daughter:kendal-dead": true } });
  f.player.moveTo(new h.core.Location(...LUMBRIDGE)); h.tick(f);
  f.player.moveTo(new h.core.Location(...CORPSE_TILE, 0)); h.tick(f);
  for (let i = 0; i < 8 && !corpseThere(f); i++) turn(f); // one for everybody: the test before may have it still
  const fetch = async () => { await take(f); for (let i = 0; i < 5 && corpseThere(f); i++) turn(f); };
  await fetch();
  assert.equal(f.player.getInventory().getAmount(CORPSE), 1);
  for (let i = 0; i < 8; i++) turn(f);
  assert.ok(corpseThere(f), "seven ticks later");
  await take(f); h.ticks(f, 3);
  assert.equal(texts(f).at(-1), "This must be someone else's corpse, you already have Asleif's corpse.");
  f.player.getInventory().deleteNumber(CORPSE, 1);
  await fetch();
  assert.equal(f.player.getInventory().getAmount(CORPSE), 1);
});
