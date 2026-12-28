// Run after `yarn build`: node --test tests/fairytale-ii-pocket.test.cjs
//
// The Fairy Godfather's pocket against the public recordings named in fairytale-ii-harness.cjs.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, busyWindows, HOME, BUSY, FADE_GROUP, setup, watchHooks, enter, npc, ticksUntil, id, count, varbit, of, at, blocked, walk, faded, texts, rolled, heldScene } = require("./fairytale-ii-harness.cjs");

let core;
before(async () => { await setup(); core = h.core; });
watchHooks(before, after);

async function pickPocket(t, { roll = 100, rocco = [2445, 4430, 0], ...options } = {}) {
  const f = enter(t, { place: "godfather", stage: 50, at: [2446, 4426, 0], ...options });
  f.godfather = npc(f, "FAIRY_GODFATHER", "godfather");
  f.shouts = [];
  f.godfather.forceChat = (text) => { f.shouts.push([f.tick, text]); return f.godfather; };
  if (rocco) f.rocco = h.spawn(f, core.NpcIdentifiers.FAT_ROCCO, rocco);
  await rolled(roll, async () => {
    await f.connection.dispatch([{ type: "npc_option", index: f.godfather.getIndex(), clickType: 3 }]);
    ticksUntil(f, () => texts(f).includes("You attempt to pickpocket the Fairy Godfather."), "the attempt", 6);
  });
  f.start = f.messages.find(({ text }) => text === "You attempt to pickpocket the Fairy Godfather.").tick;
  return f;
}

test("a failed pickpocket: the line, Rocco's walk over, the blow, the way out and the box (e409 t4680-4699, t4839-4858)", async (t) => {
  const f = await pickPocket(t);
  const step = [];
  for (let last = null; f.tick < f.start + 16;) {
    h.tick(f);
    const now = `${f.rocco.getLocation().getX()},${f.rocco.getLocation().getY()}`;
    if (last !== null && now !== last && f.tick <= f.start + 7) step.push(f.tick - f.start);
    last = now;
  }
  const tickOf = (text) => f.messages.find((line) => line.text === text)?.tick - f.start;
  assert.equal(tickOf("You fail to pick the Fairy Godfather's pocket."), 0);
  assert.deepEqual(f.shouts.map(([tick, text]) => [tick - f.start, text]), [[3, "Rocco, teach-a thees thief a lesson!"]]);
  assert.ok(step.length >= 2 && step[0] >= 4, `Rocco walks over: ${step}`);
  assert.equal(tickOf("You're beaten unconscious."), 7);
  const fades = f.calls.filter(({ name, args }) => name === "sendSubInterface" && args[1] === FADE_GROUP);
  assert.deepEqual(fades.map(({ tick, args }) => [tick - f.start, args[3].postScripts[0].args]), [[7, [0, 255, 0, 0, 50]], [16, [0, 0, 0, 255, 50]]]);
  assert.ok([[3186, 3211], [3139, 3260], [3139, 3228]].some((tile) => `${tile}` === `${at(f).slice(0, 2)}`));
  assert.equal(h.shown(f)?.text, "You slowly wake up in an unknown place.");
  assert.deepEqual(of(f, BUSY).map(([tick, value]) => [tick - f.start, value]), [[1, 1]]);
  await h.continueLine(f);
  assert.deepEqual([varbit(f, BUSY), faded(f)], [0, 1], "t4699");
  assert.deepEqual([h.stage(f), blocked(f)], [50, false]);
});

test("the player is moved seven ticks after the blow, and their own block plays (e409 t4687-4694)", async (t) => {
  const f = await pickPocket(t);
  h.ticks(f, 7 - (f.tick - f.start));
  const block = f.player.getBlockAnim();
  assert.ok(f.animations.some(({ tick, id: one }) => tick === f.start + 7 && one === (block >= 0 ? block : 415)));
  h.ticks(f, 6);
  assert.deepEqual(at(f), [2446, 4426, 0]);
  h.tick(f);
  assert.notDeepEqual(at(f), [2446, 4426, 0]);
});

test("the blow waits on Rocco: at once with him there, or with no Rocco about", async (t) => {
  const beaten = (f) => ticksUntil(f, () => texts(f).includes("You're beaten unconscious."), "the blow") - f.start;
  assert.equal(beaten(await pickPocket(t, { rocco: [2446, 4428, 0] })), 5);
  assert.equal(beaten(await pickPocket(t, { rocco: null })), 5);
});

test("the blow comes fifteen ticks on for a Rocco who can't get there (ours)", async (t) => {
  const f = await pickPocket(t);
  f.rocco.getMovementQueue().setBlockMovement(true);
  assert.equal(ticksUntil(f, () => texts(f).includes("You're beaten unconscious."), "the blow") - f.start, 15);
});

test("the wake-up box: busy and the fade go with it, continued, replaced or walked off", async (t) => {
  for (const end of [(f) => h.continueLine(f), (f) => core.StatementDialogue.send(f.player, "Something else."), (f) => walk(f, [at(f)[0], at(f)[1] - 1]),
    (f) => f.player.moveTo(new core.Location(...HOME)), (f) => f.player.getBank(0).open()]) {
    const f = await pickPocket(t);
    h.ticks(f, 16 - (f.tick - f.start));
    assert.equal(h.shown(f)?.text, "You slowly wake up in an unknown place.");
    await end(f);
    h.ticks(f, 3);
    // A bank is busy in its own right.
    assert.deepEqual([varbit(f, BUSY), faded(f)], [f.player.getInterfaceId() === 12 ? 1 : 0, 1]);
  }
});

test("a successful pickpocket: 60 then 1808 kept, the box, the jingle and 47 XP on the attempt's tick (e409 t4998, d53c t3363)", async (t) => {
  const f = await pickPocket(t, { roll: 1 });
  assert.deepEqual([h.stage(f), count(f, "QUEENS_SECATEURS_2"), f.player.getSkillManager().getExperience(core.Skill.THIEVING) > 0], [60, 1, true]);
  assert.deepEqual(f.sent.filter(([, kind]) => kind === "sendJingle").map(([tick, , jingle]) => [tick - f.start, jingle]), [[0, 204]]);
  assert.equal(h.shown(f).text, "You pick-pocket the Fairy Godfather and get the Queen's enchanted secateurs!");
  assert.equal(texts(f).includes("You fail to pick the Fairy Godfather's pocket."), false);
});

test("the secateurs in the bank are the player's still, a dropped pair is not (the Wiki)", async (t) => {
  const f = enter(t, { place: "godfather", stage: 60, at: [2446, 4426, 0] });
  f.player.getBank(0).add(new core.Item(id("QUEENS_SECATEURS_2"), 1), false);
  const godfather = npc(f, "FAIRY_GODFATHER", "godfather");
  await rolled(1, () => h.talk(f, godfather, 3));
  assert.ok(h.shown(f).text.startsWith("You already have the Queen's secateurs."));
  assert.equal(count(f, "QUEENS_SECATEURS_2"), 0);
  const g = enter(t, { place: "godfather", stage: 60, at: [2446, 4426, 0] });
  core.ItemOnGroundManager.register(new core.ItemOnGround(core.ItemOnGroundState?.SEEN_BY_PLAYER ?? 1, g.player.getUsername(), g.player.getLocation().clone(), new core.Item(id("QUEENS_SECATEURS_2"), 1), false, -1, null));
  await rolled(1, () => h.talk(g, npc(g, "FAIRY_GODFATHER", "godfather"), 3));
  assert.equal(count(g, "QUEENS_SECATEURS_2"), 1);
});

test("two clicks on the pocket in one tick are one attempt", async (t) => {
  for (const roll of [1, 100]) {
    const f = enter(t, { place: "godfather", stage: 50, at: [2446, 4426, 0] });
    const godfather = npc(f, "FAIRY_GODFATHER", "godfather"), click = { type: "npc_option", index: godfather.getIndex(), clickType: 3 };
    await rolled(roll, async () => { await f.connection.dispatch([click, click]); h.ticks(f, 3); });
    assert.deepEqual([texts(f).filter((text) => text.startsWith("You attempt")).length, count(f, "QUEENS_SECATEURS_2")], [1, roll === 1 ? 1 : 0]);
  }
});

heldScene(test, "Rocco on his way", { open: (t) => pickPocket(t), ticks: 3, left: (f) => assert.equal(h.stage(f), 50),
  end: { ticks: 15, check: (f) => assert.equal(h.shown(f)?.text, "You slowly wake up in an unknown place.") } });
heldScene(test, "the player beaten", { open: (t) => pickPocket(t), ticks: 9, fade: true, left: (f) => assert.equal(h.stage(f), 50),
  end: { ticks: 10, check: (f) => assert.equal(h.shown(f)?.text, "You slowly wake up in an unknown place.") } });

test("a bank open as the player wakes stays, with no box over it and the fade gone", async (t) => {
  const f = await pickPocket(t);
  h.ticks(f, 15);
  f.player.getBank(0).open();
  h.ticks(f, 4);
  assert.equal(varbit(f, BUSY), 1);
  assert.deepEqual([f.player.getInterfaceId(), h.shown(f), faded(f)], [12, null, 1]);
});

busyWindows(test, "the wake-up box", async (t) => {
  const f = await pickPocket(t);
  ticksUntil(f, () => h.shown(f), "the wake-up box");
  return f;
});
