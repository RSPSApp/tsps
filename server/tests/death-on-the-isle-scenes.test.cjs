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
    assert.deepEqual(cast(f), [], "backstage, no scene");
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
      assert.deepEqual(cast(f), [], `${what}: no scene`);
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

