// node --test tests/akd-cutscenes.test.cjs   (after yarn build)
// A Kingdom Divided's dialogue cutscenes against the rsprox.com rev 243 recordings: 832babad1e2b4c2d95c87d16d32050e7
// (Kingstown, ticks 2041-2178) and 9405d6837b8244138374f753124a1f84 (Fullore heading back into the castle 4485-4494,
// the Disciples of Yama's sleep 13740-13772). Each way out must give back the camera, the controls and the screen.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "a_kingdom_divided";
const STATUS = 542, MINIMAP = 6719, BUSY = 12393, FADE = 174;
const CASTLE = [1612, 3670, 0], FULLORE_CASTLE = 11117;
const OUTSIDE = [1608, 3656, 0], FULLORE_OUTSIDE = 11120;
const SHACK = [1285, 3762, 0], CRATES = [42456, [1281, 3763]];
const CHASM = [1435, 3671, 0], DISCIPLE = 7669, NULLIFIER = 25815;

before(() => h.setup([[1612, 3669], [1668, 3673], [1281, 3763], [1186, 10264], [1435, 3671], [1449, 3630]], { definitions: true }));
after(h.teardown);

function actor(t, stage, at, { items = [], attributes = {} } = {}) {
  const f = h.actor(t, { stage, at, items, attributes });
  const sender = f.player.getPacketSender();
  f.camera = [];
  for (const name of ["sendCameraMoveTo", "sendCameraReset"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => {
      f.camera.push({ tick: f.tick, name, args });
      return original(...args);
    };
  }
  return f;
}
const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const varbit = (f, id) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === id).at(-1)?.args[1];
const blocked = (f) => f.player.getMovementQueue().isMovementBlocked();
const overlay = (f) => f.player.getPacketSender().subInterfaceTargets.has(FADE);

/** Everything a scene holds is given back. */
function released(f, message = "everything the scene held is given back") {
  assert.equal(blocked(f), false, message);
  assert.deepEqual([varbit(f, STATUS), varbit(f, MINIMAP), varbit(f, BUSY)], [0, 0, 0], message);
  assert.equal(overlay(f), false, message);
  assert.equal(f.camera.at(-1)?.name, "sendCameraReset", message);
}

async function continueUntil(f, done, limit = 60) {
  for (let i = 0; i < limit && !done(); i++) {
    if (h.shown(f) && h.shown(f).who !== "menu") await h.continueLine(f);
    else h.tick(f);
  }
  assert.ok(done(), JSON.stringify(f.said.slice(-3)));
}

/** "Let's get going." up to Tomas Lawry's first line, in Kingstown. */
async function toKingstown(t) {
  const f = actor(t, 1, CASTLE);
  await h.talk(f, h.spawn(f, FULLORE_CASTLE, [1612, 3669, 0]));
  await continueUntil(f, () => h.shown(f)?.who === "menu");
  await h.choose(f, "Let's get going.");
  await continueUntil(f, () => h.stage(f) === 10);
  assert.ok(blocked(f));
  assert.deepEqual([varbit(f, STATUS), varbit(f, BUSY)], [1, 1]);
  assert.ok(overlay(f));
  h.ticks(f, 2);
  assert.deepEqual(at(f), [1668, 3673, 0]);
  assert.deepEqual(f.camera.find((c) => c.name === "sendCameraMoveTo")?.args.slice(0, 3), [1683, 3672, 470]);
  await continueUntil(f, () => h.shown(f)?.text === "Commander Fullore! How wonderful to see you.");
  return f;
}

test("Kingstown: the scene carries the player to the house and gives everything back at its end", async (t) => {
  const f = await toKingstown(t);
  await continueUntil(f, () => /^Have a look around the house/.test(h.shown(f)?.text ?? ""));
  assert.equal(h.stage(f), 10);
  h.ticks(f, 2);
  assert.deepEqual(at(f), [1677, 3674, 0]);
  h.ticks(f, 4);
  released(f);
  assert.equal(h.stage(f), 10);
});

test("Kingstown: Escape and a world click are held, and a logout saves the player at the house", async (t) => {
  const f = await toKingstown(t);
  const line = h.shown(f);
  await h.dispatch(f, { type: "interface_close" });
  await h.dispatch(f, { type: "move", worldX: 1660, worldY: 3673, modifierFlags: 0, run: false });
  h.ticks(f, 3);
  assert.deepEqual(h.shown(f), line);
  assert.deepEqual(at(f), [1668, 3673, 0]);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(at(f), [1677, 3674, 0]);
  assert.equal(blocked(f), false);
  assert.equal(f.camera.at(-1)?.name, "sendCameraReset");
  assert.equal(varbit(f, STATUS), 0);
});

test("Fullore heads back into the castle: dark under a held box, the stage moves on once, and its continue clears it", async (t) => {
  const f = actor(t, 24, OUTSIDE);
  await h.talk(f, h.spawn(f, FULLORE_OUTSIDE, [1608, 3655, 0]));
  const before = [];
  for (let i = 0; i < 60 && h.stage(f) === 24 && h.shown(f); i++) {
    before.push(h.shown(f).text);
    await h.continueLine(f);
  }
  assert.ok(before.some((text) => text.startsWith("Rose. If she's still alive")), "no earlier line moves the stage");
  assert.equal(before.at(-1), "I really need to go. Speak to Martin, and good luck.");
  assert.equal(h.stage(f), 25);
  assert.ok(overlay(f));
  assert.ok(blocked(f));
  assert.equal(varbit(f, BUSY), 1);
  for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
  assert.equal(h.shown(f)?.text, "Commander Fullore heads back into the castle.");
  await h.continueLine(f);
  h.tick(f);
  released(f);
  assert.equal(h.stage(f), 25);
});

test("the basement: the player walks in under the scene's hold, and a world click puts them back in the shack", async (t) => {
  const f = actor(t, 78, SHACK);
  await h.clickObject(f, ...CRATES);
  await h.choose(f, "Climb through it.");
  assert.equal(h.stage(f), 82);
  h.ticks(f, 2);
  assert.deepEqual(at(f), [1182, 10264, 0]);
  for (let i = 0; i < 10 && at(f)[0] !== 1185; i++) h.tick(f);
  assert.deepEqual(at(f), [1185, 10264, 0]);
  h.ticks(f, 2);
  assert.ok(blocked(f), "held again once there");
  await h.dispatch(f, { type: "move", worldX: 1190, worldY: 10264, modifierFlags: 0, run: false });
  h.ticks(f, 6);
  assert.deepEqual(at(f), [1280, 3764, 0]);
  assert.equal(h.shown(f), null);
  released(f);
});

test("the Disciples of Yama: the fade, the forest and the nullifier gone as recorded, then everything back", async (t) => {
  const f = actor(t, 122, CHASM, { items: [NULLIFIER] });
  await h.talk(f, h.spawn(f, DISCIPLE, [1436, 3671, 0]));
  await continueUntil(f, () => h.shown(f)?.text === "You suddenly find yourself feeling very tired.");
  await continueUntil(f, () => h.shown(f)?.text === "You feel your eyes closing...");
  await h.continueLine(f);
  assert.ok(overlay(f));
  assert.equal(varbit(f, STATUS), 1);
  assert.equal(f.player.getInventory().getAmount(NULLIFIER), 1);
  h.ticks(f, 4);
  assert.deepEqual(at(f), [1449, 3630, 0]);
  assert.equal(f.player.getInventory().getAmount(NULLIFIER), 0);
  for (let i = 0; i < 4 && !h.shown(f); i++) h.tick(f);
  assert.equal(h.shown(f)?.text, "You wake up in the forest.");
  await continueUntil(f, () => !h.shown(f));
  h.ticks(f, 3);
  released(f);
  assert.deepEqual(at(f), [1449, 3630, 0]);
  // Live logs the box once as a mesbox line (9405d683 tick 13763), not as the old summary game message.
  assert.deepEqual(f.messages.filter((m) => /wake up/.test(m.text)).map(({ type, text }) => [type, text]),
    [[h.core.ChatType.MESBOX, "You wake up in the forest."]]);
});

const KANDUR_ACCORD = "quest.a_kingdom_divided.kandur-accord";
const ACCORD = 138, ARREST = 146, CORONATION = 148;

/** Lord Hosidius has signed: Commander Fullore's "Ready to pay the Council a visit?" up to its menu. */
async function toCouncilChoice(f) {
  await h.talk(f, h.spawn(f, FULLORE_CASTLE, [1612, 3669, 0]));
  await continueUntil(f, () => h.shown(f)?.who === "menu");
  assert.equal(h.shown(f).text, "Let's do this.|I need to do something first.");
}

test("the Council's arrest: the stage goes on inside the scene, Escape cannot cut it short, and all is given back", async (t) => {
  const f = actor(t, ACCORD, CASTLE, { attributes: { [KANDUR_ACCORD]: 1 } });
  await toCouncilChoice(f);
  await h.choose(f, "Let's do this.");
  await continueUntil(f, () => h.shown(f)?.text === "Hold the line! Under no circumstances can this castle be breached!");
  assert.equal(h.stage(f), ACCORD, "not before the leaders arrive (1V4vkQ)");
  await continueUntil(f, () => h.shown(f)?.text === "Stand down, Captain Rachelle. This situation is now under my command.");
  assert.equal(h.stage(f), ARREST);
  assert.deepEqual(f.camera.filter((c) => c.name === "sendCameraMoveTo").at(-1)?.args.slice(0, 3), [1639, 3684, 460], "the leaders-arrive shot (1V4vkQ)");
  assert.deepEqual(at(f), [1634, 3692, 0]);
  const line = h.shown(f);
  await h.dispatch(f, { type: "interface_close" });
  await h.dispatch(f, { type: "move", worldX: 1640, worldY: 3692, modifierFlags: 0, run: false });
  h.ticks(f, 3);
  assert.deepEqual(h.shown(f), line, "Escape and a world click change nothing while the scene holds them");
  // The scene's beats hold the talk with an empty chat, so the end is the stage and the chat together.
  await continueUntil(f, () => h.stage(f) === CORONATION && !h.shown(f), 200);
  h.ticks(f, 6);
  released(f);
  assert.equal(h.stage(f), CORONATION);
  assert.deepEqual(at(f), CASTLE);
});

test("the Council's arrest: the stage goes on with its step even when the scene has already ended", async (t) => {
  const f = actor(t, ACCORD, CASTLE, { attributes: { [KANDUR_ACCORD]: 1 } });
  await toCouncilChoice(f);
  await h.choose(f, "Let's do this.");
  await continueUntil(f, () => h.shown(f)?.text === "Hold the line! Under no circumstances can this castle be breached!");
  // A death ends the scene (its holdSceneClicks hook); the conversation is left to play on without it.
  h.PM.emitCustomEvent("player:died", { player: f.player });
  h.tick(f);
  released(f, "the scene's end gives everything back");
  await continueUntil(f, () => h.shown(f)?.text === "Stand down, Captain Rachelle. This situation is now under my command.");
  assert.equal(h.stage(f), ARREST, "1V4vkQ moves the stage on without its scene");
  await continueUntil(f, () => !h.shown(f), 120);
  assert.equal(h.stage(f), CORONATION);
});

test("Councillor Andrews at stage 24: an ordinary talk, with no scene (the meeting follows the Judge's death)", async (t) => {
  // 11152 is the Andrews who stands in the castle at this stage (zeah_head_councillor_vis); 10926 is the cutscene's, with no Talk-to.
  const f = actor(t, 24, CASTLE);
  await h.talk(f, h.spawn(f, 11152, [1612, 3669, 0]));
  assert.equal(h.shown(f)?.text, "Hi there.", "his own talk");
  assert.equal(blocked(f), false, "free to move");
  assert.equal(overlay(f), false, "no fade");
  assert.equal(f.camera.some((c) => c.name === "sendCameraMoveTo"), false, "no camera shot");
  await continueUntil(f, () => h.shown(f)?.who === "menu");
  await h.dispatch(f, { type: "interface_close" });
  h.ticks(f, 4);
  assert.equal(h.shown(f), null, "Escape closes it");
  assert.deepEqual(at(f), CASTLE, "left where they stood");
  assert.equal(h.stage(f), 24);
});

// 9405d683: the stage is 22 as the meeting with Councillor Andrews starts (tick 4181) and 24 only as it ends (4298).
// At 22 Fullore is the castle's (11117; the cache shows the one south of the castle only from 24), and the journal sends the
// player to her there.
test("the meeting with Councillor Andrews: a logout part-way keeps stage 22, and talking to Fullore plays it again to 24", async (t) => {
  const cut = actor(t, 22, CASTLE);
  const journal = (f) => h.quest().buildJournal(f.player, h.quest()).join(" ").replace(/<[^>]*>/g, "");
  assert.match(journal(cut), /I should speak to Commander Fullore in Kourend Castle\./);
  await h.talk(cut, h.spawn(cut, FULLORE_CASTLE, [1612, 3669, 0]));
  for (let i = 0; i < 20 && !/^Here he is, the hero of the hour\./.test(h.shown(cut)?.text ?? ""); i++) h.tick(cut);
  assert.match(h.shown(cut)?.text ?? "", /^Here he is, the hero of the hour\./, "the meeting plays");
  assert.equal(h.stage(cut), 22, "not before its end");
  h.PM.emitPlayerLogout({ player: cut.player, username: cut.player.getUsername() });
  h.tick(cut);
  assert.equal(h.stage(cut), 22, "a logout part-way does not count it as seen");

  const again = actor(t, 22, CASTLE);
  await h.talk(again, h.spawn(again, FULLORE_CASTLE, [1612, 3669, 0]));
  for (let i = 0; i < 20 && !h.shown(again)?.text?.startsWith("Here he is"); i++) h.tick(again);
  await continueUntil(again, () => h.shown(again)?.text === "*whispers* Meet me just south of the castle.", 120);
  assert.equal(h.stage(again), 22, "still 22 on the last line");
  await h.continueLine(again);
  h.ticks(again, 10); // two quiet ticks end it, then the fade out, the move and the fade-in's overlay
  assert.equal(h.stage(again), 24, "24 as the meeting ends");
  assert.deepEqual(at(again), [1615, 3669, 0], "left beside Andrews' spot (tick 4300)");
  released(again);
  assert.match(journal(again), /I should find Commander Fullore outside Kourend Castle\./, "at 24 she waits outside");
});
