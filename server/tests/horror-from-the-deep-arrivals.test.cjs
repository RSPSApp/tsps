// Horror from the Deep: how the mother comes, packet by packet from rsprox.com bddf481588aa420ea6249abd7f2f843b ticks
// 2154-2167 (revision 243; 5d4fad13f5f447e281cab63cdba12507 ticks 14758-14768, 1a591ab3cbb643cba9f693cd25873639 ticks
// 1638-1648 and 062f9a696a544b7aaf2d622c1e1929ff ticks 4199-4209 have the same first ticks), and both bosses' scenes
// broken off on every tick.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./horror-from-the-deep-harness.cjs");
const { h, alone, enter, where, world, bosses, npcFor, varbit, action, FLAG, REPAIRED, BUSY, JOSSIK, NPC, JR_STEP, MOTHER_STEP } = H;

before(H.setup);
after(() => h.teardown());

const SCENES = { "the dagannoth": { stage: 4, step: JR_STEP, ticks: 8 }, "the mother": { stage: 5, step: MOTHER_STEP, ticks: 9 } };
const begin = (t, { stage, step }) => {
  const f = enter(t, { stage, flags: REPAIRED | FLAG.WALL, at: JOSSIK });
  f.sent.length = 0;
  f.start = f.tick;
  action(f, NPC.JOSSIK_HURT, step);
  return f;
};
const sentAt = (f, name) => f.sent.filter((entry) => entry.name === name).map(({ tick, args }) => [tick - f.start, ...args.filter((arg) => typeof arg === "number")]);

test("the camera moves first; the mother, her sound, the arrow and the look come a tick later", (t) => {
  t.mock.method(Math, "random", () => 0.99);
  const f = begin(t, SCENES["the mother"]);
  assert.equal(varbit(f, BUSY), 1);
  assert.equal(bosses(f).length, 0, "she is not there yet");
  world(f, 12);
  assert.deepEqual(sentAt(f, "sendCameraMoveTo"), [[0, 2514, 4645, 500]]);
  assert.deepEqual(sentAt(f, "sendCameraLookAt"), [[1, 2509, 4644, 100]]);
  assert.deepEqual(sentAt(f, "sendAreaSound")[0], [1, 1618, 2506, 4642, 0, 1, 0, 10]);
  assert.deepEqual(sentAt(f, "sendEntityHint"), [[1]]);
  assert.deepEqual(sentAt(f, "sendCameraReset"), [[10]]);
  const [mother] = bosses(f);
  assert.deepEqual([mother.getSpawnPosition().getX(), mother.getSpawnPosition().getY()], [2516, 4643], "her recorded landing beside the player");
  assert.equal(varbit(f, BUSY), 0);
});

test("a click on Jossik while a boss arrives says nothing", async (t) => {
  for (const scene of Object.values(SCENES)) {
    const f = begin(t, scene);
    world(f, 2);
    await f.connection.dispatch([{ type: "npc_option", index: npcFor(f, NPC.JOSSIK_HURT).getIndex(), clickType: 1 }]);
    world(f, 3);
    assert.equal(h.shown(f), null);
    assert.equal(bosses(f).length, 1, "and the scene goes on with its boss");
  }
});

const press = (f, widgetId, slot = -1) => f.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, slot, buttonNum: 1 }]);
const statement = (f) => f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, "Another matter.")));
/**
 * `gone`: the player leaves the cave, so the scene ends with its boss; else it goes on. `later`: the scene goes on, and what
 * becomes of the click after it is not checked: live keeps a click until the player is let go, and this server drops it.
 */
const EXITS = {
  "a teleport spell": { later: true, leave: (f) => press(f, h.core.CacheDefinitions.getSpellByName("Varrock Teleport").widgetId),
    prepare: (f) => { for (const [item, amount] of [["LAW_RUNE", 1], ["AIR_RUNE", 3], ["FIRE_RUNE", 1]]) f.player.getInventory().adds(H.idOf(item), amount); } },
  "a teleport tablet": { later: true, prepare: (f) => f.player.getInventory().adds(H.idOf("VARROCK_TELEPORT"), 1), leave: (f) => {
    const itemId = H.idOf("VARROCK_TELEPORT");
    return f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: f.player.getInventory().getSlotForItemId(itemId), itemId, option: "Break" }]);
  } },
  "a forced move": { gone: true, leave: (f) => H.shove(f, [1, 0]) },
  "moved away": { gone: true, leave: (f) => H.moveTo(f, H.VARROCK) },
  "a real death": { gone: true, leave: (f) => { f.player.setHitpoints(0); f.player.appendDeath(); } },
  "a logout": { gone: true, leave: (f) => { h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }); f.player.setRegistered(false); h.core.TaskManager.cancelTasks(f.player); } },
  "a walk": { gone: false, leave: (f) => H.walk(f, [2515, 4633]) },
  Escape: { gone: false, leave: (f) => f.connection.dispatch([{ type: "interface_close" }]) },
  "the run orb": { gone: false, leave: (f) => f.connection.dispatch([{ type: "varp_transmit", varpId: 173, value: 1 }]) },
  "an emote": { gone: false, leave: (f) => f.connection.dispatch([{ type: "emote", index: 0, loop: false }]) },
  "a side tab's emote": { gone: false, leave: (f) => press(f, (216 << 16) | 2, 2) },
  "another chat": { gone: false, chat: true, leave: statement },
};
for (const [name, scene] of Object.entries(SCENES)) {
  test(`${name}'s arrival, broken off on each tick by each way out, lets go of the player`, async () => {
    const faults = [];
    for (const [how, exit] of Object.entries(EXITS)) {
      for (let tick = 0; tick <= scene.ticks; tick++) await alone(async (own) => {
        const f = begin(own, scene);
        exit.prepare?.(f);
        world(f, tick);
        const before = where(f);
        await exit.leave(f);
        const wrong = (what) => faults.push(`${how} on tick ${tick}: ${what}`);
        world(f, 3);
        if (exit.gone && bosses(f).length) wrong("its boss is still there");
        if (!exit.gone && tick < scene.ticks - 3 && where(f).join() !== before.join()) wrong(`moved to ${where(f)}`);
        // The boss's first hit closes a chat, as any hit does.
        if (exit.chat && f.tick - f.start <= scene.ticks && h.shown(f)?.text !== "Another matter.") wrong(`the other chat became ${h.shown(f)?.text}`);
        world(f, 14);
        if (varbit(f, BUSY) !== 0) wrong("still busy");
        if (f.player.getHitpoints() > 0 && f.player.getMovementQueue().isMovementBlocked()) wrong("still held");
        const resets = sentAt(f, "sendCameraReset").length;
        if (resets < 1) wrong("the camera is not given back");
        if (!exit.gone && !exit.later && tick < scene.ticks && bosses(f).length !== 1) wrong(`${bosses(f).length} bosses`);
        if (h.stage(f) !== scene.stage) wrong(`stage ${h.stage(f)}`);
        for (const boss of bosses(f)) h.core.World.getNpcs().remove(boss);
      });
    }
    assert.deepEqual(faults, []);
  });
}
