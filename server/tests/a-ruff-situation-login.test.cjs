// Run after `yarn build`: node --test tests/a-ruff-situation-login.test.cjs
//
// Saves of the quest: old ones, one made in a scene or on a walk (taken up again once the game is on screen, not before), and lost puppies.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const X = require("./helpers/a-ruff-situation.cjs");
const { h, each, actor, own, owned, spot, tick, until, says, pack, varbit, click, logout, free, text } = X;
const VERSION = "a-ruff-situation:stage-version";
let I, core;

before(async () => { ({ I, core } = await X.setup()); });
after(h.teardown);
const api = () => h.PM.createApi("RuffLogin");
const bootstrap = (f) => api().emitCustomEvent("player:bootstrap-complete", { player: f.player });
const play = (f) => X.send(f, { type: "widget_action", widgetId: (378 << 16) | 72, groupId: 378, childId: 72, buttonNum: 1, slot: -1, itemId: -1 });
const settle = async (f) => { await Promise.resolve(); tick(f); };

test("an old completed save is complete, and not rewarded again", (t) => {
  const f = actor(t), crafting = () => f.player.getSkillManager().getExperience(core.Skill.CRAFTING), before_ = crafting();
  for (const [key, value] of Object.entries({ "quest.a_ruff_situation.stage": 10, [VERSION]: 0, "quest.points": 9 })) f.player.setAttribute(key, value);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  assert.deepEqual([h.stage(f), f.player.getAttribute("quest.points"), crafting()], [120, 9, before_]);
});

/** Stage -> what is taken up at the login: the scene's first line, or the dog walking. */
const recoveryTile = (stage) => ({ 40: X.COOKS, 85: X.CAMP, 95: X.RESCUE, 110: X.SHELTER })[stage];
const RESUMED = { 40: "Grrrrr...", 85: "Look what we got 'ere.", 95: "Are you okay, little guy?" };
for (const [stage, words] of Object.entries(RESUMED)) {
  test(`stage ${stage}: the scene waits for the welcome screen's Play, then plays from its start`, async (t) => {
    const f = actor(t, { stage: Number(stage), at: recoveryTile(stage) });
    bootstrap(f);
    await settle(f);
    tick(f, 10);
    assert.equal(varbit(f, X.BUSY), 0, "nothing behind the welcome screen");
    await play(f);
    await settle(f);
    assert.equal(varbit(f, X.BUSY), 1);
    await until(f, says(words));
  });
}

test("a mobile client has no welcome screen, and a logout first leaves nothing to take up", async () => {
  await each(async (t) => {
    const f = actor(t, { stage: 85, at: X.CAMP, attributes: { "mobile-client": true } });
    bootstrap(f);
    await settle(f);
    await until(f, says(RESUMED[85]));
  });
  await each(async (t) => {
    const f = actor(t, { stage: 85, at: X.CAMP, attributes: { "mobile-client": true } });
    bootstrap(f);
    logout(f);
    await Promise.resolve();
    tick(f, 10);
    assert.equal(varbit(f, X.BUSY), 0);
    free(f, "logged out");
  });
});

test("a walk goes on from its start after a login", async (t) => {
  for (const [stage, tile, at] of [[20, [3180, 3419], X.BANK], [35, [3198, 3421], X.DEN], [80, [3129, 3441], X.GOBLINS]]) {
    const f = actor(t, { stage, at });
    await play(f);
    await settle(f);
    tick(f, 14);
    assert.deepEqual(spot(own(f, 16504)), tile, `stage ${stage}`);
  }
});

test("a save made between the trade and the goblins leaving finds them gone and the puppy there", async (t) => {
  const f = actor(t, { stage: 66, at: X.GOBLINS });
  assert.equal(h.stage(f), 70);
  assert.ok(!own(f, 16523));
  assert.ok(own(f, 16516));
});

async function releaseFirst(f) {
  await X.send(f, { type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: 7, opId: 7, option: "Release", slot: f.player.getInventory().getItems().findIndex((item) => item?.getId() === I.STRAY_PUPPY), itemId: I.STRAY_PUPPY });
  tick(f);
  await X.send(f, { type: "dialogue_continue", widgetId: 584 << 16, childIndex: 1 }); // the client's own question first: Yes
  tick(f, 2);
}

test("a puppy let go of runs to the den, and is fetched there: not with a full pack", async (t) => {
  const f = actor(t, { stage: 55, at: X.DEN, items: [I.STRAY_PUPPY] });
  await releaseFirst(f);
  assert.deepEqual([pack(f, I.STRAY_PUPPY), varbit(f, 15894)], [0, 1]);
  f.player.getInventory().adds(I.BRONZE_DAGGER, f.player.getInventory().getFreeSlots());
  await click(f, 16515, 1, 6);
  assert.equal(pack(f, I.STRAY_PUPPY), 0);
  assert.equal(f.messages.at(-1).text, "You don't have enough inventory space to pick up the stray puppy.");
  f.player.getInventory().deleteNumber(I.BRONZE_DAGGER, 1);
  await click(f, 16515, 1, 6);
  assert.deepEqual([pack(f, I.STRAY_PUPPY), varbit(f, 15894), text(f)], [1, 0, null]);
});

/** Every stage as main saves it, and the eleven of the version before, with what each must be on a new login. */
const OLD = [0, 10, 15, 25, 35, 55, 60, 75, 90, 105, 120];
const STAGES = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 66, 70, 75, 80, 85, 90, 95, 100, 105, 110, 115, 120];
const KEYS = { stage: "quest.a_ruff_situation.stage", waiting: "quest.a_ruff_situation.dog-waiting", inspected: "quest.a_ruff_situation.inspected",
  hunt: "quest.a_ruff_situation.third-hunt", killed: "quest.a_ruff_situation.outlaws-killed" };

test("a save of either version loads at its stage, is written with nothing new, and loads the same again", async () => {
  for (const [stage, version, want] of [...STAGES.map((it) => [it, 1, it === 115 ? 105 : it === 66 ? 70 : it]), ...OLD.map((want_, it) => [it, 0, want_])]) {
    for (const items of [[], [I.STRAY_PUPPY], X.PUPPIES()]) await each(async (t) => {
      const what = `version ${version} stage ${stage} with ${items.length}`;
      const first = actor(t, { stage: 0, items });
      const f = X.relog(t, first, { [VERSION]: version, [KEYS.stage]: stage });
      assert.equal(h.stage(f), want, what);
      const g = X.relog(t, f);
      assert.equal(h.stage(g), want, `${what}, again`);
      // A scene cut off at its handover gives back what it had taken; nothing else changes the pack.
      const back = stage === 115 && version === 1 ? 3 : items.length;
      assert.equal(X.PUPPIES().reduce((sum, id) => sum + pack(g, id), 0), back, what);
      assert.equal(Number(g.player.getAttribute("quest.points")) || 0, 0, what);
      const names = Object.keys(g.written.attributes).filter((key) => /ruff/.test(key));
      assert.deepEqual(names.filter((key) => ![VERSION, ...Object.values(KEYS), "quest.a_ruff_situation.talia-offered", "quest.a_ruff_situation.goblins-left"].includes(key)), [], what);
    });
  }
});

test("a save with a dismissed dog, half the den seen, one outlaw beaten or the unused hunt flag loads with it", async (t) => {
  const load = (stage, last, at = X.DEN) => X.relog(t, actor(t, { at }), { [VERSION]: 1, [KEYS.stage]: stage, ...last });
  const waiting = load(60, { [KEYS.waiting]: true });
  assert.deepEqual([Boolean(own(waiting, 16505)), spot(own(waiting, 16504)), varbit(waiting, 15897)], [false, [3197, 3414], 1]);
  const den = load(25, { [KEYS.inspected]: 5 });
  assert.deepEqual([15890, 15891, 15893].map((id) => varbit(den, id)), [1, 1, 0]);
  const camp = load(90, { [KEYS.killed]: 1 }, X.CAMP);
  tick(camp, 1);
  assert.equal(h.stage(camp), 90);
  assert.deepEqual([16527, 16528].map((id) => Boolean(own(camp, id))), [false, true]);
  const hunt = load(75, { [KEYS.hunt]: true });
  assert.equal(X.relog(t, hunt).player.getAttribute(KEYS.hunt), true);
});

for (const [when, at, delayed] of [
  ["before the rescue actors appear", X.RESCUE, false],
  ["on logout while another dialogue delays rescue", X.RESCUE, true],
  ["away from the rescue tile", X.CAMP, false],
]) test(`both outlaws beaten: a save ${when} recovers at 95`, async (t) => {
  const f = actor(t, { stage: 90, at, items: X.PUPPIES().slice(0, 2) });
  for (const id of [16527, 16528]) {
    if (delayed && id === 16528) X.CHATS["another dialogue"][0](f);
    const npc = own(f, id);
    npc.getCombat().addDamage(f.player, npc.getHitpoints());
    X.beat(f, id);
  }
  if (delayed) {
    tick(f, 5);
    assert.equal(text(f), X.OTHER);
    logout(f);
  }
  const loaded = X.relog(t, f);
  const saved = loaded.written.attributes;
  assert.deepEqual([saved[KEYS.stage], saved[KEYS.killed]], [90, 3]);
  assert.equal(h.stage(loaded), 95);
  assert.ok(!own(loaded, 16527) && !own(loaded, 16528));
  if (delayed) loaded.player.getBank(0).open();
  await play(loaded);
  await settle(loaded);
  if (delayed || at === X.CAMP) {
    tick(loaded, 10);
    assert.ok(!loaded.log.some(([, kind]) => kind === "fade"));
    if (delayed) {
      assert.ok(X.WINDOWS.bank[1](loaded));
      loaded.player.getPacketSender().sendInterfaceRemoval();
    } else {
      assert.deepEqual(X.at(loaded), X.CAMP.slice(0, 2));
      await click(loaded, 16504);
    }
  }
  await until(loaded, says(RESUMED[95]));
  await until(loaded, (it) => h.stage(it) === 105);
  assert.deepEqual(X.PUPPIES().map((id) => pack(loaded, id)), [1, 1, 1]);
});

test("the shelter: two players at once, one before the quest and one after, each with what their client draws", async (t) => {
  const before_ = actor(t, { at: X.SHELTER }), done = actor(t, { at: X.SHELTER, stage: 0 });
  const residents = (f) => X.seen(f).filter(([, x, y, npc]) => !npc.getOwner?.() && [16486, 16487, 16490, 16512, 16513, 16514].includes(npc.getRealId?.() ?? npc.getId()));
  const drawn = (f) => residents(f).map(([id]) => id).filter((id) => id >= 0).sort();
  const which = (f) => residents(f).map(([, , , npc]) => npc.getIndex());
  const shared = which(before_);
  assert.equal(shared.length, 6, "one of each");
  assert.deepEqual(which(done), shared, "the same six for both");
  const early = drawn(before_);
  assert.equal(early.length, 3, "Talia, Chase and Sky");
  h.quest().complete(done.player);
  tick(done, 2);
  assert.deepEqual(drawn(before_), early, "still, for the other");
  assert.equal(drawn(done).length, 6, "and the three puppies");
  const chase = residents(done).find(([, , , npc]) => (npc.getRealId?.() ?? npc.getId()) === 16487)[0];
  assert.ok(core.CacheDefinitions.getNpc(chase).actions.includes("Adopt"));
  const again = X.relog(t, done);
  assert.deepEqual(drawn(again), drawn(done));
  assert.deepEqual(which(again), shared);
  assert.deepEqual(owned(again).map((npc) => npc.getId()).filter((id) => id >= 16486 && id <= 16538), [], "none of a player's own");
});

test("a login in the shelter's scene resumes it, and at its last word brings the puppies back for another handover", async (t) => {
  const f = actor(t, { stage: 110, at: X.SHELTER, items: X.PUPPIES() });
  await play(f);
  await settle(f);
  await until(f, (it) => h.stage(it) === 120);
  await each(async (t2) => {
    const g = actor(t2, { stage: 115, at: X.SHELTER });
    assert.equal(h.stage(g), 105);
    assert.deepEqual(X.PUPPIES().map((id) => pack(g, id)), [1, 1, 1]);
    await click(g, 16486, 1, 0);
    tick(g, 1);
    await until(g, says("Talia, Chase! I have returned."));
  });
});

test("a scene that a login takes up waits for another chat or a window to go", async () => {
  const scenes = [[40, []], [85, []], [95, []], [110, X.PUPPIES()]];
  const over = [...Object.entries(X.CHATS).map(([key, [open, group]]) => [key, open, (f) => f.player.getPacketSender().getChatboxGroupId() === group]),
    ...Object.entries(X.WINDOWS).map(([key, [open, still]]) => [key, open, still])];
  for (const [stage, items] of scenes) for (const [kind, show, up] of over) await each(async (t) => {
    const f = actor(t, { stage, at: recoveryTile(stage), items, attributes: { "mobile-client": true } }), what = `stage ${stage}, ${kind}`;
    bootstrap(f);
    show(f); // before the scene is taken up
    const boxes = f.boxes.length, from = f.log.length;
    await settle(f);
    tick(f, 10);
    assert.ok(up(f), what);
    assert.deepEqual([h.stage(f), f.boxes.length, f.log.slice(from).filter(([, it]) => it === "fade")], [stage, boxes, []], what);
    f.player.getPacketSender().sendInterfaceRemoval();
    f.player.getDialogueManager().reset();
    f.player.setEnteredAmountAction(null);
    tick(f, 2);
    assert.equal(f.log.slice(from).filter(([, it]) => it === "fade").length > 0, true, `${what}: once it has gone`);
  });
});

for (const count of [2, 3]) test(`a save at exactly stage 100 with ${count} puppies goes on from its dog`, async (t) => {
  const f = X.relog(t, actor(t, { at: X.RESCUE, items: X.PUPPIES().slice(0, count) }), { [VERSION]: 1, [KEYS.stage]: 100 });
  assert.equal(h.stage(f), 100);
  const inventory = () => X.PUPPIES().map((id) => pack(f, id));
  const expected = [1, 1, count - 2];
  assert.deepEqual(inventory(), expected);
  await click(f, 16504);
  assert.equal(text(f), "Is that all of them?");
  assert.equal(h.stage(f), 105);
  assert.deepEqual(inventory(), expected);
  if (count === 2) {
    await until(f, (it) => !h.shown(it));
    X.go(f, X.DEN);
    await click(f, 16517, 1, 6);
    X.go(f, X.RESCUE);
    await click(f, 16504);
  }
  assert.deepEqual(inventory(), [1, 1, 1]);
  await until(f, (it) => h.stage(it) === 110);
});

test("the two abandoned review flags survive JSON without changing the quest", (t) => {
  const flags = { "quest.a_ruff_situation.talia-intro": true, "quest.a_ruff_situation.collect-first": true };
  const f = actor(t);
  const loaded = X.relog(t, f, {}, flags);
  const again = X.relog(t, loaded);
  for (const [key, value] of Object.entries(flags)) assert.equal(again.written.attributes[key], value);
  assert.equal(h.stage(again), 0);
  assert.equal(varbit(again, 15911), 0);
});

for (const stage of [40, 85, 95, 110]) {
  test(`stage ${stage}: Play leaves a relocated save alone and a deferred scene cannot follow a move`, async () => {
    for (const away of [true, false]) await each(async (t) => {
      const from = stage === 110 ? actor(t, { stage: 105, at: X.RESCUE, items: X.PUPPIES() })
        : actor(t, { at: away ? X.LUMBRIDGE : recoveryTile(stage) });
      if (stage === 110) {
        await click(from, 16504);
        await until(from, says("You seem enthusiastic enough."));
        await X.goOn(from);
        assert.equal(h.stage(from), 110);
        logout(from);
      }
      const f = X.relog(t, from, stage === 110 ? {} : { [VERSION]: 1, [KEYS.stage]: stage });
      if (stage === 110) f.player.moveTo(new core.Location(...(away ? X.LUMBRIDGE : X.SHELTER)));
      if (!away) f.player.getBank(0).open();
      await play(f);
      await settle(f);
      if (!away) {
        f.player.moveTo(new core.Location(...X.LUMBRIDGE));
        f.player.getPacketSender().sendInterfaceRemoval();
      }
      tick(f, 15);
      assert.deepEqual(X.at(f), X.LUMBRIDGE.slice(0, 2));
      assert.equal(h.stage(f), stage);
      assert.equal(f.log.filter(([, kind]) => kind === "fade").length, 0);
      free(f, "relocated");
      if (stage !== 110) return;
      await releaseFirst(f);
      assert.equal(pack(f, I.STRAY_PUPPY), 0);
      logout(f);
      const loaded = X.relog(t, f);
      await play(loaded);
      await settle(loaded);
      assert.equal(varbit(loaded, 15894), 1);
      X.go(loaded, X.DEN);
      await click(loaded, own(loaded, 16515), 1, 6);
      assert.deepEqual([pack(loaded, I.STRAY_PUPPY), varbit(loaded, 15894)], [1, 0]);
      X.go(loaded, X.SHELTER);
      await click(loaded, 16486);
      await until(loaded, (it) => h.stage(it) === 120);
      assert.equal(loaded.player.getAttribute("quest.points"), 1);
    });
  });
}

async function askChase(t) {
  const f = actor(t, { at: X.SHELTER });
  h.quest().complete(f.player);
  tick(f, 2);
  const chase = X.seen(f).find(([id]) => id === 16489)[3];
  await click(f, chase);
  await until(f, says("If you want to."), [], 20);
  return f;
}

test("shared Chase opens adoption a tick after the reply for a player still there", async (t) => {
  const f = await askChase(t);
  await X.goOn(f);
  assert.notEqual(f.player.getInterfaceId(), 227);
  tick(f);
  assert.equal(f.player.getInterfaceId(), 227);
});

test("Chase answers a Talk-to at once over any other box, and still opens adoption", async () => {
  for (const [what, [show]] of Object.entries(X.CHATS)) await each(async (t) => {
    const f = actor(t, { at: X.SHELTER });
    h.quest().complete(f.player);
    tick(f, 2);
    f.player.getPacketSender().sendInterfaceRemoval();
    show(f);
    await X.send(f, { type: "npc_option", index: X.seen(f).find(([id]) => id === 16489)[3].getIndex(), clickType: 1 });
    for (let i = 0; i < 20 && text(f) !== "Hello there, Chase. Could I adopt a puppy?"; i++) tick(f);
    assert.equal(text(f), "Hello there, Chase. Could I adopt a puppy?", what);
    await until(f, says("If you want to."), [], 5);
    await X.goOn(f);
    tick(f);
    assert.equal(f.player.getInterfaceId(), 227, what);
  });
});

test("Talia takes the puppies in at once over any other box, and from two, three and five tiles away", async () => {
  const ways = [...Object.entries(X.CHATS).map(([what, [show]]) => [what, show, 1]), ...[2, 3, 5].map((away) => [`from ${away}`, () => {}, away])];
  for (const [what, show, away] of ways) await each(async (t) => {
    const f = actor(t, { stage: 105, at: X.SHELTER, items: X.PUPPIES() }), talia = X.seen(f).find(([id]) => id === 16486)[3], [x, y] = spot(talia);
    X.go(f, [x, y - away, 0]);
    show(f);
    await X.send(f, { type: "npc_option", index: talia.getIndex(), clickType: 1 });
    for (let i = 0; i < 16 && h.stage(f) < 115; i++) tick(f);
    assert.equal(h.stage(f), 115, what);
  });
});

test("Chase cannot open adoption after departure or over a replacement chat or window", async () => {
  for (const [what, interrupt, kept] of [
    ...Object.entries(X.AWAY).map(([name, leave]) => [name, leave]),
    ...Object.entries(X.WINDOWS).map(([name, [show, up]]) => [name, show, up]),
    ...Object.entries(X.CHATS).map(([name, [show, id]]) => [name, show, (f) => f.player.getPacketSender().getChatboxGroupId() === id]),
  ]) await each(async (t) => {
    const f = await askChase(t);
    await X.goOn(f);
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1, what);
    await interrupt(f);
    tick(f, 5);
    assert.ok(!f.log.some(([, kind, id]) => kind === "interface" && id === 227), what);
    if (kept) assert.ok(kept(f), what);
  });
});

test("a bank opened during Chase's last line survives a stale Continue", async (t) => {
  const f = await askChase(t);
  X.WINDOWS.bank[0](f);
  await X.send(f, { type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 });
  tick(f, 3);
  assert.equal(f.player.getInterfaceId(), 12);
});

for (const amount of [true, false]) test(`Chase yields to a held or same-turn ${amount ? "amount" : "text"} reply`, async () => {
  for (const wait of [0, 1]) await each(async (t) => {
    const f = await askChase(t), sender = f.player.getPacketSender();
    const replies = [], action = { execute(value) { replies.push(value); } };
    if (amount) {
      f.player.setEnteredAmountAction(action);
      sender.sendEnterAmountPrompt("How many?");
    } else {
      f.player.setEnteredSyntaxAction(action);
      sender.sendEnterInputPrompt("Name?");
    }
    tick(f, wait);
    await X.send(f, amount ? { type: "dialogue_amount", amount: 2 } : { type: "dialogue_input", value: "Sky" });
    f.connection.processTurnPackets();
    assert.deepEqual(replies, [amount ? 2 : "Sky"]);
    await X.send(f, { type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 });
    tick(f, 3);
    assert.notEqual(f.player.getInterfaceId(), 227);
    assert.equal(sender.getChatboxGroupId(), -1);
    await click(f, X.seen(f).find(([id]) => id === 16489)[3]);
    await until(f, says("If you want to."), [], 20);
    await X.goOn(f);
    tick(f);
    assert.equal(f.player.getInterfaceId(), 227);
  });
});

test("shared Chase pauses a queued walk from the player's first line until adoption", async (t) => {
  const f = actor(t, { at: [3037, 3456, 0] });
  h.quest().complete(f.player);
  tick(f, 2);
  const chase = X.seen(f).find(([id]) => id === 16489)[3];
  const start = chase.getLocation().clone();
  // Keep the queued destination deterministic. Shared NPCs take their own turn outside tick(f).
  chase.setScriptedMovement(true);
  t.after(() => {
    chase.getMovementQueue().reset();
    chase.moveTo(start);
    chase.setScriptedMovement(false);
  });
  chase.getMovementQueue().addCheckpoint(start.clone().add(-2, 0));
  await click(f, chase);
  assert.equal(text(f), "Hello there, Chase. Could I adopt a puppy?");
  for (let i = 0; i < 2; i++) {
    tick(f);
    chase.process();
  }
  assert.ok(chase.getLocation().equals(start), "Chase waits while the player asks");
  await X.goOn(f);
  chase.process();
  assert.equal(text(f), "If you want to.");
  assert.ok(chase.getLocation().equals(start), "Chase stays for the reply");
  await X.goOn(f);
  chase.process();
  tick(f);
  assert.equal(f.player.getInterfaceId(), 227);
  assert.equal(chase.getLocation().getX(), start.getX() - 1, "Chase resumes the queued walk");
});
