// Run after `yarn build`: node --test tests/a-ruff-situation-walks.test.cjs
//
// The stray dog's three walks. The player takes the tiles they took in each recording and she must do what she did in it, tick by
// tick: her steps, her barks, and the two who mind her on the way to the Cooks' Guild.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const X = require("./helpers/a-ruff-situation.cjs");
const WALKS = require("./helpers/a-ruff-situation-walks.cjs");
const { h, actor, own, spot, tick, click, until, says, goOn, go, text } = X;
let core;

before(async () => { ({ core } = await X.setup()); });
after(h.teardown);

/** Up to the tick the walk's stage comes on: the line that starts it is on screen. */
const START = {
  den: async (t, at) => {
    const f = actor(t, { stage: 15, at });
    await click(f, 16504);
    await until(f, says("You'd better be quick!"));
    return f;
  },
  cook: async (t, at) => {
    const f = actor(t, { stage: 30, at });
    await click(f, 16504);
    await until(f, says("What's wrong? Have you caught their scent?"));
    return f;
  },
  third: async (t, at) => {
    const f = actor(t, { stage: 75, at });
    await click(f, 16504);
    await until(f, says("The stray dog sniffs the air..."));
    await goOn(f);
    return f;
  },
};
const NEXT = { den: 25, cook: 40, third: 85 };

for (const [name, runs] of Object.entries(WALKS)) for (const { recording, from, to, start, steps, seen, faces, sequences, sounds } of runs) {
  test(`${name}: as ${recording.slice(0, 8)} t${from}-${to}`, async (t) => {
    const f = await START[name](t, [...start, 0]);
    // The stage came on with this tick's packet; the recording's tick 0.
    const initial = X.at(f); // Talk-to may have walked closer before the line.
    const zero = f.tick, tiles = new Map(steps.map(([at, x, y]) => [at, [x, y, 0]])), did = [];
    const session = f.player.getSession(), turns = [], targets = new Map();
    function observe(at) {
      const dog = own(f, 16504);
      for (const npc of [dog, own(f, 16525), own(f, 16526)]) {
        if (!npc) continue;
        const id = npc.getId(), view = session.createNpcView(npc);
        const target = view.interactionIndex === -1 ? null : view.interactionIndex;
        if (target !== null) {
          assert.equal(target, npc === dog ? f.player.getIndex() + session.constructor.PLAYER_INTERACTION_OFFSET : dog.getIndex());
          if (target !== targets.get(id)) turns.push([at, id, npc === dog ? "player" : "dog"]);
        } else if (view.faceTile && npc === dog) turns.push([at, id, view.faceTile.x, view.faceTile.y]);
        else if (targets.get(id) != null || (npc === dog && npc.getUpdateFlag().flagged(core.Flag.FACE_POSITION))) turns.push([at, id, "reset"]);
        targets.set(id, target);
        npc.resetUpdating();
      }
    }
    observe(0);
    f.player.moveTo(new core.Location(...start, 0));
    let last = spot(own(f, 16504));
    for (let at = 1; at <= to - from; at++) {
      if (at === 2) await X.proceed(f); // the talk goes on meanwhile, and ends
      tick(f);
      if (at < to - from) observe(at);
      if (tiles.has(at)) f.player.moveTo(new core.Location(...tiles.get(at)));
      const dog = own(f, 16504);
      if (dog && spot(dog).join() !== last.join()) did.push([at, ...(last = spot(dog))]);
    }
    for (const [at, kind, id, words] of f.log) if (kind === "say" && at > zero && [16504, 16525, 16526].includes(id)) did.push([at - zero, id, words]);
    const order = (rows) => rows.map((row) => row.join(" ")).sort();
    assert.deepEqual(order(did), order(seen));
    const events = (type) => f.log.filter(([at, kind]) => at > zero && kind === type).map(([at, , ...args]) => [at - zero, ...args]);
    assert.deepEqual(faces[0], [0, 16504, ...start]);
    assert.deepEqual(turns, [[0, 16504, ...initial], ...faces.slice(1)]);
    assert.deepEqual(events("animation"), sequences);
    assert.deepEqual(events("area"), sounds);
    assert.equal(h.stage(f), NEXT[name], "the stage at its end");
  });
}

test("a player who stays away: one bark, silence, another after twelve ticks, and she waits where she is", async (t) => {
  const f = await START.den(t, [...X.BANK]);
  tick(f, 11);
  go(f, [3170, 3425, 0]);
  const from = f.tick, dog = own(f, 16504);
  tick(f, 40);
  const barks = f.log.filter(([at, kind, id, words]) => at > from && kind === "say" && words === "Arf arf!").map(([at]) => at);
  assert.ok(barks.length >= 3);
  assert.deepEqual(barks.slice(1).map((at, i) => at - barks[i]), Array(barks.length - 1).fill(12));
  assert.deepEqual(spot(dog), [3180, 3419]);
  assert.equal(h.stage(f), 20);
});

test("clicked on her walks, she is to be followed, and goes on walking", async (t) => {
  for (const [stage, at, words, next] of [
    [20, [3180, 3424, 0], "Something is wrong. I should follow her and find out what she wants.", 25],
    [35, [3196, 3414, 0], "She must have caught the scent of her puppies. I should follow her.", 40],
    [80, [3131, 3436, 0], "She must have caught the scent of her puppies. I should follow her.", 85],
  ]) for (const action of [null, "Inventory tab", "coin action"]) {
    const f = actor(t, { stage, at, items: [995] });
    await click(f, 16504);
    const sender = f.player.getPacketSender(), owner = sender.getChatboxOwner();
    assert.ok(owner);
    assert.equal(sender.getChatboxGroupId(), 217);
    assert.equal(text(f), words);
    if (action) await X.CLICKS[action](f);
    tick(f, 2);
    if (action === "coin action") assert.equal(sender.getChatboxGroupId(), -1);
    else {
      assert.equal(sender.getChatboxGroupId(), 217);
      assert.equal(sender.getChatboxOwner(), owner);
      assert.equal(text(f), words);
    }
    X.follow(f, next);
  }
});

test("a walk does not take the player on with a window open, and does once it is closed", async (t) => {
  const f = actor(t, { stage: 35, at: [3196, 3414, 0] });
  await click(f, 16504);
  const near = (it) => { const [x, y] = spot(own(it, 16504)); it.player.moveTo(new core.Location(x, y, 0)); };
  for (let i = 0; i < 200 && spot(own(f, 16504)).join() !== "3148,3456"; i++) { near(f); tick(f); }
  f.player.getBank(0).open();
  tick(f, 12);
  assert.equal(h.stage(f), 35);
  assert.equal(f.player.getInterfaceId(), 12, "the bank is still open");
  f.player.getPacketSender().sendInterfaceRemoval();
  tick(f, 8);
  assert.equal(h.stage(f), 40);
});

test("the guard's line starts a walk again for one whose dog is still at the bank, after a login", async (t) => {
  const f = actor(t, { stage: 20, at: [3178, 3425, 0] });
  await click(f, 16493);
  assert.equal(text(f), "You'd better be quick! She's already on the move.");
  X.follow(f, 25);
});

/** The ends of the three walks, with the player beside her: [their stage, where she leads from, her last tile, what comes next]. */
const ENDS = { den: [20, [3178, 3425, 0], 25], cook: [35, [3196, 3414, 0], 40], third: [80, [3131, 3436, 0], 85] };
const LAST = { den: [3197, 3414], cook: [3148, 3456], third: [3136, 3467] };

for (const [name, [stage, from, next]] of Object.entries(ENDS)) {
  /** Beside her until `f` is `wait` ticks past the look that finds them there. */
  const arrive = async (t, wait) => {
    const f = actor(t, { stage, at: from });
    await click(f, 16504);
    const beside = () => { const [x, y] = spot(own(f, 16504)); f.player.moveTo(new core.Location(x, y, 0)); };
    for (let i = 0; i < 400 && spot(own(f, 16504)).join() !== LAST[name].join(); i++) { beside(); tick(f); }
    beside();
    tick(f, wait);
    return f;
  };

  test(`${name}: another chat or window at its end stays, and what comes next waits for it to go`, async () => {
    for (const [kind, show, group, up] of [
      ...Object.entries(X.CHATS).map(([key, [open, id]]) => [key, open, id]), ...Object.entries(X.WINDOWS).map(([key, [open, still]]) => [key, open, null, still]),
    ]) for (const wait of [0, 1, 2, 3, 4]) await X.each(async (t) => {
      const f = await arrive(t, wait), what = `${kind} at ${wait}`;
      if (h.stage(f) === next) return; // there already
      show(f);
      const boxes = f.boxes.length;
      tick(f, 12);
      assert.equal(h.stage(f), stage, what);
      assert.equal(f.boxes.length, boxes, `${what}: a box over it`);
      if (up) assert.ok(up(f), what);
      else assert.equal(f.player.getPacketSender().getChatboxGroupId(), group, what);
      f.player.getPacketSender().sendInterfaceRemoval();
      f.player.getDialogueManager().reset();
      f.player.setEnteredAmountAction(null);
      tick(f, 8);
      assert.equal(h.stage(f), next, `${what}: once it has gone`);
    });
  });

  test(`${name}: a player gone between her last look and what comes next is waited for`, async () => {
    for (const [way, leave] of Object.entries(X.AWAY)) for (const wait of [0, 1, 2, 3]) await X.each(async (t) => {
      const f = await arrive(t, wait), what = `${way} at ${wait}`;
      if (h.stage(f) === next) return;
      await leave(f);
      tick(f, 14);
      if (X.STAYS.has(way)) return assert.equal(h.stage(f), next, what);
      assert.equal(h.stage(f), stage, what);
      go(f, [...LAST[name], 0]);
      tick(f, 14);
      assert.equal(h.stage(f), next, `${what}: and back`);
    });
  });
}
