"use strict";

const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const errors = [], log = console.error;
before(async () => {
  console.error = (...args) => { errors.push(args.join(" ")); log(...args); };
  h.key = "one_small_favour";
  await h.setup([[3284, 3212], [2549, 2972], [2465, 3500]], { definitions: true });
});
after(() => {
  try { h.teardown(); } finally { console.error = log; }
  assert.deepEqual(errors, []);
});

const widget = (groupId, childId) => ({ type: "widget_action", groupId, childId,
  widgetId: (groupId << 16) | childId, buttonNum: 1, opId: 1, slot: -1 });
const tile = ({ player }) => {
  const l = player.getLocation();
  return [l.getX(), l.getY(), l.getZ()];
};

async function dalbur(t, { stage = 0, quick = false, destination = 0, distance = 1, refused = false } = {}) {
  const f = h.actor(t, { at: [3284, 3212 - distance, 0], done: ["grand_tree"], stage });
  const pilot = h.spawn(f, 6089, [3284, 3212, 0]);
  pilot.getMovementQueue().setBlockMovement(true);
  f.player.getPacketSender().sendVarbit(9584, destination);
  h.ticks(f, 2);
  await f.connection.dispatch([{ type: "npc_option", index: pilot.getIndex(), clickType: quick ? 4 : 1 }]);
  for (let i = 0; i < 10 && f.player.getInterfaceId() !== 138; i++) h.tick(f);
  assert.equal(f.player.getInterfaceId(), refused ? -1 : 138);
  return f;
}

async function choose(f, child) {
  await f.connection.dispatch([widget(138, child)]);
  f.connection.processTurnPackets();
}

for (const quick of [false, true]) {
  test(`Feldip Hills via ${quick ? "Glider-to" : "138:21"} opens at One Small Favour 200 (script 1288)`, async (t) => {
    for (const stage of [195, 200]) {
      const f = await dalbur(t, { stage, quick, refused: quick && stage === 195, destination: 5 });
      if (!quick) await choose(f, 21);
      h.ticks(f, 5);
      if (stage === 195) assert.deepEqual(tile(f), [3284, 3211, 0]);
      else {
        const [x, y, z] = tile(f);
        assert.ok(Math.abs(x - 2549) <= 1 && Math.abs(y - 2972) <= 1 && z === 0);
        assert.equal(f.player.getAttribute("gnome-gliders:multinpc-dest"), 5);
      }
    }
  });
}
