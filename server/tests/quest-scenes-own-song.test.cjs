// Run after `yarn build`: node --test tests/quest-scenes-own-song.test.cjs
// The silent moments of quest scenes and the music player: in Area mode the music stops, in Single and Shuffle the player's own
// song goes on (QuestScenes.song and stopSong). Real players, sessions, packets and maps.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const { MODES, ownSong } = require("./helpers/own-song.cjs");
const { isUnlocked } = require("../plugins/world/Progress.Music");
const { balcony2, base } = require("../plugins/quests/data/defender-of-varrock-scenes.json");
const { encodePlaySong } = require("../dist/net/protocol/ClientProtocol");

const FORGE = 41411, DIMINTHEIS = 5215;
const DREAM_JINGLE = 304;
let api;
before(async () => {
  await h.setup([[2958, 5809], [3214, 3425], [3536, 4571], [3562, 4592], [2630, 2985], [2653, 2962], [2774, 4256], [2537, 3166]], { definitions: true });
  api = h.PM.createApi("QuestScenesOwnSongTest");
});
after(() => h.teardown());

const action = (f, npcId, stepId) => {
  const event = { player: f.player, npcId, stepId };
  api.emitCustomEvent("npc-dialogue:action", event);
  return event;
};
const object = (id, [x, y], area = null) => new h.core.GameObject(id, new h.core.Location(x, y, 0), 10, 0, area);
/** To the stage the scene ends with; `onLine` runs with each line up. */
async function play(f, done, onLine) {
  for (let i = 0; i < 190 && h.stage(f) !== done; i++) {
    if (!h.shown(f)?.text) { h.tick(f); continue; }
    onLine();
    await h.continueLine(f);
  }
  assert.equal(h.stage(f), done);
}
const defender = (t, at, stage, items = [], bits = 0) => {
  h.key = "defender_of_varrock";
  const f = h.actor(t, { at, stage, items, attributes: { "defender-of-varrock:schema": 4, "quest.defender_of_varrock.bits": bits } });
  h.ticks(f, 3);
  return f;
};

const SCENES = {
  "Defender of Varrock's dream": { jingles: [DREAM_JINGLE], done: 36, make: (t) => defender(t, [2958, 5809, 0], 34, [h.core.ItemIdentifiers.IMBUED_BARRONITE]),
    start(f) {
      h.PM.emitItemOnObject({ player: f.player, itemId: h.core.ItemIdentifiers.IMBUED_BARRONITE, objectId: FORGE, object: object(FORGE, [2959, 5809]),
        location: new h.core.Location(2959, 5809, 0), definition: h.core.ObjectDefinition.forId(FORGE), handled: false });
    } },
  "Defender of Varrock's finale": { completes: true, done: 56, make: (t) => defender(t, [3214, 3425, 0], 50), start: (f) => { action(f, DIMINTHEIS, "eUroT0"); } },
  "Defender of Varrock's second balcony": { jingles: [], done: 28, make: secondBalcony, start: lookOver },
};
/** The base's own copy, both gates open. */
function secondBalcony(t) {
  const ENTERED = 1, GATES = 6, BALCONY_1 = 8, UNLOCKED = 128;
  return defender(t, balcony2.stand, 26, [], ENTERED | GATES | BALCONY_1 | UNLOCKED);
}
function lookOver(f) {
  const id = h.core.ObjectIdentifiers.BALCONY_5, at = f.player.getLocation();
  assert.equal(h.PM.emitObjectInteraction({ player: f.player, object: object(id, [at.getX(), at.getY() - 1], f.player.getPrivateArea()), objectId: id,
    location: new h.core.Location(at.getX(), at.getY() - 1, 0), definition: h.core.ObjectDefinition.forId(id), clickType: 1, option: "Look-over",
    handled: false }), true);
}

for (const [name, scene] of Object.entries(SCENES)) for (const mode of MODES) {
  test(`${name} leaves the player's own song on in ${mode} mode`, async (t) => {
    const f = scene.make(t), check = ownSong(f.player, mode);
    scene.start(f);
    let lines = 0;
    // The finale's last line leads straight to the quest's completion, whose jingle has a rule of its own (Completion.QuestRuntime.js).
    await play(f, scene.done, () => { lines++; if (scene.completes) check(); });
    assert.ok(lines > 0);
    if (!scene.completes) check(...scene.jingles);
  });
}

/** Every song the client is sent from here on, with the line up at the time. */
function songsSent(f) {
  const session = f.player.getSession(), send = session.sendClientPacket.bind(session), songs = [];
  const SONG = encodePlaySong(0)[0];
  session.sendClientPacket = (packet, ...rest) => {
    if (packet[0] === SONG) songs.push([packet.readUInt16BE(packet.length - 10), h.shown(f)?.text]);
    return send(packet, ...rest);
  };
  return songs;
}

test("in Area mode the base's song stops for Zemouregal's last line at the second balcony, and starts again after it", async (t) => {
  const f = secondBalcony(t), session = f.player.getSession(), songs = songsSent(f);
  assert.equal(session.getCurrentMusicTrack(), base.music);
  lookOver(f);
  for (let i = 0; i < 100 && songs.length < 2; i++) await (h.shown(f)?.text ? h.continueLine(f) : h.tick(f));
  assert.deepEqual(songs.map(([id]) => id), [balcony2.silence, base.music]);
});

test("in Area mode the dream's song stops for jingle 304, and Zemouregal's follows it (rsprox 226/1636 tick 3492)", async (t) => {
  const dream = SCENES["Defender of Varrock's dream"], f = dream.make(t), songs = songsSent(f);
  dream.start(f);
  await play(f, dream.done, () => {});
  const ids = songs.map(([id]) => id), at = ids.indexOf(h.core.Music.SILENCE_TRACK);
  assert.ok(at >= 0, String(ids));
  assert.equal(ids[at + 1], 779, String(ids));
});

const atRantz = (t) => {
  h.key = "recipe_for_disaster";
  const f = h.actor(t, { at: [2630, 2985, 0], stage: 4, attributes: { "recipe-for-disaster:skrach-progress": 30 } });
  h.ticks(f, 3);
  return f;
};
function treeFalls(f) {
  const event = action(f, h.core.NpcIdentifiers.RANTZ, "6X9u3T");
  let over = false;
  event.wait(() => { over = true; });
  h.ticks(f, 30);
  assert.equal(over, true, "the scene is over");
}
for (const mode of MODES) {
  test(`Skrach Uglogwee's falling tree leaves the player's own song on in ${mode} mode`, (t) => {
    const f = atRantz(t), check = ownSong(f.player, mode);
    treeFalls(f);
    check();
  });
}

test("in Area mode the music stops as Skrach Uglogwee's tree falls, and the area's starts again at Rantz's cave (rsprox 243/975759 ticks 675-676)", (t) => {
  const f = atRantz(t), songs = songsSent(f), silence = h.core.Music.SILENCE_TRACK;
  treeFalls(f);
  const ids = songs.map(([id]) => id);
  assert.equal(ids.filter((id) => id === silence).length, 1);
  assert.equal(ids.at(-2), silence);
  assert.equal(f.player.getSession().getCurrentMusicTrack(), ids.at(-1));
});

/** "Bolrie's Diary", which live unlocks as the chapter opens (rsprox.com 2325d95e t3956). */
const BOLRIES_DIARY = 769;
for (const mode of MODES) for (const scene of ["diary", "reveal"]) {
  test(`Path of Glouphrie ${scene} keeps the player's own song in ${mode} mode`, async (t) => {
    const { openDiary, startReveal, assertFree } = require("./helpers/path-of-glouphrie-scenes.cjs");
    h.key = "the_path_of_glouphrie";
    let check;
    const listen = (player) => {
      check = ownSong(player, mode);
      assert.equal(isUnlocked(player, BOLRIES_DIARY), false);
    };
    const f = scene === "diary" ? await openDiary(t, 0, listen) : await startReveal(t, listen);
    h.ticks(f, 6);
    assert.ok(f.player.getPrivateArea());
    for (let i = 0; i < 100 && f.player.getPrivateArea(); i++) {
      if (h.shown(f)?.text) await h.continueLine(f);
      else h.tick(f);
    }
    h.ticks(f, 6);
    assertFree(f);
    assert.equal(f.player.getPacketSender().getVarbit(scene === "diary" ? 15291 : 15294), scene === "diary" ? 1 : 2);
    assert.equal(isUnlocked(f.player, BOLRIES_DIARY), scene === "diary", "unlocked all the same");
    check();
  });
}
