// From server/: node --test tests/grim-tales-gramophone.test.cjs (after yarn build).
// The witch's gramophone (multiloc 24882 on varbit 3700 grim_gramma_check) as rsprox 3246
// (rev 233, normal world 367) ticks 1149-1198 records it: Wind-up starts the stuck tune
// (varbit 1, song 147, jingle 261), Kick stops the jumping (synth 2565, varbit 1->3->2,
// jingle 260), Turn-Off stops it (varbit 0, jingle 266) and the area's song returns.
// The Wiki (Gramophone) gives it no quest requirement. Clicks are the client's own
// object_option packets on the real map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const MusicPlugin = require("../plugins/world/Music.plugin");

const GRAMOPHONE = 24882;
const GRAMOPHONE_VARBIT = 3700;
const ON_MESSAGE = "The gramophone starts up...";
const KICK_MESSAGE = "You kick the gramophone and it stops jumping. It plays an interesting melody.";
const OFF_MESSAGE = "You turn the gramophone off. You can't seem to get that tune out of your head...";

before(async () => {
  await h.setup([[2904, 3474]]);
  h.key = "grim_tales";
});
after(() => h.teardown());

const heard = (f) => f.messages.map((m) => String(m.text).replace(/^[^|]*\|/, ""));
const varbitCalls = (f) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === GRAMOPHONE_VARBIT);
const gramophoneState = (f) => varbitCalls(f).at(-1)?.args[1] ?? 0;
const soundsSince = (f, mark) => f.calls.filter((c) => c.name === "sendSoundEffect").slice(mark).map((c) => c.args[0]);

function actor(t) {
  const f = h.actor(t, { at: [2904, 3473, 0], stage: 0, done: ["witchs_house"] });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 3);
  // sendSong and sendJingle are not in the harness's recorded set (as in the piano test).
  const sender = f.player.getPacketSender();
  f.songs = [];
  f.jingles = [];
  for (const [name, bucket] of [["sendSong", f.songs], ["sendJingle", f.jingles]]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { bucket.push({ tick: f.tick, args }); return original(...args); };
  }
  f.areaSong = f.player.getSession().getCurrentMusicTrack();
  return f;
}

async function clickGramophone(f) {
  await h.dispatch(f, { type: "object_option", id: GRAMOPHONE, x: 2904, y: 3474, clickType: 1 });
}

const animTick = (f, id, from = 0) => f.animations.slice(from).find((a) => a.id === id)?.tick;

test("wind-up, kick and turn-off play the recorded cycle and restore the area's song", async (t) => {
  const f = actor(t);
  assert.ok(f.areaSong >= 0, `the witch's house has an area song, got ${f.areaSong}`);

  // Wind-up: the animation, then two ticks later varbit 1, the start-up line, silence
  // (song 147) under the stuck tune's jingle 261 (rsprox 3246 ticks 1151-1153).
  await clickGramophone(f);
  h.ticks(f, 6);
  const windupAnimAt = animTick(f, 6527);
  assert.ok(windupAnimAt !== undefined, `wind-up animation 6527 played: ${JSON.stringify(f.animations)}`);
  assert.ok(heard(f).includes(ON_MESSAGE), heard(f).join(" / "));
  assert.equal(gramophoneState(f), 1);
  assert.equal(f.messages.find((m) => String(m.text).includes(ON_MESSAGE))?.tick, windupAnimAt + 2);
  assert.equal(varbitCalls(f).find((c) => c.args[1] === 1)?.tick, windupAnimAt + 2);
  assert.ok(f.songs.some((s) => s.args[0] === 147 && s.tick === windupAnimAt + 2), JSON.stringify(f.songs));
  assert.ok(f.jingles.some((j) => j.args[0] === 261 && j.args[1] === 240000 && j.tick === windupAnimAt + 2), JSON.stringify(f.jingles));
  assert.equal(f.player.getSession().getCurrentMusicTrack(), -1, "silenced under the gramophone");

  // Kick: animation, synth 2565 and jingle 260 at once; varbit 3 with its line two
  // ticks later, then ready 2 three ticks after that (rsprox 3246 ticks 1184-1189).
  const soundMark = f.calls.filter((c) => c.name === "sendSoundEffect").length;
  const animFrom = f.animations.length;
  await clickGramophone(f);
  h.ticks(f, 8);
  const kickAnimAt = animTick(f, 6528, animFrom);
  assert.ok(kickAnimAt !== undefined, `kick animation 6528 played: ${JSON.stringify(f.animations)}`);
  assert.deepEqual(soundsSince(f, soundMark), [2565], "the kick's synth (rsprox 3246 tick 1184)");
  assert.ok(f.jingles.some((j) => j.args[0] === 260 && j.args[1] === 33000 && j.tick === kickAnimAt), JSON.stringify(f.jingles));
  assert.ok(heard(f).includes(KICK_MESSAGE), heard(f).join(" / "));
  assert.equal(varbitCalls(f).find((c) => c.args[1] === 3)?.tick, kickAnimAt + 2);
  assert.equal(f.messages.find((m) => String(m.text).includes(KICK_MESSAGE))?.tick, kickAnimAt + 2);
  assert.equal(varbitCalls(f).find((c) => c.args[1] === 2)?.tick, kickAnimAt + 5);
  assert.equal(gramophoneState(f), 2);

  // Turn-off: the recorded animation, then varbit 0 with its line, song 147 and the
  // 1,000 ms jingle 266; the area's song starts again the next tick (rsprox 3246
  // ticks 1195-1198).
  const offAnimFrom = f.animations.length;
  await clickGramophone(f);
  h.ticks(f, 6);
  const offAnimAt = animTick(f, 547, offAnimFrom);
  assert.ok(offAnimAt !== undefined, `turn-off animation 547 played: ${JSON.stringify(f.animations)}`);
  assert.ok(heard(f).includes(OFF_MESSAGE), heard(f).join(" / "));
  assert.equal(f.messages.find((m) => String(m.text).includes(OFF_MESSAGE))?.tick, offAnimAt + 2);
  assert.equal(varbitCalls(f).at(-1)?.args[1], 0);
  assert.equal(varbitCalls(f).at(-1)?.tick, offAnimAt + 2);
  assert.ok(f.jingles.some((j) => j.args[0] === 266 && j.args[1] === 1000 && j.tick === offAnimAt + 2), JSON.stringify(f.jingles));
  const restored = f.songs.at(-1);
  assert.equal(restored.args[0], f.areaSong, "the area's song is sent again after turn-off");
  assert.equal(restored.tick, offAnimAt + 3);
  assert.equal(f.player.getSession().getCurrentMusicTrack(), f.areaSong);

  // The whole cycle runs again from the top.
  await clickGramophone(f);
  h.ticks(f, 6);
  assert.equal(gramophoneState(f), 1);
  assert.equal(heard(f).filter((m) => m === ON_MESSAGE).length, 2);
});

test("rapid re-clicks during a sequence answer nothing extra", async (t) => {
  const f = actor(t);
  await clickGramophone(f);
  await clickGramophone(f); // still winding up: no second start, no kick
  h.ticks(f, 6);
  assert.equal(heard(f).filter((m) => m === ON_MESSAGE).length, 1, heard(f).join(" / "));
  assert.equal(heard(f).filter((m) => m === KICK_MESSAGE).length, 0);
  assert.equal(gramophoneState(f), 1);

  await clickGramophone(f); // the kick
  h.ticks(f, 3); // varbit 3, settling to 2: the kicked morph offers no op
  await clickGramophone(f);
  h.ticks(f, 6);
  assert.equal(heard(f).filter((m) => m === KICK_MESSAGE).length, 1, heard(f).join(" / "));
  assert.equal(heard(f).filter((m) => m === OFF_MESSAGE).length, 0);
  assert.equal(gramophoneState(f), 2);
});

// The native Play action itself (widget 239/11, as music.test.cjs clicks it): from Area
// mode it switches to Single, records the choice and plays Adventure (177).
async function playAdventure(f) {
  const rows = h.core.CacheDefinitions.getDbTableRows(44).filter((row) => row.int(9, 0) === 0);
  const row = rows.find((r) => r.string(1) === "Adventure");
  const chosen = h.core.Music.tracks().find((track) => track.rowId === row.id).id;
  require("../plugins/world/Progress.Music").unlock(f.player, chosen);
  assert.equal(f.player.getAudioSettings()[18], 0, "starts in Area mode");
  await h.dispatch(f, { type: "widget_action", widgetId: (239 << 16) | 11, groupId: 239, childId: 11, buttonNum: 1, opId: 1, slot: rows.indexOf(row), itemId: -1 });
  f.connection.processTurnPackets?.();
  h.ticks(f, 2);
  assert.equal(f.player.getAudioSettings()[18], 2, "Play switched Area to Single");
  assert.equal(f.player.getAttribute("music:selected-track"), chosen);
  assert.equal(f.player.getSession().getCurrentMusicTrack(), chosen, "the Play action is playing the chosen track");
  return chosen;
}

// The Music tab's playlist dropdown (Music.plugin choosePlaylist, playlist 2, empty):
// switches to Shuffle and deliberately stops playback.
function chooseEmptyPlaylist(f) {
  MusicPlugin._test.choosePlaylist({ player: f.player, slot: 2 * 2 + 1, opId: 1 });
  assert.equal(f.player.getSession().getCurrentMusicTrack(), -1, "the empty playlist stopped playback");
  assert.equal(f.player.getAudioSettings()[18], 1, "Shuffle, as the dropdown sets it");
}

async function turnOff(f) {
  await clickGramophone(f);
  h.ticks(f, 6);
  assert.equal(gramophoneState(f), 0);
}

test("a Music-tab track picked after the kick is resumed on turn-off, not the saved area track", async (t) => {
  const f = actor(t);
  await clickGramophone(f);
  h.ticks(f, 6);
  await clickGramophone(f); // the kick
  h.ticks(f, 8);
  assert.equal(gramophoneState(f), 2);
  assert.equal(f.player.getSession().getCurrentMusicTrack(), -1, "silenced under the gramophone");

  const chosen = await playAdventure(f);
  const songMark = f.songs.length;
  await turnOff(f);
  assert.equal(f.player.getSession().getCurrentMusicTrack(), chosen, "the player's own choice stays selected");
  assert.equal(f.songs.at(-1).args[0], chosen, `resume sends the chosen track ${JSON.stringify(f.songs.slice(songMark))}`);
  assert.ok(!f.songs.slice(songMark).some((s) => s.args[0] === f.areaSong), "the saved area track is not sent back over the choice");
});

test("a Music-tab track picked before the kick is resumed on turn-off, not the saved area track", async (t) => {
  const f = actor(t);
  await clickGramophone(f);
  h.ticks(f, 6);
  assert.equal(gramophoneState(f), 1);

  const chosen = await playAdventure(f);
  await clickGramophone(f); // the kick, silencing Adventure under the full tune
  h.ticks(f, 8);
  assert.equal(gramophoneState(f), 2);
  const songMark = f.songs.length;

  await turnOff(f);
  assert.equal(f.player.getSession().getCurrentMusicTrack(), chosen, "the before-kick choice stays selected");
  assert.equal(f.songs.at(-1).args[0], chosen, `resume sends the chosen track ${JSON.stringify(f.songs.slice(songMark))}`);
  assert.ok(!f.songs.slice(songMark).some((s) => s.args[0] === f.areaSong), "the saved area track is not sent back over the choice");
});

test("an empty playlist picked after the kick stays silent on turn-off", async (t) => {
  const f = actor(t);
  await clickGramophone(f);
  h.ticks(f, 6);
  await clickGramophone(f); // the kick
  h.ticks(f, 8);
  assert.equal(gramophoneState(f), 2);

  chooseEmptyPlaylist(f);
  const songMark = f.songs.length;
  await turnOff(f);
  assert.equal(f.player.getSession().getCurrentMusicTrack(), -1, "the deliberate silence survives turn-off");
  assert.ok(f.songs.slice(songMark).every((s) => s.args[0] === 147), JSON.stringify(f.songs.slice(songMark)));
});

test("an empty playlist picked before the kick stays silent on turn-off", async (t) => {
  const f = actor(t);
  await clickGramophone(f);
  h.ticks(f, 6);
  assert.equal(gramophoneState(f), 1);

  chooseEmptyPlaylist(f);
  await clickGramophone(f); // the kick
  h.ticks(f, 8);
  assert.equal(gramophoneState(f), 2);
  const songMark = f.songs.length;

  await turnOff(f);
  assert.equal(f.player.getSession().getCurrentMusicTrack(), -1, "the deliberate silence survives turn-off");
  assert.ok(f.songs.slice(songMark).every((s) => s.args[0] === 147), JSON.stringify(f.songs.slice(songMark)));
});

test("dying in the kick's settling morph resets to the static morph and the next wind-up works", async (t) => {
  const f = actor(t);
  await clickGramophone(f);
  h.ticks(f, 6);
  await clickGramophone(f); // the kick
  h.ticks(f, 3); // varbit 3 has landed; the settle to 2 (kick+5) has not
  assert.equal(gramophoneState(f), 3);

  f.player.setHitpoints(0);
  h.ticks(f, 12);
  assert.ok(f.player.getHitpoints() > 0, "the death task respawned and healed the player");
  assert.equal(gramophoneState(f), 0, "death cleared the kicked morph instead of stranding it at varbit 3");
  assert.ok(f.player.getSession().getCurrentMusicTrack() >= 0, "respawn put a real track in the session, not the gramophone silence");

  h.ticks(f, 4); // past the kick's settle tick: nothing revives the sequence
  assert.equal(gramophoneState(f), 0);

  f.player.setLocation(new h.core.Location(2904, 3473, 0)); // back beside the gramophone from respawn
  h.ticks(f, 2);
  await clickGramophone(f); // usable again without relogging
  h.ticks(f, 6);
  assert.equal(gramophoneState(f), 1);
  assert.equal(heard(f).filter((m) => m === ON_MESSAGE).length, 2, heard(f).join(" / "));
});

test("logging out mid-tune resets the gramophone and puts the area song back in the session", async (t) => {
  const f = actor(t);
  await clickGramophone(f);
  h.ticks(f, 6);
  assert.equal(gramophoneState(f), 1);
  assert.equal(f.player.getSession().getCurrentMusicTrack(), -1);

  h.leave(f);
  assert.equal(varbitCalls(f).at(-1)?.args[1], 0, "varbit 3700 back to the static morph on logout");
  assert.equal(f.player.getSession().getCurrentMusicTrack(), f.areaSong);
});
