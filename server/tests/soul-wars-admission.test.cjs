const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const W = require("./helpers/boss-world.cjs");
const { Server } = require("../dist/Server");
const { GameConstants } = require("../dist/game/GameConstants");

async function stopCalledOff(t) {
  const exit = t.mock.method(process, "exit", () => {});
  const flush = t.mock.method(GameConstants.PLAYER_PERSISTENCE, "refusedAtShutdown", () => Promise.reject(new Error("write failed")));
  await Server.gracefulShutdown("test");
  flush.mock.restore();
  assert.equal(exit.mock.callCount(), 0);
  assert.equal(Server.isShuttingDown(), false);
}
let core, tutorial, npc;
before(async () => {
  ({ core } = await W.start([[2212, 2857], [2176, 2816], [1935, 5958], [2020, 5990]]));
  tutorial = require("../plugins/minigames/soulwars/Tutorial.SoulWars");
  npc = core.NPC.create(10555, new core.Location(2212, 2857, 0));
  core.World.getAddNPCQueue().push(npc);
  W.tick(2);
});
after(W.stop);

async function offer(p) {
  const clickType = npc.getCurrentDefinition(p).getActions().indexOf("Talk-to") + 1;
  await W.send(p, { type: "npc_option", index: npc.getIndex(), clickType });
  assert.ok(W.until(() => p.getDialogueManager().isActive(), 15));
  for (let i = 0; i < 8 && !p.getPacketSender().isChatboxInterface(219); i++) await next(p);
  assert.ok(p.getPacketSender().isChatboxInterface(219));
}

async function next(p, option = 1) {
  const group = p.getPacketSender().getChatboxGroupId();
  await W.send(p, { type: "dialogue_continue", widgetId: (group << 16) | (group === 219 ? 1 : group === 229 ? 4 : 5),
    childIndex: group === 219 ? option : -1 });
  W.tick();
}

function recruit(t) {
  const p = W.player(t, [2211, 2857]);
  p.getInventory().adds(526, 1);
  return p;
}

test("Nomad declines an under-level demonstration and waits for the requirements box", async t => {
  const p = recruit(t), sender = p.getPacketSender(), heads = [];
  const send = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, id) => {
    if (uid === ((231 << 16) | 2)) heads.push(id);
    return send(uid, id);
  };
  for (const skill of core.Skill.values()) if (skill !== core.Skill.HITPOINTS) p.getSkillManager().setMaxLevels(skill, 1, false);
  await offer(p);
  await next(p, 2);
  await next(p);
  await next(p);
  await offer(p);
  await next(p);
  await next(p);
  assert.equal(p.getDialogueManager().getCurrent().getText(), "Hmm, it looks like you're not actually ready for this yet. Come back when you've trained some more.");
  assert.deepEqual(heads, [573, 13963, 567, 611, 567, 576]);
  await next(p);
  W.tick(7);
  assert.equal(sender.getChatboxGroupId(), 229);
  assert.match(p.getDialogueManager().getCurrent().getText(), /total level of 500 and a Combat level of 40/);
  await next(p);
  assert.equal(sender.getChatboxGroupId(), -1);
  assert.equal(tutorial.inTutorial(p), false);
  assert.equal(p.getMovementQueue().isMovementBlocked(), false);
});

for (const amount of [true, false]) for (const instant of [true, false]) {
  test("Nomad retires a covered choice on " + (instant ? "instant " : "held ") + (amount ? "amount" : "text"), async t => {
    const p = recruit(t), sender = p.getPacketSender(), answers = [];
    await offer(p);
    const action = { execute: value => answers.push(value) };
    if (amount) {
      p.setEnteredAmountAction(action);
      sender.sendEnterAmountPrompt("How many?");
    } else {
      p.setEnteredSyntaxAction(action);
      sender.sendEnterInputPrompt("Who?");
    }
    if (!instant) W.tick();
    await W.send(p, amount ? { type: "dialogue_amount", amount: 7 } : { type: "dialogue_input", value: "abc" });
    await W.send(p, { type: "dialogue_continue", widgetId: core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex: 1 });
    W.tick();
    assert.deepEqual(answers, [amount ? 7 : "abc"]);
    assert.equal(p.getDialogueManager().isActive(), false);
    await offer(p);
    await W.click(p, 161, 62, 0);
    W.tick();
    assert.equal(sender.getChatboxGroupId(), 219);
    await next(p);
    assert.equal(sender.getChatboxGroupId(), 217);
  });
}

async function depart(t) {
  const p = recruit(t);
  await offer(p);
  for (let i = 0; i < 8 && p.getDialogueManager().isActive(); i++) await next(p);
  assert.ok(p.getMovementQueue().isMovementBlocked());
  return p;
}

test("an accepted demonstration survives a replacement make menu", async t => {
  const p = await depart(t), out = p.getPacketSender();
  out.sendCreationMenu(new core.CreationMenu("Make?", [1985], { execute() {} }));
  W.tick(6);
  assert.ok(tutorial.inTutorial(p));
  W.tick(23);
  assert.equal(p.getMovementQueue().isMovementBlocked(), false);
  assert.equal(out.isSubInterfaceOpen(174), false);
  tutorial.leave(p);
  W.tick(8);
});

test("lethal damage interrupts admission before the instance", async t => {
  const p = await depart(t);
  const { HitDamage } = require("../dist/game/content/combat/hit/HitDamage");
  const { HitMask } = require("../dist/game/content/combat/hit/HitMask");
  p.getCombat().getHitQueue().addPendingDamage([new HitDamage(99, HitMask.RED)]);
  assert.ok(W.until(() => p.isDyingReturn(), 3));
  W.tick(8);
  assert.equal(tutorial.inTutorial(p), false);
  assert.equal(p.getPacketSender().isSubInterfaceOpen(174), false);
});

for (const reason of ["move", "hold", "logout", "disconnect", "shutdown"]) {
  test("demonstration arrival relinquishes its fade on " + reason, async t => {
    const p = await depart(t), sender = p.getPacketSender(), queue = p.getMovementQueue();
    W.tick(2);
    assert.ok(sender.isSubInterfaceOpen(174));
    if (reason === "move") p.moveTo(p.getLocation().clone());
    if (reason === "hold") queue.setBlockMovement(true);
    if (reason === "disconnect") p.getSession().getChannel().isOpen = () => false;
    if (reason === "logout") p.onLogout();
    if (reason === "shutdown") await stopCalledOff(t);
    W.tick(7);
    assert.equal(tutorial.inTutorial(p), false);
    assert.equal(sender.isSubInterfaceOpen(174), false);
    assert.equal(queue.isMovementBlocked(), reason === "hold");
  });
}

for (const source of ["prompt", "dialogue", "native", "absent"]) {
  test("Nomad ignores a queued reply from " + source, async t => {
    const p = recruit(t), out = p.getPacketSender();
    if (source === "prompt") core.MultiChatboxPrompt.showPrompt("test", p, "Continue?", ["Yes", () => assert.fail()]);
    if (source === "native") {
      const chain = new core.DialogueChainBuilder();
      chain.add(new core.PlayerDialogue(0, "Continue?", 588));
      p.getDialogueManager().startDialogues(chain);
    }
    if (source === "dialogue") tutorial.lobbyTalk({ player: p, npc });
    const widgetId = source === "prompt" ? core.OptionDialogue.OPTIONS_WIDGET_ID : (217 << 16) | 5;
    await W.send(p, { type: "dialogue_continue", widgetId, childIndex: source === "prompt" ? 1 : -1 });
    tutorial.lobbyTalk({ player: p, npc });
    W.tick();
    assert.equal(out.getChatboxGroupId(), 217);
    await next(p);
    assert.equal(out.getChatboxGroupId(), 231);
  });
}

for (const ticks of [0, 2, 4]) {
  test("queued logout prevents landing after " + ticks + " ticks", async t => {
    const p = await depart(t);
    W.tick(ticks);
    p.setRunEnergy(35);
    const moves = t.mock.method(p, "moveTo"), energy = t.mock.method(p, "setRunEnergy");
    p.requestLogout();
    assert.ok(p.isLeavingWorld());
    W.tick();
    assert.deepEqual({
      moves: moves.mock.callCount(),
      refills: energy.mock.calls.filter(call => call.arguments[0] === 100).length,
    }, { moves: 0, refills: 0 });
    assert.equal(tutorial.inTutorial(p), false);
    assert.equal(p.getPacketSender().isSubInterfaceOpen(174), false);
  });
}

for (const returning of [false, true]) for (const group of [174, 392]) {
  test((returning ? "return" : "arrival") + " preserves overlay " + group, async t => {
    const p = await depart(t), out = p.getPacketSender();
    const target = require("../plugins/minigames/soulwars/Common.SoulWars").component("toplevel_osrs_stretch:overlay_atmosphere");
    W.tick(6);
    assert.ok(tutorial.inTutorial(p));
    if (returning) {
      tutorial.leave(p);
      W.tick(3);
      assert.equal(tutorial.inTutorial(p), false);
    }
    out.sendSubInterface(target, group, 1);
    const mount = out.getSubInterfaceAt(target);
    W.tick(2);
    assert.equal(out.getSubInterfaceAt(target), mount);
    W.tick(2);
    assert.equal(out.getSubInterfaceAt(target), mount);
    if (!returning) {
      tutorial.leave(p);
      W.tick(8);
    }
  });
}

for (const value of ["1", true, [1], 1, 0]) {
  test("tutorial login reads saved flags " + JSON.stringify(value), t => {
    const p = recruit(t), expected = Number(value);
    for (const name of ["met", "started", "finished"]) p.setAttribute(tutorial.ATTRIBUTES[name], value);
    const { PluginManager } = require("../dist/plugins/PluginManager");
    PluginManager.emitPlayerLogin({ player: p, username: p.getUsername(), isNewAccount: false });
    const flags = ["met_nomad", "started_tutorial", "finished_tutorial", "tutorial"];
    const values = flags.map(name => p.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId("soul_wars_" + name)));
    assert.deepEqual(values, [expected, expected, expected, expected * 16]);
    assert.equal(tutorial.finished(p), Boolean(expected));
  });
}

for (const delay of [0, 1]) for (const group of [174, 392]) {
  test("overlay " + group + " at departure +" + delay + " survives arrival", async t => {
    const p = await depart(t), out = p.getPacketSender();
    const target = require("../plugins/minigames/soulwars/Common.SoulWars").component("toplevel_osrs_stretch:overlay_atmosphere");
    if (delay) W.tick(delay);
    out.sendSubInterface(target, group, 1);
    const mount = out.getSubInterfaceAt(target);
    assert.ok(mount);
    for (let tick = delay + 1; tick <= 9; tick++) {
      W.tick();
      assert.equal(out.getSubInterfaceAt(target), mount, "departure +" + tick);
    }
    assert.ok(tutorial.inTutorial(p));
    tutorial.leave(p);
    W.tick(8);
    assert.equal(out.getSubInterfaceAt(target), mount);
  });
}

for (const type of ["dialogue_continue", "widget_action"]) for (const group of [217, 229, 231]) {
  test(type + " from a retired Nomad page cannot advance replacement dialogue from group " + group, async t => {
    const p = recruit(t), out = p.getPacketSender();
    if (group === 229) {
      for (const skill of core.Skill.values()) if (skill !== core.Skill.HITPOINTS) p.getSkillManager().setMaxLevels(skill, 1, false);
      await offer(p);
      await next(p);
      await next(p);
      await next(p);
    } else {
      tutorial.lobbyTalk({ player: p, npc });
      if (group === 231) await next(p);
    }
    assert.equal(out.getChatboxGroupId(), group);
    const child = group === 229 ? 4 : 5;
    if (type === "widget_action") await W.click(p, group, child, -1);
    else await W.send(p, { type, widgetId: (group << 16) | child, childIndex: -1 });
    let replies = 0;
    const chain = new core.DialogueChainBuilder();
    if (group === 231) chain.add(new core.NpcDialogue(0, npc.getId(), "Continue?", "Nomad", 573));
    if (group === 217) chain.add(new core.PlayerDialogue(0, "Continue?", 588));
    if (group === 229) chain.add(new core.StatementDialogue(0, "Continue?"));
    chain.add(new core.ActionDialogue(1, { execute: () => replies++ }));
    p.getDialogueManager().startDialogues(chain);
    W.tick();
    assert.equal(out.getChatboxGroupId(), group);
    assert.ok(p.getDialogueManager().isActive());
    assert.equal(replies, 0);
    await next(p);
    assert.equal(replies, 1);
  });
}
