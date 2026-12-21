// #8835. Exercise the cache objects and chatbox packets in the order shown in
// https://youtu.be/CjuSY543Scc?t=285, including re-clicking the judge.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

before(async () => {
  h.key = "kings_ransom";
  await h.setup([[2748, 3577], [1819, 4270], [2737, 3469]]);
});
after(() => h.teardown());

function actor(t, at, stage = 30, items = [1809]) {
  return h.actor(t, { at, stage, items, done: ["murder_mystery"] });
}

for (const [id, x] of [[25748, 2740], [25750, 2741]]) {
  test("Sinclair front door " + id + " stays locked during the investigation", async t => {
    const f = actor(t, [x, 3571, 0], 10);
    await h.clickObject(f, id, [x, 3572]);
    assert.ok(f.messages.some(m => m.text === "You can't open the door, it's locked tight."));
    for (const leaf of [2740, 2741]) {
      assert.equal(h.core.RegionManager.canMove(leaf, 3572, leaf, 3573, 0, 1, 1, null), false);
    }
  });
}

for (const hasThread of [true, false]) {
  test("Pierre returns to questions " + (hasThread ? "with" : "without") + " Anna's thread", async t => {
    const f = actor(t, [2752, 3575, 0], 30, hasThread ? [1809] : []);
    const npc = h.spawn(f, 4213, [2753, 3575, 0]);
    const lines = await h.converse(f, () => h.talk(f, npc), ["Tell me about the thread."]);
    assert.equal(lines.some(line => line.includes("Anna's or David's")), hasThread);
    assert.equal(lines.some(line => line.includes("forgotten the thread")), !hasThread);
    assert.equal(h.shown(f)?.who, "menu");
  });
}

test("one opening, four witnesses, then the not guilty verdict without movement", async t => {
  const f = actor(t, [1819, 4270, 0]);
  const judge = () => h.clickObject(f, 25956, [1819, 4275]);
  for (const [choices, expected] of [
    [["Dog handler", "Ask about the poison"], 4],
    [["Butler", "Ask about the dagger"], 5],
    [["Next page", "Previous page", "Next page", "Previous page", "Next page", "Maid", "Ask about the night of the murder"], 13],
    [["Handyman", "Ask about the thread"], 15],
  ]) {
    const lines = await h.converse(f, judge, choices);
    assert.equal(lines.some(s => s.includes("court is now in session")), expected === 4);
    assert.ok(lines.some(s => s.includes("Who would you like to call")));
    if (expected === 13) assert.equal(lines.filter(s => s.includes("Mary; I'm the maid")).length, 1);
    assert.equal(f.player.getAttribute("quest.kings_ransom.rebuttal"), expected);
    assert.equal(h.stage(f), expected === 15 ? 35 : 30);
  }
  assert.ok(f.messages.some(m => m.text === "NOT GUILTY"));
});

test("a new hearing from the courthouse stairs restarts the case", async t => {
  const f = actor(t, [2737, 3470, 0]);
  f.player.setAttribute("quest.kings_ransom.rebuttal", 7);
  const lines = await h.converse(f, () => h.clickObject(f, 26017, [2737, 3469]), ["Yes, I'm ready."]);
  assert.ok(lines.some(s => s.includes("court is now in session")), JSON.stringify(lines));
  assert.equal(f.player.getAttribute("quest.kings_ransom.rebuttal"), 0);
  assert.equal(h.shown(f)?.title, "Choose your witness:");
});

test("a visitor can open the shared doors without letting an investigator through", async t => {
  const investigator = actor(t, [2741, 3572, 0], 5);
  const visitor = actor(t, [2740, 3572, 0], 0);
  h.PM.emitPlayerLogout({ player: investigator.player, username: investigator.player.getUsername() });
  assert.equal(h.core.ObjectManager.ownedObjectsShownTo(investigator.player).length, 0);
  h.PM.emitPlayerLogin({ player: investigator.player, username: investigator.player.getUsername() });
  h.ticks(investigator, 3);
  h.ticks(visitor, 3);
  const packets = [];
  const sender = investigator.player.getPacketSender();
  for (const name of ["sendObject", "sendObjectRemoval"]) {
    const send = sender[name].bind(sender);
    sender[name] = (object, ...rest) => {
      if ([25748, 25749, 25750, 25751].includes(object.getId())) packets.push([name, object.getId()]);
      return send(object, ...rest);
    };
  }
  assert.ok(investigator.player.getSession().isTileInScene(2740, 3572, 0));
  const region = h.core.RegionManager;
  const canEnter = (f, x) => region.canMove(x, 3572, x, 3573, 0, 1, 1, region.playerObjectLayer(f.player, null));
  await h.dispatch(visitor, { type: "object_option", id: 25748, x: 2740, y: 3572, clickType: 1 });
  for (let i = 0; i < 5 && !canEnter(visitor, 2740); i++) h.tick(visitor);
  for (const x of [2740, 2741]) {
    const side = x === 2740 ? 2739 : 2742;
    const foyer = f => region.canMove(x, 3573, side, 3573, 0, 1, 1, region.playerObjectLayer(f.player, null));
    assert.equal(foyer(investigator), true);
    assert.equal(foyer(visitor), false);
    assert.equal(canEnter(visitor, x), true, "visitor can enter");
    assert.equal(canEnter(investigator, x), false, "investigator cannot follow");
  }
  assert.deepEqual(packets, [], "the visitor's door update stays hidden");
  h.core.ObjectManager.onRegionChange(investigator.player, 2688, 3520);
  assert.deepEqual(packets, [["sendObject", 25748], ["sendObject", 25750]]);
  packets.length = 0;
  h.quest().setStage(investigator.player, 85);
  assert.deepEqual(packets, [["sendObjectRemoval", 25748], ["sendObject", 25749],
    ["sendObjectRemoval", 25750], ["sendObject", 25751]]);
  assert.equal(canEnter(investigator, 2741), true);
  h.ticks(visitor, 505);
  assert.equal(canEnter(visitor, 2740), false, "the shared door has closed");
});

for (const witness of ["Handyman", "Dog handler", "Butler", "Cook", "Maid", "Gardener"]) {
  test(witness + " can rebut the thread as the final evidence", async t => {
    const f = actor(t, [1819, 4270, 0]);
    f.player.setAttribute("quest.kings_ransom.rebuttal", 13);
    const page = ["Cook", "Maid", "Gardener"].includes(witness) ? ["Next page"] : [];
    const lines = await h.converse(f, () => h.clickObject(f, 25956, [1819, 4275]),
      [...page, witness, "Ask about the thread"]);
    assert.ok(lines.some(s => s.includes("who this thread belongs to")));
    assert.equal(lines.some(s => s.startsWith("Donovan:")), witness === "Handyman");
    assert.equal(lines.some(s => s.startsWith("Mary:") && s.includes("laundry")), witness === "Maid");
    assert.equal(h.stage(f), 35);
    assert.equal(f.messages.filter(m => m.text === "NOT GUILTY").length, 1);
  });
}

test("Pierre checks the thread when the question is selected", async t => {
  const f = actor(t, [2752, 3575, 0]);
  const npc = h.spawn(f, 4213, [2753, 3575, 0]);
  await h.converse(f, () => h.talk(f, npc));
  f.player.getInventory().delete(1809, 1);
  const lines = await h.converse(f, () => h.choose(f, "Tell me about the thread."));
  assert.ok(lines.some(line => line.includes("forgotten the thread")));
  assert.ok(!lines.some(line => line.includes("Anna's or David's")));
  assert.equal(h.shown(f)?.who, "menu");
});

test("a first thread rebuttal returns to questions and repeating it gives no extra credit", async t => {
  const f = actor(t, [1819, 4270, 0]);
  for (const witness of ["Cook", "Gardener", "Maid"]) {
    await h.converse(f, () => h.clickObject(f, 25956, [1819, 4275]),
      ["Next page", witness, "Ask about the thread"]);
    assert.equal(f.player.getAttribute("quest.kings_ransom.rebuttal"), 2);
    assert.equal(h.stage(f), 30);
    assert.match(h.shown(f)?.text, /Ask about the thread/);
  }
  await h.converse(f, () => h.choose(f, "Ask about the night of the murder"));
  assert.equal(f.player.getAttribute("quest.kings_ransom.rebuttal"), 10);
});

test("exiting during court entry cancels the opening", async t => {
  const f = actor(t, [2737, 3470, 0]);
  await h.clickObject(f, 26017, [2737, 3469]);
  await h.choose(f, "Yes, I'm ready.");
  await h.clickObject(f, 26042, [1819, 4268]);
  h.ticks(f, 4);
  assert.equal(f.player.getLocation().getY(), 3470);
  assert.equal(h.shown(f), null);
});

test("leaving before the witness speaks cancels testimony", async t => {
  const f = actor(t, [1819, 4270, 0]);
  await h.converse(f, () => h.clickObject(f, 25956, [1819, 4275]), ["Next page"]);
  await h.choose(f, "Maid");
  f.player.moveTo(new h.core.Location(3222, 3222, 0));
  h.ticks(f, 8);
  assert.equal(h.shown(f), null);
});

test("a missing thread gives no credit and leaves the questions available", async t => {
  const f = actor(t, [1819, 4270, 0], 30, []);
  await h.converse(f, () => h.clickObject(f, 25956, [1819, 4275]), ["Handyman", "Ask about the thread"]);
  assert.equal(f.player.getAttribute("quest.kings_ransom.rebuttal") || 0, 0);
  assert.match(h.shown(f)?.text, /Ask about the thread/);
  assert.ok(!f.messages.some(m => m.text.includes("show them the thread")));
});

for (const exit of [true, false]) {
  test("interrupt the fourth rebuttal by " + (exit ? "leaving" : "clicking the judge"), async t => {
    const f = actor(t, [1819, 4269, 0]);
    f.player.setAttribute("quest.kings_ransom.rebuttal", 13);
    const judge = () => h.clickObject(f, 25956, [1819, 4275]);
    await h.converse(f, judge, ["Handyman"]);
    await h.choose(f, "Ask about the thread");
    for (let i = 0; i < 15 && h.shown(f); i++) await h.continueLine(f);
    assert.equal(f.player.getAttribute("quest.kings_ransom.rebuttal"), 15);
    assert.equal(h.stage(f), 30);
    if (exit) {
      await h.clickObject(f, 26042, [1819, 4268]);
      h.ticks(f, 4);
      assert.equal(f.player.getLocation().getY(), 3470);
      assert.equal(h.shown(f), null);
      assert.equal(h.stage(f), 30);
    } else {
      const lines = await h.converse(f, judge);
      assert.ok(!lines.some(line => line.includes("balloons")));
      assert.equal(f.messages.filter(m => m.text === "NOT GUILTY").length, 1);
      assert.equal(h.stage(f), 35);
    }
  });
}

test("the judge calls for order with his own chathead after Mary's testimony", async t => {
  const f = actor(t, [1819, 4270, 0]);
  await h.converse(f, () => h.clickObject(f, 25956, [1819, 4275]), ["Next page", "Maid"]);
  await h.choose(f, "Ask about the night of the murder");
  for (let i = 0; i < 15 && h.shown(f)?.text !== "Order! ORDER!"; i++) await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "Order! ORDER!");
  assert.equal(h.shown(f).npcId, 4333);
});
