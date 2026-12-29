// Real inventory submenu, Rub prompt and equipment packets through the normal teleport task.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
require("./helpers/keeps-shooting-stars.cjs");
const { encodeChatMessage } = require("../dist/net/protocol/ClientProtocol");

// The isolated harness supplies a Unix socket path. Windows needs a named pipe.
if (process.platform === "win32") process.env.TSPS_WORLD_ADMIN_SOCKET = `\\\\.\\pipe\\wealth-${process.pid}`;

before(() => h.setup([[3222, 3218], [3163, 3478]]));
after(() => h.teardown());

const chains = [
  [11980, 11982, 11984, 11986, 11988, 2572],
  [20786, 20787, 20788, 20789, 20790, 12785],
];
const results = [
  "four charges left", "three charges left", "two charges left", "one charge left", "run out of charges",
];

const uses = chains.flatMap((chain) => results.map((result, i) => [chain[i], chain[i + 1], result]));

function button(groupId, childId, buttonNum, slot, itemId) {
  return { type: "widget_action", groupId, childId, widgetId: (groupId << 16) | childId, slot, itemId, buttonNum, opId: buttonNum };
}

function actor(t, id, worn) {
  const f = h.actor(t, { at: [3222, 3218, 0], items: worn ? [] : [id] });
  if (worn) f.player.getEquipment().setItem(h.core.Equipment.RING_SLOT, new h.core.Item(id, 1));
  const session = f.player.getSession(), send = session.sendClientPacket.bind(session);
  f.notices = [];
  session.sendClientPacket = (frame) => {
    if (frame.includes("Ring of Wealth has") || frame.includes("ring of wealth has")) f.notices.push({ tick: f.tick, frame });
    return send(frame);
  };
  return f;
}

const rub = (id) => button(149, 0, 6, 0, id);

for (const route of ["submenu", "worn", "Rub"]) {
  for (const [id, next, result] of uses) {
    test(`Ring of wealth ${id} via ${route} reports ${result} once on arrival`, async (t) => {
      const worn = route === "worn", f = actor(t, id, worn);
      const ring = () => worn ? f.player.getEquipment().get(h.core.Equipment.RING_SLOT) : f.player.getInventory().getItems()[0];
      if (route === "Rub") {
        await h.dispatch(f, rub(id));
        const childIndex = h.MultiChatboxPrompt.getPending(f.player).options.indexOf("Grand Exchange") + 1;
        await h.dispatch(f, { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex });
      } else {
        const click = worn ? button(387, 24, 3, -1, -1) : { ...rub(id), subOpId: 2 };
        await h.dispatch(f, click);
        // World 544, t993: another submenu click while casting, still only one use at t995.
        if (!worn && id === 11980) await f.connection.dispatch([click]);
      }
      assert.equal(ring().getId(), id);
      assert.deepEqual(f.notices, []);
      for (let i = 0; i < 8 && ring().getId() === id; i++) h.tick(f);
      assert.equal(ring().getId(), next);
      const arrival = f.tick;
      h.ticks(f, 2);
      assert.deepEqual(f.notices, [{ tick: arrival, frame: encodeChatMessage("game", `<col=7f007f>Your Ring of Wealth has ${result}.</col>`) }]);
    });
  }
}
