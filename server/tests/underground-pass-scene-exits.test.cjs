// From server/: node --test tests/underground-pass-scene-exits.test.cjs (after yarn build).
//
// Underground Pass's timed scenes and obstacles down to the well, left half-way by a real death, a teleport or anything that moves the
// player, clicked through, covered by another feature's window, or logged out of: nothing pulls the player back, hands them
// anything or speaks later, and what the scene held (movement, busy, its box, its fade, the camera, the minimap) is given back.
const { STAGE, ITEM, setup, click, useNow, answered, H, takeThroughExits } = require("./underground-pass-scenes-harness.cjs");
const { LOC, TEXT } = require("../plugins/quests/undergroundpass/Upper.UndergroundPass");

setup([[2433, 3313], [2470, 9700], [2440, 9700], [2470, 9650], [2440, 9650], [2400, 9680], [2400, 9560]]);

takeThroughExits({
  "the cave entrance": { box: true, stage: STAGE.KOFTIK, at: [2435, 3315, 0], start: click(LOC.CAVE_ENTRANCE, [2433, 3313]) },
  "the way out of the cave": { box: true, stage: STAGE.KOFTIK, at: [2494, 9716, 0], start: click(LOC.CAVE_EXIT, [2496, 9713]) },
  "the swamp": { stage: STAGE.KOFTIK, at: [2474, 9716, 0], start: click(LOC.SWAMP, [2473, 9716]) },
  "a rockslide": { stage: STAGE.KOFTIK, at: [2458, 9713, 0], random: 0, start: click(LOC.ROCKSLIDE, [2458, 9712]) },
  "a rockslide slipped on": { stage: STAGE.KOFTIK, at: [2458, 9713, 0], random: 0.999, start: click(LOC.ROCKSLIDE, [2458, 9712]) },
  "the rock pile": { box: true, stage: STAGE.KOFTIK, at: [2443, 9652, 0], start: click(LOC.ROCK_PILE, [2443, 9651]) },
  "the fire arrow at the guide rope": { oneAtATime: true, stage: STAGE.KOFTIK, at: [2446, 9721, 0], worn: [841], arrows: true, random: 0, start: click(LOC.GUIDE_ROPE, [2443, 9718]) },
  "the fire arrow's miss": { stage: STAGE.KOFTIK, at: [2446, 9721, 0], worn: [841], arrows: true, random: 0.999, start: click(LOC.GUIDE_ROPE, [2443, 9718]) },
  "the rope swing": { oneAtATime: true, stage: STAGE.BRIDGE, at: [2459, 9699, 0], items: [ITEM.ROPE], random: 0, start: useNow(ITEM.ROPE, LOC.ROCK_NO_ROPE, [2460, 9699]) },
  "the pipe under the grid": { stage: STAGE.BRIDGE, at: [2451, 9688, 0], start: async (f) => { await click(LOC.PIPE, [2451, 9689])(f); H.tick(f); if (H.shown(f)) await H.continueLine(f); if (H.shown(f)?.who === "menu") await H.choose(f, H.shown(f).text.split(" | ")[0]); } },
  "a spear trap disarmed": { stage: STAGE.BRIDGE, at: [2444, 9677, 0], random: 0, start: answered(click(LOC.SPEAR_TRAP, [2443, 9677]), TEXT.DISARM_YES) },
  "a spear trap set off": { stage: STAGE.BRIDGE, at: [2444, 9677, 0], random: 0.999, start: answered(click(LOC.SPEAR_TRAP, [2443, 9677]), TEXT.DISARM_YES) },
  "a plank over a flat rock": { oneAtATime: true, stage: STAGE.BRIDGE, at: [2418, 9680, 0], items: [ITEM.PLANK], start: useNow(ITEM.PLANK, LOC.FLAT_ROCK, [2418, 9681]) },
  "an orb thrown into the furnace": { box: true, stage: STAGE.BRIDGE, at: [2454, 9682, 0], items: [ITEM.ORBS[0]], start: click(LOC.FURNACE, [2454, 9683], 2) },
  "the bridge's lever": { oneAtATime: true, stage: STAGE.BRIDGE, at: [2437, 9716, 0], start: answered(click(LOC.BRIDGE_LEVER, [2436, 9716]), "Yes.") },
  "the portcullis's lever": { oneAtATime: true, stage: STAGE.BRIDGE, at: [2466, 9673, 0], start: click(LOC.PORTCULLIS_LEVER, [2466, 9672]) },
});
