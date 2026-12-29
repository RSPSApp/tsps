// Run after `yarn build`: node --test tests/temple-of-ikov-interrupts.test.cjs
//
// Temple of Ikov's timed scenes, each cut short on each of its ticks: by a real spell or tablet teleport, a real death,
// a logout or the player's tasks being cancelled. Real packets, every plugin, the real map, the whole world turn.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { PluginManager } = require("../dist/plugins/PluginManager");

const AWAY = [3222, 3222, 0], FIRE_WARRIOR = 3448;
const CAMERA = ["sendCameraMoveTo", "sendCameraLookAt", "sendCameraReset"];
/** Longer than any scene here, any teleport and a death with its respawn. */
const LONG_ENOUGH = 30;
const SCENE_END = 16;
let core, TeleportHandler, TeleportType;

before(async () => {
  h.key = "temple_of_ikov";
  // The world's own turns land stars, which would be written over the saved ones.
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
  await h.setup([[2646, 9870], [3222, 3222], [2655, 9876], [2638, 9906], [2671, 9804], [2665, 9855], [2682, 9849], [2661, 9815], [2649, 9828], [3122, 3484]], { definitions: true });
  ({ core } = h);
  ({ TeleportHandler } = require("../dist/game/model/teleportation/TeleportHandler"));
  ({ TeleportType } = require("../dist/game/model/teleportation/TeleportType"));
});
after(() => h.teardown());

const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const teleport = (type) => (f) => TeleportHandler.teleport(f.player, new core.Location(...AWAY), TeleportType[type], false);
const INTERRUPTS = {
  "a teleport spell": teleport("NORMAL"),
  "a teleport tablet": teleport("TELE_TAB"),
  "a death": (f) => { f.died = true; f.player.setHitpoints(0); f.player.appendDeath(); },
  "their tasks cancelled": (f) => core.TaskManager.cancelTasks(f.player),
  "a logout": (f) => { f.player.onLogout(); core.World.getPlayers().remove(f.player); f.gone = true; },
};

/** An actor whose camera packets are kept. */
function actor(t, options) {
  const f = h.actor(t, { done: [], ...options });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  f.camera = [];
  const sender = f.player.getPacketSender();
  for (const name of CAMERA) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { f.camera.push({ tick: f.tick, name }); return send(...args); };
  }
  f.player.moveTo(f.player.getLocation().clone()); // placed as a login is, so the NPCs around them are theirs to see
  h.ticks(f, 3);
  return f;
}
/** Takes an actor and everything of theirs out of the world before the next one comes. */
function leave(f) {
  if (!f.gone) INTERRUPTS["a logout"](f);
  for (const npc of [...core.World.getNpcs()].filter((npc) => npc && (npc.getOwner?.() === f.player || f.npcs.includes(npc)))) core.World.getNpcs().remove(npc);
}
// The world's own turn, not the harness's short one: the NPCs near the player, hits and approaches are its too.
const tick = h.tick = (f) => { f.tick++; core.World.process(); };
const ticks = (f, count) => { for (let i = 0; i < count; i++) tick(f); };
const sent = (f, name) => f.camera.filter((call) => call.name === name);

/** Nothing of a scene holds the player afterwards, and a camera that was moved has come back: once, but for a respawn's own reset. */
function letGo(f, how) {
  if (sent(f, "sendCameraMoveTo").length && !f.gone) {
    assert.equal(f.camera.at(-1).name, "sendCameraReset", `${how}: the camera is back, and stays back`);
    if (!f.died) assert.equal(sent(f, "sendCameraReset").length, sent(f, "sendCameraMoveTo").length, `${how}: once`);
  }
  assert.equal(f.player.getForceMovement() == null, true, `${how}: no forced move left`);
  if (f.gone) return;
  assert.equal(f.player.getAttribute("agility.obstacle") == null, true, `${how}: not busy`);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${how}: free to walk`);
  assert.equal(f.player.busy(), false, `${how}: free to act`);
}

const fireWarriorOf = (f) => [...core.World.getNpcs()].find((npc) => npc?.getId() === FIRE_WARRIOR && npc.getOwner() === f.player);
const openDoor = (f) => f.connection.dispatch([{ type: "object_option", id: 93, x: 2646, y: 9870, clickType: 1 }]);

/** The Fire Warrior's door opened, on the tick its camera moves. */
async function atTheDoor(t) {
  const f = actor(t, { stage: 30, at: [2646, 9870, 0] });
  await openDoor(f);
  for (let i = 0; i < 5 && !f.camera.length; i++) tick(f);
  assert.equal(sent(f, "sendCameraMoveTo").length, 1, "the camera has moved");
  f.began = f.tick;
  return f;
}
/** The door scene for `after` ticks, checked to have come as far as it should: his first line turns the camera at 3, his blast at 5. */
function playDoor(f, after) {
  ticks(f, after);
  assert.equal(sent(f, "sendCameraLookAt").length, 2 + (after >= 3) + (after >= 5), `the scene plays, tick ${after}`);
  assert.equal(at(f)[1], after < 8 ? 9870 : 9869, `the knock-back, tick ${after}`);
}
const resetAt = (f) => sent(f, "sendCameraReset")[0]?.tick - f.began;

test("the Fire Warrior's door, left alone: the camera is back ten ticks on", async (t) => {
  const f = await atTheDoor(t);
  ticks(f, LONG_ENOUGH);
  letGo(f, "left alone");
  assert.equal(resetAt(f), 10); // 20d69018 t920-930
  assert.deepEqual(at(f), [2646, 9869, 0]);
});

for (const [how, interrupt] of Object.entries(INTERRUPTS)) {
  test(`the Fire Warrior's door, cut short by ${how} on every tick`, async (t) => {
    for (let after = 0; after <= 9; after++) {
      const f = await atTheDoor(t), name = `${how} on tick ${after}`;
      playDoor(f, after);
      interrupt(f);
      const landing = { "a teleport spell": 3, "a teleport tablet": 4 }[how];
      ticks(f, LONG_ENOUGH);
      letGo(f, name);
      if (f.gone) { assert.equal(fireWarriorOf(f) === undefined, true, `${name}: no Fire Warrior left`); leave(f); continue; }
      if (landing) assert.ok(resetAt(f) <= Math.min(10, after + landing), `${name}: the camera is back by the landing, not ${resetAt(f)}`);
      if (how === "a death") assert.ok(resetAt(f) <= after + 1, `${name}: the camera is back at once, not ${resetAt(f)}`);
      if (how === "their tasks cancelled") {
        assert.equal(resetAt(f), after, `${name}: the camera is back at once`);
        assert.equal(at(f)[1], after < 8 ? 9870 : 9869, name);
        const npc = fireWarriorOf(f);
        assert.equal(npc === undefined, after === 0, `${name}: he is there once he has appeared`);
        assert.equal(npc?.getCombat().getTarget() == null, true, `${name}: and waits`);
        leave(f);
        continue;
      }
      assert.equal(fireWarriorOf(f) === undefined, true, `${name}: no Fire Warrior left`);
      if (landing) assert.deepEqual(at(f), AWAY, name);
      // Nothing of the old scene is in the way of the next one.
      f.player.moveTo(new core.Location(2646, 9870, 0));
      ticks(f, 2);
      f.camera.length = 0;
      await openDoor(f);
      ticks(f, LONG_ENOUGH);
      assert.deepEqual([sent(f, "sendCameraMoveTo").length, sent(f, "sendCameraReset").length], [1, 1], `${name}: the door plays again`);
      assert.equal(fireWarriorOf(f) !== undefined, true, `${name}: with him`);
      leave(f);
    }
  });
}

test("the Fire Warrior's door: a step south is not his knock-back, on any tick", async (t) => {
  for (let after = 0; after <= 6; after++) {
    const f = await atTheDoor(t), name = `tick ${after}`;
    playDoor(f, after);
    await f.connection.dispatch([{ type: "move", worldX: 2646, worldY: 9869, modifierFlags: 0, run: false }]);
    let left;
    for (let i = 0; i < LONG_ENOUGH; i++) {
      tick(f);
      if (left === undefined && at(f)[1] === 9869) left = f.tick - f.began;
    }
    letGo(f, name);
    // On tick 6 the knock-back has them before the click does.
    assert.deepEqual([left, resetAt(f)], after < 6 ? [after + 1, after + 2] : [8, 10], `${name}: the camera is back the tick after their step`);
    assert.deepEqual(at(f), [2646, 9869, 0]);
    leave(f);
  }
});

test("the Fire Warrior's door: a knock-back stopped early gives the camera back", async (t) => {
  const f = await atTheDoor(t);
  for (let i = 0; i < 12 && f.player.getForceMovement() == null; i++) tick(f);
  assert.equal(f.tick - f.began, 7);
  f.player.setForceMovement(null);
  ticks(f, LONG_ENOUGH);
  letGo(f, "stopped early");
  assert.equal(resetAt(f), 8);
});

test("the Fire Warrior's door: his death in the scene ends it", async (t) => {
  for (const after of [2, 4, 6, 8]) {
    const f = await atTheDoor(t);
    playDoor(f, after);
    const npc = fireWarriorOf(f);
    core.CombatFactory.addPendingHit(new core.PendingHit(f.player, npc, core.CombatFactory.getMethod(f.player),
      { statusDamage: true, damage: npc.getHitpoints(), handleAfterHitEffects: false }));
    ticks(f, LONG_ENOUGH);
    letGo(f, `he dies on tick ${after}`);
    assert.equal(h.stage(f), 40);
    leave(f);
  }
});

const click = (f, id, [x, y], clickType = 1) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
const boxOf = (f) => f.player.getPacketSender().getChatboxGroupId();
const ownLocs = (f, [x, y]) => core.ObjectManager.objectsAt(new core.Location(x, y, 0)).filter((object) => object.getOwner() === f.player);
async function until(f, done) {
  for (let i = 0; i < 20 && !done(); i++) tick(f);
  assert.ok(done(), "the scene has begun");
}

/** A player who may ask for the staff on its table, with a Guardian by it. */
async function atTheStaff(t, from) {
  const f = actor(t, { stage: 60, at: from });
  for (const set of ["setMaxLevel", "setCurrentLevel"]) f.player.getSkillManager()[set](core.Skill.HITPOINTS, 99, false);
  f.player.setHitpoints(99);
  const guardian = f.guardian = h.spawn(f, 3446, [2639, 9911, 0]);
  const { ItemOnGround, State } = require("../dist/game/entity/impl/grounditem/ItemOnGround");
  const staff = new ItemOnGround(State.SEEN_BY_EVERYONE, null, new core.Location(2638, 9906, 0),
    new core.Item(core.ItemIdentifiers.STAFF_OF_ARMADYL, 1), false, 100, null, true);
  core.ItemOnGroundManager.register(staff);
  t.after(() => core.ItemOnGroundManager.deregister(staff));
  f.said = [];
  const forceChat = guardian.forceChat.bind(guardian), attack = guardian.getCombat().attack.bind(guardian.getCombat());
  guardian.forceChat = (text) => { f.said.push(text); return forceChat(text); };
  f.attacks = [];
  guardian.getCombat().attack = (target) => { f.attacks.push({ tick: f.tick, hp: target.getHitpoints(), serial: target.getTeleportSerial() }); return attack(target); };
  await new Promise((resolve) => setTimeout(resolve, 320)); // the 300 ms between two pickups
  f.take = () => f.connection.dispatch([{ type: "ground_item_action", itemId: core.ItemIdentifiers.STAFF_OF_ARMADYL, x: 2638, y: 9906, option: "Take" }]);
  return f;
}

/**
 * [scene, its ticks, how it starts, what must hold after it was cut short]. `begin` returns on the scene's first tick.
 * Every scene must also let go of the player (`letGo`), leave no box up over a teleport or a death, and keep them where
 * the interruption put them.
 */
const SCENES = [
  ["Winelda's teleport", 12, async (t) => {
    const f = actor(t, { stage: 40, at: [2655, 9877, 0] });
    f.player.getInventory().add(new core.Item(core.ItemIdentifiers.LIMPWURT_ROOT, 20), false);
    await h.talk(f, h.spawn(f, 3447, [2655, 9876, 0]));
    for (let i = 0; i < 12 && !f.camera.length; i++) await h.continueLine(f);
    assert.ok(f.camera.length, "the scene has begun");
    return f;
  }, (f, how, name) => {
    assert.equal(h.stage(f), 60, `${name}: she has her roots`);
    if (how === "a logout") assert.deepEqual(at(f), [2664, 9876, 0], `${name}: saved across the lava`);
  }],
  ["the Guardian's turn on the player", 3, async (t) => {
    const f = await atTheStaff(t, [2638, 9907, 0]);
    await f.take();
    await until(f, () => f.said.length > 0);
    f.serial = f.player.getTeleportSerial();
    return f;
  }, (f, how, name, after) => {
    if (how === "their tasks cancelled") return; // still there for the Guardian to fight
    if (after === 0) assert.equal(f.attacks.length, 0, `${name}: it does not turn on them`);
    assert.ok(f.attacks.every(({ hp, serial }) => hp > 0 && serial === f.serial), `${name}: it turns on nobody dead or gone`);
    assert.equal(f.guardian.getCombat().getTarget() === f.player, false, `${name}: and leaves them be`);
  }],
  ["the lever on its bracket", 7, async (t) => {
    const f = actor(t, { stage: 10, at: [2671, 9805, 0] }), { LEVER } = core.ItemIdentifiers;
    f.player.getInventory().add(new core.Item(LEVER, 1), false);
    await f.connection.dispatch([{ type: "item_on_object", widgetId: core.Inventory.INTERFACE_ID, objectId: 86, x: 2671, y: 9804,
      itemId: LEVER, slot: f.player.getInventory().getSlotForItemId(LEVER) }]);
    await until(f, () => h.shown(f));
    await h.continueLine(f);
    await until(f, () => ownLocs(f, [2671, 9804]).length === 1);
    await click(f, 87, [2671, 9804]);
    await until(f, () => f.player.getAttribute("agility.obstacle") != null);
    return f;
  }, (f, how, name) => {
    if (how !== "their tasks cancelled") assert.equal(ownLocs(f, [2671, 9804]).length, 0, `${name}: the bracket is as it was`);
    else assert.ok(ownLocs(f, [2671, 9804]).every((lever) => lever.getId() === 87), `${name}: to be pulled again, or back up`);
  }],
  ["the trapped lever, unsearched", 11, async (t) => {
    const f = actor(t, { stage: 10, at: [2665, 9854, 0] });
    for (const set of ["setMaxLevel", "setCurrentLevel"]) f.player.getSkillManager()[set](core.Skill.HITPOINTS, 60, false);
    f.player.setHitpoints(60);
    await click(f, 91, [2665, 9855], core.CacheDefinitions.getObject(91).actions.indexOf("Pull") + 1);
    await until(f, () => f.player.getAttribute("agility.obstacle") != null);
    return f;
  }, (f, how, name) => {
    assert.equal(ownLocs(f, [2665, 9855]).length, 0, `${name}: the lever is back up`);
    assert.equal(h.stage(f), 10, name);
  }],
  ["the ladder out of the pit", 2, async (t) => {
    const f = actor(t, { stage: 10, at: [2682, 9851, 0] });
    await click(f, 101, [2682, 9849]);
    await until(f, () => f.player.getAttribute("agility.obstacle") != null);
    return f;
  }],
  ["the ice gate's refusal", 2, async (t) => {
    const f = actor(t, { stage: 10, at: [2661, 9804, 0] });
    await click(f, 90, [2661, 9803]);
    await until(f, () => boxOf(f) === 229);
    return f;
  }],
  ["the door of fear's stumble", 2, async (t) => {
    const f = actor(t, { stage: 10, at: [2661, 9814, 0] });
    await click(f, 95, [2661, 9815]);
    await until(f, () => f.player.getForceMovement() != null);
    return f;
  }],
  ["the bridge", 6, async (t) => {
    const f = actor(t, { stage: 10, at: [2651, 9828, 0] });
    f.player.getEquipment().setItem(core.Equipment.FEET_SLOT, new core.Item(core.ItemIdentifiers.BOOTS_OF_LIGHTNESS, 1));
    assert.ok(f.player.getWeightKg() < 0);
    await f.connection.dispatch([{ type: "move", worldX: 2647, worldY: 9828, modifierFlags: 0, run: false }]);
    await until(f, () => f.player.getAttribute("agility.obstacle") != null);
    return f;
  }],
  ["Lucien's defeat", 10, async (t) => {
    const f = actor(t, { stage: 70, at: [3122, 3485, 0], attributes: { "quest.temple_of_ikov.side": 1 } });
    f.player.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(core.ItemIdentifiers.ARMADYL_PENDANT, 1));
    f.beat = async () => {
      const lucien = h.spawn(f, 13644, [3122, 3484, 0]);
      lucien.__skipDefaultRespawn = true;
      core.CombatFactory.addPendingHit(new core.PendingHit(f.player, lucien, core.CombatFactory.getMethod(f.player),
        { statusDamage: true, damage: lucien.getHitpoints(), handleAfterHitEffects: false }));
      await until(f, () => lucien.getHitpoints() <= 0 || !lucien.isRegistered());
    };
    await f.beat();
    return f;
  }, async (f, how, name, after) => {
    assert.equal(h.quest().isComplete(f.player), after >= 9, `${name}: beaten only if it had come to its end`);
    if (after < 9) assert.deepEqual([h.stage(f), f.player.getSkillManager().getExperience(core.Skill.FLETCHING)], [70, 0], `${name}: nothing given`);
    if (f.gone || after >= 9) return;
    assert.equal(boxOf(f), -1, `${name}: his line is gone`);
    f.player.moveTo(new core.Location(3122, 3485, 0));
    ticks(f, 2);
    await f.beat();
    ticks(f, 15);
    assert.equal(h.quest().isComplete(f.player), true, `${name}: he can be beaten again`);
  }],
];

for (const [scene, length, begin, check] of SCENES) {
  for (const [how, interrupt] of Object.entries(INTERRUPTS)) {
    test(`${scene}, cut short by ${how} on every tick`, async (t) => {
      for (let after = 0; after <= length; after++) {
        const f = await begin(t), name = `${how} on tick ${after}`;
        ticks(f, after);
        interrupt(f);
        const moved = how !== "their tasks cancelled" && how !== "a logout";
        ticks(f, LONG_ENOUGH);
        // The completion scroll is the end of Lucien's defeat, not a leftover of it.
        if (h.quest().isComplete(f.player)) f.player.getPacketSender().sendInterfaceRemoval();
        letGo(f, name);
        if (moved && scene !== "Lucien's defeat") {
          assert.equal(boxOf(f), -1, `${name}: no box left up`);
          if (how !== "a death") assert.deepEqual(at(f), AWAY, name);
          assert.ok(at(f)[1] < 9000, `${name}: out of the dungeon`);
        }
        await check?.(f, how, name, after);
        leave(f);
      }
    });
  }
}

for (const [scene, length, begin] of [["the Fire Warrior's door", 9, atTheDoor], ...SCENES]) {
  test(`${scene}, logged out of on every tick and in again: as it was saved, and free`, async (t) => {
    for (let after = 0; after <= length; after++) {
      const f = await begin(t), name = `tick ${after}`;
      ticks(f, after);
      INTERRUPTS["a logout"](f);
      f.player.setAttribute("temple-of-ikov:stage-layout", 2); // set at their first login: their stage is not one of the old numbering
      const save = PlayerSave.fromPlayer(f.player), pack = (g) => g.player.getInventory().getItems().map((item) => [item?.getId(), item?.getAmount()].join("x"));
      const was = [h.stage(f), pack(f)], stood = at(f);
      leave(f);
      const again = h.actor(t, { at: stood, done: [] });
      again.camera = [];
      save.applyToPlayer(again.player);
      PluginManager.emitPlayerLogin({ player: again.player, username: again.player.getUsername() });
      ticks(again, SCENE_END);
      assert.deepEqual([h.stage(again), pack(again)], was, name);
      assert.deepEqual(at(again), stood, name);
      assert.equal(boxOf(again), -1, `${name}: no box`);
      letGo(again, name);
      leave(again);
    }
  });
}

const send = (packet) => (f) => f.connection.dispatch([typeof packet === "function" ? packet(f) : packet]);
const widget = (groupId, childId, extra) => ({ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, buttonNum: 1, ...extra });
/** Clicks that take nobody anywhere: a scene plays on as if they were not there. */
const CLICKS = {
  Escape: send({ type: "interface_close" }),
  "the run orb": send((f) => ({ type: "varp_transmit", varpId: 173, value: f.player.isRunningReturn() ? 0 : 1 })),
  "an emote": send(widget(216, 2, { slot: 0 })),
  "a click in a side tab": send(widget(541, 9)),
};
/** Clicks that may walk the player off: nothing holds them for good. */
const STEPS = {
  "a step": send((f) => ({ type: "move", worldX: at(f)[0], worldY: at(f)[1] - 1, modifierFlags: 0, run: false })),
  "a run": send((f) => ({ type: "move", worldX: at(f)[0] + 2, worldY: at(f)[1], modifierFlags: 0, run: true })),
};
const outcome = (f) => ({ at: at(f), stage: h.stage(f), xp: f.player.getSkillManager().getExperience(core.Skill.RANGED), hp: f.player.getHitpoints(),
  fought: f.guardian ? f.guardian.getCombat().getTarget() === f.player : null, pack: f.player.getInventory().getItems().map((item) => item?.getId()) });
for (const [scene, length, begin] of SCENES) {
  test(`${scene}: clicks on every tick change nothing, and a step holds nobody`, async (t) => {
    const left = await begin(t);
    ticks(left, length);
    if (left.guardian) left.player.setHitpoints(99); // his hits are chance
    const plays = outcome(left);
    leave(left);
    for (const [how, click] of Object.entries({ ...CLICKS, ...STEPS })) for (let after = 0; after < length; after++) {
      const f = await begin(t), name = `${how} on tick ${after}`;
      ticks(f, after);
      await click(f);
      ticks(f, length - after);
      if (f.guardian) f.player.setHitpoints(99);
      if (how in CLICKS) assert.deepEqual(outcome(f), plays, name);
      ticks(f, SCENE_END - length);
      if (!f.guardian) {
        f.player.getPacketSender().sendInterfaceRemoval();
        letGo(f, name);
      }
      leave(f);
    }
  });
}

test("the Fire Warrior's door: Escape and a step end the scene, the other clicks don't, and the camera is back", async (t) => {
  for (const [how, click] of Object.entries({ ...CLICKS, ...STEPS })) for (let after = 0; after <= 9; after++) {
    const f = await atTheDoor(t), name = `${how} on tick ${after}`;
    playDoor(f, after);
    await click(f);
    ticks(f, SCENE_END);
    letGo(f, name);
    if (how in CLICKS && how !== "Escape") assert.equal(resetAt(f), 10, name);
    leave(f);
  }
});

test("Lucien's defeat: a player moved away before the reward gets none, and beats him again", async (t) => {
  const [, length, begin, check] = SCENES.find(([scene]) => scene === "Lucien's defeat");
  for (let after = 0; after < 8; after++) for (const continued of [false, true]) {
    const f = await begin(t), name = `tick ${after}, ${continued ? "continued" : "left"}`;
    ticks(f, after);
    f.player.moveTo(new core.Location(...AWAY));
    if (continued) await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 }]);
    ticks(f, length);
    assert.deepEqual([h.stage(f), f.player.getSkillManager().getExperience(core.Skill.FLETCHING), at(f)], [70, 0, AWAY], name);
    await check(f, "a move", name, after);
    leave(f);
  }
});

const continueDefeat = (f) => f.connection.dispatch([{ type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 }]);
const beatLucien = (t) => SCENES.find(([scene]) => scene === "Lucien's defeat")[2](t);
const cannotReach = (f) => f.messages.filter(({ text }) => text === "I can't reach that!").length;
const fletching = (f) => f.player.getSkillManager().getExperience(core.Skill.FLETCHING);

// The user's capture ticks 3164-3173: he is out of the world at +7 as his line gains its continue; the quest completes at +9 without one.
test("Lucien's defeat: his line continued beside him completes the quest at once, though he is gone", async (t) => {
  for (const after of [6, 7, 8, 9]) {
    const f = await beatLucien(t), name = `continued at T+${after}`;
    ticks(f, after);
    assert.equal(f.npcs[0].isRegistered(), after < 7, name);
    await continueDefeat(f);
    f.connection.processTurnPackets();
    assert.equal(h.quest().isComplete(f.player), after >= 7, name);
    ticks(f, LONG_ENOUGH);
    assert.deepEqual([h.quest().isComplete(f.player), fletching(f) > 0, cannotReach(f)], [true, true, 0], name);
    leave(f);
  }
});

test("Lucien's defeat: his line continued after a teleport, a death or a move gives nothing", async (t) => {
  const exits = { ...INTERRUPTS, "a move": (f) => { f.player.moveTo(new core.Location(...AWAY)); }, "a move of a tile": (f) => { f.player.moveTo(new core.Location(3121, 3485, 0)); } };
  for (const [how, interrupt] of Object.entries(exits)) for (const after of [7, 8]) {
    const f = await beatLucien(t), name = `${how} at T+${after}`;
    ticks(f, after);
    interrupt(f);
    await continueDefeat(f);
    f.connection.processTurnPackets();
    assert.deepEqual([h.stage(f), fletching(f)], [70, 0], name);
    if (!f.gone) ticks(f, LONG_ENOUGH);
    assert.deepEqual([h.stage(f), fletching(f)], [70, 0], `${name}, later`);
    if (how.startsWith("a teleport")) assert.deepEqual(at(f), AWAY, name);
    leave(f);
  }
});

const manager = (f) => f.player.getDialogueManager();
const OTHER = "Unrelated statement.";
/** Another chat of each kind: a dialogue, and the boxes no dialogue stands behind. */
const OTHER_CHATS = {
  "a dialogue": (f) => manager(f).startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, OTHER))),
  "a message box (229)": (f) => core.StatementDialogue.send(f.player, OTHER),
  "a menu (219)": (f) => h.MultiChatboxPrompt.showPrompt("ikov-test", f.player, OTHER, ["Yes.", () => {}, "No.", () => {}]),
  "an item box (193)": (f) => core.ItemStatementDialogue.send(f.player, core.ItemIdentifiers.BUCKET, OTHER),
};
/** Opens another chat, at once after closing what is on screen or over it; answers whether that one is still up, untouched. A move ends a menu. */
function replaceChat(f, open, close = true) {
  const sender = f.player.getPacketSender(), opened = [], show = sender.sendChatboxInterface.bind(sender), remove = sender.sendInterfaceRemoval.bind(sender);
  if (close) sender.sendInterfaceRemoval();
  open(f);
  const was = [boxOf(f), manager(f).getCurrent()], serial = f.player.getTeleportSerial();
  assert.ok(was[0] >= 0, "it is open"); // over a scene's line, a lone box still has the scene's own dialogue behind it
  sender.sendChatboxInterface = (id, ...rest) => { opened.push(id); return show(id, ...rest); };
  return { check: (name) => {
    assert.deepEqual(opened, [], `${name}: nothing opened over the other chat`);
    const ended = was[0] === 219 && f.player.getTeleportSerial() !== serial;
    assert.equal(boxOf(f), ended ? -1 : was[0], `${name}: the other chat is still up`);
    assert.equal((!close && was[1]?.getText?.() !== OTHER) || manager(f).getCurrent() === was[1], true, `${name}: and the same`);
    remove();
  } };
}

test("the Fire Warrior's door: another chat on any tick ends the scene and stays", async (t) => {
  for (const close of [true, false]) for (const [kind, open] of Object.entries(OTHER_CHATS)) for (let after = 0; after <= 9; after++) {
    const f = await atTheDoor(t), name = `${kind} ${close ? "in its place" : "over it"} on tick ${after}`;
    playDoor(f, after);
    const looks = sent(f, "sendCameraLookAt").length, other = replaceChat(f, open, close);
    ticks(f, 25);
    other.check(name);
    letGo(f, name);
    assert.equal(sent(f, "sendCameraLookAt").length, looks, `${name}: the camera turns no more`);
    assert.equal(resetAt(f), after + 1, `${name}: the camera is back the tick after`);
    assert.equal(at(f)[1], after < 8 ? 9870 : 9869, `${name}: no knock-back after it`);
    leave(f);
  }
});

test("the Fire Warrior's door: a chat opened on the way there keeps it shut until the next click", async (t) => {
  for (const [kind, open] of Object.entries(OTHER_CHATS)) {
    const f = actor(t, { stage: 30, at: [2646, 9866, 0] });
    await openDoor(f);
    ticks(f, 1);
    assert.ok(at(f)[1] < 9870, "still on the way");
    const other = replaceChat(f, open);
    ticks(f, 25);
    assert.deepEqual([at(f), f.camera, fireWarriorOf(f) === undefined], [[2646, 9870, 0], [], true], kind);
    other.check(kind);
    await openDoor(f);
    ticks(f, LONG_ENOUGH);
    assert.deepEqual([at(f), resetAt({ ...f, began: 0 }) > 0], [[2646, 9869, 0], true], `${kind}: then it plays`);
    leave(f);
  }
});

for (const [scene, length, begin, check] of SCENES) {
  test(`${scene}: another chat on any tick is left alone`, async (t) => {
    const left = await begin(t);
    ticks(left, 25);
    const plays = outcome(left);
    leave(left);
    for (const close of [true, false]) for (const [kind, open] of Object.entries(OTHER_CHATS)) for (let after = 0; after <= length; after++) {
      const f = await begin(t), name = `${kind} ${close ? "in its place" : "over it"} on tick ${after}`;
      ticks(f, after);
      if (h.quest().isComplete(f.player)) { leave(f); continue; } // the scroll is up: his defeat is over
      const attacks = f.attacks?.length, other = replaceChat(f, open, close);
      ticks(f, 25);
      if (!attacks) other.check(name); // a fight closes a chat by itself
      letGo(f, name);
      if (scene === "Lucien's defeat") {
        assert.deepEqual([h.stage(f), fletching(f)], [70, 0], `${name}: nothing given`);
        await check(f, "another chat", name, after);
      } else if (f.guardian) {
        if (!attacks) assert.deepEqual([f.attacks.length, f.guardian.getCombat().getTarget() === f.player], [0, false], `${name}: it does not turn on them`);
      } else assert.deepEqual(outcome(f), plays, name); // no chat of its own to lose: it plays on around the other
      leave(f);
    }
  });
}

test("Lucien's defeat: a box already up as he falls is not the scene's, and his line takes its place", async (t) => {
  // Its group is all the scene looks at.
  const levelUp = (f) => f.player.getPacketSender().sendChatboxInterface(233);
  for (const [kind, open] of Object.entries({ ...OTHER_CHATS, "a level-up (233)": levelUp })) for (const replaced of [false, true]) {
    const name = `${kind}, ${replaced ? "another after it" : "left up"}`;
    const g = actor(t, { stage: 70, at: [3122, 3485, 0], attributes: { "quest.temple_of_ikov.side": 1 } });
    g.player.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(core.ItemIdentifiers.ARMADYL_PENDANT, 1));
    const lucien = h.spawn(g, 13644, [3122, 3484, 0]);
    lucien.__skipDefaultRespawn = true;
    open(g);
    core.CombatFactory.addPendingHit(new core.PendingHit(g.player, lucien, core.CombatFactory.getMethod(g.player),
      { statusDamage: true, damage: lucien.getHitpoints(), handleAfterHitEffects: false }));
    await until(g, () => lucien.getHitpoints() <= 0);
    assert.ok(boxOf(g) >= 0, `${name}: still up as he falls`);
    const other = replaced && replaceChat(g, OTHER_CHATS["a message box (229)"]);
    ticks(g, 1);
    assert.equal(boxOf(g), replaced ? 229 : 231, name);
    ticks(g, 24);
    if (replaced) other.check(name);
    assert.equal(h.quest().isComplete(g.player), !replaced, name);
    leave(g);
  }
});

test("the Guardian's staff: a chat opened on the way there stays, and the Guardian says nothing until the next click", async (t) => {
  const kinds = { ...OTHER_CHATS, "a dialogue of two lines": (f) => manager(f).startDialogues(new core.DialogueChainBuilder()
    .add(new core.StatementDialogue(0, OTHER)).add(new core.StatementDialogue(1, "Its second line."))) };
  for (const [kind, open] of Object.entries(kinds)) {
    const f = await atTheStaff(t, [2638, 9910, 0]);
    await f.take();
    ticks(f, 1);
    assert.ok(at(f)[1] > 9907, `${kind}: still on the way`);
    const other = replaceChat(f, open);
    ticks(f, 10);
    assert.deepEqual([at(f), f.said, f.attacks], [[2638, 9907, 0], [], []], kind);
    if (kind === "a dialogue of two lines") {
      await h.continueLine(f);
      assert.equal(h.shown(f)?.text, "Its second line.", kind);
      f.player.getPacketSender().sendInterfaceRemoval();
    } else other.check(kind);
    await new Promise((resolve) => setTimeout(resolve, 320));
    await f.take();
    ticks(f, 4);
    assert.deepEqual([f.said.length, f.guardian.getCombat().getTarget() === f.player], [1, true], `${kind}: then it plays`);
    leave(f);
  }
});

test("the Guardian's staff: a box opened by a player moved away as it speaks stays", async (t) => {
  for (const to of [AWAY, [2638, 9912, 0]]) for (const [kind, open] of Object.entries(OTHER_CHATS)) {
    const f = await SCENES.find(([scene]) => scene === "the Guardian's turn on the player")[2](t), name = `${kind}, moved to ${to}`;
    f.player.moveTo(new core.Location(...to));
    const other = replaceChat(f, open, false);
    ticks(f, 10);
    other.check(name);
    assert.deepEqual([f.attacks.length, f.guardian.getCombat().getTarget() === f.player], [0, false], name);
    leave(f);
  }
});

test("a player moved away as the Guardian speaks over the staff is not fought", async (t) => {
  const f = await SCENES.find(([scene]) => scene === "the Guardian's turn on the player")[2](t);
  f.player.moveTo(new core.Location(...AWAY));
  ticks(f, 4);
  assert.deepEqual([f.attacks.length, f.guardian.getCombat().getTarget() === f.player], [0, false]);
  leave(f);
});

test("a player on Lucien's side who talks to a Guardian without the staff is fought, but not once moved away", async (t) => {
  for (const moved of [false, true]) {
    const f = actor(t, { stage: 60, at: [2638, 9900, 0], attributes: { "quest.temple_of_ikov.side": 2 } });
    const guardian = h.spawn(f, 3446, [2638, 9899, 0]), said = [], forceChat = guardian.forceChat.bind(guardian);
    guardian.forceChat = (text) => { said.push(text); return forceChat(text); };
    ticks(f, 2); // in view, to say it overhead
    await f.connection.dispatch([{ type: "npc_option", index: guardian.getIndex(), clickType: 1 }]);
    await until(f, () => said.length > 0);
    assert.equal(guardian.getCombat().getTarget() == null, true, "not yet");
    if (moved) f.player.moveTo(new core.Location(...AWAY));
    ticks(f, 2);
    assert.equal(guardian.getCombat().getTarget() === f.player, !moved);
    leave(f);
  }
});

// 7746f46d t2786-2787: the words, then on the next tick the words again for the second Take and the Guardian after the player.
test("a second Take the tick after the Guardian's words does not put off its turn", async (t) => {
  const f = await SCENES.find(([scene]) => scene === "the Guardian's turn on the player")[2](t);
  await new Promise((resolve) => setTimeout(resolve, 320));
  await f.connection.dispatch([{ type: "ground_item_action", itemId: core.ItemIdentifiers.STAFF_OF_ARMADYL, x: 2638, y: 9906, option: "Take" }]);
  tick(f);
  const turned = f.tick;
  for (let i = 0; i < 2 && f.said.length < 2; i++) tick(f);
  assert.deepEqual([f.said.length, f.attacks[0]?.tick], [2, turned]);
  assert.equal(f.guardian.getCombat().getTarget() === f.player, true);
  leave(f);
});
