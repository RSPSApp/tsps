// Run after `yarn build`: node --test tests/hand-in-the-sand-scene-interrupts.test.cjs
//
// The bell, Zavistic's teleport to Betty and the sandpit scene of The Hand in the Sand, broken off on each tick: a real death, a
// teleport, a move by something else, a logout, another chat, and the clicks that must do nothing. Real packets, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { LUMBRIDGE, FADE, INTERRUPTIONS, at, near, mounted, each, left, logout, clean, equip, clicksDoNothing, send, clicks } = require("./helpers/enlightened-journey-interrupts.cjs");
const { h, TALKS, REGIONS, AT_THE_BELL, BELL, BELL_AT, TELEPORTED, COUNTER, HAND, open } = require("./helpers/hand-in-the-sand-talks.cjs");

const BETTYS = [3014, 3259];
let I;

before(async () => {
  h.key = "hand_in_the_sand";
  await h.setup([...REGIONS, LUMBRIDGE], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

const amount = (f, id) => f.player.getInventory().getAmount(id);
const inCopy = (f) => f.player.getPrivateArea() !== null;
/** Another chat of each kind, opened over whatever is up. */
const CHATS = {
  "a dialogue": (f) => f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, "Another talk."))),
  "a lone box": (f) => h.core.StatementDialogue.send(f.player, "A lone box."),
  "a menu": (f) => h.PM.createApi("HandInTheSandInterrupts").sendMultiChatboxPrompt(f.player, "Another menu", "One", () => {}, "Two", () => {}),
  "an item box": (f) => h.core.ItemStatementDialogue.send(f.player, I.COINS, "An item box."),
};

/** While a teleport has the player, it alone lets go of them. */
function heldByTeleport(f, what) {
  for (let i = 0; i < 12 && f.player.isTeleportingReturn(); i++) {
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, `${what}: free to walk ${i} ticks into the teleport`);
    assert.equal(f.player.isUntargetable(), true, `${what}: a target ${i} ticks into the teleport`);
    h.tick(f);
  }
  assert.ok(near(f, LUMBRIDGE), `${what}: at ${at(f)}`);
}
/** A forced move of `delay` ticks, one tile south. */
function shove(f, delay) {
  const { ForceMovement, ForceMovementTask, Location, TaskManager } = h.core;
  TaskManager.submit(new ForceMovementTask(f.player, delay, new ForceMovement(f.player.getLocation().clone(), new Location(0, -1, 0), 0, 30, 0, -1)));
}
/** A box sent on its own has no dialogue behind it. */
const lone = (name) => name === "a lone box" || name === "an item box";

// --- The bell: Zavistic comes two ticks after the ring ---

for (const [name, interrupt] of Object.entries(INTERRUPTIONS)) {
  test(`the bell: ${name} before Zavistic comes leaves no talk`, async () => {
    for (let ticks = 0; ticks < 2; ticks++) await each(async (t) => {
      const f = await open(t, TALKS["the bell"], { begin: false });
      await f.connection.dispatch([{ type: "object_option", id: BELL, x: BELL_AT[0], y: BELL_AT[1], clickType: 1 }]);
      h.ticks(f, ticks);
      interrupt(f);
      h.ticks(f, 16);
      assert.deepEqual(f.said, [], `${name}, ${ticks} ticks on`);
      assert.ok(near(f, LUMBRIDGE), `at ${at(f)}`);
      assert.equal(h.stage(f), 20);
    });
  });
}

for (const [name, chat] of Object.entries(CHATS)) test(`the bell: ${name} up when Zavistic comes stays`, async (t) => {
  const f = await open(t, TALKS["the bell"], { begin: false });
  await f.connection.dispatch([{ type: "object_option", id: BELL, x: BELL_AT[0], y: BELL_AT[1], clickType: 1 }]);
  h.tick(f);
  assert.equal(h.shown(f), null, "he has not come yet");
  chat(f);
  const group = f.player.getPacketSender().getChatboxGroupId(), up = h.shown(f);
  h.ticks(f, 5);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), group);
  assert.deepEqual(h.shown(f), up);
});

/** The Zavistic who came out for this player. */
const visitors = (f) => [...h.core.World.getNpcs()].filter((npc) => npc?.getId() === h.core.NpcIdentifiers.ZAVISTIC_RARVE && npc.getOwner?.() === f.player);

for (const [route, zogre] of [["this quest's", 0], ["Zogre Flesh Eaters'", 2]]) test(`the bell, ${route} ring: a forced move before Zavistic comes keeps him away, and he comes for the next ring`, async () => {
  for (const ticks of [0, 1]) for (const delay of [1, 2, 4]) await each(async (t) => {
    const f = await open(t, TALKS["the bell"], { begin: false }), what = `${ticks} ticks on, ${delay} long`;
    if (zogre) h.quest("zogre_flesh_eaters").setStage(f.player, zogre);
    const ring = () => f.connection.dispatch([{ type: "object_option", id: BELL, x: BELL_AT[0], y: BELL_AT[1], clickType: 1 }]);
    await ring();
    h.ticks(f, ticks);
    const [x, y] = at(f);
    shove(f, delay);
    for (let i = 0; i < 12; i++) {
      h.tick(f);
      assert.deepEqual([visitors(f).length, f.said, h.shown(f)], [0, [], null], `${what}, ${i + 1} after`);
    }
    assert.deepEqual(at(f), [x, y - 1], what);
    assert.equal(h.stage(f), 20, what);
    await ring();
    for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
    assert.equal(visitors(f).length, 1, what);
    assert.ok(h.shown(f), what);
  });
});

test("the bell: a player who walks on before he comes is stopped as he does, and talks", async (t) => {
  const f = await open(t, TALKS["the bell"], { begin: false });
  await f.connection.dispatch([{ type: "object_option", id: BELL, x: BELL_AT[0], y: BELL_AT[1], clickType: 1 }]);
  h.tick(f);
  await send(f, { type: "move", worldX: 2598, worldY: 3076, modifierFlags: 0 });
  for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
  assert.ok(h.shown(f)?.text.startsWith("What are you doing ringing that bell"));
  const stood = at(f);
  h.ticks(f, 4);
  assert.deepEqual(at(f), stood);
  assert.ok(h.shown(f));
});

// --- Zavistic's teleport ---

const OFFER = { ...TALKS["the offer of a teleport"], picks: ["Can you help me more?", "Yes, that would be great!"] };
const SHRINK = 3041; // human_shrink
/** The continue of "Off you go then, break a leg!" has been made. */
async function sent(t) {
  const f = await open(t, OFFER);
  const picks = [...OFFER.picks];
  for (let i = 0; i < 30; i++) {
    const line = h.shown(f), last = line?.text.startsWith("Off you go then");
    if (!line) h.tick(f);
    else if (line.who === "menu") await h.choose(f, picks.shift());
    else if (!last) await h.continueLine(f);
    else {
      const group = f.player.getPacketSender().getChatboxGroupId();
      await send(f, { type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 });
      return f;
    }
  }
  return assert.fail("never sent");
}

test("Zavistic's teleport lands beside Betty with the vial spent, once", async (t) => {
  const f = await sent(t);
  h.ticks(f, 8);
  assert.deepEqual(at(f), BETTYS);
  assert.equal(amount(f, I.VIAL), 0);
  assert.equal(f.player.getAttribute(TELEPORTED), 1);
  clean(f, "landed");
});

for (const [name, interrupt] of Object.entries(INTERRUPTIONS)) {
  test(`Zavistic's teleport: ${name} on any tick keeps the player from Betty's`, async () => {
    for (let ticks = 0; ticks < 4; ticks++) await each(async (t) => {
      const f = await sent(t);
      h.ticks(f, ticks);
      assert.notDeepEqual(at(f), BETTYS, "still on the way");
      const broken = f.tick, shrinking = f.animations.some(({ id }) => id === SHRINK);
      left(f, interrupt, `${name}, ${ticks} ticks on`);
      assert.ok(!f.animations.some(({ id, tick }) => id === SHRINK && tick > broken), "no late animation");
      // The shrink lasts minutes and ends in nothing: whoever is moved out of it is brought back to size.
      if (name === "move") assert.equal(f.animations.some(({ id, tick }) => id === h.core.Animation.DEFAULT_RESET_ANIMATION.getId() && tick >= broken), shrinking, `${ticks} ticks on`);
      // Gone on the continue (t8033), whatever comes after.
      assert.deepEqual([name === "death" ? 0 : amount(f, I.VIAL), f.player.getAttribute(TELEPORTED)], [0, 1]);
    });
  });
}

for (const name of ["teleport", "tablet"]) test(`Zavistic's teleport: a ${name} on any tick keeps its own hold on the player`, async () => {
  for (let ticks = 0; ticks < 4; ticks++) await each(async (t) => {
    const f = await sent(t);
    h.ticks(f, ticks);
    INTERRUPTIONS[name](f);
    h.tick(f);
    heldByTeleport(f, `${name}, ${ticks} ticks on`);
  });
});

test("Zavistic's teleport: a forced move on any tick keeps the player from Betty's", async () => {
  for (let ticks = 0; ticks < 4; ticks++) for (const delay of [1, 3]) await each(async (t) => {
    const f = await sent(t);
    h.ticks(f, ticks);
    const [x, y] = at(f), broken = f.tick, shrinking = f.animations.some(({ id }) => id === SHRINK), what = `${ticks} ticks on, ${delay} long`;
    shove(f, delay);
    for (let i = 0; i < 10; i++) { h.tick(f); assert.notDeepEqual(at(f), BETTYS, what); }
    assert.deepEqual(at(f), [x, y - 1], what);
    assert.equal(f.animations.some(({ id, tick }) => id === h.core.Animation.DEFAULT_RESET_ANIMATION.getId() && tick >= broken), shrinking, what);
    clean(f, what);
  });
});

test("Zavistic's teleport: a logout on any tick saves the player where they stood, and nothing moves them after", async () => {
  for (let ticks = 0; ticks < 4; ticks++) await each(async (t) => {
    const f = await sent(t);
    h.ticks(f, ticks);
    const stood = at(f);
    logout(f);
    h.core.World.getPlayers().remove(f.player);
    h.ticks(f, 8);
    assert.deepEqual(at(f), stood, `${ticks} ticks on`);
  });
});

test("Zavistic's teleport: the clicks do nothing on any tick", async () => {
  for (let ticks = 0; ticks < 4; ticks++) await each(async (t) => {
    const f = await sent(t);
    equip(f);
    h.ticks(f, ticks);
    await clicksDoNothing(f, `${ticks} ticks on`);
    h.ticks(f, 8);
    assert.deepEqual(at(f), BETTYS);
  });
});

// --- Betty's vial, two ticks after her last line ---

/** Her last line has been continued, and the chat is closed. */
async function vialAwaited(t) {
  const f = await open(t, TALKS["the vial on the counter"]);
  for (let i = 0; i < 40 && !h.shown(f)?.text.startsWith("Why it makes the person"); i++) {
    if (h.shown(f)?.who === "menu") await h.choose(f, HAND); else if (h.shown(f)) await h.continueLine(f); else h.tick(f);
  }
  await send(f, { type: "dialogue_continue", widgetId: (f.player.getPacketSender().getChatboxGroupId() << 16) | 5, childIndex: -1 });
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1, "the chat is closed");
  return f;
}
/** She has not set the vial down, nor said so. */
function noVial(f, what) {
  assert.notEqual(f.player.getAttribute(COUNTER), true, what);
  assert.notEqual(f.player.getPacketSender().getVarbit(1537), 1, what);
  assert.ok(!f.said.some(({ text }) => text.startsWith("Betty places")), what);
  assert.ok(!f.calls.some(({ name, args }) => name === "sendSoundEffect" && args[0] === 2739), `${what}: the vial's sound`);
}

for (const [name, chat] of Object.entries(CHATS)) for (const closed of [false, true]) {
  test(`Betty's vial: ${name}${closed ? ", the chat closed first," : ""} while she fetches it stays, and there is no vial`, async () => {
    for (let ticks = 0; ticks < 2; ticks++) await each(async (t) => {
      const f = await vialAwaited(t);
      h.ticks(f, ticks);
      const what = `${ticks} ticks on`;
      if (closed) f.player.getPacketSender().sendInterfaceRemoval();
      chat(f);
      const group = f.player.getPacketSender().getChatboxGroupId(), up = lone(name) ? null : h.shown(f);
      h.ticks(f, 25);
      assert.equal(f.player.getPacketSender().getChatboxGroupId(), group, what);
      assert.deepEqual(h.shown(f), up, what);
      noVial(f, what);
    });
  });
}

for (const [name, packet] of [["a step", { type: "move", worldX: 3014, worldY: 3258, modifierFlags: 0 }], ["Escape", { type: "interface_close" }]]) {
  test(`Betty's vial: ${name} while she fetches it leaves the talk, to be had again`, async () => {
    for (let ticks = 0; ticks < 2; ticks++) await each(async (t) => {
      const f = await vialAwaited(t);
      h.ticks(f, ticks);
      await send(f, packet);
      h.ticks(f, 25);
      assert.equal(h.shown(f), null);
      noVial(f, `${ticks} ticks on`);
      await h.talk(f, f.npc);
      const picks = [HAND];
      for (let i = 0; i < 40 && f.player.getAttribute(COUNTER) !== true; i++) {
        const up = h.shown(f);
        if (up?.who === "menu") await h.choose(f, picks.shift()); else if (up) await h.continueLine(f); else h.tick(f);
      }
      assert.ok(h.shown(f)?.text.startsWith("Betty places"));
    });
  });
}

test("Betty's vial: a forced move while she fetches it, and there is no vial", async () => {
  for (let ticks = 0; ticks < 2; ticks++) for (const delay of [1, 3]) await each(async (t) => {
    const f = await vialAwaited(t);
    h.ticks(f, ticks);
    const [x, y] = at(f), what = `${ticks} ticks on, ${delay} long`;
    shove(f, delay);
    h.ticks(f, 25);
    assert.deepEqual(at(f), [x, y - 1], what);
    assert.equal(h.shown(f), null, what);
    noVial(f, what);
  });
});

// --- The sandpit ---

const SCENE = { stage: 130, bell: true, items: () => [I.BUCKET_OF_SAND] };
const LAST_LINE = "We must find the rest of Clarence, I've sent some wizards out to some of the sandpits, would you please check the Entrana sandpit?";
const OPENS = "Ahh excellent, let's have those! Watch and learn...";

/** The scene's first tick: "Watch and learn..." has been continued. */
async function begin(t, from = AT_THE_BELL) {
  const f = await open(t, SCENE, { begin: false });
  f.player.getInventory().add(new h.core.Item(I.EARTH_RUNE, 7), false);
  if (from !== AT_THE_BELL) f.player.setLocation(new h.core.Location(...from));
  await h.clickObject(f, BELL, BELL_AT);
  for (let i = 0; i < 10 && h.shown(f)?.text !== OPENS; i++) await h.continueLine(f);
  assert.equal(h.shown(f)?.text, OPENS);
  await h.continueLine(f);
  f.start = f.tick;
  return f;
}
/** Plays on for `ticks`, each box continued two ticks after it shows. */
async function playOn(f, ticks) {
  for (let i = 0; i < ticks; i++) {
    f.up = h.shown(f) ? (f.up ?? 0) + 1 : 0;
    if (f.up > 2) { await h.continueLine(f); f.up = 0; } else h.tick(f);
  }
}
const spent = (f) => [amount(f, I.EARTH_RUNE), amount(f, I.BUCKET_OF_SAND), h.stage(f)];
const UNSPENT = [7, 1, 130];

/** The scene's length, from its first tick to Zavistic's next line. */
const LENGTH = 41;
/** Past its last tick: the sweeps stop by themselves once the runes and the bucket are handed over. */
const SWEEP = LENGTH + 6;

test("the scene plays through and hands the runes and the bucket over once", async (t) => {
  const f = await begin(t);
  let ticks = 0;
  while (h.stage(f) === 130 && ticks < 80) { await playOn(f, 1); ticks++; }
  assert.deepEqual(spent(f), [2, 0, 140]);
  assert.ok(ticks >= LENGTH - 6 && ticks <= LENGTH + 6, `${ticks} ticks`);
  await playOn(f, 10);
  assert.equal(f.said.at(-1).text, LAST_LINE);
  clean(f, "after");
});

for (const [name, interrupt] of Object.entries(INTERRUPTIONS)) {
  test(`the scene: ${name} on any tick leaves it with nothing spent`, async () => {
    let copies = 0;
    for (let ticks = 0; ticks < SWEEP; ticks++) await each(async (t) => {
      const f = await begin(t);
      await playOn(f, ticks);
      if (h.stage(f) !== 130) return;
      const what = `${name}, ${ticks} ticks on`;
      if (inCopy(f)) copies++;
      left(f, interrupt, what);
      if (name !== "death") assert.deepEqual(spent(f), UNSPENT, what);
      else assert.equal(h.stage(f), 130, what);
      assert.equal(inCopy(f), false, what);
      assert.equal(mounted(f, FADE), false, what);
    });
    assert.ok(copies > 15, `${copies} ticks in the copy`);
  });
}

for (const [name, chat] of Object.entries(CHATS)) test(`the scene: ${name} from elsewhere ends it on any tick, and stays`, async () => {
  for (let ticks = 0; ticks < SWEEP; ticks += 1) await each(async (t) => {
    const f = await begin(t);
    await playOn(f, ticks);
    if (h.stage(f) !== 130) return;
    const what = `${name}, ${ticks} ticks on`;
    // The way back out of the copy is a move, and no menu stays up over one (dialogue-click-close.md).
    const closed = name === "a menu" && inCopy(f);
    chat(f);
    const group = closed ? -1 : f.player.getPacketSender().getChatboxGroupId(), up = closed || lone(name) ? null : h.shown(f);
    h.ticks(f, 20);
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), group, what);
    assert.deepEqual(h.shown(f), up, what);
    assert.deepEqual(at(f), AT_THE_BELL.slice(0, 2), what);
    assert.deepEqual(spent(f), UNSPENT, what);
    clean(f, what, up);
  });
});

const LONE = {
  217: (f) => h.core.PlayerDialogue.send(f.player, "A lone line.", 588),
  231: (f) => f.player.getPacketSender().sendChatboxInterface(231),
  229: (f) => h.core.StatementDialogue.send(f.player, "A lone box."),
  193: (f) => h.core.ItemStatementDialogue.send(f.player, I.COINS, "An item box."),
};
for (const [group, chat] of Object.entries(LONE)) for (const [which, words] of [["first", 0], ["second", 1]]) {
  test(`the scene: a lone ${group} over its ${which} box, continued in the same tick, ends it with nothing spent`, async (t) => {
    const f = await begin(t), group_ = Number(group);
    let seen = null, boxes = -1;
    for (let i = 0; i < 60 && boxes < words; i++) {
      const up = inCopy(f) ? h.shown(f) : null;
      if (up && up.text !== seen) { seen = up.text; boxes++; if (boxes === words) break; }
      if (up) await h.continueLine(f); else h.tick(f);
    }
    assert.equal(boxes, words, "the box is up");
    chat(f);
    const sender = f.player.getPacketSender(), press = { type: "dialogue_continue", widgetId: (group_ << 16) | ({ 217: 5, 231: 5, 229: 2, 193: 0 })[group], childIndex: -1 };
    assert.equal(sender.getChatboxGroupId(), group_);
    await send(f, press);
    assert.equal(sender.getChatboxGroupId(), group_, "the lone box is left alone");
    assert.equal(inCopy(f), false);
    h.ticks(f, 25);
    assert.equal(sender.getChatboxGroupId(), group_);
    assert.deepEqual(spent(f), UNSPENT);
    assert.deepEqual(at(f), AT_THE_BELL.slice(0, 2));
    await send(f, press);
    assert.equal(sender.getChatboxGroupId(), -1, "its next continue closes it");
    clean(f, "after");
  });
}

test("the scene: a forced move on any tick ends it with nothing spent", async () => {
  let copies = 0, back = 0;
  for (let ticks = 0; ticks < SWEEP; ticks++) for (const delay of [1, 3]) await each(async (t) => {
    const f = await begin(t);
    await playOn(f, ticks);
    if (h.stage(f) !== 130) return;
    const copy = inCopy(f), [x, y] = AT_THE_BELL, what = `${ticks} ticks on, ${delay} long`;
    if (copy) copies++; else if (ticks > 10) back++;
    shove(f, delay);
    h.ticks(f, 20);
    assert.deepEqual(spent(f), UNSPENT, what);
    assert.equal(inCopy(f), false, what);
    // One that began in the copy ends with it.
    assert.deepEqual(at(f), [x, copy ? y : y - 1], what);
    assert.equal(h.shown(f), null, what);
    clean(f, what);
  });
  assert.ok(copies > 30 && back === 6, `${copies} in the copy, ${back} back at the bell`);
});

for (const name of ["teleport", "tablet"]) test(`the scene: a ${name} before the copy opens keeps its own hold on the player`, async () => {
  for (let ticks = 0; ticks < 3; ticks++) await each(async (t) => {
    const f = await begin(t);
    await playOn(f, ticks);
    assert.equal(inCopy(f), false);
    INTERRUPTIONS[name](f);
    h.tick(f);
    heldByTeleport(f, `${name}, ${ticks} ticks on`);
    clean(f, `${name}, ${ticks} ticks on`);
  });
});

for (const [name, chat] of Object.entries(CHATS)) test(`the scene: back at the bell, a player with ${name} from elsewhere can walk off`, async () => {
  let back = 0;
  for (let ticks = LENGTH - 8; ticks < SWEEP; ticks++) await each(async (t) => {
    const f = await begin(t);
    await playOn(f, ticks);
    if (h.stage(f) !== 130 || inCopy(f)) return;
    back++;
    chat(f);
    await send(f, { type: "move", worldX: 2598, worldY: 3083, modifierFlags: 0 });
    h.ticks(f, 6);
    assert.deepEqual(at(f), [2598, 3083], `${name}, ${ticks} ticks on`);
    assert.deepEqual(spent(f), UNSPENT);
  });
  assert.equal(back, 3, "the three ticks before Zavistic's next line");
});

test("the scene: a logout on any tick saves the player at the bell with nothing spent", async () => {
  for (let ticks = 0; ticks < SWEEP; ticks++) for (const first of [() => {}, INTERRUPTIONS.death]) await each(async (t) => {
    const f = await begin(t);
    await playOn(f, ticks);
    if (h.stage(f) !== 130) return;
    const died = first === INTERRUPTIONS.death;
    first(f);
    logout(f);
    h.core.World.getPlayers().remove(f.player);
    assert.equal(inCopy(f), false);
    const stood = at(f);
    if (!died) assert.deepEqual(stood, AT_THE_BELL.slice(0, 2), `${ticks} ticks on`);
    h.ticks(f, 20);
    assert.equal(inCopy(f), false);
    assert.equal(h.stage(f), 130);
    if (!died) assert.deepEqual(spent(f), UNSPENT, `${ticks} ticks on`);
  });
});

test("the scene: the clicks do nothing on any tick", async () => {
  for (let ticks = 0; ticks < SWEEP; ticks += 2) await each(async (t) => {
    const f = await begin(t);
    equip(f);
    await playOn(f, ticks);
    if (h.stage(f) !== 130) return;
    await clicksDoNothing(f, `${ticks} ticks on`);
  });
});
