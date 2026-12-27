// Real Chambers parties, end-of-raid fades and shutdown saves.
const cox = require("./helpers/cox-party.cjs");
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { World } = require("../dist/game/World");
const STEPS = 49999;
const OPTIONS = 219;
const WHIP = 4151;
/** An elder potion of the raid's, which never leaves it. */
const RAID_ITEM = 20921;

before(() => cox.start());

const outside = ({ player }) => cox.Shared.onMount(player);
const marked = ({ player }) => player.getAttribute(cox.RaidState.ATTR_RAID) != null || player.getAttribute(cox.Shared.ATTR.INSIDE) != null
  || cox.RaidState.leaving.has(player) || cox.RaidState.reloading?.has(player) === true;

/** The leader (and others) inside a raid that waits, the leader beside its steps with the Reload question up. */
async function asked(t, size = 1) {
  const made = await cox.party(t, size, { begin: false });
  for (const { player } of made.clients) player.setAttribute("account:onboarded", true);
  cox.give(made.clients[0], WHIP);
  cox.ticks(12);
  await ask(made.party, made.clients[0]);
  return { ...made, leader: made.clients[0] };
}
async function ask(party, leader) {
  const [steps] = cox.room(party.raid, "RAID_START").templateObjects(STEPS);
  cox.place(leader, cox.beside(party.raid, steps));
  await cox.clickObject(leader, steps, "Reload");
  cox.until(() => leader.player.getPacketSender().isChatboxInterface(OPTIONS));
}
/** "Yes, reload the raid.": the next World tick answers it. */
const answer = ({ connection }) => connection.dispatch([{ type: "dialogue_continue", widgetId: (OPTIONS << 16) | 1, childIndex: 1 }]);

function assertOut(client, party, old, message) {
  assert.equal(outside(client), true, `${message}: on the mountain, not at ${cox.at(client)}`);
  assert.equal(marked(client), false, `${message}: nothing left of the raid`);
  assert.equal(client.player.getPrivateArea() == null, true, `${message}: on no raid's map`);
  assert.deepEqual([old.destroyed, old.map.isDestroyed()], [true, true], `${message}: the old raid is gone`);
}

async function lateTake(t) {
  const { raid: old, party, leader, clients: [, second] } = await asked(t, 2);
  cox.give(second, WHIP);
  cox.give(second, RAID_ITEM);
  // The leader's answer drops it, and the second's own click on the same tick takes it up.
  t.after(() => { World.nextPlayerOrderShuffleCycle = 0; });
  World.playerProcessOrder = [...new Set([leader.player, second.player, ...World.playerProcessOrder])];
  World.nextPlayerOrderShuffleCycle = Infinity;
  await answer(leader);
  const [x, y] = cox.at(second);
  await second.connection.dispatch([{ type: "ground_item_action", itemId: RAID_ITEM, x, y, option: "Take" }]);
  cox.ticks(1);
  assert.equal(cox.amount(second, RAID_ITEM), 1, "taken up");
  return { second, party, old };
}

test("a raid item taken by someone else as a reload puts them out stays in the old raid", async (t) => {
  const { second, party, old } = await lateTake(t);
  cox.ticks(8);
  assertOut(second, party, old, "the other");
  assert.deepEqual([cox.amount(second, RAID_ITEM), cox.amount(second, WHIP)], [0, 1]);
});

async function shutdown(client, displacedTo) {
  const { PLAYER_PERSISTENCE: persistence } = require("../dist/game/GameConstants").GameConstants;
  World.savePlayers("shutdown");
  await persistence.flush();
  // A shutdown has no later logout write. Keep the flushed row through disconnect.
  const save = persistence.save;
  persistence.save = () => {};
  try { await cox.logout(client); } finally { persistence.save = save; }
  if (!displacedTo) return cox.comeBack(client);
  // Another feature moved the saved position after serialization. Keep the original attribute place.
  const load = persistence.load;
  persistence.load = function (name) {
    const row = load.call(this, name);
    if (name === client.name) row.setPosition(displacedTo);
    return row;
  };
  try { return cox.comeBack(client); } finally { persistence.load = load; }
}

for (const route of ["server move", "spell", "tablet", "death", "move after save"]) {
  test(`shutdown after raid destruction keeps the destination (${route})`, async (t) => {
    const { second } = await lateTake(t);
    const { player, connection } = second;
    const varrock = new cox.core.Location(3213, 3424, 0);
    if (route === "server move") player.moveTo(varrock);
    // Cancel the pending fade so the teleport itself is the first move off the old map.
    if (route === "spell" || route === "tablet") cox.core.TaskManager.cancelTasks(player);
    if (route === "spell") {
      const { widgetId } = cox.core.CacheDefinitions.getSpellByName("Varrock Teleport");
      for (const [rune, amount] of [[556, 3], [554, 1], [563, 1]]) cox.give(second, rune, amount);
      await connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, buttonNum: 1, slot: -1, itemId: -1 }]);
    }
    if (route === "tablet") {
      const tablet = 8007;
      cox.give(second, tablet);
      const slot = player.getInventory().getSlotForItemId(tablet);
      await connection.dispatch([{ type: "inventory_action", itemId: tablet, slot, widgetId: 3214, option: "Break" }]);
    }
    if (route === "death") {
      // A death before release belongs to the raid and respawns on the mountain.
      cox.until(() => !cox.RaidState.leaving.has(player));
      player.setHitpoints(0);
      player.appendDeath();
      cox.until(() => player.getHitpoints() > 0 && !player.isFinishingDeath());
      assert.deepEqual(cox.at(second), [3222, 3218, 0]);
    } else if (route !== "move after save") {
      cox.until(() => {
        const [x, y, z] = cox.at(second);
        return Math.abs(x - 3213) < 8 && Math.abs(y - 3424) < 8 && z === 0;
      });
    }
    const displaced = route === "move after save";
    const destination = displaced ? [3213, 3424, 0] : cox.at(second);
    let back = await shutdown(second, displaced ? varrock : undefined);
    for (let login = 1; login <= 2; login++) {
      assert.deepEqual([cox.at(back), cox.amount(back, WHIP), cox.amount(back, RAID_ITEM), marked(back)],
        [destination, 1, 0, false], `login ${login}`);
      if (login === 1) {
        await cox.logout(back);
        back = cox.comeBack(back);
      }
    }
  });
}

test("a save made before a raid has put someone out brings nothing of the raid's back", async (t) => {
  t.after(() => { World.nextPlayerOrderShuffleCycle = 0; });
  const take = ({ connection }, [x, y]) => connection.dispatch([{ type: "ground_item_action", itemId: RAID_ITEM, x, y, option: "Take" }]);
  for (const [who, end] of [
    ["the reloading leader", async ({ leader }) => answer(leader)],
    ["the other at a reload", async ({ leader }) => answer(leader)],
    ["a leader whose reload disbands the party", async ({ party, leader }) => { party.members = () => []; await answer(leader); }],
    ["the other as the leader leaves the channel", async ({ leader }) => leader.connection.dispatch([{ type: "friends_chat_action", action: { action: "leave" } }])],
  ]) {
    const made = await asked(t, 2);
    const { raid: old, leader, clients: [, second] } = made;
    const client = who.startsWith("the other") ? second : leader;
    if (client === second) cox.give(second, WHIP);
    cox.give(client, RAID_ITEM);
    World.playerProcessOrder = [...new Set([leader.player, second.player, ...World.playerProcessOrder])];
    World.nextPlayerOrderShuffleCycle = Infinity;
    await end(made);
    await take(client, cox.at(client));
    cox.ticks(1);
    assert.deepEqual([old.destroyed, cox.amount(client, RAID_ITEM), old.map.contains(client.player.getLocation())], [true, 1, true], `${who}: taken up, not out yet`);
    const back = await shutdown(client);
    assert.deepEqual([cox.amount(back, RAID_ITEM), cox.amount(back, WHIP), outside(back), marked(back)], [0, 1, true, false], who);
  }
});

test("a pre-change unmarked instance save still round trips through Lumbridge with both items", async (t) => {
  const { leader } = await asked(t);
  cox.give(leader, RAID_ITEM);
  await answer(leader);
  const [x, y] = cox.at(leader);
  await leader.connection.dispatch([{ type: "ground_item_action", itemId: RAID_ITEM, x, y, option: "Take" }]);
  cox.ticks(1);
  assert.equal(cox.amount(leader, RAID_ITEM), 1);
  // Reproduce the old wait-1 row with the real serializer, before login can see it.
  leader.player.setAttribute(cox.Shared.ATTR.INSIDE, null);
  let back = await shutdown(leader);
  for (let login = 1; login <= 2; login++) {
    assert.deepEqual([cox.at(back), cox.amount(back, WHIP), cox.amount(back, RAID_ITEM), marked(back)],
      [[3222, 3218, 0], 1, 1, false]);
    if (login === 1) {
      await cox.logout(back);
      back = cox.comeBack(back);
    }
  }
});

// Main's Chambers classifier plus all three antipoisons in cache enum 1666.
// Exercise every dose and the non-storage items too, in batches that fit a pack.
const range = (first, last) => Array.from({ length: last - first + 1 }, (_, i) => first + i);
const supplies = [...range(25754, 25765), ...range(20799, 20801), ...range(20853, 20898),
  ...range(20900, 20996), ...range(21036, 21042)];
const kept = [WHIP, 995, 20997, 20899]; // coins, twisted bow and dark journal

for (const save of [false, true]) {
  test(`all raid supplies including antipoisons stay behind on ${save ? "shutdown recovery" : "ejection"}`, async (t) => {
    for (let i = 0; i < supplies.length; i += 24) {
      const batch = supplies.slice(i, i + 24);
      const { leader, clients: [, second] } = await asked(t, 2);
      await answer(leader);
      cox.ticks(1);
      // After the initial sweep, before the fade lands.
      for (const id of [...kept, ...batch]) {
        cox.give(second, id);
        assert.equal(cox.amount(second, id), 1, `held ${id}`);
      }
      const out = save ? await shutdown(second) : second;
      cox.ticks(6);
      assert.equal(outside(out), true);
      assert.deepEqual(batch.filter((id) => cox.amount(out, id)), []);
      assert.deepEqual(kept.map((id) => cox.amount(out, id)), [1, 1, 1, 1]);
    }
  });
}

/** Beside the mountain's entrance, warned, in a party whose raid is not built yet. */
async function atEntrance(t) {
  const { party, clients: [leader] } = await cox.party(t, 1, { begin: false });
  party.raid.destroy("empty");
  cox.ticks(6);
  leader.player.setAttribute(cox.Shared.ATTR.WARNED, true);
  const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
  const door = MapObjects.getObjectsAt(new cox.core.Location(1232, 3573, 0), null).find((found) => found.getId() === cox.Shared.OBJECT.ENTRANCE);
  cox.place(leader, cox.beside({ map: null }, door));
  return { party, leader, door };
}

/** A shove one tile east that lands `ticks` from now. */
function shove({ player }, ticks = 5) {
  const { ForceMovement } = require("../dist/game/model/ForceMovement");
  const { ForceMovementTask } = require("../dist/game/task/impl/ForceMovementTask");
  const { TaskManager } = require("../dist/game/task/TaskManager");
  const { Location } = cox.core;
  TaskManager.submit(new ForceMovementTask(player, ticks, new ForceMovement(player.getLocation().clone(), new Location(1, 0, 0), 0, 150, 1, 819)));
}


test("a pending shove at the mountain entrance lands outside", async (t) => {
  const { party, leader, door } = await atEntrance(t);
  await cox.clickObject(leader, door, "Enter");
  cox.ticks(1);
  const [x, y, z] = cox.at(leader);
  shove(leader);
  cox.ticks(16);
  assert.deepEqual(cox.at(leader), [x + 1, y, z]);
  assert.equal(marked(leader), false);
  assert.ok(!party.raid);
});

test("a Guardian shove lands in the room but cannot pull a relocated player back", async (t) => {
  const { raid, clients: [client] } = await cox.party(t, 1, { challenge: true });
  const room = cox.room(raid, "GUARDIANS");
  const { player } = client;
  for (const relocate of [false, true]) {
    player.moveTo(room.behind[0]);
    room.knockBack(player, 0);
    const offset = player.getForceMovement().getEnd();
    const [x, y, z] = cox.at(client);
    if (relocate) player.moveTo(new cox.core.Location(3213, 3424, 0));
    cox.ticks(1);
    assert.deepEqual(cox.at(client), relocate ? [3213, 3424, 0] : [x + offset.getX(), y + offset.getY(), z]);
    assert.equal(player.getForceMovement() == null, true);
  }
});

test("a forced movement of someone a reload puts out doesn't land either", async (t) => {
  const { raid: old, party, leader, clients: [, second] } = await asked(t, 2);
  await answer(leader);
  cox.ticks(1);
  shove(second);
  cox.ticks(16);
  assertOut(second, party, old, "the other");
  assert.deepEqual(cox.at(second), [cox.Shared.OUTSIDE.x, cox.Shared.OUTSIDE.y, cox.Shared.OUTSIDE.z]);
});


for (const ticks of [1, 2, 5]) {
  test(`a ${ticks}-tick raid shove cannot undo relocation before or after ejection`, async (t) => {
    for (const wait of [0, 1, 2, 3, 4, 8, 9]) {
      const { leader } = await asked(t);
      await answer(leader);
      cox.ticks(wait);
      // The mountain detour on main has no raid shove during waits 2-4.
      if (!leader.player.getPrivateArea()?.raid) continue;
      shove(leader, ticks);
      leader.player.moveTo(new cox.core.Location(3213, 3424, 0));
      for (let n = 0; n < 15; n++) {
        cox.ticks(1);
        assert.deepEqual(cox.at(leader), [3213, 3424, 0], `wait ${wait}, tick ${n + 1}`);
      }
      assert.equal(marked(leader), false);
    }
  });
}

test("a forced movement begun after being moved away lands there", async (t) => {
  for (const wait of [1, 2]) {
    const { leader } = await asked(t);
    await answer(leader);
    cox.ticks(wait);
    leader.player.moveTo(new cox.core.Location(3213, 3424, 0));
    shove(leader);
    cox.ticks(18);
    assert.deepEqual([cox.at(leader), marked(leader)], [[3214, 3424, 0], false], `${wait} ticks after the answer`);
  }
});
