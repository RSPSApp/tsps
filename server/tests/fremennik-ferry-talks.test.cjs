// Run after `yarn build`: node --test tests/fremennik-ferry-talks.test.cjs
// The Fremennik ferrymen's and the Void Knight squires' Talk-to trips, through real clicks, beside their right-click trips.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const ISLES = "the_fremennik_isles", TRIALS = "fremennik_trials", EXILES = "the_fremennik_exiles", EXILED = 35, BRIDGES_REPAIRED = 10;
// The ferryman and their tile, where the player stands, the answer that sails, where the trip lands and one of its messages.
const MARIA_RELLEKKA = { id: 1883, npc: [2644, 3710, 0], at: [2644, 3709, 0], ask: "Can you ferry me to Neitiznot?", to: [2310, 3782, 0], says: "Leaving Rellekka for Neitiznot." };
const MARIA_NEITIZNOT = { id: 1882, npc: [2311, 3781, 0], at: [2311, 3782, 0], ask: "Can you ferry me to Rellekka?", to: [2643, 3710, 0], says: "Leaving Neitiznot for Rellekka." };
const MORD_RELLEKKA = { id: 1900, npc: [2644, 3710, 0], at: [2644, 3709, 0], ask: "Can you ferry me to Jatizso?", to: [2420, 3782, 0], says: "Leaving Rellekka for Jatizso." };
const MORD_JATIZSO = { id: 1940, npc: [2420, 3781, 0], at: [2420, 3782, 0], ask: "Can you ferry me to Rellekka?", to: [2643, 3710, 0], says: "Leaving Jatizso for Rellekka." };
const SAILOR_RELLEKKA = { id: 3936, npc: [2630, 3692, 0], at: [2629, 3693, 0], ask: "Let's go!", to: [2581, 3845, 0], says: "The ship arrives at Miscellania." };
const SAILOR_MISCELLANIA = { id: 3680, npc: [2580, 3844, 0], at: [2581, 3845, 0], ask: "Let's go!", to: [2629, 3693, 0], says: "The ship arrives at Rellekka." };

before(async () => {
  await h.setup([[2644, 3709], [2311, 3782], [2420, 3782], [2629, 3693], [2545, 3761], [2581, 3845], [2659, 2676], [3041, 3202]], { definitions: true });
  h.key = ISLES;
});
after(() => h.teardown());

const place = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };

function visit(t, dock, options) {
  const f = h.actor(t, { at: dock.at, done: [TRIALS], ...options });
  h.key = ISLES;
  f.npc = h.spawn(f, dock.id, dock.npc);
  return f;
}

const TRIP = /^(Leaving|You board|The ship arrives)/;
/** Waits for the landing: the ticks from boarding, and the trip's messages. */
function land(f, to) {
  for (let i = 0; i < 25 && String(place(f)) !== String(to); i++) h.tick(f);
  const at = place(f), landed = f.tick;
  h.ticks(f, 3);
  const messages = f.messages.filter(({ text }) => TRIP.test(text));
  return { ticks: landed - messages[0]?.tick, at, messages: messages.map(({ text }) => text) };
}

/** Talks until the ferry answer is offered, picks it, and goes on until the chat closes. */
async function askForTrip(f, dock) {
  f.messages.length = 0;
  await h.talk(f, f.npc);
  const lines = [];
  for (let i = 0; i < 40; i++) {
    const line = h.shown(f);
    if (!line) break;
    lines.push(line.text);
    if (line.who === "menu") {
      if (!line.text.split("|").includes(dock.ask)) return { lines, offered: line.text };
      await h.choose(f, dock.ask);
    } else await h.continueLine(f);
  }
  return { lines };
}

async function sameAsRightClick(t, dock, options) {
  const talker = visit(t, dock, options);
  const { lines, offered } = await askForTrip(talker, dock);
  assert.equal(offered, undefined, `the menu offers "${dock.ask}"`);
  const talked = land(talker, dock.to);
  const clicker = visit(t, dock, options);
  clicker.messages.length = 0;
  await h.dispatch(clicker, { type: "npc_option", index: clicker.npc.getIndex(), clickType: 3 });
  const clicked = land(clicker, dock.to);
  assert.deepEqual(talked.at, dock.to);
  assert.deepEqual(clicked.at, dock.to);
  assert.deepEqual(talked, clicked);
  assert.ok(talked.messages.includes(dock.says), JSON.stringify(talked.messages));
  return lines;
}

/** Every stage of The Fremennik Isles from `first` to the troll king's head but `except`, then the finished quest. */
async function everyStage(t, dock, first, except) {
  for (let stage = first; stage <= 20; stage++) if (stage !== except) await sameAsRightClick(t, dock, { stage });
  await sameAsRightClick(t, dock, { done: [TRIALS, ISLES], stage: 340 });
}

test("Maria sails to Neitiznot and back when asked, at every stage from her husband's (at Rellekka but the one after the bridges) and after The Fremennik Isles", async (t) => {
  await everyStage(t, MARIA_RELLEKKA, 4, BRIDGES_REPAIRED);
  await everyStage(t, MARIA_NEITIZNOT, 4);
});

test("after the bridges Maria has a talk of her own at each dock (Wiki Transcript:The Fremennik Isles, Bridge building)", async (t) => {
  const rellekka = visit(t, MARIA_RELLEKKA, { stage: BRIDGES_REPAIRED });
  const said = await h.converse(rellekka, () => h.talk(rellekka, rellekka.npc));
  assert.equal(said.length, 3);
  assert.equal(said.at(-1), "Maria Gunnars: You should speak with my husband. King Sorvott has been asking for you.");
  await h.dispatch(rellekka, { type: "npc_option", index: rellekka.npc.getIndex(), clickType: 3 });
  assert.deepEqual(land(rellekka, MARIA_RELLEKKA.to).at, MARIA_RELLEKKA.to, "her option still sails");
  const lines = await sameAsRightClick(t, MARIA_NEITIZNOT, { stage: BRIDGES_REPAIRED });
  assert.match(lines[0], /I hear you are to be appointed as the Burgher's Champion\?$/);
});

test("after The Fremennik Isles Maria has a talk of her own at each dock, and an exiled player hears neither", async (t) => {
  const done = { done: [TRIALS, ISLES], stage: 340 };
  const first = async (dock, options) => { const f = visit(t, dock, options); await h.talk(f, f.npc); return h.shown(f).text; };
  assert.match(await first(MARIA_RELLEKKA, done), /^Hello, /);
  assert.match(await first(MARIA_NEITIZNOT, done), /^Hi, .*Mawnis Burowgar/);
  const exiled = visit(t, MARIA_NEITIZNOT, done);
  h.quest(EXILES).setStage(exiled.player, EXILED);
  await h.talk(exiled, exiled.npc);
  assert.doesNotMatch(h.shown(exiled).text, /Mawnis Burowgar/);
});

test("Mord sails to Jatizso and back when asked, at every stage and after The Fremennik Isles", async (t) => {
  await everyStage(t, MORD_RELLEKKA, 1);
  await everyStage(t, MORD_JATIZSO, 1);
});

test("Mord greets the returning hero at both docks with that dock's questions", async (t) => {
  for (const [dock, option] of [[MORD_RELLEKKA, "Can you ferry me to Jatizso?"], [MORD_JATIZSO, "Can you ferry me to Rellekka?"]]) {
    const f = visit(t, dock, { stage: 20 });
    const said = await h.converse(f, () => h.talk(f, f.npc));
    assert.equal(said[0], "Mord Gunnars: Hail the conquering hero!");
    assert.ok(said.at(-1).includes(option), said.at(-1));
  }
});

test("asked before The Fremennik Isles, Mord refuses as his option does", async (t) => {
  for (const [done, words] of [[[], /outlanders/], [[TRIALS], /get to know Mord a little better/]]) {
    const f = visit(t, MORD_RELLEKKA, { stage: 0, done });
    const said = await h.converse(f, () => h.talk(f, f.npc), ["Yes.", MORD_RELLEKKA.ask]);
    assert.equal(h.stage(f), 0);
    assert.ok(said.slice(-2).some((line) => words.test(line)), JSON.stringify(said.slice(-2)));
    h.ticks(f, 15);
    assert.deepEqual(place(f), MORD_RELLEKKA.at);
  }
});

test("after The Fremennik Trials the Sailor offers the trip at both ends (rsprox 227/910365 t2246)", async (t) => {
  for (const dock of [SAILOR_RELLEKKA, SAILOR_MISCELLANIA]) {
    const lines = await sameAsRightClick(t, dock, {});
    assert.equal(lines[0], "Hello. Can I get a ride on your ship?");
    assert.match(lines[1], /^Hello again, .* we're all ready to set sail with the tide!$/);
  }
});

test("before the Trials, and while exiled, the Sailor keeps their other talks", async (t) => {
  const before = visit(t, SAILOR_RELLEKKA, { done: [] });
  await h.talk(before, before.npc);
  assert.equal(h.shown(before).text, "Hiya.");
  const exiled = visit(t, SAILOR_RELLEKKA, { done: [TRIALS, ISLES], stage: 340 });
  h.quest(EXILES).setStage(exiled.player, EXILED);
  await h.talk(exiled, exiled.npc);
  assert.notEqual(h.shown(exiled).text, "Hello. Can I get a ride on your ship?");
});

test("the squire on the outpost's dock sails back to Port Sarim when asked (rsprox 237/4012 t466-t481)", async (t) => {
  const dock = { id: 1769, npc: [2659, 2676, 0], at: [2659, 2677, 0], ask: "I'd like to go back to Port Sarim please.", to: [3041, 3198, 1], says: "The ship arrives at Port Sarim." };
  const lines = await sameAsRightClick(t, dock, {});
  assert.deepEqual(lines, ["Hi, how can I help you?", "I'd like to go back to Port Sarim please.|I'm fine thanks.",
    "I'd like to go back to Port Sarim please.", "Ok, but please come back soon and help us."]);
});

test("Jarvald's Waterbirth Island option is there from the first crossing asked for on (rsprox 227/01710 t8417)", async (t) => {
  const QUICK = "dag_island_quick_travel";
  const f = visit(t, { id: 6535, npc: [2621, 3684, 0], at: [2621, 3683, 0] }, {});
  const quick = () => f.player.getPacketSender().getVarbit(h.core.CacheDefinitions.getVarbitId(QUICK));
  const said = await h.converse(f, () => h.talk(f, f.npc), ["What Jarvald is doing.", "Can I come?"]);
  assert.equal(said.at(-1), "MENU[Select an option]: YES|NO");
  assert.equal(quick(), 0, "not before the YES");
  await h.choose(f, "YES");
  assert.equal(quick(), 1, "on the tick of the YES");
  for (let i = 0; i < 25 && String(place(f)) !== "2545,3761,0"; i++) h.tick(f);
  assert.deepEqual(place(f), [2545, 3761, 0]);

  // Saved, and loaded into a new player.
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const next = visit(t, { id: 6535, npc: [2621, 3684, 0], at: [2621, 3683, 0] }, {});
  const shown = () => next.player.getPacketSender().getVarbit(h.core.CacheDefinitions.getVarbitId(QUICK));
  assert.equal(shown(), 0, "a new player has not crossed yet");
  PlayerSave.fromPlayer(f.player).applyToPlayer(next.player);
  h.core.PluginManager.emitPlayerLogin({ player: next.player, username: next.player.getUsername() });
  assert.equal(shown(), 1, "and after logging in again");
});

test("two squires in the outpost talk about it, and Port Sarim's still offers the trip there (rsprox 237/4012 t388)", async (t) => {
  const menu = async (id, npc, at) => { const f = visit(t, { id, npc, at }, {}); return (await h.converse(f, () => h.talk(f, f.npc))).at(-1); };
  for (const id of [1760, 1762]) {
    assert.equal(await menu(id, [2656, 2658, 0], [2656, 2659, 0]), "MENU[Select an option]: Who are you?|What is this place?|Can you exchange my Commendation points for training?|I'm fine thanks.", String(id));
  }
  assert.match(await menu(1770, [3041, 3202, 0], [3041, 3201, 0]), /I'd like to go to your outpost\./);
});

test("a trip the player may not take is refused the same way when asked", async (t) => {
  const { TeleportHandler } = h.core;
  const allowed = TeleportHandler.destinationAllowed;
  t.after(() => { TeleportHandler.destinationAllowed = allowed; });
  for (const [dock, options] of [[MARIA_RELLEKKA, { stage: 7 }], [MORD_JATIZSO, { stage: 5 }], [SAILOR_RELLEKKA, {}]]) {
    const f = visit(t, dock, options);
    TeleportHandler.destinationAllowed = () => false;
    await askForTrip(f, dock);
    h.ticks(f, 20);
    TeleportHandler.destinationAllowed = allowed;
    assert.ok(Math.hypot(place(f)[0] - dock.at[0], place(f)[1] - dock.at[1]) < 3, `still on the dock: ${place(f)}`);
    assert.deepEqual(f.messages.filter(({ text }) => TRIP.test(text)), []);
  }
  const exiled = visit(t, SAILOR_RELLEKKA, { done: [TRIALS, ISLES], stage: 340 });
  h.quest(EXILES).setStage(exiled.player, EXILED);
  TeleportHandler.destinationAllowed = () => false;
  const said = await h.converse(exiled, () => h.talk(exiled, exiled.npc), ["Please, I must get to Miscellania."]);
  h.ticks(exiled, 20);
  assert.ok(said.some((line) => line.includes("Please, I must get to Miscellania.")), JSON.stringify(said));
  assert.ok(place(exiled)[0] > 2600, `still on the dock: ${place(exiled)}`);
});

function listen(t, f, track) {
  const session = f.player.getSession();
  session.setCurrentMusicTrack(track);
  return t.mock.method(session, "sendClientPacket");
}

function checkLongshipCue(sent) {
  const { encodePlaySong, SONG_NO_FADES, encodePlayJingle } = require("../dist/net/protocol/ClientProtocol");
  const music = sent.mock.calls.map(call => call.arguments[0])
    .filter(frame => frame[0] === encodePlaySong(0)[0] || frame[0] === encodePlayJingle(0)[0]);
  const cue = encodePlayJingle(171, 4671);
  const index = music.findIndex(frame => frame.equals(cue));
  assert.ok(index > 0);
  assert.deepEqual(music[index - 1], encodePlaySong(147, SONG_NO_FADES));
  assert.equal(music.filter(frame => frame[0] === cue[0]).length, 1);
}

test("Miscellania departure silences area music and plays the 4671 ms longship cue", async t => {
  const f = visit(t, SAILOR_RELLEKKA), sent = listen(t, f, 289);
  await h.dispatch(f, { type: "npc_option", index: f.npc.getIndex(), clickType: 3 });
  const result = land(f, SAILOR_RELLEKKA.to);
  assert.deepEqual(result.at, SAILOR_RELLEKKA.to);
  assert.equal(result.ticks, 7);
  checkLongshipCue(sent);
});

test("Miscellania return silences area music and plays the 4671 ms longship cue", async t => {
  const f = visit(t, SAILOR_MISCELLANIA), sent = listen(t, f, 289);
  await h.dispatch(f, { type: "npc_option", index: f.npc.getIndex(), clickType: 3 });
  const result = land(f, SAILOR_MISCELLANIA.to);
  assert.deepEqual(result.at, SAILOR_MISCELLANIA.to);
  assert.equal(result.ticks, 7);
  checkLongshipCue(sent);
});

test("Waterbirth departure plays the short cue after Jarvald accepts the trip", async t => {
  const f = visit(t, { id: 6535, npc: [2621, 3684, 0], at: [2621, 3683, 0] }, {});
  await h.converse(f, () => h.talk(f, f.npc), ["What Jarvald is doing.", "Can I come?"]);
  const sent = listen(t, f, 289);
  await h.choose(f, "YES");
  checkLongshipCue(sent);
  h.ticks(f, 7);
  assert.ok(f.messages.some(m => m.text === "The ship arrives at Waterbirth Island."));
});

async function returnFromWaterbirth(t) {
  const f = visit(t, { id: 10407, npc: [2544, 3761, 0], at: [2543, 3761, 0] }, {});
  const sent = listen(t, f, 461);
  const clickType = f.npc.getCurrentDefinition(f.player).getActions().indexOf("Rellekka") + 1;
  assert.ok(clickType);
  await h.dispatch(f, { type: "npc_option", index: f.npc.getIndex(), clickType });
  for (let i = 0; i < 8 && f.player.getInterfaceId() !== 224; i++) h.tick(f);
  assert.equal(f.player.getInterfaceId(), 224);
  h.ticks(f, 6);
  assert.equal(f.player.getInterfaceId(), 224);
  h.tick(f);
  assert.ok(f.messages.some(m => m.tick === f.tick && m.text === "The ship arrives at Rellekka."));
  return { f, sent };
}

test("Waterbirth return plays the short cue after silence", async t => {
  const { sent } = await returnFromWaterbirth(t);
  checkLongshipCue(sent);
});

test("Waterbirth return lands on the recorded Rellekka dock after seven ticks", async t => {
  const { f } = await returnFromWaterbirth(t);
  assert.deepEqual(place(f), [2620, 3685, 0]);
  assert.equal(h.core.RegionManager.blocked(f.player.getLocation(), null), false);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(f.player.getPrivateArea(), null);
  assert.equal(f.player.getInterfaceId(), -1);
});
