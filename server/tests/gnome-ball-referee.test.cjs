const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, each, send, widget, AWAY, CLICKS, readyToTeleport } = require("./helpers/tears-of-guthix-interrupts.cjs");
const Pitch = require("../plugins/minigames/gnomeball/Pitch.GnomeBall");
const Obstacle = require("../plugins/skills/agility/ObstacleRunner.Agility");

before(() => h.setup([[2383, 3488], [3222, 3218]], { definitions: true }));
after(h.teardown);
const chat = (162 << 16) | 568;
const main = (161 << 16) | 16;
const reply = (group, childIndex = -1) => ({ type: "dialogue_continue", widgetId: (group << 16) | (group === 219 ? 1 : 5), childIndex });
const next = f => send(f, reply(f.sender.getChatboxGroupId(), h.shown(f)?.who === "menu" ? 2 : -1));

async function open(t, stage, own = false, bot = false) {
  const f = h.actor(t, { at: [2384, 3488, 0], items: [995, ...(own ? [751] : [])] });
  if (bot) f.player.setPlayerBot(true);
  f.sender = f.player.getPacketSender();
  f.npc = h.spawn(f, 3157, [2385, 3488, 0]);
  h.ticks(f, 2);
  t.after(() => Pitch.endSession(f.player));
  f.throws = [];
  for (const actor of [f.player, f.npc]) {
    const animate = actor.performAnimation.bind(actor);
    actor.performAnimation = animation => {
      if ([201, 782].includes(animation.getId())) f.throws.push([animation.getId(), animation.getDelay()]);
      return animate(animation);
    };
  }
  f.heads = [];
  f.balls = [];
  for (const name of ["sendInterfaceAnimation", "sendProjectile"]) {
    const original = f.sender[name].bind(f.sender);
    f.sender[name] = (...args) => {
      if (name === "sendProjectile") f.balls.push(args);
      else if ([231, 217].includes(args[0] >>> 16)) f.heads.push(args[1]);
      return original(...args);
    };
  }
  await h.talk(f, f.npc);
  assert.match(h.shown(f)?.text ?? "", /Hi, welcome/);
  for (let i = 0; i < stage; i++) {
    assert.ok(h.shown(f), "missing page " + i);
    await next(f);
  }
  return f;
}

test("accepted introduction, throw, catch, then weapon slot, with a replacement after Continue", async t => {
  const f = await open(t, 8);
  assert.deepEqual(f.heads, [570, 589, 588, 589, 590, 588, 589]);
  for (const replacement of [false, true]) {
    if (replacement) {
      f.player.getEquipment().setItem(3, new h.core.Item(-1, 0));
      await h.talk(f, f.npc);
      assert.equal(h.shown(f)?.text, "Have a new ball!");
      assert.equal(f.heads.at(-1), 567);
      assert.equal(Pitch.isCarrying(f.player), false);
      await next(f);
      assert.equal(f.balls.length, 1);
      h.tick(f);
    }
    assert.equal(f.balls.length, replacement ? 2 : 1);
    assert.deepEqual(f.throws.slice(-2), [[201, 0], [782, 27]]);
    assert.deepEqual(f.balls.at(-1).slice(2), [0, 60, 55, 36.5, 40.75, f.player, 34, 60, 11]);
    assert.equal(f.messages.at(-1).text, "The ref throws the ball into the air.");
    assert.equal(f.animations.at(-1).id, 782);
    assert.deepEqual(f.calls.filter(c => c.name === "sendSoundEffect").slice(-2).map(c => c.args[0]), [1569, 1570]);
    assert.equal(Pitch.isCarrying(f.player), false);
    h.tick(f);
    assert.equal(f.messages.at(-1).text, "You jump up and catch it.");
    assert.equal(f.messages.at(-1).type, h.core.ChatType.SPAM);
    assert.equal(Pitch.isCarrying(f.player), false);
    h.tick(f);
    assert.equal(f.player.getEquipment().getSlot(3), 751);
  }
});

function prompt(number) {
  return async f => {
    let received;
    const action = { execute: value => { received = value; } };
    if (number) {
      f.player.setEnteredAmountAction(action);
      f.sender.sendEnterAmountPrompt("How many?");
      await send(f, { type: "dialogue_amount", amount: 7 });
    } else {
      f.player.setEnteredSyntaxAction(action);
      f.sender.sendEnterInputPrompt("Who?");
      await send(f, { type: "dialogue_input", value: "test" });
    }
    assert.equal(received, number ? 7 : "test");
  };
}

const exits = {
  ...AWAY, ...CLICKS,
  same: f => f.player.moveTo(f.player.getLocation().clone()),
  obstacle: f => Obstacle.run(f, [{ wait: 4 }]),
  force: f => f.player.setForceMovement(new h.core.ForceMovement(
    f.player.getLocation().clone(), new h.core.Location(1, 0, 0), 0, 30, 0, -1)),
  logout: f => f.player.onLogout(),
  stopCalledOff: () => h.PM.emitServerShutdown({}),
  quick: f => send(f, widget(541, 4)),
  emote: f => send(f, { type: "emote", index: 0, loop: false }),
  bank: f => f.player.getBank(0).open(),
  modal: f => f.sender.sendSubInterface(main, 392, 0),
  remount: f => f.sender.sendSubInterface(chat, 219, 0),
  owner: f => f.sender.withChatboxOwner({}, () => f.sender.sendChatboxInterface(219, true)),
  creation: f => f.sender.sendCreationMenu(new h.core.CreationMenu("Other", [952], { execute() {} })),
  amount: prompt(true), text: prompt(false),
  unrendered: f => {
    assert.ok(f.player.isUnwatchedBot());
    f.sender.sendInterface(392);
    f.player.setInterfaceId(-1);
  },
};

for (const [label, stage] of [["menu", 2], ["final Continue", 7], ["throw", 8], ["catch", 9]]) {
  test(label + " rejects interruptions and preserves replacement interfaces", async () => {
    const interrupts = { ...exits };
    for (const [name, type] of Object.entries(h.core.TeleportType)) {
      interrupts[name] = f => h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), type, false);
    }
    for (const [name, interrupt] of Object.entries(interrupts)) await each(async t => {
      const f = await open(t, Math.min(stage, 8), true, name === "unrendered");
      if (stage === 9) h.tick(f);
      if (name.includes("teleport")) readyToTeleport(f);
      const original = f.sender.getChatboxGroupId();
      if (stage >= 8) assert.equal(f.balls.length, 1, name);
      else assert.equal(original, stage === 2 ? 219 : 231, name);
      await interrupt(f);
      const target = ["modal", "bank"].includes(name) ? main : chat;
      const replacement = f.sender.getSubInterfaceAt(target);
      if (stage < 8) await send(f, reply(original, stage === 2 ? 2 : -1));
      if (name === "obstacle") assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
      h.ticks(f, 5);
      if (["owner", "creation", "remount", "modal", "bank"].includes(name)) {
        assert.ok(replacement, name);
        assert.equal(f.sender.getSubInterfaceAt(target), replacement, name);
      }
      assert.equal(Pitch.isCarrying(f.player), false, name);
      assert.equal(f.balls.length, Number(stage >= 8), name);
      assert.notEqual(h.shown(f)?.who, "PLAYER", name);
      if (name === "stopCalledOff") {
        await h.talk(f, f.npc);
        assert.match(h.shown(f)?.text ?? "", /welcome back/);
        for (let i = 0; i < 7 && h.shown(f); i++) await next(f);
        h.ticks(f, 4);
        assert.ok(Pitch.isCarrying(f.player));
        assert.equal(f.player.getInventory().getAmount(751), 0);
      }
    });
  });
}

test("Inventory with occupied slots keeps every introduction page and the throw live", async t => {
  const f = await open(t, 0);
  for (let i = 0; i < 8; i++) {
    await send(f, widget(161, 62));
    h.tick(f);
    await next(f);
  }
  await send(f, widget(161, 62));
  h.ticks(f, 2);
  assert.ok(Pitch.isCarrying(f.player));
});

test("the returning player's menu and every introduction box reject a superseded reply", async () => {
  for (const stage of [0, 1, 2, 3, 4, 5, 6, 7, "return"]) await each(async t => {
    const f = await open(t, stage === "return" ? 0 : stage);
    if (stage === "return") {
      await send(f, { type: "interface_close" });
      await h.talk(f, f.npc);
      await next(f);
      assert.match(h.shown(f)?.text ?? "", /I just want to play/);
    }
    const previous = f.sender.getChatboxGroupId();
    const replacement = f.sender.mountSubInterface(chat, 270, 0);
    await send(f, reply(previous, previous === 219 ? 2 : -1));
    h.ticks(f, 4);
    assert.equal(f.sender.getSubInterfaceAt(chat), replacement);
    assert.equal(f.balls.length, 0);
    assert.equal(Pitch.isCarrying(f.player), false);
  });
});

test("a replacement question owns its first answer", async t => {
  const f = await open(t, 2);
  let answered = false;
  h.PM.createApi("OtherQuestion").sendMultiChatboxPrompt(f.player, "Other?", "Yes", () => { answered = true; }, "No", () => {});
  await send(f, reply(219, 1));
  assert.ok(answered);
  assert.equal(f.balls.length, 0);
});

async function wieldSword(f) {
  const pack = f.player.getInventory();
  pack.adds(1277, 1);
  const slot = pack.getItems().findIndex(item => item.getId() === 1277);
  await send(f, { type: "inventory_action", itemId: 1277, slot, widgetId: 3214, option: "Wield" });
  assert.equal(f.player.getEquipment().getSlot(3), 1277);
}

for (const delay of [0, 1]) for (const full of [false, true]) {
  test("Wield at +" + delay + " cancels the handout with " + (full ? "no space" : "space"), async t => {
    const f = await open(t, 8);
    h.ticks(f, delay);
    await wieldSword(f);
    const pack = f.player.getInventory();
    if (full) while (pack.getFreeSlots()) pack.adds(1171, 1);
    h.ticks(f, 4);
    assert.equal(f.player.getEquipment().getSlot(3), 1277);
    assert.equal(Pitch.isPlaying(f.player), false);
    assert.equal(f.messages.filter(m => m.text === "You jump up and catch it.").length, delay);
    if (full) {
      assert.equal(Pitch.beginGame(f.player), false);
      assert.equal(Pitch.isPlaying(f.player), false);
      pack.deleteNumber(1171, 1);
    }
    await h.talk(f, f.npc);
    assert.match(h.shown(f)?.text ?? "", /welcome back/);
    for (let i = 0; i < 7 && h.shown(f); i++) await next(f);
    h.ticks(f, 4);
    assert.ok(Pitch.isCarrying(f.player));
    assert.equal(pack.getAmount(1277), 1);
  });
}

function checkBalls(f, personal, issued) {
  const gear = f.player.getEquipment();
  const pack = f.player.getInventory();
  const balls = [...pack.getItems(), ...gear.getItems()].filter(item => item.getId() === 751);
  assert.equal(balls.length, personal + issued);
  assert.equal(balls.filter(item => item.getMetaValue("gnomeball:in-play") === true).length, issued);
  assert.equal(gear.getSlot(3) === 751, issued === 1);
  assert.equal(pack.getAmount(751), personal);
}

for (const ending of ["exit", "logout", "shutdown"]) for (const own of [false, true]) {
  test((own ? "two personal balls" : "a displaced issued ball") + " through replacement and " + ending, async t => {
    const f = await open(t, 8, own);
    if (own) f.player.getInventory().adds(751, 1);
    h.ticks(f, 2);
    checkBalls(f, Number(own), 1);
    if (own) {
      await send(f, { type: "object_option", id: 2393, x: 2404, y: 3488, clickType: 1 });
      h.ticks(f, 8);
    } else await wieldSword(f);
    checkBalls(f, Number(own), 0);
    await h.talk(f, f.npc);
    assert.equal(h.shown(f)?.text, "Have a new ball!");
    await next(f);
    h.ticks(f, 3);
    checkBalls(f, Number(own), 1);
    if (ending === "exit") {
      f.player.moveTo(new h.core.Location(2382, 3488, 0));
      h.tick(f);
    } else if (ending === "logout") f.player.onLogout();
    else h.PM.emitServerShutdown({});
    assert.equal(Pitch.isPlaying(f.player), false);
    checkBalls(f, own ? 2 : 0, 0);
  });
}

async function crossGate(f, inside) {
  await h.dispatch(f, { type: "object_option", id: 2394, x: 2383, y: 3488, clickType: 1 });
  h.ticks(f, 8);
  assert.equal(Pitch.inPitch(f.player), inside);
}

async function winBeforeStop(t) {
  const f = await open(t, 8);
  h.ticks(f, 2);
  const session = Pitch._test.sessions.get(f.player);
  for (let i = 0; i < 5; i++) Pitch.scoreGoal(f.player, session);
  assert.ok(session.won);
  h.PM.emitServerShutdown({});
  assert.equal(Pitch.isPlaying(f.player), false);
  checkBalls(f, 0, 0);
  return f;
}

for (const retry of [false, true]) test("cancelled stop pays one win on exit " + (retry ? "after retry" : "without retry"), async t => {
  const f = await winBeforeStop(t);
  h.PM.emitServerShutdown({});
  if (retry) assert.ok(Pitch.beginGame(f.player));
  await crossGate(f, false);
  checkBalls(f, 1, 0);
  await crossGate(f, true);
  await crossGate(f, false);
  checkBalls(f, 1, 0);
});

test("only the player who stays online after stop receives a win on exit", async t => {
  const online = await winBeforeStop(t);
  const offline = await winBeforeStop(t);
  offline.player.onLogout();
  Pitch._test.login({ player: offline.player });
  Pitch._test.createPitch().postLeave(offline.player, false);
  checkBalls(offline, 0, 0);
  await crossGate(online, false);
  checkBalls(online, 1, 0);
});

test("cancelled stop resets the score on the same tile and preserves overlay ownership", async t => {
  const f = await open(t, 8);
  h.ticks(f, 2);
  const overlay = (161 << 16) | 8;
  assert.equal(f.sender.getSubInterfaceAt(overlay)?.groupId, 139);
  for (const foreign of [false, true]) {
    if (foreign) f.sender.mountSubInterface(overlay, 174, 1);
    const mount = f.sender.getSubInterfaceAt(overlay);
    Pitch.scoreGoal(f.player, Pitch._test.sessions.get(f.player));
    assert.equal(f.sender.getVarp(143), 1);
    h.PM.emitServerShutdown({});
    assert.ok(Pitch.beginGame(f.player));
    h.ticks(f, 2);
    assert.equal(Pitch._test.sessions.get(f.player).goals, 0);
    assert.equal(f.sender.getVarbit(8387), 0);
    assert.equal(f.sender.getVarp(143), 0);
    assert.equal(f.sender.getSubInterfaceAt(overlay), mount);
  }
});

test("two personal balls survive consecutive full-pack exits and login recovery", async t => {
  const f = await open(t, 8, true);
  const pack = f.player.getInventory();
  pack.adds(751, 1);
  h.ticks(f, 2);
  checkBalls(f, 1, 1);
  for (let game = 0; game < 2; game++) {
    if (game) {
      await crossGate(f, true);
      assert.ok(Pitch.beginGame(f.player));
    }
    for (let n = pack.getFreeSlots(); n > 0; n--) pack.adds(1171, 1);
    assert.equal(pack.getFreeSlots(), 0);
    await crossGate(f, false);
    assert.equal(f.player.getAttribute(Pitch.OWED_BALL_ATTRIBUTE), true);
  }
  pack.deleteNumber(1171, 2);
  f.player.onLogout();
  Pitch._test.login({ player: f.player });
  Pitch._test.login({ player: f.player });
  checkBalls(f, 2, 0);
  assert.notEqual(f.player.getAttribute(Pitch.OWED_BALL_ATTRIBUTE), true);
});

function win(player) {
  const session = Pitch._test.sessions.get(player);
  for (let i = 0; i < 5; i++) Pitch.scoreGoal(player, session);
}

for (const stop of [false, true]) {
  test("an outstanding return and a personal ball exclude a prize" + (stop ? " after a cancelled stop" : ""), t => {
    const f = h.actor(t, { at: [2384, 3488, 0], items: [751] });
    const { player } = f;
    player.setAttribute(Pitch.OWED_BALL_ATTRIBUTE, true);
    assert.ok(Pitch.beginGame(player));
    win(player);
    if (stop) h.PM.emitServerShutdown({});
    Pitch._test.createPitch().postLeave(player, false);
    Pitch._test.login({ player });
    Pitch._test.login({ player });
    checkBalls(f, 2, 0);
  });
}

test("a full-pack return discards invalid debt and preserves the safe integer limit", t => {
  const { player } = h.actor(t, { at: [2384, 3488, 0] });
  const pack = player.getInventory();
  for (let n = pack.getFreeSlots(); n > 0; n--) pack.adds(1171, 1);
  for (const owed of [-1, { toString: null }, Number.MAX_SAFE_INTEGER]) {
    player.setAttribute(Pitch.OWED_BALL_ATTRIBUTE, owed);
    assert.ok(Pitch.beginGame(player));
    win(player);
    Pitch._test.createPitch().postLeave(player, false);
    assert.equal(player.getAttribute(Pitch.OWED_BALL_ATTRIBUTE), owed === Number.MAX_SAFE_INTEGER ? owed : true);
  }
});

test("two full-pack wins pay once each as space opens on login", t => {
  const f = h.actor(t, { at: [2384, 3488, 0] });
  const { player } = f;
  const pack = player.getInventory();
  for (let n = pack.getFreeSlots(); n > 0; n--) pack.adds(1171, 1);
  for (let game = 0; game < 2; game++) {
    assert.ok(Pitch.beginGame(player));
    win(player);
    Pitch._test.createPitch().postLeave(player, false);
  }
  for (let count = 1; count <= 2; count++) {
    pack.deleteNumber(1171, 1);
    Pitch._test.login({ player });
    checkBalls(f, count, 0);
  }
  pack.deleteNumber(1171, 1);
  Pitch._test.login({ player });
  checkBalls(f, 2, 0);
});

test("a worn personal ball moves to the pack on entry and excludes a prize", t => {
  const f = h.actor(t, { at: [2384, 3488, 0] });
  const { player } = f;
  player.getEquipment().setItem(3, new h.core.Item(751, 1));
  const pitch = Pitch._test.createPitch();
  pitch.postEnter(player);
  checkBalls(f, 1, 0);
  assert.ok(Pitch.beginGame(player));
  checkBalls(f, 0, 1);
  win(player);
  pitch.postLeave(player, false);
  checkBalls(f, 1, 0);
});

test("a worn spare allows a replacement without surrendering a second ball", async t => {
  const f = await open(t, 8, true);
  h.ticks(f, 2);
  const { player } = f;
  await send(f, { type: "object_option", id: 2393, x: 2404, y: 3488, clickType: 1 });
  h.ticks(f, 8);
  checkBalls(f, 0, 0);
  player.getEquipment().setItem(3, new h.core.Item(751, 1));
  await h.talk(f, f.npc);
  assert.equal(h.shown(f)?.text, "Have a new ball!");
  await next(f);
  h.ticks(f, 3);
  checkBalls(f, 1, 1);
  win(player);
  await crossGate(f, false);
  checkBalls(f, 2, 0);
});

test("a missing owed-ball field starts at zero and legacy true pays only once", t => {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const f = h.actor(t, { at: [2384, 3488, 0] });
  const { player } = f;
  PlayerSave.applyAttributeDefaults(player);
  assert.equal(player.getAttribute(Pitch.OWED_BALL_ATTRIBUTE), 0);
  player.setAttribute(Pitch.OWED_BALL_ATTRIBUTE, true);
  Pitch._test.login({ player });
  Pitch._test.login({ player });
  checkBalls(f, 1, 0);
});

for (const own of [false, true]) {
  test("five shots and a gate exit return exactly one " + (own ? "personal ball" : "prize"), async t => {
    const f = await open(t, 8, own);
    Pitch._test.setRandom(() => 0);
    t.after(() => Pitch._test.resetRandom());
    h.ticks(f, 2);
    const xp = () => [h.core.Skill.RANGED, h.core.Skill.AGILITY].map(skill => f.player.getSkillManager().getExperience(skill));
    const before = xp();
    for (let goal = 1; goal <= 5; goal++) {
      if (goal > 1) {
        await h.talk(f, f.npc);
        assert.equal(h.shown(f)?.text, "Have a new ball!");
        await next(f);
        h.ticks(f, 3);
      }
      checkBalls(f, 0, 1);
      await send(f, { type: "object_option", id: 2393, x: 2404, y: 3488, clickType: 1 });
      h.ticks(f, 12);
      assert.equal(f.sender.getVarbit(8387), goal % 5);
      checkBalls(f, 0, 0);
    }
    assert.deepEqual(xp(), before.map(value => value + 52));
    await crossGate(f, false);
    checkBalls(f, 1, 0);
    Pitch._test.login({ player: f.player });
    checkBalls(f, 1, 0);
  });
}

test("declining, replaying the rules and talking with a ball never issue a spare", async t => {
  const f = await open(t, 2);
  await send(f, reply(219, 1));
  assert.match(h.shown(f)?.text ?? "", /too dangerous/);
  await next(f);
  assert.match(h.shown(f)?.text ?? "", /humans die/);
  await next(f);
  checkBalls(f, 0, 0);
  await h.talk(f, f.npc);
  assert.match(h.shown(f)?.text ?? "", /welcome back/);
  await next(f);
  await send(f, reply(219, 1));
  assert.match(h.shown(f)?.text ?? "", /pretty simple/);
  for (let i = 0; i < 7 && h.shown(f); i++) await next(f);
  h.ticks(f, 4);
  checkBalls(f, 0, 1);
  await h.talk(f, f.npc);
  assert.match(h.shown(f)?.text ?? "", /ball in play/);
  await next(f);
  await send(f, reply(219, 2));
  assert.match(h.shown(f)?.text ?? "", /No thanks/);
  await next(f);
  assert.match(h.shown(f)?.text ?? "", /good luck/);
  await next(f);
  h.ticks(f, 4);
  assert.equal(f.balls.length, 1);
  checkBalls(f, 0, 1);
});

test("the modern music map switches to Gnomeball inside the gate", () => {
  assert.equal(h.core.Music.tracksAt(2382, 3488, 0).includes(112), false);
  for (const x of [2384, 2400, 2404]) assert.deepEqual(h.core.Music.tracksAt(x, 3488, 0), [112]);
});
