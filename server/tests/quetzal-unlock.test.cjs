const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodeVarbit } = require("../dist/net/protocol/ClientProtocol");
require("./helpers/clean-hook-log.cjs");

before(async () => {
  h.key = "twilights_promise";
  await h.setup([[1696, 3141]], { definitions: true });
});
after(() => h.teardown());

test("feeding Renu sends her appearance, the seven remote sites in reverse order, then Fortis", async (t) => {
  const feed = 28975;
  const f = h.actor(t, { stage: 36, items: [feed], at: [1697, 3140, 0], done: ["children_of_the_sun"] });
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  h.ticks(f, 2);
  const sender = f.player.getPacketSender();
  sender.sendConfig(4183, 4096); // Regulus has handed over the feed, Fortis is waiting for it.
  const session = f.player.getSession(), send = session.sendClientPacket.bind(session);
  const updates = [];
  session.sendClientPacket = (packet) => {
    const bytes = Buffer.from(packet);
    if (bytes.length === 7) {
      const id = bytes.readUInt16BE(1), value = bytes.readInt32BE(3);
      if (bytes.equals(encodeVarbit(id, value)) && [4183, 4184, 4185].includes(h.core.CacheDefinitions.getVarbit(id).baseVar)) {
        updates.push([f.tick, id, value]);
      }
    }
    return send(packet);
  };

  await h.talk(f, h.spawn(f, 13355, [1696, 3141, 0]));
  for (let i = 0; i < 30 && h.stage(f) === 36; i++) {
    if (h.shown(f)?.text) await h.continueLine(f);
    else h.tick(f);
  }
  assert.equal(h.stage(f), 38);
  assert.equal(f.player.getInventory().getAmount(feed), 0);
  // Normal worlds 466 t9704 and 504 t15789. All nine changes arrive together.
  assert.deepEqual(updates.map(([, id, value]) => [id, value]), [
    [9949, 1], [17756, 1], [17755, 1], [11378, 1], [11377, 1],
    [9954, 1], [9953, 1], [9952, 1], [9951, 2],
  ]);
  assert.equal(new Set(updates.map(([tick]) => tick)).size, 1);
  assert.deepEqual([4183, 4184, 4185].map((id) => sender.getVarp(id)), [138551297, 34603008, 1056]);
  const saved = f.player.getAttribute("quetzals:varps");
  assert.deepEqual([saved[4183], saved[4184], saved[4185]], [138551297, 34603008, 1056]);
});
