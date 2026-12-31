const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { widget, send } = require("./helpers/tears-of-guthix-interrupts.cjs");
const Points = require("../plugins/minigames/barbarianassault/Points.BarbarianAssault");
const Tutorial = require("../plugins/minigames/barbarianassault/Tutorial.BarbarianAssault");
const { ROLE } = require("../plugins/minigames/barbarianassault/Data.BarbarianAssault");

before(() => h.setup([[2536, 3575]], { definitions: true }));
after(h.teardown);

async function shop(t) {
  // Normal world 662, t908, at the end of the approach to Connad.
  const f = h.actor(t, { at: [2536, 3575, 0] });
  f.player.setAttribute(Tutorial.ATTRIBUTE, Tutorial.SKIPPED);
  Points.setPoints(f.player, ROLE.ATTACKER, 500);
  const npc = h.spawn(f, 1656, [2537, 3576, 0]);
  h.tick(f);
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: npc.getDefinition().getActions().indexOf("Get-rewards") + 1 }]);
  for (let i = 0; i < 8 && f.player.getInterfaceId() !== 491; i++) h.tick(f);
  assert.equal(f.player.getInterfaceId(), 491);
  await send(f, widget(491, 3, { slot: 0, itemId: -1 }));
  return f;
}

test("Get-rewards grants a role upgrade, then a movement lock cancels the next purchase", async t => {
  const f = await shop(t);
  const accept = () => send(f, widget(491, 8, { slot: -1, itemId: -1 }));
  await accept();
  assert.equal(Points.level(f.player, ROLE.ATTACKER), 2);
  assert.equal(Points.points(f.player, ROLE.ATTACKER), 300);
  f.player.getMovementQueue().setBlockMovement(true).setBlockMovement(false);
  h.tick(f);
  await accept();
  assert.equal(Points.level(f.player, ROLE.ATTACKER), 2);
  assert.equal(Points.points(f.player, ROLE.ATTACKER), 300);
  assert.equal(f.player.getInterfaceId(), -1);
});

test("a walk cancels a queued reward purchase", async t => {
  const f = await shop(t);
  await f.connection.dispatch([{ type: "move", worldX: 2535, worldY: 3574, modifierFlags: 0 }, widget(491, 8, { slot: -1, itemId: -1 })]);
  h.tick(f);
  assert.equal(Points.points(f.player, ROLE.ATTACKER), 500);
  assert.notEqual(f.player.getInterfaceId(), 491);
});
