// Run after `yarn build`: node --test tests/depths-of-despair-exits.test.cjs
//
// Leaving The Depths of Despair's talks half-way: whatever takes the player away or shuts the box, the line or option still on
// their screen does nothing, and another feature's box over a talk is its own (ours: no public recording). Real Player, packets,
// plugins, cache and map; every talk the quest plays is left at each of its lines and menus.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
require("./helpers/keeps-shooting-stars.cjs");

const KEY = "the_depths_of_despair";
const S = { UNSTARTED: 0, STARTED: 1, OLIVIA: 2, GALANA: 3, READ: 4, ARTUR: 5, SNAKE: 6, ACCORD: 7, COMPLETE: 9 };
const [LORD, OLIVIA, JARVIS, ELENA, ARTUR_AT_HOME, GALANA, ARTUR] = [11143, 7901, 7900, 11144, 7925, 7902, 7899];
const PLACES = { [LORD]: [1782, 3571, 0], [OLIVIA]: [1776, 3566, 0], [JARVIS]: [1780, 3566, 1], [ELENA]: [1779, 3567, 2], [ARTUR_AT_HOME]: [1776, 3577, 0], [GALANA]: [1652, 3826, 0] };
const FAR = [3222, 3222, 0];
const ARTUR_HOME = 12153;

let I;
before(async () => {
  h.key = KEY;
  await h.setup([[1650, 3825], [1780, 3570], [1690, 9801], [1680, 9750], [3222, 3222]]);
  I = h.core.ItemIdentifiers;
  for (const id of Object.keys(PLACES)) person(Number(id));
  h.PM.createApi("DepthsOfDespairOpens").onCustomEvent("interface:opened", ({ player, groupId }) => { if (player === opensFor) opened.push(groupId); });
});
after(() => h.teardown());

const packets = (f) => f.player.getPacketSender();
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const send = async (f, packet) => { await f.connection.dispatch([packet]); h.tick(f); };

/** Everything a talk of the quest can change. */
const progress = (f) => ({
  stage: h.quest(KEY).getStage(f.player), points: Number(f.player.getAttribute("quest.points")) || 0,
  xp: f.player.getSkillManager().getExperience(h.core.Skill.AGILITY),
  pack: f.player.getInventory().getValidItems().map((item) => `${item.getId()}x${item.getAmount()}`).filter((item) => item !== `${I.VARROCK_TELEPORT}x1`).sort(),
});

const LEAVES = [
  ["being moved across the map", (f) => f.player.moveTo(new h.core.Location(...FAR)), 1],
  ["being moved one tile", (f) => f.player.moveTo(new h.core.Location(at(f)[0] + 1, at(f)[1], at(f)[2])), 1],
  ["a teleport spell", (f) => h.core.TeleportHandler.teleport(f.player, new h.core.Location(...FAR), h.core.TeleportType.NORMAL, false), 8],
  ["a teleport tablet", async (f) => {
    f.player.getInventory().add(new h.core.Item(I.VARROCK_TELEPORT, 1), false);
    await send(f, { type: "inventory_action", widgetId: 149 << 16, slot: slotOf(f, I.VARROCK_TELEPORT), itemId: I.VARROCK_TELEPORT, option: "Break" });
  }, 8],
  ["a forced move, not landed yet", (f) => f.player.setForceMovement(new h.core.ForceMovement(f.player.getLocation().clone(), new h.core.Location(2, 0), 0, 300, 1, -1)), 0],
  ["death", (f) => { f.player.setHitpoints(0); f.player.appendDeath(); }, 8],
  ["logging out", (f) => { h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }); f.player.setRegistered(false); }, 1],
];
/** What only shuts the box. */
const CLOSES = [
  ["a one-tile walk", (f) => send(f, { type: "move", worldX: at(f)[0] + 1, worldY: at(f)[1], modifierFlags: 0, run: false }), 2],
  ["Escape", (f) => send(f, { type: "interface_close" }), 1],
  ["the run orb", (f) => send(f, { type: "varp_transmit", varpId: 173, value: f.player.isRunningReturn() ? 0 : 1 }), 1],
  ["an emote", (f) => send(f, { type: "widget_action", widgetId: (216 << 16) | 2, groupId: 216, childId: 2, buttonNum: 1, slot: 2 }), 1],
];
const SIDE_TAB = { type: "widget_action", widgetId: (161 << 16) | 62, groupId: 161, childId: 62, buttonNum: 1 };
/** What another feature may put over the quest's chat: [name, its chatbox, how it opens]. None closes the talk's first. */
const OTHER = "Something else.";
const OTHERS = [
  ["a lone message box", 229, (f) => new h.core.StatementDialogue(0, OTHER).send(f.player)],
  ["a lone NPC's line", 231, (f) => new h.core.NpcDialogue(0, OLIVIA, OTHER).send(f.player)],
  ["a lone player's line", 217, (f) => new h.core.PlayerDialogue(0, OTHER).send(f.player)],
  ["a lone item box", 193, (f) => new h.core.ItemStatementDialogue(0, I.BUCKET, OTHER).send(f.player)],
  ["a lone menu", 219, (f) => h.PM.createApi("DepthsOfDespairExits").sendMultiChatboxPrompt(f.player, OTHER, "One", () => {}, "Two", () => {})],
  ["a dialogue of its own", 229, (f) => f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, OTHER)))],
];

const MAIN_MODAL = (161 << 16) | 16, CHATBOX = (162 << 16) | 568, CREATION_MENU = 270, BANK = 12, BOOK = 392;
/** What takes the screen from a talk: [name, how a feature opens it, whether it is still open]. */
const WINDOWS = [
  ["the bank", (f) => f.player.getBank(0).open(), (f) => f.player.getInterfaceId() === BANK && packets(f).getSubInterfaceAt(MAIN_MODAL)?.groupId === BANK],
  ["a window mounted without an interface id", (f) => packets(f).sendSubInterface(MAIN_MODAL, BOOK, 0), (f) => packets(f).getSubInterfaceAt(MAIN_MODAL)?.groupId === BOOK],
  ["an amount prompt", (f) => { f.player.setEnteredAmountAction({ execute() {} }); packets(f).sendEnterAmountPrompt("How many?"); }, (f) => packets(f).hasInputPrompt()],
  ["a text prompt", (f) => { f.player.setEnteredSyntaxAction({ execute() {} }); packets(f).sendEnterInputPrompt("Who?"); }, (f) => packets(f).hasInputPrompt()],
  ["a creation menu", (f) => {
    Object.assign(f, { made: [], closed: 0 });
    packets(f).sendCreationMenu(new h.core.CreationMenu("What would you like to make?", [I.BUCKET], { execute: (item, amount) => f.made.push([item, amount]) }, { onClose: () => f.closed++ }));
  }, (f) => f.closed === 0 && f.player.getCreationMenu() != null && packets(f).getSubInterfaceAt(CHATBOX)?.groupId === CREATION_MENU],
];

/** Each "interface:opened" of the player `opensFor`: the group. */
let opensFor = null;
const opened = [];
/** Opens something with nothing before it, on the tick of the click that follows: after the tasks of that tick, before its packets. */
const onClicksTick = (f, open) => h.core.TaskManager.submit(new h.core.CountdownTask(f.player, 1, () => open(f)));
const PROMPTS = WINDOWS.filter(([label]) => label.endsWith("prompt")).map(([label, open]) =>
  [label, open, label === "an amount prompt" ? { type: "dialogue_amount", amount: 5 } : { type: "dialogue_input", value: "abc" }]);
/** A forced move by something else, with the engine's own task: `ticks` until it lands `dx` tiles east. */
const push = (f, dx, ticks) => h.core.TaskManager.submit(new h.core.ForceMovementTask(f.player, ticks,
  new h.core.ForceMovement(f.player.getLocation().clone(), new h.core.Location(dx, 0), 0, 30 * ticks, 1, -1)));

/** The clicks still possible on what the player sees: Continue, or each option of a menu. */
function clicksOn(f) {
  const menu = h.MultiChatboxPrompt.getPending(f.player);
  if (menu) return menu.options.map((_, index) => ({ type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index + 1 }));
  const group = packets(f).getChatboxGroupId();
  return [{ type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : group === 229 ? 4 : 0), childIndex: -1 }];
}

const HELP = "Anything I can help you with?";
/** Every talk the quest plays that can change something, and one of each kind that can't: who, the stage, the picks, the pack. */
const TALKS = [
  ["the start", LORD, S.UNSTARTED, [HELP, "Yes."]],
  ["the start, asked who the player is first", LORD, S.UNSTARTED, ["Who are you?", "Yes."]],
  ["the start refused", LORD, S.UNSTARTED, [HELP, "No."]],
  ["Lord Hosidius again", LORD, S.OLIVIA, []],
  ["the hand-in", LORD, S.ACCORD, [], ["ROYAL_ACCORD_OF_TWILL"]],
  ["the hand-in without the Accord", LORD, S.ACCORD, []],
  ["the lost page", LORD, S.COMPLETE, ["Goodbye."], ["KHAREDSTS_MEMOIRS"]],
  ["Olivia", OLIVIA, S.STARTED, []],
  ["Galana", GALANA, S.OLIVIA, []],
  ["Galana again", GALANA, S.GALANA, []],
  ["Artur in the chamber", ARTUR, S.READ, []],
  ["Artur after the chest", ARTUR, S.SNAKE, ["Why do you want the Accord anyway?", "Fair enough. Now let's be off."], [], S.ACCORD],
  ["Artur at home", ARTUR_AT_HOME, S.ACCORD, []],
  ["Artur after the quest", ARTUR_AT_HOME, S.COMPLETE, ["Goodbye."]],
  ["Jarvis", JARVIS, S.STARTED, []],
  ["Elena", ELENA, S.STARTED, []],
];

const people = new Map();
function person(id) {
  if (!people.has(id)) {
    const npc = h.core.NPC.create(id, new h.core.Location(...PLACES[id]));
    h.core.World.getNpcs().add(npc);
    people.set(id, npc);
  }
  return people.get(id);
}
/** Takes a player out of the world at once, with their chamber and what they brought: a test opens hundreds. */
function gone(f) {
  f.player.getPrivateArea()?.leave(f.player, false);
  for (const npc of h.core.NPC.ownedBy(f.player)) h.core.World.getNpcs().remove(npc);
  h.core.World.getRemoveNPCQueue().length = 0;
  h.core.World.getNpcs().releaseHeldSlots(); // World.process does at the end of a tick: without it the world fills up
  h.core.TaskManager.cancelTasks(f.player.getIndex());
  h.core.TaskManager.cancelTasks(f.player);
  h.core.World.getPlayers().remove(f.player);
}

/** Opens the talk and plays `steps` of its boxes and menus. Null once it is over sooner. */
async function openTalk(t, [, who, stage, picks, items = [], later = null], steps) {
  const below = who === ARTUR;
  const [x, y, z] = below ? [1673, 9800, 0] : PLACES[who];
  const f = h.actor(t, { at: [x, y - 1, z], stage, done: ["client_of_kourend"] });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.AGILITY, 57);
  for (const id of items) f.player.getInventory().add(new h.core.Item(I[id], 1), false);
  let npc;
  if (below) {
    await h.dispatch(f, { type: "object_option", id: 31692, x: 1671, y: 9799, clickType: 1 });
    for (let i = 0; i < 8 && !f.player.getPrivateArea(); i++) h.tick(f);
    npc = f.player.getPrivateArea().entities.find((entity) => entity.isNpc?.() && entity.getId() === ARTUR);
    const spot = npc.getLocation();
    f.player.moveTo(new h.core.Location(spot.getX(), spot.getY() - 1, 0));
    h.ticks(f, 2);
    if (later !== null) h.quest(KEY).setStage(f.player, later);
  } else {
    f.player.getPacketSender().sendVarbit(ARTUR_HOME, stage >= S.ACCORD ? 1 : 0);
    npc = person(who);
  }
  await h.talk(f, npc);
  const queue = [...picks];
  for (let step = 0; ; step++) {
    const line = h.shown(f);
    if (!line) break;
    if (step === steps) return f;
    if (line.who === "menu" && !queue.length) break;
    if (line.who === "menu") await h.choose(f, queue.shift());
    else await h.continueLine(f);
  }
  gone(f);
  return null;
}

const nothingUp = (f, where) => {
  assert.equal(h.shown(f), null, `${where}: ${JSON.stringify(h.shown(f))}`);
  assert.equal(packets(f).getChatboxGroupId(), -1, `${where}: a chatbox`);
  assert.equal(f.player.getInterfaceId() > 0, false, `${where}: interface ${f.player.getInterfaceId()}`);
};

for (const talk of TALKS) {
  test(`${talk[0]}: left at any line or menu by any way out, it leads to nothing`, async (t) => {
    let boxes = 0;
    for (let step = 0; step < 25; step++) {
      const first = await openTalk(t, talk, step);
      if (!first) break;
      boxes++;
      const clicks = clicksOn(first), seen = h.shown(first).text;
      gone(first);
      for (const [label, leave, ticks] of [...LEAVES, ...CLOSES]) for (const click of clicks) {
        const where = `${talk[0]}, "${seen}", ${label}`;
        const f = await openTalk(t, talk, step);
        const before = progress(f);
        await leave(f);
        h.ticks(f, ticks);
        for (let again = 0; again < 2; again++) { await f.connection.dispatch([click]); h.ticks(f, 2); }
        const [now, then] = [progress(f), before].map((p) => (label === "death" ? { ...p, pack: null } : p)); // a grave may have the pack
        assert.deepEqual(now, then, where);
        nothingUp(f, where);
        gone(f);
      }
      for (const late of [0, 1]) for (const [label, group, open] of OTHERS) {
        const where = `${talk[0]}, "${seen}", ${label} over it, continued ${late} ticks on`;
        const f = await openTalk(t, talk, step);
        const before = progress(f);
        open(f);
        h.ticks(f, late);
        assert.equal(packets(f).getChatboxGroupId(), group, where);
        await f.connection.dispatch([clicksOn(f)[0]]);
        h.ticks(f, 3);
        assert.deepEqual(progress(f), before, where);
        nothingUp(f, where);
        gone(f);
      }
    }
    assert.ok(boxes >= 2, "the talk opened");
    t.diagnostic(`${boxes} boxes and menus`);
  });
}

for (const talk of TALKS) {
  test(`${talk[0]}: a window, a creation menu or a prompt over any line or menu ends it, and stays open`, async (t) => {
    for (let step = 0; step < 25; step++) {
      const first = await openTalk(t, talk, step);
      if (!first) break;
      const { text } = h.shown(first), clicks = clicksOn(first);
      gone(first);
      for (const [label, open, isOpen] of WINDOWS) for (const late of [0, 1]) for (const click of clicks) {
        const where = `${talk[0]}, "${text}", ${label}, clicked ${late} ticks on`;
        const f = await openTalk(t, talk, step);
        const before = progress(f);
        // On the click's own tick, it opens after the talk's look at that tick and before the packets.
        opensFor = f.player;
        opened.length = 0;
        if (late === 0) onClicksTick(f, open);
        else open(f);
        h.ticks(f, late);
        for (let again = 0; again < 2; again++) {
          await send(f, click);
          assert.equal(isOpen(f), true, `${where}: open`);
          h.tick(f);
        }
        assert.equal(isOpen(f), true, `${where}: still open`);
        assert.deepEqual([h.shown(f), f.player.getDialogueManager().isActive()], [null, false], `${where}: the talk is over`);
        assert.ok(opened.length <= 1 || label === "the bank", `${where}: opened once, not ${opened}`);
        assert.deepEqual(progress(f), before, where);
        if (label === "a creation menu") {
          await send(f, { type: "dialogue_continue", widgetId: (CREATION_MENU << 16) | 15, childIndex: 1 });
          assert.deepEqual(f.made, [[I.BUCKET, 1]], `${where}: it still makes things`);
          h.tick(f);
        }
        assert.equal(packets(f).getChatboxGroupId(), -1, `${where}: no chatbox left`);
        gone(f);
      }
      // A prompt opened and answered on the click's own tick has gone by the click.
      for (const [label, open, answer] of PROMPTS) for (const click of clicks) {
        const where = `${talk[0]}, "${text}", ${label} answered at once`;
        const f = await openTalk(t, talk, step);
        const before = progress(f);
        onClicksTick(f, open);
        await f.connection.dispatch([answer, click]);
        h.ticks(f, 3);
        assert.deepEqual([h.shown(f), f.player.getDialogueManager().isActive(), packets(f).getChatboxGroupId(), packets(f).hasInputPrompt()], [null, false, -1, false], where);
        assert.deepEqual(progress(f), before, where);
        gone(f);
      }
    }
  });
}

test("something else mounted in the chatbox's place over a talk is opened once, and nothing of a creation menu's is set for it", async (t) => {
  const OTHER_GROUP = 300, UNCLAMPED = 10670;
  for (const step of [0, 2]) {
    const f = await openTalk(t, TALKS[0], step);
    opensFor = f.player;
    opened.length = 0;
    const unclamped = packets(f).getVarbit(UNCLAMPED);
    packets(f).sendSubInterface(CHATBOX, OTHER_GROUP, 0);
    h.ticks(f, 2);
    assert.deepEqual([opened, packets(f).getSubInterfaceAt(CHATBOX)?.groupId, packets(f).getVarbit(UNCLAMPED), h.shown(f)], [[OTHER_GROUP], OTHER_GROUP, unclamped, null], `step ${step}`);
    gone(f);
  }
});

test("a lone box over a talk, held, owned or neither, ends it within a tick, and stays up", async (t) => {
  const { StatementDialogue, NpcDialogue, PlayerDialogue, ItemStatementDialogue } = h.core;
  const BOXES = [
    ["a message", 229, (f) => StatementDialogue.send(f.player, OTHER)], ["a held message", 229, (f) => StatementDialogue.send(f.player, OTHER, false)],
    ["an item box", 193, (f) => new ItemStatementDialogue(0, I.BUCKET, OTHER).send(f.player)], ["a held item box", 193, (f) => ItemStatementDialogue.send(f.player, I.BUCKET, OTHER, false)],
    ["an NPC's line", 231, (f) => new NpcDialogue(0, OLIVIA, OTHER).send(f.player)], ["an NPC's held line", 231, (f) => new NpcDialogue(0, OLIVIA, OTHER).sendHeld(f.player)],
    ["a player's line", 217, (f) => new PlayerDialogue(0, OTHER).send(f.player)], ["a player's held line", 217, (f) => new PlayerDialogue(0, OTHER).sendHeld(f.player)],
  ];
  for (const [name, step] of [["the start", 0], ["the start", 1], ["the start", 2], ["the start", 8], ["the hand-in", 5]]) for (const [label, group, open] of BOXES) for (const owner of [undefined, {}]) {
    const where = `${name}, step ${step}, ${label}${owner ? " of another's" : ""}`;
    const f = await openTalk(t, TALKS.find(([entry]) => entry === name), step);
    const before = progress(f);
    packets(f).withChatboxOwner(owner, () => open(f));
    h.ticks(f, 1);
    assert.deepEqual([f.player.getDialogueManager().isActive(), packets(f).getChatboxGroupId(), packets(f).getChatboxOwner() === owner], [false, group, true], where);
    assert.deepEqual(progress(f), before, where);
    gone(f);
  }
});

test("the Lord's last question does not come over what was opened over the scroll, nor to one a forced move has had", async (t) => {
  const SCROLL = 153;
  const closeScroll = (f) => send(f, { type: "interface_close" });
  const button = (f) => send(f, { type: "widget_action", widgetId: (SCROLL << 16) | 16, groupId: SCROLL, childId: 16, buttonNum: 1 });
  const FORCED = [["a forced move in flight", (f) => push(f, 2, 6)], ["a forced move come and gone", (f) => {
    f.player.setForceMovement(new h.core.ForceMovement(f.player.getLocation().clone(), new h.core.Location(0, 0), 0, 30, 1, -1));
    h.tick(f);
    f.player.setForceMovement(null);
  }]];
  for (const [close, how] of [[closeScroll, "Escape"], [button, "its button"]]) for (const [label, over] of [["nothing", () => {}], ...WINDOWS.slice(1), ...FORCED]) for (const late of [0, 1]) {
    const where = `${label}, closed by ${how} ${late} ticks on`;
    const f = await openTalk(t, TALKS.find(([entry]) => entry === "the hand-in"), 5);
    await h.continueLine(f);
    h.ticks(f, 2);
    assert.equal(f.player.getInterfaceId(), SCROLL, where);
    if (late === 0 && !label.startsWith("a forced move come")) onClicksTick(f, over);
    else over(f);
    h.ticks(f, late);
    await close(f);
    h.tick(f);
    assert.equal(h.shown(f)?.text ?? null, label === "nothing" ? "Is there anything else I can do for you?" : null, where);
    gone(f);
  }
});

test("a box another scene holds open over a talk, without an owner, is not closed by the Continue that ends the talk", async (t) => {
  for (const name of ["the start", "the hand-in", "Olivia", "Artur in the chamber"]) for (const step of [0, 4]) {
    const f = await openTalk(t, TALKS.find(([entry]) => entry === name), step);
    const before = progress(f), where = `${name}, step ${step}`;
    h.core.StatementDialogue.send(f.player, "Held by a scene.", false);
    for (let again = 0; again < 3; again++) await send(f, { type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 });
    assert.deepEqual([packets(f).getChatboxGroupId(), packets(f).isChatboxHeld(), h.shown(f)], [229, true, null], where);
    assert.deepEqual(progress(f), before, where);
    gone(f);
  }
});

test("another feature's own box over a talk is what its Continue answers, as with no talk under it", async (t) => {
  for (const name of ["the start", "the hand-in", "Olivia", "Artur in the chamber"]) for (const step of [0, 2]) for (const [label, group, open] of OTHERS.slice(0, 4)) {
    const where = `${name}, step ${step}, ${label}`;
    const f = await openTalk(t, TALKS.find(([entry]) => entry === name), step);
    if (h.shown(f).who === "menu") { gone(f); continue; }
    const before = progress(f), other = {}, sender = packets(f);
    sender.withChatboxOwner(other, () => open(f));
    h.ticks(f, 2);
    assert.deepEqual([sender.getChatboxGroupId(), sender.getChatboxOwner() === other], [group, true], where);
    await send(f, clicksOn(f)[0]);
    assert.equal(sender.getChatboxGroupId(), -1, `${where}: answered`);
    assert.deepEqual(progress(f), before, where);
    assert.equal(h.shown(f), null, `${where}: the talk is over`);
    gone(f);
  }
});

test("a side tab leaves each talk up, and it goes on; one that was left can be had again", async (t) => {
  for (const talk of TALKS) {
    const f = await openTalk(t, talk, 0);
    const shown = h.shown(f);
    await send(f, SIDE_TAB);
    assert.deepEqual(h.shown(f), shown, talk[0]);
    await h.continueLine(f);
    assert.notDeepEqual(h.shown(f), shown, talk[0]);
    gone(f);
  }
  const f = await openTalk(t, TALKS[7], 4);
  const back = f.player.getLocation().clone();
  f.player.moveTo(new h.core.Location(...FAR));
  await h.continueLine(f);
  f.player.moveTo(back);
  h.ticks(f, 12);
  await h.talk(f, person(OLIVIA));
  for (let i = 0; i < 20 && h.shown(f); i++) await h.continueLine(f);
  assert.equal(h.quest(KEY).getStage(f.player), S.OLIVIA);
});
