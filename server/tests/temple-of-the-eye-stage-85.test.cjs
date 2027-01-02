// Run after `yarn build`: node --test tests/temple-of-the-eye-stage-85.test.cjs
// The talk Sedridor and Persten share at stage 85, started on Persten as in rsprox.com bf3f07c4 (t5861): the player's heads at t5869 and t5891.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const HEAD = (217 << 16) | 2, LIVE = { "You're inspecting the amulet now? Does that mean the incantation is safe?": 555, "So we can go ahead?": 554 };
before(() => { h.key = "temple_of_the_eye"; return h.setup([[3291, 3186]], { definitions: true }); });
after(() => h.teardown());
for (const [who, npcId] of [["Persten", 11437], ["Sedridor", 11433]]) test(`by packets: stage 85, started on ${who}`, async (t) => {
  const f = h.actor(t, { at: [3291, 3186, 0], stage: 85, done: ["enter_the_abyss"], attributes: { "temple-of-the-eye:stage-schema": 2 } }), sender = f.player.getPacketSender(), sent = {};
  const animate = sender.sendInterfaceAnimation.bind(sender);
  let head;
  sender.sendInterfaceAnimation = (widget, id) => { if (widget === HEAD) head = id; return animate(widget, id); };
  await h.talk(f, h.spawn(f, npcId, [3291, 3187, 0]));
  for (let i = 0; i < 40; i++) {
    const line = h.shown(f);
    if (!line) { h.tick(f); continue; }
    if (line.who === "menu") break;
    if (line.who === "PLAYER" && line.text in LIVE) sent[line.text] = head;
    await h.continueLine(f);
  }
  assert.deepEqual(sent, LIVE);
});
