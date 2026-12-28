// From server/: node --test tests/romeo-and-juliet-capture.test.cjs (after yarn build).
// Romeo & Juliet against the user's revision 243 recording of a whole run (rjquest 0 -> 100); ticks
// below are that recording's (docs/quests/romeo-and-juliet/README.md). Every conversation is played
// through the real packet path: npc_option, dialogue_continue and the option menu.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const MESSAGE = 755, BERRIES = 753, POTION = 756, VIAL = 229, LAMP = 34754;
const ROMEO = 5037, JULIET = 6268, JULIET_ACTOR = 5035, PHILLIPA = 5040, DRAUL = 5039, LAWRENCE = 5038, APOTHECARY = 5036;
const BUSH = 33183, BUSH_VARBIT = 6530, JULIET_VARBIT = 1838, CUTSCENE = 542, MINIMAP = 6719;
const EXTRA = ["sendInterfacePosition", "sendTabInterface", "sendCameraShake", "sendJingle", "sendCameraMoveTo", "sendCameraLookAt", "sendCameraReset", "sendCameraUnlock", "mountSubInterface",
  "sendInterfaceAnimation", "sendPlayerHeadOnInterface", "sendNpcHeadOnInterface", "sendSoundEffect"];

before(async () => {
  h.key = "romeo_and_juliet";
  await h.setup([[3214, 3425], [3158, 3430], [3254, 3482], [3195, 3404], [3264, 3366], [2333, 4646]]);
});
after(() => h.teardown());

function actor(t, options) {
  const f = h.actor(t, { done: [], ...options });
  f.overhead = [];
  const say = f.player.forceChat.bind(f.player);
  f.player.forceChat = (text) => { f.overhead.push({ tick: f.tick, text }); return say(text); };
  const sender = f.player.getPacketSender();
  for (const name of EXTRA) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { f.calls.push({ tick: f.tick, name, args }); return original(...args); };
  }
  f.player.getPacketSender().sendInterfaceRemoval();
  return f;
}
const inv = (f, id) => f.player.getInventory().getAmount(id);
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const varbits = (f, id, from = 0) => f.calls.filter((c) => c.tick >= from && c.name === "sendVarbit" && c.args[0] === id).map((c) => c.args[1]);
const loc = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };

/**
 * Talks to `npc` and plays the conversation: each menu is answered with the next 1-based pick (as the
 * capture's resume_pausebutton sub), each line continued after `wait` ticks. Returns the lines shown
 * with the chathead and animation sent for each.
 */
async function play(f, npc, picks = [], { wait = 0, stopAt } = {}) {
  const queue = [...picks], shown = [];
  let last = null;
  await h.talk(f, npc);
  for (let i = 0, idle = 0; i < 900 && idle < 30; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    const key = `${line.who}|${line.text}`;
    if (key !== last) {
      const heads = f.calls.filter((c) => c.name === "sendNpcHeadOnInterface" || c.name === "sendPlayerHeadOnInterface");
      const anims = f.calls.filter((c) => c.name === "sendInterfaceAnimation");
      const head = heads.at(-1);
      shown.push({ tick: f.tick, who: line.who, text: line.text,
        head: head?.name === "sendPlayerHeadOnInterface" ? "player" : head?.args[0], anim: anims.at(-1)?.args[1] });
      last = key;
      if (stopAt && line.text.startsWith(stopAt)) return shown;
    }
    if (line.who === "menu") {
      if (!queue.length) break;
      if (await h.MultiChatboxPrompt.getPending(f.player)) await f.connection.dispatch([{ type: "dialogue_continue",
        widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: queue.shift() }]);
      h.tick(f);
      continue;
    }
    if (f.player.getPacketSender().getChatboxGroupId() > 0) {
      h.ticks(f, wait);
      await h.continueLine(f);
    } else h.tick(f);
  }
  return shown;
}
const line = (shown, start) => shown.find((s) => s.text.startsWith(start));
const at = (f, [x, y, z]) => f.player.moveTo(new h.core.Location(x, y, z));

test("the whole quest by the captured conversations: stages, hand-overs, heads and the bush", async (t) => {
  const f = actor(t, { at: [3215, 3425, 0] });
  const romeo = h.spawn(f, ROMEO, [3214, 3425, 0]);

  // Tick 277: Romeo's start; no "Romeo approaches you..." on a Talk-to, and the quest starts on his last request.
  let shown = await play(f, romeo, [3, 1, 1, 2, 3]);
  assert.equal(shown.some((s) => s.text.startsWith("Romeo approaches you")), false);
  assert.equal(h.stage(f), 10);
  assert.equal(f.messages.filter((m) => /^You've started a new quest: .*Romeo & Juliet/.test(m.text)).length, 1);
  assert.equal(line(shown, "Perhaps I can help").head, "player");

  // Tick 535: Juliet hands over the message (stage 20), with her own head 6268 outside the scene.
  at(f, [3158, 3426, 1]);
  const juliet = h.spawn(f, JULIET, [3158, 3425, 1]);
  shown = await play(f, juliet);
  assert.equal(h.stage(f), 20);
  assert.equal(inv(f, MESSAGE), 1);
  for (const s of shown.filter((s) => s.who === "Juliet")) assert.equal(s.head, JULIET, s.text);

  // Ticks 643-670: the message stays in the pack through Romeo's reading and the fold box (663), and goes
  // with stage 30 as "Father Lawrence?" shows (670).
  at(f, [3215, 3425, 0]);
  shown = await play(f, romeo, [1, 2, 3, 4], { stopAt: "FATHER LAWRENCE!" });
  assert.ok(line(shown, "Romeo folds the message away"));
  assert.equal(inv(f, MESSAGE), 1, "kept until the line that names Father Lawrence");
  assert.equal(h.stage(f), 20);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Father Lawrence?");
  assert.equal(h.stage(f), 30);
  assert.equal(inv(f, MESSAGE), 0);
  for (let i = 0; i < 60 && h.shown(f) && h.shown(f).who !== "menu"; i++) await h.continueLine(f);
  assert.equal(h.shown(f)?.who, "menu");
  f.player.getPacketSender().sendInterfaceRemoval(); // the player walks off from Romeo's questions
  h.tick(f);

  // Ticks 744-781: the sermon, the Congregation's timed line, stage 40 on "Then Romeo can collect...".
  at(f, [3253, 3482, 0]);
  const lawrence = h.spawn(f, LAWRENCE, [3252, 3482, 0]);
  const sermon = f.tick;
  shown = await play(f, lawrence, [], { wait: 1 });
  assert.equal(h.stage(f), 40);
  // The Congregation's "Zzzzzzzzz" and the player's timed reply are sent as chatbox packets the player can't
  // continue: the Congregation's head (5042) with its sleeping animation 13977, then the player's head.
  const timed = f.calls.filter((c) => c.tick > sermon && (c.name === "sendNpcHeadOnInterface" || c.name === "sendInterfaceAnimation"));
  assert.ok(timed.some((c) => c.name === "sendNpcHeadOnInterface" && c.args[0] === 5042), "the Congregation's head");
  assert.ok(timed.some((c) => c.name === "sendInterfaceAnimation" && c.args[1] === 13977), "the sleeping chathead");
  assert.ok(line(shown, "Ok, okay... what do you want"));
  // Ticks 751-765: the shot of the pews, the player's three overhead lines at +5/+7/+9, the reset at +14.
  const shot = f.calls.find((c) => c.tick > sermon && c.name === "sendCameraMoveTo");
  assert.deepEqual(shot.args.slice(0, 3), [3254, 3486, 325]);
  const reset = f.calls.find((c) => c.tick > shot.tick && c.name === "sendCameraReset");
  assert.equal(reset.tick - shot.tick, 14);
  assert.deepEqual(f.overhead.filter((o) => o.tick > sermon).map((o) => [o.tick - shot.tick, o.text]),
    [[5, "Yes, well, it certainly seems"], [7, "like you have a captive"], [9, "audience!"]]);
  assert.match(shown.at(-1).text, /^Apart from the strong overtones of death/);
  // Tick 781: talked to again, his reminder and the player's reply.
  shown = await play(f, lawrence);
  assert.deepEqual(shown.map((s) => s.who), ["Father Lawrence", "PLAYER"]);
  assert.equal(shown.at(-1).text, "I'll get right on it.");

  // Ticks 1065-1074: the Apothecary; stage 50 and the tailored bush is full again.
  at(f, [3194, 3403, 0]);
  const apothecary = h.spawn(f, APOTHECARY, [3195, 3402, 0]);
  const fill = f.tick;
  shown = await play(f, apothecary, [2, 1, 1, 2, 3, 4]);
  assert.equal(h.stage(f), 50);
  assert.deepEqual(varbits(f, BUSH_VARBIT, fill), [0]);
  assert.equal(shown.at(-1).text, "Okay, thanks.");

  // The tailored bush: one berry a pick, varbit 6530 0 -> 1 -> 2, then empty.
  at(f, [3265, 3366, 0]);
  for (const expected of [1, 2]) {
    const from = f.tick;
    await h.clickObject(f, BUSH, [3264, 3366], 1);
    h.ticks(f, 4);
    assert.deepEqual(varbits(f, BUSH_VARBIT, from), [expected]);
  }
  assert.equal(inv(f, BERRIES), 2);
  f.messages.length = 0;
  await h.clickObject(f, BUSH, [3264, 3366], 1);
  h.ticks(f, 3);
  assert.ok(f.messages.some((m) => /no berries on this bush/.test(m.text)), JSON.stringify(f.messages));
  assert.equal(inv(f, BERRIES), 2);

  // Ticks 1103-1116 and 1454: one berry becomes the potion in its own slot (with two, one stays); the Apothecary
  // mixes it after the box.
  at(f, [3194, 3403, 0]);
  const slot = slotOf(f, BERRIES);
  const mixed = [];
  const animate = apothecary.performAnimation.bind(apothecary);
  apothecary.performAnimation = (animation) => { mixed.push({ tick: f.tick, id: animation.getId() }); return animate(animation); };
  shown = await play(f, apothecary, [2, 1]);
  assert.equal(inv(f, BERRIES), 1);
  assert.equal(inv(f, POTION), 1);
  assert.equal(slotOf(f, POTION), slot);
  const hand = line(shown, "You hand over the berries");
  assert.ok(hand && line(shown, "Phew!").tick - hand.tick >= 3, "the pause before Phew!");
  const mix = mixed.find((m) => m.id === 3283);
  assert.ok(mix && mix.tick > hand.tick && mix.tick < line(shown, "Phew!").tick, JSON.stringify(mixed));

  // Ticks 1598-1691: Juliet's scene.
  at(f, [3158, 3426, 1]);
  const sceneStart = f.tick;
  const npcAnims = [];
  const proto = Object.getPrototypeOf(juliet);
  const animateNpc = proto.performAnimation;
  proto.performAnimation = function (animation) { npcAnims.push({ id: this.getId(), anim: animation.getId() }); return animateNpc.call(this, animation); };
  t.after(() => { proto.performAnimation = animateNpc; });
  shown = await play(f, juliet, [], { wait: 2 });
  proto.performAnimation = animateNpc;
  // Ticks 1638 and 1643: the actor Juliet drinks (3284) and falls (836).
  assert.deepEqual(npcAnims.filter((a) => a.id === JULIET_ACTOR).map((a) => a.anim), [3284, 836]);
  assert.equal(h.stage(f), 60);
  assert.equal(inv(f, POTION), 0);
  h.ticks(f, 12);
  const inScene = shown.filter((s) => s.tick > shown.find((x) => x.text.startsWith("Oh, here's Phillipa")).tick - 1);
  for (const s of inScene.filter((s) => s.who === "Juliet")) assert.equal(s.head, JULIET_ACTOR, s.text);
  assert.ok(inScene.some((s) => s.who === "Draul Leptoc"), "Draul comes in");
  assert.deepEqual(varbits(f, CUTSCENE, sceneStart).filter((v, i, a) => v !== a[i - 1]), [1, 0]);
  assert.deepEqual(varbits(f, MINIMAP, sceneStart).filter((v, i, a) => v !== a[i - 1]).slice(-1), [0]);
  assert.deepEqual(varbits(f, JULIET_VARBIT, sceneStart), [1]);
  // fov_clamp and the draw distance override go on and off with the scene (ticks 1622, 1691).
  for (const id of [4606, 18141]) assert.deepEqual(varbits(f, id, sceneStart).filter((v, i, a) => v !== a[i - 1]), [1, 0], `varbit ${id}`);
  assert.ok(f.calls.some((c) => c.tick > sceneStart && c.name === "sendJingle" && c.args[0] === 120));
  assert.deepEqual(loc(f), [3157, 3425, 1]);
  assert.equal(f.player.getPrivateArea?.() ?? null, null);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);

  // Ticks 1907-1999: the crypt and the completion on the tile the talk started on.
  at(f, [3215, 3425, 0]);
  const crypt = f.tick;
  shown = await play(f, romeo, [], { wait: 1 });
  h.ticks(f, 15);
  assert.equal(h.stage(f), 100);
  assert.deepEqual(loc(f), [3215, 3425, 0]);
  assert.deepEqual(varbits(f, JULIET_VARBIT, crypt), [2]);
  assert.ok(f.calls.some((c) => c.tick > crypt && c.name === "sendJingle" && c.args[0] === 168));
  assert.ok(shown.some((s) => s.who === "Phillipa"), "Phillipa comes into the crypt");
  assert.equal(varbits(f, CUTSCENE, crypt).at(-1), 0);
  assert.equal(varbits(f, MINIMAP, crypt).at(-1), 0);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(inv(f, LAMP), 1);
});

test("Juliet's scene packets come in the recorded order and the scene ends clean", async (t) => {
  const f = actor(t, { at: [3158, 3426, 1], stage: 50, items: [POTION] });
  const juliet = h.spawn(f, JULIET, [3158, 3425, 1]);
  const shown = await play(f, juliet, [], { stopAt: "Please go to Romeo" });
  await h.continueLine(f);
  const start = f.tick;
  h.ticks(f, 8);
  const order = f.calls.filter((c) => c.tick >= start).map((c) => {
    if (c.name === "sendVarbit" && [CUTSCENE, MINIMAP].includes(c.args[0])) return `${c.tick - start}:varbit ${c.args[0]}=${c.args[1]}`;
    if (c.name === "mountSubInterface" && c.args[1] === 174) return `${c.tick - start}:fade ${c.args[3].postScripts[0].args[1]}`;
    if (c.name === "sendJingle") return `${c.tick - start}:jingle ${c.args[0]}`;
    if (c.name === "sendCameraMoveTo") return `${c.tick - start}:camera`;
    return null;
  }).filter(Boolean).filter((v, i, a) => v !== a[i - 1]);
  // Tick 1622: the cutscene, minimap and fade out; 1625: the room, the fade in and jingle 120; 1628: the shot.
  assert.deepEqual(order.filter((s) => /fade|jingle|camera/.test(s)), ["0:fade 255", "3:fade 0", "3:jingle 120", "6:camera"]);
  assert.ok(order.includes("0:varbit 542=1"), order.join(" "));
  assert.ok(order.includes(`0:varbit ${MINIMAP}=2`), order.join(" "));
  assert.equal(h.shown(f)?.text?.startsWith("Oh, here's Phillipa"), true);
  assert.ok(shown.length > 5);
});

/** The scene's client state from `from` on: [tick offset, what] in send order. */
function sceneLog(f, from, area) {
  const live = (x, y) => { const l = area ? area.toSource(new h.core.Location(x, y, 0)) : null; return l ? `${l.getX()},${l.getY()}` : `${x},${y}`; };
  return f.calls.filter((c) => c.tick >= from).map((c) => {
    const at = c.tick - from;
    if (c.name === "sendVarbit" && [CUTSCENE, MINIMAP].includes(c.args[0])) return [at, `varbit ${c.args[0]}=${c.args[1]}`];
    if (c.name === "sendConfig" && [5588, 5589].includes(c.args[0])) return [at, `varp ${c.args[0]}=${c.args[1]}`];
    if (c.name === "mountSubInterface" && c.args[1] === 174) return [at, `fade ${c.args[3].postScripts[0].args[1]}`];
    if (c.name === "sendCameraMoveTo") return [at, `move ${live(c.args[0], c.args[1])},${c.args[2]}`];
    if (c.name === "sendCameraLookAt") return [at, `look ${live(c.args[0], c.args[1])},${c.args[2]}`];
    if (c.name === "sendCameraReset") return [at, "reset"];
    if (c.name === "sendCameraUnlock") return [at, "unlock"];
    if (c.name === "sendJingle") return [at, `jingle ${c.args[0]}`];
    return null;
  }).filter(Boolean);
}

test("Juliet's scene ends clean: fade out, then the room, camera, varps, minimap and tabs back, and the fade in", async (t) => {
  // Ticks 1688-1696: the fade out with the stage, everything restored on the balcony at 1691, the fade in at 1696.
  const f = actor(t, { at: [3158, 3426, 1], stage: 50, items: [POTION] });
  const juliet = h.spawn(f, JULIET, [3158, 3425, 1]);
  await play(f, juliet, [], { wait: 1, stopAt: "Please go to Romeo" });
  await h.continueLine(f);
  h.ticks(f, 4);
  assert.ok(f.player.getPrivateArea?.(), "inside the copied room");
  await play(f, juliet, [], { wait: 1 });
  const stageAt = f.calls.find((c) => c.name === "sendConfig" && c.args[0] === 144 && c.args[1] === 60)?.tick;
  assert.ok(stageAt, "stage 60 sent");
  h.ticks(f, 10);
  const log = sceneLog(f, stageAt).map(([at, what]) => `${at}:${what}`);
  const fadeOut = log.findIndex((s) => s.endsWith("fade 255"));
  const back = log.findIndex((s) => s.endsWith("varbit 542=0"));
  const fadeIn = log.findIndex((s) => s.endsWith("fade 0"));
  assert.ok(fadeOut >= 0 && back > fadeOut && fadeIn > back, log.join(" "));
  for (const want of ["unlock", "reset", "varp 5588=0", "varp 5589=0", `varbit ${MINIMAP}=0`]) {
    assert.ok(log.slice(fadeOut).some((s) => s.endsWith(want)), `${want}: ${log.join(" ")}`);
  }
  assert.equal(f.player.getPrivateArea?.() ?? null, null);
  assert.deepEqual(loc(f), [3157, 3425, 1]);
  assert.ok(f.calls.some((c) => c.tick > stageAt && c.name === "sendTabInterface" && c.args[1] === 149), "the inventory tab is back");
  assert.equal(f.player.getMovementQueue().isMovementBlocked?.() ?? false, false);
});

test("the crypt: the recorded camera tour, then it ends clean on the talk's tile", async (t) => {
  const f = actor(t, { at: [3215, 3425, 0], stage: 60 });
  const romeo = h.spawn(f, ROMEO, [3214, 3425, 0]);
  const start = f.tick;
  let area = null;
  const sender = f.player.getPacketSender();
  const move = sender.sendCameraMoveTo;
  sender.sendCameraMoveTo = function (...args) { area ??= f.player.getPrivateArea?.() ?? null; return move.apply(this, args); };
  await play(f, romeo, [], { wait: 2 });
  h.ticks(f, 15);
  assert.equal(h.stage(f), 100);
  const log = sceneLog(f, start, area);
  const shots = log.filter(([, what]) => what.startsWith("move") || what.startsWith("look"));
  // Ticks 1928-1954: the first shot, the tour at +0/+5/+8 (glides 10, 5, 5) and the return at +15, then Romeo's shot.
  const moves = shots.filter(([, w]) => w.startsWith("move")).map(([, w]) => w);
  assert.deepEqual(moves.slice(0, 6), ["move 2330,4641,400", "move 2334,4647,375", "move 2330,4647,375", "move 2324,4644,250",
    "move 2330,4641,400", "move 2322,4639,300"]);
  const tourAt = shots.filter(([, w]) => w.startsWith("move")).map(([at]) => at);
  assert.deepEqual([tourAt[2] - tourAt[1], tourAt[3] - tourAt[1], tourAt[4] - tourAt[1]], [5, 8, 15]);
  const looks = shots.filter(([, w]) => w.startsWith("look")).map(([, w]) => w);
  assert.deepEqual(looks.slice(0, 6), ["look 2342,4655,25", "look 2322,4639,250", "look 2320,4639,250", "look 2320,4639,200",
    "look 2342,4655,25", "look 2328,4654,25"]);
  // Ticks 1988-1997: the fade out, back on the talk's tile, then the controls, camera, minimap and fade in.
  const text = log.map(([at, w]) => `${at}:${w}`);
  const end = text.findLastIndex((s) => s.endsWith("fade 255"));
  for (const want of ["varbit 542=0", "unlock", "reset", "varp 5588=0", "varp 5589=0", `varbit ${MINIMAP}=0`, "fade 0"]) {
    assert.ok(text.slice(end).some((s) => s.endsWith(want)), `${want}: ${text.slice(end).join(" ")}`);
  }
  assert.ok(text.slice(0, end).some((s) => s.endsWith("jingle 168")));
  // Tick 1999: with the stage, the quest points (varp 101) and the completed count (varbit 6347) go up.
  const done = f.calls.find((c) => c.name === "sendConfig" && c.args[0] === 144 && c.args[1] === 100).tick;
  assert.ok(f.calls.some((c) => c.tick === done && c.name === "sendConfig" && c.args[0] === 101 && c.args[1] === 5), "quest points");
  assert.ok(f.calls.some((c) => c.tick >= done && c.name === "sendVarbit" && c.args[0] === 6347 && c.args[1] >= 1), "completed count");
  // The scroll lists only these two rewards; the potion is its model, not a line.
  const scroll = f.calls.filter((c) => c.tick >= done && c.tick <= done + 3 && c.name === "sendString").map((c) => c.args[0]);
  assert.ok(scroll.includes("5 Quest Points") && scroll.includes("An Antique Lamp"), JSON.stringify(scroll));
  assert.ok(!scroll.includes("Cadava potion"), JSON.stringify(scroll));
  // Rev 241, 428dcf6b t12015: model and jingle only. The lamp above follows rev 243.
  const model = (153 << 16) | 5;
  const sent = name => f.calls.filter(c => c.tick >= done && c.name === name).map(c => c.args);
  assert.deepEqual({
    jingles: sent("sendJingle"),
    models: sent("sendItemOnInterfaces").filter(args => args[0] === model),
    positions: sent("sendInterfacePosition").filter(args => args[0] === model),
  }, { jingles: [[154, 5869]], models: [[model, POTION, 400]], positions: [[model, 78, 128]] });
  assert.equal(f.player.getPrivateArea?.() ?? null, null);
  assert.deepEqual(loc(f), [3215, 3425, 0]);
  assert.ok(f.calls.some((c) => c.name === "sendTabInterface" && c.args[1] === 149), "the inventory tab is back");
});

test("Draul comes in behind Juliet's door: the door goes for the player and he steps through it", async (t) => {
  // Ticks 1675-1679: Draul added on 3158,3427,1 with loc_del of the door at 3158,3426, then a step south.
  const f = actor(t, { at: [3158, 3426, 1], stage: 50, items: [POTION] });
  const removals = [];
  const sender = f.player.getPacketSender();
  const remove = sender.sendObjectRemoval.bind(sender);
  sender.sendObjectRemoval = (object) => { removals.push(object); return remove(object); };
  const juliet = h.spawn(f, JULIET, [3158, 3425, 1]);
  await play(f, juliet, [], { wait: 2, stopAt: "Oh no! My poor daughter" });
  const area = f.player.getPrivateArea();
  const doorway = area.sourceTile(3158, 3426);
  assert.ok(removals.some((o) => o.getId() === 11773 && o.getLocation().equals(new h.core.Location(doorway.getX(), doorway.getY(), 1))));
  // The harness ticks the player only; Draul's own queue is stepped here.
  const draul = h.core.World.getNpcs().toArray?.().find((n) => n?.getId() === DRAUL)
    ?? [...h.core.World.getNpcs()].find((n) => n?.getId() === DRAUL);
  for (let i = 0; i < 3; i++) draul.getMovementQueue().process();
  assert.deepEqual([draul.getLocation().getX(), draul.getLocation().getY()], [doorway.getX(), doorway.getY()]);
});

test("a logout inside Juliet's scene keeps the potion and the stage, and the relog is on the real balcony", async (t) => {
  const f = actor(t, { at: [3158, 3426, 1], stage: 50, items: [POTION] });
  const juliet = h.spawn(f, JULIET, [3158, 3425, 1]);
  await play(f, juliet, [], { stopAt: "Right...bottoms up!" });
  assert.ok(f.player.getPrivateArea?.(), "inside the copied room");
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 5);
  assert.equal(h.stage(f), 50);
  assert.equal(inv(f, POTION), 1);
  assert.deepEqual(loc(f), [3157, 3425, 1]);
});

test("a logout in the crypt leaves stage 60 on the tile the talk started on, and the crypt plays again to one completion", async (t) => {
  const f = actor(t, { at: [3215, 3425, 0], stage: 60 });
  const romeo = h.spawn(f, ROMEO, [3214, 3425, 0]);
  await play(f, romeo, [], { stopAt: "We're here. Look, Juliet is over there!" });
  assert.ok(f.player.getPrivateArea?.(), "inside the copied crypt");
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 12);
  assert.equal(h.stage(f), 60);
  assert.deepEqual(loc(f), [3215, 3425, 0]);
  const g = actor(t, { at: loc(f), stage: 60 });
  const again = h.spawn(g, ROMEO, [3214, 3425, 0]);
  await play(g, again, [], { wait: 1 });
  h.ticks(g, 15);
  assert.equal(h.stage(g), 100);
  assert.equal(inv(g, LAMP), 1);
  await play(g, again);
  h.ticks(g, 15);
  assert.equal(inv(g, LAMP), 1, "no second reward");
});

test("the Juliet scene can't be replayed for a second stage change or a second potion", async (t) => {
  const f = actor(t, { at: [3158, 3426, 1], stage: 60 });
  const juliet = h.spawn(f, JULIET, [3158, 3425, 1]);
  const shown = await play(f, juliet);
  assert.equal(h.stage(f), 60);
  assert.equal(f.player.getPrivateArea?.() ?? null, null);
  assert.equal(shown.some((s) => s.text.startsWith("Oh, here's Phillipa")), false);
});

test("during the quest the Apothecary's \"Can you make potions for me?\" still opens his potions", async (t) => {
  // Ticks 1120-1126: stage 50 with the potion, the first option opens apothecary_potions.
  const f = actor(t, { at: [3194, 3403, 0], stage: 50, items: [POTION] });
  const apothecary = h.spawn(f, APOTHECARY, [3195, 3402, 0]);
  const from = f.tick;
  await play(f, apothecary, [1]);
  const group = h.core.CacheDefinitions.getInterfaceId?.("apothecary_potions") ?? 556;
  assert.ok(f.calls.some((c) => c.tick >= from && c.name === "sendSubInterface" && c.args.includes(group)),
    JSON.stringify(f.calls.filter((c) => c.name === "sendSubInterface").map((c) => c.args)));
});

test("drinking the potion: the vial in the potion's slot, the faint and the Apothecary's wake-up line", async (t) => {
  const f = actor(t, { at: [3194, 3403, 0], stage: 50, items: [BERRIES, POTION] });
  h.spawn(f, APOTHECARY, [3195, 3402, 0]);
  const slot = slotOf(f, POTION);
  const hp = f.player.getSkillManager().getCurrentLevel(h.core.Skill.HITPOINTS);
  const drink = () => h.dispatch(f, { type: "inventory_action", slot, itemId: POTION, widgetId: 149 << 16, option: "Drink", optionIndex: 1 });
  // Tick 1418: "No" first; a game message, and the potion stays.
  await drink();
  for (let i = 0; i < 10 && h.shown(f)?.who !== "menu"; i++) h.tick(f);
  await h.choose(f, h.shown(f).text.split("|").find((o) => o.startsWith("No")));
  h.ticks(f, 2);
  assert.ok(f.messages.some((m) => m.text === "You decide against drinking the potion."), JSON.stringify(f.messages));
  assert.equal(h.shown(f), null);
  assert.equal(inv(f, POTION), 1);
  await drink();
  for (let i = 0; i < 40; i++) {
    const shown = h.shown(f);
    if (shown?.who === "menu") { await h.choose(f, shown.text.split("|").find((o) => o.startsWith("Yes"))); continue; }
    if (shown && f.player.getPacketSender().getChatboxGroupId() > 0) await h.continueLine(f); else h.tick(f);
    if (inv(f, VIAL)) break;
  }
  assert.equal(inv(f, POTION), 0);
  assert.equal(slotOf(f, VIAL), slot);
  for (let i = 0; i < 60 && !/out for hours/.test(h.shown(f)?.text ?? ""); i++) {
    if (h.shown(f) && f.player.getPacketSender().getChatboxGroupId() > 0) await h.continueLine(f); else h.tick(f);
  }
  assert.match(h.shown(f)?.text ?? "", /out for hours/);
  // Ticks 1422-1442: the drink, the shake, "Urk!" and the fall, the near-death message, the camera back.
  assert.deepEqual(f.animations.map((a) => a.id).filter((id) => [829, 836].includes(id)), [829, 836]);
  assert.ok(f.overhead.some((o) => o.text === "Urk!"));
  assert.ok(f.calls.some((c) => c.name === "sendCameraShake"));
  assert.ok(f.messages.some((m) => m.text === "Oh dear...you are nearly dead."));
  assert.ok(f.calls.some((c) => c.name === "sendCameraReset"));
  assert.equal(f.player.getSkillManager().getCurrentLevel(h.core.Skill.HITPOINTS), hp);
  assert.equal(h.stage(f), 50);
});

test("the potion's Look-at, and Drink outside the Apothecary's shop, show their recorded boxes and keep it", async (t) => {
  // Ticks 1359 (Drink outside the shop) and 1364 (Look-at).
  const f = actor(t, { at: [3210, 3428, 0], stage: 50, items: [POTION] });
  const slot = slotOf(f, POTION);
  for (const [option, text] of [["Drink", /^You dare not drink this outside of the apothecary's establishment/], ["Look-at", /^This looks very colourful/]]) {
    await h.dispatch(f, { type: "inventory_action", slot, itemId: POTION, widgetId: 149 << 16, option, optionIndex: option === "Drink" ? 1 : 2 });
    for (let i = 0; i < 5 && !h.shown(f); i++) h.tick(f);
    assert.match(h.shown(f)?.text ?? "", text, option);
    await h.continueLine(f);
    h.ticks(f, 2);
    assert.equal(h.shown(f), null, `${option} ends`);
    assert.equal(inv(f, POTION), 1);
  }
});

test("Juliet's message with a full inventory waits for a free slot, and comes on the next talk", async (t) => {
  const f = actor(t, { at: [3158, 3426, 1], stage: 10, items: Array(28).fill(1925) });
  const juliet = h.spawn(f, JULIET, [3158, 3425, 1]);
  await play(f, juliet);
  assert.equal(inv(f, MESSAGE), 0);
  assert.equal(h.stage(f), 10);
  assert.ok(f.messages.some((m) => m.text === "You don't have enough inventory space."));
  f.player.getInventory().deleteNumber(1925, 1);
  await play(f, juliet);
  assert.equal(inv(f, MESSAGE), 1);
  assert.equal(h.stage(f), 20);
});

test("a save from before the rework: berries taken at the old hand-over still make the potion", async (t) => {
  const f = actor(t, { at: [3195, 3404, 0], stage: 50 });
  f.player.setAttribute("romeo-and-juliet:berries-handed-over", 1);
  const apothecary = h.spawn(f, APOTHECARY, [3195, 3403, 0]);
  await play(f, apothecary, [2, 1], { wait: 1 });
  h.ticks(f, 5);
  assert.equal(inv(f, POTION), 1);
  assert.equal(Number(f.player.getAttribute("romeo-and-juliet:berries-handed-over")) || 0, 0);
  await play(f, apothecary, [2, 1], { wait: 1 });
  h.ticks(f, 5);
  assert.equal(inv(f, POTION), 1, "only one potion from the old flag");
});

test("a save from before the rework: a message already handed over still lets Romeo read it", async (t) => {
  const f = actor(t, { at: [3215, 3425, 0], stage: 20 });
  f.player.setAttribute("romeo-and-juliet:message-delivered", 1);
  const romeo = h.spawn(f, ROMEO, [3214, 3425, 0]);
  await play(f, romeo, [1, 1, 1, 1], { wait: 1 });
  assert.equal(h.stage(f), 30);
});

test("A Tail of Two Cats' hat errand has the Apothecary first while Romeo & Juliet is at 50 or 60", async (t) => {
  const index = require("../data/definitions/npc-dialogue-index.json");
  const pages = (index[String(APOTHECARY)] ?? []).map((e) => ({ page: e.page.replace(/^Transcript:/, ""), variants: e.variants }));
  const cats = h.QuestRuntime.getRegisteredQuests().find((q) => q.key === "a_tail_of_two_cats");
  for (const [catStage, rj] of [[30, 50], [40, 60], [20, 50]]) {
    const f = actor(t, { at: [3194, 3403, 0], stage: rj, items: [POTION] });
    cats.setStage(f.player, catStage);
    const picked = h.PM.emitNpcDialogueVariant({ player: f.player, npcId: APOTHECARY, pages });
    const ours = typeof picked === "object" && picked?.page === "Romeo & Juliet";
    assert.equal(ours, catStage === 20, `cats ${catStage}, R&J ${rj}: ${JSON.stringify(picked)}`);
  }
});

test("a logout in the sermon, the mix or the drink stops it there: nothing fires after, no item is lost or doubled", async (t) => {
  const logout = (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  const quiet = (f) => {
    const sent = f.calls.length, said = f.overhead.length, anims = f.animations.length;
    h.ticks(f, 25);
    assert.equal(f.overhead.length, said, "no overhead line after the logout");
    assert.equal(f.animations.length, anims, "no animation after the logout");
    assert.ok(!f.calls.slice(sent).some((c) => /Camera|Shake/.test(c.name)), "no camera packet after the logout");
  };

  // The sermon, cut at its first overhead fragment (+5): stage 30 kept, and the next talk plays it again to 40.
  const s = actor(t, { at: [3253, 3482, 0], stage: 30 });
  const lawrence = h.spawn(s, LAWRENCE, [3252, 3482, 0]);
  await play(s, lawrence, [], { stopAt: "But I'm busy delivering a sermon" });
  await h.continueLine(s);
  h.ticks(s, 6);
  assert.ok(s.overhead.length >= 1);
  logout(s);
  quiet(s);
  assert.equal(h.stage(s), 30);
  s.player.getMovementQueue().setBlockMovement(false); // a relog is a new player object
  s.player.getPacketSender().sendInterfaceRemoval();
  await play(s, lawrence, [], { wait: 1 });
  assert.equal(h.stage(s), 40);

  // The mix, cut between the berries box and "Phew!": the berry stays, and the next talk makes one potion.
  const m = actor(t, { at: [3194, 3403, 0], stage: 50, items: [BERRIES] });
  const apothecary = h.spawn(m, APOTHECARY, [3195, 3402, 0]);
  await play(m, apothecary, [2, 1], { stopAt: "You hand over the berries" });
  await h.continueLine(m);
  h.tick(m);
  logout(m);
  quiet(m);
  assert.deepEqual([inv(m, BERRIES), inv(m, POTION)], [1, 0]);
  m.player.getMovementQueue().setBlockMovement(false);
  m.player.getPacketSender().sendInterfaceRemoval();
  await play(m, apothecary, [2, 1], { wait: 1 });
  h.ticks(m, 5);
  assert.deepEqual([inv(m, BERRIES), inv(m, POTION)], [0, 1]);

  // The drink, cut before the vial (+2) and after it (+6): the potion or the vial, never both or neither.
  for (const cut of [2, 6]) {
    const d = actor(t, { at: [3194, 3403, 0], stage: 50, items: [POTION] });
    h.spawn(d, APOTHECARY, [3195, 3402, 0]);
    const slot = slotOf(d, POTION);
    await h.dispatch(d, { type: "inventory_action", slot, itemId: POTION, widgetId: 149 << 16, option: "Drink", optionIndex: 1 });
    for (let i = 0; i < 10 && h.shown(d)?.who !== "menu"; i++) h.tick(d);
    await h.choose(d, h.shown(d).text.split("|").find((o) => o.startsWith("Yes")));
    // The "In defiance..." item box (group 193) is up from the next tick; the vial comes 4 ticks into it.
    for (let i = 0; i < 5 && d.player.getPacketSender().getChatboxGroupId() !== 193; i++) h.tick(d);
    assert.equal(d.player.getPacketSender().getChatboxGroupId(), 193);
    h.ticks(d, cut);
    logout(d);
    quiet(d);
    assert.equal(inv(d, POTION) + inv(d, VIAL), 1, `cut at +${cut}`);
    assert.equal(inv(d, cut < 4 ? POTION : VIAL), 1, `cut at +${cut}`);
    assert.equal(d.player.isUntargetable?.() ?? false, false, "targetable again");
  }
});

test("Juliet's lines are named Juliet before and after the quest, though her head's cache name is \"null\"", async (t) => {
  for (const stage of [0, 100]) {
    const f = actor(t, { at: [3158, 3426, 1], stage: 0 });
    if (stage === 100) h.quest().complete(f.player, { experience: false });
    const juliet = h.spawn(f, JULIET, [3158, 3425, 1]);
    const from = f.calls.length;
    await play(f, juliet, [1]);
    const names = f.calls.slice(from).filter((c) => c.name === "sendString" && [217, 231].includes(c.args[1] >>> 16) && (c.args[1] & 0xffff) === 4)
      .map((c) => c.args[0]);
    assert.ok(names.length > 0, `stage ${stage}`);
    assert.deepEqual([...new Set(names)], ["Juliet"], `stage ${stage}`);
  }
});

test("Escape in Juliet's scene, the crypt or the drink keeps the chat, and the scene still ends clean", async (t) => {
  const escape = (f) => f.connection.dispatch([{ type: "interface_close" }]);
  const onward = async (f) => {
    for (let i = 0, idle = 0; i < 400 && idle < 30; i++) {
      if (h.shown(f) && f.player.getPacketSender().getChatboxGroupId() > 0) { idle = 0; h.tick(f); await h.continueLine(f); } else { idle++; h.tick(f); }
    }
  };
  // Juliet's scene: Escape once the copy is open, then play on to stage 60 on the balcony.
  const j = actor(t, { at: [3158, 3426, 1], stage: 50, items: [POTION] });
  const juliet = h.spawn(j, JULIET, [3158, 3425, 1]);
  await play(j, juliet, [], { wait: 1, stopAt: "Please go to Romeo" });
  await h.continueLine(j);
  h.ticks(j, 8);
  assert.ok(j.player.getPrivateArea?.(), "inside the copied room");
  const line = h.shown(j)?.text;
  await escape(j);
  h.ticks(j, 3);
  assert.equal(h.shown(j)?.text, line, "the line is still up");
  await onward(j);
  assert.equal(h.stage(j), 60);
  assert.equal(j.player.getPrivateArea?.() ?? null, null);
  assert.equal(j.player.getMovementQueue().isMovementBlocked(), false);

  // The crypt: Escape inside, then on to completion on the talk's tile.
  const c = actor(t, { at: [3215, 3425, 0], stage: 60 });
  const romeo = h.spawn(c, ROMEO, [3214, 3425, 0]);
  await play(c, romeo, [], { stopAt: "We're here. Look, Juliet is over there!" });
  assert.ok(c.player.getPrivateArea?.(), "inside the copied crypt");
  await escape(c);
  h.ticks(c, 3);
  assert.ok(h.shown(c), "the line is still up");
  await onward(c);
  assert.equal(h.stage(c), 100);
  assert.deepEqual(loc(c), [3215, 3425, 0]);
  assert.equal(c.player.getMovementQueue().isMovementBlocked(), false);

  // The drink: Escape during the timed part; it still ends with the wake-up line and movement back.
  const d = actor(t, { at: [3194, 3403, 0], stage: 50, items: [POTION] });
  h.spawn(d, APOTHECARY, [3195, 3402, 0]);
  await h.dispatch(d, { type: "inventory_action", slot: slotOf(d, POTION), itemId: POTION, widgetId: 149 << 16, option: "Drink", optionIndex: 1 });
  for (let i = 0; i < 10 && h.shown(d)?.who !== "menu"; i++) h.tick(d);
  await h.choose(d, h.shown(d).text.split("|").find((o) => o.startsWith("Yes")));
  h.ticks(d, 3);
  await escape(d);
  for (let i = 0; i < 60 && !/out for hours/.test(h.shown(d)?.text ?? ""); i++) {
    if (h.shown(d) && d.player.getPacketSender().getChatboxGroupId() > 0) await h.continueLine(d); else h.tick(d);
  }
  assert.match(h.shown(d)?.text ?? "", /out for hours/);
  assert.equal(d.player.getMovementQueue().isMovementBlocked(), false);
});

/** Drinks the potion in the Apothecary's shop, up to its "In defiance..." box (group 193). */
async function startDrink(t) {
  const f = actor(t, { at: [3194, 3403, 0], stage: 50, items: [POTION] });
  h.spawn(f, APOTHECARY, [3195, 3402, 0]);
  await h.dispatch(f, { type: "inventory_action", slot: slotOf(f, POTION), itemId: POTION, widgetId: 149 << 16, option: "Drink", optionIndex: 1 });
  for (let i = 0; i < 10 && h.shown(f)?.who !== "menu"; i++) h.tick(f);
  await h.choose(f, h.shown(f).text.split("|").find((o) => o.startsWith("Yes")));
  for (let i = 0; i < 5 && f.player.getPacketSender().getChatboxGroupId() !== 193; i++) h.tick(f);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 193);
  return f;
}
const FADE_UID = (161 << 16) | 1;

test("the drink's \"Urk!\" box goes after three ticks, and Escape on the wake-up line takes the fade overlay with it", async (t) => {
  // Ticks 1431-1434 (if_opensub, if_closesub of chat_right) and 1451 (the fade overlay's if_closesub).
  const f = await startDrink(t);
  const sender = f.player.getPacketSender();
  for (let i = 0; i < 15 && sender.getChatboxGroupId() !== 217; i++) h.tick(f);
  assert.equal(sender.getChatboxGroupId(), 217);
  h.ticks(f, 2);
  assert.equal(sender.getChatboxGroupId(), 217);
  h.tick(f);
  assert.equal(sender.getChatboxGroupId(), -1);
  for (let i = 0; i < 30 && !/out for hours/.test(h.shown(f)?.text ?? ""); i++) h.tick(f);
  assert.match(h.shown(f)?.text ?? "", /out for hours/);
  assert.ok(sender.getSubInterfaceAt(FADE_UID), "the overlay is up under the line");
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.tick(f);
  assert.ok(!sender.getSubInterfaceAt(FADE_UID), "the overlay is gone");
});

test("a death in the sermon or the drink ends it: nothing plays and no stage moves at the respawn", async (t) => {
  const die = (f) => {
    f.player.appendDeath();
    h.ticks(f, 2);
    const said = f.overhead.length;
    h.ticks(f, 40);
    assert.equal(f.overhead.length, said, "no overhead line after the death");
    assert.equal(h.shown(f), null, "no talk at the respawn");
    assert.ok(!f.player.getPacketSender().getSubInterfaceAt(FADE_UID), "no fade left");
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(f.player.isUntargetable(), false);
  };
  const s = actor(t, { at: [3253, 3482, 0], stage: 30 });
  await play(s, h.spawn(s, LAWRENCE, [3252, 3482, 0]), [], { stopAt: "But I'm busy delivering a sermon" });
  await h.continueLine(s);
  h.ticks(s, 6);
  die(s);
  assert.equal(h.stage(s), 30);
  // Before the vial (+2), after it (+6) and under the fade (+16).
  for (const at of [2, 6, 16]) {
    const d = await startDrink(t);
    h.ticks(d, at);
    die(d);
    assert.ok(!d.messages.some((m) => m.text === "Oh dear...you are nearly dead.") || at === 16);
    assert.equal(h.stage(d), 50);
  }
});

test("a death in Juliet's scene or the crypt happens on the real exit tile and gives the client back", async (t) => {
  const juliet = [{ at: [3158, 3426, 1], stage: 50, items: [POTION] }, JULIET, [3158, 3425, 1]];
  const crypt = [{ at: [3215, 3425, 0], stage: 60 }, ROMEO, [3214, 3425, 0]];
  // Inside each copy, in the fade before it opens, and in the crypt's ending after the copy has gone.
  for (const [[options, npc, tile], stopAt, wait, dead] of [
    [juliet, "Right...bottoms up!", -1, [3157, 3425, 1]], [crypt, "We're here. Look, Juliet is over there!", -1, [3215, 3425, 0]],
    [juliet, "Please go to Romeo", 1, [3158, 3426, 1]], [crypt, "Who's Juliet?", 5, [3215, 3425, 0]]]) {
    const name = `${stopAt} +${wait}`;
    const f = actor(t, options);
    await play(f, h.spawn(f, npc, tile), [], { stopAt, wait: 1 });
    if (wait >= 0) { await h.continueLine(f); h.ticks(f, wait); }
    const from = f.tick;
    f.player.appendDeath();
    h.ticks(f, 2);
    assert.deepEqual(loc(f), dead, name);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, `${name}: still dying`);
    h.ticks(f, 40);
    assert.equal(f.player.getPrivateArea?.() ?? null, null, name);
    assert.equal(h.stage(f), options.stage, name);
    assert.equal(h.shown(f), null, name);
    assert.deepEqual([CUTSCENE, MINIMAP, 4606].map((id) => varbits(f, id).at(-1)), [0, 0, 0], name);
    assert.ok(f.calls.some((c) => c.tick >= from && c.name === "sendTabInterface" && c.args[1] === 149), `${name}: the tabs are back`);
    assert.ok(!f.player.getPacketSender().getSubInterfaceAt(FADE_UID), `${name}: no fade left`);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, name);
    assert.equal(f.player.isUntargetable(), false, name);
  }
});

test("the tailored bush stays picked, across waiting and a relog, until the Apothecary asks for berries", async (t) => {
  const PICKED = "berry-bushes:tailored-cadava-picked";
  const f = actor(t, { at: [3265, 3366, 0], stage: 10 });
  for (let i = 1; i <= 2; i++) {
    await h.clickObject(f, BUSH, [3264, 3366], 1);
    h.ticks(f, 4);
    assert.equal(inv(f, BERRIES), i);
  }
  h.ticks(f, 450);
  assert.deepEqual(varbits(f, BUSH_VARBIT).slice(-2), [1, 2], "no regrowth (rsprox 00310, 02376, 03075)");
  const g = actor(t, { at: [3265, 3366, 0], stage: 40, attributes: { [PICKED]: f.player.getAttribute(PICKED) } });
  h.PM.emitPlayerLogin({ player: g.player, username: g.player.getUsername() });
  assert.deepEqual(varbits(g, BUSH_VARBIT).slice(-1), [2]);
  // Ticks 1074 and 1001334 tick 2710: the refill comes with stage 50.
  at(g, [3194, 3403, 0]);
  await play(g, h.spawn(g, APOTHECARY, [3195, 3402, 0]), [2, 1]);
  assert.equal(h.stage(g), 50);
  assert.deepEqual(varbits(g, BUSH_VARBIT).slice(-1), [0]);
});

test("the journal at each stage: live's struck lines and @qj_ highlights", async (t) => {
  const f = actor(t, { at: [3215, 3425, 0] });
  const quest = h.quest();
  let struck = -1;
  for (const stage of [10, 20, 30, 40, 50, 60]) {
    quest.setStage(f.player, stage);
    const lines = quest.buildJournal(f.player, quest, {});
    const done = lines.filter((l) => l.startsWith("<str>")).length;
    assert.ok(done > struck, `stage ${stage}: more lines struck than before`);
    struck = done;
    assert.ok(lines.some((l) => !l.startsWith("<str>") && l.includes("@qj_highlight@")), `stage ${stage}: ${lines.join(" / ")}`);
  }
  // Tick 1381, with the potion: the one recorded stage-50 line.
  quest.setStage(f.player, 50);
  f.player.getInventory().add(new h.core.Item(POTION, 1), true);
  assert.equal(quest.buildJournal(f.player, quest, {}).at(-1), "@qj_normal@I should take this @qj_highlight@cadava potion@qj_normal@ to @qj_highlight@Juliet.");
});
