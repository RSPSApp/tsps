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

// The hearing is argued from the one tile the cache leaves open at the defence's desk.
const DESK = [1821, 4271, 0];
const STAND = 4338, PROSECUTOR = 4337, ANNA = 4220, JURY = 4334;
const judge = f => () => h.clickObject(f, 25956, [1819, 4275]);
const cast = (f, id) => [...h.core.World.getNpcs()].find(npc => npc?.getId() === id && npc.getOwner?.() === f.player);
// kr_court_witness as the client last heard it, and the servant the server reads the stand as.
const onStand = f => f.calls.findLast(c => c.name === "sendVarbit" && c.args[0] === 3907)?.args[1] ?? 0;
const witness = f => cast(f, STAND)?.getCurrentDefinition(f.player)?.getId() ?? null;
// A witness is picked in the judge's menu and takes the stand once the call is read.
async function call(f, picks) {
  const lines = await h.converse(f, judge(f), picks);
  for (let i = 0; i < 6 && !onStand(f); i++) h.tick(f);
  return lines;
}
const testify = (f, picks) => h.converse(f, () => h.talk(f, cast(f, STAND)), picks);
function locAnimations(f) {
  const seen = [];
  const sender = f.player.getPacketSender();
  const send = sender.sendObjectAnimation.bind(sender);
  sender.sendObjectAnimation = (object, animation) => {
    seen.push([object.getId(), animation.getId()]);
    return send(object, animation);
  };
  return seen;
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

test("one opening, four witnesses called to the stand, then the not guilty verdict without movement", async t => {
  const f = actor(t, DESK);
  for (const [picks, called, servant, value, name, question, expected] of [
    [["Dog handler"], "dog handler", 4213, 2, "Pierre; I'm the dog handler.", "Ask about the poison", 4],
    [["Butler"], "butler", 4214, 3, "Hobbes; I am the butler.", "Ask about the dagger", 5],
    [["Next page", "Previous page", "Next page", "Previous page", "Next page", "Maid"], "maid", 4216, 5,
      "Mary; I'm the maid.", "Ask about the night of the murder", 13],
    [["Handyman"], "handyman", 4212, 1, "Donovan; I'm the handyman.", "Ask about the thread", 15],
  ]) {
    const calling = await call(f, picks);
    assert.equal(calling.some(s => s.includes("court is now in session")), expected === 4);
    assert.ok(calling.some(s => s.includes("Who would you like to call")));
    // The pick is the call alone: the witness takes the stand and says nothing until spoken to.
    assert.equal(calling.at(-1), "PLAYER: The defence calls the Sinclairs' " + called + ".");
    assert.equal(h.shown(f), null);
    assert.equal(onStand(f), value);
    assert.equal(witness(f), servant);
    const lines = await testify(f, [question]);
    assert.deepEqual(lines.slice(0, 2).map(s => s.replace(/^[^:]+: /, "")), ["What's your name and occupation?", name]);
    assert.ok(!lines.some(s => s.includes("The defence calls")), "the call is not repeated on the stand");
    assert.equal(f.player.getAttribute("quest.kings_ransom.rebuttal"), expected);
    assert.equal(h.stage(f), expected === 15 ? 35 : 30);
  }
  assert.ok(f.messages.some(m => m.text === "NOT GUILTY"));
  assert.equal(onStand(f), 0, "the stand is empty once the verdict is in");
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], DESK.slice(0, 2));
});

test("a new hearing from the courthouse stairs restarts the case", async t => {
  const f = actor(t, [2737, 3470, 0]);
  f.player.setAttribute("quest.kings_ransom.rebuttal", 7);
  const lines = await h.converse(f, () => h.clickObject(f, 26017, [2737, 3469]), ["Yes, I'm ready."]);
  assert.ok(lines.some(s => s.includes("court is now in session")), JSON.stringify(lines));
  assert.equal(f.player.getAttribute("quest.kings_ransom.rebuttal"), 0);
  assert.equal(h.shown(f)?.title, "Choose your witness:");
});

test("the hearing opens at the defence's desk with Anna, the Prosecutor and an empty stand", async t => {
  const f = actor(t, [2737, 3470, 0]);
  await h.clickObject(f, 26017, [2737, 3469]);
  await h.choose(f, "Yes, I'm ready.");
  const at = npc => [npc.getLocation().getX(), npc.getLocation().getY(), npc.getLocation().getZ()];
  assert.deepEqual(at(f.player), DESK);
  // kr_court_invis_loc 25829 and the desk shut the tile in: nothing in court is walked to.
  const region = h.core.RegionManager;
  for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
    assert.equal(region.canMove(DESK[0], DESK[1], DESK[0] + dx, DESK[1] + dy, 0, 1, 1, null), false, `${dx},${dy}`);
  }
  assert.deepEqual(at(cast(f, ANNA)), [1822, 4271, 0]);
  assert.deepEqual(at(cast(f, PROSECUTOR)), [1817, 4271, 0]);
  assert.deepEqual(at(cast(f, STAND)), [1821, 4275, 0]);
  for (const id of [ANNA, PROSECUTOR, STAND]) assert.equal(cast(f, id).isOwnerOnly?.() ?? cast(f, id).ownerOnly, true);
  assert.equal(onStand(f), 0);
  assert.equal(witness(f), null);
});

test("a second witness replaces the first, and each arrives in the quest's puff of smoke", async t => {
  const f = actor(t, DESK);
  await call(f, ["Dog handler"]);
  const puffs = [];
  const stand = cast(f, STAND);
  const perform = stand.performGraphic.bind(stand);
  stand.performGraphic = graphic => { puffs.push(graphic.getId?.() ?? graphic.id); return perform(graphic); };
  assert.equal(witness(f), 4213);
  await call(f, ["Butler"]);
  assert.equal(witness(f), 4214);
  assert.equal(cast(f, STAND), stand, "the one stand, another servant");
  assert.deepEqual(puffs, [1180]);
  // Cook and gardener have no transcribed call: they take the stand as soon as they are picked.
  for (const [name, servant] of [["Cook", 4215], ["Gardener", 4217]]) {
    const lines = await call(f, ["Next page", name]);
    assert.ok(!lines.some(s => s.includes("The defence calls")));
    assert.equal(witness(f), servant);
  }
  assert.deepEqual(puffs, [1180, 1180, 1180]);
});

test("the jury remarks on a rebuttal and nods before the judge hammers for order", async t => {
  const f = actor(t, DESK);
  const jury = h.spawn(f, JURY, [1815, 4272, 0]);
  const animated = locAnimations(f);
  await call(f, ["Dog handler"]);
  await h.converse(f, () => h.talk(f, cast(f, STAND)));
  await h.choose(f, "Ask about the poison");
  for (let i = 0; i < 10 && !jury.getForcedChat(); i++) await h.continueLine(f);
  assert.equal(jury.getForcedChat(), "Why, that's a very good argument.");
  assert.deepEqual(animated, [[25944, 6904], [25945, 6905], [25946, 6906], [25947, 6907]]);
  assert.equal(h.shown(f), null, "the remark has the room to itself");
  for (let i = 0; i < 4 && !h.shown(f); i++) h.tick(f);
  assert.equal(h.shown(f)?.text, "Order! ORDER!");
  assert.deepEqual(animated.at(-1), [25956, 6899]);
  assert.equal(animated.length, 5);
});

test("the jury's voice stays in the jury box", () => {
  // kr_jury_dummy speaks over the seated jury (locs 25944-25947); left to wander, it took the remark round the court.
  const rows = require("../data/definitions/npc-spawns.json").filter(row => row.id === JURY);
  assert.deepEqual(rows.map(row => [row.x, row.y, row.level, row.wanderRadius]), [[1815, 4272, 0, 0]]);
});

test("the Prosecutor repeats his case and Anna speaks after the verdict, both from the desk", async t => {
  const f = actor(t, DESK);
  await call(f, ["Butler"]);
  const lines = await h.converse(f, () => h.talk(f, cast(f, PROSECUTOR)));
  assert.ok(lines.some(s => s.startsWith("Prosecutor:") && s.includes("First, the dagger")), JSON.stringify(lines));
  assert.ok(!lines.some(s => s.includes("court is now in session")));
  f.player.setAttribute("quest.kings_ransom.rebuttal", 15);
  await h.converse(f, judge(f));
  assert.equal(h.stage(f), 35);
  const after = await h.converse(f, () => h.talk(f, cast(f, ANNA)));
  assert.ok(after.some(s => s.includes("I can't believe you did it. I'm free!")), JSON.stringify(after));
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], DESK.slice(0, 2));
});

test("the gate is used from the desk and the cast leaves with the player", async t => {
  const f = actor(t, DESK);
  await call(f, ["Butler"]);
  assert.equal(onStand(f), 3);
  await h.clickObject(f, 26042, [1819, 4268]);
  h.ticks(f, 4);
  assert.equal(f.player.getLocation().getY(), 3470);
  for (const id of [ANNA, PROSECUTOR, STAND]) assert.equal(cast(f, id), undefined);
  assert.equal(onStand(f), 0);
});

test("a servant at the mansion still gives their statement while another hearing has them on the stand", async t => {
  const f = actor(t, DESK);
  await call(f, ["Dog handler"]);
  const visitor = actor(t, [2752, 3575, 0]);
  const pierre = h.spawn(visitor, 4213, [2753, 3575, 0]);
  const lines = await h.converse(visitor, () => h.talk(visitor, pierre));
  assert.ok(!lines.some(s => s.includes("name and occupation")), JSON.stringify(lines));
  // And the stand belongs to its own hearing: another player's click on it is dropped.
  const other = actor(t, [1819, 4270, 0]);
  await h.talk(other, cast(f, STAND));
  assert.equal(h.shown(other), null);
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

for (const name of ["Handyman", "Dog handler", "Butler", "Cook", "Maid", "Gardener"]) {
  test(name + " can rebut the thread as the final evidence", async t => {
    const f = actor(t, DESK);
    f.player.setAttribute("quest.kings_ransom.rebuttal", 13);
    const page = ["Cook", "Maid", "Gardener"].includes(name) ? ["Next page"] : [];
    await call(f, [...page, name]);
    const lines = await testify(f, ["Ask about the thread"]);
    assert.ok(lines.some(s => s.includes("who this thread belongs to")));
    assert.equal(lines.some(s => s.startsWith("Donovan:")), name === "Handyman");
    assert.equal(lines.some(s => s.startsWith("Mary:") && s.includes("laundry")), name === "Maid");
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
  const f = actor(t, DESK);
  for (const name of ["Cook", "Gardener", "Maid"]) {
    await call(f, ["Next page", name]);
    await testify(f, ["Ask about the thread"]);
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

test("leaving before the witness takes the stand cancels the call", async t => {
  const f = actor(t, DESK);
  await h.converse(f, judge(f), ["Next page"]);
  await h.choose(f, "Maid");
  await h.continueLine(f);
  f.player.moveTo(new h.core.Location(3222, 3222, 0));
  h.ticks(f, 8);
  assert.equal(h.shown(f), null);
  assert.ok(!f.calls.some(c => c.name === "sendVarbit" && c.args[0] === 3907 && c.args[1] !== 0));
  assert.equal(cast(f, STAND), undefined);
});

test("clicking the judge while the call is still on screen calls nobody", async t => {
  const f = actor(t, DESK);
  await h.converse(f, judge(f));
  await h.choose(f, "Butler");
  assert.equal(h.shown(f)?.text, "The defence calls the Sinclairs' butler.");
  await h.converse(f, judge(f));
  h.ticks(f, 6);
  assert.equal(onStand(f), 0);
  assert.equal(h.shown(f)?.title, "Choose your witness:");
});

test("a hearing picked up inside the court gets its cast back from the judge", async t => {
  const f = actor(t, DESK);
  f.player.setAttribute("quest.kings_ransom.rebuttal", 4);
  assert.equal(cast(f, STAND), undefined);
  const lines = await call(f, ["Butler"]);
  assert.ok(!lines.some(s => s.includes("court is now in session")));
  assert.equal(witness(f), 4214);
  assert.ok(cast(f, ANNA) && cast(f, PROSECUTOR));
});

test("a missing thread gives no credit and leaves the questions available", async t => {
  const f = actor(t, DESK, 30, []);
  await call(f, ["Handyman"]);
  await testify(f, ["Ask about the thread"]);
  assert.equal(f.player.getAttribute("quest.kings_ransom.rebuttal") || 0, 0);
  assert.match(h.shown(f)?.text, /Ask about the thread/);
  assert.ok(!f.messages.some(m => m.text.includes("show them the thread")));
});

for (const exit of [true, false]) {
  test("interrupt the fourth rebuttal by " + (exit ? "leaving" : "clicking the judge"), async t => {
    const f = actor(t, DESK);
    f.player.setAttribute("quest.kings_ransom.rebuttal", 13);
    await call(f, ["Handyman"]);
    await h.converse(f, () => h.talk(f, cast(f, STAND)));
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
      const lines = await h.converse(f, judge(f));
      assert.ok(!lines.some(line => line.includes("balloons")));
      assert.equal(f.messages.filter(m => m.text === "NOT GUILTY").length, 1);
      assert.equal(h.stage(f), 35);
    }
  });
}

test("a witness spoken to once every rebuttal is in gives way to the verdict", async t => {
  const f = actor(t, DESK);
  await call(f, ["Handyman"]);
  f.player.setAttribute("quest.kings_ransom.rebuttal", 15);
  const lines = await testify(f);
  assert.ok(lines.some(s => s.includes("I believe we've heard enough.")), JSON.stringify(lines));
  assert.equal(h.stage(f), 35);
});

test("the judge calls for order with his own chathead after Mary's testimony", async t => {
  const f = actor(t, DESK);
  await call(f, ["Next page", "Maid"]);
  await h.converse(f, () => h.talk(f, cast(f, STAND)));
  await h.choose(f, "Ask about the night of the murder");
  for (let i = 0; i < 15 && h.shown(f)?.text !== "Order! ORDER!"; i++) await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "Order! ORDER!");
  assert.equal(h.shown(f).npcId, 4333);
});
