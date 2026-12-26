// Run after `yarn build`: node --test tests/ethically-acquired-antiquities-items.test.cjs
// Ethically Acquired Antiquities' items where they are given and taken: a full pack, one gone since the talk began, a lost one.
// The full-pack and lost-item lines are the Wiki's; no public recording shows either.
const { before, after, test } = require("node:test");
const assert = require("node:assert/strict");
require("./helpers/clean-hook-log.cjs");
const E = require("./helpers/ethically-acquired.cjs");
const { h, actor, begin, step, talkTo, count, fill, until, says, at, ATTR, F, TALKS } = E;

before(E.setup);
after(() => h.teardown());

const ITEM_BOX = "ItemStatementDialogue";
/** The talk up to the step before its first item box, and what brings the box. */
async function beforeBox(t, name) {
  const steps = async (limit) => {
    const f = await begin(name), queue = [...TALKS[name][2]];
    const next = () => step(f, h.shown(f)?.who === "menu" ? queue.shift() : undefined);
    for (let i = 0; i < limit; i++) {
      if (limit === 90 && h.shown(f)?.who === ITEM_BOX) { f.leave(); return i; }
      await next();
    }
    if (limit === 90) assert.fail(`no box in ${name}`);
    t.after(() => f.leave());
    return { f, next };
  };
  return steps(await steps(90) - 1);
}
const done = (f, n = 6) => h.ticks(f, n);

for (const [name, item, stage] of [["crew", E.TATTERED, 10], ["the crew, once there is room", E.TATTERED, 10], ["the tattered sails lost", E.TATTERED, 12], ["betty", E.NOTES, 20], ["the notes lost", E.NOTES, 20]]) {
  test(`a pack filled just before the box gets nothing, no box and no further stage: ${name}`, async (t) => {
    const { f, next } = await beforeBox(t, name);
    fill(f);
    await next();
    done(f);
    assert.deepEqual([count(f, item), h.stage(f)], [0, stage]);
    assert.notEqual(h.shown(f)?.who, ITEM_BOX);
  });
  test(`with room it is given once: ${name}`, async (t) => {
    const { f, next } = await beforeBox(t, name);
    await next();
    assert.equal(h.shown(f).who, ITEM_BOX);
    assert.equal(count(f, item), 1);
  });
}

test("a full pack when the crew offers the sails: the player makes room, and asks for them the next time", async (t) => {
  const f = actor(t, { stage: 10, at: at(E.CREW) });
  fill(f);
  await talkTo(f, E.CREW);
  await until(f, says("Actually, I might need to make some space"), ["Have you seen a man with a case?", "Sure. What do you need?"]);
  await h.continueLine(f);
  assert.deepEqual([count(f, E.TATTERED), h.stage(f), h.shown(f)], [0, 10, null]);
  await talkTo(f, E.CREW);
  await until(f, says("I am, but I think I might need to make some space"), ["So, about that man with the case."]);
  await h.continueLine(f);
  f.player.getInventory().deleteNumber(E.FILLER, 1);
  await talkTo(f, E.CREW);
  await until(f, says("I am. Could I grab them now?"), ["So, about that man with the case."]);
  await until(f, (line) => line.who === ITEM_BOX);
  assert.deepEqual([count(f, E.TATTERED), h.stage(f)], [1, 12]);
});

test("the repaired sails gone before the crew's box are not handed over", async (t) => {
  const { f, next } = await beforeBox(t, "sails");
  f.player.getInventory().deleteNumber(E.SAILS, 1);
  await next();
  done(f);
  assert.deepEqual([h.stage(f), h.shown(f)], [12, null]);
});

test("Artima repairs only sails she has been given, and they go to the floor if the pack has filled since", async (t) => {
  const none = await begin("artima");
  t.after(() => none.leave());
  await until(none, says("Here you go."), ["I was hoping for some help.", "Go on then."]);
  none.player.getInventory().deleteNumber(E.TATTERED, 1);
  await h.continueLine(none);
  done(none, 16);
  assert.deepEqual([count(none, E.SAILS), h.shown(none)], [0, null]);

  const full = await begin("artima");
  t.after(() => full.leave());
  await until(full, says("Let's see... Thread"), ["I was hoping for some help.", "Go on then."]);
  assert.equal(count(full, E.TATTERED), 0);
  fill(full);
  done(full, 14);
  assert.ok(says("There we have it!")(h.shown(full)));
  const floor = h.core.ItemOnGroundManager.ownedBy(full.player.getUsername()).map((ground) => ground.getItem().getId());
  assert.deepEqual([count(full, E.SAILS), floor], [0, [E.SAILS]]);
});

test("the curator's pocket: nothing with a full pack, one key for two clicks on the same tick, and with the key The Golem's answer (8904ca58 t1078-1079)", async (t) => {
  const f = actor(t, { stage: 24, at: at(E.HAIG), done: [...E.DONE, "the_golem"] });
  fill(f);
  await talkTo(f, E.HAIG, 3);
  assert.deepEqual([count(f, E.KEY), h.shown(f), f.messages.at(-1).text], [0, null, "You don't have enough inventory space."]);
  f.player.getInventory().deleteNumber(E.FILLER, 3);
  const click = { type: "npc_option", index: E.npcs.get(E.HAIG).getIndex(), clickType: 3 };
  await f.connection.dispatch([click, click]);
  done(f, 3);
  assert.equal(count(f, E.KEY), 1);
  f.player.getPacketSender().sendInterfaceRemoval();
  E.clear(f);
  await talkTo(f, E.HAIG, 3);
  done(f, 2);
  assert.equal(count(f, E.KEY), 1);
  assert.deepEqual(f.messages.map((m) => m.text), ["You attempt to pick the curator's pocket, but he doesn't have anything of note."]);
});

// ------------------------------------------------------------------ lost for good

const WHIP = 4151;
const graves = (f) => { const held = { player: f.player, grave: null, office: [] }; h.PM.emitCustomEvent("gravestones:state", held); return held; };
/** A real death with the item: the three whips are worth more, and those are what a death keeps. */
function dieWith(f, id) {
  for (const [item, amount] of [[WHIP, 3], [id, 1]]) for (let i = 0; i < amount; i++) f.player.getInventory().add(new h.core.Item(item, 1), false);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  for (let i = 0; i < 40 && (i === 0 || f.player.isDyingReturn()); i++) h.tick(f);
  assert.deepEqual([count(f, id), graves(f).grave?.items.map((item) => item.id)], [0, [id]], "in the grave");
}
const KEPT = {
  "in the bank": (f, id) => { f.player.getBank(0).add(new h.core.Item(id, 1), false); },
  "in a gravestone": dieWith,
  "at Death's Office": (f, id) => {
    dieWith(f, id);
    f.player.getAttribute("gravestones:grave").duration = 1; // its 15 minutes are over
    for (let i = 0; i < 40 && graves(f).grave; i++) h.tick(f);
    assert.deepEqual(graves(f).office.map((item) => item.id), [id], "at the office");
  },
};
/** What gives each again, and where the player asks. */
const LOST = {
  "the tattered sails": [E.TATTERED, { stage: 12, at: at(E.CREW), attributes: { [ATTR("flags")]: F.GIVEN } }, E.CREW, 1, ["So, about that man with the case."]],
  "Betty's notes": [E.NOTES, { stage: 20, at: at(E.BETTY), attributes: { [ATTR("flags")]: F.NOTES } }, E.BETTY, 1, ["About those notes..."]],
  "the storeroom key": [E.KEY, { stage: 24, at: at(E.HAIG) }, E.HAIG, 3, []],
};
async function ask(f, [, state, npc, clickType, picks]) {
  E.place(f, state.at);
  h.ticks(f, 3);
  f.player.getPacketSender().sendInterfaceRemoval();
  await talkTo(f, npc, clickType);
  const queue = [...picks];
  for (let i = 0; i < 30 && h.shown(f); i++) {
    if (h.shown(f).who === "menu" && !queue.length) break;
    await step(f, h.shown(f).who === "menu" ? queue.shift() : undefined);
  }
}
for (const [name, lost] of Object.entries(LOST)) {
  test(`${name}, gone for good, are given again`, async (t) => {
    const f = actor(t, lost[1]);
    await ask(f, lost);
    assert.equal(count(f, lost[0]), 1);
  });
  for (const [where, keep] of Object.entries(KEPT)) test(`${name}: no second one with theirs ${where}`, async (t) => {
    const f = actor(t, lost[1]);
    keep(f, lost[0]);
    await ask(f, lost);
    assert.equal(count(f, lost[0]), 0);
  });
}

test("the reward with a full pack: Herminius waits for room (the Wiki's line), and coins filled in after his check fall at the player's feet", async (t) => {
  const f = actor(t, { stage: 36 });
  fill(f);
  await talkTo(f, E.HERMINIUS);
  await until(f, says("Oh yes, I better make some space for it."), ["About that empty display..."]);
  await h.continueLine(f);
  assert.deepEqual([h.stage(f), h.shown(f)], [36, null]);
  f.player.getInventory().deleteNumber(E.FILLER, 1);
  await talkTo(f, E.HERMINIUS);
  await until(f, says("Well, what matters is that you found it."), ["About that empty display..."]);
  fill(f);
  await h.continueLine(f);
  assert.equal(h.stage(f), 38);
  const coins = h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((ground) => ground.getItem().getId() === E.COINS);
  assert.equal(coins.reduce((sum, ground) => sum + ground.getItem().getAmount(), 0), 5000);
});

for (const [where, keep] of Object.entries(KEPT)) test(`the crew answer about repaired sails ${where}`, async (t) => {
  const f = actor(t, { stage: 12, at: at(E.CREW), attributes: { [ATTR("flags")]: F.GIVEN | F.FIXED } });
  keep(f, E.SAILS);
  E.place(f, at(E.CREW));
  h.ticks(f, 3);
  await talkTo(f, E.CREW);
  await until(f, says("Oh, yeah. You're meant"), ["So, about that man with the case."]);
  await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "Where was it that I should get them fixed?");
  assert.deepEqual([count(f, E.TATTERED), count(f, E.SAILS)], [0, 0]);
});

test("Betty's notes make room for the entire reward in a late-filled pack", async (t) => {
  const f = actor(t, { stage: 36, items: [E.NOTES] });
  await talkTo(f, E.HERMINIUS);
  await until(f, says("Well, what matters is that you found it."), ["About that empty display..."]);
  fill(f);
  await h.continueLine(f);
  assert.deepEqual([count(f, E.NOTES), count(f, E.COINS), E.progress(f).floor], [0, 5000, 0]);
});

test("Continue cannot hurry Artima and a fixed modal stops her work", async (t) => {
  const f = await begin("artima");
  t.after(() => f.leave());
  await until(f, says("Let's see... Thread"), TALKS.artima[2]);
  const first = h.shown(f).text;
  for (let i = 1; i <= 3; i++) {
    await h.continueLine(f);
    assert.equal(h.shown(f).text, first);
  }
  h.tick(f);
  assert.match(h.shown(f).text, /^Grab some/);
  const sender = f.player.getPacketSender(), target = (548 << 16) | 16;
  sender.sendSubInterface(target, 383, 0);
  h.ticks(f, 16);
  assert.deepEqual([sender.getSubInterfaceAt(target)?.groupId, count(f, E.SAILS), E.progress(f).floor], [383, 0, 0]);
});
