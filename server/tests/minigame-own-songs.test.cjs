// The Fortis Colosseum, the Inferno, the Hallowed Sepulchre and Nex and the music player: their songs and silences are the Area
// mode's, as recorded; on Single and Shuffle the player's own song goes on, inside and after. Real players, sessions, packets and maps.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./shilo-village-harness.cjs");
const { encodePlaySong, encodePlayJingle } = require("../dist/net/protocol/ClientProtocol");
const Colosseum = require("../plugins/minigames/colosseum/Run.Colosseum");
const ColosseumRewards = require("../plugins/minigames/colosseum/Rewards.Colosseum");
const Inferno = require("../plugins/minigames/inferno/Run.Inferno");
const Sepulchre = require("../plugins/minigames/hallowedsepulchre/Run.HallowedSepulchre");
const Nex = require("../plugins/bosses/nex/Instance.Nex");
const Skotizo = require("../plugins/bosses/skotizo/Common.Skotizo");
const NexChamber = require("../plugins/bosses/nex/Chamber.Nex");
const { SKIP_WARNING_ATTRIBUTE } = require("../plugins/bosses/nex/Common.Nex");

const LOBBY = [1804, 9508, 0], CAVE = [2495, 5113, 0], SEPULCHRE = [2400, 5982, 0], SAFE_ROOM = [2905, 5203, 0];
const BLOOD = require("../plugins/bosses/data/nex.json").fight.phases.findIndex((phase) => phase.key === "blood");
const OWN = 76, COINS = 995, TASK_JINGLE = 76;
const MODES = { Area: "AREA_MODE", Shuffle: "SHUFFLE_MODE", Single: "SINGLE_MODE" };
const OWN_MODES = ["Shuffle", "Single"];
let api;
before(async () => {
  await h.setup([LOBBY, CAVE, [2270, 5344], SEPULCHRE, SAFE_ROOM, [2925, 5203], [3222, 3218]]);
  api = h.PM.createApi("MinigameOwnSongs");
  api.onCustomEvent("combat-achievements:tier", (query) => { query.unlocked = true; });
  api.onCustomEvent("nex:barrier", (query) => { query.blocked = false; });
});
after(() => h.teardown());

/** A player listening in `mode`; `music` is what the client is sent from here on. */
function listener(t, mode, at) {
  const { Music } = h.core;
  const f = h.actor(t, { at, levels: { HITPOINTS: 99, PRAYER: 99, DEFENCE: 99 } }), session = f.player.getSession();
  h.ticks(f, 3);
  if (mode !== "Area") {
    f.player.setAudioSetting(Music.MODE_VARP, Music[MODES[mode]]);
    h.tick(f);
    session.setCurrentMusicTrack(OWN);
    f.player.getPacketSender().sendSong(OWN);
  }
  f.music = [];
  const send = session.sendClientPacket.bind(session), SONG = encodePlaySong(0)[0], JINGLE = encodePlayJingle(0)[0];
  session.sendClientPacket = (packet, ...rest) => {
    if (packet[0] === SONG) f.music.push(packet.readUInt16BE(packet.length - 10));
    if (packet[0] === JINGLE) f.music.push(`jingle ${packet.readUInt16BE(packet.length - 5)}`);
    return send(packet, ...rest);
  };
  f.turns = (count) => {
    for (let i = 0; i < count; i++) {
      f.player.setHitpoints(99);
      h.PM.emitPlayerProcess({ player: f.player });
      h.turn(f);
    }
  };
  /** The songs and jingles since the last call. */
  f.heard = () => f.music.splice(0);
  return f;
}
/** Nothing but the player's own song, sent again under each jingle for the client to go back to. */
function assertOwn(f, jingles = 0) {
  const heard = f.heard();
  assert.deepEqual(heard.filter((id) => typeof id === "number"), Array(jingles).fill(OWN), `heard ${heard}`);
  assert.equal(heard.length, jingles * 2, `heard ${heard}`);
  assert.equal(f.player.getSession().getCurrentMusicTrack(), OWN);
}
/** Switched from Area to `mode` in a silence: one song, at once, which then goes on; Single's is `last`, the last one heard. */
function assertSwitch(f, mode, last) {
  const { Music } = h.core;
  assert.equal(f.heard().filter((id) => typeof id === "number").at(-1), Music.SILENCE_TRACK, "silent");
  f.player.setAudioSetting(Music.MODE_VARP, Music[MODES[mode]]);
  f.turns(1);
  const [song, ...rest] = f.heard();
  assert.deepEqual(rest, []);
  assert.ok(song >= 0 && song !== Music.SILENCE_TRACK, `heard ${song}`);
  if (mode === "Single" && last !== undefined) assert.equal(song, last);
  return () => {
    assert.deepEqual(f.heard().filter((id) => typeof id === "number" && id !== song), []);
    assert.equal(f.player.getSession().getCurrentMusicTrack(), song);
  };
}
/** Turns the music and then the master volume off and on again; what is sent for each, on the tick and in the three after it. */
function raiseVolumes(f, meanwhile = () => {}) {
  return [168, 3796].map((varp) => {
    f.heard();
    f.player.applyAudioSettingFromClient(varp, 0);
    f.player.applyAudioSettingFromClient(varp, 40);
    const now = f.heard();
    meanwhile();
    f.turns(3);
    return [now, f.heard()];
  });
}
const clear = (npcs) => { for (const npc of [...npcs]) { api.removeNpc(npc); npcs.delete(npc); } };

function colosseumWave(f, run) {
  run.closeIntermission();
  run.stage = "starting";
  run.startWave();
  f.turns(2);
}
function colosseum(t, mode) {
  const f = listener(t, mode, LOBBY);
  f.run = Colosseum.start(f.player, {});
  f.turns(3);
  colosseumWave(f, f.run);
  return f;
}
for (const mode of OWN_MODES) {
  test(`Fortis Colosseum, ${mode}: the player's song through two waves, the refresh, the win and the way out`, (t) => {
    const f = colosseum(t, mode), { run } = f;
    run.refreshIn = 2;
    f.turns(5);
    clear(run.npcs);
    f.turns(8);
    colosseumWave(f, run);
    assertOwn(f);
    clear(run.npcs);
    f.turns(8);
    run.closeIntermission();
    run.stage = "won";
    ColosseumRewards.announceVictory(run);
    run.finish();
    f.turns(5);
    assertOwn(f, 1);
    run.end("left");
    f.turns(12);
    assert.deepEqual(h.at(f), LOBBY.slice(0, 2));
    assertOwn(f);
  });
  test(`Fortis Colosseum, ${mode}: the player's song after a claim and a teleport out`, (t) => {
    const f = colosseum(t, mode);
    ColosseumRewards.announceClaim(f.run);
    h.leave(f, true);
    f.turns(5);
    assert.equal(Colosseum.runOf(f.player), null);
    assertOwn(f);
  });
}
test("Fortis Colosseum, Area: a volume raised from 0 is silent before a wave and starts the wave's own song over in it (rsprox 237/04119 t7939-t7964, 238/01221 t5667-t5676)", (t) => {
  const f = listener(t, "Area", LOBBY), { SILENCE_TRACK } = h.core.Music, run = Colosseum.start(f.player, {});
  f.turns(6);
  assert.deepEqual(raiseVolumes(f), [[[SILENCE_TRACK], []], [[SILENCE_TRACK], []]], "silence and no song");
  colosseumWave(f, run);
  const song = f.heard().filter((id) => typeof id === "number").at(-1);
  assert.ok(song >= 0 && song !== SILENCE_TRACK, `heard ${song}`);
  assert.deepEqual(raiseVolumes(f), [[[SILENCE_TRACK], [song]], [[SILENCE_TRACK], [song]]]);
});
test("Fortis Colosseum, Area: the run's song, sent again at later waves, runs out every 552 ticks, 550 after the first, and is back two later (rsprox 237/01195 t181-t733)", (t) => {
  const f = listener(t, "Area", LOBBY), run = Colosseum.start(f.player, {}), session = f.player.getSession();
  const heard = [], waves = [];
  let first = -1;
  const turn = () => {
    f.turns(1);
    for (const id of f.heard()) if (typeof id === "number") heard.push([session.musicTick - first, id]);
  };
  /** The next wave from its own screen: Continue, and the run's delayed task five ticks later. */
  const wave = () => {
    clear(run.npcs);
    for (let i = 0; i < 30 && run.stage !== "intermission"; i++) turn();
    run.openIntermission();
    run.selectModifier(1);
    assert.ok(run.confirm());
    heard.length = 0;
    for (let i = 0; i < 10 && run.stage !== "wave"; i++) turn();
    assert.equal(run.stage, "wave");
    if (first < 0) first = session.musicTick;
    waves.push(session.musicTick - first);
    assert.deepEqual(heard.map(([, id]) => id), [782], "the wave sends the song");
    heard.length = 0;
  };
  const until = (tick) => { while (session.musicTick < first + tick) turn(); return heard.splice(0); };
  f.turns(6);
  f.heard(); // the arena's silence
  wave();
  assert.deepEqual(until(30), []);
  wave();
  assert.deepEqual(until(600), [[550, 147], [552, 782]]);
  wave();
  assert.ok(waves[1] > 30 && waves[2] > 600, `waves at ${waves}`);
  assert.deepEqual(until(1110), [[1102, 147], [1104, 782]]);
  assert.deepEqual(until(2215), [[1654, 147], [1656, 782], [2206, 147], [2208, 782]]);
});
test("Fortis Colosseum, Area: the lobby's song, sent once without fades and twice with them on the way out, plays its length and a tick", (t) => {
  const f = colosseum(t, "Area"), { Music } = h.core, LOBBY_SONG = 811, session = f.player.getSession();
  f.heard();
  f.run.end("left");
  let sentAt = -1;
  for (let i = 0; i < 12; i++) {
    f.turns(1);
    if (sentAt < 0 && f.music.includes(LOBBY_SONG)) sentAt = session.musicTick;
  }
  assert.deepEqual(f.heard(), [LOBBY_SONG, LOBBY_SONG, LOBBY_SONG]);
  assert.equal(session.musicTrackEndsAt, sentAt + Music.lengthTicks(LOBBY_SONG) + 1);
});
test("Skotizo's song, which the area does not know, comes back after a volume raised from 0, held music or not", (t) => {
  const f = listener(t, "Area", [3222, 3218, 0]), { SILENCE_TRACK } = h.core.Music, session = f.player.getSession();
  const area = session.getCurrentMusicTrack();
  Skotizo.playMusic(f.player);
  const [song] = f.heard();
  assert.notEqual(song, area);
  assert.equal(session.getCurrentMusicTrack(), area, "a bare song leaves the area's as the current one");
  assert.deepEqual(raiseVolumes(f), [[[SILENCE_TRACK], [song]], [[SILENCE_TRACK], [song]]]);
  f.player.setAttribute("music:hold", true);
  assert.deepEqual(raiseVolumes(f), [[[SILENCE_TRACK], [song]], [[SILENCE_TRACK], [song]]]);
  f.player.getPacketSender().sendSong(SILENCE_TRACK);
  assert.deepEqual(raiseVolumes(f), [[[SILENCE_TRACK], []], [[SILENCE_TRACK], []]], "a held silence stays");
  f.player.setAttribute("music:hold", false);
  Skotizo.playMusic(f.player);
  const drop = () => f.player.applyAudioSettingFromClient(168, 0);
  raiseVolumes(f, drop);
  f.player.applyAudioSettingFromClient(168, 40);
  f.turns(3);
  assert.deepEqual(f.heard(), [SILENCE_TRACK, song], "turned off again before the song came: it is not forgotten");
});
for (const mode of OWN_MODES) {
  test(`Fortis Colosseum, Area to ${mode} before the first wave: a song at once, on through the wave and the way out`, (t) => {
    const f = listener(t, "Area", LOBBY), lobby = f.player.getSession().getCurrentMusicTrack();
    const run = Colosseum.start(f.player, {});
    f.turns(6);
    const goesOn = assertSwitch(f, mode, lobby);
    colosseumWave(f, run);
    goesOn();
    run.end("left");
    f.turns(12);
    goesOn();
  });
  test(`Fortis Colosseum, Area to ${mode} after a win: a song at once`, (t) => {
    const f = colosseum(t, "Area"), { run } = f;
    clear(run.npcs);
    f.turns(8);
    const wave = f.player.getSession().getCurrentMusicTrack();
    run.closeIntermission();
    run.stage = "won";
    ColosseumRewards.announceVictory(run);
    run.finish();
    f.turns(5);
    assertSwitch(f, mode, wave)();
  });
}

function infernoWave(f) {
  Inferno.enter(f.player);
  f.turns(30);
  clear(Inferno.sessionOf(f.player).npcs);
}
for (const mode of OWN_MODES) {
  test(`the Inferno, ${mode}: the player's song from the landing to the exit, and after the wave's jingle`, (t) => {
    const f = listener(t, mode, CAVE);
    infernoWave(f);
    f.turns(14);
    assertOwn(f, 1);
    Inferno.leave(f.player);
    f.turns(5);
    assertOwn(f);
  });
}
for (const mode of OWN_MODES) {
  test(`the Inferno, Area to ${mode} in the silence after a wave: a song at once, and none of the Inferno's after it`, (t) => {
    const f = listener(t, "Area", CAVE);
    infernoWave(f);
    until(f, () => f.music.at(-1) === `jingle ${TASK_JINGLE}`);
    const goesOn = assertSwitch(f, mode, 500);
    f.turns(14);
    goesOn();
    Inferno.leave(f.player);
    f.turns(5);
    goesOn();
  });
}
for (const mode of OWN_MODES) {
  test(`the Inferno, ${mode}: the player's song through a run resumed at a login and TzKal-Zuk's entrance`, (t) => {
    const f = listener(t, mode, CAVE);
    f.player.moveTo(new h.core.Location(2270, 5344, 0));
    f.turns(2);
    f.heard();
    f.player.setAttribute("inferno:wave", 69);
    Inferno.resumeRun({ player: f.player });
    assert.equal(Inferno.sessionOf(f.player)?.wave, 69);
    f.turns(45);
    assert.ok(Inferno.sessionOf(f.player).zuk);
    assertOwn(f);
  });
}
test("the Inferno, Area: its song, silence under the wave's jingle and its song again; outside the city's", (t) => {
  const f = listener(t, "Area", CAVE);
  infernoWave(f);
  f.heard();
  f.turns(14);
  assert.deepEqual(f.heard(), [147, "jingle 76", 500]);
  Inferno.leave(f.player);
  f.turns(3);
  assert.deepEqual(f.heard(), [502]);
});

for (const mode of OWN_MODES) {
  test(`Hallowed Sepulchre, ${mode}: the player's song on the floors, after a floor's jingle and back in the lobby`, (t) => {
    const f = listener(t, mode, SEPULCHRE);
    const run = Sepulchre.start(f.player);
    f.turns(15);
    assertOwn(f);
    run.completeFloor();
    f.turns(15);
    assertOwn(f, 1);
    run.leave(false);
    f.turns(10);
    assert.equal(Sepulchre.runOf(f.player), null);
    assertOwn(f);
  });
}
test("Hallowed Sepulchre, Area: its song on the floors and the lobby's on the way out", (t) => {
  const f = listener(t, "Area", SEPULCHRE);
  const run = Sepulchre.start(f.player);
  f.turns(15);
  assert.equal(f.heard().at(-1), 674);
  run.leave(false);
  f.turns(10);
  assert.deepEqual(f.heard(), [147, 669]);
});

/** Into a private chamber of the player's own. */
async function nex(t, mode) {
  const f = listener(t, mode, SAFE_ROOM);
  f.player.getInventory().add(new h.core.Item(COINS, 200000), false);
  f.player.setAttribute(SKIP_WARNING_ATTRIBUTE, true);
  Nex.passPrivate({ player: f.player });
  await h.choose(f, h.shown(f).text.split("|")[0]);
  f.turns(4);
  f.instance = Nex.instanceOf(f.player);
  assert.ok(f.instance);
  return f;
}
const until = (f, done) => { for (let i = 0; i < 80 && !done(); i++) f.turns(1); assert.ok(done()); };
for (const mode of OWN_MODES) {
  test(`Nex, ${mode}: the player's song before, during and after her fight, and back in the prison`, async (t) => {
    const f = await nex(t, mode);
    assertOwn(f);
    until(f, () => f.instance.fight);
    f.turns(3);
    f.instance.fight.startPhase(BLOOD);
    f.turns(3);
    assertOwn(f);
    f.instance.fight.dying();
    until(f, () => !f.instance.fight);
    f.turns(3);
    // The Combat Achievements the kill finishes play their own jingles.
    const heard = f.heard();
    assert.deepEqual([...new Set(heard)].filter((id) => id !== OWN && id !== `jingle ${TASK_JINGLE}`), []);
    Nex.leave(f.player);
    f.turns(3);
    assert.equal(f.player.getSession().getCurrentMusicTrack(), OWN);
    assert.deepEqual(f.heard().filter((id) => typeof id === "number" && id !== OWN), []);
  });
}
for (const mode of OWN_MODES) {
  test(`Nex, Area to ${mode} before she comes: a song at once, on through her fight and back in the prison`, async (t) => {
    const f = await nex(t, "Area");
    const goesOn = assertSwitch(f, mode, 709);
    until(f, () => f.instance.fight);
    f.turns(3);
    f.instance.fight.startPhase(BLOOD);
    f.turns(3);
    goesOn();
    Nex.leave(f.player);
    f.turns(3);
    goesOn();
  });
  test(`Nex, Area to ${mode} once she is dead: a song at once`, async (t) => {
    const f = await nex(t, "Area");
    until(f, () => f.instance.fight);
    f.turns(1);
    f.instance.fight.dying();
    until(f, () => !f.instance.fight);
    f.turns(3);
    assertSwitch(f, mode, 710)();
  });
  test(`Nex's public chamber, Area to ${mode} with no song heard since the login: an unlocked one at once`, (t) => {
    const f = listener(t, "Area", [2912, 5203, 0]);
    assert.equal(f.player.getSession().getCurrentMusicTrack(), 147);
    f.music.push(147); // sent at the login, before the test listens
    h.PM.emitCustomEvent("music:unlock-track", { player: f.player, trackId: 502 });
    assertSwitch(f, mode)();
  });
}
test("Nex, Area: silence until she comes, 710, 711 from the blood phase, silence once she is dead, 709 outside (rsprox 227/910541 t60-t338)", async (t) => {
  const f = await nex(t, "Area");
  until(f, () => f.instance.fight);
  f.turns(1);
  assert.deepEqual(f.heard(), [147, 710]);
  f.instance.fight.startPhase(BLOOD);
  f.turns(1);
  assert.deepEqual(f.heard(), [711]);
  f.instance.fight.dying();
  until(f, () => !f.instance.fight);
  f.turns(3);
  // A task the kill finishes can put its jingle, over 711, before the silence.
  assert.equal(f.heard().filter((id) => typeof id === "number").at(-1), 147);
  assert.equal(f.player.getSession().getCurrentMusicTrack(), 147);
  Nex.leave(f.player);
  f.turns(1);
  assert.equal(f.heard()[0], 709);
});
test("Nex, Area: out again before she comes, the prison's song", async (t) => {
  const f = await nex(t, "Area");
  assert.deepEqual(f.heard(), [147]);
  Nex.leave(f.player);
  f.turns(3);
  assert.deepEqual(f.heard(), [709]);
});
test("Nex's public chamber, Area: silent until she comes, then 710, and the prison's song outside", (t) => {
  const f = listener(t, "Area", SAFE_ROOM);
  f.player.moveTo(new h.core.Location(2912, 5203, 0));
  f.turns(3);
  assert.deepEqual(f.heard(), [147]);
  until(f, () => NexChamber.state.fight);
  f.turns(1);
  assert.deepEqual(f.heard(), [710]);
  f.player.moveTo(new h.core.Location(...SAFE_ROOM));
  f.turns(3);
  assert.deepEqual(f.heard(), [709]);
});
