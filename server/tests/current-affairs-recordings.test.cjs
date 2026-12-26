const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, actor, begin, step, slotOf, TALKS, TINY_NET, BOWL, MAYOR, AQUARIUM, TANK, SHOP, BOUGHT } = require("./helpers/current-affairs.cjs");

before(setup);
after(() => h.teardown());

test("3467 t4016-4029: stage 5 and the start message wait for the player's thanks", async (t) => {
  const f = await begin(t, TALKS["Arhein, the start"]), seen = [];
  f.player.getPacketSender().sendVarbit(4608, 1); // transparent chatbox
  for (let i = 0; i < 30 && h.shown(f); i++) {
    const text = h.shown(f).text;
    if (/^(Anything I can do|Well, you're welcome|Thanks for the warning)/.test(text)) {
      seen.push([f.player.getPacketSender().getVarbit(18282), f.messages.filter((m) => m.text.includes("started a new quest")).map((m) => m.text)]);
    }
    await step(f);
  }
  assert.deepEqual(seen, [[0, []], [0, []], [5, ["You've started a new quest: <col=0ab0ff>Current Affairs</col>"]]]);
});
