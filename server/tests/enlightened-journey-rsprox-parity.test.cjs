// Run after `yarn build`: node --test tests/enlightened-journey-rsprox-parity.test.cjs
//
// Enlightened Journey against public recordings on normal worlds (docs/quests/enlightened-journey/README.md lists
// them). Real packets, every plugin, the real transcripts; songs and jingles are read from the packets themselves.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodePlaySong, encodePlayJingle } = require("../dist/net/protocol/ClientProtocol");

const AUGUSTE = 4715;
const AUGUSTE_AT = [2810, 3356, 0], BESIDE = [2809, 3355, 0];
const TEST_JINGLE = 116, SILENCE = 147;
const FLAGS = "quest.enlightened_journey.flags";
let I;

before(async () => {
  h.key = "enlightened_journey";
  await h.setup([[2808, 3355], [2938, 3421]], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

/** An actor by Auguste, with the songs and jingles its client is sent in `f.music`: [tick, kind, id, the song's fades]. */
function actor(t, options) {
  const f = h.actor(t, { at: BESIDE, done: [], ...options });
  f.music = [];
  const session = f.player.getSession(), send = session.sendClientPacket.bind(session);
  const SONG = encodePlaySong(0)[0], JINGLE = encodePlayJingle(0)[0];
  session.sendClientPacket = (packet, ...rest) => {
    if (packet[0] === SONG) f.music.push([f.tick, "song", ...[10, 8, 6, 4, 2].map((back) => packet.readUInt16BE(packet.length - back))]);
    if (packet[0] === JINGLE) f.music.push([f.tick, "jingle", packet.readUInt16BE(packet.length - 5)]);
    return send(packet, ...rest);
  };
  return f;
}

/** Continues lines and answers menus with `picks` until `until` shows. */
async function playTo(f, until, picks = []) {
  const left = [...picks];
  for (let i = 0; i < 120; i++) {
    const line = h.shown(f);
    if (line?.text === until) return;
    if (!line) h.tick(f);
    else if (line.who === "menu") await h.choose(f, left.shift());
    else await h.continueLine(f);
  }
  assert.fail(`never shown: ${until}; said ${JSON.stringify(f.said.slice(-4))}`);
}

// Recording bcc1c3e98acf4e3ebfe2ab5190bfe919 ticks 1337 and 1398: song 147 with no fades, then jingle 116.
for (const [name, stage, items, picks, last] of [
  ["first", 20, () => [I.ORIGAMI_BALLOON], [], "We're doomed."],
  ["second", 40, () => [I.PAPYRUS, I.PAPYRUS, I.POTATOES_10_], ["Yes, I have them here."], "Well, that went down like a lead balloon."],
]) {
  test(`the ${name} experiment: silence under the test jingle, and Entrana's music back once the screen has cleared`, async (t) => {
    const f = actor(t, { stage, items: items() });
    h.ticks(f, 3);
    const entrana = f.music.findLast(([, kind]) => kind === "song")?.[2];
    assert.ok(entrana > 0 && entrana !== SILENCE, JSON.stringify(f.music));
    f.music.length = 0;
    await h.talk(f, h.spawn(f, AUGUSTE, AUGUSTE_AT));
    await playTo(f, last, picks);
    assert.deepEqual(f.music.map(([, ...sent]) => sent), [["song", SILENCE, 0, 0, 0, 0], ["jingle", TEST_JINGLE]]);
    assert.equal(f.music[0][0], f.music[1][0], "on one tick");
    f.music.length = 0;
    await h.continueLine(f);
    const cleared = [];
    const sender = f.player.getPacketSender(), close = sender.closeSubInterfaceMount.bind(sender);
    sender.closeSubInterfaceMount = (mount) => { cleared.push(f.tick); return close(mount); };
    h.ticks(f, 20);
    assert.deepEqual(f.music.map(([, kind, id]) => [kind, id]), [["song", entrana]], "once");
    assert.equal(f.music[0][0], cleared[0], "with the fade's overlay closing (ticks 1374, 1427)");
  });
}

// The same recording, tick 2192; nothing brings the island's music back before the player leaves (tick 2207).
test("the basket: silence under the test jingle, and no music back with the scene's end", async (t) => {
  const f = actor(t, { stage: 80, items: Array(12).fill(I.WILLOW_BRANCH), attributes: { [FLAGS]: 63 } });
  h.ticks(f, 3);
  f.music.length = 0;
  h.QuestRuntime.startTranscript(h.PM.createApi("EnlightenedJourneyTest"), f.player, AUGUSTE, "Enlightened Journey", "making-the-basket-frame");
  await h.continueLine(f);
  h.ticks(f, 30);
  assert.equal(h.stage(f), 90);
  assert.deepEqual(f.music.map(([, ...sent]) => sent), [["song", SILENCE, 0, 0, 0, 0], ["jingle", TEST_JINGLE]]);
});
