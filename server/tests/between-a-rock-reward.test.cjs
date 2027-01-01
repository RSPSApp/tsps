const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");
before(H.boot);
after(H.shutdown);

const CLAIM = "between-a-rock:handoff";
const out = f => f.player.getPacketSender();
const picks = f => f.player.getInventory().getAmount(1275);
const group = f => out(f).getChatboxGroupId();
const close = f => H.button(f, 153, 16);
const resume = { type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 };

async function exit(t, ore = true) {
  const f = H.actor(t, { stage: 90, at: [2374, 4956, 0], worn: [4567], items: Array(6).fill(444) });
  f.npc = H.spawn(f, 6262, H.DONDAKAN_TILE);
  require("../plugins/quests/betweenarock/Mine.BetweenARock").startTimer(f.player);
  await H.objectOption(f, 5979, [2373, 4956], 2);
  await H.until(f, "You are no match");
  await H.continueLine(f);
  const npc = [...H.core.World.getNpcs()].find(n => n?.getOwner() === f.player && n.getId() >= 1227 && n.getId() <= 1235);
  assert.ok(npc);
  // Simulate an inventory change between lethal damage and settlement.
  if (!ore) f.player.getInventory().deleteNumber(444, 6);
  H.PM.emitNpcDeath({ npc, npcId: npc.getId(), killer: f.player });
  assert.equal(out(f).getVarbit(299), 100);
  assert.equal(f.player.getInventory().getAmount(444), 0);
  H.tick(f);
  return f;
}

async function finish(f) {
  await H.talk(f, f.npc);
  assert.match(H.shown(f)?.text ?? "", /whole cave was shaking/);
  await H.until(f, "No no, thank you!");
  await H.continueLine(f);
  assert.equal(f.player.getInterfaceId(), 153);
  assert.equal(H.quest().getStage(f.player), 100);
  assert.equal(out(f).getVarbit(299), 110);
  assert.deepEqual(f.xp.map(x => x.amount), [5000, 5000, 5000]);
  assert.equal(picks(f), 0);
}

async function notice(t) {
  const f = await exit(t);
  await finish(f);
  await close(f);
  assert.equal(group(f), 229);
  assert.equal(picks(f), 0);
  return f;
}

async function collect(f) {
  await H.continueLine(f);
  assert.equal(group(f), 193);
  assert.equal(picks(f), 1);
  assert.equal(H.shown(f).text, "Dondakan gives you a rune pickaxe.");
  assert.equal(f.player.getAttribute(CLAIM), "");
}

test("deferred 229:3 splits the gold notice after disappeared! (4155 and 4806)", async t => {
  const f = await notice(t);
  const widget = (229 << 16) | 3;
  const text = f.calls.findLast(c => c.name === "sendString" && c.args[1] === widget);
  assert.equal(text?.args[0], "You suddenly notice all the gold in your inventory has disappeared!<br>It must have been absorbed into the rock!");
  const align = f.calls.findLast(c => c.name === "sendClientScript" && c.args[0] === 600 && c.args.at(-1) === widget);
  assert.deepEqual(align?.args, [600, 1, 1, 31, widget]);
});

test("153:16 opens the deferred notice and only 229:4 releases the pickaxe (4155-58 and 4806-09)", async t => {
  const f = await notice(t);
  H.ticks(f, 8);
  assert.equal(picks(f), 0);
  await f.connection.dispatch([{ ...resume, widgetId: (229 << 16) | 3 }]);
  H.tick(f);
  assert.equal(group(f), 229);
  assert.equal(picks(f), 0);
  await collect(f);
  await f.connection.dispatch([resume]);
  H.tick(f);
  assert.equal(picks(f), 1);
  assert.equal(group(f), 193);
  await H.continueLine(f);
  await H.talk(f, f.npc);
  assert.match(H.shown(f).text, /How are you doing/);
  assert.equal(picks(f), 1);
});

for (const ore of [false, true]) {
  test(ore ? "idle exit shows the notice once at +6" : "no ore, no gold notice", async t => {
    const f = await exit(t, ore);
    H.ticks(f, 4);
    assert.equal(group(f), -1);
    H.tick(f);
    assert.equal(group(f), ore ? 229 : -1);
    if (ore) await H.continueLine(f);
    await finish(f);
    await close(f);
    assert.equal(group(f), 193);
    assert.equal(picks(f), 1);
  });
}

test("full at delivery drops one owned pickaxe", async t => {
  const f = await notice(t);
  for (let i = 0; i < 28 && !f.player.getInventory().isFull(); i++) f.player.getInventory().add(new H.core.Item(2347, 1));
  await H.continueLine(f);
  assert.equal(picks(f), 0);
  const drops = H.core.World.getItems().filter(x => x.getItem().getId() === 1275 && x.getOwner() === f.player.getUsername());
  t.after(() => {
    for (const drop of drops) H.core.ItemOnGroundManager.deregister(drop);
    H.core.ItemOnGroundManager.process();
    assert.ok(drops.every(drop => !H.core.World.getItems().includes(drop)));
  });
  assert.equal(drops.length, 1);
  assert.deepEqual(H.xy(drops[0].getPosition()), H.xy(f.player.getLocation()));
  assert.equal(f.messages.filter(x => x.text.includes("dropped it on the ground")).length, 1);
  assert.equal(f.player.getAttribute(CLAIM), "");
});

for (const where of ["exit", "scroll", "notice", "paid"]) {
  test("World.process logout and SQLite reload at " + where, async t => {
    const f = await exit(t);
    if (where !== "exit") await finish(f);
    if (where === "notice" || where === "paid") await close(f);
    if (where === "paid") await collect(f);
    const g = await H.logoutAndReload(t, f);
    g.npc = f.npc;
    if (where === "exit") {
      await finish(g);
      await close(g);
    } else {
      await H.talk(g, g.npc);
      assert.deepEqual(g.xp, []);
    }
    if (where === "paid") assert.match(H.shown(g).text, /How are you doing/);
    else {
      assert.equal(group(g), 229);
      assert.equal(picks(g), 0);
      await collect(g);
    }
    assert.equal(picks(g), 1);
  });
}

test("only a valid outstanding claim can pay on a completed SQLite save", async t => {
  const pending = await exit(t, false);
  await finish(pending);
  const claim = await H.logoutAndReload(t, pending);
  await H.talk(claim, pending.npc);
  assert.equal(picks(claim), 1);
  assert.equal(group(claim), 193);
  for (const value of [undefined, { toString: null }, ["notice"], true, false, 0.5, -1, 4294967297, "ore"]) {
    const f = H.actor(t, { stage: 100 });
    if (value !== undefined) f.player.setAttribute(CLAIM, value);
    const g = await H.logoutAndReload(t, f);
    const npc = H.spawn(g, 6262, H.DONDAKAN_TILE);
    await H.talk(g, npc);
    assert.match(H.shown(g).text, /How are you doing/);
    assert.equal(picks(g), 0);
    assert.deepEqual(g.xp, []);
  }
});

test("stopCalledOff keeps the current claim usable once", async t => {
  const f = await notice(t);
  H.PM.emitServerShutdown({ timestamp: Date.now() });
  H.tick(f);
  await collect(f);
});

for (const name of ["ANCIENT", "LUNAR", "ARCEUUS", "LEVER", "LADDER_UP", "PURO_PURO"]) {
  test(name + " interrupts the notice without paying or stopping the teleport", async t => {
    const f = await notice(t);
    const type = H.core.TeleportType[name];
    assert.ok(!type.getOptions().busy);
    H.core.TeleportHandler.teleport(f.player, new H.core.Location(3222, 3218, 0), type, false);
    await f.connection.dispatch([resume]);
    H.ticks(f, 16);
    assert.deepEqual(H.xy(f.player.getLocation()), [3222, 3218, 0]);
    assert.equal(picks(f), 0);
    assert.equal(f.player.getAttribute(CLAIM), "notice");
    assert.notEqual(group(f), 229);
  });
}

for (const busyVarbit of [false, true]) {
  test("movement-only obstacle retains its hold, busyVarbit=" + busyVarbit, async t => {
    const f = await notice(t);
    const { player } = f;
    require("../plugins/skills/agility/ObstacleRunner.Agility").run({ player }, [{ wait: 10 }], { busyVarbit });
    await f.connection.dispatch([resume]);
    H.tick(f);
    assert.ok(player.getMovementQueue().isMovementBlocked());
    assert.equal(out(f).getVarbit(12393), Number(busyVarbit));
    H.ticks(f, 12);
    assert.equal(player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(picks(f), 0);
    assert.equal(player.getAttribute(CLAIM), "notice");
  });
}

for (const kind of ["chat", "modal", "transient", "unwatched"]) {
  test(kind + " replacement retires only the notice and Talk-to resumes it", async t => {
    const f = await notice(t);
    const target = (161 << 16) | 16;
    if (kind === "chat") out(f).sendChatboxInterface(219);
    if (kind === "modal") out(f).sendSubInterface(target, 94, 0);
    if (kind === "transient") out(f).sendSubInterface(target, 94, 3).closeSubInterface(target);
    if (kind === "unwatched") {
      f.player.setPlayerBot(true);
      out(f).sendInterface(94);
      f.player.setInterfaceId(-1);
      f.player.setPlayerBot(false);
    }
    await f.connection.dispatch([resume]);
    H.tick(f);
    assert.equal(picks(f), 0);
    if (kind === "chat") assert.equal(group(f), 219);
    if (kind === "modal") assert.equal(out(f).getSubInterfaceAt(target).groupId, 94);
    out(f).sendInterfaceRemoval();
    await H.talk(f, f.npc);
    assert.equal(group(f), 229);
    await collect(f);
  });
}

for (const lines of [1, 2]) {
  for (const queued of [false, true]) {
    test(`replacement statement stays on line one (lines=${lines}, queued=${queued})`, async t => {
      const f = await notice(t);
      const { DialogueChainBuilder, StatementDialogue } = H.core;
      const chain = new DialogueChainBuilder().add(new StatementDialogue(0, "First"));
      if (lines === 2) chain.add(new StatementDialogue(1, "Second"));
      if (queued) await f.connection.dispatch([resume]);
      f.player.getDialogueManager().startDialogues(chain, {});
      H.tick(f);
      assert.equal(group(f), 229);
      assert.equal(H.shown(f).text, "First");
      await H.continueLine(f);
      if (lines === 2) {
        assert.equal(H.shown(f).text, "Second");
        await H.continueLine(f);
      }
      assert.equal(group(f), -1);
      assert.equal(picks(f), 0);
      assert.equal(f.player.getAttribute(CLAIM), "notice");
    });
  }
}

test("a queued Continue for another mount cannot collect from a new 229", async t => {
  const f = await notice(t);
  const target = (162 << 16) | 568;
  const old = out(f).getSubInterfaceAt(target);
  await f.connection.dispatch([resume]);
  out(f).sendInterfaceRemoval();
  H.PM.emitNpcInteraction({ player: f.player, npc: f.npc, npcId: f.npc.getContentId(f.player), clickType: 1, handled: false });
  assert.equal(group(f), 229);
  assert.notEqual(out(f).getSubInterfaceAt(target), old);
  H.tick(f);
  assert.equal(group(f), 229);
  assert.equal(picks(f), 0);
  await collect(f);
});

test("walking away preserves the destination and leaves the claim with Dondakan", async t => {
  const f = await notice(t);
  await f.connection.dispatch([{ type: "move", worldX: 2826, worldY: 10168, modifierFlags: 0, run: false }]);
  H.ticks(f, 8);
  assert.deepEqual(H.xy(f.player.getLocation()), [2826, 10168, 0]);
  assert.equal(picks(f), 0);
  assert.equal(f.player.getAttribute(CLAIM), "notice");
});

test("interrupted finishing talk defers the idle notice until a successful hand-in", async t => {
  const f = await exit(t);
  await H.talk(f, f.npc);
  await f.connection.dispatch([{ type: "interface_close" }]);
  H.ticks(f, 8);
  assert.equal(group(f), -1);
  assert.equal(picks(f), 0);
  await finish(f);
  await close(f);
  await collect(f);
});

test("a replacement over the scroll cancels automatic delivery and preserves the claim", async t => {
  const f = await exit(t, false);
  await finish(f);
  const target = (161 << 16) | 17;
  out(f).sendSubInterface(target, 94, 3).closeSubInterface(target);
  await close(f);
  assert.equal(picks(f), 0);
  assert.notEqual(group(f), 193);
  await H.talk(f, f.npc);
  assert.equal(picks(f), 1);
  assert.equal(group(f), 193);
});

test("space freed after the scroll avoids both the drop and its warning", async t => {
  const f = await exit(t);
  const inv = f.player.getInventory();
  for (let i = 0; i < 28 && !inv.isFull(); i++) inv.add(new H.core.Item(2347, 1));
  assert.ok(inv.isFull());
  await finish(f);
  await close(f);
  inv.deleteNumber(2347, 1);
  await collect(f);
  assert.ok(![...f.messages, ...f.said].some(x => x.text.includes("dropped it on the ground")));
});
