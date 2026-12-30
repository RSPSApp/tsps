const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { encodeCameraLookAt, encodeCameraMoveTo, encodeCameraReset, encodeChatMessage, encodePlayJingle, encodeProjectiles, encodeSound } = require("../dist/net/protocol/ClientProtocol");
const { CreationMenu } = require("../dist/game/model/menu/CreationMenu");
const Pitch = require("../plugins/minigames/gnomeball/Pitch.GnomeBall");

const shot = { type: "object_option", id: 2393, x: 2404, y: 3488, clickType: 1 };
const widget = (groupId, childId) => ({ type: "widget_action", widgetId: groupId << 16 | childId, groupId, childId, buttonNum: 1 });
const jingle = encodePlayJingle(3, 3530);

async function fixture(t, roll = 0) {
  const v = await bossVisit(t, { at: [2400, 3488], skills: { ranged: 52, agility: 68 } });
  const { core, player } = v;
  const c = new ClientConnection({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });
  c.player = player;
  const send = async (...packets) => {
    await c.dispatch(packets);
    c.processTurnPackets();
  };
  const frames = [];
  player.getSession().addFrameTap((frame) => frames.push([core.World.getProcessCycle(), frame]));
  const times = (expected) => frames.filter(([, f]) => f.equals(expected)).map(([tick]) => tick);
  const spam = (text) => times(encodeChatMessage("game", text, "", "", -1, core.ChatType.SPAM));
  const xp = () => [core.Skill.RANGED, core.Skill.AGILITY].map((skill) => player.getSkillManager().getExperience(skill));
  t.after(() => { Pitch._test.resetRandom(); Pitch.endSession(player); });
  Pitch._test.setRandom(() => roll);
  assert.ok(Pitch.beginGame(player));
  const before = xp();
  await send(shot);
  v.until(() => spam("You throw the ball at the goal...").length > 0, 3, "Shoot accepted from four tiles away");
  return { ...v, send, frames, times, spam, xp, before, start: core.World.getProcessCycle() };
}

// rsprox.com 36efc1fd t1990-1994 and 2371751f t1348-1352 (goals), 2371751f t1314-1318 (miss).
for (const scored of [true, false]) {
  test(`a four-tile ${scored ? "goal" : "miss"} releases next tick and lands three ticks later`, async (t) => {
    const f = await fixture(t, scored ? 0 : 0.99);
    const { start, times, spam, player } = f;
    await f.send(shot);
    f.ticks(3);
    assert.deepEqual(f.xp(), f.before);
    f.ticks(2);
    assert.deepEqual(spam("You throw the ball at the goal..."), [start]);
    assert.deepEqual(spam(scored ? "... and score!" : "... and miss."), [start + 4]);
    const balls = f.frames.filter(([, frame]) => frame[0] === encodeProjectiles([])[0]);
    assert.equal(balls.length, 1);
    const [tick, frame] = balls[0];
    assert.equal(tick, start + 1);
    const ball = frame.subarray(-29);
    assert.deepEqual([0, 2, 4, 7, 9, 11, 14, 17, 19, 21].map((at) => ball.readUInt16BE(at)),
      [55, 2400, 3488, 163, 2404, scored ? 3488 : 3490, scored ? 163 : 10, 11, 41, 61]);
    assert.equal(ball[16], 15);
    assert.deepEqual(times(encodeSound(1575)), scored ? [start + 1] : []);
    assert.deepEqual(times(jingle), scored ? [start + 4] : []);
    assert.equal(Pitch._test.sessions.get(player).goals, Number(scored));
    assert.deepEqual(f.xp(), f.before.map((n) => n + (scored ? 4 : 0)));
  });
}

const exits = {
  death: ({ player }) => { player.setHitpoints(0); player.appendDeath(); },
  logout: ({ PM, player }) => PM.emitPlayerLogout({ player, username: player.getUsername() }),
  "same-tile relocation": ({ player }) => player.moveTo(player.getLocation().clone()),
  "leaving the field": ({ player, core }) => player.moveTo(new core.Location(2380, 3488, 0)),
  "forced movement": ({ player, core }) => player.setForceMovement(
    new core.ForceMovement(player.getLocation().clone(), new core.Location(1, 0, 0), 0, 150, 1, 819)),
  "a fresh ball": ({ player, core }) => {
    if (Pitch.isCarryingGameBall(player)) player.getEquipment().setItem(3, new core.Item(-1, 0));
    assert.ok(Pitch.beginGame(player));
  },
  "a replacement modal": ({ player }) => {
    const sender = player.getPacketSender();
    sender.sendSubInterface((161 << 16) | 16, 94, 3);
    sender.sendSubInterface((161 << 16) | 16, 94, 3);
  },
  "a bank": ({ player }) => player.getBank(0).open(),
  "a creation menu": ({ player }) => player.getPacketSender().sendCreationMenu(new CreationMenu("Make?", [995], { execute() {} })),
  "another chatbox": ({ player }) => player.getPacketSender().sendChatboxInterface(229),
  "a called-off stop": ({ PM }) => PM.emitServerShutdown({}),
};
for (const [name, interrupt] of Object.entries(exits)) {
  test(`${name} interrupts Shoot before release and during flight`, async (t) => {
    for (const delay of [0, 1, 2, 3]) {
      const f = await fixture(t);
      f.ticks(delay);
      interrupt(f);
      const sender = f.player.getPacketSender();
      const target = name === "a creation menu" || name === "another chatbox" ? (162 << 16) | 568 : (161 << 16) | 16;
      const replacement = sender.getSubInterfaceAt(target);
      f.ticks(5);
      assert.deepEqual(f.xp(), f.before, `after ${delay} ticks`);
      assert.deepEqual(f.times(jingle), []);
      if (["a replacement modal", "a bank", "a creation menu", "another chatbox"].includes(name)) {
        assert.ok(replacement);
        assert.equal(sender.getSubInterfaceAt(target), replacement);
      }
      if (name === "a called-off stop") {
        assert.ok(Pitch.beginGame(f.player));
        await f.send(shot);
        f.ticks(7);
        assert.equal(f.times(jingle).length, 1);
      }
    }
  });
}

for (const amount of [true, false]) {
  test(`a held or immediately answered ${amount ? "amount" : "text"} prompt keeps its reply and interrupts Shoot`, async (t) => {
    for (const delay of [0, 1]) {
      const f = await fixture(t);
      const sender = f.player.getPacketSender();
      const replies = [];
      const action = { execute: (value) => replies.push(value) };
      if (amount) {
        f.player.setEnteredAmountAction(action);
        sender.sendEnterAmountPrompt("How many?");
      } else {
        f.player.setEnteredSyntaxAction(action);
        sender.sendEnterInputPrompt("Name?");
      }
      f.ticks(delay);
      assert.equal(sender.hasInputPrompt(), true);
      await f.send(amount ? { type: "dialogue_amount", amount: 5 } : { type: "dialogue_input", value: "test" });
      assert.deepEqual(replies, [amount ? 5 : "test"]);
      f.ticks(5);
      assert.deepEqual(f.xp(), f.before);
      assert.ok(Pitch.beginGame(f.player));
      await f.send(shot);
      f.ticks(7);
      assert.equal(f.times(jingle).length, 1);
    }
  });
}

for (const [name, input] of [
  ["Inventory", widget(161, 62)], ["Escape", { type: "interface_close" }],
  ["run orb", { type: "varp_transmit", varpId: 173, value: 1 }], ["emote", widget(216, 2)],
  ["one-tile walk", { type: "move", worldX: 2399, worldY: 3488, modifierFlags: 0, run: false }],
]) {
  test(`${name} during flight leaves a released shot in play`, async (t) => {
    const f = await fixture(t);
    f.player.getInventory().add(new f.core.Item(995, 1), true);
    f.ticks(1);
    await f.send(input);
    f.ticks(1);
    assert.equal(f.player.getInventory().getAmount(995), 1);
    f.ticks(4);
    assert.deepEqual(f.times(jingle), [f.start + 4]);
  });
}

for (const tablet of [true, false]) {
  test(`a Varrock teleport ${tablet ? "tablet" : "spell"} interrupts the flight`, async (t) => {
    const f = await fixture(t);
    const inv = f.player.getInventory();
    for (const [id, count] of tablet ? [[8007, 1]] : [[563, 1], [554, 1], [556, 3]]) inv.add(new f.core.Item(id, count), true);
    f.ticks(1);
    await f.send(tablet ? { type: "inventory_action", widgetId: 149 << 16, slot: inv.getSlotForItemId(8007), itemId: 8007, option: "Break" } : widget(218, 26));
    f.ticks(9);
    assert.ok(f.player.getLocation().getX() > 3000, "teleport landed");
    assert.deepEqual(f.xp(), f.before);
    assert.deepEqual(f.times(jingle), []);
  });
}

test("a personal ball cannot be shot or stolen after the issued ball is gone", async (t) => {
  const f = await fixture(t);
  f.ticks(5);
  const equipment = f.player.getEquipment();
  const slot = f.core.Equipment.WEAPON_SLOT;
  const reward = new f.core.Item(751, 1);
  equipment.setItem(slot, reward);
  const session = Pitch._test.sessions.get(f.player);
  session.shotGrace = 0;
  const opponent = f.core.NPC.create(3151, new f.core.Location(2401, 3488, 0));
  f.core.World.getNpcs().add(opponent);
  f.player.getLocalNpcs().push(opponent);
  t.after(() => f.core.World.getNpcs().remove(opponent));
  await f.send(shot, shot);
  assert.equal(session.shotGrace, 0, "refused shots must not refresh tackle grace");
  f.ticks(2);
  assert.equal(session.ticks, 0, "a personal ball does not start a tackle check");
  assert.equal(session.ballHolder, undefined);
  f.ticks(5);
  assert.equal(equipment.getItems()[slot], reward);
  assert.deepEqual(f.xp(), f.before.map((n) => n + 4));
});

test("one player's interruption leaves another player's shot alone", async (t) => {
  const first = await fixture(t);
  const second = await fixture(t);
  second.player.getBank(0).open();
  first.ticks(6);
  assert.equal(first.times(jingle).length, 1);
  assert.deepEqual(second.xp(), second.before);
});

const snap = { rate: 100, rate2: 100 };
const pan = { rate: 10, rate2: 20 };
for (const scored of [true, false]) {
  test(`the ${scored ? "goal" : "miss"} camera follows release and resets four ticks after landing`, async t => {
    const f = await fixture(t, scored ? 0 : 0.99);
    assert.ok(Pitch.isCarryingGameBall(f.player));
    f.ticks(1);
    assert.equal(Pitch.isCarrying(f.player), false);
    f.ticks(8);
    assert.deepEqual(f.times(encodeCameraMoveTo(2407, 3488, 300, snap)), [f.start]);
    assert.deepEqual(f.times(encodeCameraLookAt(2400, 3488, 250, snap)), [f.start]);
    assert.deepEqual(f.times(encodeCameraMoveTo(2399, 3490, 300, pan)), scored ? [f.start + 4] : []);
    assert.deepEqual(f.times(encodeCameraLookAt(2397, 3493, 250, pan)), scored ? [f.start + 4] : []);
    assert.deepEqual(f.times(encodeCameraReset()), [f.start + 8]);
  });
}

test("a new controlled camera survives the goal pan and reset", async t => {
  for (const delay of [1, 5]) {
    const f = await fixture(t);
    f.ticks(delay);
    const sender = f.player.getPacketSender();
    sender.sendCameraMoveTo(2403, 3488, 400);
    f.ticks(9);
    assert.deepEqual(f.times(encodeCameraReset()), []);
    assert.deepEqual(f.times(encodeCameraMoveTo(2399, 3490, 300, pan)), delay === 1 ? [] : [f.start + 4]);
    assert.equal(sender.getCameraState().mode, "controlled");
  }
});

test("a movement hold between ticks retires the shot without clearing another hold", async t => {
  for (const held of [false, true]) {
    const f = await fixture(t);
    f.ticks(1);
    const movement = f.player.getMovementQueue();
    movement.setBlockMovement(true);
    if (!held) movement.setBlockMovement(false);
    f.ticks(8);
    assert.equal(movement.isMovementBlocked(), held);
    assert.deepEqual(f.xp(), f.before);
    assert.equal(f.player.getPacketSender().getCameraState().mode, "follow");
  }
});

test("View equipment stats keeps modal 84 and interrupts the shot", async t => {
  const f = await fixture(t);
  f.ticks(1);
  await f.send(widget(387, 1));
  const sender = f.player.getPacketSender();
  const modal = sender.getSubInterfaceAt((161 << 16) | 16);
  assert.equal(modal?.groupId, 84);
  f.ticks(8);
  assert.equal(sender.getSubInterfaceAt((161 << 16) | 16), modal);
  assert.deepEqual(f.xp(), f.before);
  assert.equal(sender.getCameraState().mode, "follow");
});

test("logout through the world removal queue ends a shot", async t => {
  const f = await fixture(t);
  f.ticks(3);
  f.player.requestLogout();
  f.ticks(6);
  assert.equal(f.player.isRegistered(), false);
  assert.equal(Pitch.isPlaying(f.player), false);
  assert.deepEqual(f.xp(), f.before);
});

test("each non-busy teleport takes over an airborne shot", async t => {
  const { core } = await fixture(t);
  for (const [name, type] of Object.entries(core.TeleportType)) {
    const f = await fixture(t);
    f.ticks(2);
    const starts = f.player.getTeleportStarts();
    core.TeleportHandler.teleport(f.player, new core.Location(3222, 3218, 0), type, false);
    assert.ok(f.player.getTeleportStarts() > starts, name);
    f.ticks(10);
    assert.deepEqual(f.xp(), f.before, name);
    assert.equal(f.player.getLocation().getX(), 3222, name);
  }
});

test("only goals prompt both pitch cheerleaders to shout on landing", async t => {
  for (const roll of [0, 0.99]) {
    const f = await fixture(t, roll);
    const shouts = [];
    for (const [id, x] of [[3158, 2395], [3158, 2397], [3157, 2396]]) {
      const npc = f.core.NPC.create(id, new f.core.Location(x, 3495, 0));
      f.core.World.getNpcs().add(npc);
      f.player.getLocalNpcs().push(npc);
      t.after(() => f.core.World.getNpcs().remove(npc));
      const say = npc.forceChat.bind(npc);
      npc.forceChat = text => {
        shouts.push([f.core.World.getProcessCycle() - f.start, x, text]);
        return say(text);
      };
    }
    f.ticks(9);
    assert.deepEqual(shouts.sort(), roll ? [] : [[4, 2395, "GOAL"], [4, 2397, "GOAL"]]);
  }
});

test("an obstacle owns its hold and animation through the release tick", async t => {
  const f = await fixture(t);
  const Obstacle = require("../plugins/skills/agility/ObstacleRunner.Agility");
  Obstacle.run(f, [{ wait: 4 }]);
  f.player.performAnimation(new f.core.Animation(819));
  const generation = f.player.getAnimationGeneration();
  f.ticks(1);
  assert.equal(f.player.getAnimationGeneration(), generation);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
  f.ticks(8);
  assert.deepEqual(f.xp(), f.before);
  assert.equal(f.player.getPacketSender().getCameraState().mode, "follow");
});
