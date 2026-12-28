// Run after `yarn build`: node --test tests/death-on-the-isle-scenes.test.cjs
//
// Death on the Isle's scenes tick by tick, as two full runs on normal worlds have them: rsprox.net 1695 (world 367) and
// rsprox.com f56c6e47712843e9a9e87cd26aec2db0 (world 310). Real packets, every plugin, the real transcripts.
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const X = require("./helpers/death-on-the-isle.cjs");
const { h, assert, at, tick, actor, varbit, has } = X;

let core, I;
before(async () => { ({ core, I } = await X.setup()); });
after(h.teardown);

/** Reads on until `text` is on screen. */
async function readUntil(f, text, picks = []) {
  for (let i = 0; i < 200 && !h.shown(f)?.text?.startsWith(text); i++) if (!await X.goOn(f, picks)) tick(f);
  assert.ok(h.shown(f)?.text?.startsWith(text), `"${text}" comes, not "${h.shown(f)?.text}"`);
}
const xp = (f, skill) => f.player.getSkillManager().getExperience(core.Skill[skill]);
/** Ticks on until `done`, and says how many it took. */
function until(f, done, limit = 20) {
  for (let i = 0; i <= limit; i++) { if (done()) return i; tick(f); }
  assert.fail("it never comes");
}

// 1695 t5943-5961, f56c6e47712843e9a9e87cd26aec2db0 the same.
test("the window: a squeeze, then a tick later the move, a chat message and 1 Agility XP, in and out", async (t) => {
  const f = actor(t, { stage: 4, at: [1401, 2966, 0] });
  for (const [to, stage] of [[[1401, 2967, 0], 6], [[1401, 2966, 0], 6]]) {
    const was = xp(f, "AGILITY"), before = f.messages.length, animations = f.animations.length;
    await X.click(X.LOC.WINDOW, [1401, 2967])(f);
    until(f, () => f.animations.length > animations);
    assert.equal(f.animations.at(-1).id, 828);
    assert.equal(f.sounds.at(-1).id, 9527);
    until(f, () => at(f)[1] === to[1], 1);
    assert.deepEqual(at(f), to);
    assert.equal(h.stage(f), stage);
    assert.deepEqual(f.messages.slice(before).map(({ text }) => text), ["It's a tight fit, but you manage to squeeze through the boards covering the window."]);
    assert.equal(xp(f, "AGILITY") - was, 1, "XP");
    tick(f, 2);
    assert.equal(h.shown(f), null, "no box");
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1);
  }
});

// No public interruption. The wine clue is already earned when the glass breaks.
test("the delayed glass sound and box stay with the original wine conversation", async () => {
  for (const leave of [null, ...Object.values(X.AWAY), X.logout, f => X.force(f),
    f => X.replaceTalk(f, "another dialogue"), ...Object.values(X.WINDOWS).map(([open]) => open)]) {
    await X.each(async t => {
      const [who, open] = X.TALKS["the wine"], f = actor(t, who);
      await open(f);
      for (let i = 0; i < 30 && !f.animations.some(a => a.id === 11591); i++) {
        if (!await X.goOn(f, [])) tick(f);
      }
      assert.ok(f.animations.some(a => a.id === 11591));
      const before = X.state(f);
      await leave?.(f);
      tick(f, 12);
      assert.equal(f.sounds.some(s => s.id === 2589), !leave);
      assert.equal(f.boxes.includes(193), !leave);
      assert.deepEqual(X.state(f), before);
    });
  }
});

test("a shove during a loose-rock crossing owns the landing in either direction", async () => {
  for (const [id, x, y, ox, oy] of [[54720, 1468, 2918, 1469, 2918], [54721, 1471, 2918, 1470, 2918],
    [54722, 1474, 2922, 1474, 2923], [54722, 1474, 2924, 1474, 2923]]) await X.each(async t => {
    const f = actor(t, { stage: 36, at: [x, y, 0] });
    await X.send(f, { type: "object_option", id, x: ox, y: oy, clickType: 1 });
    until(f, () => f.player.getForceMovement() != null);
    const [fromX, fromY] = at(f);
    X.force(f, 4);
    const shove = f.player.getForceMovement();
    tick(f, 2);
    assert.ok(f.player.getForceMovement() === shove);
    tick(f, 5);
    assert.deepEqual(at(f), [fromX, fromY + 2, 0]);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  });
});

// The rocks require the accusation to be over. Agility is a quest-start requirement.
for (const [id, x, y, ox, oy] of [[54720, 1468, 2918, 1469, 2918], [54721, 1471, 2918, 1470, 2918],
  [54722, 1474, 2922, 1474, 2923], [54722, 1474, 2924, 1474, 2923]]) {
  for (const [name, interrupt] of Object.entries({
    spell: X.AWAY["a spell"], tablet: X.AWAY["a teleport tab"],
    relocation: f => f.player.moveTo(f.player.getLocation().clone()),
    stage: f => f.player.setAttribute(X.STAGE, 30), shove: f => X.force(f, 4),
  })) test(`rocks from ${x},${y}: ${name} on the landing tick`, async t => {
    const f = actor(t, { stage: 36, at: [x, y, 0] });
    await X.send(f, { type: "object_option", id, x: ox, y: oy, clickType: 1 });
    until(f, () => f.player.getForceMovement() != null);
    if (id !== 54722) tick(f);
    const from = at(f);
    await interrupt(f);
    tick(f);
    assert.deepEqual(at(f), from);
    tick(f, 10);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    if (name === "spell" || name === "tablet") assert.ok(X.near(f, X.LUMBRIDGE));
    else assert.deepEqual(at(f), [x, y + (name === "shove" ? 2 : 0), 0]);
  });
}

// 1695 t5950.
test("the wardrobe: the uniform, its sound and a box with both pieces", async (t) => {
  const f = actor(t, { stage: 6, at: [1401, 2968, 0] });
  await X.click(X.LOC.WARDROBE, [1399, 2969])(f);
  until(f, () => h.shown(f)?.text);
  assert.equal(h.shown(f).text, "You steal a uniform from the wardrobe.");
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 11, "objectbox_double");
  assert.deepEqual([X.pack(f, I.BUTLERS_UNIFORM_3), X.pack(f, I.BUTLERS_UNIFORM_5)], [1, 1]);
  assert.deepEqual(f.sounds.map(({ id }) => id), [9529]);
});

// 1695 t5982-5988, f56c6e47712843e9a9e87cd26aec2db0 t431-439.
test("Adala heads inside: her box shows through the fade, and Patzi goes on after it", async (t) => {
  const f = actor(t, { stage: 6, items: X.UNIFORM });
  await X.talkTo("ADALA")(f);
  await readUntil(f, "Just good fortune.");
  await X.send(f, X.packetFor(f));
  until(f, () => X.chatbox(f) === 229, 1);
  const from = f.tick;
  assert.deepEqual(X.watch(f, 4).map(([, stage, , , box, ready]) => [stage, box, ready]),
    [[6, 229, false], [6, 229, false], [6, 229, false], [8, 229, false], [8, 229, true]]);
  assert.equal(h.shown(f).text, "Adala heads inside.");
  assert.deepEqual(X.fadesSince(f, from), [[0, "out"], [4, "in"]]);
  await X.proceed(f);
  assert.equal(h.shown(f).text, "Oh, she's in a rush, isn't she?");
  await readUntil(f, "I'll bet Adala went through it.");
  await X.proceed(f);
  assert.equal(h.stage(f), 10);
});

for (const [stage, y] of [[4, 2966], [6, 2967]]) {
  test('a displaced window squeeze at y=' + y + ' gives no move, message, stage or XP', async () => {
    const exits = {
      ...X.AWAY, logout: X.logout, force: f => X.force(f),
      stage: f => f.player.setAttribute(X.STAGE, 14),
      sameTile: f => f.player.moveTo(f.player.getLocation().clone()),
      dialogue: f => X.replaceTalk(f, "another dialogue"),
      ...Object.fromEntries(Object.entries(X.WINDOWS).map(([name, [open]]) => [name, open])),
    };
    for (const [name, leave] of Object.entries(exits)) await X.each(async t => {
      const f = actor(t, { stage, at: [1401, y, 0] }), before = xp(f, "AGILITY");
      await X.send(f, { type: "object_option", id: X.LOC.WINDOW, x: 1401, y: 2967, clickType: 1 });
      until(f, () => f.sounds.some(sound => sound.id === 9527));
      const other = await leave(f);
      tick(f, 14);
      assert.equal(xp(f, "AGILITY"), before, name);
      assert.equal(h.stage(f), name === "stage" ? 14 : stage, name);
      assert.ok(!f.messages.some(({ text }) => text.includes("squeeze through")), name);
      if (X.AWAY[name]) assert.ok(X.near(f, X.LUMBRIDGE), name);
      else if (name !== "force") assert.deepEqual(at(f), [1401, y, 0], name);
      if (X.WINDOWS[name]) assert.ok(X.WINDOWS[name][1](f), name);
      if (name === "dialogue") X.stillUp(f, other, name);
    });
  });
}

const GOING_OUT = "Well, then we'll have to just speed things along a bit. I'm going out there!";
/** Names the killer and reads on to the line that sets stage 42. */
async function toGoingOut(t) {
  const [who, open, picks] = X.TALKS["the killer named"], f = actor(t, who);
  await open(f);
  await readUntil(f, GOING_OUT, [...picks]);
  assert.equal(h.stage(f), 42);
  return f;
}
const CAST = ["Naiatli", "Clodius", "Hutza", "Constantinius"]; // The players, the way off and the audience.
const cast = (f) => CAST.filter((name) => X.ownActor(f, name));
/** Back beside Stradius at the theatre, whatever else is open closed, and through his talk. A login there has him in the scene. */
async function askStradius(f) {
  await X.send(f, { type: "interface_close" });
  tick(f, 2);
  f.player.moveTo(new core.Location(...X.THEATRE));
  tick(f, 2);
  await X.readThrough(f, X.ownActor(f, "Stradius") ? X.toActor("Stradius") : X.talkTo("STRADIUS_THEATRE"), ["Yes."]);
}
/** On the stage with its cast and no relog; the performance then plays to the end of the quest. */
async function performs(f, what) {
  assert.deepEqual(at(f), [1470, 2931, 0], `${what}: on the stage`);
  assert.deepEqual(cast(f), CAST, `${what}: the cast`);
  for (let i = 0; i < 6 && h.stage(f) < 50; i++) await X.readThrough(f, X.toActor("Naiatli"), []);
  assert.equal(h.stage(f), 50, `${what}: the quest goes on`);
}
const windows = Object.fromEntries(Object.entries(X.WINDOWS).map(([name, [open]]) => [name, open]));
const talks = Object.fromEntries(X.KINDS.map((kind) => [kind, (f) => X.replaceTalk(f, kind)]));

// Ours: no public recording breaks off the way onto the stage.
for (const [name, leave] of Object.entries({ Escape: X.CLICKS.Escape, "a one-tile walk": X.CLICKS["a one-tile walk"], ...talks, ...windows, ...X.AWAY })) {
  test(`${name} at the line before the stage: Stradius sends the player to the full cast`, async (t) => {
    const f = await toGoingOut(t);
    await leave(f);
    tick(f, 14);
    assert.equal(h.stage(f), 42);
    assert.deepEqual(cast(f), X.near(f, X.THEATRE) ? CAST : [], "the cast is in the theatre, not elsewhere");
    await askStradius(f);
    await performs(f, name);
  });
}

for (const [name, leave] of Object.entries({ "a bank": windows["a bank"], "another dialogue": talks["another dialogue"], "a shove": (f) => X.force(f), ...X.AWAY })) {
  test(`${name} during the fade to the stage: Stradius sends the player to the full cast`, async () => {
    for (const wait of [0, 1, 2]) await X.each(async (t) => {
      const f = await toGoingOut(t), what = `${name} at T+${wait}`;
      await X.send(f, X.packetFor(f));
      until(f, () => f.fades.some(({ out }) => out));
      tick(f, wait);
      await leave(f);
      tick(f, 14);
      assert.equal(h.stage(f), 42, what);
      assert.deepEqual(cast(f), X.near(f, X.THEATRE) ? CAST : [], `${what}: the cast`);
      await askStradius(f);
      await performs(f, what);
    });
  });
}

for (const [name, faded] of [["at the line before the stage", false], ["during the fade to the stage", true]]) {
  test(`a logout ${name}, there or after a teleport: Stradius sends the player to the full cast`, async () => {
    for (const away of [false, true]) await X.each(async (t) => {
      const f = await toGoingOut(t), what = `a logout ${name}${away ? ", away from the villa" : ""}`;
      if (faded) {
        await X.send(f, X.packetFor(f));
        until(f, () => f.fades.some(({ out }) => out));
        tick(f);
      }
      if (away) {
        X.AWAY["a move by the server"](f);
        tick(f, 2);
      }
      X.logout(f);
      tick(f, 4);
      const { [X.STAGE]: stage, ...attributes } = X.state(f);
      assert.equal(stage, 42);
      const back = actor(t, { stage, at: at(f), attributes }); // The saved player, logged in again.
      await askStradius(back);
      await performs(back, what);
    });
  });
}

const everyone = (f, names) => { for (const name of names) assert.ok(X.ownActor(f, name), `${name} is there`); };
const UPSTAIRS = ["Patzi", "Constantinius", "Cozyac", "Xocotla", "Pavo", "Stradius", "Hutza"];
const step = (f, tile) => { f.player.moveTo(new core.Location(...tile)); tick(f, 3); };

// Ours: no public recording leaves these floors. Their company is the player's own, and the stage's was gone until the next login.
test("upstairs: down the stairs and back up, everyone is there again", async (t) => {
  const f = actor(t, { stage: 28, at: X.TOP });
  everyone(f, [...UPSTAIRS, "Adala"]);
  step(f, X.VILLA);
  assert.ok(!X.ownActor(f, "Hutza"), "they stay upstairs");
  step(f, X.TOP);
  everyone(f, [...UPSTAIRS, "Adala"]);
  assert.equal(h.stage(f), 28);
});

test("the stage: Hutza lets the player off it, and back on it Naiatli is there", async (t) => {
  const f = actor(t, { stage: 42, at: X.ON_STAGE, flags: ["on.stage"] });
  everyone(f, CAST);
  await X.readThrough(f, X.toActor("Hutza"), ["Yes."]);
  assert.deepEqual(at(f), [1468, 9328, 0]);
  step(f, X.THEATRE);
  await X.readThrough(f, X.toActor("Hutza"), []);
  assert.equal(has(f, "on.stage"), true);
  everyone(f, CAST);
  await X.toActor("Naiatli")(f);
  await readUntil(f, "At last, the vile villain shows themselves!");
});

// Ours: cut off after "You win!", the talk goes on from the guards' words with whoever is asked.
for (const who of ["Hutza", "Patzi", "Cozyac", "Adala"]) test(`Adala beaten and the talk cut off: ${who} takes it up again`, async (t) => {
  const f = actor(t, { stage: 32, at: X.TOP, flags: X.ASKED }), said = [];
  await X.readThrough(f, X.toActor(who), [], ({ text }) => said.push(text));
  assert.match(said[0], /^She may be telling the truth, /);
  assert.ok(said.includes("Adala is escorted away."));
  assert.equal(said.at(-1), "The others depart for the theatre.");
  assert.equal(h.stage(f), 34);
});

test("Adala gone and the talk cut off: she is not there again, and the play is talked over", async (t) => {
  const f = actor(t, { stage: 33, at: X.TOP, flags: X.ASKED }), said = [];
  assert.ok(!X.ownActor(f, "Adala"), "she is gone");
  await X.readThrough(f, X.toActor("Constantinius"), [], ({ text }) => said.push(text));
  assert.equal(said[0], "Does this mean we can get on with tonight's play?");
  assert.equal(h.stage(f), 34);
});

for (const stage of [32, 33]) test("only the upstairs actors resume the aftermath at stage " + stage, async t => {
  const f = actor(t, { stage, at: [1425, 2919, 0] });
  await X.talkTo("HEAD_BUTLER")(f);
  assert.equal(h.shown(f)?.text, "Ah, welcome back. Are you ready to enter?");
  await X.proceed(f);
  await h.choose(f, "Not quite.");
  tick(f, 8);
  assert.equal(h.stage(f), stage);
  step(f, X.TOP);
  await X.readThrough(f, X.toActor("Hutza"), []);
  assert.equal(h.stage(f), 34);
});
test("loss of the wine stage cancels the pending sound and item box", async t => {
  const [who, open] = X.TALKS["the wine"], f = actor(t, who);
  await open(f);
  for (let i = 0; i < 30 && !f.animations.some(a => a.id === 11591); i++) if (!await X.goOn(f, [])) tick(f);
  assert.ok(f.animations.some(a => a.id === 11591));
  f.player.setAttribute(X.STAGE, 2);
  tick(f, 8);
  assert.equal(f.sounds.some(s => s.id === 2589), false);
  assert.equal(f.boxes.includes(193), false);
});

/** The line on screen as each of `flags` is set, reading a talk through. */
async function notedAt(t, [who, open, picks], flags) {
  const f = actor(t, who), noted = {};
  await X.readThrough(f, open, [...picks], ({ text }) => { for (const name of flags) if (has(f, name)) noted[name] ??= text; });
  return noted;
}
// 1695 t6058-6158, t6430-6470, t6555-6640 and the body at t6350; f56c6e47712843e9a9e87cd26aec2db0 the same.
for (const [talk, flag, line] of [
  ["Constantinius", "met.const", /^For example, I've sponsored tonight's lead actor, Livius/],
  ["Constantinius and Livius", "investigated.const", /^I can only hope his understudy/],
  ["Cozyac and Livius", "investigated.cozyac", /^I'm an older man\./],
  ["Pavo and Livius", "investigated.pavo", /^Oh, that's a good point\.\.\. In that case, I don't know/],
  ["Xocotla and Livius", "investigated.xocotla", /^I'm afraid I can't help you there\./],
  ["Constantinius upstairs", "questioned.const", /^Hmm\.\.\.$/],
  ["Cozyac upstairs", "questioned.cozyac", /^Hmm\.\.\. An outstanding debt/],
  ["Pavo upstairs", "questioned.pavo", /^That remains to be seen/],
  ["Xocotla upstairs", "questioned.xocotla", /^Hmm\.\.\. I see/],
  ["Adala, not yet", "questioned.patzi", /^What a convenient excuse/],
  ["the body", "body", /^A few cuts and scrapes/],
]) test(`${talk}: ${flag} is noted at its line, not before`, async (t) => {
  assert.match((await notedAt(t, X.TALKS[talk], [flag]))[flag] ?? "never", line);
});

test("the last guest questioned: the accusation is open at once", async (t) => {
  const f = actor(t, { stage: 28, at: X.TOP, flags: X.ASKED.slice(0, 3) }), said = [];
  await X.readThrough(f, X.toActor("Xocotla"), ["Yes."], ({ text }) => said.push(text));
  assert.ok(said.some((text) => text.startsWith("Xocotla! I believe you were responsible")), said.join("|"));
});

/** Reads on until the `n`th fade out. */
async function toFade(f, open, picks, n = 1) {
  await open(f);
  const outs = () => f.fades.filter(({ out }) => out).length;
  for (let i = 0; i < 400 && outs() < n; i++) if (!await X.goOn(f, picks)) tick(f);
  assert.equal(outs(), n, "it fades out");
}

// 1695 t6036-6040, f56c6e47712843e9a9e87cd26aec2db0 the same.
test("the first villa entry still requires the uniform at the move", async t => {
  const [who, open, picks] = X.TALKS["the head butler"], f = actor(t, who);
  await toFade(f, open, [...picks]);
  const tile = at(f);
  tick(f, 2);
  f.player.getEquipment().setItem(core.Equipment.BODY_SLOT, new core.Item(-1, 0));
  tick(f, 6);
  assert.deepEqual([at(f), h.stage(f), varbit(f, 14283)], [tile, 12, 0]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("into the villa: the Head Butler takes everything with the move, not before", async (t) => {
  const f = actor(t, { ...X.TALKS["the head butler"][0], items: () => [I.LOBSTER] });
  await toFade(f, X.TALKS["the head butler"][1], ["I am."]);
  tick(f, 2);
  assert.deepEqual([X.pack(f, I.LOBSTER), varbit(f, 14283), h.stage(f)], [1, 0, 12]);
  tick(f);
  assert.deepEqual([X.pack(f, I.LOBSTER), varbit(f, 14283), h.stage(f)], [0, 5, 14]);
  assert.equal(f.player.getEquipment().get(core.Equipment.WEAPON_SLOT).getId(), I.BUTLERS_TRAY_3);
});

// 1695 t6272, f56c6e47712843e9a9e87cd26aec2db0 t1115.
test("the questioning over: the case file, the stage and the way out come together", async (t) => {
  const f = actor(t, X.TALKS["the man on the floor"][0]);
  await toFade(f, X.TALKS["the man on the floor"][1], [], 2);
  tick(f, 2);
  assert.deepEqual([h.stage(f), at(f), X.pack(f, I.CASE_FILE)], [21, [1438, 2938, 0], 0]);
  tick(f);
  assert.deepEqual([h.stage(f), at(f), X.pack(f, I.CASE_FILE)], [22, [1438, 2940, 0], 1]);
});

// Ours: no public recording has a full pack here.
test("the case file with a full pack: it lies where the player comes out, once", async (t) => {
  const f = actor(t, { ...X.TALKS["the man on the floor"][0], items: () => Array(28).fill(I.LOBSTER) });
  await toFade(f, X.TALKS["the man on the floor"][1], [], 2);
  tick(f, 3);
  const files = core.World.getItems().filter((item) => item.getItem().getId() === I.CASE_FILE && !item.isPendingRemoval())
    .map((item) => { const l = item.getPosition(); return [l.getX(), l.getY(), l.getZ()]; });
  assert.deepEqual([h.stage(f), at(f), X.pack(f, I.CASE_FILE), files], [22, [1438, 2940, 0], 0, [[1438, 2940, 0]]]);
});

const where = (f, name) => { const l = X.ownActor(f, name).getLocation(); return [l.getX(), l.getY()]; };
const forms = (f) => Object.fromEntries([...core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player).map((npc) => [npc.getDefinition().getName(), npc.getId()]));
/** Hits of these sizes from one on the other, queued and landed in one tick by the engine's own combat. */
function strike(from, to, ...sizes) {
  const { PendingHit, CombatFactory } = core;
  for (const damage of sizes) CombatFactory.addPendingHit(new PendingHit(from, to, CombatFactory.getMethod(from), { delay: 0, damage, rollAccuracy: false }));
  to.getCombat().getHitQueue().process(core.World.getProcessCycle() + 1);
}
/** The recorded last hit: 2 to 1 (f56c6e47712843e9a9e87cd26aec2db0 t2006). */
function lastBlow(f) {
  const adala = X.boss(f);
  adala.setHitpoints(2);
  strike(f.player, adala, 1);
  assert.equal(adala.getHitpoints(), 1);
  assert.notEqual(X.boss(f)?.getId(), 13824, "she stops");
}
const bar = (f) => [f.player.getPacketSender().getVarp(1683), varbit(f, 6099), varbit(f, 6100), varbit(f, 12401)];
test("Adala cannot be held by windows or another chat, and a shove ends the encounter", async () => {
  for (const [name, leave] of Object.entries({ ...windows, "other": talks["another dialogue"], shove: f => X.force(f),
    ...X.AWAY, logout: X.logout })) for (const phase of [-1, 0, 1, 2]) await X.each(async t => {
    const f = actor(t, { stage: 28, at: X.TOP, flags: X.ASKED });
    await X.fightAdala(f);
    if (phase >= 0) { lastBlow(f); tick(f, phase); }
    await leave(f);
    for (let i = 0; i < 165; i++) tick(f);
    assert.deepEqual([has(f, "fight.active"), bar(f)[0]], [false, -1], name + phase);
    if (phase < 0 && name !== "a death") assert.equal(h.stage(f), 30, name);
  });
});

const STEPS = { Hutza: [[1442, 2935], [1443, 2936]], Pavo: [[1442, 2931], [1441, 2931]], Cozyac: [[1442, 2929], [1442, 2930]], Xocotla: [[1444, 2928], [1444, 2929]] };

// 1695 t6659-6712, f56c6e47712843e9a9e87cd26aec2db0 t1936-2016.
test("Adala's fight: her bar, the others a step back, and three ticks from her last hitpoint to her words", async (t) => {
  const f = actor(t, { stage: 28, at: X.TOP, flags: X.ASKED });
  for (const [name, [before]] of Object.entries(STEPS)) assert.deepEqual(where(f, name), before, name);
  await X.fightAdala(f);
  assert.equal(h.stage(f), 30);
  assert.deepEqual(bar(f), [13824, 60, 60, 1]);
  for (const [name, [, back]] of Object.entries(STEPS)) assert.deepEqual(where(f, name), back, name);
  const { Hutza, Patzi } = forms(f);
  assert.deepEqual([Hutza, Patzi], [13850, 13844]);
  X.boss(f).setHitpoints(41);
  tick(f);
  assert.deepEqual(bar(f), [13824, 41, 60, 1], "the bar follows her");
  lastBlow(f);
  assert.notEqual(X.boss(f)?.getId(), 13824, "she stops");
  assert.deepEqual([h.stage(f), varbit(f, 11229), h.shown(f)], [30, 0, null]);
  tick(f, 2);
  assert.deepEqual([h.stage(f), h.shown(f)], [30, null]);
  assert.deepEqual(bar(f).slice(1), [1, 60, 1], "her last hitpoint stays on the bar");
  tick(f);
  assert.equal(h.shown(f)?.text, "Stop! You're too good for me! You win!");
  assert.deepEqual([h.stage(f), varbit(f, 11229)], [32, 1]);
  // f56c6e47712843e9a9e87cd26aec2db0 t2009-2010, 38f9b57f0467402589c594a3266f8584 t4861-4862.
  for (const [name, [, back]] of Object.entries(STEPS)) assert.deepEqual(where(f, name), back, `${name}, as she speaks`);
  assert.deepEqual([forms(f).Hutza, forms(f).Patzi], [13850, 13844]);
  tick(f);
  for (const [name, [before]] of Object.entries(STEPS)) assert.deepEqual(where(f, name), before, `${name}, a tick later`);
  assert.deepEqual([forms(f).Hutza, forms(f).Patzi], [13835, 13818]);
  tick(f, 5);
  assert.equal(varbit(f, 12401), 1);
  tick(f, 1);
  assert.deepEqual(bar(f), [-1, 0, 0, 0], "seven ticks after her words");
});

const STOP = "Stop! You're too good for me! You win!";
const fighting = async (t) => {
  const f = actor(t, { stage: 28, at: X.TOP, flags: X.ASKED });
  await X.fightAdala(f);
  return f;
};
/** How the fight ended, once for each time it did: 1 won, 0 lost. */
const outcomes = (f, from) => f.calls.slice(from).filter(({ name, args }) => name === "sendVarbit" && args[0] === 11229).map(({ args }) => args[1]);
/** Three ticks from now she says so, once, and the fight is won. */
function yields(f, what) {
  const from = f.calls.length;
  for (const wait of [0, 1, 2]) {
    assert.deepEqual([h.stage(f), h.shown(f), outcomes(f, from)], [30, null, []], `${what}, ${wait} ticks after`);
    tick(f);
  }
  assert.deepEqual([h.stage(f), h.shown(f)?.text, has(f, "fight.won"), has(f, "fight.lost")], [32, STOP, true, false], what);
  tick(f, 10);
  assert.deepEqual([h.stage(f), h.shown(f)?.text, outcomes(f, from)], [32, STOP, [1]], `${what}, once`);
}

// 2 to 1: f56c6e47712843e9a9e87cd26aec2db0 t2006-2009. 9 to 1: 38f9b57f0467402589c594a3266f8584 t4858-4861.
for (const [before, damage, left] of [[2, 1, 1], [9, 8, 1], [9, 9, 0]]) test(`Adala's last hit, ${before} to ${left}: her words on the third tick, with no other hit`, async (t) => {
  const f = await fighting(t), adala = X.boss(f);
  adala.setHitpoints(before);
  strike(f.player, adala, damage);
  assert.equal(adala.getHitpoints(), left);
  yields(f, `${before} to ${left}`);
});

test("Adala fights on with 2 hitpoints left, and the player with 11", async (t) => {
  const f = await fighting(t), adala = X.boss(f);
  adala.setHitpoints(9);
  strike(f.player, adala, 7);
  f.player.setHitpoints(12);
  strike(adala, f.player, 1);
  tick(f, 6);
  assert.deepEqual([adala.getHitpoints(), f.player.getHitpoints(), X.boss(f) === adala, has(f, "fight.active"), h.stage(f)], [2, 11, true, true, 30]);
});

test("a second hit in the tick Adala gives in neither kills her nor ends the fight again", async (t) => {
  for (const hits of [[4, 1], [4, 5], [5, 5]]) await X.each(async (t) => {
    const f = await fighting(t), adala = X.boss(f);
    adala.setHitpoints(5);
    strike(f.player, adala, ...hits);
    assert.equal(adala.getHitpoints(), 0);
    assert.ok(!adala.isDyingFunction(), `${hits}: she does not die`);
    yields(f, String(hits));
  });
});

// Ours: no public recording loses the fight.
for (const [before, damage, left] of [[12, 5, 7], [11, 1, 10], [10, 0, 10], [9, 9, 10]]) test(`the player hit from ${before} for ${damage}: the fight is lost at once`, async (t) => {
  const f = await fighting(t), from = f.calls.length;
  f.player.setHitpoints(before);
  strike(X.boss(f), f.player, damage);
  const lost = [32, false, false, true, left];
  const now = () => [h.stage(f), has(f, "fight.active"), has(f, "fight.won"), has(f, "fight.lost"), f.player.getHitpoints()];
  assert.deepEqual(now(), lost);
  assert.notEqual(X.boss(f)?.getId(), 13824, "she stops");
  tick(f, 10);
  assert.deepEqual(now(), lost);
  assert.deepEqual(outcomes(f, from), [0], "once");
  assert.ok(!f.player.isDyingReturn());
});

test("Adala and the player both hit low in one tick: the first to land decides", async () => {
  for (const first of ["Adala", "the player"]) await X.each(async (t) => {
    const f = await fighting(t), adala = X.boss(f), from = f.calls.length;
    adala.setHitpoints(2);
    f.player.setHitpoints(12);
    const blows = [() => strike(f.player, adala, 1), () => strike(adala, f.player, 5)];
    for (const blow of first === "Adala" ? blows : blows.reverse()) blow();
    tick(f, 10);
    assert.deepEqual([h.stage(f), has(f, "fight.won"), has(f, "fight.lost")], [32, first === "Adala", first !== "Adala"], first);
    assert.deepEqual(outcomes(f, from), [first === "Adala" ? 1 : 0], first);
  });
});

test("two players fight their own Adala: a last hit ends only its own fight", async (t) => {
  const one = await fighting(t), two = await fighting(t), other = X.boss(two);
  X.boss(one).setHitpoints(2);
  other.setHitpoints(9);
  strike(one.player, X.boss(one), 1);
  yields(one, "the first");
  assert.deepEqual([h.stage(two), has(two, "fight.active"), X.boss(two) === other, other.getHitpoints(), h.shown(two)], [30, true, true, 9, null]);
  strike(two.player, other, 8);
  yields(two, "the second");
});

test("Adala keeps damage through a break in contact and a meal", async t => {
  const f = actor(t, { stage: 28, at: X.TOP, flags: X.ASKED, items: [I.LOBSTER] });
  await X.fightAdala(f);
  const boss = X.boss(f);
  boss.setHitpoints(40);
  f.player.setHitpoints(28);
  await X.onItem("LOBSTER", 2)(f);
  assert.ok(f.player.getHitpoints() > 28);
  tick(f, 50);
  assert.equal(X.boss(f), boss);
  assert.deepEqual(bar(f).slice(0, 2), [13824, 40]);
  lastBlow(f);
  tick(f, 3);
  assert.equal(h.stage(f), 32);
});

for (const reason of ["lost pursuit", "removed fighter"]) test(`Adala: ${reason} clears the bar and permits another accusation`, async t => {
  const f = actor(t, { stage: 28, at: X.TOP, flags: X.ASKED });
  await X.fightAdala(f);
  if (reason === "removed fighter") h.PM.removeNpc(X.boss(f));
  else await X.send(f, { type: "move", worldX: 1431, worldY: 2940, modifierFlags: 0, run: false });
  for (let i = 0; i < 180 && has(f, "fight.active"); i++) X.fightTick(f);
  assert.deepEqual([h.stage(f), has(f, "fight.active"), bar(f)[0]], [30, false, -1]);
  step(f, X.TOP);
  await X.fightAdala(f);
  assert.equal(bar(f)[0], 13824);
});

test("Adala's fight broken off: the bar goes, and she can be accused again", async (t) => {
  const f = actor(t, { stage: 28, at: X.TOP, flags: X.ASKED });
  await X.fightAdala(f);
  step(f, X.VILLA);
  assert.deepEqual(bar(f), [-1, 0, 0, 0]);
  assert.deepEqual([h.stage(f), has(f, "fight.active")], [30, false]);
  step(f, X.TOP);
  await X.fightAdala(f);
  assert.deepEqual(bar(f), [13824, 60, 60, 1]);
});

/** Upstairs, a tick after her last hitpoint. */
async function beaten(t) {
  const f = actor(t, { stage: 28, at: X.TOP, flags: X.ASKED });
  await X.fightAdala(f);
  lastBlow(f);
  tick(f);
  return f;
}
// Ours: no public recording leaves the fight. A death in it is safe. Travel before resolution cancels credit.
const STAY = [32, "Stop! You're too good for me! You win!"], LEFT = [30, undefined];
const LEAVING = { "a death": STAY, "a spell": LEFT, "a teleport tab": LEFT, "a move by the server": LEFT, "a logout": LEFT };
for (const [exit, leave] of Object.entries({ ...X.AWAY, "a logout": X.logout, ...X.CLICKS })) {
  const [stage, line] = LEAVING[exit] ?? STAY;
  test(`Adala's last hitpoint, then ${exit} before her words: ${line ? "they come" : "they do not"}, stage ${stage}`, async (t) => {
    const f = await beaten(t);
    await leave(f);
    tick(f, 6);
    assert.deepEqual([h.stage(f), has(f, "fight.active"), h.shown(f)?.text], [stage, false, line]);
    if (line) assert.ok(f.player.getHitpoints() > 0);
  });
}

test("leaving on each tick after Adala yields clears only her bar, even on the zero HP path", async () => {
  for (let wait = 0; wait <= 7; wait++) await X.each(async t => {
    const f = actor(t, { stage: 28, at: X.TOP, flags: X.ASKED });
    await X.fightAdala(f);
    X.boss(f).setHitpoints(0);
    tick(f, 3 + wait);
    assert.equal(h.stage(f), 32);
    assert.equal(varbit(f, 12401), wait < 7 ? 1 : 0);
    step(f, X.VILLA);
    tick(f, 16);
    assert.deepEqual(bar(f), [-1, 0, 0, 0]);
    assert.equal(h.stage(f), 32);
  });
  await X.each(async t => {
    const f = await beaten(t);
    tick(f, 2);
    h.PM.emitCustomEvent("boss-hud:show", { player: f.player, npcId: 2042, current: 50, maximum: 100 });
    step(f, X.VILLA);
    tick(f, 16);
    assert.deepEqual(bar(f), [2042, 50, 100, 1]);
  });
});

test("logout after surrender and teleport during the yield do not strand the bar", async () => {
  for (const leave of [X.logout, X.AWAY["a spell"], X.AWAY["a teleport tab"]]) await X.each(async t => {
    const f = await beaten(t);
    if (leave === X.logout) tick(f, 2);
    await leave(f);
    tick(f, 16);
    assert.equal(h.stage(f), leave === X.logout ? 32 : 30);
    assert.deepEqual(bar(f), [-1, 0, 0, 0]);
  });
});

for (const loss of ["stage", "force", "move", "spell", "tablet"]) test(`Adala's surrender rechecks ${loss} on the last tick`, async t => {
  const f = await beaten(t);
  tick(f);
  if (loss === "stage") f.player.setAttribute(X.STAGE, 28);
  if (loss === "force") X.force(f, 4);
  if (loss === "move") f.player.moveTo(f.player.getLocation().clone());
  if (loss === "spell") X.AWAY["a spell"](f);
  if (loss === "tablet") X.AWAY["a teleport tab"](f);
  tick(f, 12);
  assert.equal(h.stage(f), loss === "stage" ? 28 : 30);
  assert.equal(has(f, "fight.active"), false);
  assert.deepEqual(bar(f), [-1, 0, 0, 0]);
  if (loss === "move") {
    await X.fightAdala(f);
    assert.equal(has(f, "fight.active"), true);
  }
});
