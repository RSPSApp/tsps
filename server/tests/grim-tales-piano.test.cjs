// From server/: node --test tests/grim-tales-piano.test.cjs (after yarn build).
// The witch's piano (interface 535) as rsprox 3246 (rev 233) ticks 3263-4014 plays it:
// Play resets grim_pianotrack, every key answers with its "Play a(n) ..." line and synth
// sound, a wrong note puts the track back to 0, the Demo button plays its melody, and the
// right tune (upper E F E D C, then lower A E G A) opens the compartment. Clicks are the
// client's own messages, played with every plugin on the real map; the quest stage is supplied.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PIANO = 535;
const PIANO_CLOSED = 24721; // cache loc, Play
const PIANO_OPEN = 24722; // cache loc once grim_piano_used, Play + Search
const TUNE = [77, 78, 77, 76, 75, 73, 70, 72, 73]; // upper E F E D C, lower A E G A (components)

before(async () => {
  await h.setup([[2907, 9870], [2966, 3465]]);
  h.key = "grim_tales";
});
after(() => h.teardown());

const heard = (f) => f.messages.map((m) => String(m.text).replace(/^[^|]*\|/, ""));
const id = (name) => { const value = h.core.ItemIdentifiers[name]; assert.ok(value > 0, name); return value; };
const track = (f) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === 3697).at(-1)?.args[1];
// Count-based, not tick-based: a press's sound is recorded on the tick the harness is already on,
// so a tick window would catch the previous press's sound at its edge.
const soundMark = (f) => f.calls.filter((c) => c.name === "sendSoundEffect").length;
const soundsSince = (f, mark) => f.calls.filter((c) => c.name === "sendSoundEffect").slice(mark).map((c) => c.args[0]);
const amount = (f, name) => f.player.getInventory().getAmount(id(name));

function actor(t, stage, at) {
  const f = h.actor(t, { at, stage, done: ["witchs_house"] });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 3);
  // sendInterface, sendJingle, sendSong and the layer display states are not in the harness's recorded set.
  const sender = f.player.getPacketSender();
  f.opened = [];
  f.jingles = [];
  f.shown = [];
  f.songs = [];
  for (const [name, bucket] of [["sendInterface", f.opened], ["sendJingle", f.jingles], ["sendSong", f.songs], ["sendInterfaceDisplayState", f.shown]]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { bucket.push(args); return original(...args); };
  }
  return f;
}

const press = async (f, child) => {
  const widgetId = (PIANO << 16) | child;
  await h.dispatch(f, { type: "widget_action", widgetId, groupId: PIANO, childId: child, buttonNum: 1, opId: 1, subOpId: 1, slot: -1, itemId: -1 });
};

const clickPiano = async (f, clickType) => {
  await h.dispatch(f, { type: "object_option", id: clickType === 3 ? PIANO_OPEN : PIANO_CLOSED, x: 2907, y: 9870, clickType });
  h.ticks(f, 8);
};

test("every key answers with its note and sound, and a wrong note puts the track back to 0", async (t) => {
  const f = actor(t, 4, [2907, 9874, 0]);
  await clickPiano(f, 1);
  assert.ok(f.opened.some(([opened]) => opened === PIANO), `interface 535 opened: ${JSON.stringify(f.opened)}`);
  assert.ok(heard(f).includes("You decide to play on the piano."), heard(f).join(" / "));
  assert.equal(track(f), 0);

  let at = soundMark(f);
  await press(f, 72); // lower G, not the tune's first note
  assert.ok(heard(f).includes("Play a G"), heard(f).join(" / "));
  assert.deepEqual(soundsSince(f, at), [3704], "the lower G synth (rsprox 3246 tick 3584)");
  assert.equal(track(f), 0);

  await press(f, 77); // upper E
  assert.ok(heard(f).includes("Play an Upper E"));
  assert.equal(track(f), 1);

  at = soundMark(f);
  await press(f, 75); // upper C: the wrong second note
  assert.ok(heard(f).includes("Play an Upper C"));
  assert.deepEqual(soundsSince(f, at), [3697]);
  assert.equal(track(f), 0, "a wrong note resets grim_pianotrack, with no other reply (rsprox 3246 ticks 3989-3990)");
});

test("the right tune opens the piano, and searching it gives the recipe, list and ogleroots", async (t) => {
  const f = actor(t, 4, [2907, 9874, 0]);
  await clickPiano(f, 1);
  for (const child of TUNE) await press(f, child);
  assert.equal(track(f), 10, "the finished track, as the account in rsprox 3246 logs in with");
  assert.ok(heard(f).includes("A compartment opens in the piano. It looks like you found the right tune."), heard(f).join(" / "));
  assert.ok(f.shown.some(([uid, hidden]) => uid === ((PIANO << 16) | 83) && hidden === false),
    `the Open compartment layer shows: ${JSON.stringify(f.shown)}`);
  assert.equal(f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === 3698).at(-1)?.args[1], 1, "grim_piano_used");

  await press(f, 82); // Demo
  assert.ok(heard(f).includes("The piano plays a nice melody..."));
  // rsprox 3246 tick 3921: the silent track under the jingle, as under the piano.
  assert.deepEqual(f.songs.at(-1), [147, { fadeOutDelay: 0, fadeOutSpeed: 0, fadeInDelay: 0, fadeInSpeed: 0 }], JSON.stringify(f.songs));
  assert.deepEqual(f.jingles, [[262, 32000]], "the Demo jingle (rsprox 3246 tick 3921)");

  await press(f, 84); // Open compartment: the Search button takes its place
  assert.ok(f.shown.some(([uid, hidden]) => uid === ((PIANO << 16) | 85) && hidden === false), JSON.stringify(f.shown));

  await clickPiano(f, 3); // Search the opened piano
  h.ticks(f, 6);
  assert.ok(heard(f).some((line) => line.includes("shrunken vegetable")), heard(f).join(" / "));
  assert.equal(amount(f, "SHRINKING_RECIPE"), 1);
  assert.equal(amount(f, "TO_DO_LIST"), 1);
  assert.equal(amount(f, "SHRUNK_OGLEROOT"), 2);

  // A copy of each list is still in there once yours are gone (rsprox 3246 tick 4008), found with the
  // open piano's Search compartment (the search's message box above closed the piano).
  f.player.getInventory().deleteNumber(id("SHRINKING_RECIPE"), 1);
  f.player.getInventory().deleteNumber(id("TO_DO_LIST"), 1);
  await h.dispatch(f, { type: "object_option", id: PIANO_OPEN, x: 2907, y: 9870, clickType: 1 });
  h.ticks(f, 8);
  assert.equal(f.player.getInterfaceId(), PIANO, "the piano is open again");
  await press(f, 86); // Search compartment
  h.ticks(f, 3);
  assert.ok(heard(f).includes("You find another copy of the Shrinking Potion Recipe sealed in a small part of the piano."), heard(f).join(" / "));
  assert.ok(heard(f).includes("There is another copy of the Witch's To-Do List attached to the back of the panel door."));
  assert.equal(amount(f, "SHRINKING_RECIPE"), 1);
  assert.equal(amount(f, "TO_DO_LIST"), 1);

  const again = f.messages.length;
  await press(f, 86);
  h.ticks(f, 3);
  // rsprox 3246 ticks 4010-4014: each further search is the one game message, the piano staying open.
  assert.deepEqual(heard(f).slice(again), ["There are no more shrunken ogleroots in here. You'll have to find one somewhere else."]);
  assert.equal(f.player.getInterfaceId(), PIANO);
});

test("a finished account's keys still sound, and the Demo and the leaving line play as recorded", async (t) => {
  // rsprox 3246 is a finished account: grim_piano_used, the compartment open, and every key answering.
  const OPENED = 1 << 5, SEARCHED = 1 << 6;
  const f = h.actor(t, { at: [2907, 9874, 0], stage: 14, done: ["witchs_house"], attributes: { "quest.grim_tales.bits": OPENED | SEARCHED } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 3);
  const sender = f.player.getPacketSender();
  f.opened = []; f.jingles = []; f.shown = []; f.songs = [];
  for (const [name, bucket] of [["sendInterface", f.opened], ["sendJingle", f.jingles], ["sendSong", f.songs], ["sendInterfaceDisplayState", f.shown]]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { bucket.push(args); return original(...args); };
  }
  const before = f.player.getSession().getCurrentMusicTrack();
  assert.equal(before, 178, "the cellar's Courage plays first, as in rsprox 3246 tick 4982");
  // grim_piano_used shows the multiloc's open child (24722), which is what the client clicks.
  await h.dispatch(f, { type: "object_option", id: PIANO_OPEN, x: 2907, y: 9870, clickType: 1 });
  h.ticks(f, 8);
  assert.ok(heard(f).includes("You decide to play on the piano."), heard(f).join(" / "));
  // rsprox 3246 tick 3263: the silent track fading out at 50 under the open piano.
  assert.ok(f.songs.some(([song, fades]) => song === 147 && fades?.fadeOutSpeed === 50), JSON.stringify(f.songs));
  assert.ok(f.shown.some(([uid, hidden]) => uid === ((PIANO << 16) | 2) && hidden === false), "the open piano model shows");
  assert.ok(f.shown.some(([uid, hidden]) => uid === ((PIANO << 16) | 85) && hidden === false), "and the Search compartment button");

  let at = soundMark(f);
  await press(f, 77); // upper E, the tune's first note
  assert.ok(heard(f).includes("Play an Upper E"), heard(f).join(" / "));
  assert.deepEqual(soundsSince(f, at), [3701]);
  assert.equal(track(f), 1);

  at = soundMark(f);
  await press(f, 74); // lower B: a wrong note
  assert.ok(heard(f).includes("Play a B"));
  assert.deepEqual(soundsSince(f, at), [3694]);
  assert.equal(track(f), 0, "the track resets on a finished account too (rsprox 3246 ticks 3989-3990)");

  // The tune, played whole again, opens nothing twice.
  const openedBefore = heard(f).filter((line) => line.includes("A compartment opens")).length;
  for (const child of TUNE) await press(f, child);
  assert.equal(track(f), 10);
  assert.equal(heard(f).filter((line) => line.includes("A compartment opens")).length, openedBefore);

  await press(f, 82); // Demo
  assert.ok(heard(f).includes("The piano plays a nice melody..."));
  assert.deepEqual(f.jingles.at(-1), [262, 32000], "the Demo jingle");
  assert.equal(f.songs.at(-1)?.[0], 147, "over the silent track");

  // The X (535:66) then the client's own close of the main modal: rsprox 3246 tick 4982.
  const leaveMark = f.messages.length;
  await h.dispatch(f, { type: "widget_action", widgetId: (PIANO << 16) | 66, groupId: PIANO, childId: 66, buttonNum: 1, opId: 1, subOpId: 1, slot: -1, itemId: -1 });
  await h.dispatch(f, { type: "widget", action: "close", groupId: PIANO, modal: true });
  assert.ok(heard(f).slice(leaveMark).includes("You decide to leave the piano alone."), heard(f).join(" / "));
  assert.deepEqual(f.jingles.at(-1), [266, 1000], "the 1,000 ms leaving jingle");
  assert.deepEqual(f.songs.at(-1), [before, { fadeOutDelay: 0, fadeOutSpeed: 0, fadeInDelay: 0, fadeInSpeed: 0 }], "the area's song starts again");
});

test("a close without the X restores the music but sends no leaving line", async (t) => {
  const f = actor(t, 4, [2907, 9874, 0]);
  const before = f.player.getSession().getCurrentMusicTrack();
  assert.equal(before, 178);
  await clickPiano(f, 1);
  const mark = f.messages.length;
  await h.dispatch(f, { type: "widget", action: "close", groupId: PIANO, modal: true });
  assert.equal(heard(f).slice(mark).some((line) => line === "You decide to leave the piano alone."), false);
  assert.equal(f.jingles.length, 0, "no jingle without the X");
  assert.equal(f.songs.at(-1)?.[0], before, "the area's song is back");

  // Once closed, a key or the compartment's Search sent anyway does nothing.
  const closedMark = f.messages.length;
  const sounding = soundMark(f);
  await press(f, 77);
  await press(f, 86);
  assert.deepEqual(heard(f).slice(closedMark), [], "no key line and no search from a closed piano");
  assert.deepEqual(soundsSince(f, sounding), []);
  assert.equal(amount(f, "SHRINKING_RECIPE"), 0);
});

test("playing and closing the piano twice brings the area's song back both times", async (t) => {
  const f = actor(t, 4, [2907, 9874, 0]);
  const before = f.player.getSession().getCurrentMusicTrack();
  assert.equal(before, 178);
  for (const round of [1, 2]) {
    await clickPiano(f, 1);
    assert.equal(f.songs.at(-1)?.[0], 147, `round ${round}: silent under the piano`);
    await h.dispatch(f, { type: "widget", action: "close", groupId: PIANO, modal: true });
    assert.equal(f.songs.at(-1)?.[0], before, `round ${round}: the area's song is sent again`);
    assert.equal(f.player.getSession().getCurrentMusicTrack(), before, `round ${round}: and the session plays it`);
  }
});

test("after the piano is closed, the area's song is sent again once it has played through", async (t) => {
  const f = actor(t, 4, [2907, 9874, 0]);
  const before = f.player.getSession().getCurrentMusicTrack();
  assert.equal(before, 178);
  await clickPiano(f, 1);
  await h.dispatch(f, { type: "widget", action: "close", groupId: PIANO, modal: true });
  assert.equal(f.songs.at(-1)?.[0], before, "the area's song is back");
  const sent = f.songs.length;
  const length = h.core.Music.lengthTicks(before);
  assert.ok(length > 0, "the cache gives the song's length");
  h.ticks(f, length + 10);
  assert.ok(f.songs.slice(sent).some(([id]) => id === before), `song ${before} starts again after its ${length} ticks`);
});

test("Miazrqa's lines through the drain pipe carry her own chathead, not the pipe's", async (t) => {
  const f = actor(t, 1, [2968, 3464, 0]);
  await h.dispatch(f, { type: "object_option", id: 24723, x: 2966, y: 3465, clickType: 1 });
  await h.converse(f, () => {});
  const miazrqa = f.said.find((line) => line.who === "Miazrqa");
  assert.ok(miazrqa, `her lines were shown: ${JSON.stringify(f.said)}`);
  assert.equal(miazrqa.npcId, h.core.NpcIdentifiers.MIAZRQA, "her head (5125), not the drain pipe's (5122)");
});
