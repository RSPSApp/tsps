// Run after `yarn build`: node --test tests/blood-moon-module-cutscenes.test.cjs
//
// The Blood Moon Rises: the four route cutscenes staged by bmr/RouteScenes from the RSProx
// captures (p1 ticks 3366-3445 portal arrival 66->72; p2 ticks 835-1027 forest ambush and
// reveal 94->98; p2 ticks 1902-2095 bridge lineup and incineration 114->116; p2 ticks
// 2296-2451 bridge fall-back 116->120). Real quest plugin through the shared capture harness:
// real transcripts, real step dispatch, real tasks; camera packets recorded off the sender.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

const Q = "quest.the_blood_moon_rises.";
const PREPARED = { introStarted: true, introComplete: true, gatherStarted: true, stewFed: true, safalaanAnswered: true,
  preparationsDiscussed: true, flail: true, stakes: true, stakesConversationComplete: true, veliafFirstTalkComplete: true,
  vanesculaTalkComplete: true, veliafFollowupComplete: true, sugadintiReady: true, ivanSareiIntroComplete: true };

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[3161, 7710], [2324, 7371], [2991, 7828], [2975, 7713], [3168, 7860], [2975, 7687]], { definitions: true });
});
after(() => h.teardown());

function recordCams(f) {
  f.cams = [];
  const sender = f.player.getPacketSender();
  for (const kind of ["sendCameraMoveTo", "sendCameraLookAt", "sendCameraMoveArc", "sendCameraRotateBy",
    "sendCameraRotateToCoordinate", "sendCameraReset", "sendCameraShake", "sendCameraUnlock", "sendCameraSkybox", "sendObject"]) {
    const real = sender[kind]?.bind(sender);
    if (!real) continue;
    sender[kind] = (...args) => { f.cams.push([kind, ...args.map((a) => a && typeof a === "object" && typeof a.getId === "function" ? { id: a.getId() } : a)]); return real(...args); };
  }
  return f;
}
function hero(t, options) {
  const f = recordCams(h.actor(t, options));
  f.player.getSkillManager().setMaxLevels(h.core.Skill.HITPOINTS, 99);
  f.player.setHitpoints(99);
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  turn(f, 2);
  return f;
}
const mine = (f) => [...h.core.World.getNpcs()].filter((n) => n?.isRegistered?.() && n.getOwner?.() === f.player);
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()].join(); };
const text = (f) => h.shown(f)?.text ?? null;
function turn(f, count = 1) {
  const { TaskManager } = h.core;
  for (let i = 0; i < count; i++) {
    TaskManager.process();
    for (const npc of mine(f)) AreaManager.process(npc);
    h.PM.emitPlayerProcess({ player: f.player });
    const process = TaskManager.process;
    TaskManager.process = () => {};
    try { h.tick(f); } finally { TaskManager.process = process; }
    f.player.setNeedsPlacement(false);
  }
}
const until = (f, done, limit = 200) => { for (let i = 0; i < limit && !done(); i++) turn(f); assert.ok(done(), `not reached; at ${at(f)}, "${text(f)}", said: ${JSON.stringify(f.said.slice(-3))}`); };
const camCall = (f, kind, ...prefix) => f.cams.find((c) => c[0] === kind && prefix.every((v, i) => c[i + 1] === v));
const held = (f) => f.player.getMovementQueue().isMovementBlocked();
const ACKNOWLEDGE = (959 << 16) | 1; // warning_interface:pausebutton_1, the "Vampyrium awaits..." warning Books.TheBloodMoonRises puts in front of "Use the portal?"
/** Continues the portal talk to its question, acknowledging the warning if it stands there, then answers Yes. */
async function answerPortalQuestion(f) {
  for (let i = 0; i < 120 && h.shown(f)?.who !== "menu"; i++) {
    if (f.player.getInterfaceId?.() === 959) {
      await f.connection.dispatch([{ type: "dialogue_continue", widgetId: ACKNOWLEDGE, childIndex: -1 }]);
      turn(f, 1);
    } else if (text(f)) await h.continueLine(f);
    else turn(f);
  }
  await h.choose(f, "Yes.");
}

test("portal arrival (66->72): swirl, Ivan and Veliaf land, venators run them down, camera released at 2341,7372", async (t) => {
  const f = hero(t, { at: [3162, 7710, 0], stage: 40, attributes: {
    [`${Q}slepe-story`]: { refineryComplete: true },
    [`${Q}castle-native-stage`]: 70,
  } });
  const portal = new h.core.GameObject(61216, new h.core.Location(3161, 7710, 0), 10, 0, null);
  assert.equal(h.PM.emitObjectInteraction({ player: f.player, object: portal, objectId: 61216, location: { x: 3161, y: 7710, z: 0 }, clickType: 1, option: "Enter", handled: false }), true, "the portal transcript opens");
  await answerPortalQuestion(f);
  for (let i = 0, idle = 0; i < 300 && idle < 4; i++) {
    const line = h.shown(f);
    if (!line?.text || line.who === "menu") { idle++; turn(f); continue; }
    idle = 0;
    await h.continueLine(f);
  }
  turn(f, 60);
  assert.ok(camCall(f, "sendCameraMoveTo", 2331, 7365, 230), `arrival shot (p1 tick 3376): ${JSON.stringify(f.cams.slice(0, 6))}`);
  assert.ok(camCall(f, "sendCameraLookAt", 2324, 7373, 120), "arrival look-at");
  assert.ok(camCall(f, "sendCameraRotateToCoordinate", 2312, 7366, 40, 120), "venator rotate (p1 tick 3421)");
  assert.ok(camCall(f, "sendCameraMoveArc", 2330, 7368, 2329, 7369, 320, 120), "chase arc (p1 tick 3436)");
  assert.equal(at(f), "2341,7372,0", "the scene ends on the dining-room tile");
  assert.equal(held(f), false, "controls given back");
  assert.ok(f.cams.some((c) => c[0] === "sendCameraReset"), "camera reset sent");
  assert.deepEqual(mine(f).filter((n) => [15858, 15881, 15883, 16219, 16222].includes(n.getId())), [], "cutscene actors removed");
});

test("forest ambush (94->98): Lowerniel crawls in, the dodge arc plays, logout mid-scene releases everything", async (t) => {
  const f = hero(t, { at: [2991, 7828, 0], stage: 50, attributes: { [`${Q}first-blood-defeated`]: true,
    [`${Q}blood-hunt`]: { drawbridgeRepaired: true, cogHandedIn: true, nativeStage: 96, firstBloodThresholdReached: true, firstBloodDefeated: true } } });
  until(f, () => text(f)?.startsWith("I must confess human"));
  assert.ok(camCall(f, "sendCameraMoveTo", 2996, 7818, 400), `ambush shot (p2 tick 836): ${JSON.stringify(f.cams.slice(0, 6))}`);
  until(f, () => camCall(f, "sendCameraMoveArc", 2996, 7823, 2992, 7827, 360, 300));
  assert.ok(camCall(f, "sendCameraMoveArc", 2996, 7823, 2992, 7827, 360, 300), "opening arc (p2 tick 841)");
  assert.ok(mine(f).some((n) => n.getId() === 15932), "Lowerniel nospear on the ground");
  for (let i = 0; i < 200 && !f.said.some((s) => s.text.includes("Come with me")); i++) {
    if (text(f)) await h.continueLine(f); else turn(f);
  }
  assert.ok(f.said.some((s) => s.text.includes("Come with me")), "Efaritay's rescue line (p2 tick ~905)");
  assert.ok(camCall(f, "sendCameraMoveArc", 2995, 7822, 2992, 7817, 500, 240), "dodge arc (p2 tick 895)");
  assert.equal(held(f), true, "held in the cutscene");
  // Interrupted path: logout mid-scene.
  const cut = f.cams.length;
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(mine(f).filter((n) => [15932, 15933, 16065, 16069, 16079].includes(n.getId())), [], "scene actors removed on logout");
  assert.ok(f.cams.slice(cut).some((c) => c[0] === "sendCameraReset"), "camera released on logout");
  assert.equal(held(f), false, "movement given back on logout");
});

test("forest ambush played out: reveal teleport and pan replace the ambush camera", async (t) => {
  const f = hero(t, { at: [2991, 7828, 0], stage: 50, attributes: { [`${Q}first-blood-defeated`]: true,
    [`${Q}blood-hunt`]: { drawbridgeRepaired: true, cogHandedIn: true, nativeStage: 96, firstBloodThresholdReached: true, firstBloodDefeated: true } } });
  for (let i = 0; i < 400 && h.stage(f) !== 60; i++) {
    if (text(f)) await h.continueLine(f); else turn(f);
  }
  assert.equal(h.stage(f), 60, "preparations reached");
  until(f, () => at(f) === "2975,7713,0" || f.cams.some((c) => c[0] === "sendCameraMoveTo" && c[1] === 2970 && c[2] === 7698), 60);
  assert.ok(camCall(f, "sendCameraMoveTo", 2970, 7698, 1230), "reveal shot (p2 tick 960)");
  for (let i = 0; i < 200 && !f.said.some((s) => s.text.includes("properly meet")); i++) {
    if (text(f)) await h.continueLine(f); else turn(f);
  }
  assert.ok(camCall(f, "sendCameraMoveArc", 2971, 7720, 2975, 7725, 860, 570), "hideout pan (p2 tick 1023)");
});

test("bridge fall-back (116->120): barrier shots, hall cutaway, rubble shakes, then release", async (t) => {
  const f = hero(t, { at: [3168, 7855, 1], stage: 70, items: [h.core.ItemIdentifiers.HALLOWED_FLAIL, h.core.ItemIdentifiers.BLISTERWOOD_STAKE], attributes: {
    [`${Q}preparations`]: PREPARED, [`${Q}preparations-complete`]: true,
    [`${Q}siege-defence`]: { phase: "fall-back", integrity: 0, qualified: true } } });
  until(f, () => text(f)?.startsWith("It's no use!"));
  assert.ok(camCall(f, "sendCameraMoveTo", 2969, 7678, 550), `fall-back shot (p2 tick 2297): ${JSON.stringify(f.cams.slice(0, 6))}`);
  for (let i = 0; i < 300 && !f.said.some((s) => s.text.includes("not the day you die")); i++) {
    if (text(f)) await h.continueLine(f); else turn(f);
  }
  assert.ok(camCall(f, "sendCameraMoveTo", 2968, 7695, 1290), "barrier shot (p2 tick 2307)");
  for (let i = 0; i < 300 && text(f); i++) { await h.continueLine(f); turn(f, 6); }
  turn(f, 120);
  assert.ok(camCall(f, "sendCameraMoveTo", 3160, 7850, 320), "hall cutaway (p2 tick 2325)");
  assert.ok(camCall(f, "sendCameraMoveArc", 3167, 7851, 3168, 7853, 320, 300), "hall arc (p2 tick 2330)");
  assert.ok(f.cams.some((c) => c[0] === "sendCameraShake" && c[2] === 2), "rubble shakes (p2 tick 2354)");
  assert.equal(held(f), false, "controls given back");
  assert.ok(f.cams.some((c) => c[0] === "sendCameraReset"), "camera reset sent");
});

test("bridge lineup (114->116): aranei draw, Lowerniel incinerates them, siege start is handed back", async (t) => {
  const f = hero(t, { at: [3167, 7860, 1], stage: 60, items: [h.core.ItemIdentifiers.HALLOWED_FLAIL, h.core.ItemIdentifiers.BLISTERWOOD_STAKE], attributes: {
    [`${Q}preparations`]: PREPARED, [`${Q}preparations-complete`]: true } });
  const doors = new h.core.GameObject(h.core.ObjectIdentifiers.DOORS_46, new h.core.Location(3167, 7860, 1), 10, 0, null);
  assert.equal(h.PM.emitObjectInteraction({ player: f.player, object: doors, objectId: h.core.ObjectIdentifiers.DOORS_46, location: { x: 3167, y: 7860, z: 1 },
    definition: h.core.ObjectDefinition.forId(h.core.ObjectIdentifiers.DOORS_46), clickType: 1, option: "Enter", handled: false }), true, "the going-outside talk opens");
  for (let i = 0; i < 400 && !mine(f).some((n) => n.getId() === 15932); i++) {
    if (text(f)) await h.continueLine(f); else turn(f);
  }
  assert.ok(mine(f).filter((n) => n.getId() >= 16064 && n.getId() <= 16081).length >= 30, "the aranei lineup is drawn up");
  assert.ok(camCall(f, "sendCameraMoveTo", 2963, 7692, 1000), "lineup shot (p2 tick 1903)");
  assert.ok(camCall(f, "sendCameraMoveArc", 2963, 7703, 2964, 7709, -300, 600), "lineup arc (p2 tick 1904)");
  for (let i = 0; i < 400 && h.stage(f) !== 70; i++) {
    if (text(f)) await h.continueLine(f); else turn(f);
  }
  turn(f, 220);
  assert.equal(h.stage(f), 70, "the siege start runs after the incineration");
  assert.equal(held(f), false, "controls given back");
  assert.deepEqual(mine(f).filter((n) => n.getId() === 15932 || n.getId() === 15933), [], "Lowerniel's cutscene body removed");
});

const escapeTalk = async (f) => { await f.connection.dispatch([{ type: "interface_close" }]); turn(f, 2); };
const portalHero = (t) => hero(t, { at: [3162, 7710, 0], stage: 40, attributes: {
  [`${Q}slepe-story`]: { refineryComplete: true }, [`${Q}castle-native-stage`]: 70 } });
async function openPortal(f) {
  const portal = new h.core.GameObject(61216, new h.core.Location(3161, 7710, 0), 10, 0, null);
  assert.equal(h.PM.emitObjectInteraction({ player: f.player, object: portal, objectId: 61216, location: { x: 3161, y: 7710, z: 0 }, clickType: 1, option: "Enter", handled: false }), true, "the portal transcript opens");
  await answerPortalQuestion(f);
}
const doorsHero = (t) => hero(t, { at: [3167, 7860, 1], stage: 60, items: [h.core.ItemIdentifiers.HALLOWED_FLAIL, h.core.ItemIdentifiers.BLISTERWOOD_STAKE], attributes: {
  [`${Q}preparations`]: PREPARED, [`${Q}preparations-complete`]: true } });
async function openDoors(f) {
  const doors = new h.core.GameObject(h.core.ObjectIdentifiers.DOORS_46, new h.core.Location(3167, 7860, 1), 10, 0, null);
  assert.equal(h.PM.emitObjectInteraction({ player: f.player, object: doors, objectId: h.core.ObjectIdentifiers.DOORS_46, location: { x: 3167, y: 7860, z: 1 },
    definition: h.core.ObjectDefinition.forId(h.core.ObjectIdentifiers.DOORS_46), clickType: 1, option: "Enter", handled: false }), true, "the going-outside talk opens");
}

test("portal arrival: the scripted walk happens while held, Escape before the growl ends the scene, the portal loc is the owner's", async (t) => {
  const f = portalHero(t);
  await openPortal(f);
  for (let i = 0; i < 200 && at(f) !== "2327,7371,0"; i++) { if (text(f)) await h.continueLine(f); else turn(f); }
  assert.equal(at(f), "2327,7371,0", "the tick-14 walk east happened under the hold");
  assert.equal(held(f), true, "still held mid-scene");
  const owned = h.core.MapObjects.ownerObjectsOf(f.player);
  assert.ok(owned.some((o) => o.getId() === 61222), "the cutscene portal is an owner object");
  assert.ok(!h.core.World.getObjects().some((o) => o.getId() === 61222), "and not a world object for everyone");
  await escapeTalk(f);
  turn(f, 30);
  assert.equal(held(f), false, "Escape before the growl released the player");
  assert.deepEqual(mine(f).filter((n) => [15858, 15881, 15883].includes(n.getId())), [], "scene actors removed");
  assert.ok(!h.core.MapObjects.ownerObjectsOf(f.player).some((o) => o.getId() === 61222), "the cutscene portal is gone");
  assert.ok(f.cams.some((c) => c[0] === "sendObject" && c[1]?.id === 61221), "the map return portal was re-sent to the owner");
  const before = at(f);
  await h.dispatch(f, { type: "move", worldX: f.player.getLocation().getX() + 2, worldY: f.player.getLocation().getY(), modifierFlags: 0, run: false });
  turn(f, 12);
  assert.notEqual(at(f), before, "the player can walk again");
});

test("forest ambush walks the player off the spawn row while held", async (t) => {
  const f = hero(t, { at: [2991, 7828, 0], stage: 50, attributes: { [`${Q}first-blood-defeated`]: true,
    [`${Q}blood-hunt`]: { drawbridgeRepaired: true, cogHandedIn: true, nativeStage: 96, firstBloodThresholdReached: true, firstBloodDefeated: true } } });
  until(f, () => text(f)?.startsWith("I must confess human"));
  until(f, () => at(f) === "2991,7822,0", 60);
  assert.equal(held(f), true, "held, but walked south as captured");
});

test("going outside: Escape after the Veliaf cut ends the scene", async (t) => {
  const f = doorsHero(t);
  await openDoors(f);
  for (let i = 0; i < 300 && !camCall(f, "sendCameraMoveTo", 3168, 7836, 250); i++) {
    if (text(f)) await h.continueLine(f); else turn(f);
  }
  assert.ok(camCall(f, "sendCameraMoveTo", 3168, 7836, 250), "the Veliaf cut played (uGa_sw)");
  assert.equal(held(f), true, "held in the outside scene");
  await escapeTalk(f);
  turn(f, 40);
  assert.equal(held(f), false, "Escape ended the outside scene");
});

test("bridge fall-back: Escape after the barrier falls releases the player in the hall", async (t) => {
  const f = hero(t, { at: [3168, 7855, 1], stage: 70, items: [h.core.ItemIdentifiers.HALLOWED_FLAIL, h.core.ItemIdentifiers.BLISTERWOOD_STAKE], attributes: {
    [`${Q}preparations`]: PREPARED, [`${Q}preparations-complete`]: true,
    [`${Q}siege-defence`]: { phase: "fall-back", integrity: 0, qualified: true } } });
  until(f, () => text(f)?.startsWith("It's no use!"));
  for (let i = 0; i < 300 && !f.said.some((s) => s.text.includes("not the day you die")); i++) {
    if (text(f)) await h.continueLine(f); else turn(f);
  }
  assert.ok(f.said.some((s) => s.text.includes("not the day you die")), "the barrier has fallen (vqg4qO)");
  assert.equal(held(f), true, "held in the fall-back scene");
  await escapeTalk(f);
  turn(f, 60);
  assert.equal(held(f), false, "Escape after the barrier released the player");
  assert.equal(at(f), "3168,7855,1", "still in the hall");
});

test("bridge lineup teleports the player to the bridge as captured", async (t) => {
  const f = doorsHero(t);
  await openDoors(f);
  for (let i = 0; i < 400 && !mine(f).some((n) => n.getId() === 15932); i++) {
    if (text(f)) await h.continueLine(f); else turn(f);
  }
  assert.ok(mine(f).some((n) => n.getId() === 15932), "the lineup scene is playing");
  assert.equal(at(f), "2975,7680,0", "p2 ticks 1902-1903 put the player on the bridge");
  const pl = f.player.getLocation();
  assert.ok(mine(f).filter((n) => n.getId() >= 16064 && n.getId() <= 16081)
    .some((n) => Math.abs(n.getLocation().getX() - pl.getX()) <= 16 && Math.abs(n.getLocation().getY() - pl.getY()) <= 16),
    "lineup actors are in the player's own area");
});
