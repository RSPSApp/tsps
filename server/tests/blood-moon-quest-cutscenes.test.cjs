// Run after `yarn build`: node --test tests/blood-moon-quest-cutscenes.test.cjs
//
// The Blood Moon Rises: the captured camera shots around its dialogue beats
// (bmr/Shots.TheBloodMoonRises; RSProx Blood_moon_rises_p1 ticks 255-302 for the hideout
// shrine and ticks 4867-4913 for finding Safalaan). Real quest plugin, player, cache and
// map, real clicks; camera packets are recorded off the player's packet sender.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const Q = "quest.the_blood_moon_rises.";
let rooms;

/** Records camera packets on this actor's sender, in call order: [name, ...args]. */
function recordCamera(f) {
  const sender = f.player.getPacketSender();
  f.cameras = [];
  for (const name of ["sendCameraMoveTo", "sendCameraLookAt", "sendCameraReset", "sendCameraMoveArc", "sendCameraRotateBy", "sendCameraSkybox", "sendCameraUnlock"]) {
    const original = sender[name]?.bind(sender);
    if (!original) continue;
    sender[name] = (...args) => { f.cameras.push([name, ...args]); return original(...args); };
  }
  return f.cameras;
}
const moves = (f) => f.cameras.filter((c) => c[0] === "sendCameraMoveTo").map((c) => c.slice(1, 4));
const resets = (f) => f.cameras.filter((c) => c[0] === "sendCameraReset").length;
const FADE_UID = (161 << 16) | 1;
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()].join(); };

/** Tracks whether fade overlay 174 on slot 161:1 is mounted, from the sender calls. */
function recordFade(f) {
  f.fadeMounted = false;
  const sender = f.player.getPacketSender();
  const mount = sender.mountSubInterface?.bind(sender);
  if (mount) sender.mountSubInterface = (uid, ifId, ...rest) => {
    const r = mount(uid, ifId, ...rest);
    if (uid === FADE_UID && ifId === 174) f.fadeMounted = true;
    return r;
  };
  const close = sender.closeSubInterface?.bind(sender);
  if (close) sender.closeSubInterface = (uid) => {
    const r = close(uid);
    if (uid === FADE_UID) f.fadeMounted = false;
    return r;
  };
  const closeMount = sender.closeSubInterfaceMount?.bind(sender);
  if (closeMount) sender.closeSubInterfaceMount = (m) => {
    const r = closeMount(m);
    if (m?.targetUid === FADE_UID) f.fadeMounted = false;
    return r;
  };
  return f;
}

/** Fires a quest dialogue line at the handler the way the dialogue manager does. */
function fireLine(f, variant, text, speaker) {
  const line = { player: f.player, text, step: { speaker }, pages: [{ page: "The Blood Moon Rises", variants: [variant] }] };
  h.PM.emitCustomEvent("npc-dialogue:line", line);
  line.after?.();
}
const blocked = (f) => f.player.getMovementQueue().isMovementBlocked() === true;
const login = (f) => {
  const event = { player: f.player, username: f.player.getUsername() };
  h.PM.emitPlayerLogout(event);
  h.PM.emitPlayerLogin(event);
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  h.ticks(f, 1);
};

before(async () => {
  h.key = "the_blood_moon_rises";
  const squares = [];
  for (let x = 2304; x < 2624; x += 64) squares.push([x + 5, 7365], [x + 5, 7429]);
  squares.push([3597, 9617]);
  squares.push([3597, 9617], [3669, 3219], [3166, 7972], [2633, 7827], [2974, 7454], [2718, 7852], [2960, 7814],
    [2900, 7815], [3030, 7815], [2900, 7880], [2965, 7880], [3030, 7880]);
  await h.setup(squares, { definitions: true });
  rooms = require("../plugins/quests/bmr/CastleDoors.TheBloodMoonRises")(h.core.ItemIdentifiers).CASTLE_ROOM;
});
after(() => h.teardown());

test("the north cell door plays the Safalaan camera, holds the player, then lets go", async (t) => {
  const f = h.actor(t, { at: [2570, 7368, 0], stage: 40, items: [h.core.ItemIdentifiers.NEW_MOON_KEY],
    attributes: { [`${Q}castle-room`]: rooms.BASEMENT_HALL, [`${Q}castle-native-stage`]: 74 } });
  recordCamera(f);
  await h.dispatch(f, { type: "object_option", id: 61584, x: 2570, y: 7369, clickType: 1 });
  h.ticks(f, 3);
  assert.ok(moves(f).some((m) => m[0] === 2577 && m[1] === 7396 && m[2] === 550),
    `captured move (2577,7396,550) sent: ${JSON.stringify(moves(f))}`);
  assert.ok(f.cameras.some((c) => c[0] === "sendCameraLookAt" && c[1] === 2560 && c[2] === 7397 && c[3] === 150),
    "captured look (2560,7397,150) sent");
  assert.equal(blocked(f), true, "the cutscene holds movement");
  assert.equal(h.shown(f)?.who, "Veliaf Hurtz", "the talk is the captured one");
  // Finish the talk the way a player does; the shot's captured length then expires.
  for (let i = 0; i < 60 && h.shown(f); i++) await h.continueLine(f);
  h.PM.emitPlayerProcess({ player: f.player }); // the tick that sees the talk closed and frees the prisoners
  h.ticks(f, 70);
  assert.ok(resets(f) >= 1, "camera reset sent at the shot's end");
  assert.equal(blocked(f), false, "controls released");
  assert.equal(f.player.getAttribute(`${Q}castle-native-stage`), 76, "stage unchanged by the shot");
});

test("a logout inside the hideout shrine shot releases the camera and nothing resumes it", async (t) => {
  const f = h.actor(t, { at: [3601, 9613, 0], stage: 10 });
  recordCamera(f);
  await h.dispatch(f, { type: "examine_object", id: 61174 });
  h.ticks(f, 4);
  assert.ok(moves(f).some((m) => m[0] === 3597 && m[1] === 9617 && m[2] === 370),
    `captured hideout move sent: ${JSON.stringify(moves(f))}`);
  assert.equal(blocked(f), true, "held mid-shot");
  const seen = f.cameras.length;
  login(f);
  assert.ok(f.cameras.slice(seen).some((c) => c[0] === "sendCameraReset"), "logout resets the camera");
  assert.equal(blocked(f), false, "and releases movement");
  h.ticks(f, 60);
  assert.equal(moves(f).filter((m) => m[0] === 3597 && m[1] === 9617).length, 1,
    "no stale shot camera after the relogin");
});

test("the hideout shot fades back in: the overlay is closed long after it ends", async (t) => {
  const f = h.actor(t, { at: [3601, 9613, 0], stage: 10 });
  recordCamera(f);
  recordFade(f);
  await h.dispatch(f, { type: "examine_object", id: 61174 });
  h.ticks(f, 60);
  assert.equal(f.fadeMounted, false, "fade overlay 174 closed after the shot");
  assert.equal(blocked(f), false, "controls released");
  assert.ok(resets(f) >= 1, "camera reset sent");
  h.ticks(f, 140);
  assert.equal(f.fadeMounted, false, "still closed 200 ticks on");
});

test("logging out mid-fade closes the overlay instead of leaving the screen black", async (t) => {
  const f = h.actor(t, { at: [2570, 7368, 0], stage: 40, items: [h.core.ItemIdentifiers.NEW_MOON_KEY],
    attributes: { [`${Q}castle-room`]: rooms.BASEMENT_HALL, [`${Q}castle-native-stage`]: 74 } });
  recordFade(f);
  await h.dispatch(f, { type: "object_option", id: 61584, x: 2570, y: 7369, clickType: 1 });
  h.ticks(f, 1);
  assert.equal(f.fadeMounted, true, "the opening fade-out is mounted");
  login(f);
  h.ticks(f, 10);
  assert.equal(f.fadeMounted, false, "release closed the fade");
});

test("the theatre plan shot stages the player at the Theatre entrance and returns them", async (t) => {
  const f = h.actor(t, { at: [3669, 3219, 0], stage: 80 });
  recordCamera(f);
  recordFade(f);
  fireLine(f, "another-night-at-the-theatre-talking-to-veliaf-and-sugadinti-in-burgh-de-rott",
    "The situation here in Hallowvale is... delicate, my child. To avoid attention, I would suggest we travel to Ver Sinhaza separately.",
    "Sugadinti Vitur");
  h.ticks(f, 3);
  assert.equal(at(f), "3166,7972,0", "p3 tick 2856 teleports the player to the Theatre entrance");
  h.ticks(f, 40);
  assert.equal(at(f), "3669,3219,0", "the shot puts the player back in Burgh de Rott");
  assert.equal(blocked(f), false, "controls released");
  assert.equal(f.fadeMounted, false, "fade closed");
  assert.ok(resets(f) >= 1, "camera reset sent");
});

test("the Wyrd 10% shot is camera-only and does not release the quest's hold", async (t) => {
  const f = h.actor(t, { at: [2974, 7454, 0], stage: 90 });
  recordCamera(f);
  recordFade(f);
  const shotsApi = h.PM.createApi("BloodMoonShotsTest");
  const Scenes2 = require("../plugins/quests/QuestScenes").createQuestScenes(shotsApi);
  const shots2 = require("../plugins/quests/bmr/Shots.TheBloodMoonRises")({ api: shotsApi, Scenes: Scenes2 });
  Scenes2.controls(f.player, true, true); // startWyrdEnding's mandatory hold
  shots2.playBeat(f.player, "wyrdTenPercent");
  h.ticks(f, 80);
  assert.equal(blocked(f), true, "the quest hold survives the shot's end");
  assert.equal(f.fadeMounted, false, "fade closed");
  assert.ok(resets(f) >= 1, "camera reset sent");
  Scenes2.controls(f.player, false);
});

test("the first fight's start step stops the bridge shot instead of freezing the player in it", async (t) => {
  const f = h.actor(t, { at: [2635, 7825, 0], stage: 50, attributes: {
    [`${Q}blood-hunt`]: { drawbridgeRepaired: true, nativeStage: 88 } } });
  recordCamera(f);
  fireLine(f, "blood-hunt-crossing-the-bridge", "We shouldn't waste any more time here.", "Vanescula Drakan");
  h.ticks(f, 3);
  assert.equal(blocked(f), true, "the bridge shot holds");
  h.PM.emitCustomEvent("npc-dialogue:action", { player: f.player, stepId: "sw9z49" });
  h.ticks(f, 3);
  assert.ok(f.player.getAttribute(`${Q}first-blood-area`), "the fight area exists");
  assert.equal(blocked(f), false, "the shot was stopped at the fight's start");
});

test("the First Blood escape unlocks pitch before the arc, then tilts with zero yaw", async (t) => {
  const f = h.actor(t, { at: [2718, 7852, 0], stage: 90 });
  recordCamera(f);
  recordFade(f);
  const shotsApi = h.PM.createApi("BloodMoonShotsEscapeTest");
  const Scenes2 = require("../plugins/quests/QuestScenes").createQuestScenes(shotsApi);
  const shots2 = require("../plugins/quests/bmr/Shots.TheBloodMoonRises")({ api: shotsApi, Scenes: Scenes2 });
  shots2.playBeat(f.player, "firstBloodEscape");
  h.ticks(f, 30);
  const unlockTrue = f.cameras.findIndex((c) => c[0] === "sendCameraUnlock" && c[1] === true);
  const arcIndex = f.cameras.findIndex((c) => c[0] === "sendCameraMoveArc");
  const rotateIndex = f.cameras.findIndex((c) => c[0] === "sendCameraRotateBy");
  assert.ok(unlockTrue >= 0, "the recorded pitch unlock is sent");
  assert.ok(arcIndex > unlockTrue, "the unlock precedes the First Blood arc");
  assert.ok(rotateIndex > arcIndex, "the tilt follows the arc");
  assert.deepEqual(f.cameras[rotateIndex].slice(1, 3), [-48, 0], "the tilt is -48 pitch with zero yaw");
  h.ticks(f, 50);
  assert.ok(f.cameras.some((c) => c[0] === "sendCameraUnlock" && c[1] === false), "the closing unlock is still sent");
});

test("the blood stockpile shot stops at the village cut: a fast reader ends with the party, unheld", async (t) => {
  // The stockpile shot runs 229 ticks of timed cuts whatever the talk does. At a
  // fast reading speed the talk's last line ("Then I'll just have to avoid him.")
  // lands the player with the party long before the shot ends, and the shot used
  // to drag them through the castle and leave them held at its end.
  for (const speed of [1, 3, 6, 8]) {
    const f = h.actor(t, { at: [2534, 7384, 0], stage: 40, attributes: {
      [`${Q}castle-refiner`]: { total: 53, destroyed: true },
      [`${Q}castle-throne-puzzle`]: { keyClaimed: true },
      [`${Q}castle-story`]: { stockpileDestroyed: true } } });
    fireLine(f, "escape-from-castle-drakan-destroying-the-blood-stockpile", "This must be it.", "Ivan Strom");
    h.ticks(f, 1);
    assert.equal(at(f), "2534,7378,0", `speed ${speed}: the shot staged the player in the stockpile`);
    // 32 talk steps to the village cut (XqVfhB), at this reading speed.
    h.ticks(f, 32 * speed);
    h.PM.emitCustomEvent("npc-dialogue:action", { player: f.player, stepId: "XqVfhB" });
    assert.equal(at(f), "2576,7838,0", `speed ${speed}: the cut lands in the ruined village`);
    assert.equal(blocked(f), false, `speed ${speed}: the shot released its hold at the cut`);
    // 17 steps to the last line, whose continuation lands the player with the party.
    h.ticks(f, 17 * speed);
    const last = { player: f.player, text: "Then I'll just have to avoid him.",
      step: { player: true },
      pages: [{ page: "The Blood Moon Rises", variants: ["escape-from-castle-drakan-destroying-the-blood-stockpile"] }] };
    h.PM.emitCustomEvent("npc-dialogue:line", last);
    last.after?.();
    assert.equal(at(f), "2633,7827,0", `speed ${speed}: the last line lands the player with the party`);
    h.ticks(f, 260);
    assert.equal(at(f), "2633,7827,0", `speed ${speed}: the shot does not move the player afterwards`);
    assert.equal(blocked(f), false, `speed ${speed}: not held after the talk`);
    assert.equal(h.stage(f), 45, `speed ${speed}: no later stage than the talk gives (ESCAPE)`);
  }
});

test("the First Blood escape shot stops when the forest begins: the player stays in the forest", async (t) => {
  // The escape shot's camp teleports (+41/+65) and its move-back to the arena fire
  // on the shot's own clock, after "Veliaf?" has already sent the player into their
  // own copy of the forest. Beginning the forest must stop the shot where it stands.
  for (const speed of [1, 25]) {
    const f = h.actor(t, { at: [2718, 7852, 0], stage: 50, attributes: {
      [`${Q}blood-hunt`]: { drawbridgeRepaired: true, cogHandedIn: true, nativeStage: 94, firstBloodDefeated: true } } });
    recordCamera(f);
    // The "Ivan?"/"Veliaf?" lines are still open, so the forest waits for them
    // (prepare's poll path) instead of beginning at once.
    f.player.getDialogueManager = () => ({ isActive: () => true });
    h.PM.emitCustomEvent("npc-dialogue:action", { player: f.player, stepId: "OD8Uux" });
    h.ticks(f, speed); // "Ivan?"
    h.ticks(f, speed); // "Veliaf?"
    fireLine(f, "blood-hunt-after-dealing-enough-damage-to-lowerniel", "Veliaf?");
    delete f.player.getDialogueManager;
    const camp = at(f);
    assert.ok(!["2718,7852,0", "2960,7814,0", "2960,7820,0"].includes(camp),
      `speed ${speed}: the forest copy began (the player is in the instance, at ${camp})`);
    h.ticks(f, 120);
    assert.equal(at(f), camp, `speed ${speed}: still where the forest put them, not dragged back to the arena`);
    assert.equal(blocked(f), false, `speed ${speed}: controls given back`);
    assert.equal(h.stage(f), 50, `speed ${speed}: still Blood Hunt (94->98 is the ambush's own step)`);
  }
});
