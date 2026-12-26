// Run after `yarn build`: node --test tests/current-affairs-cabinet.test.cjs
// The Council Office's cabinet: its charcoal, the item box and sound 2582 come together (rsprox.com a1f3b1ae t672).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, actor, OFFICE, FORM, CHARCOAL, CABINET } = require("./helpers/current-affairs.cjs");

before(setup);
after(() => h.teardown());

test("the cabinet's charcoal comes with its sound, and only then", async (t) => {
  const f = actor(t, { at: OFFICE, stage: 10, items: [FORM] }), sender = f.player.getPacketSender(), sounds = [];
  const send = sender.sendSound;
  sender.sendSound = function (id, ...rest) {
    sounds.push([id, h.shown(f)?.text ?? null, f.player.getInventory().getAmount(CHARCOAL)]);
    return send.call(this, id, ...rest);
  };
  h.tick(f);
  await h.clickObject(f, CABINET, [2827, 3453]);
  assert.equal(h.shown(f).text, "You search the cabinet and find some charcoal.");
  assert.deepEqual(sounds, [[2582, null, 1]]);
  await h.continueLine(f);
  await h.clickObject(f, CABINET, [2827, 3453]);
  assert.equal(sounds.length, 1, "with charcoal in the pack nothing is found");
});
