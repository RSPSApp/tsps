// From server/: node --test tests/underground-pass-scene-exits-lower.test.cjs (after yarn build).
//
// Underground Pass's timed scenes and obstacles below the well, up to the temple's doors and Koftik's way out, left half-way by a
// real death, a teleport or anything that moves the player, clicked through, covered by another feature's window, or logged out
// of: nothing pulls the player back, hands them anything or speaks later, and what the scene held (movement, busy, its box, its
// fade) is given back.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const scenes = require("./underground-pass-scenes-harness.cjs");
const { STAGE, ITEM, setup, click, useNow, H, takeThroughExits } = scenes;

setup([[2393, 9650], [2374, 9640], [2397, 9605], [2372, 9605], [2373, 9718], [2371, 9666], [2173, 4725], [2442, 9608], [2435, 3315]]);

const pipe = { stage: STAGE.WELL, at: [2419, 9605, 0], start: click(3237, [2417, 9605]) };

test("the pipe yields to an outside forced move even on the tick of shutdown", async (t) => {
  for (let offset = 0; offset < 9; offset++) {
    const f = await scenes.underway(t, pipe, offset);
    const [x, y, z] = scenes.xyz(f);
    const xp = () => f.player.getSkillManager().getExperience(scenes.core.Skill.AGILITY);
    const before = xp();
    scenes.exits.LEAVE["a forced move"](f);
    H.PM.emitServerShutdown({});
    H.ticks(f, 15);
    assert.deepEqual(scenes.xyz(f), [x, y - 1, z], `outside landing at offset ${offset}`);
    assert.equal(xp(), before, "no extra crossing XP");
    scenes.free(f, "shutdown called off");
  }
});

takeThroughExits({
  "a cell's lock": { oneAtATime: true, stage: STAGE.WELL, at: [2393, 9656, 0], random: 0, start: click(3266, [2393, 9656]) },
  "the loose mud": { oneAtATime: true, stage: STAGE.WELL, at: [2393, 9651, 0], items: [ITEM.SPADE], start: useNow(ITEM.SPADE, 3216, [2393, 9650]) },
  "the ledge": { stage: STAGE.WELL, at: [2375, 9644, 0], random: 0, start: click(3238, [2374, 9644]) },
  "a fall from the ledge": { stage: STAGE.WELL, at: [2375, 9644, 0], random: 0.999, start: click(3238, [2374, 9644]) },
  "a stone bridge": { stage: STAGE.WELL, at: [2393, 9627, 0], random: 0, start: click(3276, [2392, 9627]) },
  "a fall from a stone bridge": { stage: STAGE.WELL, at: [2393, 9627, 0], random: 0.999, start: click(3276, [2392, 9627]) },
  "the pipe to the unicorn": pipe,
  "the boulder": { box: true, stage: STAGE.WELL, at: [2397, 9594, 0], items: [ITEM.RAILING], start: (f) => {
    const rock = H.spawn(f, 4543, [2396, 9595, 0]);
    return f.connection.dispatch([{ type: "npc_option", index: rock.getIndex(), clickType: 1 }]);
  } },
  "the unicorn room's tunnel": { box: true, stage: STAGE.BOULDER, at: [2375, 9610, 0], start: click(3219, [2375, 9611]) },
  "the temple doors": { box: true, stage: STAGE.BOULDER, at: [2370, 9719, 0], bits: 0x1ffff | (1 << 23) | (1 << 22), start: click(3221, [2368, 9719]) },
  "Koftik leading the way out": { box: true, stage: STAGE.DOLL, at: [2443, 9608, 0], start: async (f) => {
    await H.talk(f, H.spawn(f, 4532, [2442, 9608, 0]));
    for (let i = 0; i < 40 && !f.player.getPacketSender().isChatboxHeld(); i++) await H.continueLine(f);
  } },
});
