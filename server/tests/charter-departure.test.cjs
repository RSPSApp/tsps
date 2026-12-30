// Run after yarn build. The crew, map marker, optional fare question and music all use the real packet path.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const { encodePlaySong, encodePlayJingle, SONG_NO_FADES } = require("../dist/net/protocol/ClientProtocol");

before(async () => {
  h.key = "lost_city";
  await h.setup([[2954, 3154], [2760, 3236], [2674, 3141]], { definitions: true });
});
after(() => h.teardown());

const COINS = 995;
const KHAZARD = { type: "widget_action", widgetId: (72 << 16) | 3, groupId: 72, childId: 3, buttonNum: 1, slot: 11, itemId: -1 };

// dcbee996 t699 and 82b648e3 t1746: 400 coins, silence with zero fades, then Quick Sail on the map click.
// Also exercise the same departure with the confirmation warning still enabled.
for (const [port, at, crew, skip] of [
  ["Musa Point", [2954, 3154, 0], [2955, 3154, 0], true],
  ["Brimhaven", [2760, 3236, 0], [2760, 3239, 0], false],
]) {
  test(`Quick Sail plays once at payment from ${port}`, async (t) => {
    const f = h.actor(t, { at, done: [], attributes: { "charter-ships:skip-confirmation": skip } });
    const { player, connection } = f;
    player.getInventory().adds(COINS, 1000);
    const npc = h.spawn(f, 1331, crew);
    npc.getMovementQueue().setBlockMovement(true);
    h.ticks(f, 3);
    const session = player.getSession();
    const sent = t.mock.method(session, "sendClientPacket");
    const music = () => sent.mock.calls.map(({ arguments: [packet] }) => packet)
      .filter((packet) => packet[0] === encodePlaySong(0)[0] || packet[0] === encodePlayJingle(0)[0]);
    const clickType = npc.getCurrentDefinition(player).getActions().indexOf("Charter") + 1;
    await connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType }]);
    for (let i = 0; i < 10 && player.getInterfaceId() !== 72; i++) h.tick(f);
    assert.equal(player.getInterfaceId(), 72);
    await connection.dispatch([KHAZARD]);
    h.tick(f);
    if (!skip) {
      assert.equal(player.getInventory().getAmount(COINS), 1000);
      assert.ok(!music().some((packet) => packet[0] === encodePlayJingle(0)[0]));
      await h.choose(f, "Yes.");
    }
    assert.equal(player.getInventory().getAmount(COINS), 600);
    const packets = music();
    const index = packets.findIndex((packet) => packet[0] === encodePlayJingle(0)[0]);
    assert.ok(index > 0, "song before the jingle");
    assert.deepEqual(packets[index - 1], encodePlaySong(147, SONG_NO_FADES));
    assert.deepEqual(packets[index], encodePlayJingle(171, 4500));
    h.ticks(f, 6);
    assert.equal(music().filter((packet) => packet[0] === encodePlayJingle(0)[0]).length, 1);
    const tile = player.getLocation();
    assert.deepEqual([tile.getX(), tile.getY(), tile.getZ()], [2674, 3141, 1]);
  });
}
