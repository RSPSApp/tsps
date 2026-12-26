// Rev 243 normal worlds. Exercise each quest's real completion, with every plugin loaded.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

before(() => h.setup([[3222, 3218]]));
after(() => h.teardown());

for (const [key, model, amount, cue, duration, rewards] of [
  // 300c2e36841f43ea9c1ae44288bc0a0e t4174: the unwound suit is only a scroll model.
  ["cold_war", 10595, 0, 152, 6325, ["1 Quest Point", "Access to the Iceberg", "5,000 Agility XP", "2,000 Crafting XP", "1,500 Construction XP"]],
  // c68244c56afa409ab981e8f49c64a2d3 t714 and 7f7b9c0157d144349b9f966b3d23d567 t512.
  ["ghosts_ahoy", 4251, 1, 152, 6325, ["2 Quest Points", "2,400 Prayer XP", "An Ectophial", "Free Port Phasmatys Entry"]],
  // 379eaee5872d459a8e5ddf70bf32336e t2245 and dfc94ffa405245d99ed33c1057fb3c4b t825.
  ["dorics_quest", 1269, 0, 154, 5869, ["1 Quest Point", "1,300 Mining XP", "400 Coins", "Use of Doric's Anvils"]],
  ["the_knights_sword", 667, 0, 153, 9955, ["1 Quest Point", "12,725 Smithing XP"]],
]) {
  test(`${key} shows the recorded model and reward lines once`, t => {
    h.key = key;
    const f = h.actor(t, { at: [3222, 3218, 0], done: [] });
    const sender = f.player.getPacketSender();
    const jingles = [], positions = [];
    const jingle = sender.sendJingle.bind(sender);
    sender.sendJingle = (id, length) => {
      jingles.push([id, length]);
      return jingle(id, length);
    };
    const position = sender.sendInterfacePosition.bind(sender);
    sender.sendInterfacePosition = (uid, x, y) => {
      if (uid === ((153 << 16) | 5)) positions.push([x, y]);
      return position(uid, x, y);
    };
    assert.equal(h.quest().complete(f.player), true);
    assert.equal(h.quest().complete(f.player), false);
    assert.equal(f.player.getInventory().getAmount(model), amount);
    const models = f.calls.filter(c => c.name === "sendItemOnInterfaces" && c.args[0] === ((153 << 16) | 5));
    const lines = f.calls.filter(c => c.name === "sendString" && (c.args[1] >>> 16) === 153 &&
      (c.args[1] & 65535) >= 9 && (c.args[1] & 65535) <= 15 && c.args[0]);
    assert.deepEqual({ jingles, positions, models: models.map(c => c.args.slice(1)), lines: lines.map(c => c.args[0]) },
      { jingles: [[cue, duration]], positions: [[78, 128]], models: [[model, 400]], lines: rewards });
  });
}
