// Run after `yarn build`: node --test tests/creature-of-fenkenstrain-leaving.test.cjs
//
// Our rule, no public recording shows it: a dig, a brushed chimney and an opening memorial let go of a player who has died,
// teleported or been moved, on any of their ticks, take back only their own hold, and are not broken off or drawn over by a
// click. Real packets, deaths and teleports.
const { before, after, test } = require("node:test");
const { h, assert, STAGE, VARBIT, setup, enter, spadeDig, useOnLoc, clickLoc, amount, boxesSent, animationSent, OTHER_CHATS, drop, send, said, varbitsSent, itemId, locId, seqId } = require("./creature-of-fenkenstrain-harness.cjs");

const ELSEWHERE = [3488, 3480, 0], CHIMNEY = [3544, 3555], MEMORIAL = [3578, 3527], STAR_IN_LID = 1 << 8, GRAVE = [3502, 3576], DIG_OPTION = 2;
/** [name, player, how it starts, its length in ticks, its reward, the tool it needs, { a tile some steps off, where it is done, its animation, how it starts from afar if not the same }]. */
const SCENES = [
  ["the dig", { place: "torso", stage: STAGE.PARTS, items: ["SPADE"] }, spadeDig, 6, "TORSO", "SPADE",
    { fromAfar: (f) => clickLoc(f, locId("fenk_grave"), GRAVE, DIG_OPTION), afar: [3504, 3571, 0], there: [3503, 3576, 0], sequence: "human_dig_long" }],
  ["the chimney", { place: "chimney", stage: STAGE.CONDUCTOR, items: ["EXTENDED_BRUSH_3"] }, (f) => useOnLoc(f, "EXTENDED_BRUSH_3", locId("fenk_fireplace"), CHIMNEY), 5, "CONDUCTOR_MOULD", "EXTENDED_BRUSH_3",
    { afar: [3540, 3555, 1], there: [3543, 3555, 1], sequence: "fenk_human_poke" }],
  ["the memorial", { place: "memorial", stage: STAGE.PARTS, bits: STAR_IN_LID }, (f) => clickLoc(f, locId("fenk_coffin"), MEMORIAL), 3, null, null,
    { afar: [3578, 3522, 0], there: [3578, 3526, 0] }],
];
const LONGEST = 14;
const EMOTES = 216, YES_EMOTE = 855, INVENTORY = 149, WORN = 387, QUEST_LIST = 399;
const button = (group, child, slot = 0) => ({ type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child, buttonNum: 1, slot });
/** What a player can click during a scene without a click on the world. */
const CLICKS = [
  ["the run orb", (f) => ({ type: "varp_transmit", varpId: 173, value: f.player.isRunningReturn() ? 0 : 1 })],
  ["an emote", () => button(EMOTES, 2, 0)],
  ["the worn items' tab", () => button(WORN, 1)],
  ["the quest list", () => button(QUEST_LIST, 7, 1)],
  ["Read on a letter", (f) => ({ type: "inventory_action", slot: f.player.getInventory().getSlotForItemId(itemId("LETTER")), itemId: itemId("LETTER"), widgetId: INVENTORY << 16, option: "Read" })],
];

before(setup);
after(h.teardown);

const busy = (f) => f.player.getPacketSender().getVarbit(VARBIT.BUSY);
const blocked = (f) => f.player.getMovementQueue().isMovementBlocked();
const tile = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const underground = (f) => tile(f)[1] > 9000;

/** The scene under way, `wait` ticks after its first. */
async function begin(t, [, options, act], wait = 0) {
  const f = enter(t, options);
  await act(f);
  for (let i = 0; i < 3 && busy(f) !== 1; i++) h.tick(f);
  assert.equal(busy(f), 1, "under way");
  h.ticks(f, wait);
  assert.equal(busy(f), 1, `still under way ${wait} ticks on`);
  return f;
}

/** Nothing given, no box sent and nobody taken into the cave. */
function gotNothing(f, [, , , , reward]) {
  if (reward) assert.equal(amount(f, reward), 0, `no ${reward}`);
  assert.deepEqual(boxesSent(f), [], "no item or message box reached the client");
  assert.equal(underground(f), false);
}

const teleport = (f, type) => h.core.TeleportHandler.teleport(f.player, new h.core.Location(...ELSEWHERE), h.core.TeleportType[type], false);

for (const scene of SCENES) {
  const [name, , , length, reward, tool, { afar, there, sequence, fromAfar = scene[2] }] = scene;
  const each = async (check) => { for (let wait = 0; wait < length - 1; wait++) await check(wait); };

  test(`${name}: a player moved away on any tick stays there, free to walk, with nothing`, async (t) => {
    await each(async (wait) => {
      const f = await begin(t, scene, wait);
      f.player.moveTo(new h.core.Location(...ELSEWHERE));
      assert.deepEqual([busy(f), blocked(f)], [0, false], "let go as they are moved");
      h.ticks(f, LONGEST);
      assert.deepEqual(tile(f), ELSEWHERE);
      gotNothing(f, scene);
    });
  });

  test(`${name}: a player who dies on any tick gets nothing, stays held where they fell, and respawns free`, async (t) => {
    await each(async (wait) => {
      const f = await begin(t, scene, wait);
      const start = tile(f);
      f.player.setHitpoints(0);
      f.player.appendDeath();
      for (let i = 0; i < 30 && f.player.isDyingReturn(); i++) {
        h.tick(f);
        if (!f.player.isDyingReturn()) break;
        assert.deepEqual([tile(f), blocked(f)], [start, true], `held on death tick ${i}`);
      }
      assert.equal(f.player.isDyingReturn(), false, "respawned");
      assert.notDeepEqual(tile(f), start);
      h.ticks(f, LONGEST);
      gotNothing(f, scene);
      assert.deepEqual([busy(f), blocked(f)], [0, false]);
    });
  });

  for (const type of ["TELE_TAB", "NORMAL", "ANCIENT"]) {
    test(`${name}: a teleport (${type}) on any tick keeps its own lock and busy varbit until it lands`, async (t) => {
      await each(async (wait) => {
        const f = await begin(t, scene, wait);
        const from = f.tick;
        teleport(f, type);
        for (let i = 0; i < 12 && f.player.isTeleportingReturn(); i++) {
          assert.deepEqual([busy(f), blocked(f)], [1, true], `tick ${i} of the teleport`);
          h.tick(f);
        }
        assert.deepEqual([tile(f), busy(f), blocked(f)], [ELSEWHERE, 0, false], "landed and free");
        const landed = f.tick;
        assert.ok(varbitsSent(f, VARBIT.BUSY, from).every(([tick, value]) => value === 1 || tick === landed), "not cleared before the landing");
        // A scene where they landed has them now.
        f.player.getMovementQueue().setBlockMovement(true);
        f.player.getPacketSender().sendVarbit(VARBIT.BUSY, 1);
        h.ticks(f, LONGEST);
        assert.deepEqual([busy(f), blocked(f)], [1, true], "a later scene's hold is left alone");
        gotNothing(f, scene);
      });
    });
  }

  test(`${name}: another scene that takes the player on any tick keeps its lock and varbit`, async (t) => {
    await each(async (wait) => {
      const f = await begin(t, scene, wait);
      f.player.getMovementQueue().setBlockMovement(true);
      f.player.getPacketSender().sendVarbit(VARBIT.BUSY, 1);
      f.player.moveTo(new h.core.Location(...ELSEWHERE));
      h.ticks(f, LONGEST);
      assert.deepEqual([busy(f), blocked(f)], [1, true]);
      gotNothing(f, scene);
    });
  });

  test(`${name}: another scene that ends, and the window opened after it, keep the varbit; one behind a window goes out with it`, async (t) => {
    await each(async (wait) => {
      const f = await begin(t, scene, wait), queue = f.player.getMovementQueue(), sender = f.player.getPacketSender();
      queue.setBlockMovement(true);
      sender.sendVarbit(VARBIT.BUSY, 1);
      f.player.moveTo(new h.core.Location(...ELSEWHERE));
      h.ticks(f, 10);
      queue.setBlockMovement(false);
      sender.sendVarbit(VARBIT.BUSY, 1);
      const from = f.tick;
      h.ticks(f, LONGEST);
      assert.deepEqual([busy(f), varbitsSent(f, VARBIT.BUSY, from + 1)], [1, []], "the hold ended with the other scene's beginning");
      gotNothing(f, scene);

      const g = await begin(t, scene, wait);
      h.QuestRuntime.openBook(g.player, "A book", [{ 44: "words" }]);
      const book = g.player.getInterfaceId();
      assert.ok(book > 0);
      g.player.moveTo(new h.core.Location(...ELSEWHERE));
      h.ticks(g, 3);
      assert.deepEqual([g.player.getInterfaceId(), busy(g), blocked(g)], [book, 1, false], "the book's while it is open");
      g.player.getPacketSender().sendInterfaceRemoval();
      assert.equal(busy(g), 0);
    });
  });

  test(`${name}: every task of the player cancelled on any tick lets go of them`, async (t) => {
    await each(async (wait) => {
      const f = await begin(t, scene, wait);
      h.core.TaskManager.cancelTasks(f.player);
      h.ticks(f, LONGEST);
      assert.deepEqual([busy(f), blocked(f)], [0, false]);
      gotNothing(f, scene);
    });
  });

  for (const [kind, open] of OTHER_CHATS) {
    test(`${name}: ${kind} opened on any tick ends it, and stays as it is`, async (t) => {
      await each(async (wait) => {
        const f = await begin(t, scene, wait), start = tile(f), told = said(f).length;
        open(f);
        const entry = f.player.getDialogueManager().getCurrent(), group = f.player.getPacketSender().getChatboxGroupId(), boxes = boxesSent(f);
        h.ticks(f, 25);
        if (reward) assert.equal(amount(f, reward), 0, `no ${reward}`);
        assert.deepEqual([boxesSent(f), tile(f), said(f).length], [boxes, start, told]);
        assert.equal(f.player.getDialogueManager().getCurrent(), entry);
        assert.equal(f.player.getPacketSender().getChatboxGroupId(), group);
        assert.deepEqual([busy(f), blocked(f)], [0, false]);
        if (!sequence) return;
        // The client's own copy of the player stands still from then on, and once the chat has closed.
        const seq = seqId(sequence), stopped = animationSent(f, -1).at(-1);
        assert.ok(animationSent(f, seq).length > 0, "the animation was sent");
        assert.ok(stopped >= f.tick - 25 && stopped > animationSent(f, seq).at(-1), "and stopped");
        f.player.getPacketSender().sendInterfaceRemoval();
        h.ticks(f, 5);
        assert.ok(animationSent(f, seq).at(-1) < stopped, "not begun again");
      });
    });

    test(`${name}: ${kind} opened on any tick of the way there: nothing begins, and it stays as it is`, async (t) => {
      for (let before = 1; before < 12; before++) {
        const f = enter(t, scene[1]);
        f.player.moveTo(new h.core.Location(...afar));
        h.ticks(f, 2);
        await fromAfar(f);
        h.ticks(f, before - 1);
        if (busy(f) === 1) { assert.ok(before > 2, "they had a way to go"); return; }
        const from = f.tick, told = said(f).length;
        open(f);
        const entry = f.player.getDialogueManager().getCurrent(), group = f.player.getPacketSender().getChatboxGroupId(), boxes = boxesSent(f);
        h.ticks(f, 30);
        assert.deepEqual(tile(f), there, "they still get there");
        if (reward) assert.equal(amount(f, reward), 0, `no ${reward}`);
        assert.deepEqual([boxesSent(f), said(f).length, varbitsSent(f, VARBIT.BUSY, from)], [boxes, told, []]);
        assert.equal(f.player.getDialogueManager().getCurrent(), entry);
        assert.equal(f.player.getPacketSender().getChatboxGroupId(), group);
        // Closed, the same click works.
        f.player.getPacketSender().sendInterfaceRemoval();
        await fromAfar(f);
        h.ticks(f, 12);
        if (reward) assert.equal(amount(f, reward), 1);
        else assert.ok(underground(f));
      }
      assert.fail("the scene never began");
    });
  }

  for (const [click, packet] of CLICKS) {
    test(`${name}: ${click} on any tick changes nothing`, async (t) => {
      await each(async (wait) => {
        const f = await begin(t, scene, wait), drawn = f.animations.length, running = f.player.isRunningReturn();
        f.player.getInventory().add(new h.core.Item(itemId("LETTER"), 1), false);
        await send(f, packet(f));
        assert.deepEqual(f.animations.slice(drawn).filter(({ id }) => id !== -1), [], "nothing drawn over it");
        assert.equal(f.player.getInterfaceId() > 0, false, "no window");
        assert.equal(f.player.isRunningReturn(), running);
        h.ticks(f, LONGEST);
        assert.deepEqual([busy(f), blocked(f), f.player.getInterfaceId() > 0], [0, false, false]);
        if (reward) assert.equal(amount(f, reward), 1);
        else assert.ok(underground(f));
        // Free again, the same click works.
        if (click === "an emote") {
          await send(f, packet(f));
          assert.equal(f.animations.at(-1).id, YES_EMOTE);
        }
      });
    });
  }

  test(`${name}: Escape and a walk click change nothing; a log-out gives nothing`, async (t) => {
    await each(async (wait) => {
      const f = await begin(t, scene, wait);
      const [x, y] = tile(f);
      await send(f, { type: "interface_close" });
      await send(f, { type: "move", worldX: x, worldY: y - 1, modifierFlags: 0 });
      if (blocked(f)) assert.deepEqual(tile(f).slice(0, 2), [x, y], "held");
      h.ticks(f, LONGEST);
      assert.deepEqual([busy(f), blocked(f)], [0, false]);
      if (reward) assert.equal(amount(f, reward), 1);
      else assert.ok(underground(f));
      const g = await begin(t, scene, wait);
      g.player.onLogout();
      h.ticks(g, LONGEST);
      gotNothing(g, scene);
    });
  });

  test(`${name}: left alone it still finishes`, async (t) => {
    const f = await begin(t, scene);
    h.ticks(f, LONGEST);
    assert.deepEqual([busy(f), blocked(f)], [0, false]);
    if (reward) assert.deepEqual([amount(f, reward), boxesSent(f)], [1, [193]], `${said(f)}`);
    else assert.ok(underground(f));
  });

  if (tool) {
    test(`${name}: Drop on the tool waits; with the tool gone all the same, on any tick, nothing is found`, async (t) => {
      await each(async (wait) => {
        const g = await begin(t, scene, wait);
        await drop(g, tool);
        assert.equal(amount(g, tool), 1, "still there");
        h.ticks(g, LONGEST);
        assert.equal(amount(g, reward), 1);
        const f = await begin(t, scene, wait);
        f.player.getInventory().deleteNumber(itemId(tool), 1);
        h.ticks(f, LONGEST);
        gotNothing(f, scene);
        assert.deepEqual([busy(f), blocked(f)], [0, false]);
      });
    });
  }
}
