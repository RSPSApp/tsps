// World 551 rev 243 f9b30c6f79494ebc8a358e863230864c t2928–3089.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");
h.key = "a_tail_of_two_cats";
before(() => h.setup([[3193, 3406], [2919, 3560]]));
after(() => h.teardown());

const group = f => f.player.getPacketSender().getChatboxGroupId();
async function choose(f, child = 2) {
  await h.dispatch(f, { type: "dialogue_continue", widgetId: (140 << 16) | child, childIndex: -1 });
}

async function picker(t, full = false) {
  const f = h.actor(t, { stage: 30, at: [3193, 3406, 0], items: full ? Array(28).fill(1511) : [],
    done: ["gertrudes_cat", "ictlharins_little_helper"] });
  const npc = h.spawn(f, 5036, [3194, 3406, 0]);
  await h.talk(f, npc);
  await h.continueLine(f);
  recordHeads(f);
  await h.choose(f, "Talk about A Tail of Two Cats.");
  for (let i = 0; i < 15 && group(f) !== 140 && h.shown(f); i++) await h.continueLine(f);
  assert.equal(group(f), 140, JSON.stringify(f.said.slice(-3)));
  assert.equal(h.stage(f), 30);
  return f;
}

function recordHeads(f) {
  const sender = f.player.getPacketSender();
  const send = sender.sendInterfaceAnimation.bind(sender);
  f.heads = [];
  sender.sendInterfaceAnimation = (widget, id) => {
    if (widget === ((217 << 16) | 2) || widget === ((231 << 16) | 2)) f.heads.push(id);
    return send(widget, id);
  };
}

test("the nurse hat and the stage change arrive with the item box, before the vial instructions", async t => {
  const f = await picker(t);
  await choose(f);
  assert.equal(f.player.getInventory().getAmount(6548), 1);
  assert.equal(h.stage(f), 40);
  assert.equal(group(f), 193);
  assert.equal(h.shown(f).text, "The Apothecary has given you a Nurse's Hat.");
  assert.ok(f.calls.some(c => c.tick === f.tick && c.name === "sendItemOnInterfaces" &&
    c.args[0] === ((193 << 16) | 1) && c.args[1] === 6548 && c.args[2] === 400));
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^Then all you need to do/);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Haha!");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "I always wanted to be a Nurse!");
  assert.deepEqual(f.heads, [589, 615, 614, 588, 588, 614, 591, 576, 589, 589, 605, 567]);
});

test("no hat or quest progress when the backpack is full", async t => {
  const f = await picker(t, true);
  await choose(f);
  assert.equal(f.player.getInventory().getAmount(6548), 0);
  assert.equal(h.stage(f), 30);
  assert.notEqual(group(f), 193);
});

test("the doctor option grants one doctor hat and ignores a stale nurse selection", async t => {
  const f = await picker(t);
  await choose(f, 3);
  assert.equal(group(f), 193);
  assert.equal(h.shown(f).text, "The Apothecary has given you a Doctor's Hat.");
  await choose(f, 2);
  assert.equal(f.player.getInventory().getAmount(6547), 1);
  assert.equal(f.player.getInventory().getAmount(6548), 0);
  assert.equal(h.stage(f), 40);
});

test("walking away from the picker invalidates a delayed choice", async t => {
  const f = await picker(t);
  await h.dispatch(f, { type: "move", x: 3193, y: 3405, running: false });
  await choose(f);
  assert.equal(f.player.getInventory().getAmount(6548), 0);
  assert.equal(h.stage(f), 30);
});

test("an old hat picker cannot advance a player who changed stage", async t => {
  const f = await picker(t);
  h.quest().setStage(f.player, 50);
  await choose(f);
  assert.equal(f.player.getInventory().getAmount(6548), 0);
  assert.equal(h.stage(f), 50);
});

for (const full of [false, true]) {
  test("lost nurse hat grants only a fitting replacement, full pack = " + full, async t => {
    const f = h.actor(t, { stage: 40, items: full ? Array(28).fill(1511) : [], at: [3193, 3406, 0],
      attributes: { "quest.a_tail_of_two_cats.hat": 1 } });
    const npc = h.spawn(f, 5036, [3194, 3406, 0]);
    await h.converse(f, () => h.talk(f, npc), ["Talk about A Tail of Two Cats."]);
    assert.equal(f.player.getInventory().getAmount(6547), full ? 0 : 1);
    assert.equal(f.player.getInventory().getAmount(6548), 0);
    assert.equal(f.player.getAttribute("quest.a_tail_of_two_cats.hat"), full ? 1 : 0);
  });
}

test("the referral is saved on the cat's Apothecary line, not on opening the conversation", async t => {
  const f = h.actor(t, { stage: 20, at: [2919, 3560, 0],
    attributes: { "quest.a_tail_of_two_cats.chores": 8 << 6 } });
  const npc = h.spawn(f, 6202, [2918, 3560, 0]);
  await h.talk(f, npc);
  assert.match(h.shown(f).text, /Hi Unferth/);
  assert.equal(h.stage(f), 20);
  await h.dispatch(f, { type: "move", x: 2919, y: 3559, running: false });
  assert.equal(h.stage(f), 20);
  recordHeads(f);
  await h.talk(f, npc);
  for (let i = 0; i < 12; i++) {
    assert.equal(h.stage(f), 20);
    await h.continueLine(f);
  }
  assert.equal(h.shown(f).text, "I guess you're right, there is the Apothecary in Varrock.");
  assert.equal(h.stage(f), 30);
  await h.continueLine(f);
  assert.deepEqual(f.heads, [567, 600, 614, 600, 610, 614, 614, 600, 610, 601, 614, 610, 589, 588]);
});
