// Run after `yarn build`: node --test tests/one-small-favour-windows.test.cjs
// Something else opened over a talk, a box or a tick's work of One Small Favour: a bank, a main modal, a creation menu, an
// amount or name prompt (each by the call its own feature makes), and lone chatboxes that belong to another feature. The
// quest's part ends there with nothing moved, and what was opened stays. The held scenes are in one-small-favour-scenes.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { h, HERE, I, answerPrompt, OVER, LONE_BOXES, TALKS, setup, begin, answer, playTo, progress } = require("./one-small-favour-harness.cjs");

const MULTI = "one-small-favour:multi", LIT = 33947646;
const HAMMER = 2347, BROKEN_PILLAR = 4433, PILLAR = 4434;
const AT_ANVIL = [2712, 3494, 0], ON_ROOF = [2702, 3475, 3], AT_LIGHT = [2545, 2968, 0], AT_LADDER = [2714, 3472, 1];
before(async () => {
  await setup();
  for (const [x, y] of [[2702, 3476], [2545, 2969]]) h.core.RegionManager.loadMapFiles(x, y);
});
after(() => h.teardown());

const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const useOn = (f, id, objectId, [x, y]) => f.connection.dispatch([{ type: "item_on_object", itemId: id, slot: slotOf(f, id), widgetId: 149 << 16, objectId, x, y }]);
/** A player of the vane's or the lights', with `leave`. */
function worker(options) {
  const over = [], f = h.actor({ after: (leave) => over.push(leave) }, { ...options, attributes: { "one-small-favour:save-version": 3, ...options.attributes } });
  f.leave = () => over[0]();
  for (const skill of ["SMITHING", "AGILITY"]) f.player.getSkillManager().setMaxLevels(h.core.Skill[skill], 60).setCurrentLevel(h.core.Skill[skill], 60, false);
  h.tick(f);
  return f;
}
const untilLine = (f) => { for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f); assert.ok(h.shown(f)); return f; };
const untilMoving = (f) => { for (let i = 0; i < 6 && !f.animations.length; i++) h.tick(f); assert.ok(f.animations.length); return f; };

/** What is on as the other thing opens: [how to get there, the option its menu is answered with]. */
const ON = {
  "an NPC's line": [() => playTo(TALKS["Horvik, the medicine"], ["I have the tincture and the breathing salts."], "Great! Let's have a look")],
  "an item box of a talk": [() => playTo(TALKS["the forester, first"], ["I need to talk to you about red mahogany.", "Okay, I'll take your axe to get it sharpened."], "The Jungle Forester hands you")],
  "the start's menu": [() => playTo(TALKS["Yanni, the start"], ["Is there anything else interesting to do around here?"], "Yes.|No."), "Yes."],
  "the finish's box": [() => playTo(TALKS["Yanni, the finish"], ["Here's the red mahogany you asked for."], "Yanni offers you two unusual")],
  "the Apothecary's empty box": [async () => {
    const f = await playTo(TALKS["the Apothecary, first"], ["Talk about One Small Favour."], "No problem, pleased to help.");
    await answer(f);
    for (let i = 0; i < 4 && h.shown(f); i++) await answer(f);
    assert.deepEqual([h.shown(f), f.player.getPacketSender().getChatboxGroupId()], [null, 229]);
    return f;
  }],
  "a talk's last box, the vane given a whack": [async () => {
    const f = worker({ stage: 176, at: ON_ROOF, items: [HAMMER] });
    await useOn(f, HAMMER, 5811, [2702, 3476]);
    return untilLine(f);
  }],
  "a box outside a talk, a light's": [async () => {
    const f = worker({ stage: 120, at: AT_LIGHT, items: [1607], attributes: { [MULTI]: 0xff << 1 } });
    await useOn(f, 1607, 5823, [2545, 2969]);
    return untilLine(f);
  }],
  "the hammering at an anvil": [async () => {
    const f = worker({ stage: 180, at: AT_ANVIL, items: [HAMMER, BROKEN_PILLAR, I.STEEL_BAR], attributes: { [MULTI]: LIT } });
    await useOn(f, BROKEN_PILLAR, 2097, [2712, 3495]);
    return untilMoving(f);
  }],
  "the hammering at the vane": [async () => {
    const f = worker({ stage: 180, at: ON_ROOF, items: [HAMMER, PILLAR], attributes: { [MULTI]: LIT } });
    await useOn(f, PILLAR, 5811, [2702, 3476]);
    return untilMoving(f);
  }],
  "the climb to the roof": [async () => {
    const f = worker({ stage: 180, at: AT_LADDER });
    await f.connection.dispatch([{ type: "object_option", id: 26118, x: 2715, y: 3472, clickType: 1 }]);
    return untilMoving(f);
  }],
};
const at = (f) => { const tile = f.player.getLocation(); return [tile.getX(), tile.getY(), tile.getZ()]; };
for (const [name, [reach, option]] of Object.entries(ON)) for (const [what, [open, isUp]] of Object.entries(OVER)) {
  test(`${what} over ${name} ends it and stays, continued at once, a tick on or not`, async (t) => {
    t.mock.method(Math, "random", () => 0.6);
    for (const wait of [0, 1, null]) {
      const f = await reach(), label = `wait ${wait}`;
      const [was, said, spot] = [progress(f), f.said.length, at(f)], own = f.player.getPacketSender().getChatboxGroupId();
      open(f.player);
      if (wait === 1) h.tick(f);
      const up = f.player.getPacketSender().getChatboxGroupId();
      if (wait !== null) {
        if (option) await f.connection.dispatch([{ type: "dialogue_continue", widgetId: h.core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 }]);
        // On whatever box is up; the quest's own, gone from under the click, otherwise.
        await f.connection.dispatch([{ type: "dialogue_continue", widgetId: ((up >= 0 ? up : own >= 0 ? own : 217) << 16) | 5, childIndex: -1 }]);
      }
      // A lone box's own continue closes it, as with nothing of the quest behind it (the control below).
      const stays = !(wait !== null && what in LONE_BOXES);
      h.ticks(f, 1);
      assert.equal(isUp(f.player), stays, label);
      h.ticks(f, 14);
      assert.deepEqual([isUp(f.player), progress(f), f.player.getDialogueManager().isActive(), f.said.slice(said), at(f)], [stays, was, false, [], spot], label);
      f.leave();
    }
  });
}

for (const name of ["an NPC's line", "the start's menu"]) {
  const [reach] = ON[name];
  for (const [what, target, group, type] of [
    ["creation menu", (162 << 16) | 568, 270, 0],
    ["direct creation mount", (162 << 16) | 568, 270, 0],
    ["chat modal", (162 << 16) | 568, 280, 0],
    ["fixed modal", (548 << 16) | 16, 153, 0],
    ["fixed type 3 modal", (548 << 16) | 16, 153, 3],
    ["side modal", (161 << 16) | 74, 153, 0],
  ]) test(`${what} over ${name} opens once and survives a stale reply`, async () => {
    const f = await reach(), sender = f.player.getPacketSender(), was = progress(f);
    const old = sender.getChatboxGroupId(), events = [];
    h.PM.createApi("FavourMount").onCustomEvent("interface:opened", ({ player, groupId }) => {
      if (player === f.player) events.push(groupId);
    });
    if (what === "creation menu") OVER["a creation menu"][0](f.player);
    else sender.sendSubInterface(target, group, type);
    assert.deepEqual(events, [group]);
    assert.equal(sender.getSubInterfaceAt(target)?.groupId, group);
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: old === 219 ? h.core.MultiChatboxPrompt.OPTIONS_WIDGET_ID : (old << 16) | 5, childIndex: old === 219 ? 1 : -1 }]);
    h.ticks(f, 2);
    assert.equal(sender.getSubInterfaceAt(target)?.groupId, group);
    assert.deepEqual([progress(f), f.player.getDialogueManager().isActive()], [was, false]);
    sender.closeSubInterface(target);
    h.ticks(f, 2);
    assert.equal(sender.getChatboxGroupId(), -1);
    f.leave();
  });
}

for (const [name, [reach]] of Object.entries(ON)) for (const kind of ["amount", "name"]) {
  test(`${kind} prompt answered in the same turn ends ${name}`, async () => {
    const f = await reach(), was = progress(f), spot = at(f), said = f.said.length;
    await answerPrompt(f, kind);
    h.ticks(f, 14);
    assert.deepEqual([progress(f), at(f), f.said.slice(said), f.player.getPacketSender().getChatboxGroupId()], [was, spot, [], -1]);
    f.leave();
  });
}

test("control: a lone box of another feature closes on its own continue, with nothing of the quest there", async () => {
  for (const [what, [open, isUp]] of Object.entries(LONE_BOXES)) {
    const f = worker({ stage: 5, at: HERE });
    open(f.player);
    assert.equal(isUp(f.player), true, what);
    await h.continueLine(f);
    assert.equal(isUp(f.player), false, what);
    f.leave();
  }
});

test("the start refused closes the quest's own chat, and says why", async () => {
  const f = await playTo(TALKS["Yanni, the start"], ["Is there anything else interesting to do around here?"], "Yes.|No.");
  f.player.getSkillManager().setMaxLevels(h.core.Skill.AGILITY, 10).setCurrentLevel(h.core.Skill.AGILITY, 10, false);
  await answer(f, "Yes.");
  assert.deepEqual([h.stage(f), h.shown(f), f.player.getPacketSender().getChatboxGroupId()], [0, null, -1]);
  assert.match(f.messages.at(-1).text, /^You need to have completed Shilo Village/);
  f.leave();
});

// ------------------------------------------------------------------ another quest's talk with the same NPC

const OTHERS_TALK = [
  ["Druidic Ritual", "druidic_ritual", 1, "Sanfew, first"],
  ["Eadgar's Ruse", "eadgars_ruse", 10, "Sanfew, first"],
  ["Merlin's Crystal", "merlins_crystal", 3, "Arhein, first"],
];
for (const [quest, key, stage, talk] of OTHERS_TALK) test(`${quest}'s talk with ${talk.split(",")[0]} plays as it did, with no owner of ours`, async () => {
  let page = null;
  h.PM.createApi("FavourOtherTalks").onCustomEvent("npc-dialogue:line", ({ playing }) => { page = playing?.page ?? page; });
  const own = await begin(TALKS[talk]);
  assert.equal(page, "One Small Favour");
  assert.notEqual(own.player.getPacketSender().getChatboxOwner(), undefined, "this quest's has one");
  own.leave();
  const f = await begin({ ...TALKS[talk], watch: (g) => h.quest(key).setStage(g.player, stage) });
  assert.ok(h.shown(f));
  assert.deepEqual([page, f.player.getPacketSender().getChatboxOwner(), f.player.getDialogueManager().getOwner()], [quest, undefined, undefined]);
  f.leave();
});
