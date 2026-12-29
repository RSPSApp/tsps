// Captain Barnaby's Rimmington option, then Cross on the ship. Real maps, plugins and packets.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const Common = require("../plugins/world/ferries/Common.Ferries");

const ARDOUGNE = [3650, 2679, 3275], BRIMHAVEN = [8764, 2773, 3229];
const DECK = [2915, 3221, 1], DOCK = [2915, 3225, 0];
const FADE = (161 << 16) | 1, COINS = 995;
h.tick = h.worldTick;
before(() => h.setup([ARDOUGNE.slice(1), BRIMHAVEN.slice(1), DOCK, [3222, 3218]], { definitions: true }));
after(() => h.teardown());

const where = ({ player }) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
const coins = ({ player }) => player.getInventory().getAmount(COINS);
const overlay = ({ player }) => player.getPacketSender().getSubInterfaceAt(FADE);
async function send(f, ...packets) {
  await f.connection.dispatch(packets);
  f.connection.processTurnPackets();
}

function passenger(t, [id, x, y] = ARDOUGNE, distance = 1) {
  const f = h.actor(t, { at: [x + distance, y, 0], done: [] });
  f.player.getInventory().adds(COINS, 100);
  f.captain = h.spawn(f, id, [x, y, 0]);
  f.captain.getMovementQueue().setBlockMovement(true);
  h.ticks(f, 2);
  const actions = f.captain.getCurrentDefinition(f.player).getActions();
  f.option = { type: "npc_option", index: f.captain.getIndex(), clickType: actions.indexOf("Rimmington") + 1 };
  assert.ok(f.option.clickType);
  return f;
}

async function board(f) {
  await send(f, f.option);
  for (let i = 0; i < 12 && !Common.travelling(f.player); i++) h.tick(f);
  assert.ok(Common.travelling(f.player), "boarded");
  assert.equal(coins(f), 70);
  assert.equal(overlay(f)?.groupId, 174);
}

// rsprox.com e57070ebe74b41f9bae223cace785a1c t3828-3837, 93016b8ba75f4a3390e0351f3ffc9e04 t2010-2018.
test("the third tick puts the passenger on deck, then Cross reaches the dock", async (t) => {
  for (const port of [ARDOUGNE, BRIMHAVEN]) {
    const f = passenger(t, port);
    await board(f);
    const start = f.tick;
    h.ticks(f, 2);
    assert.equal(where(f)[2], 0);
    h.tick(f);
    assert.deepEqual(where(f), DECK);
    assert.ok(f.messages.some(m => m.tick === start + 3 && m.text === "You board the ship and sail to Rimmington."));
    h.tick(f);
    await h.clickObject(f, 34670, [2915, 3223]);
    assert.deepEqual(where(f), DOCK);
    assert.equal(coins(f), 70);
    assert.equal(overlay(f), undefined);
  }
});

test("walk up from two, three or five tiles, mid-walk or over a box, and pay once", async (t) => {
  for (const mode of [2, 3, 5, "walking", "box", "double"]) {
    const f = passenger(t, ARDOUGNE, typeof mode === "number" ? mode : 1);
    if (mode === "walking") await send(f, { type: "move", worldX: 2683, worldY: 3275, modifierFlags: 0 });
    if (mode === "box") h.core.StatementDialogue.send(f.player, "Other");
    if (mode === "double") await send(f, f.option);
    await board(f);
    h.ticks(f, 9);
    assert.deepEqual(where(f), DECK, String(mode));
    assert.equal(coins(f), 70);
  }
});

const { encodePlaySong, SONG_NO_FADES, encodePlayJingle, encodeVarbit, encodeWidgetOpenSub } = require("../dist/net/protocol/ClientProtocol");
const { CreationMenu } = require("../dist/game/model/menu/CreationMenu");
const BUSY = 12393;
const fadeFrame = args => encodeWidgetOpenSub(FADE, 174, 1, { postScripts: [{ scriptId: 948, args }] });
function record(f) {
  const session = f.player.getSession(), write = session.sendClientPacket.bind(session);
  const frames = [];
  session.sendClientPacket = (frame, ...rest) => {
    frames.push([f.tick, Buffer.from(frame)]);
    return write(frame, ...rest);
  };
  return frame => frames.filter(([, sent]) => sent.equals(frame)).map(([tick]) => tick);
}

test("from a paid dialogue, Inventory leaves the destination menu usable", async (t) => {
  const f = passenger(t);
  await h.talk(f, f.captain);
  for (let i = 0; i < 10 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
  assert.equal(f.player.getInventory().get(0).getId(), COINS);
  await send(f, widget(161, 62));
  h.tick(f);
  assert.equal(h.shown(f)?.who, "menu");
  await h.choose(f, "I'd like to go to Rimmington.");
  for (let i = 0; i < 10 && h.shown(f) && !Common.travelling(f.player); i++) await h.continueLine(f);
  h.ticks(f, 9);
  assert.deepEqual(where(f), DECK);
  assert.equal(coins(f), 70);
  free(f);
});

test("area music falls silent without a fade immediately before the departure cue", async (t) => {
  const f = passenger(t), session = f.player.getSession();
  session.setCurrentMusicTrack(180);
  const sent = t.mock.method(session, "sendClientPacket");
  await board(f);
  const music = sent.mock.calls.map(call => call.arguments[0])
    .filter(frame => frame[0] === encodePlaySong(0)[0] || frame[0] === encodePlayJingle(0)[0]);
  assert.deepEqual(music.slice(-2), [encodePlaySong(147, SONG_NO_FADES), encodePlayJingle(171, 4500)]);
  h.ticks(f, 8);
  free(f);
});

test("the departure packet gives the short sailing cue its recorded length", async (t) => {
  const f = passenger(t), sent = record(f);
  await board(f);
  assert.deepEqual(sent(encodePlayJingle(171, 4500)), [f.tick]);
  h.ticks(f, 8);
  free(f);
});

test("busy brackets the deck crossing", async (t) => {
  const f = passenger(t), sent = record(f);
  await board(f);
  const start = f.tick;
  h.ticks(f, 8);
  assert.deepEqual(sent(encodeVarbit(BUSY, 1)), [start + 1]);
  assert.deepEqual(sent(fadeFrame([0, 255, 0, 0, 50])), [start]);
  assert.deepEqual(sent(fadeFrame([0, 0, 0, 255, 50])), sent(encodeVarbit(BUSY, 0)));
  assert.equal(sent(encodeVarbit(BUSY, 0)).length, 1);
  assert.equal(overlay(f), undefined);
});

function free(f) {
  assert.equal(Common.travelling(f.player), false);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(f.player.isUntargetable(), false);
  assert.equal(overlay(f), undefined);
  assert.equal(f.player.getPacketSender().getVarbit(BUSY), 0);
}
const away = () => new h.core.Location(3222, 3218, 0);

for (const name of ["ANCIENT", "LUNAR", "ARCEUUS", "LEVER", "LADDER_UP", "PURO_PURO"]) {
  for (const offset of [1, 2, 3]) {
    test(`Rimmington releases busy after ${name} at +${offset}`, async (t) => {
      const f = passenger(t);
      await board(f);
      h.ticks(f, offset);
      const sent = record(f);
      h.core.TeleportHandler.teleport(f.player, away(), h.core.TeleportType[name], false);
      for (let i = 0; i < 14; i++) {
        if (f.player.isTeleportingReturn()) assert.deepEqual(sent(encodeVarbit(BUSY, 0)), []);
        h.tick(f);
      }
      assert.deepEqual(where(f), [3222, 3218, 0]);
      free(f);
      assert.equal(sent(encodeVarbit(BUSY, 0)).length, 1);
    });
  }
}

test("cancelling a teleport also releases the crossing's busy bit", async (t) => {
  const f = passenger(t);
  await board(f);
  h.tick(f);
  h.core.TeleportHandler.teleport(f.player, away(), h.core.TeleportType.ANCIENT, false);
  h.tick(f);
  h.core.TaskManager.cancelTasks(f.player);
  h.ticks(f, 6);
  assert.notDeepEqual(where(f), [3222, 3218, 0]);
  free(f);
});

const Voyages = require("../plugins/world/ferries/Voyages.Ferries");
const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");

for (const [route, offset, destination] of [
  ["barnaby-rimmington", 1, DECK], ["barnaby-rimmington", 2, DECK],
  ["barnaby-brimhaven", 1, [2775, 3233, 1]],
]) {
  test(`ANCIENT at +${offset} hands busy to ${route} through its landing`, async (t) => {
    const f = passenger(t), p = f.player;
    await board(f);
    h.ticks(f, offset);
    const sent = record(f);
    h.core.TeleportHandler.teleport(p, new h.core.Location(2680, 3275, 0), h.core.TeleportType.ANCIENT, false,
      () => Voyages.travel(p, route));
    for (let i = 0; i < 20; i++) {
      h.tick(f);
      if (p.isTeleportingReturn() || Common.travelling(p)) assert.deepEqual(sent(encodeVarbit(BUSY, 0)), []);
    }
    assert.deepEqual(where(f), destination);
    free(f);
    assert.equal(sent(encodeVarbit(BUSY, 0)).length, 1);
  });
}

for (const [arrival, busyVarbit] of [[true, false], [false, true], [true, true]]) {
  test(`obstacle with busyVarbit=${busyVarbit} ${arrival ? "on arrival" : "at +3"} holds busy until completion`, async (t) => {
    const f = passenger(t), p = f.player;
    await board(f);
    h.ticks(f, arrival ? 1 : 3);
    const sent = record(f);
    const start = () => runner.run({ player: p }, [{ wait: 10 }], { busyVarbit });
    if (arrival) h.core.TeleportHandler.teleport(p, away(), h.core.TeleportType.ANCIENT, false, start);
    else start();
    h.ticks(f, 8);
    assert.ok(runner.isBusy(p));
    assert.deepEqual(sent(encodeVarbit(BUSY, 0)), []);
    assert.equal(p.getPacketSender().getVarbit(BUSY), 1);
    h.ticks(f, 12);
    assert.ok(!runner.isBusy(p));
    free(f);
    assert.equal(sent(encodeVarbit(BUSY, 0)).length, 1);
  });
}

for (const arrival of [false, true]) {
  test(`a new busy write ${arrival ? "on ANCIENT arrival" : "at +3"} survives ferry cleanup`, async (t) => {
    for (const packed of [false, true]) {
      const f = passenger(t), p = f.player, out = p.getPacketSender();
      await board(f);
      h.ticks(f, 3);
      const sent = record(f);
      const replace = () => {
        if (packed) {
          const { baseVar, startBit } = h.core.CacheDefinitions.getVarbit(BUSY);
          out.sendConfig(baseVar, 1 << startBit);
        } else h.PM.emitCustomEvent("settings:setting-clicked", { player: p, settingId: 389, handled: false });
      };
      if (arrival) h.core.TeleportHandler.teleport(p, away(), h.core.TeleportType.ANCIENT, false, replace);
      else replace();
      h.ticks(f, 12);
      if (arrival) assert.deepEqual(where(f), [3222, 3218, 0]);
      assert.equal(out.getVarbit(BUSY), 1);
      assert.deepEqual(sent(encodeVarbit(BUSY, 0)), []);
      if (packed) out.sendVarbit(BUSY, 0);
      else {
        assert.equal(out.getVarbit(16075), 1);
        await send(f, { type: "dialogue_amount", amount: 37 });
        h.tick(f);
        assert.equal(out.getVarbit(11031), 37);
        assert.equal(out.getVarbit(16075), 0);
      }
      assert.equal(out.getVarbit(BUSY), 0);
    }
  });
}

test("a bank or held modal on teleport arrival keeps control", async (t) => {
  for (const owner of ["bank", "modal"]) {
    const f = passenger(t), p = f.player, out = p.getPacketSender();
    await board(f);
    h.tick(f);
    const sent = record(f);
    h.core.TeleportHandler.teleport(p, away(), h.core.TeleportType.ANCIENT, false, () => {
      if (owner === "bank") p.getBank(0).open();
      else out.setBusyModal(true);
    });
    h.ticks(f, 8);
    assert.deepEqual(where(f), [3222, 3218, 0]);
    if (owner === "bank") assert.equal(p.getInterfaceId(), 12);
    else assert.ok(out.isBusyModal());
    assert.deepEqual(sent(encodeVarbit(BUSY, 0)), [], owner);
    assert.equal(out.getVarbit(BUSY), 1, owner);
  }
});

const interrupts = {
  death(p) { p.setHitpoints(0); p.appendDeath(); },
  NORMAL(p) { h.core.TeleportHandler.teleport(p, away(), h.core.TeleportType.NORMAL, false); },
  TELE_TAB(p) { h.core.TeleportHandler.teleport(p, away(), h.core.TeleportType.TELE_TAB, false); },
  TELE_SCROLL(p) { h.core.TeleportHandler.teleport(p, away(), h.core.TeleportType.TELE_SCROLL, false); },
  same(p) { p.moveTo(p.getLocation().clone()); },
  far(p) { p.moveTo(away()); },
  step(p) { p.getLocation().setX(p.getLocation().getX() + 1); },
  forced(p) {
    const { TaskManager, ForceMovementTask, ForceMovement, Location } = h.core;
    TaskManager.submit(new ForceMovementTask(p, 4, new ForceMovement(p.getLocation().clone(), new Location(1, 0, 0), 0, 30, 0, -1)));
    assert.ok(p.getForceMovement());
  },
  cancelled(p) { h.core.TaskManager.cancelTasks(p); },
};
for (const [name, interrupt] of Object.entries(interrupts)) {
  test("Rimmington gives way to " + name + " before and after landing", async (t) => {
    for (const offset of [0, 1, 2, 3]) {
      const f = passenger(t);
      await board(f);
      h.ticks(f, offset);
      const sent = record(f);
      interrupt(f.player);
      h.tick(f);
      if (["NORMAL", "TELE_TAB", "TELE_SCROLL"].includes(name)) {
        assert.equal(f.player.isTeleportingReturn(), true);
        assert.deepEqual(sent(encodeVarbit(BUSY, 0)), []);
      }
      for (let i = 0; i < 12; i++) {
        if (f.player.isTeleportingReturn()) assert.deepEqual(sent(encodeVarbit(BUSY, 0)), []);
        h.tick(f);
      }
      assert.equal(f.messages.filter(m => m.text.includes("sail to Rimmington")).length, offset >= 3 ? 1 : 0);
      if (["NORMAL", "TELE_TAB", "TELE_SCROLL", "far"].includes(name)) assert.deepEqual(where(f), [3222, 3218, 0]);
      if (offset < 3) assert.notDeepEqual(where(f), DECK);
      assert.equal(coins(f), 70);
      free(f);
    }
  });
}

for (const exit of ["logout", "shutdown"]) {
  test(exit + " settles exactly once, even on the deck", async (t) => {
    for (let offset = 0; offset <= 7; offset++) {
      const f = passenger(t);
      await board(f);
      h.ticks(f, offset);
      if (exit === "logout") {
        h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
        h.core.TaskManager.cancelTasks(f.player);
      } else h.PM.emitServerShutdown({});
      h.ticks(f, 8);
      assert.deepEqual(where(f), DECK);
      assert.equal(f.messages.filter(m => m.text.includes("sail to Rimmington")).length, 1);
      free(f);
      if (exit === "shutdown") {
        await h.clickObject(f, 34670, [2915, 3223]);
        assert.deepEqual(where(f), DOCK);
      }
    }
  });
}

const widget = (groupId, childId) => ({ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, buttonNum: 1, slot: 0 });
test("a walk, Escape, run, quick prayer, emote and occupied Inventory leave the paid trip usable", async (t) => {
  const orb = h.core.CacheDefinitions.getComponentId("orbs:prayerbutton");
  for (const packet of [
    { type: "move", worldX: 2681, worldY: 3275, modifierFlags: 0 }, { type: "interface_close" },
    { type: "varp_transmit", varpId: 173, value: 1 }, widget(orb >>> 16, orb & 65535), widget(216, 2), widget(161, 62),
  ]) {
    const f = passenger(t);
    await board(f);
    assert.equal(f.player.getInventory().get(0).getId(), COINS);
    await send(f, packet);
    h.tick(f);
    assert.equal(overlay(f)?.groupId, 174);
    assert.equal(f.player.getPacketSender().getVarbit(BUSY), 1);
    h.ticks(f, 8);
    assert.deepEqual(where(f), DECK);
    free(f);
  }
});

test("landing respects other windows and their replies", async (t) => {
  for (const kind of ["bank", "modal", "book", "chat", "creation", "after landing", 0, 3, "amount", "input", "instant amount", "instant input"]) {
    const f = passenger(t), p = f.player, out = p.getPacketSender();
    await board(f);
    h.tick(f);
    const sent = record(f), answers = [];
    const action = { execute: value => answers.push(value) };
    let reply, foreign;
    if (kind === "after landing") h.ticks(f, 2);
    if (kind === "bank") p.getBank(0).open();
    else if (kind === "modal") out.setBusyModal(true);
    else if (kind === "book") out.sendInterface(392);
    else if (kind === "chat") p.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, "Other")));
    else if (kind === "creation" || kind === "after landing") out.sendCreationMenu(new CreationMenu("Make", [1755], { execute: (id, n) => answers.push(n) }));
    else if (typeof kind === "number") foreign = out.mountSubInterface((161 << 16) | 20, 392, kind);
    else if (kind.endsWith("amount")) {
      p.setEnteredAmountAction(action);
      out.sendEnterAmountPrompt("Amount");
      reply = { type: "dialogue_amount", amount: 7 };
    } else {
      p.setEnteredSyntaxAction(action);
      out.sendEnterInputPrompt("Name");
      reply = { type: "dialogue_input", value: "Hans" };
    }
    if (reply && kind.startsWith("instant")) await send(f, reply);
    h.ticks(f, 8);
    assert.deepEqual(where(f), DECK, String(kind));
    assert.equal(overlay(f), undefined);
    if (kind === "bank" || kind === "modal") {
      assert.deepEqual(sent(encodeVarbit(BUSY, 0)), []);
      assert.equal(out.getVarbit(BUSY), 1);
      if (kind === "bank") assert.equal(p.getInterfaceId(), 12);
    }
    if (kind === "book") assert.equal(p.getInterfaceId(), 392);
    if (kind === "chat") assert.equal(h.shown(f)?.text, "Other");
    if (foreign) assert.ok(out.getSubInterfaceAt(foreign.targetUid) === foreign);
    // moveTo ends a pending make-X question. One opened on deck belongs to the next action.
    if (kind === "creation") {
      assert.ok(!p.getCreationMenu());
      assert.equal(answers.length, 0);
    }
    if (kind === "after landing") {
      assert.equal(out.getSubInterfaceAt((162 << 16) | 568)?.groupId, 270);
      await send(f, { type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 2 });
      assert.deepEqual(answers, [2]);
    }
    if (reply) {
      if (!kind.startsWith("instant")) await send(f, reply);
      assert.deepEqual(answers, [reply.amount ?? reply.value]);
      await send(f, { type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 });
      assert.equal(coins(f), 70);
      p.moveTo(new h.core.Location(2680, 3275, 0));
      h.ticks(f, 2);
      await send(f, f.option);
      h.ticks(f, 10);
      assert.deepEqual(where(f), DECK);
      assert.equal(coins(f), 40);
    }
  }
});

test("a pre-existing or replacement fade and a new boss bar belong to their owners", async (t) => {
  for (const offset of [-1, 1, 3, 4]) {
    const f = passenger(t), player = f.player, out = player.getPacketSender();
    const mount = () => out.mountSubInterface(FADE, 174, 1);
    let foreign;
    if (offset < 0) foreign = mount();
    await board(f);
    h.ticks(f, Math.max(0, offset));
    if (offset >= 0) foreign = mount();
    h.PM.emitCustomEvent("boss-hud:show", { player, npcId: 2215, current: 33, maximum: 255 });
    h.ticks(f, 8);
    assert.ok(overlay(f) === foreign, String(offset));
    assert.equal(out.getVarbit(6099), 33);
    assert.deepEqual(where(f), DECK);
  }
});

test("closing the fade on landing leaves both passengers free to play", async (t) => {
  const f = passenger(t), other = passenger(t);
  await board(f);
  await board(other);
  h.ticks(f, 3);
  f.player.getPacketSender().closeSubInterface(FADE);
  h.tick(f);
  assert.equal(overlay(f), undefined);
  assert.equal(overlay(other)?.groupId, 174);
  h.ticks(f, 6);
  for (const passenger of [f, other]) {
    assert.deepEqual(where(passenger), DECK);
    free(passenger);
  }
});
