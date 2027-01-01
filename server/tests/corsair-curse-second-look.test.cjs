// Run after `yarn build`: node --test tests/corsair-curse-second-look.test.cjs
// The second look at The Corsair Curse's scenes (head b48ca52b77). Real players, client bytes, plugins, cache and map.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const { decodeClientPackets, encodePlaySong } = require("../dist/net/protocol/ClientProtocol");

h.key = "the_corsair_curse";
const PAGE = "The Corsair Curse", INVESTIGATING = 3, SILENCE = 147, ESCAPE = "37";
let api;
before(async () => {
  await h.setup([[2528, 2840], [2504, 2840], [2556, 2858], [2528, 2816]], { definitions: true });
  api = h.PM.createApi("CorsairCurseSecondLookTest");
});
after(() => h.teardown());

const from = (prefix) => (steps) => {
  for (let i = 0; i < steps.length; i++) {
    if (String(steps[i].player ?? steps[i].text ?? "").startsWith(prefix)) return steps.slice(i);
    for (const nested of [steps[i].steps, ...(steps[i].options ?? []).map((option) => option.steps)]) {
      const found = Array.isArray(nested) ? from(prefix)(nested) : null;
      if (found) return found;
    }
  }
  return null;
};
const say = (f, npcId, variant, prefix) => h.QuestRuntime.startTranscript(api, f.player, npcId, PAGE, variant, prefix && from(prefix));

const STORIES = {
  "Colin's story": { at: [2557, 2858, 1], start: (f) => say(f, 7968, "colin-s-curse-talking-to-colin", "I was using Ithoi's telescope") },
  "Gnocci's story": { at: [2546, 2862, 1], start: (f) => say(f, 7973, "gnocci-s-curse-talking-to-gnocci", "I was fishing...") },
  "the telescope": { at: [2528, 2836, 1], attributes: { "quest.the_corsair_curse.cabinboy": 1 },
    start: (f) => { say(f, 7961, "colin-s-curse-using-ithoi-s-telescope"); f.player.getDialogueManager().advance(); } },
};

for (const [name, story] of Object.entries(STORIES)) {
  test(`${name}: Escape at any of its first ticks gives the area its song back`, async (t) => {
    const silent = [];
    for (let wait = 0; wait <= 4; wait++) {
      const f = h.actor(t, { at: story.at, stage: INVESTIGATING, attributes: story.attributes ?? {}, done: [] });
      h.ticks(f, 3);
      const session = f.player.getSession(), send = session.sendClientPacket.bind(session), SONG = encodePlaySong(0)[0];
      let heard = session.getCurrentMusicTrack();
      assert.ok(heard >= 0 && heard !== SILENCE, "the area's song plays before it");
      session.sendClientPacket = (packet, ...rest) => {
        if (packet[0] === SONG) heard = packet.readUInt16BE(packet.length - 10);
        return send(packet, ...rest);
      };
      story.start(f);
      h.ticks(f, wait);
      // The click waits for the player's turn, which comes after the scene's own step of that tick.
      await f.connection.dispatch(decodeClientPackets(Buffer.from(ESCAPE, "hex")));
      h.ticks(f, 20);
      assert.ok(f.player.getLocation().getX() < 6400, "out of the scene");
      if (heard === SILENCE) silent.push(wait);
    }
    assert.deepEqual(silent, [], "ticks waited before an Escape that leaves the player in silence");
  });
}

// rsprox.com 740386f2a846423d833afd9b29f8860b t3337-3344, 3cad7d2c973b4454b5d045260b62e063 t5715-5722, 22ca1fc5b92f44f1bb2ba42a6dd6a7cd
// t484-491 and 8cba3165d6734bbf9e73618d277d208e t17995-18002: the same eight tiles, the player on 2504,2840 in all four.
test("the player turns to the recorded tiles while the dug-up doll runs", (t) => {
  const f = h.actor(t, { at: [2504, 2840, 0], stage: INVESTIGATING, attributes: { "quest.the_corsair_curse.cook": 1 }, done: [] });
  say(f, 7970, "gnocci-s-curse-digging-for-her");
  const began = f.tick, faced = [];
  api.emitCustomEvent("npc-dialogue:choice", { player: f.player, npcId: 7970, option: "Search for the possessed doll and face the consequences.", end: false });
  for (let i = 0; i < 9; i++) {
    h.tick(f);
    // The doll's own turn, which World.process gives it after the tick's tasks.
    const { World } = h.core;
    const doll = [...World.getNpcs(), ...World.getAddNPCQueue()].find((npc) => npc?.getId?.() === 7993 && npc.getOwner?.() === f.player);
    doll?.getMovementQueue().process();
    const at = f.player.getPositionToFace();
    if (at && f.tick - began > 1) faced.push([f.tick - began, at.getX(), at.getY()]);
  }
  assert.deepEqual(faced, [[2, 2505, 2839], [3, 2505, 2839], [4, 2505, 2840], [5, 2506, 2841], [6, 2507, 2841], [7, 2508, 2840], [8, 2508, 2839], [9, 2508, 2839]]);
});
