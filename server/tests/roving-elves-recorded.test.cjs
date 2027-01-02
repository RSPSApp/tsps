// Run after `yarn build`: node --test tests/roving-elves-recorded.test.cjs
//
// Roving Elves as two whole playthroughs recorded it (normal worlds, revision 243): A rsprox.com
// 16239b636be34ded8f45b7264502c931, B 8b0b189ed5934cf3a6957801b7901680; C 3a08f7aa52c641c597e453a8468dd901 has the start and
// D cc85f8366cbe4ddb8112c87238eb0a09 Islwyn after the quest. Real plugins, Player and session; no client ran.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const { ClientPacketId } = require("../dist/net/protocol/NativeClientPackets");

const FOREST = [2290, 3146, 0], ELF_TILE = [2291, 3146, 0];
const BY_THE_CHALICE = [2604, 9901, 0], CRYSTAL_TILE = [2604, 9902, 0];
const CRYSTAL = 5248, GROW = 1635, DIG = 830, DROP = 827, DIG_SOUND = 1747, BUSY = 12393, ISLWYN_FORM = 9051;
const DIG_TEXT = "You dig a small hole with your spade.", DROP_TEXT = "You drop the crystal seed in the hole.";
const SCROLL = 153, RATING = 983, EQUIPMENT_STATS = 84;
const HEADS = [(231 << 16) | 2, (217 << 16) | 2];
const LAST_LINE = "Now, let us know when you are ready to be taken to Arianwyn.";
const BOW = "Shields are for wimps! Give me the bow!";
h.key = "roving_elves";
let I, N;
before(async () => {
  await h.setup([FOREST, BY_THE_CHALICE]);
  ({ ItemIdentifiers: I, NpcIdentifiers: N } = h.core);
});
after(() => h.teardown());

function actor(t, options) {
  const f = h.actor(t, { done: ["regicide", "waterfall_quest"], ...options });
  f.heads = [];
  f.grown = [];
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender), grow = sender.sendObjectAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, id, ...rest) => { if (HEADS.includes(uid)) f.heads.push(id); return animate(uid, id, ...rest); };
  sender.sendObjectAnimation = (object, animation) => { f.grown.push([f.tick, object.getId(), animation.getId()]); return grow(object, animation); };
  return f;
}
/** Every chatbox of a talk with the elf: [speaker, its words, its head]. Item boxes: ["box", words, ...items]. */
async function talk(f, npcId, picks = []) {
  const npc = h.spawn(f, npcId, ELF_TILE), shown = [], left = [...picks];
  f.calls.length = 0;
  await h.talk(f, npc);
  for (let i = 0; i < 40 && h.shown(f); i++) {
    const { who } = h.shown(f);
    if (who === "menu") {
      if (!left.length) break;
      await h.choose(f, left.shift());
      continue;
    }
    const current = f.player.getDialogueManager().getCurrent();
    if (/ItemStatement/.test(who)) shown.push(["box", current.getText(), ...(current.getItemIds?.() ?? [current.getItemId()])]);
    else shown.push([who === "PLAYER" ? "player" : who, current.getText(), f.heads.at(-1)]);
    f.onBox?.(shown.at(-1));
    await h.continueLine(f);
  }
  return shown;
}
const slotOf = (f, id) => f.player.getInventory().getSlotForItemId(id);
const count = (f, id) => f.player.getInventory().getAmount(id);
const varbits = (f, id) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === id).map((c) => [c.tick, c.args[1]]);

/** The seed's "Plant", as the client sends it: IF_BUTTON2 on its inventory slot. */
function plantBytes(f) {
  const frame = Buffer.alloc(9);
  frame[0] = ClientPacketId.IF_BUTTON2;
  frame.writeInt32BE(149 << 16, 1);
  frame.writeUInt16BE(slotOf(f, I.CONSECRATION_SEED_2), 5);
  frame.writeUInt16BE(I.CONSECRATION_SEED_2, 7);
  return decodeClientPackets(frame);
}
async function clickPlant(f) {
  await f.connection.dispatch(plantBytes(f));
  f.connection.processTurnPackets();
}
function planter(t, at = BY_THE_CHALICE) {
  const f = actor(t, { stage: 4, at, items: [I.SPADE, I.CONSECRATION_SEED_2] });
  h.ticks(f, 2); // the cavern's music and its unlock
  f.tick = 0;
  for (const list of [f.calls, f.messages, f.animations]) list.length = 0;
  return f;
}
const crystals = (tile = CRYSTAL_TILE) => h.core.ObjectManager.objectsAt(new h.core.Location(...tile)).filter((o) => o.getId() === CRYSTAL).length;
const free = (f) => !f.player.getMovementQueue().isMovementBlocked() && f.player.getPacketSender().getVarbit(BUSY) !== 1;

test("the talks have the recorded words and heads", async (t) => {
  const start = await talk(actor(t, { at: FOREST }), N.ISLWYN, ["Yes."]);
  assert.deepEqual(start, [ // C t14-78; A t5201-5228 from "Maybe this human..."
    ["player", "Hello there.", 588],
    ["Islwyn", "You, you're the human that killed Tyras. Arianwyn told us about you.", 589],
    ["player", "That's me. Could you take me to Arianwyn?", 554],
    ["Islwyn", "Why should we? All you humans do is take and destroy with no care for others. We don't need your help. You've done enough damage.", 616],
    ["player", "Well I admit that I've made a few mistakes, but my intentions were good, I swear.", 589],
    ["Islwyn", "Maybe, but it's not a risk worth taking. It was the acts of humans that led to my grandmother's death. You will bring similar ruin to us.", 616],
    ["player", "Your grandmother?", 554],
    ["Islwyn", "Glarial, wife to King Baxtorian. At one time my grandparents ruled over a great elven kingdom. But your kind put an end to that.", 590],
    ["player", "Glarial? I know that name, I visited her tomb. I moved her remains to Baxtorian Falls, I thought that was where she would want to be.", 590],
    ["Islwyn", "You... you moved her into the waterfall? That... that's the perfect place for her to be.", 555],
    ["Eluned", "Maybe this human isn't as bad as you think Islwyn.", 588],
    ["Islwyn", "Maybe...", 575],
    ["Islwyn", "Very well human, we will take you to Arianwyn. But first, there is something you must do. If my grandmother has been moved, then her new tomb must be consecrated. Do this, and you will earn my trust.", 591],
    ["player", "Deal, what do I need to do?", 567],
    ["Islwyn", "I don't know the consecration process myself. You should speak with Eluned. She is wise in the ways of the ritual.", 590],
    ["player", "Will do.", 588],
  ]);
  const sent = actor(t, { at: FOREST, stage: 2 });
  assert.deepEqual(await talk(sent, N.ELUNED), [ // A t5237-5273, C t91-118
    ["player", "Hey there, Islwyn said you might be able to help me. He told me you'd know how to consecrate ground for an elven burial. I need to consecrate Glarial's new resting place.", 591],
    ["Eluned", "That I do. It is elvish tradition to plant a specially enchanted crystal seed at the graves of our ancestors. The seed will create guardians to protect the area.", 590],
    ["Eluned", "Unfortunately, the crystal seed must be tuned to the person it's protecting, a new seed won't do. But you should be able to recover the seed from her old tomb.", 590],
    ["Eluned", "I'm not very familiar with the lands to the east so I couldn't tell you where her old tomb is I'm afraid.", 555],
    ["player", "That's okay, I've been there before. It's just south east of Baxtorian Falls.", 568],
    ["Eluned", "Excellent. Now, the tomb's guardians will be protecting the seed, you'll need to defeat one of them to get it. Once you have it, return to me and I will re-enchant it.", 591],
    ["player", "Okay, I'll be back as soon as I have it.", 588],
  ]);
  assert.equal(h.stage(sent), 3, "a line with other words than the transcript's still moves the quest on");
  const done = actor(t, { at: FOREST, stage: 6, done: ["regicide", "waterfall_quest", "big_chompy_bird_hunting", "sheep_herder"] });
  for (const skill of [h.core.Skill.RANGED, h.core.Skill.THIEVING]) done.player.getSkillManager().setMaxLevel(skill, 70).setCurrentLevel(skill, 70, false);
  assert.deepEqual(await talk(done, N.ISLWYN_2, ["I'm ready."]), [ // D t1728-1742
    ["player", "Hello again.", 588],
    ["Islwyn", "Hello there. Are you ready to be taken to Arianwyn?", 567],
    ["player", "I'm ready.", 588],
    ["Islwyn", "Very well. Arianwyn will be in Lletya, Eluned can take you there.", 568],
  ]);
});

test("Eluned shows the seed, sings over it without a sound, and puts the enchanted one in its slot", async (t) => {
  const f = actor(t, { at: FOREST, stage: 3, items: [I.SPADE, I.CONSECRATION_SEED] });
  const slot = slotOf(f, I.CONSECRATION_SEED);
  const during = [];
  f.onBox = () => during.push([count(f, I.CONSECRATION_SEED), count(f, I.CONSECRATION_SEED_2), h.stage(f)]);
  assert.deepEqual(await talk(f, N.ELUNED), [ // A t5795-5822, B t2150-2178
    ["player", "Hello.", 588],
    ["Eluned", "Hello, any luck finding the consecration seed?", 588],
    ["player", "Yes, I have it here.", 588],
    ["box", "You hand the crystal seed to Eluned.", I.CONSECRATION_SEED],
    ["Eluned", "    ", 1637],
    ["player", "How odd. I can see her lips moving.... But there's no sound.", 589],
    ["box", "Eluned hands you an enchanted crystal seed.", I.CONSECRATION_SEED_2],
    ["Eluned", "Plant this seed in Glarial's new tomb, close to her remains. With it in place, she will rest in peace.", 589],
    ["player", "Okay, will do.", 588],
  ]);
  assert.deepEqual(during, [[1, 0, 3], [1, 0, 3], [1, 0, 3], [1, 0, 3], [1, 0, 3], [1, 0, 3], [0, 1, 4], [0, 1, 4], [0, 1, 4]]);
  assert.equal(slotOf(f, I.CONSECRATION_SEED_2), slot);
});

test("a player who leaves Eluned while she sings still has the seed, and she starts again", async (t) => {
  const f = actor(t, { at: FOREST, stage: 3, items: [I.CONSECRATION_SEED] });
  const npc = h.spawn(f, N.ELUNED, ELF_TILE);
  await h.talk(f, npc);
  for (let i = 0; i < 4; i++) await h.continueLine(f);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 3);
  assert.equal(count(f, I.CONSECRATION_SEED), 1);
  assert.equal(h.stage(f), 3);
  await h.converse(f, () => h.talk(f, npc));
  assert.equal(count(f, I.CONSECRATION_SEED_2), 1);
  assert.equal(h.stage(f), 4);
});

test("a full pack takes the enchanted seed", async (t) => {
  const f = actor(t, { at: FOREST, stage: 3, items: [...Array(27).fill(I.LOBSTER), I.CONSECRATION_SEED] });
  await talk(f, N.ELUNED);
  assert.equal(slotOf(f, I.CONSECRATION_SEED_2), 27);
  assert.equal(count(f, I.LOBSTER), 27);
});

test("the planting plays tick for tick as recorded (A t6339-6343, B t2366-2370)", async (t) => {
  const f = planter(t);
  await clickPlant(f);
  const state = () => [count(f, I.CONSECRATION_SEED_2), h.stage(f), crystals(), free(f)];
  const states = [state()];
  for (let i = 0; i < 4; i++) { h.tick(f); states.push(state()); }
  assert.deepEqual(states, [[1, 4, 0, false], [1, 4, 0, false], [1, 4, 1, false], [1, 4, 1, false], [0, 5, 1, true]]);
  assert.deepEqual(f.messages.map((m) => [m.tick, m.text]), [[0, DIG_TEXT], [2, DROP_TEXT]]);
  assert.deepEqual(f.animations, [{ tick: 0, id: DIG }, { tick: 2, id: DROP }]);
  assert.deepEqual(f.calls.filter((c) => c.name === "sendSoundEffect").map((c) => [c.tick, c.args[0]]), [[0, DIG_SOUND]]);
  assert.deepEqual(varbits(f, BUSY), [[0, 1], [4, 0]]);
  assert.deepEqual(f.grown, [[4, CRYSTAL, GROW]]);
  assert.equal(h.shown(f), null, "no chatbox");
  h.ticks(f, 12);
  assert.equal(crystals(), 1, "still there 12 ticks later (A t6355)");
  h.ticks(f, 12);
  assert.equal(crystals(), 0, "ours: then it goes");
});

test("a second Plant, on the same tick or during the planting, does nothing (B t2369)", async (t) => {
  const f = planter(t);
  f.player.getInventory().add(new h.core.Item(I.CONSECRATION_SEED_2, 1), false);
  await clickPlant(f);
  await clickPlant(f);
  for (let i = 0; i < 3; i++) { h.tick(f); await clickPlant(f); }
  h.ticks(f, 6);
  assert.deepEqual(f.messages.map((m) => [m.tick, m.text]), [[0, DIG_TEXT], [2, DROP_TEXT]]);
  assert.equal(count(f, I.CONSECRATION_SEED_2), 1, "one seed is planted");
  assert.equal(h.stage(f), 5);
  h.ticks(f, 20);
});

test("planting closes a window that is open and then plays out", async (t) => {
  const f = planter(t);
  f.player.getPacketSender().sendInterface(EQUIPMENT_STATS);
  await clickPlant(f);
  assert.equal(f.player.getInterfaceId(), -1);
  h.ticks(f, 4);
  assert.equal(h.stage(f), 5);
  assert.ok(free(f));
  h.ticks(f, 20);
});

test("a planting cut short at any tick keeps the seed, frees the player and leaves no crystal", async (t) => {
  for (let tick = 0; tick < 4; tick++) for (const [how, cut] of [
    ["a death", (p) => { p.setHitpoints(0); p.appendDeath(); }],
    ["a move elsewhere", (p) => p.moveTo(new h.core.Location(...FOREST))],
    ["the seed is gone", (p) => p.getInventory().deleteNumber(I.CONSECRATION_SEED_2, 1)],
  ]) {
    const f = planter(t);
    await clickPlant(f);
    h.ticks(f, tick);
    cut(f.player);
    h.ticks(f, 6);
    const where = `${how} at tick ${tick}`;
    assert.equal(h.stage(f), 4, where);
    if (how === "a move elsewhere") assert.equal(count(f, I.CONSECRATION_SEED_2), 1, where);
    assert.ok(f.player.getPacketSender().getVarbit(BUSY) !== 1, `${where}: not busy`);
    if (how !== "a death") assert.ok(free(f), `${where}: free to walk`);
    assert.equal(crystals(), 0, `${where}: no crystal`);
  }
});

test("a logout during the planting plants the seed, once", async (t) => {
  const f = planter(t);
  await clickPlant(f);
  h.tick(f);
  require("../plugins/skills/agility/ObstacleRunner.Agility").completeNow(f.player); // Agility's logout hook
  assert.equal(count(f, I.CONSECRATION_SEED_2), 0);
  assert.equal(h.stage(f), 5);
  assert.ok(free(f));
});

test("two players plant side by side, each crystal on a free tile", async (t) => {
  const a = planter(t), b = planter(t);
  await clickPlant(a);
  h.ticks(a, 2);
  await clickPlant(b);
  h.ticks(a, 2);
  h.ticks(b, 4);
  assert.deepEqual([h.stage(a), h.stage(b)], [5, 5]);
  assert.equal(crystals(), 1);
  assert.equal(crystals([2605, 9901, 0]) + crystals([2603, 9901, 0]) + crystals([2604, 9900, 0]), 1);
  h.ticks(a, 30);
  assert.equal(crystals(), 0);
});

/** Islwyn's reward talk up to the scroll: A t6548-6627, B t3031-3093. */
async function finish(t) {
  const f = actor(t, { at: FOREST, stage: 5 });
  const shown = await talk(f, N.ISLWYN, [BOW]);
  return { f, shown };
}
const open = (f) => [f.player.getInterfaceId(), f.player.getPacketSender().getChatboxGroupId()];

test("Islwyn shows the bow and the shield, and the scroll and the rating come before his last line", async (t) => {
  const { f, shown } = await finish(t);
  assert.deepEqual(shown, [
    ["player", "Hello Islwyn.", 588],
    ["Islwyn", "You have returned! Is it done?", 554],
    ["player", "It is, your grandmother's resting place has been consecrated.", 589],
    ["Islwyn", "Thank you, I admit I was wrong about you. You have showed care and compassion that I didn't think possible for a human. As promised, we will take you to Arianwyn. But first, a reward for you.", 570],
    ["box", "Islwyn shows you a crystal bow and a crystal shield.", I.CRYSTAL_BOW, I.CRYSTAL_SHIELD],
    ["Islwyn", "We elves use equipment formed out of crystal itself, far superior to your human weapons. However, the crystal does degrade with use and will eventually revert to seed.", 570],
    ["Islwyn", "Both the shield and the bow I am carrying have been used, so are not at their full potential. They should still be quite useful though.", 569],
    ["player", "Fascinating. What do you mean by 'revert to seed'?", 554],
    ["Islwyn", "All elven crystal starts as a seed. It can then be sung into various shapes through the power of the voice. Eventually, it reverts back to seed, ready for the next song.", 570],
    ["Islwyn", "Keep an eye out for an elf named Ilfeen as you wander the forest. She can chant crystal seeds into new items for you.", 569],
    ["player", "I will, thanks.", 567],
    ["Islwyn", "Anyway, I'm sure you will learn more about crystal seeds as you spend time with our kind. For now though, which one of these creations would you like?", 569],
    ["player", BOW, 588],
    ["Islwyn", "Alright. If you ever need a replacement, I can sell you another. Remember, the better the condition of crystal equipment, the more potential it has.", 590],
  ]);
  assert.equal(h.stage(f), 6);
  assert.equal(count(f, I.CRYSTAL_BOW), 1);
  assert.deepEqual(open(f), [SCROLL, RATING]);
  // B t3095: the scroll's Close. The line comes on that tick, and Continue brings its menu (t3099).
  await f.connection.dispatch([{ type: "widget_action", groupId: SCROLL, childId: 16, widgetId: (SCROLL << 16) | 16, slot: -1, buttonNum: 1 }]);
  f.connection.processTurnPackets();
  assert.equal(h.shown(f)?.text, LAST_LINE);
  assert.equal(f.heads.at(-1), 589);
  assert.equal(f.player.getInterfaceId(), -1);
  await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "I'm ready now.|Okay, see you later.");
});

test("one who walks away from the scroll does not hear the last line", async (t) => {
  const { f } = await finish(t);
  f.player.getPacketSender().sendInterfaceRemoval(); // what a walk sends
  h.ticks(f, 3);
  assert.equal(h.shown(f)?.text === LAST_LINE, false);
});

test("Islwyn in the forest offers Trade once the quest is done, also after a login (A t6627, B t3093, D t1728)", async (t) => {
  const { f } = await finish(t);
  const form = (player) => h.core.CacheDefinitions.getNpc(890).transforms[player.getPacketSender().getVarbit(ISLWYN_FORM)];
  assert.deepEqual(varbits(f, ISLWYN_FORM).map(([, value]) => value), [1]);
  assert.equal(form(f.player), N.ISLWYN_2);
  assert.ok(h.core.CacheDefinitions.getNpc(N.ISLWYN_2).actions.includes("Trade"));
  // His option on the spawn itself (890): the Wiki's prices for crystal equipment.
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 2);
  await h.talk(f, h.spawn(f, 890, ELF_TILE), 3);
  assert.match(h.shown(f)?.text ?? "", /^I'd like to buy a bow\.\|I'd like to buy a shield\./);
  for (const [stage, value] of [[5, 0], [6, 1]]) {
    const old = actor(t, { at: FOREST, stage: 0 });
    old.player.setAttribute("quest.roving_elves.stage", stage); // a save from before
    h.PM.emitPlayerLogin({ player: old.player, username: old.player.getUsername(), isNewAccount: false });
    assert.equal(old.player.getPacketSender().getVarbit(ISLWYN_FORM), value, `stage ${stage}`);
  }
});
