// Horror from the Deep: leaving a fight, a doorway or the climb down on each tick, by every way out, with real packets.
// Ours: no public recording shows any of them. The talks are in horror-from-the-deep-stale-lines.test.cjs, the bosses'
// arrivals in horror-from-the-deep-arrivals.test.cjs and the jump over the bridge in horror-from-the-deep-bridge.test.cjs.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./horror-from-the-deep-harness.cjs");
const { h, alone, enter, where, world, until, bosses, action, clickLoc, varbit, NPC, FLAG, BRIDGES, REPAIRED, BUSY, JOSSIK, JR_STEP, MOTHER_STEP } = H;

before(H.setup);
after(() => h.teardown());

const press = (f, widgetId, slot = -1) => f.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, slot, buttonNum: 1 }]);
const EXITS = {
  "a teleport spell": { away: true, prepare: (f) => { for (const [item, amount] of [["LAW_RUNE", 1], ["AIR_RUNE", 3], ["FIRE_RUNE", 1]]) f.player.getInventory().adds(H.idOf(item), amount); },
    leave: (f) => press(f, h.core.CacheDefinitions.getSpellByName("Varrock Teleport").widgetId) },
  "a teleport tablet": { away: true, prepare: (f) => f.player.getInventory().adds(H.idOf("VARROCK_TELEPORT"), 1), leave: (f) => {
    const itemId = H.idOf("VARROCK_TELEPORT");
    return f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: f.player.getInventory().getSlotForItemId(itemId), itemId, option: "Break" }]);
  } },
  "moved away": { away: true, leave: (f) => H.moveTo(f, H.VARROCK) },
  "a real death": { away: true, leave: (f) => { f.player.setHitpoints(0); f.player.appendDeath(); } },
  "a logout": { gone: true, leave: (f) => { h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }); f.player.setRegistered(false); h.core.TaskManager.cancelTasks(f.player); } },
  "a walk": { leave: (f) => { const [x, y] = where(f); return H.walk(f, [x - 1, y]); } },
  Escape: { leave: (f) => f.connection.dispatch([{ type: "interface_close" }]) },
  "the run orb": { leave: (f) => f.connection.dispatch([{ type: "varp_transmit", varpId: 173, value: 1 }]) },
  "an emote": { leave: (f) => f.connection.dispatch([{ type: "emote", index: 0, loop: false }]) },
  "another chat": { leave: (f) => f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, "Another matter."))) },
  "a side tab's emote": { leave: (f) => press(f, (216 << 16) | 2, 2) },
};
const FIGHTS = { "the dagannoth": { stage: 4, step: JR_STEP, arrival: 8 }, "the mother": { stage: 5, step: MOTHER_STEP, arrival: 9 } };
const arrowGone = (f) => f.sent.findLast(({ name }) => /^sendEntityHint/.test(name))?.name === "sendEntityHintRemoval";
const remove = (f) => { for (const boss of bosses(f)) h.core.World.getNpcs().remove(boss); };

for (const [name, { stage, step, arrival }] of Object.entries(FIGHTS)) {
  test(`leaving the fight with ${name}: whoever leaves the cave ends it, whoever stays fights on`, async () => {
    const faults = [];
    for (const [how, exit] of Object.entries(EXITS)) for (const tick of [1, 2, 5]) await alone(async (own) => {
      const f = enter(own, { stage, flags: REPAIRED | FLAG.WALL, at: JOSSIK });
      exit.prepare?.(f);
      action(f, NPC.JOSSIK_HURT, step);
      world(f, arrival + tick);
      await exit.leave(f);
      for (let i = 0; i < 16; i++) { world(f); if (!exit.away) f.player.setHitpoints(99); }
      const wrong = (what) => faults.push(`${how} on tick ${tick}: ${what}`);
      if (exit.away || exit.gone) {
        if (bosses(f).length) wrong("its boss is still there");
        if (exit.away && !arrowGone(f)) wrong("the arrow is still up");
      } else if (bosses(f).length !== 1) wrong("the boss has gone");
      if (h.stage(f) !== stage) wrong(`stage ${h.stage(f)}`);
      if (varbit(f, BUSY) !== 0) wrong("busy");
      remove(f);
    });
    assert.deepEqual(faults, []);
  });

  test(`${name} dying as the player dies: the kill counts, and the death takes the player`, async () => {
    for (const late of [0, 1, 2]) await alone(async (own) => {
      const f = enter(own, { stage, flags: REPAIRED | FLAG.WALL, at: JOSSIK });
      action(f, NPC.JOSSIK_HURT, step);
      world(f, arrival + 2);
      const [boss] = bosses(f);
      boss.getCombat().addDamage(f.player, boss.getHitpoints());
      boss.setHitpoints(0);
      world(f, late);
      f.player.setHitpoints(0);
      f.player.appendDeath();
      until(f, () => h.stage(f) !== stage, 12, world);
      assert.equal(h.stage(f), stage === 4 ? 5 : 10);
      if (late < 2) assert.deepEqual(where(f), JOSSIK, "not carried off while dying");
      assert.equal(h.shown(f), null, "and no talk over it");
      assert.ok(arrowGone(f));
      remove(f);
    });
  });
}

test("the other doorway stays shut for a player who died, logged out or began a teleport on the tick of the crossing", async () => {
  const opened = [], faults = [];
  h.PM.createApi("hftd-doorway-test").onCustomEvent("door:open", ({ player }) => opened.push(player));
  const { TeleportHandler, TeleportType, Location } = h.core;
  const leaves = { "a teleport": (f) => TeleportHandler.teleport(f.player, new Location(...H.VARROCK), TeleportType.NORMAL, false),
    "a forced move": (f) => H.shove(f), "a real death": EXITS["a real death"].leave, "a logout": EXITS["a logout"].leave, nothing: () => {} };
  for (const [at, tile, over] of [[H.DOORSTEP, [2509, 3636], [2445, 4595, 0]], [[2445, 4596, 0], [2445, 4596], [2509, 3636, 0]]]) {
    for (const [how, leave] of Object.entries(leaves)) await alone(async (own) => {
      const f = enter(own, { stage: 2, flags: BRIDGES | FLAG.KEY_GIVEN | FLAG.DOOR, at });
      opened.length = 0;
      await clickLoc(f, 4577, tile);
      until(f, () => where(f).join() === over.join(), 4);
      assert.deepEqual([where(f), opened.length], [over, 0], "over, and the doorway not open yet");
      leave(f);
      h.ticks(f, 3);
      if (how === "a forced move") {
        h.ticks(f, 4);
        if (where(f).join() !== [over[0] + 2, over[1], over[2]].join()) faults.push(`${how} at ${at}: ended at ${where(f)}`);
      }
      if (opened.length !== (how === "nothing" ? 1 : 0)) faults.push(`${how} at ${at}: opened ${opened.length} times`);
    });
  }
  assert.deepEqual(faults, []);
});

const strike = (f) => {
  const [boss] = bosses(f);
  boss.getCombat().addDamage(f.player, boss.getHitpoints());
  boss.setHitpoints(0);
};
for (const [name, { stage, step, arrival }] of Object.entries(FIGHTS)) {
  test(`a forced move in the fight with ${name} leaves the boss there; one as it dies is finished first`, async (t) => {
    const f = enter(t, { stage, flags: REPAIRED | FLAG.WALL, at: JOSSIK });
    f.player.setHitpoints(99);
    action(f, NPC.JOSSIK_HURT, step);
    world(f, arrival + 2);
    const [x, y, z] = where(f);
    H.shove(f, [1, 0], 3);
    for (let i = 0; i < 5; i++) { world(f); f.player.setHitpoints(99); }
    assert.deepEqual([where(f), bosses(f).length], [[x + 1, y, z], 1]);
    strike(f);
    H.shove(f, [-1, 0], 12);
    until(f, () => h.stage(f) !== stage, 11, world);
    assert.equal(h.stage(f), stage === 4 ? 5 : 10, "the kill counts");
    assert.ok(f.player.getForceMovement() != null, "still on the way");
    assert.equal(h.shown(f), null);
    until(f, () => f.player.getForceMovement() == null, 15, world);
    if (stage === 5) await f.connection.dispatch([{ type: "interface_close" }]);
    world(f, 3);
    assert.deepEqual(where(f), [x, y, z], "not carried off");
    assert.equal(h.shown(f), null, "and no talk");
  });
}

test("the scroll closed during a forced move brings no talk", async (t) => {
  for (const moved of [false, true]) await alone(async (own) => {
    const f = enter(own, { stage: 5, flags: REPAIRED | FLAG.WALL, at: JOSSIK });
    f.player.setHitpoints(99);
    action(f, NPC.JOSSIK_HURT, MOTHER_STEP);
    world(f, 12);
    strike(f);
    until(f, () => f.player.getInterfaceId() === 153, 15, world);
    if (moved) H.shove(f, [1, 0]);
    await f.connection.dispatch([{ type: "interface_close" }]);
    h.ticks(f, 8);
    assert.equal(h.shown(f) === null, moved);
  });
});

const CROSSINGS = {
  "the doorway into the lighthouse": { stage: 2, at: H.DOORSTEP, id: 4577, tile: [2509, 3636], to: [2445, 4596, 0] },
  "the doorway out of it": { stage: 2, at: [2445, 4596, 0], id: 4577, tile: [2445, 4596], to: [2509, 3635, 0] },
  "the ladder down to the cave": { stage: 4, at: [2446, 4604, 0], id: 4383, tile: [2445, 4604], to: [2518, 4618, 0] },
  "the ladder up from it": { stage: 4, at: [2518, 4618, 0], id: 4412, tile: [2519, 4618], to: [2446, 4604, 0] },
  "the inner ladder down": { stage: 4, at: [2515, 4629, 0], id: 4485, tile: [2515, 4630], to: [2515, 4632, 0] },
  "the inner ladder up": { stage: 4, at: [2515, 4632, 0], id: 4413, tile: [2515, 4631], to: [2515, 4629, 0] },
  "the jump over the bridge": { stage: 1, flags: FLAG.BRIDGE_LEFT, at: [2596, 3608, 0], id: 4615, tile: [2596, 3608], to: [2599, 3608, 0] },
  "the strange wall's door": { stage: 4, at: [2516, 4626, 0], id: 4545, tile: [2516, 4627], to: [2516, 4627, 0] },
};
for (const [name, { stage, flags, at, id, tile, to }] of Object.entries(CROSSINGS)) {
  test(`${name}, left on each tick: nobody is pulled back or left held`, async (t) => {
    const faults = [];
    if (id === 4615) t.mock.method(Math, "random", () => 0); // a good jump
    for (const [how, exit] of Object.entries(EXITS)) for (let tick = 0; tick <= 4; tick++) await alone(async (own) => {
      const f = enter(own, { stage, flags: flags ?? (stage === 4 ? REPAIRED | FLAG.WALL : BRIDGES | FLAG.KEY_GIVEN | FLAG.DOOR | FLAG.WALL), at });
      exit.prepare?.(f);
      await clickLoc(f, id, tile);
      h.ticks(f, tick);
      await exit.leave(f);
      if (how === "moved away") {
        h.ticks(f, 10);
        if (where(f).join() !== H.VARROCK.join()) faults.push(`${how} on tick ${tick}: at ${where(f)}`);
      } else h.ticks(f, 12);
      if (f.player.getHitpoints() > 0 && f.player.getMovementQueue().isMovementBlocked() && !f.player.isTeleportingReturn()) faults.push(`${how} on tick ${tick}: held`);
      if (!exit.away && !exit.gone && how !== "a walk" && where(f).join() !== to.join()) faults.push(`${how} on tick ${tick}: ended at ${where(f)}`);
      if (h.stage(f) !== stage) faults.push(`${how} on tick ${tick}: stage ${h.stage(f)}`);
    });
    assert.deepEqual(faults, []);
  });
}
