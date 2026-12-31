const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");
const runtime = require("../plugins/quests/QuestRuntime");
const BALL = 4579, DWARF = 6262;
const stage = (f) => H.quest().getStage(f.player);
const out = (f) => f.player.getPacketSender();
const count = (f) => f.player.getInventory().getAmount(BALL);
const stopCalledOff = () => H.PM.emitServerShutdown({ timestamp: Date.now() });
before(H.boot);
after(H.shutdown);

function actor(t, start = false) {
  const f = H.actor(t, { stage: start ? 0 : 60, items: [BALL, BALL] });
  f.npc = H.spawn(f, DWARF, H.DONDAKAN_TILE);
  if (start) {
    for (const key of ["dwarf_cannon", "fishing_contest"]) {
      const quest = runtime.getRegisteredQuests().findLast((q) => q.key === key);
      quest.setStage(f.player, quest.completionValue);
    }
    for (const skill of ["SMITHING", "MINING", "DEFENCE"]) {
      f.player.getSkillManager().setMaxLevels(H.core.Skill[skill], 50, false);
    }
  }
  return f;
}

async function offer(f) {
  await H.talk(f, f.npc);
  await H.until(f, "Why are you firing");
  await H.choose(f, "Why are you firing");
  await H.until(f, "Yes.");
}

async function loaded(f) {
  await H.useOnNpc(f, BALL, f.npc);
  await H.until(f, "Yes, I'm sure");
  await H.choose(f, "Yes, I'm sure");
  await H.until(f, "It breaks my heart");
}

async function fire(t) {
  const f = actor(t);
  await loaded(f);
  await H.continueLine(f);
  assert.equal(count(f), 1);
  assert.equal(out(f).getVarbit(313), 1);
  return f;
}

async function finish(f) {
  assert.match(H.shown(f)?.text ?? "", /^Did\.\.\. did/);
  await H.until(f, "Don't be silly now.");
  assert.equal(stage(f), 60);
  await H.continueLine(f);
  assert.equal(stage(f), 70);
  assert.equal(out(f).getVarbit(299), 70);
  assert.equal(count(f), 1);
}

test("Yes opens the player's reply, Continue starts on Welcome aboard without bit 300", async (t) => {
  const f = actor(t, true);
  await offer(f);
  await H.choose(f, "Yes.");
  assert.equal(H.shown(f).text, "Sure, sounds interesting!");
  assert.equal(stage(f), 0);
  await H.button(f, 161, 62);
  assert.equal(count(f), 2);
  assert.equal(H.shown(f).text, "Sure, sounds interesting!");
  await H.continueLine(f);
  assert.equal(stage(f), 10);
  assert.equal(H.shown(f).text, "Welcome aboard then!");
  assert.equal(out(f).getVarbit(300), 0);
  assert.ok(!H.callsNamed(f, "sendVarbit").some(({ args }) => args[0] === 300));
});

test("Continue accepts the offer below the wiki skill levels, which are not required to start", async (t) => {
  const f = actor(t, true);
  await offer(f);
  await H.choose(f, "Yes.");
  assert.equal(H.shown(f).text, "Sure, sounds interesting!");
  assert.equal(out(f).getChatboxGroupId(), 217);
  // Wiki: 50 Smithing, 40 Mining and 30 Defence are boostable and not required to start;
  // each is gated at the step that needs it instead (the helmet's 50 Smithing among them).
  f.player.getSkillManager().setMaxLevels(H.core.Skill.SMITHING, 49, false);
  await H.continueLine(f);
  assert.equal(stage(f), 10);
  assert.equal(H.shown(f).text, "Welcome aboard then!");
  assert.ok(!f.messages.some(({ text }) => text.includes("Smithing level of at least 50")));
});

test("a second 219 takes the offer's place before selection", async (t) => {
  const f = actor(t, true);
  await offer(f);
  const prompt = H.MultiChatboxPrompt;
  const childIndex = prompt.getPending(f.player).options.indexOf("Yes.") + 1;
  assert.ok(childIndex > 0);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: prompt.OPTIONS_WIDGET_ID, childIndex }]);
  let answered = false;
  prompt.showPrompt("test", f.player, "Replacement", ["Next", () => { answered = true; }]);
  H.tick(f);
  assert.equal(out(f).getChatboxGroupId(), 219);
  assert.equal(stage(f), 0);
  assert.equal(answered, false);
  assert.equal(H.shown(f).title, "Replacement");
  await H.choose(f, "Next");
  assert.equal(answered, true);
  assert.equal(stage(f), 0);
});

for (const held of [true, false]) {
  for (const packet of [{ type: "dialogue_input", value: "abc" }, { type: "dialogue_amount", amount: 5 }]) {
    test((held ? "held " : "instant ") + packet.type + " retires acceptance and preserves the reply", async (t) => {
      const f = actor(t, true);
      await offer(f);
      await H.choose(f, "Yes.");
      const answers = [];
      const action = { execute(value) { answers.push(value); } };
      if (packet.amount) {
        f.player.setEnteredAmountAction(action);
        out(f).sendEnterAmountPrompt("Amount?");
      } else {
        f.player.setEnteredSyntaxAction(action);
        out(f).sendEnterInputPrompt("Name?");
      }
      if (held) H.tick(f);
      await f.connection.dispatch([packet, { type: "dialogue_continue", widgetId: (217 << 16) | 5, childIndex: -1 }]);
      f.connection.processTurnPackets();
      H.tick(f);
      assert.deepEqual(answers, [packet.amount ?? packet.value]);
      assert.equal(stage(f), 0);
      assert.equal(H.shown(f), null);
      await offer(f);
      await H.choose(f, "Yes.");
      await H.continueLine(f);
      assert.equal(stage(f), 10);
    });
  }
}

test("losing both balls before Continue prevents a free shot", async (t) => {
  const f = actor(t);
  await loaded(f);
  f.player.getInventory().deleteNumber(BALL, 2);
  await H.continueLine(f);
  H.ticks(f, 10);
  assert.equal(stage(f), 60);
  assert.equal(out(f).getVarbit(313), 0);
  assert.equal(H.shown(f), null);
});

for (const [name, interrupt] of Object.entries({
  walk: (f) => f.connection.dispatch([{ type: "move", worldX: 2826, worldY: 10168, modifierFlags: 0, run: false }]),
  placement: (f) => f.player.moveTo(f.player.getLocation().clone()),
  death: (f) => f.player.setHitpoints(0),
  force: (f) => f.player.setForceMovement(new H.core.ForceMovement(f.player.getLocation().clone(), new H.core.Location(1, 0, 0), 0, 60, 2, 0)),
  modal: (f) => out(f).sendSubInterface((161 << 16) | 16, 94, 0),
  window: (f) => { f.player.setInterfaceId(94); f.player.setInterfaceId(-1); },
  replacement: (f) => out(f).sendChatboxInterface(219),
  busy: (f) => out(f).sendVarbit(12393, 1),
  hold: (f) => f.player.getMovementQueue().setBlockMovement(true),
})) {
  test(name + " interrupts the paid shot without playing a stale reply", async (t) => {
    const f = await fire(t);
    await interrupt(f);
    f.connection.processTurnPackets();
    H.ticks(f, 11);
    assert.equal(H.shown(f), null);
    assert.equal(out(f).getCameraState().mode, "follow");
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), name === "hold");
    if (name === "busy") assert.equal(out(f).getVarbit(12393), 1);
    if (name === "replacement") assert.equal(out(f).getChatboxGroupId(), 219);
    if (name === "modal") assert.equal(out(f).getSubInterfaceAt((161 << 16) | 16).groupId, 94);
    assert.equal(stage(f), 60);
    assert.equal(count(f), 1);
    assert.equal(H.callsNamed(f, "sendSound").filter((c) => c.args[0] === 1408).length, 0);
  });
}

for (const name of ["ANCIENT", "LUNAR", "ARCEUUS", "LEVER", "LADDER_UP", "PURO_PURO", "NORMAL"]) {
  test(name + " owns its own busy and movement after firing", async (t) => {
    const f = await fire(t);
    const type = H.core.TeleportType[name];
    H.core.TeleportHandler.teleport(f.player, new H.core.Location(3222, 3218, 0), type, false);
    H.tick(f);
    assert.equal(out(f).getVarbit(12393), Number(!!type.getOptions().busy && f.player.isTeleportingReturn()));
    H.ticks(f, 15);
    assert.deepEqual(H.xy(f.player.getLocation()), [3222, 3218, 0]);
    assert.equal(stage(f), 60);
    assert.equal(H.shown(f), null);
  });
}

test("a cancelled stop continues once, and the spare ball resumes the interrupted reply", async (t) => {
  const f = await fire(t);
  stopCalledOff();
  H.ticks(f, 9);
  assert.match(H.shown(f).text, /^Did/);
  await f.connection.dispatch([{ type: "interface_close" }]);
  H.tick(f);
  await H.useOnNpc(f, BALL, f.npc);
  await finish(f);
  assert.equal(H.callsNamed(f, "sendSound").filter((c) => c.args[0] === 1408).length, 1);
});

test("stage 50 SQLite reload cannot turn a stale fired flag into a paid shot", async (t) => {
  const f = H.actor(t, { stage: 50 });
  const npc = H.spawn(f, DWARF, H.DONDAKAN_TILE);
  const fired = "quest.between_a_rock.fired-cannonball";
  f.player.setAttribute(fired, true);
  const g = await H.logoutAndReload(t, f);
  assert.equal(stage(g), 50);
  assert.equal(count(g), 0);
  const before = out(g).getVarbit(313);
  await H.talk(g, npc);
  await H.until(g, "Well, we're not very much closer to a solution then, are we?");
  await H.continueLine(g);
  assert.equal(stage(g), 60);
  await H.choose(g, "I'll be back later.");
  await H.talk(g, npc);
  assert.doesNotMatch(H.shown(g).text, /^Did\.\.\. did/);
  assert.equal(before, 0);
  assert.equal(g.player.getAttribute(fired), false);
  assert.equal(out(g).getVarbit(313), 0);
  await H.finishChat(g);
  assert.equal(stage(g), 60);
  assert.equal(count(g), 0);
});

test("World logout during flight saves the paid shot and Talk-to resumes without firing", async (t) => {
  const f = await fire(t);
  const g = await H.logoutAndReload(t, f);
  assert.equal(out(g).getVarbit(313), 1);
  assert.equal(count(g), 1);
  assert.match(H.quest().buildJournal(g.player, H.quest()).join(" "), /Talk to .*Dondakan/);
  await H.talk(g, f.npc);
  await finish(g);
  assert.equal(H.callsNamed(g, "sendCameraMoveTo").length, 0);
});

test("queued movement survives opening the offer and stepping away ends it", (t) => {
  const f = actor(t, true);
  const { player, npc } = f;
  const queue = player.getMovementQueue();
  queue.walkStep(1, 0);
  assert.ok(queue.hasPendingWork());
  H.PM.emitNpcInteraction({ player, npc, npcId: npc.getContentId(player), clickType: 1, handled: false });
  assert.equal(H.shown({ player }).text, "Hello!");
  assert.ok(queue.hasPendingWork());
  queue.process();
  assert.equal(player.getLocation().getX(), 2826);
  H.tick(f);
  assert.equal(H.shown(f), null);
});

test("the offer still requires both prerequisite quests, but not the wiki skill levels", async (t) => {
  const f = H.actor(t);
  f.npc = H.spawn(f, DWARF, H.DONDAKAN_TILE);
  await offer(f);
  await H.choose(f, "Yes.");
  assert.equal(stage(f), 0);
  assert.equal(H.shown(f), null);
  assert.ok(f.messages.some(({ text }) => text.includes("Fishing Contest")));
  assert.ok(f.messages.some(({ text }) => text.includes("Dwarf Cannon")));
  assert.ok(!f.messages.some(({ text }) => text.includes("Smithing level of at least 50")));
});

test("a transient main window invalidates the final explanation before Continue", async (t) => {
  const f = await fire(t);
  await H.until(f, "Don't be silly now.");
  f.player.setInterfaceId(94).setInterfaceId(-1);
  await H.continueLine(f);
  assert.equal(stage(f), 60);
  assert.equal(H.shown(f), null);
  await H.talk(f, f.npc);
  await finish(f);
});

test("a malformed fired flag grants no free progress", async (t) => {
  const f = actor(t);
  f.player.setAttribute("quest.between_a_rock.fired-cannonball", "true");
  await loaded(f);
  await H.continueLine(f);
  assert.equal(count(f), 1);
  assert.equal(stage(f), 60);
  H.ticks(f, 9);
  await finish(f);
});

test("the shot menu yields its mount to a make menu", async (t) => {
  const f = actor(t);
  await H.useOnNpc(f, BALL, f.npc);
  await H.until(f, "Yes, I'm sure");
  const { CreationMenu } = require("../dist/game/model/menu/CreationMenu");
  out(f).sendCreationMenu(new CreationMenu("Make?", [1985], { execute() {} }));
  H.tick(f);
  assert.equal(out(f).getSubInterfaceAt((162 << 16) | 568).groupId, 270);
  assert.equal(H.shown(f), null);
  assert.equal(count(f), 2);
});
