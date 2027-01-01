const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");
const Mine = require("../plugins/quests/betweenarock/Mine.BetweenARock");
const errors = [];
const report = console.error;
before(async () => {
  console.error = (...args) => {
    if (/hook failed|task failed|TypeError|ReferenceError/i.test(args.join(" "))) errors.push(args.join(" "));
    report(...args);
  };
  await H.boot();
});
after(() => {
  try { H.shutdown(); } finally { console.error = report; }
  assert.deepEqual(errors, []);
});

const out = f => f.player.getPacketSender();
const avatar = f => [...H.core.World.getNpcs()].find(n => n?.getOwner() === f.player && n.getId() >= 1227 && n.getId() <= 1235);
const resume = { type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 };

async function speech(t, ore = 6) {
  const f = H.actor(t, { stage: 90, worn: [4567], items: Array(ore).fill(444), at: [2374, 4956, 0] });
  Mine.startTimer(f.player);
  await H.objectOption(f, 5980, [2374, 4957], 2);
  await H.until(f, "You did not heed");
  return f;
}

test("busy rises one tick after the shake and falls with the hint (3987-4003, 4649-4670)", async t => {
  const f = await speech(t);
  assert.equal(out(f).getVarbit(12393), 0);
  H.tick(f);
  assert.equal(out(f).getVarbit(12393), 1);
  for (const [group, child] of [[161, 62], [239, 15]]) {
    await H.button(f, group, child);
    assert.match(H.shown(f).text, /^You did not heed/);
  }
  await H.until(f, "You are no match");
  assert.equal(out(f).getVarbit(12393), 1);
  await H.continueLine(f);
  assert.equal(out(f).getVarbit(12393), 0);
  assert.ok(H.callsNamed(f, "sendEntityHint").at(-1)?.args[0] === avatar(f));
  assert.ok(avatar(f));
});

for (const interruption of ["force", "hold", "camera", "move", "teleport", "death", "logout", "helmet"]) {
  test("last reply cannot summon after " + interruption, async t => {
    const f = await speech(t), p = f.player;
    await H.until(f, "You are no match");
    await f.connection.dispatch([{ ...resume }]);
    switch (interruption) {
      case "force": p.setForceMovement(new H.core.ForceMovement(p.getLocation(), new H.core.Location(1, 0), 30, 60, 512, -1)); p.setForceMovement(null); break;
      case "hold": p.getMovementQueue().setBlockMovement(true).setBlockMovement(false); break;
      case "camera": out(f).sendCameraMoveTo(2375, 4951, 300); break;
      case "move": p.moveTo(new H.core.Location(2375, 4956, 0)); break;
      case "teleport": H.core.TeleportHandler.teleport(p, new H.core.Location(3222, 3218, 0), H.core.TeleportType.ANCIENT, false); break;
      case "death": p.setHitpoints(0); break;
      case "logout": p.requestLogout(); break;
      case "helmet": p.getEquipment().setItem(H.core.Equipment.HEAD_SLOT, new H.core.Item(-1, 0)); break;
    }
    H.tick(f);
    assert.equal(H.callsNamed(f, "sendEntityHint").length, 0);
    assert.ok(!avatar(f));
    if (interruption === "camera") assert.equal(out(f).getCameraState().mode, "controlled");
  });
}

// A busy write can be a window's own, and a called-off stop leaves the player where they were. On main neither ends the talk.
for (const beside of ["busy", "called-off stop"]) {
  test("last reply still summons after a " + beside, async t => {
    const f = await speech(t);
    await H.until(f, "You are no match");
    await f.connection.dispatch([{ ...resume }]);
    if (beside === "busy") out(f).sendVarbit(12393, 1);
    else H.PM.emitServerShutdown({ timestamp: Date.now() });
    H.tick(f);
    assert.equal(H.callsNamed(f, "sendEntityHint").length, 1);
    assert.ok(avatar(f));
    assert.equal(out(f).getVarbit(12393), beside === "busy" ? 1 : 0);
  });
}

for (const type of ["dialogue_continue", "widget_action"]) {
  test(type + " from the second page cannot answer a replacement NPC", async t => {
    const f = await speech(t);
    await H.continueLine(f);
    assert.match(H.shown(f).text, /^There are many/);
    await f.connection.dispatch([{ ...resume, type, groupId: 231, childId: 5, buttonNum: 1, opId: 1, slot: -1, itemId: -1 }]);
    const { DialogueChainBuilder, NpcDialogue } = H.core;
    f.player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(new NpcDialogue(0, 6262, "First")).add(new NpcDialogue(1, 6262, "Second")), {});
    H.tick(f);
    assert.equal(H.shown(f)?.text, "First");
    await H.continueLine(f);
    assert.equal(H.shown(f)?.text, "Second");
  });
}

async function summon(t, ore = 6) {
  const f = await speech(t, ore);
  await H.finishChat(f);
  f.boss = avatar(f);
  assert.ok(f.boss);
  return f;
}

function attacks(f) {
  const hp = H.core.Skill.HITPOINTS;
  f.player.getSkillManager().setMaxLevels(hp, 99, false).setCurrentLevels(hp, 99, false);
  const sender = out(f), send = sender.sendProjectile;
  let fire = false;
  sender.sendProjectile = function (...args) {
    if (args[4] === 100) fire = true;
    return send.apply(this, args);
  };
  const method = H.core.CombatFactory.getMethod(f.boss).constructor;
  f.wanderers = new Set([f.boss]);
  try { H.ticks(f, 12); } finally { sender.sendProjectile = send; }
  return { method, fire };
}

for (const [ore, id] of [[5, 1233], [15, 1235]]) {
  test("Magic Avatar matches direct spawns through 1234 -> " + id + " -> 1234", async t => {
    const f = await summon(t), pack = f.player.getInventory();
    const green = attacks(f);
    assert.ok(green.fire);
    if (ore < 6) pack.deleteNumber(444, 1);
    else pack.add(new H.core.Item(444, 9));
    H.tick(f);
    assert.equal(f.boss.getId(), id);
    const changed = attacks(f);
    if (ore < 6) pack.add(new H.core.Item(444, 1));
    else pack.deleteNumber(444, 9);
    H.tick(f);
    assert.equal(f.boss.getId(), 1234);
    assert.deepEqual(attacks(f), green);
    const direct = await summon(t, ore);
    assert.equal(direct.boss.getId(), id);
    const expected = attacks(direct);
    assert.equal(expected.fire, id === 1235);
    assert.deepEqual(changed, expected);
  });
}

for (const source of ["wall", "taunt"]) {
  for (const mode of ["takeover", "suppressed", "controlled", "newer shake", "other axis"]) {
    test(source + " shake cleanup with " + mode, async t => {
      const f = H.actor(t, { stage: 90, worn: [4567], items: Array(6).fill(444), at: [2374, 4956, 0] });
      const sender = out(f);
      Mine.startTimer(f.player);
      if (mode === "suppressed") sender.sendVarbit(16110, 1);
      if (mode === "suppressed" || mode === "controlled") sender.sendCameraMoveTo(2375, 4951, 300);
      if (source === "wall") {
        await H.objectOption(f, 5980, [2374, 4957], 2);
        await H.until(f, "You did not heed");
      } else Mine.taunt(f.player);
      assert.equal(sender.getChatboxGroupId(), 231);
      const shakes = mode === "suppressed" ? [] : [[0, 10, 0, 0]];
      if (mode === "takeover") sender.sendCameraMoveTo(2375, 4951, 300);
      if (mode === "newer shake" || mode === "other axis") {
        const axis = mode === "other axis" ? 1 : 0;
        require("../plugins/interface/CameraShake.plugin").send(sender, "combat", axis, 7, 2, 1);
        shakes.push([axis, 7, 2, 1]);
      }
      if (mode === "takeover") H.tick(f);
      else await H.finishChat(f);
      if (mode !== "suppressed" && mode !== "newer shake") shakes.push([0, 0, 0, 0]);
      assert.deepEqual(H.callsNamed(f, "sendCameraShake").map(c => c.args), shakes);
      assert.equal(H.callsNamed(f, "sendCameraReset").length, 0);
      assert.equal(sender.getCameraState().mode, mode === "newer shake" || mode === "other axis" ? "follow" : "controlled");
    });
  }
}

test("the green Avatar targets its owner and sends Fire Strike (4005, 4672)", async t => {
  const f = await summon(t);
  assert.equal(f.boss.getId(), 1234);
  assert.equal(out(f).getVarbit(14192), 7);
  const combat = f.boss.getCombat();
  assert.ok(combat.getTarget() === f.player);
  const shots = [];
  const send = out(f).sendProjectile.bind(out(f));
  out(f).sendProjectile = (...args) => {
    shots.push([f.tick, ...args]);
    return send(...args);
  };
  const hp = H.core.Skill.HITPOINTS;
  f.player.getSkillManager().setMaxLevels(hp, 99, false).setCurrentLevels(hp, 99, false);
  f.wanderers = new Set([f.boss]);
  const swings = [], animate = f.boss.performAnimation.bind(f.boss);
  f.boss.performAnimation = animation => {
    swings.push([f.tick, animation.getId()]);
    return animate(animation);
  };
  H.ticks(f, 12);
  const fire = shots.filter(a => a[5] === 100);
  assert.ok(fire.length >= 2, "two Fire Strike projectiles in twelve turns");
  assert.ok(swings.some(([, id]) => id === 1844));
  assert.equal(fire[1][0] - fire[0][0], 4);
  const [, from, to, , end, , startHeight, endHeight, , start] = fire[0];
  const distance = Math.max(Math.abs(from.getX() - to.getX()), Math.abs(from.getY() - to.getY()));
  assert.deepEqual([start, end, startHeight, endHeight], [51, 46 + 10 * distance, 43, 31]);
});

test("only the owner can finish, and a second death cannot consume new ore", async t => {
  const a = await summon(t), b = await summon(t);
  const kill = killer => H.PM.emitNpcDeath({ npc: a.boss, npcId: a.boss.getId(), killer });
  kill(b.player);
  assert.ok(avatar(b) === b.boss);
  assert.equal(b.player.getInventory().getAmount(444), 6);
  kill(a.player);
  assert.equal(out(a).getVarbit(299), 100);
  assert.ok(!a.boss.isRegistered());
  assert.ok(H.callsNamed(a, "sendSound").some(c => c.args[0] === 2240));
  a.player.getInventory().add(new H.core.Item(444, 1));
  kill(a.player);
  assert.equal(a.player.getInventory().getAmount(444), 1);
});

for (const reason of ["removed", "death", "teleport", "logout", "helmet", "new visit", "same tile"]) {
  test("retire the fight and preserve a newer hint on " + reason, async t => {
    const f = await summon(t), p = f.player;
    out(f).sendPositionalHint(new H.core.Location(2376, 4957, 0));
    const generation = out(f).getHintArrowGeneration();
    switch (reason) {
      case "removed": H.PM.removeNpc(f.boss); break;
      case "new visit": Mine.startTimer(p); break;
      case "same tile": p.moveTo(p.getLocation().clone()); break;
      case "death": p.setHitpoints(0); break;
      case "teleport": H.core.TeleportHandler.teleport(p, new H.core.Location(3222, 3218, 0), H.core.TeleportType.ANCIENT, false); break;
      case "logout": H.PM.emitPlayerLogout({ player: p, username: p.getUsername() }); break;
      case "helmet": p.getEquipment().setItem(H.core.Equipment.HEAD_SLOT, new H.core.Item(-1, 0)); break;
    }
    H.tick(f);
    assert.ok(!f.boss.isRegistered());
    // Logout clears all hints centrally. A live replacement must survive quest cleanup.
    if (reason !== "logout") assert.equal(out(f).getHintArrowGeneration(), generation);
    H.PM.emitNpcDeath({ npc: f.boss, npcId: f.boss.getId(), killer: p });
    assert.notEqual(out(f).getVarbit(299), 100);
    if (reason === "removed") {
      await H.objectOption(f, 5980, [2374, 4957], 2);
      await H.until(f, "You did not heed", 4);
    }
  });
}

test("real lethal damage settles once and ends the fight", async t => {
  const f = await summon(t);
  f.boss.getCombat().addDamage(f.player, 100);
  f.boss.setHitpoints(0);
  H.ticks(f, 8);
  assert.equal(out(f).getVarbit(299), 100);
  assert.ok(!f.boss.isRegistered());
  assert.equal(f.player.getInventory().getAmount(444), 0);
  assert.equal(f.player.getInventory().getAmount(4567), 1);
  assert.ok(H.callsNamed(f, "sendSound").some(c => c.args[0] === 2240));
});

test("completed miners leave with their ore and can ship it with the Boatman", async t => {
  const f = H.actor(t, { stage: 100, at: [2420, 4965, 0], worn: [4567], items: Array(6).fill(444) });
  H.tick(f);
  f.player.getEquipment().setItem(H.core.Equipment.HEAD_SLOT, new H.core.Item(-1, 0));
  f.player.getInventory().add(new H.core.Item(4567, 1));
  H.ticks(f, 8);
  assert.deepEqual(H.xy(f.player.getLocation()), [2825, 10171, 0]);
  assert.equal(f.player.getInventory().getAmount(444), 6);
  assert.equal(out(f).getChatboxGroupId(), -1);
  f.player.moveTo(new H.core.Location(2873, 10165, 0));
  H.ticks(f, 2);
  const boatman = H.spawn(f, 6263, [2873, 10166, 0]);
  await H.talk(f, boatman);
  const yes = "Yes, please take my gold to the city.";
  await H.until(f, yes);
  await H.choose(f, yes);
  await H.until(f, "Yes.");
  await H.choose(f, "Yes.");
  await H.finishChat(f);
  assert.equal(f.player.getInventory().getAmount(444), 0);
  assert.equal(f.player.getBanks().reduce((n, bank) => n + (bank?.getAmount(444) ?? 0), 0), 4);
});

test("switching worlds ends the old fight without awarding a kill", async t => {
  const f = await summon(t);
  f.boss.getCombat().reset();
  f.player.getCombat().reset();
  const next = await H.logoutAndReload(t, f);
  assert.ok(!f.boss.isRegistered());
  H.PM.emitPlayerLogin({ player: next.player, username: next.player.getUsername() });
  assert.deepEqual(H.xy(next.player.getLocation()), [2825, 10171, 0]);
  H.PM.emitNpcDeath({ npc: f.boss, npcId: f.boss.getId(), killer: next.player });
  assert.notEqual(out(next).getVarbit(299), 100);
});

for (const replace of [false, true]) {
  test("mining taunt owns busy until " + (replace ? "a camera takes over" : "Continue"), async t => {
    const f = H.actor(t, { stage: 90, worn: [4567], at: [2374, 4956, 0] });
    Mine.startTimer(f.player);
    Mine.taunt(f.player);
    assert.equal(out(f).getChatboxGroupId(), 231);
    assert.equal(out(f).getVarbit(12393), 1);
    assert.ok(H.callsNamed(f, "sendSound").some(c => c.args[0] === 1405));
    if (replace) out(f).sendCameraMoveTo(2375, 4951, 300);
    await H.continueLine(f);
    assert.equal(out(f).getVarbit(12393), 0);
    assert.equal(out(f).getCameraState().mode, replace ? "controlled" : "follow");
  });
}

test("a queued helmet warning cannot release a newer hold or dismiss its replacement", async t => {
  const f = H.actor(t, { stage: 90, worn: [4567] });
  const npc = H.spawn(f, 6262, H.DONDAKAN_TILE);
  await H.talk(f, npc);
  await H.until(f, "Ready as I'll ever be");
  await H.choose(f, "Ready as I'll ever be.");
  await H.until(f, "Okay, here we go, hold on to your helmet!");
  await H.continueLine(f);
  await H.until(f, "Your helmet starts to feel heavier");
  await f.connection.dispatch([{ ...resume, widgetId: (229 << 16) | 4 }]);
  f.player.getMovementQueue().setBlockMovement(true);
  const { DialogueChainBuilder, StatementDialogue } = H.core;
  f.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, "Other")), {});
  H.tick(f);
  assert.equal(H.shown(f)?.text, "Other");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
  await H.continueLine(f);
  assert.equal(out(f).getChatboxGroupId(), -1);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
});

for (const group of [217, 193]) {
  test("a retired " + group + " reply leaves a fresh same-group dialogue usable", async t => {
    const f = H.actor(t, { stage: group === 193 ? 100 : 0 });
    if (group === 193) f.player.setAttribute("between-a-rock:handoff", "pickaxe");
    await H.talk(f, H.spawn(f, 6262, H.DONDAKAN_TILE));
    assert.equal(out(f).getChatboxGroupId(), group);
    await f.connection.dispatch([{ ...resume, widgetId: (group << 16) | (group === 193 ? 0 : 5) }]);
    const { DialogueChainBuilder, ItemStatementDialogue, PlayerDialogue } = H.core;
    const page = (i, text) => group === 193 ? new ItemStatementDialogue(i, 444, text) : new PlayerDialogue(i, text);
    f.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(page(0, "First")).add(page(1, "Second")), {});
    H.tick(f);
    assert.equal(H.shown(f)?.text, "First");
    await H.continueLine(f);
    assert.equal(H.shown(f)?.text, "Second");
  });
}

function redraw(f) {
  out(f).forgetClosedSubInterfaces();
  f.player.getDialogueManager().refreshCurrent();
}

async function openPage(t, source) {
  if (source === "wall") return speech(t);
  if (source === "taunt") {
    const f = H.actor(t, { stage: 90, worn: [4567], at: [2374, 4956, 0] });
    Mine.startTimer(f.player);
    Mine.taunt(f.player);
    return f;
  }
  const helmet = source === "helmet";
  const f = H.actor(t, helmet ? { stage: 90, worn: [4567] } : { stage: source === "pickaxe" ? 100 : 0 });
  if (source === "pickaxe") f.player.setAttribute("between-a-rock:handoff", "pickaxe");
  await H.talk(f, H.spawn(f, 6262, H.DONDAKAN_TILE));
  if (helmet) {
    await H.until(f, "Ready as I'll ever be");
    await H.choose(f, "Ready as I'll ever be.");
    await H.until(f, "Okay, here we go, hold on to your helmet!");
    await H.continueLine(f);
    await H.until(f, "Your helmet starts to feel heavier");
  }
  return f;
}

function reply(groupId, type) {
  const childId = groupId === 193 ? 0 : groupId === 229 ? 4 : 5;
  const widgetId = (groupId << 16) | childId;
  if (type === "dialogue_continue") return { ...resume, widgetId };
  // Dispatch accepts group and child independently of the packed widget.
  return { type: "widget_action", widgetId: type === "split" ? 0 : widgetId,
    groupId, childId, buttonNum: 1, opId: 1, slot: -1, itemId: -1 };
}

function replacePage(f, group) {
  const { DialogueChainBuilder, NpcDialogue, PlayerDialogue, StatementDialogue, ItemStatementDialogue } = H.core;
  function page(i, text) {
    if (group === 231) return new NpcDialogue(i, 6262, text);
    if (group === 217) return new PlayerDialogue(i, text);
    if (group === 193) return new ItemStatementDialogue(i, 444, text);
    return new StatementDialogue(i, text);
  }
  f.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(page(0, "First")).add(page(1, "Second")), {});
}

for (const [source, group] of [["wall", 231], ["player", 217], ["taunt", 231], ["helmet", 229], ["pickaxe", 193]]) {
  const box = source !== "wall" && source !== "player";
  for (const play of [false, true]) {
    for (const type of play && box ? ["split", "dialogue_continue", "widget_action"] : ["split"]) {
      for (const delay of [0, 1]) {
        test(source + " retired " + type + (play ? " after Play" : " before Play") + " delay " + delay, async t => {
          const f = await openPage(t, source);
          if (play) redraw(f);
          assert.equal(out(f).getChatboxGroupId(), group);
          await f.connection.dispatch([reply(group, type)]);
          replacePage(f, group);
          if (delay) H.tick(f);
          else f.connection.processTurnPackets();
          assert.equal(H.shown(f)?.text, "First");
          await H.continueLine(f);
          assert.equal(H.shown(f)?.text, "Second");
        });
      }
    }
  }
  if (!box) continue;
  for (const type of ["dialogue_continue", "widget_action"]) {
    test(source + " survives Play until " + type, async t => {
      const f = await openPage(t, source), initial = H.shown(f);
      redraw(f);
      H.tick(f);
      assert.equal(out(f).getChatboxGroupId(), group);
      assert.deepEqual(H.shown(f), initial);
      const queue = f.player.getMovementQueue();
      if (source === "helmet") assert.ok(queue.isMovementBlocked());
      if (source === "taunt") assert.equal(out(f).getVarbit(12393), 1);
      await f.connection.dispatch([reply(group, type), reply(group, type)]);
      H.ticks(f, 2);
      assert.equal(out(f).getChatboxGroupId(), -1);
      assert.equal(queue.isMovementBlocked(), false);
      assert.equal(out(f).getVarbit(12393), 0);
      if (source === "helmet") assert.equal(H.callsNamed(f, "sendVarbit").filter(c => c.args[0] === 309 && c.args[1] === 800).length, 1);
      if (source === "pickaxe") assert.equal(f.player.getInventory().getAmount(1275), 1);
      if (source === "taunt") assert.equal(H.callsNamed(f, "sendCameraReset").length, 1);
    });
  }
}

for (const interruption of ["busy", "hold", "none"]) {
  test("wall final Play redraw with interruption " + interruption, async t => {
    const f = await speech(t);
    await H.until(f, "You are no match");
    if (interruption === "busy") out(f).sendVarbit(12393, 1);
    if (interruption === "hold") f.player.getMovementQueue().setBlockMovement(true).setBlockMovement(false);
    redraw(f);
    await H.continueLine(f);
    assert.equal(H.callsNamed(f, "sendEntityHint").length, interruption === "hold" ? 0 : 1);
    assert.equal(!!avatar(f), interruption !== "hold");
    assert.equal(out(f).getVarbit(12393), interruption === "busy" ? 1 : 0);
  });
}

// A miner low on gold can leap out of the ring for more and back. The leap is not the end of the visit.
for (const [name, id, from, wall] of [
  ["placed at takeoff", 5978, [2356, 4975], [2356, 4974]],
  ["placed at landing", 5977, [2389, 4967], [2388, 4967]],
]) {
  test("leaping a wall of flame during the fight keeps the same wounded Avatar, " + name, async t => {
    const f = await summon(t), p = f.player, hp = H.core.Skill.HITPOINTS;
    p.getSkillManager().setMaxLevels(hp, 99, false).setCurrentLevels(hp, 99, false);
    f.boss.setHitpoints(40);
    p.setLocation(new H.core.Location(...from, 0));
    H.tick(f);
    await H.objectOption(f, id, wall);
    for (let i = 0; i < 26; i++) {
      H.tick(f);
      assert.ok(avatar(f) === f.boss, "gone " + i + " ticks into the leap");
    }
    assert.ok(H.callsNamed(f, "sendSound").some(({ args }) => args[0] === 1407));
    assert.equal(p.getForceMovement(), null);
    assert.ok(f.boss.getHitpoints() <= 45, "healed by the leap");
    assert.equal(H.callsNamed(f, "sendEntityHint").length, 1);
    f.boss.setHitpoints(0);
    H.PM.emitNpcDeath({ npc: f.boss, npcId: f.boss.getId(), killer: p });
    assert.equal(H.quest().getStage(p), 90);
    assert.equal(Mine.timing(p), false);
    assert.ok(!avatar(f));
  });
}

test("a teleport during a leap still ends the fight", async t => {
  const f = await summon(t), p = f.player;
  p.setLocation(new H.core.Location(2389, 4967, 0));
  H.tick(f);
  await H.objectOption(f, 5977, [2388, 4967]);
  H.tick(f);
  assert.ok(Mine.leaping(p));
  assert.ok(avatar(f) === f.boss);
  p.moveTo(p.getLocation().clone());
  H.tick(f);
  assert.ok(!avatar(f));
});

const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const press = (f, hex) => f.connection.dispatch(decodeClientPackets(Buffer.from(hex, "hex")));
const CHAT = (162 << 16) | 568;
// Each is the client's own click that opens the window, with the group it opens.
const WINDOWS = [["All Settings", "1700740020ffffffff", 134], ["equipment stats", "5b01830001ffffffff01", 84],
  ["items kept on death", "5b01830005ffffffff01", 4], ["XP drops setup", "1900a00006ffffffff", 137]];
const started = f => H.callsNamed(f, "sendVarbit").filter(c => c.args[0] === 309 && c.args[1] === 800).length;
const shakeStopped = f => H.callsNamed(f, "sendCameraReset").length === 1;
const LINES = {
  wall: f => !!avatar(f) && shakeStopped(f),
  taunt: f => shakeStopped(f) && !f.player.getMovementQueue().isMovementBlocked(),
  helmet: f => started(f) === 1 && !f.player.getMovementQueue().isMovementBlocked(),
  pickaxe: f => f.player.getInventory().getAmount(1275) === 1,
};
for (const [source, went] of Object.entries(LINES)) {
  for (const [name, hex, group] of [...WINDOWS, ["a bank", null, 12]]) {
    // The worn tab's buttons do nothing while the warning holds the player, on main as well.
    if (source === "helmet" && hex?.startsWith("5b")) continue;
    test(name + " opened over the " + source + " line leaves it up and its Continue working", async t => {
      const f = await openPage(t, source), line = H.shown(f).text;
      if (source === "wall") H.tick(f);
      const box = out(f).getSubInterfaceAt(CHAT);
      if (hex) await press(f, hex);
      else f.player.getBank(0).open();
      H.ticks(f, 3);
      assert.equal(f.player.getInterfaceId(), group);
      assert.ok(out(f).getSubInterfaceAt(CHAT) === box);
      assert.equal(H.shown(f)?.text, line);
      assert.equal(started(f), source === "wall" || source === "taunt" ? 1 : 0);
      await H.finishChat(f);
      H.tick(f);
      assert.equal(H.shown(f), null);
      if (source === "wall" || source === "taunt") assert.equal(shakeStopped(f), true);
      if (source === "helmet") assert.equal(started(f), 1);
      assert.ok(source === "helmet" ? !f.player.getMovementQueue().isMovementBlocked() : went(f));
      await press(f, "37");
      H.tick(f);
      assert.equal(f.player.getInterfaceId(), -1);
      assert.equal(out(f).getVarbit(12393), 0);
    });
  }

  test("closing equipment stats takes the " + source + " line with it and leaves nothing held", async t => {
    const f = await openPage(t, source), chat = out(f).getChatboxGroupId();
    if (source === "wall") H.tick(f);
    await press(f, WINDOWS[1][1]);
    H.tick(f);
    await f.connection.dispatch([...decodeClientPackets(Buffer.from("37", "hex")), reply(chat, "dialogue_continue")]);
    H.ticks(f, 3);
    assert.equal(H.shown(f), null);
    assert.equal(out(f).getVarbit(12393), 0);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.ok(!avatar(f));
    if (source === "wall" || source === "taunt") assert.ok(shakeStopped(f));
    if (source === "helmet") assert.equal(started(f), 1);
  });
}

// These two stay open as the player goes on with the game.
for (const [name, hex, group] of [WINDOWS[0], WINDOWS[3]]) {
  test("the Being answers and speaks up beside " + name, async t => {
    const f = H.actor(t, { stage: 90, worn: [4567], items: Array(6).fill(444), at: [2374, 4956, 0] });
    Mine.startTimer(f.player);
    await press(f, hex);
    H.tick(f);
    assert.equal(f.player.getInterfaceId(), group);
    Mine.taunt(f.player);
    assert.equal(out(f).getChatboxGroupId(), 231);
    await H.continueLine(f);
    await H.objectOption(f, 5980, [2374, 4957], 2);
    assert.match(H.shown(f)?.text ?? "", /^You did not heed/);
    await H.finishChat(f);
    assert.ok(avatar(f));
  });
}

for (const steps of [2, 24]) {
  test("the gold notice comes to a miner who walks " + steps + " tiles on leaving", async t => {
    const f = H.actor(t, { stage: 90, worn: [4567], items: [444], at: [2374, 4956, 0] });
    Mine.startTimer(f.player);
    Mine.leave(f.player, { helmetOff: true });
    f.player.setNeedsPlacement(false);
    f.player.getMovementQueue().setRunToggled?.(false);
    for (let i = 1; i <= steps; i++) f.player.getMovementQueue().addSteps(new H.core.Location(2825, 10171 - i, 0));
    H.ticks(f, 9);
    assert.notEqual(f.player.getLocation().getY(), 10171);
    assert.equal(out(f).getChatboxGroupId(), 229);
  });
}

test("a called-off stop leaves the fight and a leap as they were", async t => {
  const f = await summon(t), p = f.player, hp = H.core.Skill.HITPOINTS;
  p.getSkillManager().setMaxLevels(hp, 99, false).setCurrentLevels(hp, 99, false);
  f.boss.setHitpoints(40);
  H.PM.emitServerShutdown({ timestamp: Date.now() });
  H.tick(f);
  assert.ok(avatar(f) === f.boss);
  assert.ok(f.boss.getHitpoints() <= 45);
  p.setLocation(new H.core.Location(2389, 4967, 0));
  H.tick(f);
  await H.objectOption(f, 5977, [2388, 4967]);
  H.tick(f);
  H.PM.emitServerShutdown({ timestamp: Date.now() });
  H.ticks(f, 25);
  assert.deepEqual(H.xy(p.getLocation()), [2387, 4967, 0]);
  assert.ok(avatar(f) === f.boss);
  f.boss.setHitpoints(0);
  H.PM.emitNpcDeath({ npc: f.boss, npcId: f.boss.getId(), killer: p });
  assert.equal(out(f).getVarbit(299), 100);
});

// Swing, Read and Bury hold the player for a few ticks where they stand.
for (const [item, option] of [[716, "Swing"], [9589, "Read"], [610, "Bury"]]) {
  test(option + " " + item + " in the fight or a leap keeps the Avatar", async t => {
    const f = await summon(t, 6), p = f.player, hp = H.core.Skill.HITPOINTS;
    p.getSkillManager().setMaxLevels(hp, 99, false).setCurrentLevels(hp, 99, false);
    p.getInventory().add(new H.core.Item(item, 1)).add(new H.core.Item(item, 1));
    await H.itemOption(f, item, option);
    for (let i = 0; i < 14; i++) {
      H.tick(f);
      assert.ok(avatar(f) === f.boss, "gone at +" + i);
    }
    assert.equal(p.getMovementQueue().isMovementBlocked(), false);
    p.setLocation(new H.core.Location(2389, 4967, 0));
    H.tick(f);
    await H.objectOption(f, 5977, [2388, 4967]);
    H.ticks(f, 4);
    if (p.getInventory().getAmount(item)) await H.itemOption(f, item, option);
    for (let i = 0; i < 30; i++) {
      H.tick(f);
      assert.ok(avatar(f) === f.boss, "gone in the leap at +" + i);
    }
    assert.equal(p.getMovementQueue().isMovementBlocked(), false);
  });
}

test("with a full pack the gold helmet drops outside after the kill, however the ore was dragged", async t => {
  const f = await summon(t, 15), p = f.player, pack = p.getInventory();
  while (!pack.isFull()) pack.add(new H.core.Item(1925, 1));
  await f.connection.dispatch([{ type: "inventory_move", from: 0, to: 27, widgetId: 3214 }]);
  H.tick(f);
  assert.equal(pack.getItems()[27].getId(), 444);
  f.boss.setHitpoints(0);
  H.PM.emitNpcDeath({ npc: f.boss, npcId: f.boss.getId(), killer: p });
  assert.equal(pack.getAmount(444), 0);
  assert.equal(pack.getAmount(4567), 0);
  assert.equal(p.getEquipment().getItems()[H.core.Equipment.HEAD_SLOT].getId(), -1);
  const on = H.core.World.getItems().filter(pile => pile.getItem().getId() === 4567 && pile.getPosition().equals(p.getLocation()));
  assert.equal(on.length, 1);
  for (const pile of on) H.core.ItemOnGroundManager.deregister(pile);
});
