const cox = require("./helpers/cox-party.cjs");
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const Protocol = require("../dist/net/protocol/ClientProtocol");

before(() => cox.start());

for (const leading of [true, false]) {
  test(`shut passage: ${leading ? "leader sees the controls silently (2528 t698)" : "other raider waits"}`, async t => {
    const { raid, clients } = await cox.party(t, 2, { begin: false });
    const client = clients[leading ? 0 : 1];
    const room = cox.room(raid, "RAID_START");
    const [passage] = room.templateObjects(29789);
    assert.ok(passage);
    cox.place(client, cox.beside(raid, passage));
    const frames = [];
    const session = client.player.getSession();
    const send = session.sendClientPacket.bind(session);
    session.sendClientPacket = frame => {
      frames.push(Buffer.from(frame));
      return send(frame);
    };
    await cox.clickObject(client, passage, "Enter");
    cox.until(() => client.player.getPacketSender().isChatboxInterface(229));
    const index = frame => frames.findIndex(f => f.equals(frame));
    const tab = index(Protocol.encodeWidgetOpenSub((707 << 16) | 7, 500));
    const select = index(Protocol.encodeRunClientScript(915, [7]));
    const box = index(Protocol.encodeWidgetOpenSub((162 << 16) | 568, 229, 0));
    assert.equal(index(Protocol.encodeSound(2277, { loops: 1, delay: 0, volume: 1 })), -1);
    assert.ok(box >= 0);
    if (leading) assert.ok(tab >= 0 && tab < select && select < box);
    else assert.deepEqual([tab, select], [-1, -1]);
    assert.equal(raid.roomAt(client.player.getLocation())?.key, "RAID_START");
  });
}
