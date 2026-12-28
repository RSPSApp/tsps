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

/** What the client is sent about the player's own `names`, tick by tick, as the session's sync builds it. */
function sentAbout(f, names) {
  const sent = [], session = f.player.getSession(), flush = session.flushClient;
  session.flushClient = function (...args) {
    const result = flush.apply(this, args);
    for (const name of names) {
      const npc = X.ownActor(f, name);
      if (!npc) continue;
      sent.push({ tick: f.tick, name, ...session.createNpcView(npc) });
      npc.resetUpdating();
    }
    return result;
  };
  return sent;
}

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
  // One click for each of the play's five exchanges, and no other.
  for (const name of X.PLAY) await X.perform(f, name);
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

// Ours: a recorded stage already reached stays reached, but Hutza must still admit the player.
async function refusedPlay(f) {
  const before = X.state(f);
  for (const [name, option] of [["Naiatli", "Talk-to"], ["Naiatli", "Attack"], ["Clodius", "Attack"]]) {
    const npc = X.ownActor(f, name);
    assert.ok(npc, name);
    const clickType = npc.getDefinition().getActions().indexOf(option) + 1;
    assert.ok(clickType > 0, name + " has " + option);
    const messages = f.messages.length;
    await X.send(f, { type: "npc_option", index: npc.getIndex(), clickType });
    for (let i = 0; i < 16; i++) X.fightTick(f);
    assert.equal(h.shown(f)?.text, undefined, name);
    assert.deepEqual(X.state(f), before, name);
    assert.ok(!f.messages.slice(messages).some(({ text }) => text.startsWith("Clodius:")), name);
  }
}

test("an interrupted admission and a walk back after leaving both need Hutza", async t => {
  const [who, open, picks] = X.TALKS["the killer named"], f = actor(t, who);
  await open(f);
  const left = [...picks];
  for (let i = 0; i < 120 && !f.fades.length; i++) if (!await X.goOn(f, left)) tick(f);
  assert.equal(f.fades.at(-1)?.out, true);
  f.player.getBank(0).open();
  tick(f, 8);
  assert.ok(X.WINDOWS["a bank"][1](f));
  await X.CLICKS.Escape(f);
  tick(f, 2);
  assert.equal(h.stage(f), 42);
  assert.equal(has(f, "on.stage"), false);
  await refusedPlay(f);
  await X.readThrough(f, X.toActor("Hutza"), []);
  assert.equal(has(f, "on.stage"), true);
  await X.readThrough(f, X.toActor("Hutza"), ["Yes."]);
  assert.equal(has(f, "on.stage"), false);
  step(f, X.THEATRE);
  await refusedPlay(f);
});

for (const where of ["worn", "pack", "bank", "ground", "grave", "office"]) {
  test(`Hutza accounts for the prop sword in the ${where}`, async t => {
    const f = actor(t, { stage: 42, at: X.THEATRE }), player = f.player;
    const api = h.PM.createApi("PropSwordTest"), id = I.PROP_SWORD_3, sword = new core.Item(id, 1);
    const bag = player.getInventory(), gear = player.getEquipment(), slot = core.Equipment.WEAPON_SLOT;
    const count = () => require("../plugins/quests/OwnedItems.Quests").amountAnywhere(api, player, id);
    const stored = () => {
      const state = { player };
      h.PM.emitCustomEvent("gravestones:state", state);
      return state;
    };
    if (where === "worn") gear.setItem(slot, sword);
    else if (where === "pack") bag.add(sword, false);
    else if (where === "bank") player.getBank(0).add(sword, false);
    else if (where === "ground") api.getItemOnGroundManager().registerLocation(player, sword, player.getLocation().clone());
    else {
      h.PM.emitCustomEvent("gravestones:met-death", { player });
      for (let i = 0; i < 3; i++) bag.add(new core.Item(I.ABYSSAL_WHIP, 1), false);
      bag.add(sword, false);
      X.AWAY["a death"](f);
      until(f, () => stored().grave?.items.some(item => item?.id === id), 40);
      if (where === "office") {
        player.getAttribute("gravestones:grave").duration = 1;
        until(f, () => stored().office.some(item => item?.id === id), 40);
      }
      step(f, X.THEATRE);
    }
    assert.equal(count(), 1);
    await X.readThrough(f, X.toActor("Hutza"), []);
    assert.equal(count(), 1);
    const local = where === "pack" || where === "worn";
    assert.equal(has(f, "on.stage"), local);
    assert.equal(gear.getAmount(id), Number(local));
    if (where === "bank") {
      player.getBank(0).open();
      core.Bank.withdraw(player, id, player.getBank(0).getSlotForItemId(id), 1, 0);
      assert.equal(bag.getAmount(id), 1);
      await X.CLICKS.Escape(f);
      tick(f, 2);
      await X.readThrough(f, X.toActor("Hutza"), []);
      assert.equal(has(f, "on.stage"), true);
      assert.equal(gear.getAmount(id), 1);
      assert.equal(count(), 1);
    }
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

for (const wait of [0, 2]) test(`Naiatli: the delayed ${wait ? "fall" : "hit"} still requires the play`, async () => {
  for (const loss of ["none", "sword", "admission", "stage", "move", "force", "spell", "tablet"]) await X.each(async t => {
    const f = actor(t, X.stageStep(3)), player = f.player;
    await X.toActor("Naiatli")(f);
    const heard = id => f.sounds.some(sound => sound.id === id);
    for (let i = 0; i < 60 && !heard(2500); i++) if (!await X.goOn(f, [])) tick(f);
    assert.ok(heard(2500));
    tick(f, wait);
    const cue = wait ? 512 : 513;
    assert.equal(heard(cue), false, loss);
    if (loss === "sword") {
      await X.send(f, { type: "widget_action", groupId: 387, childId: 18, widgetId: (387 << 16) | 18,
        buttonNum: 1, slot: -1, itemId: I.PROP_SWORD_3 });
      // If removal is refused, still probe the delayed step with simulated equipment loss.
      if (player.getEquipment().getAmount(I.PROP_SWORD_3)) player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(-1, 0));
    }
    if (loss === "admission") player.setAttribute(X.flag("on.stage"), false);
    if (loss === "stage") player.setAttribute(X.STAGE, 2);
    if (loss === "move") player.moveTo(player.getLocation().clone());
    if (loss === "force") X.force(f);
    if (loss === "spell") X.AWAY["a spell"](f);
    if (loss === "tablet") X.AWAY["a teleport tab"](f);
    if (wait) await X.proceed(f);
    else tick(f);
    assert.equal(heard(cue), loss === "none", loss);
    assert.equal(h.stage(f), loss === "stage" ? 2 : 45);
  });
});

test("Hutza retries a failed sword swap without losing the weapon", async t => {
  const f = actor(t, { stage: 42, at: X.THEATRE }), bag = f.player.getInventory(), equipment = f.player.getEquipment();
  const slot = core.Equipment.WEAPON_SLOT, weapon = I.RUNE_2H_SWORD;
  equipment.setItem(slot, new core.Item(weapon, 1));
  for (let i = 0; i < 28; i++) bag.add(new core.Item(I.LOBSTER, 1), false);
  assert.equal(bag.getFreeSlots(), 0);
  await X.readThrough(f, X.toActor("Hutza"), []);
  assert.equal(has(f, "on.stage"), false);
  assert.equal(equipment.getItems()[slot].getId(), weapon);
  await refusedPlay(f);
  bag.deleteNumber(I.LOBSTER, 1);
  await X.readThrough(f, X.toActor("Hutza"), []);
  assert.equal(has(f, "on.stage"), true);
  assert.equal(equipment.getItems()[slot].getId(), I.PROP_SWORD_3);
  assert.equal(bag.getAmount(weapon), 1);
  await X.toActor("Naiatli")(f);
  await readUntil(f, "At last, the vile villain shows themselves!");
  equipment.setItem(slot, new core.Item(-1, 0));
  await X.proceed(f);
  tick(f, 5);
  assert.equal(h.shown(f)?.text, undefined);
  assert.equal(h.stage(f), 42);
});

const farewell = "And so I take my leave from this mortal coil!";
const finalFight = "death-on-the-isle:final-fight";
const heldGear = "death-on-the-isle:held-gear", villaGear = "death-on-the-isle:villa-gear";
function propCount(player) {
  let n = player.getInventory().getAmount(I.PROP_SWORD_3) + player.getEquipment().getAmount(I.PROP_SWORD_3);
  for (const key of [heldGear, villaGear]) {
    const store = player.getAttribute(key);
    if (store) for (const [id, amount] of [...store.inventory, ...store.equipment]) if (id === I.PROP_SWORD_3) n += amount;
  }
  return n;
}

test("a packed prop sword frees its own slot in a full pack", async t => {
  const f = actor(t, { stage: 42, at: X.THEATRE, items: [I.PROP_SWORD_3, ...Array(27).fill(I.LOBSTER)] });
  const pack = f.player.getInventory();
  pack.setItem(0, new core.Item(I.PROP_SWORD_3, 1, { charges: 7 }));
  assert.equal(pack.get(0).meta.charges, 7);
  const gear = f.player.getEquipment();
  gear.setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.RUNE_2H_SWORD, 1));
  await X.readThrough(f, X.toActor("Hutza"), []);
  assert.equal(has(f, "on.stage"), true);
  assert.equal(gear.getAmount(I.PROP_SWORD_3), 1);
  assert.equal(gear.get(core.Equipment.WEAPON_SLOT).meta?.charges, 7);
  assert.equal(propCount(f.player), 1);
  assert.equal(X.pack(f, I.LOBSTER), 27);
  assert.equal(X.pack(f, I.RUNE_2H_SWORD), 1);
});


for (const retry of ["staff entrance", "theatre"]) test("bank to Butler to Hutza, retry through " + retry, async t => {
  const f = actor(t, { stage: 42, at: [1425, 2919, 0] }), p = f.player, bank = p.getBank(0);
  const id = I.PROP_SWORD_3, bag = p.getInventory(), gear = p.getEquipment();
  bank.add(new core.Item(id, 1), false);
  bank.open();
  core.Bank.withdraw(p, id, bank.getSlotForItemId(id), 1, 0);
  await X.CLICKS.Escape(f);
  tick(f, 2);
  assert.equal(bag.getAmount(id), 1);
  const enter = async () => {
    step(f, [1425, 2919, 0]);
    await X.readThrough(f, X.talkTo("HEAD_BUTLER"), ["I am."]);
    assert.deepEqual(at(f), [1434, 2934, 0]);
    assert.equal(propCount(p), 1);
  };
  await enter();
  assert.ok(p.getAttribute(heldGear).inventory.some(([item]) => item === id));
  step(f, X.THEATRE);
  gear.setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.RUNE_2H_SWORD, 1));
  for (let i = 0; i < 28; i++) bag.add(new core.Item(I.LOBSTER, 1), false);
  await X.readThrough(f, X.toActor("Hutza"), []);
  assert.equal(has(f, "on.stage"), false);
  assert.equal(propCount(p), 1);
  assert.equal(gear.getAmount(I.RUNE_2H_SWORD), 1);
  bag.deleteNumber(I.LOBSTER, 1);
  await X.readThrough(f, X.toActor("Hutza"), []);
  assert.equal(gear.getAmount(id), 1);
  assert.equal(propCount(p), 1);
  assert.equal(bag.getAmount(I.RUNE_2H_SWORD), 1);
  step(f, [1426, 2919, 0]);
  await X.readThrough(f, X.talkTo("HEAD_BUTLER"), ["Yes."]);
  assert.equal(p.getAttribute(heldGear), null);
  assert.ok(p.getAttribute(villaGear).equipment.some(([item]) => item === id));
  assert.equal(propCount(p), 1);
  if (retry === "staff entrance") await enter();
  step(f, X.THEATRE);
  if (!gear.getAmount(id)) await X.readThrough(f, X.toActor("Hutza"), []);
  assert.equal(gear.getAmount(id), 1);
  assert.equal(propCount(p), 1);
  p.setAttribute(X.STAGE, 45);
  p.setAttribute(X.flag("fight.step"), 3);
  for (let i = 0; i < 6; i++) X.fightTick(f); // she runs to her last stand
  await X.readThrough(f, X.toActor("Naiatli"), []);
  assert.equal(h.stage(f), 50);
  assert.equal(propCount(p), 0);
  assert.equal(bag.getAmount(I.LOBSTER), 27);
  assert.equal(bag.getAmount(I.RUNE_2H_SWORD), 1);
});

// F2590-2607 closes and reopens this line. B5491-5497 also waits for Continue.
for (const exit of ["hold", "Escape", "dialogue", ...Object.keys(X.WINDOWS), "relocated"]) {
  test("only answering Naiatli's farewell triggers her fall: " + exit, async t => {
    const f = actor(t, X.stageStep(3)), sounds = id => f.sounds.filter(s => s.id === id).length;
    await X.toActor("Naiatli")(f);
    await readUntil(f, farewell);
    tick(f);
    const stale = X.packetFor(f);
    if (exit === "Escape") await X.CLICKS.Escape(f);
    const other = exit === "dialogue" && X.replaceTalk(f, "another dialogue");
    if (X.WINDOWS[exit]) X.WINDOWS[exit][0](f);
    if (exit === "relocated") {
      f.player.moveTo(new core.Location(...X.LUMBRIDGE));
      await X.send(f, stale);
    }
    tick(f, 25);
    assert.equal(sounds(512), 0);
    assert.equal(f.player.getAttribute(finalFight), 5);
    if (other) X.stillUp(f, other, exit);
    if (X.WINDOWS[exit]) assert.ok(X.WINDOWS[exit][1](f));
    if (exit !== "hold") {
      await X.CLICKS.Escape(f);
      tick(f, 3);
      if (exit === "relocated") step(f, X.ON_STAGE);
      await X.toActor("Naiatli")(f);
    }
    assert.equal(h.shown(f)?.text, farewell);
    await X.proceed(f);
    tick(f, 4);
    assert.equal(sounds(2500), 1);
    assert.equal(sounds(513), 1);
    assert.equal(sounds(512), 1);
    assert.equal(h.shown(f)?.text, "Bravo!");
  });
}

// Both pre-version and current saves already contain the final-fight varbit and Butler slots.
for (const version of [null, 0, 1]) for (const stage of [38, 42, 45, 50]) {
  test("saved stage " + stage + " version " + version + " survives login and resave", async t => {
    const versionKey = "death-on-the-isle:stage-version";
    const persist = savePlayer;
    const save = await X.each(async seed => {
      const { player } = h.actor(seed, { stage, at: stage === 50 ? X.VILLA : X.ON_STAGE });
      if (version != null) player.setAttribute(versionKey, version);
      if (stage === 42) {
        const blank = container => container.getItems().map(() => [-1, 0, null]);
        const inventory = blank(player.getInventory());
        inventory[7] = [I.PROP_SWORD_3, 1, null];
        player.setAttribute(heldGear, { inventory, equipment: blank(player.getEquipment()) });
      } else {
        player.setAttribute(finalFight, stage === 45 ? 5 : 6);
        player.setAttribute(X.flag("fight.step"), 3);
        if (stage === 45) {
          player.setAttribute(X.flag("on.stage"), true);
          player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.PROP_SWORD_3, 1));
        }
      }
      const row = await persist(player);
      if (version !== 0) return row;
      // The modern writer omits defaults. Reproduce a legacy writer's explicit 0 on disk.
      assert.equal(Object.hasOwn(row.attributes, versionKey), false);
      const db = core.GameConstants.PLAYER_PERSISTENCE;
      const update = db.database.prepare("UPDATE player_saves SET save_json = json_set(save_json, ?, 0) WHERE username = ?");
      assert.equal(update.run('$.attributes."' + versionKey + '"', db.saveKey(player.getUsername())).changes, 1);
      return db.load(player.getUsername());
    });
    assert.equal(Object.hasOwn(save.attributes, versionKey), version !== null);
    assert.equal(save.attributes[versionKey], version ?? undefined);
    const f = actor(t, { attributes: { [versionKey]: null } }), p = f.player;
    save.applyToPlayer(p);
    X.login(f);
    tick(f, 3);
    const expected = stage === 38 && version !== 1 ? 40 : stage;
    assert.equal(h.stage(f), expected);
    assert.equal(p.getAttribute(versionKey), 1);
    const before = xp(f, "THIEVING");
    if (stage === 42) {
      await X.readThrough(f, X.toActor("Hutza"), []);
      assert.equal(p.getEquipment().getAmount(I.PROP_SWORD_3), 1);
      assert.equal(propCount(p), 1);
    }
    if (stage === 45) {
      await X.toActor("Naiatli")(f);
      assert.equal(h.shown(f)?.text, farewell);
      await X.readThrough(f, async () => {}, []);
      assert.equal(h.stage(f), 50);
      await X.readThrough(f, X.talkTo("HUTZA"), []);
      assert.equal(f.sounds.filter(s => s.id === 512).length, 1);
      assert.equal(f.sounds.filter(s => s.id === 2500).length, 0);
    }
    assert.equal(xp(f, "THIEVING") - before, stage === 45 ? 10000 : 0);
    const saved = await persist(p);
    assert.equal(saved.attributes[versionKey], 1);
    assert.equal(saved.attributes[X.STAGE], stage <= 42 ? expected : 50);
    if (stage === 42) assert.equal(saved.attributes[heldGear].inventory[7][0], -1);
  });
}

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

const song = (f) => (f.player.getArea() ? h.PM.callArea(f.player.getArea(), "getMusicTrack", f.player) ?? null : null);
// 1695 t6547-6548, f56c6e47712843e9a9e87cd26aec2db0 t1651-1652.
test("the upstairs song waits for this fade to finish", async t => {
  const [who, open, picks] = X.TALKS["the evidence"], f = actor(t, who), control = actor(t, who);
  await toFade(control, open, [...picks]);
  tick(control, 4);
  assert.equal(song(control), 810);
  await toFade(f, open, [...picks]);
  tick(f, 3);
  assert.deepEqual([h.stage(f), song(f)], [28, null]);
  // Ours: broken off after the move, the fade is over and the player is upstairs with everyone.
  f.player.moveTo(f.player.getLocation().clone());
  tick(f, 2);
  assert.equal(song(f), 810);
});

test("upstairs: A Matter of Intrigue starts as the screen comes back", async (t) => {
  const [who, open, picks] = X.TALKS["the evidence"], f = actor(t, who);
  await toFade(f, open, [...picks]);
  tick(f, 3);
  assert.deepEqual([h.stage(f), song(f)], [28, null]);
  tick(f);
  assert.equal(song(f), 810);
});
// F2487-2494 and B5373-5380. The private cast can already be present before the move.
for (const cancel of [false, true]) test("stage song follows the equipment tick, cancelled=" + cancel, async t => {
  const [who, open, picks] = X.TALKS["the killer named"], f = actor(t, who);
  await open(f);
  await readUntil(f, "Well, then we'll have to just speed things along", [...picks]);
  assert.equal(h.stage(f), 42);
  assert.equal(song(f), null);
  for (let i = 0; i < 10 && !f.fades.length; i++) if (!await X.goOn(f, [])) tick(f);
  assert.ok(f.fades.at(-1)?.out);
  for (let i = 0; i < 3; i++) {
    assert.equal(song(f), null);
    assert.equal(f.player.getEquipment().getAmount(I.PROP_SWORD_3), 0);
    if (cancel && i === 2) f.player.getBank(0).open();
    tick(f);
  }
  for (let i = 0; i < 3; i++) {
    assert.equal(song(f), cancel ? null : 242);
    assert.equal(f.player.getEquipment().getAmount(I.PROP_SWORD_3), cancel ? 0 : 1);
    tick(f);
  }
  if (cancel) {
    await X.CLICKS.Escape(f);
    tick(f, 2);
    await X.readThrough(f, X.toActor("Hutza"), []);
    assert.equal(song(f), 242);
    await X.readThrough(f, X.toActor("Hutza"), ["Yes."]);
    assert.equal(song(f), null);
  }
});

for (const stage of [42, 45]) test("villa and theatre entrance stay quiet, stage return restores 242 at " + stage, t => {
  const f = actor(t, { stage, at: X.VILLA, flags: ["on.stage"] });
  assert.equal(song(f), null);
  for (const tile of [X.THEATRE, [1473, 2925, 0], [1472, 2928, 0]]) {
    step(f, tile);
    assert.equal(song(f), null);
  }
  for (const tile of [X.ON_STAGE, [1466, 2932, 0], [1470, 2937, 0]]) {
    step(f, tile);
    assert.equal(song(f), 242);
  }
  step(f, X.VILLA);
  assert.equal(song(f), null);
  step(f, X.ON_STAGE);
  assert.equal(song(f), 242);
  f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(-1, 0));
  assert.equal(song(f), null);
});

// F2494-2607 and B5380-5497 (normal worlds).
test("the stage: Time Out from the first tick on it until Bravo!", async (t) => {
  const [who, open, picks] = X.TALKS["the killer named"], f = actor(t, who);
  await toFade(f, open, [...picks]);
  tick(f, 3);
  assert.deepEqual([at(f), song(f)], [X.ON_STAGE, 242]);
  const end = actor(t, X.stageStep(3));
  assert.equal(song(end), 242);
  await X.toActor("Naiatli")(end);
  await readUntil(end, "And so I take my leave");
  assert.equal(song(end), 242);
  await readUntil(end, "Bravo!");
  assert.equal(song(end), null, "the villa's own");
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

// Every click once, each checked for the stage it leaves: a talk that had to be asked for again would stop it here.
test("the whole quest with real packets: no talk is asked for twice, and the pack comes home", async (t) => {
  const f = actor(t, { stage: 0, items: () => [I.LOBSTER, I.RUNE_2H_SWORD] }), clicks = [];
  const go = (tile) => { f.player.moveTo(new core.Location(...tile)); tick(f, 2); };
  const step = async (name, stage, open, picks = [], tile = null) => {
    if (tile) go(tile);
    clicks.push(name);
    await X.readThrough(f, open, [...picks]);
    assert.equal(h.stage(f), stage, name);
    assert.equal(h.shown(f)?.text, undefined, `${name}: over`);
  };
  const loc = (id, tile, option = 1) => (g) => X.send(g, { type: "object_option", id, x: tile[0], y: tile[1], clickType: option });
  await step("Patzi", 4, X.talkTo("PATZI"), ["Yes."]);
  await step("the window", 6, loc(X.LOC.WINDOW, [1401, 2967]), [], [1401, 2966, 0]);
  await step("the wardrobe", 6, loc(X.LOC.WARDROBE, [1399, 2969]), [], [1401, 2968, 0]);
  await step("the window out", 6, loc(X.LOC.WINDOW, [1401, 2967]), [], [1401, 2967, 0]);
  await step("Adala", 10, X.talkTo("ADALA"), [], X.PATZI);
  for (const id of ["BUTLERS_UNIFORM_3", "BUTLERS_UNIFORM_5"]) await X.onItem(id, 3)(f);
  await step("the Head Butler", 14, X.talkTo("HEAD_BUTLER"), ["I am."], [1425, 2919, 0]);
  assert.deepEqual([at(f), X.pack(f, I.LOBSTER)], [[1434, 2934, 0], 0]);
  await step("Patzi inside", 15, X.talkTo("PATZI_INSIDE"));
  for (const name of ["CONSTANTINIUS", "COZYAC", "PAVO", "XOCOTLA"]) await step(name, 15, X.talkTo(name));
  await step("the wine asked for", 16, X.talkTo("PATZI_INSIDE"));
  await step("the cellar", 18, loc(X.LOC.CELLAR, [1447, 2938]), [], [1448, 2938, 0]);
  await step("the wine", 19, loc(X.LOC.WINE, [1439, 9314]), [], [1440, 9315, 0]);
  await step("the man on the floor", 22, X.talkTo(13872));
  assert.deepEqual([at(f), X.pack(f, I.CASE_FILE)], [[1438, 2940, 0], 1]);
  await step("the cellar again", 22, loc(X.LOC.CELLAR, [1447, 2938]), [], [1448, 2938, 0]);
  for (const name of ["JUG", "BOX", "STOOL", "STORAGE", "POTTERY"]) await step(name, 22, loc(...X.CLUE[name]), [], X.BY[name]);
  await step("the body", 22, X.talkTo(13873));
  for (const name of ["CONSTANTINIUS", "COZYAC", "PAVO_INVESTIGATION", "XOCOTLA", "PATZI_INSIDE"]) await step(`${name} on Livius`, 22, X.talkTo(name), [], X.VILLA);
  await step("the clues reported", 26, X.talkTo("HUTZA"), ["I think I've found everything there is to find so far. What now?"]);
  for (const name of ["ADALA_INSIDE", "COZYAC", "PAVO_INVESTIGATION", "XOCOTLA"]) await step(`${name}'s pocket`, 26, X.talkTo(name, 3));
  for (const name of ["WINE_LABELS", "THREATENING_NOTE", "DRINKING_FLASK", "SHIPPING_CONTRACT"]) await step(name, 26, X.onItem(name, 2));
  await step("the evidence", 28, X.talkTo("HUTZA"), ["I'm ready."]);
  for (const name of ["Constantinius", "Cozyac", "Pavo", "Xocotla"]) await step(`${name} upstairs`, 28, X.toActor(name), ["No."]);
  clicks.push("Adala accused");
  await X.beatAdala(f);
  assert.equal(h.stage(f), 32);
  await step("Adala's last words", 34, async () => {});
  await step("the first rocks", 36, loc(54720, [1469, 2918]), [], [1468, 2918, 0]);
  await step("the last rocks", 36, loc(54722, [1474, 2923]), [], [1474, 2922, 0]);
  await step("the guards by the theatre", 36, X.talkTo("HUTZA_THEATRE"), [], X.THEATRE);
  await step("into backstage", 36, loc(54715, [1477, 2927]), [], [1478, 2926, 0]);
  await step("the Costumer", 38, X.talkTo("COSTUMER"), ["What can you tell me about the actors?", "I'm going to keep looking around."]);
  for (const [name, where] of Object.entries(X.BACKSTAGE_CLUE)) await step(name, 38, loc(...where), []);
  await step("the Costumer and the clues", 40, X.talkTo("COSTUMER"), ["What's the crate of poison for?", "It seems one of the costumes has a stain on it.",
    "Did you know there was a hidden passage in here?", "I'm going to keep looking around."], X.BACKSTAGE);
  await step("the killer named", 42, X.talkTo("STRADIUS_THEATRE"), ["More options...", "Naiatli."], X.THEATRE);
  assert.deepEqual(at(f), X.ON_STAGE);
  for (const [i, name] of X.PLAY.entries()) {
    clicks.push(`${name}, turn ${i + 1}`);
    await X.perform(f, name);
    assert.equal(h.stage(f), i === X.PLAY.length - 1 ? 50 : 45, clicks.at(-1));
  }
  assert.equal(new Set(clicks).size, clicks.length, "each once");
  assert.deepEqual([X.pack(f, I.LOBSTER), X.pack(f, I.RUNE_2H_SWORD), propCount(f.player)], [1, 1, 0]);
  assert.equal(xp(f, "AGILITY") > 7500, true);
});

const progress = (f) => [h.stage(f), f.player.getAttribute(X.flag("fight.step")) ?? 0, f.player.getAttribute(finalFight) ?? 0];
// F2532-2607, B5424-5497: each of Naiatli's hits, state and next line a tick after the swing, and the cast's runs between them.
test("the play: every blow lands a tick after the swing, and the cast run to their marks", async (t) => {
  const f = actor(t, { stage: 42, at: X.ON_STAGE, flags: ["on.stage"] }), beats = [], tiles = [], sent = sentAbout(f, ["Naiatli", "Clodius"]);
  assert.deepEqual([where(f, "Naiatli"), where(f, "Clodius")], [[1465, 2932], [1473, 2937]]);
  const see = (text) => {
    for (const { tick: when, id } of f.sounds.splice(0)) beats.push([when, id]);
    if (text && beats.at(-1)?.[1] === 513 && beats.at(-1).length === 2 && beats.at(-1)[0] >= f.tick - 1) beats.at(-1).push(text, progress(f));
    for (const name of ["Naiatli", "Clodius"]) if (X.ownActor(f, name)) tiles.push([name, where(f, name)]);
  };
  for (const name of X.PLAY) await X.perform(f, name, see);
  const hits = beats.filter(([, id]) => id === 513), swings = beats.filter(([, id]) => id === 2500);
  assert.deepEqual(hits.map(([at], i) => at - swings[i][0]), [1, 1, 1, 1]);
  assert.deepEqual(hits.map(([, , ...said]) => said), [
    ["Argh! You're stronger than I thought... I need to regroup!", [45, 1, 1]], [],
    ["I can't keep up with this!", [45, 3, 4]], [farewell, [45, 3, 5]],
  ]);
  // F2533, F2558, F2570, F2591; B5425, B5453, B5467, B5492: [hit] and [headbar] fill of 30. No bar goes out at any other time.
  assert.deepEqual(sent.filter(({ hits, health }) => hits || health).map(({ name, hits, health }) => [name, hits?.map(({ damage }) => damage), health?.current, health?.max]), [
    ["Naiatli", [3], 24, 30], ["Clodius", [5], 5, 30], ["Naiatli", [8], 10, 30], ["Naiatli", [4], 2, 30],
  ]);
  const path = (who) => tiles.filter(([name]) => name === who).map(([, tile]) => tile.join()).filter((tile, i, all) => tile !== all[i - 1]);
  assert.deepEqual(path("Naiatli"), ["1465,2932", "1467,2933", "1469,2935", "1470,2936", "1470,2934", "1470,2932", "1472,2931"]);
  assert.deepEqual(path("Clodius"), ["1473,2937", "1472,2938", "1470,2938", "1469,2937", "1471,2938", "1473,2938", "1473,2937"]);
  assert.equal(h.stage(f), 50);
});

// F2539-2542 and F2572-2575, B5432-5435 and B5473-5476: [facing] reset as she starts, then angle 512 with her option.
test("Naiatli lets go of the player as she runs, and faces west on each mark", async (t) => {
  const f = actor(t, START[0]), sent = sentAbout(f, ["Naiatli"]);
  for (const name of X.PLAY.slice(0, 4)) await X.perform(f, name);
  const runs = sent.filter((view, i) => i && (view.x !== sent[i - 1].x || view.y !== sent[i - 1].y));
  assert.deepEqual(runs.map(({ x, y, interactionIndex }) => [x, y, interactionIndex]), [
    [1467, 2933, -1], [1469, 2935, -1], [1470, 2936, -1], [1470, 2934, -1], [1470, 2932, -1], [1472, 2931, -1],
  ]);
  for (const [x, y] of [[1470, 2936], [1472, 2931]]) {
    const there = sent.filter((view) => view.x === x && view.y === y), ready = there.findIndex(({ enabledOps }) => enabledOps === 0b00100);
    assert.equal(ready, 1, `her option comes a tick after her last step to ${x},${y}`);
    assert.deepEqual(there.slice(0, ready + 1).flatMap(({ faceTile }) => faceTile ?? []), [{ x: x - 1, y }]);
    assert.deepEqual([there[ready].faceTile, there[ready].interactionIndex], [{ x: x - 1, y }, -1]);
  }
});

// F2546, F2581, B5439, B5481: [facing] the player once her Attack option starts a talk.
test("Naiatli turns to the player who attacks her, and lets go when they step away or she falls", async (t) => {
  for (const [turn, line] of [[1, "Face me!"], [3, "How could you be this powerful?"], [4, "I must make my last stand..."]]) await X.each(async (t) => {
    const f = actor(t, START[turn]);
    await X.toActor("Naiatli")(f);
    assert.ok(h.shown(f)?.text?.startsWith(line), h.shown(f)?.text);
    assert.equal(X.ownActor(f, "Naiatli").getInteractingMobile() === f.player, true, line);
  });
  const f = actor(t, START[4]), npc = () => X.ownActor(f, "Naiatli");
  await X.toActor("Naiatli")(f);
  await readUntil(f, farewell);
  assert.equal(npc().getInteractingMobile() === f.player, true);
  // F2592-2593: the player walks off the farewell. F2601-2605: Talk-to turns her again, and she lets go as she falls.
  const from = at(f);
  await X.send(f, { type: "move", worldX: 1470, worldY: 2934, modifierFlags: 0, run: true });
  until(f, () => Math.max(Math.abs(at(f)[0] - 1472), Math.abs(at(f)[1] - 2931)) > 1);
  tick(f);
  assert.notDeepEqual(at(f), from);
  assert.equal(npc().getInteractingMobile(), null, "she does not follow the player round the stage");
  await X.toActor("Naiatli")(f);
  assert.equal(h.shown(f)?.text, farewell);
  assert.equal(npc().getInteractingMobile() === f.player, true);
  await X.proceed(f);
  until(f, () => f.sounds.some(({ id }) => id === 512));
  assert.equal(npc().getInteractingMobile(), null, "nor from the floor");
});

// F2555-2558, B5450-5453 and rsprox.net 1695 t6976-6981.
test("Clodius's turn: he runs to his mark and faces south, and the player and Naiatli turn as he is struck", async (t) => {
  const f = actor(t, { ...START[1], at: [1470, 2935, 0] }), sent = sentAbout(f, ["Naiatli", "Clodius"]), facing = [];
  await X.perform(f, "Naiatli");
  const his = sent.filter(({ name }) => name === "Clodius"), first = his.findIndex(({ x, y }) => x === 1469 && y === 2937);
  assert.ok(first > 0, "the whole way, though nobody has struck him");
  assert.deepEqual(his.slice(first).map(({ faceTile }) => faceTile).filter(Boolean), [{ x: 1474, y: 2887 }]);
  assert.deepEqual(his.slice(first, first + 2).map(({ faceTile }) => faceTile), [undefined, { x: 1474, y: 2887 }], "a tick after his last step");
  await X.send(f, { type: "npc_option", index: X.ownActor(f, "Clodius").getIndex(), clickType: 1 });
  for (let i = 0; i < 12; i++) {
    X.fightTick(f);
    const to = f.player.getPositionToFace();
    facing.push([f.tick, to?.getX(), to?.getY(), f.player.getInteractingMobile()]);
  }
  const swung = f.sounds.find(({ id }) => id === 2500).tick, struck = f.sounds.find(({ id }) => id === 513).tick;
  assert.equal(struck, swung + 1);
  assert.deepEqual(facing.filter(([when]) => when === struck).map(([, ...to]) => to), [[1469, 2937, null]]);
  assert.equal(sent.find((view) => view.name === "Naiatli" && view.tick === struck).interactionIndex >= 0, true);
  assert.equal(sent.some((view) => view.name === "Clodius" && view.interactionIndex >= 0), false, "he never turns to the player");
});

test("Clodius struck on his way in is faced on his mark", async (t) => {
  const from = [];
  for (const tile of ["1473,2937", "1472,2938", "1470,2938"]) {
    const f = actor(t, { ...START[1], at: [1470, 2937, 0] }), him = () => String(where(f, "Clodius")), heard = () => f.sounds.some(({ id }) => id === 2500);
    let struckAt;
    await X.toActor("Naiatli")(f);
    for (let i = 0; i < 60 && !(him() === tile && X.ownActor(f, "Clodius").getEnabledOps() === 1); i++) if (!await X.goOn(f, [])) X.fightTick(f);
    assert.equal(him(), tile);
    await X.send(f, { type: "npc_option", index: X.ownActor(f, "Clodius").getIndex(), clickType: 1 });
    for (let i = 0; i < 12 && !heard(); i++) { struckAt = him(); X.fightTick(f); }
    assert.ok(heard(), `struck, clicked at ${tile}`);
    const to = f.player.getPositionToFace();
    assert.deepEqual([to.getX(), to.getY()], [1469, 2937], `clicked at ${tile}, struck at ${struckAt}`);
    from.push(struckAt);
  }
  assert.ok(from.some((tile) => tile !== "1469,2937"), `struck short of his mark: ${from.join(" ")}`);
});

// F2494-2495, B5380-5381: [facing] angle 1536 for the audience and Stradius, 1024 for Hutza, 512 for Naiatli and none (south) for Clodius.
test("the stage opens with everyone turned as recorded", async (t) => {
  const f = actor(t, START[0]);
  const facing = (name) => { const npc = X.ownActor(f, name), here = npc.getLocation(), to = npc.getPositionToFace(); return [to.getX() - here.getX(), to.getY() - here.getY()]; };
  for (const name of ["Constantinius", "Cozyac", "Pavo", "Xocotla", "Patzi", "Stradius"]) assert.deepEqual(facing(name), [1, 0], name);
  assert.deepEqual([facing("Hutza"), facing("Naiatli"), facing("Clodius")], [[0, 1], [-1, 0], [0, -1]]);
});

/** Back to the theatre with a clear chat, past Hutza if he has to, and on to the end of the play. */
async function playsOn(f, what) {
  for (let i = 0; i < 2; i++) { await X.send(f, { type: "interface_close" }); tick(f, 3); }
  if (h.stage(f) < 49) {
    const onStage = at(f)[1] >= 2929 && at(f)[1] <= 2938 && at(f)[0] >= 1464 && at(f)[0] <= 1474;
    if (!onStage || !has(f, "on.stage")) {
      step(f, X.THEATRE);
      await X.readThrough(f, X.toActor("Hutza"), []);
    }
    everyone(f, CAST);
    for (let i = 0; i < 6; i++) X.fightTick(f);
    const [, turn, final] = progress(f);
    const next = turn >= 3 || final >= 4 ? 4 : final === 3 ? 3 : turn === 2 || final === 2 ? 2 : h.stage(f) < 45 ? 0 : 1;
    for (const name of X.PLAY.slice(next)) await X.perform(f, name);
  } else if (h.stage(f) === 49) await X.readThrough(f, X.talkTo("HUTZA"), []);
  assert.equal(h.stage(f), 50, `${what}: the quest can still be finished`);
  assert.equal(propCount(f.player), 0, what);
}
/** The saved player, logged in again. */
async function savePlayer(player) {
  const db = core.GameConstants.PLAYER_PERSISTENCE;
  player.setAttribute("bot-skip-persistence", false);
  db.save(player, "autosave");
  await db.flush();
  const save = db.load(player.getUsername());
  assert.ok(save);
  return save;
}

async function relogged(f, t) {
  const saved = await savePlayer(f.player);
  X.logout(f);
  tick(f, 2);
  const back = actor(t);
  saved.applyToPlayer(back.player);
  X.login(back);
  tick(back, 3);
  assert.deepEqual(X.items(back), X.items(f));
  return back;
}
// Ours: only a walk off the farewell is recorded (F2592-2601). For every beat: nothing after it comes, and the play still goes on.
const EXITS = { ...X.AWAY, ...X.CLICKS, ...windows, "another dialogue": talks["another dialogue"], "a shove": (f) => X.force(f), "a logout": relogged,
  "Hutza's way out": async (f) => { await X.send(f, { type: "interface_close" }); await X.readThrough(f, X.toActor("Hutza"), ["Yes."]); } };
const START = [{ stage: 42, at: X.ON_STAGE, flags: ["on.stage"] }, X.stageStep(1), { ...X.stageStep(2), attributes: { ...X.stageStep(2).attributes, "death-on-the-isle:final-fight": 2 } }, X.stageStep(2), X.stageStep(3)];
for (const [turn, name] of X.PLAY.entries()) test(`the play, turn ${turn + 1}: broken off at sampled lines or blows, it can still be finished`, async () => {
  const moments = turn === 1 ? ["the first line", "the third line"] : turn === 2 ? ["the hit"]
    : ["the first line", "the swing", "the line after impact"];
  for (const [exit, leave] of Object.entries(EXITS)) for (const when of moments) await X.each(async (t) => {
    let f = actor(t, START[turn]);
    const what = `${exit} at ${when} of turn ${turn + 1}`;
    assert.equal(propCount(f.player), 1);
    await X.toActor(name)(f);
    if (when === "the first line" && !name.startsWith("C")) assert.ok(h.shown(f)?.text, what);
    const swung = () => f.sounds.some(({ id }) => id === 2500);
    let answers = 0;
    const hit = () => f.sounds.some(({ id }) => id === 513);
    const reached = () => when === "the first line" ? !!h.shown(f)?.text : when === "the third line" ? answers === 2 && !!h.shown(f)?.text
      : when === "the swing" ? swung() && !hit() : hit() && (when === "the hit" || !!h.shown(f)?.text);
    for (let i = 0; i < 40 && !reached(); i++) {
      if (await X.goOn(f, [])) answers++;
      else X.fightTick(f);
    }
    assert.ok(reached(), what);
    if (when === "the swing") for (const who of ["Naiatli", "Clodius"]) assert.equal(X.ownActor(f, who).getEnabledOps(), 0, what);
    const before = progress(f);
    const back = await leave(f, t);
    tick(f, 12);
    // A walk off after the swing leaves the blow struck; whoever is taken away has to strike it again.
    if (when === "the swing" && name === "Naiatli" && (X.AWAY[exit] || exit === "a logout")) assert.deepEqual(progress(f), before, `${what}: nothing more of it comes`);
    if (exit === "a logout") f = back;
    assert.equal(propCount(f.player), 1, what);
    await playsOn(f, what);
  });
});

test("only who has the next turn has options, and out of turn nobody answers", async (t) => {
  const f = actor(t, { stage: 42, at: X.ON_STAGE, flags: ["on.stage"] }), seen = [];
  const ops = () => ["Naiatli", "Clodius"].map((name) => X.ownActor(f, name)?.getEnabledOps());
  const control = actor(t, { stage: 42, at: X.ON_STAGE, flags: ["on.stage"] });
  for (const name of X.PLAY) { seen.push(["Naiatli", "Clodius"].map((who) => X.ownActor(control, who).getEnabledOps())); await X.perform(control, name); }
  assert.deepEqual(seen, [[1, 0], [4, 0], [0, 1], [4, 0], [4, 0]]);
  assert.deepEqual(ops(), [1, 0]);
  await X.perform(f, "Clodius");
  assert.deepEqual(progress(f), [42, 0, 0]);
  await X.perform(f, "Naiatli");
  await X.perform(f, "Naiatli");
  assert.deepEqual(progress(f), [45, 2, 2]);
  await X.perform(f, "Naiatli");
  assert.deepEqual([progress(f), h.shown(f)], [[45, 2, 2], null]);
  await X.perform(f, "Clodius");
  assert.deepEqual(progress(f), [45, 2, 3]);
  await X.perform(f, "Clodius");
  assert.deepEqual(progress(f), [45, 2, 3], "he has had his turn");
});

test("without the sword or Hutza's word the player is told what is missing", async (t) => {
  const f = actor(t, { stage: 42, at: X.THEATRE });
  await X.perform(f, "Naiatli");
  assert.equal(f.messages.at(-1).text, "You should ask Hutza to let you on stage first.");
  step(f, X.THEATRE);
  await X.readThrough(f, X.toActor("Hutza"), []);
  f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(-1, 0));
  f.player.getInventory().add(new core.Item(I.PROP_SWORD_3, 1), false);
  await X.perform(f, "Naiatli");
  assert.equal(f.messages.at(-1).text, "You need to wield the prop sword to perform.");
  await X.onItem("PROP_SWORD_3", 3)(f);
  await X.perform(f, "Naiatli");
  assert.equal(h.stage(f), 45);
});

test("no teleport out of the play, but from the theatre and the hall as anywhere", async () => {
  for (const [tile, stays] of [[X.ON_STAGE, true], [X.THEATRE, false], [X.VILLA, false]]) await X.each(async (t) => {
    const f = actor(t, { stage: 45, at: tile, flags: ["on.stage"] });
    assert.equal(core.TeleportHandler.checkReqs(f.player, new core.Location(...X.LUMBRIDGE)), !stays, String(tile));
  });
});

// A save from before: the first blow struck at stage 42, its next line never read. She starts over instead of springing the trap.
test("a save with the first blow struck but stage 42 plays on", async (t) => {
  const f = actor(t, { stage: 42, at: X.ON_STAGE, flags: ["on.stage"], attributes: { [X.flag("fight.step")]: 1, [finalFight]: 1 } });
  for (const name of X.PLAY) await X.perform(f, name);
  assert.equal(h.stage(f), 50);
});

test("a click on Naiatli works from any distance and over any other chat", async () => {
  const beats = [[START[0], "At last, the vile villain shows themselves!"], [START[1], "Face me!"], [START[3], "How could you be this powerful?"], [START[4], "I must make my last stand... "]];
  const from = { "three tiles": [1468, 2932, 0], "five tiles": [1470, 2932, 0], "the audience": X.THEATRE, "below the boards": [1466, 2927, 0] };
  for (const [index, [who, line]] of beats.entries()) {
    const reads = async (t, what, tile, first = () => {}) => {
      const f = actor(t, { ...who, at: tile });
      for (let i = 0; i < 8; i++) X.fightTick(f);
      first(f);
      await X.toActor("Naiatli")(f);
      for (let i = 0; i < 20 && !h.shown(f)?.text?.startsWith(line); i++) X.fightTick(f); // the walk to her
      assert.ok(h.shown(f)?.text?.startsWith(line), `beat ${index} from ${what}: ${h.shown(f)?.text}`);
    };
    for (const [what, tile] of Object.entries(from)) await X.each((t) => reads(t, what, tile));
    for (const kind of X.KINDS) await X.each((t) => reads(t, kind, X.ON_STAGE, (f) => X.replaceTalk(f, kind)));
  }
});

test("two players on the stage: each has a cast of their own, and neither moves the other's play", async (t) => {
  const one = actor(t, START[0]), two = actor(t, START[0]), theirs = X.ownActor(two, "Naiatli"), before = X.state(two);
  assert.notEqual(X.ownActor(one, "Naiatli"), theirs);
  await X.send(one, { type: "npc_option", index: theirs.getIndex(), clickType: 1 });
  for (let i = 0; i < 10; i++) X.fightTick(one);
  assert.equal(h.shown(one)?.text, undefined, "the other's Naiatli does not answer");
  for (const name of X.PLAY) await X.perform(one, name);
  assert.equal(h.stage(one), 50);
  assert.deepEqual(X.state(two), before);
  assert.deepEqual(cast(two), CAST);
  for (const name of X.PLAY) await X.perform(two, name);
  assert.equal(h.stage(two), 50);
});

test("Clodius changes state at 2500 before the 513 impact", async t => {
  const f = actor(t, START[2]);
  await X.send(f, { type: "npc_option", index: X.ownActor(f, "Clodius").getIndex(), clickType: 1 });
  // The combat method starts the swing before the next world tick processes the impact.
  for (let i = 0; i < 20; i++) {
    const combat = f.player.getCombat();
    if (combat.hasPendingWork()) { combat.preMovementProcess(); combat.postMovementProcess(); }
    if (f.sounds.some(s => s.id === 2500)) break;
    h.worldTick(f);
  }
  assert.equal(f.sounds.at(-1)?.id, 2500);
  assert.deepEqual(progress(f), [45, 2, 3]);
  h.worldTick(f);
  assert.equal(f.sounds.at(-1)?.id, 513);
  assert.deepEqual(progress(f), [45, 2, 3]);
  assert.equal(h.shown(f), null);
});

test("the fall releases the cast after death, travel or a shove without another login", async () => {
  for (const [name, leave] of Object.entries({ ...X.AWAY, shove: f => X.force(f) })) await X.each(async t => {
    const f = actor(t, X.stageStep(3));
    await X.toActor("Naiatli")(f);
    await readUntil(f, farewell);
    await X.proceed(f);
    assert.equal(f.sounds.at(-1)?.id, 512);
    await leave(f);
    tick(f, 15);
    await playsOn(f, name);
    assert.equal(f.sounds.filter(s => s.id === 512).length, 1, name);
  });
});

for (const name of ["Naiatli", "Clodius"]) for (const [turn, line] of [
  [0, "Argh! You're stronger than I thought... I need to regroup!"], [3, "I can't keep up with this!"], [4, farewell], [5, "Bravo!"],
]) test(`a stale ${name} click cannot replace the cue for ${line}`, async t => {
  const previous = h.tick;
  h.tick = h.worldTick;
  t.after(() => { h.tick = previous; });
  const f = actor(t, START[Math.min(turn, 4)]);
  await X.toActor("Naiatli")(f);
  const cue = turn === 5 ? 512 : 2500;
  for (let i = 0; i < 40 && !f.sounds.some(s => s.id === cue); i++) if (!await X.goOn(f, [])) X.fightTick(f);
  assert.equal(f.sounds.at(-1)?.id, cue);
  const npc = X.ownActor(f, name);
  assert.equal(npc.getEnabledOps(), 0);
  await X.send(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
  for (let i = 0; i < 10; i++) X.fightTick(f);
  assert.equal(h.shown(f)?.text, line);
  assert.equal(f.player.getLastInteractedNpc() === npc, true);
  assert.equal(f.sounds.filter(s => s.id === 512).length, turn === 5 ? 1 : 0);
});

async function lockedCue(t, fall) {
  const previous = h.tick;
  h.tick = h.worldTick;
  t.after(() => { h.tick = previous; });
  const f = actor(t, START[fall ? 4 : 0]);
  await X.toActor("Naiatli")(f);
  const sound = fall ? 512 : 2500;
  for (let i = 0; i < 40 && !f.sounds.some(s => s.id === sound); i++) if (!await X.goOn(f, [])) X.fightTick(f);
  assert.equal(f.sounds.at(-1)?.id, sound);
  return f;
}

async function clickDuringCue(f, name) {
  const npc = X.ownActor(f, name), target = where(f, name);
  await X.send(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
  X.fightTick(f);
  assert.equal(f.player.getLastInteractedNpc() === npc, true, name);
  const face = f.player.getPositionToFace();
  assert.deepEqual([face?.getX(), face?.getY()], target);
  for (let i = 1; i < 10; i++) X.fightTick(f);
}

for (const delay of [2, 3, 4, 10]) test(`Clodius during applause at fall +${delay} keeps the same Continue`, async t => {
  const f = await lockedCue(t, true);
  for (let i = 0; i < delay; i++) X.fightTick(f);
  assert.equal(h.shown(f)?.text, "Bravo!");
  assert.equal(X.ownActor(f, "Clodius").getEnabledOps(), 0);
  const box = f.player.getDialogueManager().getCurrent(), count = f.boxes.length;
  await clickDuringCue(f, "Clodius");
  assert.equal(f.player.getDialogueManager().getCurrent() === box, true);
  assert.equal(f.boxes.length, count);
  assert.equal(h.shown(f)?.text, "Bravo!");
  await X.proceed(f);
  assert.notEqual(h.shown(f)?.text, "Bravo!");
  await X.readThrough(f, async () => {}, []);
  assert.equal(h.stage(f), 50);
  assert.equal(f.sounds.filter(s => s.id === 512).length, 1);
});

for (const fall of [false, true]) test(`Hutza during a locked ${fall ? "fall" : "strike"} waits for a fresh Leave`, async t => {
  const f = await lockedCue(t, fall);
  await clickDuringCue(f, "Hutza");
  assert.equal(h.shown(f)?.text, fall ? "Bravo!" : "Argh! You're stronger than I thought... I need to regroup!");
  assert.equal(f.sounds.filter(s => s.id === 512).length, fall ? 1 : 0);
  const hutza = X.ownActor(f, "Hutza");
  await X.send(f, { type: "npc_option", index: hutza.getIndex(), clickType: 1 });
  for (let i = 0; i < 15 && h.shown(f)?.text !== "Did you want to leave?"; i++) X.fightTick(f);
  assert.equal(h.shown(f)?.text, "Did you want to leave?");
  await X.readThrough(f, async () => {}, ["Yes."]);
  assert.equal(has(f, "on.stage"), false);
});

test("foreign dialogue after applause leaves Clodius to ordinary interaction", async t => {
  const f = await lockedCue(t, true);
  tick(f, 4);
  assert.equal(h.shown(f)?.text, "Bravo!");
  X.replaceTalk(f, "another dialogue");
  await X.send(f, { type: "npc_option", index: X.ownActor(f, "Clodius").getIndex(), clickType: 1 });
  tick(f, 10);
  assert.equal(h.shown(f), null);
});


test("the accepted farewell survives repeated clicks, closing the box and a relog", async () => {
  for (const action of ["double click", "Escape", "logout"]) await X.each(async t => {
    let f = actor(t, X.stageStep(3));
    await X.toActor("Naiatli")(f);
    await readUntil(f, farewell);
    const answer = X.packetFor(f);
    await X.send(f, answer);
    tick(f);
    const sounds = () => f.sounds.filter(({ id }) => [2500, 513, 512].includes(id)).map(({ id }) => id);
    assert.deepEqual(sounds(), [2500, 513, 512]);
    for (const name of ["Naiatli", "Clodius"]) assert.equal(X.ownActor(f, name).getEnabledOps(), 0);
    if (action === "double click") {
      for (let i = 0; i < 2; i++) await X.send(f, { type: "npc_option", index: X.ownActor(f, "Naiatli").getIndex(), clickType: 1 });
      await X.send(f, answer);
    } else if (action === "Escape") await X.CLICKS.Escape(f);
    else f = await relogged(f, t);
    tick(f, 6);
    if (action !== "double click" && !h.shown(f)) await X.toActor("Naiatli")(f);
    assert.equal(h.shown(f)?.text, "Bravo!", action);
    assert.deepEqual(sounds(), action === "logout" ? [] : [2500, 513, 512]);
  });
});

test("recorded walk off the farewell and back reopens it without another strike", async t => {
  const f = actor(t, X.stageStep(3));
  await X.toActor("Naiatli")(f);
  await readUntil(f, farewell);
  for (const [worldX, worldY] of [[1469, 2937], [1472, 2932]]) {
    await X.send(f, { type: "move", worldX, worldY, modifierFlags: 0, run: true });
    tick(f, 10);
    assert.deepEqual(at(f), [worldX, worldY, 0]);
  }
  await X.toActor("Naiatli")(f);
  assert.equal(h.shown(f)?.text, farewell);
  assert.equal(f.sounds.filter(s => s.id === 2500).length, 1);
});

test("saved checkpoints 40 through 50 resume through SQLite, including interrupted turns", async () => {
  for (let stage = 40; stage <= 50; stage++) {
    const checkpoints = stage >= 42 && stage < 49 ? [[0, 0], [1, 1], [2, 2], [2, 3], [3, 4], [3, 5], [4, 5], [3, 6]] : [[0, 0]];
    for (const [turn, final] of checkpoints) await X.each(async t => {
      const seed = actor(t, { stage, at: stage < 42 ? X.THEATRE : stage >= 49 ? X.VILLA : X.ON_STAGE,
        flags: stage < 42 ? ["backstage.intro", ...X.FOUND] : stage < 49 ? ["on.stage"] : [],
        attributes: turn ? { [X.flag("fight.step")]: turn, [finalFight]: final } : {} });
      const f = await relogged(seed, t), before = xp(f, "THIEVING");
      assert.equal(h.stage(f), stage);
      if (stage < 42) await X.readThrough(f, X.talkTo("STRADIUS_THEATRE"), ["More options...", "Naiatli."]);
      await playsOn(f, [stage, turn, final].join("/"));
      await X.readThrough(f, X.talkTo("HUTZA"), []);
      assert.equal(xp(f, "THIEVING") - before, stage === 50 ? 0 : 10000);
      assert.equal((await savePlayer(f.player)).attributes[X.STAGE], 50);
    });
  }
});

test("villa sword recovery preserves the other slots and the Butler's retry after completion", async () => {
  for (let stage = 42; stage <= 48; stage++) await X.each(async t => {
    const f = actor(t, { stage, at: X.THEATRE }), p = f.player;
    const blank = container => container.getItems().map(() => [-1, 0, null]);
    const inventory = blank(p.getInventory()), equipment = blank(p.getEquipment());
    inventory[7] = [I.LOBSTER, 1, { charges: 7 }];
    equipment[core.Equipment.WEAPON_SLOT] = [I.PROP_SWORD_3, 1, null];
    p.setAttribute(villaGear, { inventory, equipment });
    p.getInventory().setItem(7, new core.Item(I.ABYSSAL_WHIP, 1));
    await X.readThrough(f, X.toActor("Hutza"), []);
    assert.equal(propCount(p), 1);
    await playsOn(f, String(stage));
    assert.equal(p.getAttribute(villaGear), null);
    assert.equal(X.pack(f, I.ABYSSAL_WHIP), 1);
    assert.equal(p.getAttribute(heldGear).inventory[7][0], I.LOBSTER);
    p.getInventory().deleteNumber(I.ABYSSAL_WHIP, 1);
    await X.talkTo(core.NpcIdentifiers.HEAD_BUTLER)(f);
    assert.match(h.shown(f)?.text ?? "", /items/);
    await X.proceed(f);
    await X.send(f, { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 });
    tick(f, 2);
    assert.ok(!p.getAttribute(heldGear));
    assert.equal(X.pack(f, I.LOBSTER), 1);
    assert.equal(p.getInventory().getItems()[7].meta.charges, 7);
  });
});

test("public Varrock spell and Break packets respect the fight and boards", async () => {
  for (const spell of [true, false]) for (const place of ["fight", "boards", "theatre", "villa"]) await X.each(async t => {
    const f = actor(t, place === "fight" ? { stage: 28, at: X.TOP, flags: X.ASKED } :
      { ...X.stageStep(1), at: { boards: X.ON_STAGE, theatre: X.THEATRE, villa: X.VILLA }[place] });
    if (place === "fight") await X.fightAdala(f);
    f.player.getSkillManager().setMaxLevels(core.Skill.MAGIC, 80).setCurrentLevel(core.Skill.MAGIC, 80, false);
    for (const [id, n] of [[I.AIR_RUNE, 3], [I.FIRE_RUNE, 1], [I.LAW_RUNE, 1], [I.VARROCK_TELEPORT, 1]]) f.player.getInventory().add(new core.Item(id, n), false);
    const { widgetId } = core.CacheDefinitions.getSpellByName("Varrock Teleport");
    await X.send(f, spell ? { type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, slot: -1, buttonNum: 1 }
      : { type: "inventory_action", widgetId: 149 << 16, itemId: I.VARROCK_TELEPORT, option: "Break", optionIndex: 1,
        slot: f.player.getInventory().getSlotForItemId(I.VARROCK_TELEPORT) });
    tick(f, 10);
    const allowed = place === "theatre" || place === "villa";
    assert.equal(X.near(f, [3213, 3424]), allowed, place);
    assert.equal(X.pack(f, spell ? I.LAW_RUNE : I.VARROCK_TELEPORT), allowed ? 0 : 1, place);
  });
});

test("walk first, then inspect the flask: the item box survives the queued steps", async () => {
  for (const delay of [0, 1, 2]) await X.each(async t => {
    const [who, inspect] = X.TALKS["the flask"], f = actor(t, who);
    await X.send(f, { type: "move", worldX: 1441, worldY: 2934, modifierFlags: 0, run: false });
    tick(f, delay);
    await inspect(f);
    for (let i = 0; i < 5; i++) {
      assert.equal(f.player.getPacketSender().getChatboxGroupId(), 193);
      tick(f);
    }
  });
});

test("cast options walk from two, three and five tiles and answer over another chat", async t => {
  const previous = h.tick;
  h.tick = h.worldTick;
  t.after(() => { h.tick = previous; });
  for (const [name, who, option] of [
    ["Adala", { stage: 28, at: X.TOP, flags: X.ASKED }, 1],
    ["Hutza", START[0], 1], ["Clodius", START[2], 1], ["Naiatli", START[0], 1], ["Naiatli", START[1], 3],
  ]) for (const trial of [2, 3, 5, ...X.KINDS]) await X.each(async scope => {
    const f = actor(scope, who);
    for (let i = 0; i < 8; i++) X.fightTick(f);
    const npc = X.ownActor(f, name), [x, y] = where(f, name), distance = typeof trial === "number" ? trial : 2;
    const from = [x + (name === "Naiatli" && who === START[0] ? distance : -distance), y, at(f)[2]];
    step(f, from);
    if (typeof trial === "string") X.replaceTalk(f, trial);
    await X.send(f, { type: "npc_option", index: npc.getIndex(), clickType: option });
    for (let i = 0; i < 22; i++) X.fightTick(f);
    const what = [name, option, trial, at(f), x, y, npc.getDefinition().getActions()].join("/");
    assert.ok(X.near(f, [x, y], 1), what);
    if (name === "Clodius") assert.equal(progress(f)[2], 3, what);
    else assert.ok(h.shown(f)?.text && !h.shown(f).text.includes("Something else"), what);
  });
});

test("theatre objects walk to the entrance, stairs and guarded entryway", async () => {
  for (const [id, x, y, arrived] of [
    [54715, 1477, 2927, f => at(f)[1] > 9000],
    [54717, 1469, 9327, f => at(f)[1] < 3000],
    [54707, 1454, 2934, f => !!h.shown(f)?.text],
  ]) for (const distance of [2, 3, 5]) await X.each(async t => {
    const f = actor(t, { stage: 42, flags: ["backstage.intro"], at: [x + (id === 54707 ? distance : -distance), y, 0] });
    await X.send(f, { type: "object_option", id, x, y, clickType: 1 });
    tick(f);
    assert.ok(!arrived(f), String(id));
    tick(f, 22);
    assert.ok(arrived(f), [id, distance, at(f)].join("/"));
  });
});

test("death and a trip away at each stage still allow one finish", async () => {
  for (let stage = 40; stage <= 50; stage++) for (const death of [false, true]) await X.each(async t => {
    const f = actor(t, { stage, at: stage < 42 ? X.THEATRE : X.ON_STAGE,
      flags: stage < 42 ? ["backstage.intro", ...X.FOUND] : stage < 49 ? ["on.stage"] : [] });
    const before = xp(f, "THIEVING");
    if (death) {
      X.AWAY["a death"](f);
      tick(f, 18);
      assert.ok(f.player.getHitpoints() > 0);
    } else step(f, X.LUMBRIDGE);
    step(f, stage >= 49 ? X.VILLA : X.THEATRE);
    if (stage < 42) await X.readThrough(f, X.talkTo("STRADIUS_THEATRE"), ["More options...", "Naiatli."]);
    await playsOn(f, [stage, death].join("/"));
    assert.equal(xp(f, "THIEVING") - before, stage === 50 ? 0 : 10000);
  });
});
