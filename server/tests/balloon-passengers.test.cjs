const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { h, send } = require("./helpers/enlightened-journey-interrupts.cjs");

const ENTRANA = [2809, 3354, 0], TAVERLEY = [2941, 3420], LOG = 1511, MAP = 469;

before(async () => {
  h.key = "enlightened_journey";
  await h.setup([ENTRANA, TAVERLEY, [3222, 3218], [3212, 3424]], { definitions: true });
});
after(h.teardown);

function passenger(t, distance = 1) {
  const f = h.actor(t, { stage: 200, at: [2809, 3355 - distance, 0], done: [], items: [LOG, LOG],
    attributes: { "account:onboarded": true } });
  const fm = h.core.Skill.FIREMAKING;
  f.player.getSkillManager().setMaxLevels(fm, 80, false).setCurrentLevel(fm, 80, false);
  f.npc = h.spawn(f, 4715, [2809, 3355, 0]);
  f.npc.getMovementQueue().setBlockMovement(true);
  h.ticks(f, 2);
  return f;
}

async function flyOption(f) {
  const clickType = f.npc.getDefinition().getActions().indexOf("Fly") + 1;
  assert.ok(clickType);
  await send(f, { type: "npc_option", index: f.npc.getIndex(), clickType });
  for (let i = 0; i < 15 && f.player.getInterfaceId() !== MAP; i++) h.tick(f);
  assert.equal(f.player.getInterfaceId(), MAP);
}

// cec4b21f, tick 1480: the map is interactive again and the balloon is over Entrana.
test("Fly shows the close button and the departure balloon on the route map", async (t) => {
  const f = passenger(t);
  const { encodeWidgetSetHidden, encodeWidgetSetModel } = require("../dist/net/protocol/ClientProtocol");
  const session = f.player.getSession(), packets = t.mock.method(session, "sendClientPacket");
  await flyOption(f);
  const sent = (expected) => packets.mock.calls.some(({ arguments: [packet] }) => packet.equals(expected));
  assert.ok(sent(encodeWidgetSetHidden(MAP << 16 | 25, false)));
  assert.ok(sent(encodeWidgetSetModel(MAP << 16 | 24, 19485)));
});
