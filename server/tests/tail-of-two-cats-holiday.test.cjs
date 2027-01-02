// Run after `yarn build`: node --test tests/tail-of-two-cats-holiday.test.cjs
// Bob and Neite's holiday, the scene of A Tail of Two Cats that Bob tells of: rsprox.com 91ccd60ef3f64047adcb3029131b470a
// t508-722, revision 243. What cuts it short is ours: no recording does.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const { h, ITEM, NPC, HOUSE, REGIONS, FAR, actor, talkTo, count, varbit, group, WAYS_OUT, WINDOWS, CLICKS, walkTo } = require("./tail-of-two-cats-harness.cjs");
before(() => h.setup([...REGIONS, [3287, 2799], [2268, 4689], [2011, 4887]]));
after(() => h.teardown());

const START = 508, MUSIC = 484, FADE = 174, BONES = 526;
const BUSY = 12393, CUTSCENE = 542, MINIMAP = 6719;
const WONDERFUL = "Wonderful! Neite and I";
/** The recording's Continues in the scene. */
const CONTINUES = [556, 558, 575, 578, 580, 583, 606, 610, 707];
/** Tick -> the chat's line, as its box breaks it, "" for the empty box; [text, said overhead at that tick]. */
const CHAT = new Map([
  [508, [""]], [519, ["Where do we turn here?"]], [521, ["North... I think."]], [523, ["You think?!"]], [525, ["Yes: north."]], [527, [""]],
  [533, ["Slow down!"]], [535, ["For what?"]], [537, ["That camel!"]], [539, ["What camel?!"]], [543, [""]],
  [553, ["Are you sure this is a good idea?"]], [556, ["Yeh, the old King and I go way back."]], [558, [""]], [572, ["Hey old King! How's things?"]],
  [575, ["Same as always:<br>adventurers trying to<br>kill me."]], [578, ["There, there, could be worse!"]], [581, ["I guess... one moment..."]], [583, [""]],
  [604, ["See what I mean?"]], [607, ["Mate! You need a new line of work!"]], [610, [""]], [621, ["I said left at the camel!"]], [625, ["What camel?!"]], [629, [""]],
  [635, ["You're too close to the pyramid!"]], [641, ["Do you want to drive?!"]], [649, ["I think we're lost."]], [653, ["No, I know where I'm going."]], [659, [""]],
  [665, ["Are we there yet?"]], [667, ["No."]], [669, ["Are we there yet?"]], [671, ["No!"]], [675, [""]], [704, ["I'm the King of Gielinor!"]], [707, [""]], [717, ["Phew!"]],
]);
const SAID = [[519, "Where do we turn here?"], [521, "North... I think."], [523, "You think?!"], [525, "Yes: north."], [533, "Slow down!"], [535, "For what?"],
  [537, "That camel!"], [539, "What camel?!"], [588, "Lolz die noob!"], [621, "I said left at the camel!"], [625, "What camel?!"], [635, "You're too close to the"],
  [637, "pyramid!"], [641, "Do you want to drive?!"], [649, "I think we're lost."], [653, "No, I know where I'm"], [655, "going."], [665, "Are we there yet?"], [667, "No."],
  [669, "Are we there yet?"], [671, "No!"]];
const PLACES = [[513, [3287, 2799, 0]], [548, [2268, 4689, 0]], [615, [3287, 2799, 0]], [680, [2011, 4887, 2]], [712, [2925, 3558, 0]]];
const FADES = [509, 514, 544, 549, 611, 616, 676, 681, 708, 713];
const HEADS = [
  [519, 2635, 588], [521, 2638, 575], [523, 2635, 571], [525, 2638, 588], [533, 2638, 571], [535, 2635, 614],
  [537, 2638, 571], [539, 2635, 575], [553, 2638, 596], [556, 2635, 588], [572, 2635, 567], [575, 2642, 612],
  [578, 2635, 567], [581, 2642, 610], [604, 2642, 610], [607, 2635, 567], [621, 2638, 614], [625, 2635, 575],
  [635, 2638, 572], [641, 2635, 614], [649, 2638, 610], [653, 2635, 589], [665, 2638, 554], [667, 2635, 588],
  [669, 2638, 554], [671, 2635, 614], [704, 2635, 567],
];
const SOUNDS = [[589, 2693], [592, 410], [592, 2693], [595, 410], [595, 3557], [599, 513], [599, 512]];

const tile = (location) => [location.getX(), location.getY(), location.getZ()];
const where = (f) => tile(f.player.getPrivateArea()?.toSource?.(f.player.getLocation()) ?? f.player.getLocation());
const scenery = () => [...h.core.World.getNpcs()].filter((npc) => npc?.isRegistered() && [2635, 2638, 2642, 2643, 2644, 4229].includes(npc.getId()));

/** Bob's last line before the scene, with what the scene sends kept from its Continue on, by the recording's ticks. */
async function told(t, options, reach = (f) => talkTo(f, NPC.BOB, WONDERFUL)) {
  const f = actor(t, 50, { cat: null, ...options });
  await reach(f);
  const log = f.log = { chat: [], heads: [], camera: [], said: [], places: [], fades: [], sounds: [], songs: [] };
  const sender = f.player.getPacketSender(), at = () => START + f.tick - f.from;
  f.from = f.tick + 1;
  const wrap = (name, note) => {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { note(...args); return original(...args); };
  };
  let head;
  wrap("sendNpcHeadOnInterface", (id, uid) => { if (uid === ((231 << 16) | 2)) head = id; });
  wrap("sendInterfaceAnimation", (uid, id) => { if (uid === ((231 << 16) | 2)) log.heads.push([at(), head, id]); });
  wrap("sendCameraMoveTo", (x, y, height, rates = {}) => { log.camera.push([at(), height, rates.rate, rates.rate2]); });
  wrap("sendString", (text, uid) => { if ([(231 << 16) | 6, (217 << 16) | 6, (229 << 16) | 3].includes(uid)) log.chat.push([at(), String(text).trim()]); });
  wrap("mountSubInterface", (uid, id) => { if (id === FADE) log.fades.push(at()); });
  wrap("sendSound", (id) => { log.sounds.push([at(), id]); });
  wrap("sendSong", (id) => { log.songs.push([at(), id]); });
  const { NPC: Npc } = h.core, force = Npc.prototype.forceChat;
  Npc.prototype.forceChat = function (text) { if (scenery().includes(this)) log.said.push([at(), text]); return force.call(this, text); };
  t.after(() => { Npc.prototype.forceChat = force; });
  return f;
}
const now = (f) => START + f.tick - f.from;
/** Plays to the recording's tick `until`, with its Continues. */
async function play(f, until) {
  if (f.tick < f.from) await h.continueLine(f);
  for (let steps = 0; now(f) < until && steps < 250; steps++) {
    const before = where(f).join();
    if (CONTINUES.includes(now(f) + 1)) await h.continueLine(f);
    else h.tick(f);
    if (where(f).join() !== before) f.log.places.push([now(f), where(f)]);
  }
  assert.equal(now(f), until);
}
/** The chatbox really there: a make menu takes its place without a word. */
const chat = (f) => f.player.getPacketSender().getSubInterfaceAt((162 << 16) | 568)?.groupId ?? -1;
const held = (f) => [f.player.getMovementQueue().isMovementBlocked(), varbit(f, CUTSCENE), varbit(f, MINIMAP), varbit(f, BUSY)];
const HELD = [true, 1, 2, 1], FREE = [false, 0, 0, 0];

test("the whole scene, tick by tick as recorded", async (t) => {
  const f = await told(t, { cat: "following" });
  await play(f, 717);
  const { log } = f;
  // A box is sent once a tick; the line's own redraws count once.
  const chat = log.chat.filter(([tick, text], i) => i === 0 || log.chat[i - 1][0] !== tick || log.chat[i - 1][1] !== text);
  assert.deepEqual(chat, [...CHAT].map(([tick, [text]]) => [tick, text]));
  assert.deepEqual(log.said, SAID);
  assert.deepEqual(log.heads, HEADS);
  assert.deepEqual(log.camera, [[514, 1000, 232, 232], [549, 450, 232, 232], [561, 600, 2, 2], [571, 500, 232, 232],
    [584, 700, 232, 232], [603, 500, 232, 232], [616, 1000, 232, 232], [681, 700, 232, 232], [685, 700, 3, 2], [698, 625, 3, 2]]);
  assert.equal(f.player.getPacketSender().getCameraState().mode, "follow");
  assert.deepEqual(log.places, PLACES);
  assert.deepEqual(log.fades, FADES);
  assert.deepEqual(log.sounds.filter(([tick]) => tick < 712), SOUNDS);
  assert.deepEqual(log.songs[0], [509, MUSIC]);
  assert.ok(f.messages.some(({ text }) => /unlocked a new music track: .*Bob's on Holiday/.test(text)));
  assert.deepEqual([h.stage(f), varbit(f, 1028), held(f), h.shown(f).text], [60, 65, FREE, "Phew!"]);
  assert.equal(f.heads.at(-1), 605);
  assert.deepEqual(scenery(), []);
  await h.continueLine(f);
  h.ticks(f, 6);
  assert.deepEqual([h.shown(f), group(f), f.player.getPrivateArea() ?? null], [null, -1, null]);
  assert.equal(count(f, ITEM.HELL_KITTEN), 0);
});

test("Bob clicked from five tiles away, on a walk and over another feature's box: he answers, and the holiday plays to its end", async (t) => {
  const OTHER = "Another feature's line.", [x, y] = FAR;
  const f = await told(t, { at: FAR }, async (f) => {
    const { DialogueChainBuilder, StatementDialogue } = h.core;
    h.ticks(f, 2);
    f.npc = h.spawn(f, NPC.BOB, [x + 5, y, 0]);
    f.npc.getMovementQueue().setBlockMovement(true);
    await f.connection.dispatch([walkTo(x, y + 10)]);
    h.ticks(f, 2);
    f.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, OTHER)), Object.freeze({}));
    assert.ok(f.player.getMovementQueue().size() > 0, "on the way");
    await f.connection.dispatch([{ type: "npc_option", index: f.npc.getIndex(), clickType: 1 }]);
    for (let i = 0; i < 60 && !h.shown(f)?.text.startsWith(WONDERFUL); i++) {
      if (h.shown(f) && h.shown(f).text !== OTHER) await h.continueLine(f);
      else h.tick(f);
    }
    assert.ok(h.shown(f)?.text.startsWith(WONDERFUL));
  });
  await play(f, 508);
  assert.deepEqual(held(f), HELD);
  await play(f, 717);
  assert.deepEqual([f.log.places, h.stage(f), h.shown(f)?.text, held(f)], [PLACES, 60, "Phew!", FREE]);
});

test("the player is held from the first Continue until \"Phew!\", and the stage waits with them", async (t) => {
  const f = await told(t);
  await play(f, 508);
  assert.deepEqual(held(f), HELD);
  for (const tick of [512, 520, 560, 640, 690, 711, 716]) {
    await play(f, tick);
    assert.deepEqual([tick, held(f), h.stage(f)], [tick, HELD, 50]);
  }
  await play(f, 717);
  assert.deepEqual([held(f), h.stage(f)], [FREE, 60]);
});

test("the dragon's visitor: his place, his fall and his bones", async (t) => {
  const f = await told(t);
  await play(f, 571);
  const ranger = scenery().find((npc) => npc.getId() === 2643);
  assert.ok(ranger);
  const hits = [];
  for (const npc of scenery().filter((actor) => [2642, 2643].includes(actor.getId()))) {
    const show = npc.showHitsplat.bind(npc);
    npc.showHitsplat = (amount, ...rest) => { hits.push([now(f), npc.getId(), amount]); return show(amount, ...rest); };
  }
  await play(f, 601);
  assert.deepEqual(hits, [[592, 2642, 0], [595, 2642, 0], [599, 2643, 40]]);
  assert.equal(ranger.isRegistered(), false);
  const bones = h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((item) => item.getItem().getId() === BONES);
  assert.equal(bones.length, 1);
  await play(f, 717);
  assert.equal(h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((item) => item.getItem().getId() === BONES).length, 0, "they go with the lair");
});

/** A held line on the carpet, a line that waits for its Continue, the ship, and the way out behind the fade. */
for (const tick of [520, 553, 604, 690, 704, 714]) {
  test(`t${tick}: Escape, walking and the tabs' buttons leave the scene and its line as they are`, async (t) => {
    const f = await told(t);
    await play(f, tick);
    const line = h.shown(f), at = where(f), running = f.player.isRunningReturn(), box = group(f);
    for (const [name, packet] of Object.entries(CLICKS)) {
      await f.connection.dispatch([packet(f)]);
      assert.deepEqual([name, h.shown(f), group(f), where(f), f.player.isRunningReturn(), held(f)], [name, line, box, at, running, HELD]);
    }
    await play(f, 717);
    assert.deepEqual([h.stage(f), h.shown(f)?.text, held(f)], [60, "Phew!", FREE]);
  });
}

/** Behind the fade before the carpet, on it, at a line in the lair, at the fight, on the ship, and outside before the controls. */
const PHASES = [510, 520, 590, 690, 704, 714, 553]; // the last is told again
for (const [name, out, up] of [...Object.entries(WAYS_OUT).map(([key, go]) => [key, go]), ...Object.entries(WINDOWS).map(([key, [open, stays]]) => [key, open, stays])]) {
  for (const tick of PHASES) {
    test(`${name} at t${tick}: the scene ends, the player is let go and Bob can tell it again`, async (t) => {
      const f = await told(t);
      await play(f, tick);
      assert.deepEqual(held(f), HELD, "the scene is on");
      out(f);
      h.ticks(f, 12);
      const label = `t${tick}`;
      assert.deepEqual([label, h.stage(f), f.player.getPrivateArea() ?? null, scenery().length], [label, 50, null, 0]);
      assert.deepEqual([label, ...held(f).slice(0, 3)], [label, ...FREE.slice(0, 3)]);
      assert.ok(!["Phew!"].includes(h.shown(f)?.text));
      assert.ok(![231, 229, 217].includes(chat(f)), `${label}: a box of the scene is left up: ${chat(f)} ${JSON.stringify(h.shown(f))}`);
      assert.equal(f.player.getPacketSender().isSubInterfaceOpen(FADE), false, `${label}: not left in the dark`);
      const [x, y] = where(f);
      assert.ok(x > 2800 && x < 3300 && y > 3100 && y < 3600, `${label}: out on the map, at ${where(f)}`);
      if (up) assert.equal(up(f), true, `${label}: the window stays`);
      else assert.equal(varbit(f, BUSY), 0, `${label}: not left busy`);
      h.ticks(f, 230);
      assert.equal(h.stage(f), 50, `${label}: nothing of the scene goes on`);
      if (up) return;
      f.player.moveTo(new h.core.Location(...HOUSE));
      h.tick(f);
      if (f.player.getHitpoints() <= 0) f.player.setHitpoints(10);
      if (tick !== PHASES.at(-1)) return;
      await talkTo(f, NPC.BOB, WONDERFUL);
      await h.continueLine(f);
      assert.deepEqual(held(f), HELD, `${label}: told again`);
    });
  }
}

test("a logout inside a copy is saved outside Unferth's house, with the stage as it was", async (t) => {
  for (const tick of [511, 520, 553, 690, 714]) {
    const f = await told(t);
    await play(f, tick);
    f.player.onLogout();
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    f.player.setRegistered(false);
    h.tick(f);
    assert.deepEqual([tick, tile(f.player.getLocation()), h.stage(f)], [tick, tick === 511 ? HOUSE : [2925, 3558, 0], 50]);
    assert.equal(f.player.getAttribute("tail-of-two-cats:scene-exit") ?? null, null);
    assert.deepEqual(scenery(), []);
    h.ticks(f, 30);
    assert.equal(h.stage(f), 50);
  }
});

test("a save made inside a copy and then a crash: the next login is outside Unferth's house, and Bob tells it again", async (t) => {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  const codec = new JsonPlayerPersistence();
  for (const tick of [520, 553, 601, 690]) {
    const f = await told(t);
    await play(f, tick);
    assert.ok(f.player.getPrivateArea(), `t${tick}: in the copy`);
    const text = JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec));
    const back = actor(t, 0, { cat: null, at: [3200, 3200, 0] });
    codec.hydratePlayerSave(JSON.parse(text, codec.reviver.bind(codec))).applyToPlayer(back.player);
    h.PM.emitPlayerLogin({ player: back.player, username: back.player.getUsername(), isNewAccount: false });
    h.ticks(back, 3);
    assert.deepEqual([tick, tile(back.player.getLocation()), h.stage(back)], [tick, [2925, 3558, 0], 50]);
    assert.equal(back.player.getAttribute("tail-of-two-cats:scene-exit") ?? null, null);
    assert.deepEqual([tick, held(back)], [tick, FREE]);
    await talkTo(back, NPC.BOB, WONDERFUL);
  }
});

test("a Continue sent twice starts one scene, and one after the end starts none", async (t) => {
  const f = await told(t);
  const line = { type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 };
  await f.connection.dispatch([line, line]);
  h.tick(f);
  await play(f, 717);
  assert.deepEqual(f.log.places, PLACES);
  await f.connection.dispatch([line]);
  h.ticks(f, 8);
  assert.deepEqual([h.stage(f), f.player.getPrivateArea() ?? null], [60, null]);
});

test("a full pack, or a cat let out of it: the scene plays, and nothing is taken or given", async (t) => {
  for (const options of [{ items: [[590, 28]] }, { cat: "carried" }]) {
    const f = await told(t, options), pack = JSON.stringify(f.player.getInventory().getItems().map((item) => item?.getId()));
    await play(f, 717);
    assert.deepEqual([h.stage(f), JSON.stringify(f.player.getInventory().getItems().map((item) => item?.getId()))], [60, pack]);
  }
});

/** The scene has the side tabs closed, so a client cannot click one; a click still on its way is refused. */
for (const tick of PHASES) {
  test(`a teleport tablet at t${tick}: it is kept, and the scene plays on to its end`, async (t) => {
    const TABLET = 8007, f = await told(t, { items: [[TABLET]] });
    await play(f, tick);
    const at = where(f), slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === TABLET);
    await f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot, itemId: TABLET, option: "Break" }]);
    assert.deepEqual([held(f), count(f, TABLET), where(f), f.player.isTeleportingReturn()], [HELD, 1, at, false]);
    await play(f, 717);
    assert.deepEqual([f.log.places, h.stage(f), h.shown(f)?.text, held(f), count(f, TABLET)], [PLACES, 60, "Phew!", FREE, 1]);
  });
}

/** Two players told at the same tick: `first` keeps the clock, and the second's packets go in between its ticks. */
async function together(t) {
  const second = await told(t), first = await told(t);
  await second.connection.dispatch([{ type: "dialogue_continue", widgetId: (group(second) << 16) | 5, childIndex: -1 }]);
  second.connection.processTurnPackets(); // its own turn, which only its own tick gives it
  await play(first, 508);
  assert.deepEqual([held(first), held(second)], [HELD, HELD]);
  return { first, second };
}
for (const [name, out] of [...Object.entries(WAYS_OUT), ["logged out", (f) => {
  f.player.onLogout();
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  f.player.setRegistered(false);
}]]) {
  test(`a second player in their own holiday, ${name}: the first one's plays to its end`, async (t) => {
    for (const tick of [510, 520]) {
      const { first, second } = await together(t);
      await play(first, tick);
      if (tick === 520) assert.notEqual(first.player.getPrivateArea(), second.player.getPrivateArea(), "a copy each");
      out(second);
      await play(first, 717);
      assert.deepEqual([tick, first.log.places, h.stage(first), h.shown(first)?.text, held(first)], [tick, PLACES, 60, "Phew!", FREE]);
      assert.deepEqual([tick, h.stage(second), second.player.getPrivateArea() ?? null], [tick, 50, null]);
      assert.deepEqual(scenery(), []);
    }
  });
}

test("a second player beside Bob is neither held nor moved, and sees nothing of the scene", async (t) => {
  const second = actor(t, 50, { cat: null }), first = await told(t), at = where(second);
  for (const tick of [520, 553, 590, 690, 717]) {
    await play(first, tick);
    assert.ok(scenery().every((npc) => !npc.canBeObservedBy(second.player)), `t${tick}`);
    assert.deepEqual([tick, where(second), held(second), h.stage(second), h.shown(second)], [tick, at, FREE, 50, null]);
  }
  assert.equal(h.stage(first), 60);
});

const CONTINUE = { type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 };
const widget = (groupId, childId) => ({ type: "widget_action", widgetId: (groupId << 16) | childId,
  groupId, childId, buttonNum: 1, opId: 1, slot: -1, itemId: -1 });

function redraw(f) {
  f.player.getPacketSender().forgetClosedSubInterfaces();
  f.player.getDialogueManager().refreshCurrent();
  assert.equal(chat(f), 231);
}

for (const tick of [553, 604, 704]) {
  test("Play redraw at t" + tick + " keeps the holiday and accepts fresh replies", async (t) => {
    const f = await told(t);
    await play(f, tick);
    redraw(f);
    h.PM.emitCustomEvent("gameframe:ready", { player: f.player });
    h.tick(f);
    assert.deepEqual(held(f), HELD);
    await play(f, 717);
    assert.deepEqual([h.stage(f), h.shown(f)?.text], [60, "Phew!"]);
  });
}

test("Play redraw after a closed prompt still interrupts and closes the reissued line", async (t) => {
  const f = await told(t);
  await play(f, 553);
  const sender = f.player.getPacketSender();
  sender.sendEnterAmountPrompt("How many?");
  sender.abortInputPrompt();
  redraw(f);
  h.PM.emitCustomEvent("gameframe:ready", { player: f.player });
  h.tick(f);
  assert.deepEqual([held(f), h.stage(f), chat(f)], [FREE, 50, -1]);
});

test("Play redraw immediately followed by shutdown closes the reissued line", async (t) => {
  const f = await told(t);
  await play(f, 553);
  redraw(f);
  h.PM.emitServerShutdown({});
  assert.deepEqual([held(f), h.stage(f), chat(f)], [FREE, 50, -1]);
});

test("Play redraw rejects a reply queued on the old mount and accepts a fresh one", async (t) => {
  const f = await told(t);
  await play(f, 553);
  await f.connection.dispatch([CONTINUE]);
  redraw(f);
  h.tick(f);
  assert.deepEqual([held(f), h.shown(f)?.text], [HELD, CHAT.get(553)[0]]);
  await h.continueLine(f);
  assert.equal(h.shown(f)?.text, CHAT.get(556)[0]);
});

for (const exit of ["expiry", "logout and shutdown"]) {
  test("ranger bones reveal only inside each lair until " + exit, async (t) => {
    const { ItemOnGroundManager: ground, World } = h.core;
    const first = await told(t);
    await play(first, 604);
    const second = await told(t);
    await play(second, 604);
    const [a] = bones(first), [b] = bones(second);
    assert.notEqual(a.getPrivateArea(), b.getPrivateArea());
    const initial = a.getState();
    const ageTo = (age) => {
      for (let i = a.getTick(); i < age; i++) ground.process();
    };
    ageTo(99);
    assert.equal(a.getState(), initial);
    ground.process();
    for (const [pile, owner, other] of [[a, first, second], [b, second, first]]) {
      assert.equal(pile.getgoesGlobal(), true);
      assert.notEqual(pile.getState(), initial);
      assert.equal(ground.canSee(owner.player, pile), true);
      assert.equal(ground.canSee(other.player, pile), false);
    }
    if (exit === "expiry") {
      ageTo(199);
      assert.ok(ground.exists(a) && ground.exists(b));
      ground.process();
    } else {
      first.player.requestLogout();
      h.tick(first);
      ground.process();
      assert.equal(World.getItems().includes(a), false);
      assert.ok(ground.exists(b));
      h.PM.emitServerShutdown({});
      ground.process();
    }
    assert.deepEqual([World.getItems().includes(a), World.getItems().includes(b)], [false, false]);
  });
}


for (const [packet, playRedraw] of [[CONTINUE, false], [widget(231, 5), false], [CONTINUE, true], [{ ...widget(231, 5), widgetId: 0 }, true]]) {
  test((playRedraw ? "Play redraw: " : "") + "the holiday's queued " + packet.type + " leaves a replacement NPC line usable", async (t) => {
    const f = await told(t);
    await play(f, 553);
    assert.deepEqual(held(f), HELD);
    if (playRedraw) redraw(f);
    await f.connection.dispatch([packet]);
    const { DialogueChainBuilder, NpcDialogue } = h.core;
    f.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new NpcDialogue(0, NPC.BOB, "Replacement.")), {});
    f.connection.processTurnPackets();
    h.tick(f);
    assert.deepEqual([held(f), h.stage(f), h.shown(f)?.text], [FREE, 50, "Replacement."]);
    await h.continueLine(f);
    assert.equal(h.shown(f), null);
  });
}

/** IF_BUTTON1 on 231:5 as the client encodes it, with no slot and no item. */
const continueButton = () => require("../dist/net/protocol/ClientProtocol").decodeClientPackets(Buffer.from("1700e70005ffffffff", "hex"));
for (const tick of [553, 604, 704]) {
  test("t" + tick + ": Continue sent as a button's click answers the line", async (t) => {
    const f = await told(t);
    await play(f, tick);
    await f.connection.dispatch(continueButton());
    h.ticks(f, 2);
    assert.deepEqual(held(f), HELD);
    assert.notEqual(h.shown(f)?.text, CHAT.get(tick)[0], "answered");
    for (let i = 0; i < 300 && h.stage(f) !== 60; i++) await (h.shown(f) ? h.continueLine(f) : h.tick(f));
    assert.deepEqual([h.stage(f), h.shown(f)?.text, held(f)], [60, "Phew!", FREE]);
  });
}

test("a button's click on a held line changes nothing, and two on a waiting line answer it once", async (t) => {
  const f = await told(t);
  await play(f, 520);
  await f.connection.dispatch(continueButton());
  await play(f, 553);
  await f.connection.dispatch([...continueButton(), ...continueButton()]);
  h.tick(f);
  assert.deepEqual([held(f), h.shown(f)?.text], [HELD, CHAT.get(556)[0]]);
});

for (const tick of [509, 511, 512]) {
  for (const own of [false, true]) {
    test("t" + tick + ": cut short before the carpet, " + (own ? "the player's own song plays on" : "the area's song comes back"), async (t) => {
      const { Music } = require("../dist/game/Music");
      const f = await told(t), session = f.player.getSession();
      if (own) f.player.getAudioSettings()[Music.MODE_VARP] = Music.SINGLE_MODE;
      h.ticks(f, 2);
      f.from = f.tick + 1;
      const song = session.getCurrentMusicTrack();
      assert.ok(song >= 0 && song !== MUSIC);
      await play(f, tick);
      assert.equal(session.getSentSong(), own ? song : MUSIC);
      h.PM.emitServerShutdown({});
      h.ticks(f, 5);
      assert.equal(session.getSentSong(), song);
    });
  }
}

test("two Continues in every tick, as client bytes, pass two lair lines in a row, and the holiday plays to its end once", async (t) => {
  const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
  const lair = async (clicks) => {
    const f = await told(t), seen = [];
    await play(f, 553);
    for (let i = 0; i < 260 && h.stage(f) < 60; i++) {
      const shown = group(f) === 231 && h.shown(f);
      if (shown) {
        seen.push(shown.text);
        await f.connection.dispatch(decodeClientPackets(Buffer.from("3eff7f00e70005".repeat(clicks), "hex")));
      }
      h.tick(f);
    }
    // Copied now: what the cats say overhead is noted for every test actor there.
    return { f, seen, sent: [f.log.songs.filter(([, id]) => id === MUSIC), f.log.sounds, f.log.said].map((list) => list.map(([, what]) => what)) };
  };
  const { f, seen, sent } = await lair(2);
  const line = (tick) => CHAT.get(tick)[0].replaceAll("<br>", " ");
  // 556 and 575 follow at once; 581, 604 and 607 come a tick or more after the line before.
  assert.deepEqual(seen, [553, 572, 578, 581, 604, 607, 704].map(line));
  assert.deepEqual([h.stage(f), held(f), h.shown(f)?.text], [60, FREE, "Phew!"]);
  assert.deepEqual(sent, (await lair(1)).sent, "its song, sounds and words overhead are those of single clicks");
});

test("a replacement option belongs to the live prompt", async (t) => {
  const f = await told(t);
  await play(f, 553);
  assert.deepEqual(held(f), HELD);
  let answers = 0;
  h.MultiChatboxPrompt.showPrompt("other", f.player, "Replacement?", ["Answer", () => answers++]);
  await h.choose(f, "Answer");
  assert.deepEqual([answers, held(f), h.stage(f)], [1, FREE, 50]);
});

test("the music tab works over a lair line and the line still continues", async (t) => {
  const f = await told(t);
  await play(f, 553);
  await f.connection.dispatch([widget(239, 15)]);
  h.tick(f);
  assert.equal(f.player.getAudioSettings()[18], 1);
  assert.equal(h.shown(f)?.text, CHAT.get(553)[0]);
  await play(f, 717);
  assert.equal(h.stage(f), 60);
});

test("a foreign fade and music hold survive later fades and normal completion", async (t) => {
  const f = await told(t);
  await play(f, 508);
  f.player.setAttribute("music:hold", true);
  const sender = f.player.getPacketSender(), uid = (161 << 16) | 1;
  const mount = sender.mountSubInterface(uid, FADE, 1);
  await play(f, 717);
  assert.equal(h.stage(f), 60);
  assert.equal(sender.getSubInterfaceAt(uid), mount);
  assert.equal(f.player.getAttribute("music:hold"), true);
  assert.ok(!f.log.songs.some(([, id]) => id === MUSIC));
});

for (const tick of [510, 601, 714]) {
  test("t" + tick + ": a newer hold, camera, fade and identical busy and minimap writes survive cancellation", async (t) => {
    const f = await told(t);
    await play(f, tick);
    assert.deepEqual(held(f), HELD);
    const sender = f.player.getPacketSender(), uid = (161 << 16) | 1;
    const mount = sender.mountSubInterface(uid, FADE, 1);
    sender.sendCameraMoveTo(...where(f).slice(0, 2), 100);
    const camera = sender.watchCamera();
    sender.sendVarbit(BUSY, 1).sendVarbit(MINIMAP, 2);
    const busy = sender.getBusyWrites(), map = sender.getMinimapStateWrites();
    const queue = f.player.getMovementQueue();
    queue.setBlockMovement(true);
    const block = queue.getBlockMovementGeneration();
    h.ticks(f, 9);
    assert.deepEqual([sender.getBusyWrites(), sender.getMinimapStateWrites(), queue.getBlockMovementGeneration()], [busy, map, block]);
    assert.equal(sender.getSubInterfaceAt(uid), mount);
    assert.equal(camera(), true);
    assert.deepEqual([held(f), h.stage(f), scenery().length], [[true, 0, 2, 1], 50, 0]);
    assert.equal(f.player.getPrivateArea() ?? null, null);
  });
}

test("a forced move cleared before the next tick still interrupts the holiday", async (t) => {
  const f = await told(t);
  await play(f, 553);
  assert.deepEqual(held(f), HELD);
  WAYS_OUT["in a forced move"](f);
  f.player.setForceMovement(null);
  await h.continueLine(f);
  assert.deepEqual([held(f), h.stage(f), scenery().length], [FREE, 50, 0]);
});

test("a queued reply during disconnect leaves no actors or bones", async (t) => {
  const f = await told(t);
  await play(f, 604);
  assert.deepEqual(held(f), HELD);
  await f.connection.dispatch([CONTINUE]);
  f.player.requestLogout();
  f.connection.processTurnPackets();
  h.tick(f);
  assert.equal(f.player.getPrivateArea() ?? null, null);
  assert.deepEqual([h.stage(f), scenery().length, bones(f).length], [50, 0, 0]);
});

function bones(f) {
  return h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((item) => item.getItem().getId() === BONES);
}

for (let tick = START; tick < 717; tick++) {
  test("shutdown called off at t" + tick + ": release immediately and allow another attempt", async (t) => {
    const f = await told(t);
    await play(f, tick);
    assert.deepEqual(held(f), HELD);
    if (tick === 601) assert.equal(bones(f).length, 1);
    h.PM.emitServerShutdown({ timestamp: Date.now() });
    assert.deepEqual([held(f), h.stage(f), scenery().length, bones(f).length, chat(f)], [FREE, 50, 0, 0, -1]);
    assert.equal(f.player.getPrivateArea() ?? null, null);
    assert.equal(f.player.getPacketSender().isSubInterfaceOpen(FADE), false);
    h.ticks(f, 12);
    assert.equal(h.stage(f), 50);
    await talkTo(f, NPC.BOB, WONDERFUL);
    await h.continueLine(f);
    assert.deepEqual(held(f), HELD);
    h.PM.emitServerShutdown({ timestamp: Date.now() });
  });
}
