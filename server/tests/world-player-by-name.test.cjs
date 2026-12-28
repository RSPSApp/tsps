// World.getPlayerByName: a repeated lookup finds the player without going through everyone online, and a
// remembered answer never outlives a logout, a reused slot or a rename.
const test = require("node:test");
const assert = require("node:assert/strict");
const { World } = require("../dist/game/World.js");
const { Misc } = require("../dist/util/Misc.js");

const player = (username) => {
  let index = -1, registered = false;
  return {
    getIndex: () => index, setIndex: (value) => { index = value; },
    isRegistered: () => registered, setRegistered: (value) => { registered = value; },
    onAdd() {}, onRemove() {},
    username, getUsername() { return this.username; },
  };
};
/** Puts `names` online for one test and takes them off after it. */
function online(t, ...names) {
  const list = World.getPlayers();
  const added = names.map(player);
  for (const p of added) assert.ok(list.add(p, true));
  t.after(() => { for (const p of [...list]) list.remove(p); });
  return { list, added };
}

test("a repeated lookup formats no names", (t) => {
  const { added } = online(t, ...Array.from({ length: 200 }, (_, i) => `Lookup ${i}`));
  assert.equal(World.getPlayerByName("Lookup 150"), added[150]);
  const format = Misc.formatNameForProtocol;
  let formatted = 0;
  Misc.formatNameForProtocol = (name) => { formatted++; return format.call(Misc, name); };
  t.after(() => { Misc.formatNameForProtocol = format; });
  for (let i = 0; i < 100; i++) assert.equal(World.getPlayerByName("Lookup 150"), added[150]);
  assert.equal(formatted, 0);
});

test("every spelling of a name finds the same player", (t) => {
  const { added } = online(t, "Some Other", "Two Words");
  for (const name of ["Two Words", "two words", "two_words", " TWO  words ", "Two Words"]) assert.equal(World.getPlayerByName(name), added[1], name);
});

test("a player who left is not found, nor is whoever took the slot", (t) => {
  const { list, added } = online(t, "Gone Soon");
  assert.equal(World.getPlayerByName("Gone Soon"), added[0]);
  const slot = added[0].getIndex();
  list.remove(added[0]);
  assert.ok(!World.getPlayerByName("Gone Soon"));
  const next = player("Next One");
  list.releaseHeldSlots();
  list.add(next, true);
  assert.equal(next.getIndex(), slot, "the slot is used again");
  assert.ok(!World.getPlayerByName("Gone Soon"));
  assert.equal(World.getPlayerByName("Next One"), next);
});

test("someone who logs in again is found as who they are now", (t) => {
  const { list, added } = online(t, "Comes Back");
  assert.equal(World.getPlayerByName("Comes Back"), added[0]);
  list.remove(added[0]);
  const again = player("Comes Back");
  list.add(again, true);
  assert.equal(World.getPlayerByName("Comes Back"), again);
});

test("a name that nobody had is found once its player is online", (t) => {
  const { list } = online(t, "Early Bird");
  assert.ok(!World.getPlayerByName("Late Comer"));
  const late = player("Late Comer");
  list.add(late, true);
  assert.equal(World.getPlayerByName("Late Comer"), late);
});

test("a renamed player is found by the new name only", (t) => {
  const { added } = online(t, "Old Name");
  assert.equal(World.getPlayerByName("Old Name"), added[0]);
  added[0].username = "New Name";
  assert.ok(!World.getPlayerByName("Old Name"));
  assert.equal(World.getPlayerByName("New Name"), added[0]);
});

test("a player who was looked up and left is not kept in memory", async (t) => {
  require("node:v8").setFlagsFromString("--expose-gc");
  const collect = require("node:vm").runInNewContext("gc");
  const list = World.getPlayers();
  t.after(() => { for (const p of [...list]) list.remove(p); });
  const left = (() => {
    const p = player("Left Behind");
    list.add(p, true);
    assert.equal(World.getPlayerByName("Left Behind"), p);
    list.remove(p);
    return new WeakRef(p);
  })();
  for (let i = 0; i < 5 && left.deref(); i++) { await new Promise(setImmediate); collect(); }
  assert.ok(left.deref() === undefined);
});
