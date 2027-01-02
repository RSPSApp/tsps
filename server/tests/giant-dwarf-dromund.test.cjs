// Run after `yarn build`: node --test tests/giant-dwarf-dromund.test.cjs
// Dromund's round and what he sees: rsprox.com 8017ab2242fd47ef8478bff7deebbb86 t1394-t1493, 7328ec504b94480ca2a57879f7893d18 t12735-t12820.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./between-a-rock-harness.cjs");
const { NPC, ITEM, count, shows, actor } = require("./giant-dwarf-harness.cjs");

h.checkWorld(before, after);

test("Dromund walks his round in 22 ticks, and a boot can be stolen only while he looks away from it", async (t) => {
  const f = actor(t, { at: [2838, 10219, 0], attributes: { boots: 2 } });
  const dromund = h.spawn(f, NPC.DROMUND, [2835, 10225, 0]);
  const path = [];
  for (let i = 0; i < 70; i++) { h.tick(f); path.push(h.xy(dromund.getLocation()).slice(0, 2).join()); }
  const start = path.findIndex((at, i) => at === "2840,10225" && path[i + 1] === at);
  assert.deepEqual(path.slice(start, start + 22), [
    "2840,10225", "2840,10225", "2840,10224", "2840,10223", "2840,10222", "2840,10221", "2840,10221", "2839,10221", "2838,10221", "2837,10221", "2836,10221",
    "2835,10221", "2835,10221", "2835,10222", "2835,10223", "2835,10224", "2835,10225", "2835,10225", "2836,10225", "2837,10225", "2838,10225", "2839,10225",
  ], "t1466-t1487");
  const take = () => {
    const event = { player: f.player, groundItem: { getItem: () => new h.core.Item(ITEM.LEFT_BOOT, 1) }, groundItemId: ITEM.LEFT_BOOT, clickType: 3, location: { x: 2838, y: 10220, z: 0 }, handled: false };
    h.PM.emitGroundItemPickup(event);
    return event.handled;
  };
  const until = (at) => { for (let i = 0; i < 30 && h.xy(dromund.getLocation()).slice(0, 2).join() !== at; i++) h.tick(f); };
  until("2835,10221");
  assert.equal(take(), false, "he has walked past, as in the recording (t1457)");
  until("2839,10221");
  assert.equal(take(), true, "he walks towards it");
  assert.equal(shows(f), "What are you doing there?!");
  await h.finishChat(f);
  until("2836,10225");
  assert.equal(take(), false, "past the corner, the boot is behind his shoulder (598f5cc8 t7240)");

  // The right boot, as the spell lands: the core has handed it over by then.
  const grab = () => {
    f.player.getInventory().adds(ITEM.RIGHT_BOOT, 1);
    h.PM.emitCustomEvent("magic:telekinetic-grab", { player: f.player, itemId: ITEM.RIGHT_BOOT });
    return count(f, ITEM.RIGHT_BOOT);
  };
  until("2839,10221");
  assert.equal(grab(), 0, "he turns west and spots it (7328ec50 t12757)");
  assert.equal(shows(f), "Hey! Is there someone at my window?");
  await h.finishChat(f);
  until("2840,10223");
  assert.equal(grab(), 1, "he walks south past it (7328ec50 t12819)");
});
