const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

before(() => {
  h.key = "roving_elves";
  return h.setup([[3222, 3218]]);
});
after(() => h.teardown());

// Bow: normal-world rev 243, 16239b636be34ded8f45b7264502c931 t6627 and 8b0b189ed5934cf3a6957801b7901680 t3093.
// The shield is a consistency check against the awarded item, not a second captured choice.
for (const [option, id, key] of [
  ["Shields are for wimps! Give me the bow!", 23983, "crystal-bow"],
  ["I don't like running and hiding behind mushrooms. Shield please!", 23991, "crystal-shield"],
]) {
  test(`Islwyn shows the same ${key} he gives, once, with 500 charges`, t => {
    const f = h.actor(t, { at: [3222, 3218, 0], stage: 5, done: ["regicide", "waterfall_quest"] });
    const p = f.player;
    const sender = p.getPacketSender();
    const calls = f.calls;
    for (const name of ["sendJingle", "sendInterfacePosition"]) {
      const send = sender[name].bind(sender);
      sender[name] = (...args) => { calls.push({ name, args }); return send(...args); };
    }
    const npcId = h.core.NpcIdentifiers.ISLWYN;
    h.PM.emitCustomEvent("npc-dialogue:choice", { player: p, npcId, option });
    for (let i = 0; i < 2; i++) {
      h.PM.emitCustomEvent("npc-dialogue:action", { player: p, npcId, stepId: "xMZIqj" });
    }
    const reward = p.getInventory().getItems().find(item => item?.getId() === id);
    assert.equal(p.getInventory().getAmount(id), 1);
    assert.deepEqual(reward?.getMetaValue(key), { charges: 500 });
    const model = (153 << 16) | 5;
    const packets = name => calls.filter(c => c.name === name && c.args[0] === model).map(c => c.args.slice(1));
    assert.deepEqual(packets("sendItemOnInterfaces"), [[id, 400]]);
    assert.deepEqual(packets("sendInterfacePosition"), [[77, 127]]);
    assert.deepEqual(calls.filter(c => c.name === "sendJingle").map(c => c.args), [[154, 5869]]);
    assert.deepEqual(calls.filter(c => c.name === "sendString" && c.args[0] &&
      c.args[1] >= model + 4 && c.args[1] <= model + 10).map(c => c.args[0]),
      ["1 Quest Point", "10,000 Strength XP", "Access to Crystal Equipment"]);
  });
}
