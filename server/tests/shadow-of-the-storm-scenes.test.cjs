// Run after `yarn build`: node --test tests/shadow-of-the-storm-scenes.test.cjs
//
// Shadow of the Storm's three cutscenes: the escort, the first ritual's end and the summoning. That a cutscene holds the player's own clicks, and
// what each leaves behind for one taken out of it, are ours: no recording tries either.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const X = require("./helpers/shadow-of-the-storm.cjs");
const { h, S, BIT, ALL_ARRIVED, NPC, ROOM, DOWN, HELPERS, DENATH_ORDER, BOOK_ORDER, tick, at, varbit, own, each, actor, talkTo, itemOption, speaks, free } = X;

const Voyage = require("../plugins/quests/ghostsahoy/Voyage.GhostsAhoy");
const FADE_TARGET = (161 << 16) | 1;

let core, I, N;
before(async () => { ({ core, I, N } = await X.setup()); });
after(() => h.PM.emitServerShutdown({}));

const BLACK = () => [["CAPE_SLOT", I.BLACK_CAPE], ["BODY_SLOT", I.BLACK_DESERT_SHIRT], ["LEG_SLOT", I.BLACK_DESERT_ROBE]];
const helpers = (f) => Number(f.player.getAttribute(HELPERS)) || 0;
const inScene = (f) => varbit(f, 542) === 1;

/** Goes through the talk with `picks` for its menus until `done`. */
async function goTo(f, picks, done) {
  for (let i = 0; i < 80 && !done(f); i++) {
    const line = speaks(f);
    if (!line) tick(f);
    else if (line.who === "menu") await h.choose(f, picks.shift());
    else await h.continueLine(f);
  }
  assert.ok(done(f), `reached, stage ${h.stage(f)} at ${at(f)}: ${JSON.stringify(f.said.slice(-6))}`);
}
async function chant(t, stage, order, helperBits) {
  const f = actor(t, { stage, at: ROOM, items: () => [I.DEMONIC_SIGIL, I.SILVERLIGHT_2, I.DEMONIC_TOME], helpers: helperBits });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  tick(f, 2);
  f.player.moveTo(new core.Location(...(stage === S.READY ? [2720, 4903, 2] : [2718, 4902, 2])));
  tick(f, 2);
  await itemOption(f, I.DEMONIC_SIGIL, "Chant");
  await goTo(f, [...order], inScene);
  return f;
}
const SCENES = {
  "the escort": async (t) => {
    const f = actor(t, { stage: S.INFILTRATE, at: DOWN, items: () => [I.SILVERLIGHT_2], worn: BLACK });
    await talkTo(NPC.DAVE_PORTAL)(f);
    await goTo(f, ["I want to join your group.", "I'm evil!"], () => h.stage(f) === S.IN_GROUP);
    return f;
  },
  "the first ritual's end": (t) => chant(t, S.RITUAL, DENATH_ORDER, 0),
  "the summoning": (t) => chant(t, S.READY, BOOK_ORDER, ALL_ARRIVED),
};
/** Ticks into the scene at which each exit is tried. */
const AT = { "the escort": [0, 1, 12, 38], "the first ritual's end": [0, 6, 14], "the summoning": [0, 4, 9] };

for (const [name, enter] of Object.entries(SCENES)) {
  test(`${name}: the player's own clicks leave the scene and its line as they are`, async () => {
    for (const [index, [click, press]] of Object.entries(X.CLICKS).entries()) await each(async (t) => {
      const f = await enter(t), ticks = AT[name][index % AT[name].length];
      tick(f, ticks);
      const before = [f.player.getPacketSender().getChatboxGroupId(), speaks(f)?.text, ...at(f)], what = `${click} ${ticks} ticks in`;
      const running = f.player.isRunningReturn();
      await press(f);
      assert.deepEqual([f.player.getPacketSender().getChatboxGroupId(), speaks(f)?.text, ...at(f)], before, what);
      assert.equal(f.player.isRunningReturn(), running, what);
    });
  });

  test(`${name}: one taken out of it is free, with no box, camera or cutscene left on`, async () => {
    for (const [exit, leave] of Object.entries(X.AWAY)) for (const ticks of AT[name]) await each(async (t) => {
      const f = await enter(t), what = `${exit} ${ticks} ticks in`;
      tick(f, ticks);
      const stage = h.stage(f), stale = speaks(f) && X.packetFor(f);
      await leave(f);
      if (exit === "a spell" || exit === "a teleport tab") {
        // The scene refuses a teleport; nothing changes for one who tried.
        tick(f, 8);
        if (at(f)[0] > 2600 && at(f)[0] < 2800) return;
      }
      const said = f.said.length;
      if (stale) await X.send(f, stale); // the Continue of the line they left
      tick(f, 45);
      assert.deepEqual(f.said.slice(said).filter((line) => line.text && line.who !== "ActionDialogue"), [], what);
      assert.equal(h.stage(f), stage, what);
      assert.ok(!(at(f)[0] > 2600 && at(f)[0] < 2800), `${what}: ${at(f)}`);
      free(f, what);
      if (stage >= S.RITUAL_DONE) assert.ok(helpers(f) & BIT.DENATH, `${what}: Denath is gone`);
      if (stage >= S.SUMMONED) assert.ok(helpers(f) & BIT.MATTHEW, `${what}: Matthew is dead`);
      await X.send(f, { type: "move", worldX: at(f)[0] + 2, worldY: at(f)[1], modifierFlags: 0, run: false });
      const was = at(f);
      tick(f, 3);
      assert.notDeepEqual(at(f), was, `${what}: walks`);
    });
  });
}

for (const [name, enter] of Object.entries(SCENES)) {
  test(`${name}: a logout in it plays nothing on, and the next login is free`, async () => {
    for (const ticks of AT[name]) await each(async (t) => {
      const f = await enter(t), what = `${ticks} ticks in`;
      tick(f, ticks);
      const stage = h.stage(f), said = f.said.length;
      X.logout(f);
      for (let i = 0; i < 45; i++) core.TaskManager.process();
      assert.equal(h.stage(f), stage, what);
      assert.equal(f.said.length, said, what);
      f.player.setRegistered(true);
      h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
      tick(f);
      assert.equal(varbit(f, 542), 0, what);
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, what);
      assert.equal(h.stage(f), stage, what);
      if (stage >= S.RITUAL_DONE) assert.ok(helpers(f) & BIT.DENATH, `${what}: Denath is gone`);
    });
  });
}

/** Every other chat and window, how it opens, and whether it is still what is on the screen. */
const OTHERS = Object.entries({ ...X.WINDOWS, ...Object.fromEntries(X.KINDS.map((kind) => [kind, [(f) => { f.other = X.replaceTalk(f, kind); },
  (f) => f.player.getPacketSender().getChatboxGroupId() === f.other.group]])) });
/** The scene has let them go: nothing of it is on, though what replaced it is still unanswered. */
const letGo = (f, what) => {
  assert.equal(varbit(f, 542), 0, `${what}: the cutscene is over`);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${what}: free`);
  assert.equal(f.player.isUntargetable(), false, `${what}: untargetable`);
  assert.equal(f.view.moved, false, `${what}: the camera`);
};
for (const [name, enter] of Object.entries(SCENES)) for (const ticks of AT[name]) {
  test(`${name}, ${ticks} ticks in: another chat or a window stays as it is with nothing over or under it, and the player is let go before it is answered`, async () => {
    for (const [kind, [open, up]] of OTHERS) await each(async (t) => {
      const f = await enter(t);
      tick(f, ticks);
      open(f);
      assert.ok(up(f), `control: ${kind}`);
      const boxes = f.boxes.length, stage = h.stage(f);
      tick(f, 2);
      letGo(f, `${kind}, 2 ticks on`);
      const stands = at(f);
      tick(f, 53);
      assert.ok(up(f), `${kind}: still up`);
      assert.deepEqual(f.boxes.slice(boxes), [], `${kind}: no box`);
      assert.equal(h.stage(f), stage, kind);
      letGo(f, kind);
      if (f.other) await X.send(f, { type: "dialogue_continue", ...f.other.answer });
      else { f.player.getPacketSender().sendInterfaceRemoval(); f.player.setEnteredAmountAction(null); }
      tick(f, 3);
      assert.deepEqual(f.boxes.slice(boxes), [], `${kind}: nor after it`);
      assert.deepEqual(at(f), stands, `${kind}: nothing walks them on`);
      await X.send(f, { type: "move", worldX: at(f)[0], worldY: at(f)[1] - 1, modifierFlags: 0, run: false });
      const was = at(f);
      tick(f, 3);
      if (name !== "the summoning") assert.notDeepEqual(at(f), was, `${kind}: walks`);
    });
  });
}

for (const [name, enter] of Object.entries(SCENES)) {
  test(`${name}: a shove, or a move to the tile they stand on, ends it where they are`, async () => {
    const shoves = { "a shove": X.force, "a move to their own tile": (f) => { f.player.moveTo(f.player.getLocation().clone()); } };
    for (const [kind, shove] of Object.entries(shoves)) for (const ticks of AT[name]) await each(async (t) => {
      const f = await enter(t), what = `${kind} ${ticks} ticks in`;
      tick(f, ticks);
      const boxes = f.boxes.length;
      shove(f);
      tick(f, 40);
      letGo(f, what);
      assert.deepEqual(f.boxes.slice(boxes), [], what);
    });
  });
}

/** The ticks between the last word and the cutscene, or a wrong chant's answer: nothing of the quest is on the screen. */
async function chanted(t, stage, order, helperBits) {
  const f = actor(t, { stage, at: ROOM, items: () => [I.DEMONIC_SIGIL, I.SILVERLIGHT_2, I.DEMONIC_TOME], helpers: helperBits });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  tick(f, 2);
  f.player.moveTo(new core.Location(...(stage === S.READY ? [2720, 4903, 2] : [2718, 4902, 2])));
  tick(f, 2);
  await itemOption(f, I.DEMONIC_SIGIL, "Chant");
  const completion = 2880, picks = [...order];
  await goTo(f, picks, () => f.animations.some((a) => a.id === completion));
  return f;
}
test("the ticks after a chant: another chat, a window or a shove then leaves the ritual's scene or answer out", async () => {
  const wrong = ["Caldar", "Caldar", "Caldar", "Caldar", "Caldar"];
  for (const [what, stage, order, bits] of [["right", S.RITUAL, DENATH_ORDER, 0], ["wrong", S.RITUAL, wrong, 0], ["wrong again", S.READY, wrong, ALL_ARRIVED]]) {
    for (const [kind, [open, up]] of [...OTHERS, ["a shove", [X.force, () => true]]]) await each(async (t) => {
      const f = await chanted(t, stage, order, bits), after = h.stage(f);
      assert.equal(after, what === "right" ? S.RITUAL_DONE : stage, "control: the chant is over");
      assert.equal(inScene(f), false, "control: before the cutscene");
      open(f);
      const boxes = f.boxes.length;
      tick(f, 30);
      assert.ok(up(f), `${what}, ${kind}: still up`);
      assert.deepEqual(f.boxes.slice(boxes), [], `${what}, ${kind}: no box`);
      assert.equal(h.stage(f), after);
      letGo(f, `${what}, ${kind}`);
      if (what === "right") assert.ok(helpers(f) & BIT.DENATH, `${kind}: Denath is gone all the same`);
    });
  }
});

test("a chant that another chat or a window replaces is over: no outcome, whatever was said", async () => {
  for (const words of [2, 5]) for (const [kind, [open, up]] of OTHERS) await each(async (t) => {
    const f = actor(t, { stage: S.RITUAL, at: ROOM, items: () => [I.DEMONIC_SIGIL, I.SILVERLIGHT_2] }), what = `${kind} after ${words} words`;
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    tick(f, 2);
    await itemOption(f, I.DEMONIC_SIGIL, "Chant");
    const picks = DENATH_ORDER.slice(0, words);
    await goTo(f, picks, () => !picks.length);
    open(f);
    const boxes = f.boxes.length;
    tick(f, 30);
    assert.ok(up(f), `${what}: still up`);
    assert.deepEqual(f.boxes.slice(boxes), [], what);
    assert.equal(h.stage(f), S.RITUAL, what);
    letGo(f, what);
  });
});

test("one carried off as the escort begins is not left in the dark", async () => {
  await each(async (t) => {
    const f = await SCENES["the escort"](t), FADE = 174;
    tick(f);
    f.player.moveTo(new core.Location(...X.LUMBRIDGE));
    tick(f, 6);
    assert.equal(f.player.getPacketSender().isSubInterfaceOpen(FADE), false);
  });
});

/** Another feature's fade or overlay where the escort's fade is (161:1): the Ghosts Ahoy sailing's own, and one mounted alone. */
const FADES = {
  "a sailing's fade": (f) => { f.player.getInventory().adds(I.ECTO_TOKEN, 25); assert.equal(Voyage.sail(f.player), true, "control: they sail"); },
  "a fade": (f) => { f.player.getPacketSender().mountSubInterface(FADE_TARGET, 174, 1); },
  "another overlay": (f) => { f.player.getPacketSender().mountSubInterface(FADE_TARGET, 296, 1); },
};
test("another feature's fade in the place of the escort's own ends the escort and stays, with a bank over it or without", async () => {
  for (const [kind, fade] of Object.entries(FADES)) for (const bank of [false, true]) for (const ticks of [0, 1, 2, 3]) await each(async (t) => {
    const f = await SCENES["the escort"](t), sender = f.player.getPacketSender(), what = `${kind} ${ticks} ticks in${bank ? ", and a bank" : ""}`;
    tick(f, ticks);
    fade(f);
    const mount = sender.getSubInterfaceAt(FADE_TARGET);
    assert.ok(mount, `control: ${what}`);
    if (bank) f.player.getBank(0).open();
    const boxes = f.boxes.length;
    tick(f, 2);
    assert.equal(sender.getSubInterfaceAt(FADE_TARGET), mount, `${what}: still that one`);
    assert.deepEqual([inScene(f), f.view.moved, f.player.isUntargetable()], [false, false, false], `${what}: the escort is over`);
    if (bank) assert.equal(f.player.getInterfaceId(), 12, what);
    if (kind === "a sailing's fade") return;
    tick(f, 50);
    assert.equal(sender.getSubInterfaceAt(FADE_TARGET), mount, `${what}: and stays`);
    assert.deepEqual([f.boxes.slice(boxes), h.stage(f)], [[], S.IN_GROUP], what);
    letGo(f, what);
  });
});
test("another feature's fade over any cutscene, its own fade long gone, ends it and stays", async () => {
  for (const [name, ticks] of [["the escort", 12], ["the escort", 38], ["the first ritual's end", 6], ["the summoning", 4]]) await each(async (t) => {
    const f = await SCENES[name](t), sender = f.player.getPacketSender(), what = `${name} ${ticks} ticks in`;
    tick(f, ticks);
    assert.equal(sender.getSubInterfaceAt(FADE_TARGET), undefined, `control: ${what}`);
    FADES["a fade"](f);
    const mount = sender.getSubInterfaceAt(FADE_TARGET), boxes = f.boxes.length;
    tick(f, 2);
    letGo(f, what);
    tick(f, 45);
    assert.equal(sender.getSubInterfaceAt(FADE_TARGET), mount, `${what}: still that one`);
    assert.deepEqual(f.boxes.slice(boxes), [], what);
  });
});
test("the escort's own fade is gone after it, however it ended", async () => {
  for (const [kind, end] of [["a bank", X.WINDOWS["a bank"][0]], ["a shove", X.force], ["nothing", () => {}]]) for (const ticks of [0, 1, 2]) await each(async (t) => {
    const f = await SCENES["the escort"](t);
    tick(f, ticks);
    end(f);
    tick(f, 6);
    assert.equal(f.player.getPacketSender().getSubInterfaceAt(FADE_TARGET), undefined, `${kind} ${ticks} ticks in`);
  });
});

test("Tanya's death waits for a window to close or a shove to end, then counts once and gives the camera back", async () => {
  for (const [kind, [open, up]] of [...OTHERS, ["a shove", [X.force]]]) await each(async (t) => {
    const f = actor(t, { stage: S.RITUAL_DONE, at: [2720, 4884, 2], helpers: BIT.DENATH });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    tick(f, 3);
    assert.ok(own(f, 919), "control: she is there");
    const seen = () => f.messages.filter((m) => m.text === "You see Tanya killed by ghosts!").length;
    open(f);
    if (kind !== "a shove") {
      tick(f, 25);
      assert.ok(up(f), `${kind}: still up`);
      assert.deepEqual([h.stage(f), seen()], [S.RITUAL_DONE, 0], kind);
      if (f.other) await X.send(f, { type: "dialogue_continue", ...f.other.answer });
      else { f.player.getPacketSender().sendInterfaceRemoval(); f.player.setEnteredAmountAction(null); }
    }
    tick(f, 14);
    assert.deepEqual([h.stage(f), seen()], [S.PREPARE, 1], kind);
    letGo(f, kind);
  });
});

test("the storm does not meet one who has been carried off the stairs' top", async () => {
  await each(async (t) => {
    const f = actor(t, { stage: S.PREPARE, at: X.LUMBRIDGE, helpers: BIT.DENATH | BIT.TANYA | BIT.ROCKS }), said = "You must fight your way against a sandstorm!";
    h.PM.emitCustomEvent("loc-teleports:arrived", { player: f.player, objectId: 6372 });
    tick(f, 3);
    assert.ok(!f.messages.some((m) => m.text === said));
  });
});

test("the portal closing behind one who is carried off or killed on that tick shows them nothing; the portal shows it when they are back", async () => {
  for (const exit of Object.keys(X.AWAY)) await each(async (t) => {
    const f = actor(t, { stage: S.RITUAL_DONE, at: [2720, 4884, 2], helpers: BIT.DENATH });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    X.AWAY[exit](f);
    tick(f, 14);
    assert.equal(helpers(f) & BIT.TANYA, 0, exit);
    assert.equal(h.stage(f), S.RITUAL_DONE);
    free(f, exit);
    assert.equal(own(f, 919), undefined);
  });
});

test("rocks keep falling on one who stays below in the storm, 2 to 30 ticks apart, and on nobody who has left (db1de8c7 t13976-14032)", async (t) => {
  const ROCKFALL = 1384, random = Math.random;
  t.after(() => { Math.random = random; });
  const after = (roll) => async (t2) => {
    const f = actor(t2, { stage: S.PREPARE, at: [2721, 4886, 0], helpers: BIT.DENATH | BIT.TANYA });
    let falls = 0;
    const sender = f.player.getPacketSender(), sound = sender.sendSoundEffect;
    sender.sendSoundEffect = function (id, ...rest) { if (id === ROCKFALL) falls++; return sound.call(this, id, ...rest); };
    const count = (ticks) => { falls = 0; Math.random = () => roll; tick(f, ticks); Math.random = random; return falls; };
    Math.random = () => 0.999; // the click takes a few ticks: the next fall is 30 off
    await h.clickObject(f, 6372, [2721, 4884]);
    Math.random = random;
    assert.equal(falls, 1, "the first climb is stopped");
    let next = 0;
    for (let i = 0; i < 31 && !next; i++) next = count(1);
    assert.equal(next, 1, "another within 30 ticks");
    const gap = 2 + Math.floor(roll * 29);
    const before = f.player.getHitpoints();
    assert.ok(count(gap * 3 + 1) >= 3, `three more, ${gap} ticks apart`);
    assert.ok(f.player.getHitpoints() < before, "each hurts");
    assert.equal(f.messages.filter((m) => m.text === "You are hit by falling rocks!").length, 1, "the message is the first one's");
    f.player.moveTo(new core.Location(...X.LUMBRIDGE));
    count(3);
    assert.equal(count(70), 0, "none once the player has gone");
    f.player.moveTo(new core.Location(2721, 4886, 0));
    Math.random = () => roll;
    h.PM.emitCustomEvent("loc-teleports:arrived", { player: f.player, objectId: 6373 });
    assert.ok(count(gap + 1) >= 1, "and again after a climb down");
    h.quest().setStage(f.player, S.RITUAL);
    assert.equal(count(70), 0, "none outside the storm");
  };
  for (const roll of [0, 0.5, 0.999]) await each(after(roll));
});

test("falling rocks hit nobody who has left, or is being shoved, before they land", async (t) => {
  // The next fall is as far off as it can be.
  const random = Math.random;
  t.after(() => { Math.random = random; });
  const exits = { ...X.AWAY, "a shove": X.force };
  for (const exit of Object.keys(exits)) await each(async (t) => {
    const f = actor(t, { stage: S.PREPARE, at: [2721, 4886, 0], helpers: BIT.DENATH | BIT.TANYA });
    const before = f.player.getHitpoints(), message = f.player.getPacketSender().sendMessage;
    // Taken away on the tick they fall, before the hit of the tick after.
    f.player.getPacketSender().sendMessage = function (text, ...rest) {
      if (text === "You are hit by falling rocks!") { f.fell = true; exits[exit](f); }
      return message.call(this, text, ...rest);
    };
    Math.random = () => 0.999;
    await h.clickObject(f, 6372, [2721, 4884]);
    Math.random = random;
    assert.ok(f.fell, "control: they fall");
    tick(f, 14);
    assert.equal(f.player.getHitpoints(), before, exit);
  });
});
