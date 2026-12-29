const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
require("./helpers/keeps-shooting-stars.cjs");
const { encodeChatMessage, ChatType } = require("../dist/net/protocol/ClientProtocol");

if (process.platform === "win32") process.env.TSPS_WORLD_ADMIN_SOCKET = `\\\\.\\pipe\\jewellery-${process.pid}`;
before(() => h.setup([[3222, 3218], [3027, 3839], [2440, 3090]]));
after(() => h.teardown());

function button(groupId, childId, buttonNum, slot = -1, itemId = -1) {
  return { type: "widget_action", groupId, childId, widgetId: (groupId << 16) | childId, slot, itemId, buttonNum, opId: buttonNum };
}

const rub = id => button(149, 0, 6, 0, id);
const lava = button(387, 17, 4);
const burning = 21166;

function actor(t, id, worn = false) {
  const f = h.actor(t, { at: [3222, 3218, 0], items: worn ? [995] : [id] });
  if (worn) f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(id, 1));
  f.player.setAttribute("kourend:visited", true);
  return f;
}

// The decoded IF_SUBOP row starts at zero. ClientConnection receives it plus one.
for (const [id, noun, row] of [
  [3857, "necklace", 1], [2554, "ring", 1], [11972, "bracelet", 3], [11968, "necklace", 4],
  [21146, "necklace", 0], [burning, "amulet", 2], [burning, "amulet", "worn"], [11978, "amulet", 2],
]) {
  test(`Rub channel for ${id} row ${row}`, async t => {
    const f = actor(t, id, row === "worn");
    const frames = [], session = f.player.getSession(), send = session.sendClientPacket.bind(session);
    session.sendClientPacket = frame => {
      if (frame.includes("You rub the")) frames.push(frame);
      return send(frame);
    };
    await h.dispatch(f, row === "worn" ? lava : { ...rub(id), subOpId: row + 1 });
    const text = `You rub the ${noun}...`;
    assert.deepEqual(frames, [id === 11978 ? encodeChatMessage("game", text)
      : encodeChatMessage("game", text, "", "", -1, ChatType.SPAM)]);
  });
}
