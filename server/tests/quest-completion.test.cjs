// Run after `yarn build`: node --test tests/quest-completion.test.cjs
// A quest's ending as live plays it (docs/quest-completion.md), every plugin loaded and every click a client's: the box that
// asks to rate the quest beside its scroll, and what the ending cures, refills and silences. Names and rows are recorded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const HOME = [3222, 3218];
const SCROLL = 153;
const BANK = 12;
const RATING = 983;
const SCROLL_CLOSE = 16;
const BOX_CLOSE = 14;
const DONT_ASK = 11;
const RATE_NONE = 5;
const ROW_VARP = 6239;
const OFF_VARBIT = 16774;
const DISEASE_VARP = 456;
const SILENCE = 147;
const SCENE_SONG = 98;
const NO_FADES = { fadeOutDelay: 0, fadeOutSpeed: 0, fadeInDelay: 0, fadeInSpeed: 0 };
let core, api;
before(async () => { ({ core, api } = await World.start([HOME])); });
after(() => World.stop());

const chatbox = (it) => it.getPacketSender().getChatboxGroupId();
const isUp = (it) => [it.getInterfaceId() === SCROLL, chatbox(it) === RATING];

/** Completes a quest with an empty chatbox, as after its last line, and gives what the box was sent. */
function finish(it, name, options) {
  const quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.name === name);
  assert.ok(quest, name);
  const sent = { title: null, row: null };
  const sender = it.getPacketSender();
  const { sendString, sendConfig } = sender;
  sender.sendString = function (text, uid) { if (uid === ((RATING << 16) | 2)) sent.title = text; return sendString.call(this, text, uid); };
  sender.sendConfig = function (id, value) { if (id === ROW_VARP) sent.row = value; return sendConfig.call(this, id, value); };
  try {
    assert.equal(quest.complete(it, options), true);
  } finally {
    Object.assign(sender, { sendString, sendConfig });
  }
  return sent;
}

/** A player whose scroll closings are counted as the quests that wait for them hear it. */
function reader(t) {
  const it = World.player(t, HOME);
  it.getSession().setPlayer(it); // as login does
  it.closed = [];
  api.onCustomEvent("quest:completed-scroll-closed", ({ player, key }) => { if (player === it) it.closed.push(key); });
  World.tick(1);
  return it;
}

test("the box opens with the scroll, named and numbered as recorded", async (t) => {
  const it = reader(t);
  for (const [name, row] of [
    ["Client of Kourend", 13], ["The Ascent of Arceuus", 3], ["Animal Magnetism", 0], ["Enlightened Journey", 42],
    ["The Golem", 65], ["Merlin's Crystal", 93], ["Waterfall Quest", 158], ["The Garden of Death", 180], ["At First Light", 3513],
    ["Daddy's Home", 17229],
  ]) {
    assert.deepEqual(finish(it, name), { title: name, row }, name);
    assert.deepEqual(isUp(it), [true, true], name);
    await World.click(it, SCROLL, SCROLL_CLOSE, 65535);
    World.tick(1);
    assert.deepEqual(isUp(it), [false, false], `${name}: the scroll's button closes both`);
  }
});

test("the box's own button closes both, and the quest hears it", async (t) => {
  const it = reader(t);
  finish(it, "The Golem");
  const { key } = QuestRuntime.getRegisteredQuests().find((entry) => entry.name === "The Golem");
  await World.click(it, RATING, BOX_CLOSE, 65535);
  World.tick(1);
  assert.deepEqual(isUp(it), [false, false]);
  assert.deepEqual(it.closed, [key]);
});

test("the box's buttons are heard after the client's IF_CLOSE, which the official one sends first", async (t) => {
  const it = reader(t);
  const quests = ["The Golem", "Waterfall Quest", "Client of Kourend", "Merlin's Crystal"];
  for (const [index, name] of quests.entries()) {
    finish(it, name);
    await World.send(it, { type: "interface_close" });
    if (index > 1) World.tick(1); // a slow connection: the button a tick later
    await World.click(it, RATING, index % 2 ? RATE_NONE : BOX_CLOSE, 65535);
    World.tick(1);
    assert.deepEqual([...isUp(it), it.closed.length], [false, false, index + 1], name);
  }
});

test("a button of a scroll that has closed leaves the window open now alone, and is not heard again", async (t) => {
  const it = reader(t);
  const clickBox = async (times = 1) => {
    for (let n = 0; n < times; n++) await World.click(it, RATING, BOX_CLOSE, 65535);
    World.tick(1);
  };
  finish(it, "The Golem");
  await clickBox();
  await World.send(it, { type: "interface_close" }); // the web client's comes second
  World.tick(4);
  it.getPacketSender().sendInterface(BANK);
  await clickBox();
  assert.deepEqual([it.getInterfaceId(), it.closed.length], [BANK, 1]);
  it.getPacketSender().sendInterfaceRemoval();

  // The official client's order, with another window up before the button is in, and the button twice.
  finish(it, "Waterfall Quest");
  await World.send(it, { type: "interface_close" });
  World.tick(1);
  it.getPacketSender().sendInterface(BANK);
  await clickBox(2);
  assert.deepEqual([it.getInterfaceId(), it.closed.length], [BANK, 2]);
  it.getPacketSender().sendInterfaceRemoval();

  // Two ticks late, the click belongs to nothing.
  finish(it, "Client of Kourend");
  await World.send(it, { type: "interface_close" });
  World.tick(3);
  await clickBox();
  assert.equal(it.closed.length, 2);
});

test("a button of an earlier scroll's box leaves a scroll without one open", async (t) => {
  const it = reader(t);
  finish(it, "The Golem");
  await World.click(it, RATING, DONT_ASK, 65535);
  await World.click(it, SCROLL, SCROLL_CLOSE, 65535);
  World.tick(4);
  finish(it, "Waterfall Quest");
  assert.deepEqual(isUp(it), [true, false], "no box this time");
  for (const button of [BOX_CLOSE, RATE_NONE]) {
    await World.click(it, RATING, button, 65535);
    World.tick(1);
    assert.deepEqual([isUp(it)[0], it.closed.length], [true, 1], `button ${button}`);
  }
  // Nor is it heard as that scroll's within a tick of the client closing it.
  await World.send(it, { type: "interface_close" });
  await World.click(it, RATING, BOX_CLOSE, 65535);
  World.tick(1);
  assert.deepEqual([isUp(it)[0], it.closed.length], [false, 1]);
  finish(it, "Merlin's Crystal");
  await World.click(it, SCROLL, SCROLL_CLOSE, 65535);
  World.tick(1);
  assert.deepEqual([isUp(it)[0], it.closed.length], [false, 2], "its own button still closes it");

  // A scroll no quest here opens (a Recipe for Disaster rescue's), after one that had the box.
  it.getPacketSender().sendVarbit(OFF_VARBIT, 0);
  finish(it, "Client of Kourend");
  assert.deepEqual(isUp(it), [true, true]);
  await World.click(it, RATING, BOX_CLOSE, 65535);
  World.tick(4);
  it.getPacketSender().sendInterface(SCROLL);
  await World.click(it, RATING, BOX_CLOSE, 65535);
  World.tick(1);
  assert.deepEqual([isUp(it)[0], it.closed.length], [true, 3]);
});

test("each number closes both", async (t) => {
  const it = reader(t);
  const quests = ["The Golem", "Merlin's Crystal", "Waterfall Quest", "Client of Kourend", "Animal Magnetism", "Enlightened Journey"];
  for (const [rating, name] of quests.entries()) {
    finish(it, name);
    await World.click(it, RATING, RATE_NONE + rating, 65535);
    World.tick(1);
    assert.deepEqual(isUp(it), [false, false], `rated ${rating}`);
  }
  assert.equal(it.closed.length, quests.length);
});

test("walking away closes both", async (t) => {
  const it = reader(t);
  finish(it, "The Golem");
  await World.send(it, { type: "move", worldX: HOME[0] + 2, worldY: HOME[1], modifierFlags: 0 });
  World.tick(2);
  assert.deepEqual(isUp(it), [false, false]);
});

test("\"Don't ask me this again\" keeps this box and stops the next, until it is clicked off again", async (t) => {
  const it = reader(t);
  const off = () => it.getPacketSender().getVarbit(OFF_VARBIT);
  finish(it, "The Golem");
  await World.click(it, RATING, DONT_ASK, 65535);
  World.tick(1);
  assert.deepEqual([off(), ...isUp(it)], [1, true, true]);
  await World.click(it, RATING, DONT_ASK, 65535);
  World.tick(1);
  assert.equal(off(), 0, "changed their mind");
  await World.click(it, RATING, DONT_ASK, 65535);
  await World.click(it, RATING, BOX_CLOSE, 65535);
  World.tick(1);

  assert.deepEqual(finish(it, "Waterfall Quest"), { title: null, row: null });
  assert.deepEqual(isUp(it), [true, false], "the scroll alone");
  await World.click(it, SCROLL, SCROLL_CLOSE, 65535);
  World.tick(1);
  assert.equal(it.closed.length, 2);
  assert.equal(it.getAttribute("settings:values")[`varbit:${OFF_VARBIT}`], 1, "saved with All Settings' rows");
});

test("a quest completed without a scroll asks nothing", (t) => {
  const it = reader(t);
  finish(it, "The Golem", { scroll: false });
  assert.deepEqual(isUp(it), [false, false]);
});

/** What a client is told, in order: the parts live sends as a quest ends. */
function record(it) {
  const calls = [];
  const sender = it.getPacketSender();
  for (const name of ["sendSong", "sendJingle", "sendInterface", "sendRunEnergy", "sendConfig"]) {
    const original = sender[name];
    sender[name] = function (...args) {
      if (name !== "sendConfig" || args[0] === DISEASE_VARP) calls.push([name, ...args]);
      return original.apply(this, args);
    };
  }
  return calls;
}
const disease = (it) => { const state = { player: it, value: 0 }; api.emitCustomEvent("disease:state", state); return state.value; };
const bleeds = (it) => { const cure = { target: it, cleared: false }; api.emitCustomEvent("combat:clear-bleed", cure); return cure.cleared; };

test("the ending cures disease, stops the bleeding, fills run energy, then silences the area before the jingle", (t) => {
  const it = reader(t);
  api.emitCustomEvent("disease:inflict", { player: it, value: 12 });
  api.emitCustomEvent("combat:bleed", { target: it, damage: 1 });
  it.setRunEnergy(37);
  assert.equal(disease(it), 12);
  const calls = record(it);
  finish(it, "The Golem");
  assert.equal(disease(it), 0);
  assert.equal(it.getRunEnergyUnits(), 10_000);
  assert.deepEqual(calls.map(([name, id]) => (name === "sendRunEnergy" || name === "sendJingle" ? name : `${name} ${id}`)),
    [`sendConfig ${DISEASE_VARP}`, "sendRunEnergy", `sendSong ${SILENCE}`, "sendJingle", `sendInterface ${SCROLL}`]);
  assert.equal(bleeds(it), false, "the bleed has ended");
});

/** A player whose session looks at the music area at the end of each of `ticks`, as the server's does. */
function listener(t) {
  const it = reader(t);
  const session = it.getSession();
  let cycle = 0;
  const ticks = (count) => { for (let n = 0; n < count; n++) { World.tick(1); session.flush(++cycle); } };
  ticks(2);
  assert.ok(session.getCurrentMusicTrack() > 0, "Lumbridge plays something");
  return { it, session, ticks };
}
/** Closes the scroll, and the level-up box that comes after it. */
async function closeScroll(it) {
  await World.click(it, SCROLL, SCROLL_CLOSE, 65535);
  World.tick(3);
  await World.send(it, { type: "interface_close" });
  World.tick(1);
}

test("the music stays off where the quest ended, and comes back unfaded in the next map square, the same area's too", async (t) => {
  const { it, session, ticks } = listener(t);
  finish(it, "The Golem");
  await closeScroll(it);
  assert.equal(session.getCurrentMusicTrack(), -1);
  ticks(5);
  it.moveTo(new core.Location(3230, 3225, 0));
  ticks(5);
  assert.equal(session.getCurrentMusicTrack(), -1, "still quiet in the same map square");
  const calls = record(it);
  assert.equal(core.Music.tracksAt(3222, 3300, 0), core.Music.tracksAt(3230, 3225, 0), "the same music area");
  it.moveTo(new core.Location(3222, 3300, 0));
  ticks(1);
  assert.ok(session.getCurrentMusicTrack() > 0);
  const songs = () => calls.filter(([name]) => name === "sendSong");
  assert.deepEqual(songs(), [["sendSong", session.getCurrentMusicTrack(), NO_FADES]]);
  ticks(5);
  it.moveTo(new core.Location(3230, 3225, 0));
  ticks(5);
  assert.equal(songs().length, 1, "it plays on in the next map square, as ever");
});

test("the music of the next area waits for the scroll to close", async (t) => {
  const { it, session, ticks } = listener(t);
  finish(it, "The Golem");
  it.moveTo(new core.Location(3165, 3487, 0));
  ticks(10);
  assert.equal(session.getCurrentMusicTrack(), -1);
  await closeScroll(it);
  ticks(1);
  assert.ok(core.Music.tracksAt(3165, 3487, 0).includes(session.getCurrentMusicTrack()));
});

test("an area crossed with the scroll open unlocks its tracks there and then", async (t) => {
  const { it, session, ticks } = listener(t);
  const unlocked = [];
  api.onCustomEvent("music:unlock-track", ({ player, trackId }) => { if (player === it) unlocked.push(trackId); });
  finish(it, "The Golem");
  ticks(2);
  assert.deepEqual(unlocked, [], "nothing new where it ended");
  const next = core.Music.tracksAt(3165, 3487, 0);
  it.moveTo(new core.Location(3165, 3487, 0));
  ticks(3);
  assert.deepEqual(unlocked, [...next], "once each");
  assert.equal(session.getCurrentMusicTrack(), -1, "and none of them plays");
  it.moveTo(new core.Location(...HOME, 0));
  ticks(1);
  await closeScroll(it);
  ticks(1);
  assert.equal(session.getCurrentMusicTrack(), -1);
});

test("a song a scene starts in the silence is not replaced at the next map square", async (t) => {
  const { it, session, ticks } = listener(t);
  finish(it, "The Golem");
  await closeScroll(it);
  it.getPacketSender().sendSong(SCENE_SONG);
  const calls = record(it);
  it.moveTo(new core.Location(3222, 3300, 0));
  ticks(3);
  assert.deepEqual(calls.filter(([name]) => name === "sendSong"), []);
  assert.equal(session.getCurrentMusicTrack(), -1);
});

test("a song the player chose plays on", (t) => {
  const it = reader(t);
  it.setAudioSettings({ ...it.getAudioSettings(), 18: 2 });
  it.getSession().setCurrentMusicTrack(76);
  const calls = record(it);
  finish(it, "The Golem");
  assert.deepEqual(calls.filter(([name]) => name === "sendSong"), []);
  assert.equal(it.getSession().getCurrentMusicTrack(), 76);
});

test("a quest completed without a scroll leaves the player as they were", (t) => {
  const it = reader(t);
  it.setRunEnergy(37);
  api.emitCustomEvent("disease:inflict", { player: it, value: 12 });
  finish(it, "The Golem", { scroll: false });
  assert.deepEqual([it.getRunEnergyUnits(), disease(it)], [3700, 12]);
});
