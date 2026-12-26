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
  // 47c392abf2b04b3282b51bbc63abc81e t2293
  ["below_ice_mountain", 25631, 0, 152, 6325, ["1 Quest Point", "1,200 Mining XP", "2,000 Coins", "Access to the Ruins of", "Camdozaal"]],
  // 2576473a863e4e7bbdff61089e510c96 t1023
  ["ernest_the_chicken", 314, 0, 153, 9955, ["4 Quest Points", "An Antique Lamp", "500 Coins"]],
  // 43df5a0b411c4901ab06ff923e7afeb3 t4152
  ["misthalin_mystery", 21059, 0, 153, 9955, ["1 Quest Point", "600 Crafting XP", "An Uncut Ruby", "An Uncut Emerald", "An Uncut Sapphire"]],
  // 8cba3165d6734bbf9e73618d277d208e t18913
  ["the_corsair_curse", 273, 0, 154, 5869, ["2 Quest Points", "1,200 Firemaking XP", "Corsair Cove Bank Access"]],
  // 330b02ca0a9646df8d0e97fc3a0cac20 t7925
  ["vampyre_slayer", 1549, 0, 154, 5869, ["3 Quest Points", "4,825 Attack XP"]],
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
