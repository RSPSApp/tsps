// Run after `yarn build`: node --test tests/the-golem-exits.test.cjs
//
// Leaving The Golem's talks, boxes and timed steps half-way: whatever takes the player away or shuts the box, the line,
// option or box still on their screen does nothing (ours: no public recording). Real Player, packets, plugins, cache
// and map; every talk of the quest's page is left at each of its lines and menus.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
require("./helpers/keeps-shooting-stars.cjs");

const KEY = "the_golem";
const S = { UNSTARTED: 0, REPAIR: 1, PORTAL: 2, STATUETTE: 3, REPLACED: 4, OPEN: 5, SEEN: 6, CONVINCE: 7, COMPLETE: 10 };
const HEAD_OPEN = 353;
const LETTER = "quest.the_golem.letter", CLAY = "quest.the_golem.clay", RETRIEVED = "quest.the_golem.retrieved_statuette";
const [GOLEM, ELISSA, CURATOR] = [6277, 5138, 5214];
const FAR = [3222, 3222, 0];

let I;
/** The tile each player's last talk began on, as its events carry it. */
const lastTalk = new WeakMap();
before(async () => {
  h.key = KEY;
  await h.setup([[3490, 3090], [2720, 4900], [3257, 3450], [3370, 3430], [3360, 3335], [3222, 3222]]);
  I = h.core.ItemIdentifiers;
  h.PM.createApi("TheGolemTalks").onCustomEvent("npc-dialogue:line", ({ player, startedOn }) => lastTalk.set(player, startedOn));
  // Now, while the world has room: what the players of hundreds of talks bring in fills it.
  for (const { npc } of [UZER, DIGSITE, MUSEUM]) person(...npc);
});
after(() => h.teardown());

const quest = () => h.quest(KEY);
const packets = (f) => f.player.getPacketSender();
const count = (f, id) => f.player.getInventory().getAmount(id);
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };

/** Everything a step of the quest can change. */
function progress(f) {
  const skills = f.player.getSkillManager(), { CRAFTING, THIEVING } = h.core.Skill;
  const attribute = (name) => f.player.getAttribute(`quest.the_golem.${name}`) || 0;
  return {
    stage: quest().getStage(f.player), letter: attribute("letter"), clay: attribute("clay"), statuettes: attribute("statuettes"),
    retrieved: attribute("retrieved_statuette"), gems: attribute("throne_gems"), points: Number(f.player.getAttribute("quest.points")) || 0,
    xp: [skills.getExperience(CRAFTING), skills.getExperience(THIEVING)],
    pack: f.player.getInventory().getValidItems().map((item) => `${item.getId()}x${item.getAmount()}`).filter((item) => item !== `${I.VARROCK_TELEPORT}x1`).sort(),
  };
}

const send = async (f, packet) => { await f.connection.dispatch([packet]); h.tick(f); };
const walk = (f, by) => send(f, { type: "move", worldX: at(f)[0] + by, worldY: at(f)[1], modifierFlags: 0, run: false });

/** What takes the player off the tile (or out of the game), and for how many ticks to let it. */
const LEAVES = [
  ["being moved across the map", (f) => f.player.moveTo(new h.core.Location(...FAR)), 1],
  ["being moved one tile", (f) => f.player.moveTo(new h.core.Location(at(f)[0] + 1, at(f)[1], at(f)[2])), 1],
  ["a teleport spell", (f) => h.core.TeleportHandler.teleport(f.player, new h.core.Location(...FAR), h.core.TeleportType.NORMAL, false), 8],
  ["a teleport tablet", async (f) => {
    f.player.getInventory().add(new h.core.Item(I.VARROCK_TELEPORT, 1), false);
    await send(f, { type: "inventory_action", widgetId: 149 << 16, slot: slotOf(f, I.VARROCK_TELEPORT), itemId: I.VARROCK_TELEPORT, option: "Break" });
  }, 8],
  ["death", (f) => { f.player.setHitpoints(0); f.player.appendDeath(); }, 8],
  ["logging out", (f) => { h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }); f.player.setRegistered(false); }, 1],
];
/** The same tile in a copy of the map: no step, no teleport. */
const COPY = ["being put in a copy of the map", (f) => {
  const [x, y, z] = at(f), area = new h.core.PrivateArea([new h.core.Boundary(x - 9, x + 9, y - 9, y + 9, z)]);
  area.enter(f.player);
  assert.equal(f.player.getPrivateArea(), area);
}, 0];
/** What only shuts the box. */
const CLOSES = [
  ["a one-tile walk", (f) => walk(f, 1), 2],
  ["a longer walk", (f) => walk(f, 3), 4],
  ["Escape", (f) => send(f, { type: "interface_close" }), 1],
  ["the run orb", (f) => send(f, { type: "varp_transmit", varpId: 173, value: f.player.isRunningReturn() ? 0 : 1 }), 1],
  ["an emote", (f) => send(f, { type: "widget_action", widgetId: (216 << 16) | 2, groupId: 216, childId: 2, buttonNum: 1, slot: 2 }), 1],
];
/** What another feature may put over the quest's chat, or open where the quest is about to: [name, chatbox, open]. */
const OTHER = "Something else.";
const OTHERS = [
  ["a dialogue of its own", 229, (f) => {
    packets(f).sendInterfaceRemoval();
    f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, OTHER)));
  }],
  ["a lone message box", 229, (f) => new h.core.StatementDialogue(0, OTHER).send(f.player)],
  ["a lone NPC's line", 231, (f) => new h.core.NpcDialogue(0, ELISSA, OTHER).send(f.player)],
  ["a lone player's line", 217, (f) => new h.core.PlayerDialogue(0, OTHER).send(f.player)],
  ["a lone item box", 193, (f) => new h.core.ItemStatementDialogue(0, I.BUCKET, OTHER).send(f.player)],
  ["a lone menu", 219, (f) => h.PM.createApi("TheGolemExits").sendMultiChatboxPrompt(f.player, OTHER, "One", () => {}, "Two", () => {})],
];
const BY_PACKET = new Set(["a teleport tablet", "a one-tile walk"]);
const SIDE_TAB = { type: "widget_action", widgetId: (161 << 16) | 62, groupId: 161, childId: 62, buttonNum: 1 };

/** The clicks still possible on what the player sees: Continue, or each option of a menu. */
function clicksOn(f) {
  const menu = h.MultiChatboxPrompt.getPending(f.player);
  if (menu) return menu.options.map((_, index) => ({ type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index + 1 }));
  const group = packets(f).getChatboxGroupId();
  return [{ type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : group === 229 ? 4 : 0), childIndex: -1 }];
}

const UZER = { tile: [3489, 3093, 0], npc: [GOLEM, [3490, 3093, 0]] };
const DIGSITE = { tile: [3374, 3430, 0], npc: [ELISSA, [3374, 3429, 0]] };
const MUSEUM = { tile: [3257, 3446, 0], npc: [CURATOR, [3258, 3447, 0]] };
const [CITY, LETTER_OPTION, STATUETTE] = ["What is this place?", "I found a letter in the desert with your name on.",
  "I'm looking for a statuette recovered from the city of Uzer."];
const LOST = { [LETTER]: 3, [RETRIEVED]: true };
const uses = (id) => async (f, npc) => {
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  await f.connection.dispatch([{ type: "item_on_npc", targetIndex: npc.getIndex(), itemId: id, slot: slotOf(f, id), widgetId: 149 << 16 }]);
};

/** Every talk of the quest's page: where, what has been done, the options picked, and what opens it when not Talk-to. */
const TALKS = [
  ["the start", UZER, S.UNSTARTED, {}, ["Yes."]],
  ["the start refused", UZER, S.UNSTARTED, {}, ["No."]],
  ["the broken golem", UZER, S.REPAIR, {}, []],
  ["the last clay", UZER, S.REPAIR, { [CLAY]: 3 }, [], () => [I.SOFT_CLAY]],
  ["how to open the portal", UZER, S.PORTAL, {}, ["How do I open the portal?"]],
  ["what makes the golem so sure", UZER, S.PORTAL, {}, ["What makes you think you can defeat the demon?"]],
  ["getting right on it", UZER, S.PORTAL, {}, ["I'll get right on it."]],
  ["the portal opened", UZER, S.OPEN, {}, []],
  ["the demon is dead", UZER, S.SEEN, {}, []],
  ["told already", UZER, S.CONVINCE, {}, []],
  ["the program", UZER, S.CONVINCE, {}, [], () => [I.STRANGE_IMPLEMENT, I.GOLEM_PROGRAM]],
  ["the golem after the quest", UZER, S.COMPLETE, {}, []],
  ["Elissa's work", DIGSITE, S.PORTAL, { [LETTER]: 1 }, ["What do you do here?"]],
  ["Elissa's city", DIGSITE, S.PORTAL, { [LETTER]: 1 }, [CITY, "I don't know, Varrock is pretty impressive."]],
  ["what happened to the city", DIGSITE, S.PORTAL, { [LETTER]: 2 }, [CITY, "What happened to the city?"]],
  ["Elissa's letter", DIGSITE, S.PORTAL, { [LETTER]: 1 }, [LETTER_OPTION]],
  ["where the notes are", DIGSITE, S.PORTAL, { [LETTER]: 2 }, ["Where did you say the notes were?"]],
  ["where the statuette is", DIGSITE, S.PORTAL, { [LETTER]: 3 }, ["Where is the statuette that Varmen took back from Uzer?"]],
  ["Elissa after the quest", DIGSITE, S.COMPLETE, { [LETTER]: 3 }, ["Sorry, I need to go."]],
  ["the curator and the demon", MUSEUM, S.PORTAL, { [LETTER]: 3 }, [STATUETTE, "I want to open a portal to the lair of an elder-demon."]],
  ["the curator, just wanting it", MUSEUM, S.STATUETTE, { [LETTER]: 3 }, [STATUETTE, "Well, I, er, just want it."]],
  ["the curator, the statuette lost", MUSEUM, S.STATUETTE, LOST, [STATUETTE, "Well, I, er, just want it."]],
  ["the curator's news", MUSEUM, S.PORTAL, { [LETTER]: 3 }, ["Have you any interesting news?"]],
  ["the curator's treasure", MUSEUM, S.PORTAL, { [LETTER]: 3 }, ["Do you know where I could find any treasure?"]],
  ["the curator's medallion", MUSEUM, S.PORTAL, { [LETTER]: 3 }, ["How do I get a medallion?"]],
];

/** The quest's three people, once each: nothing in these tests moves or removes them. */
const people = new Map();
function person(id, tile) {
  if (!people.has(id)) {
    const npc = h.core.NPC.create(id, new h.core.Location(...tile));
    h.core.World.getNpcs().add(npc);
    people.set(id, npc);
  }
  return people.get(id);
}

/** Takes a player out of the world at once: a test opens hundreds. */
function gone(f) {
  h.core.TaskManager.cancelTasks(f.player.getIndex());
  h.core.TaskManager.cancelTasks(f.player);
  h.core.World.getPlayers().remove(f.player);
}

/** Opens the talk and plays `steps` of its boxes and menus. Null once it is over sooner. */
async function openTalk(t, [, place, stage, attributes, picks, using], steps) {
  const f = h.actor(t, { at: place.tile, stage, done: [], attributes });
  for (const skill of [h.core.Skill.CRAFTING, h.core.Skill.THIEVING]) {
    f.player.getSkillManager().setMaxLevels(skill, 50);
    f.player.getSkillManager().setCurrentLevel(skill, 50, false);
  }
  const npc = person(...place.npc);
  const items = using?.() ?? [];
  for (const id of items) f.player.getInventory().add(new h.core.Item(id, 1), false);
  for (const id of items) { await uses(id)(f, npc); h.ticks(f, 2); }
  if (!items.length) await h.talk(f, npc);
  for (let i = 0; i < 8 && !h.shown(f); i++) h.tick(f);
  const queue = [...picks];
  for (let step = 0; step < steps; step++) {
    const line = h.shown(f);
    if (!line || (line.who === "menu" && !queue.length)) break;
    if (line.who === "menu") await h.choose(f, queue.shift());
    else await h.continueLine(f);
    if (step === steps - 1 && h.shown(f)) return { f, npc };
  }
  if (!steps && h.shown(f)) return { f, npc };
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
    for (let step = 0; step < 20; step++) {
      const first = await openTalk(t, talk, step);
      if (!first) break;
      boxes++;
      const clicks = clicksOn(first.f), seen = h.shown(first.f).text;
      gone(first.f);
      for (const late of [0, 1]) for (const [label, group, open] of OTHERS) {
        const where = `${talk[0]}, "${seen}", ${label} over it, continued ${late} ticks on`;
        const { f } = await openTalk(t, talk, step);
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
      for (const [label, leave, ticks] of [...LEAVES, COPY, ...CLOSES]) for (const click of clicks) {
        const where = `${talk[0]}, "${seen}", ${label}`;
        const { f } = await openTalk(t, talk, step);
        const before = progress(f);
        await leave(f);
        h.ticks(f, ticks);
        for (let again = 0; again < 2; again++) { await f.connection.dispatch([click]); h.ticks(f, 2); }
        const gravestone = label === "death"; // the pack may be left behind
        const [now, then] = [progress(f), before].map((p) => (gravestone ? { ...p, pack: null } : p));
        assert.deepEqual(now, then, where);
        nothingUp(f, where);
        assert.equal(f.player.getMovementQueue().isMovementBlocked() && label !== "death", false, where);
        gone(f);
      }
    }
    assert.ok(boxes >= 1, "the talk opened");
    t.diagnostic(`${boxes} boxes and menus`);
  });
}

test("another feature's own box over a talk stays, whatever ends the talk under it", async (t) => {
  for (const name of ["the start", "the program", "Elissa's letter", "the curator and the demon"]) {
    const talk = TALKS.find(([entry]) => entry === name);
    for (const step of [0, 2]) for (const [label, group, open] of OTHERS.slice(1, 5)) {
      const where = `${name}, step ${step}, ${label}`;
      const { f } = await openTalk(t, talk, step);
      const before = progress(f), other = {}, sender = packets(f);
      const theirs = () => assert.deepEqual([sender.getChatboxGroupId(), sender.getChatboxOwner() === other], [group, true], where);
      sender.withChatboxOwner(other, () => open(f));
      theirs();
      await f.connection.dispatch([clicksOn(f)[0]]);
      h.ticks(f, 2);
      theirs();
      assert.deepEqual(progress(f), before, where);
      assert.equal(h.shown(f), null, `${where}: the talk is over`);
    }
    // A menu of the talk's that comes for a player who has gone closes nothing of theirs either.
    const { f } = await openTalk(t, talk, 0);
    const sender = packets(f), other = {};
    await h.continueLine(f);
    const startedOn = lastTalk.get(f.player);
    f.player.moveTo(new h.core.Location(...FAR));
    sender.withChatboxOwner(other, () => new h.core.StatementDialogue(0, OTHER).send(f.player));
    const menu = { player: f.player, npcId: talk[1].npc[0], playing: { page: "The Golem", variant: "x" }, startedOn, options: [{ text: "One" }] };
    h.PM.emitCustomEvent("npc-dialogue:menu", menu);
    assert.equal(menu.handled, true, name);
    assert.deepEqual([sender.getChatboxGroupId(), sender.getChatboxOwner() === other], [229, true], `${name}: stale menu`);
    assert.equal(h.shown(f), null, `${name}: the talk is over`);
  }
});

test("a side tab leaves each talk up, and it goes on", async (t) => {
  for (const talk of TALKS) {
    const { f } = await openTalk(t, talk, 0);
    const shown = h.shown(f);
    await send(f, SIDE_TAB);
    assert.deepEqual(h.shown(f), shown, talk[0]);
    await h.continueLine(f);
    assert.notDeepEqual(h.shown(f), shown, talk[0]);
  }
});

test("a talk that was left can be had again, once for each step", async (t) => {
  for (const [name, stage] of [["the start", S.REPAIR], ["the demon is dead", S.CONVINCE], ["the program", S.COMPLETE], ["Elissa's letter", S.PORTAL], ["the curator and the demon", S.STATUETTE]]) {
    const talk = TALKS.find(([entry]) => entry === name);
    const { f, npc } = await openTalk(t, talk, 0);
    f.player.moveTo(new h.core.Location(...FAR));
    await h.continueLine(f);
    nothingUp(f, name);
    f.player.moveTo(new h.core.Location(...talk[1].tile));
    h.ticks(f, 12);
    const using = talk[5]?.() ?? [];
    for (const id of using) { await uses(id)(f, npc); h.ticks(f, 2); }
    if (!using.length) await h.talk(f, npc);
    const queue = [...talk[4]];
    for (let i = 0; i < 20 && h.shown(f); i++) {
      if (h.shown(f).who !== "menu") await h.continueLine(f);
      else await h.choose(f, queue.shift());
    }
    assert.equal(quest().getStage(f.player), stage, name);
    if (name === "Elissa's letter") assert.equal(f.player.getAttribute(LETTER), 2);
  }
});

test("a menu asked of a player who was moved away is not opened", (t) => {
  const f = h.actor(t, { at: UZER.tile, stage: S.PORTAL, done: [] });
  const playing = { page: "The Golem", variant: "using-the-soft-clay-on-the-golem-talking-to-the-golem-again-after-learning-about-the-demon" };
  const startedOn = f.player.getLocation().clone();
  const ask = () => {
    const menu = { player: f.player, npcId: GOLEM, playing, startedOn, options: [{ text: "I'll get right on it." }] };
    h.PM.emitCustomEvent("npc-dialogue:menu", menu);
    return menu.handled === true;
  };
  assert.equal(ask(), false);
  f.player.moveTo(new h.core.Location(...FAR));
  packets(f).sendInterface(220);
  assert.equal(ask(), true);
  assert.equal(f.player.getInterfaceId(), 220, "a window opened since stays");
});

test("the curator's part payment for a medallion: no rubies from a player who has left the talk", async (t) => {
  const { PAID_ATTRIBUTE, PAY_OPTION } = require("../plugins/world/museum/Medallion.Museum")._test;
  const offered = async () => {
    const f = h.actor(t, { at: MUSEUM.tile, stage: S.PORTAL, done: ["the_dig_site"], attributes: { [LETTER]: 3, "museum:state": { dig: { shown: [11195] } } } });
    f.player.getInventory().add(new h.core.Item(I.RUBY, 10), false);
    await h.talk(f, person(...MUSEUM.npc));
    await h.continueLine(f);
    await h.choose(f, "How do I get a medallion?");
    for (let i = 0; i < 6 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
    assert.equal(h.shown(f).title, "Pay some rubies now? (No refunds!)");
    return { f, yes: clicksOn(f)[h.shown(f).text.split("|").indexOf(PAY_OPTION)] };
  };
  const paid = (f) => Number(f.player.getAttribute(PAID_ATTRIBUTE)) || 0;
  for (const [label, leave, ticks] of [...LEAVES, COPY]) {
    const { f, yes } = await offered();
    await leave(f);
    h.ticks(f, ticks);
    const rubies = count(f, I.RUBY); // a death may leave the pack behind
    await f.connection.dispatch([yes]);
    h.ticks(f, 2);
    assert.deepEqual([count(f, I.RUBY), paid(f)], [rubies, 0], label);
    if (label === "death") continue; // Death has a word with a player who has lost their pack
    assert.equal(rubies, 10, label);
    nothingUp(f, label);
  }
  // Still there, he takes them as ever.
  const { f, yes } = await offered();
  await f.connection.dispatch([yes]);
  h.ticks(f, 2);
  assert.deepEqual([count(f, I.RUBY), paid(f)], [0, 10]);
  assert.match(h.shown(f).text, /You have 240 to go/);
});

// --- The two timed steps -------------------------------------------------------------------------

const BOOKCASE = { type: "object_option", id: 6292, x: 3366, y: 3332, clickType: 1 };
const CASE = { type: "object_option", id: 24626, x: 3257, y: 3453, clickType: 2 };

function timedActor(t, tile, stage, attributes, items = []) {
  const f = h.actor(t, { at: tile, stage, done: [], attributes });
  for (const id of items) f.player.getInventory().add(new h.core.Item(id, 1), false);
  return f;
}

test("the bookcase: gone between the search and the find, no notes; back again, one copy", async (t) => {
  for (const late of [0, 1]) for (const [label, leave] of [...LEAVES, COPY, CLOSES[0]]) {
    if (late && BY_PACKET.has(label)) continue; // a packet of that tick comes after the find
    const f = timedActor(t, [3366, 3333, 0], S.PORTAL, { [LETTER]: 2 });
    await h.dispatch(f, BOOKCASE);
    h.ticks(f, late);
    await leave(f);
    // On every tick: a teleport's cast outlasts the search, and no box may open under it.
    for (let i = 0; i < 8; i++) { h.tick(f); nothingUp(f, `${label}, tick ${late} + ${i}`); }
    assert.equal(count(f, I.VARMENS_NOTES), 0, label);
    if (label === "logging out") continue;
    f.player.getPrivateArea()?.leave(f.player, false);
    if (label === "death") h.ticks(f, 10);
    f.player.moveTo(new h.core.Location(3366, 3333, 0));
    h.ticks(f, 2);
    await h.dispatch(f, BOOKCASE);
    await h.dispatch(f, BOOKCASE); // a second click during the search
    h.ticks(f, 4);
    assert.equal(count(f, I.VARMENS_NOTES), 1, `${label}: again`);
  }
});

test("the bookcase: Escape, the run orb or a side tab don't end the search", async (t) => {
  for (const [label, press] of [CLOSES[2], CLOSES[3], ["a side tab", (f) => send(f, SIDE_TAB)]]) {
    const f = timedActor(t, [3366, 3333, 0], S.PORTAL, { [LETTER]: 2 });
    await h.dispatch(f, BOOKCASE);
    await press(f);
    h.ticks(f, 3);
    assert.equal(count(f, I.VARMENS_NOTES), 1, label);
    assert.equal(h.shown(f)?.text, "You find Varmen's expedition notes.", label);
  }
});

test("the bookcase and the case: whatever opens before the find stays, and nothing is found over it", async (t) => {
  for (const [name, tile, packet, itemId, found] of [["the bookcase", [3366, 3333, 0], BOOKCASE, () => I.VARMENS_NOTES, 0], ["the case", [3257, 3452, 1], CASE, () => I.STATUETTE, 1]]) {
    for (const late of [0, 1]) for (const [label, group, open] of OTHERS) {
      const where = `${name}, ${label}, tick ${late}`;
      const f = timedActor(t, tile, S.STATUETTE, { [LETTER]: 3 }, [I.DISPLAY_CABINET_KEY]);
      await h.dispatch(f, packet);
      h.ticks(f, late);
      open(f);
      h.ticks(f, 25);
      assert.equal(count(f, itemId()), found, where);
      assert.equal(packets(f).getChatboxGroupId(), group, where);
      const texts = f.calls.filter((call) => call.name === "sendString").map((call) => call.args[0]);
      assert.ok(!texts.some((text) => /You find Varmen|You open the cabinet/.test(text)), where);
      // Closed again before the find, it has still been in the way; the next search finds them.
      await f.connection.dispatch([clicksOn(f)[0]]);
      h.ticks(f, 2);
      nothingUp(f, where);
      if (found) continue;
      await h.dispatch(f, packet);
      h.ticks(f, 3);
      assert.equal(count(f, itemId()), 1, `${where}: again`);
    }
  }
});

test("the case: gone after the statuette is out, its box doesn't follow; one statuette", async (t) => {
  for (const late of [0, 1]) for (const [label, leave] of [...LEAVES, COPY, CLOSES[0]]) {
    if (late && BY_PACKET.has(label)) continue; // a packet of that tick comes after the find
    const f = timedActor(t, [3257, 3452, 1], S.STATUETTE, { [LETTER]: 3 }, [I.DISPLAY_CABINET_KEY]);
    await h.dispatch(f, CASE);
    h.ticks(f, late);
    assert.equal(f.player.getAttribute(RETRIEVED), true);
    await leave(f);
    for (let i = 0; i < 8; i++) { h.tick(f); nothingUp(f, `${label}, tick ${late} + ${i}`); }
    if (label !== "death") assert.equal(count(f, I.STATUETTE), 1, label);
  }
});

// --- Windows, walks and the skull's clock ----------------------------------------------------------

const EVERY_WAY = [...LEAVES, ...CLOSES, ["a side tab", (f) => send(f, SIDE_TAB), 1]];
const BUSY = 12393;
const varbit = (f, id) => packets(f).getVarbit(id);

test("the letter's and the display case's windows: busy while up, and never after, by any way out", async (t) => {
  const letter = async (f) => send(f, { type: "inventory_action", slot: slotOf(f, I.LETTER_2), itemId: I.LETTER_2, widgetId: 3214, option: "Read" });
  const study = async (f) => h.dispatch(f, { ...CASE, clickType: 1 });
  for (const [name, group, tile, open] of [["the letter", 220, [3489, 3093, 0], letter], ["the case", 534, [3257, 3452, 1], study]]) {
    for (const [label, leave, ticks] of EVERY_WAY) {
      const f = timedActor(t, tile, S.STATUETTE, { [LETTER]: 3 }, [I.LETTER_2]);
      await open(f);
      assert.equal(f.player.getInterfaceId(), group, name);
      assert.equal(varbit(f, BUSY), 1, name);
      await leave(f);
      h.ticks(f, ticks);
      if (label === "logging out") continue;
      const up = f.player.getInterfaceId() === group;
      if (label !== "the run orb" && label !== "an emote" && label !== "a side tab" && !label.startsWith("being moved")) assert.equal(up, false, `${name}, ${label}`);
      if (!label.startsWith("a teleport")) assert.equal(varbit(f, BUSY), up ? 1 : 0, `${name}, ${label}`);
      assert.equal(quest().getStage(f.player), S.STATUETTE);
    }
  }
});

test("walking up to the bookcase, the case, the alcove, the door or a statuette and turned away: nothing happens there", async (t) => {
  const alcove = (id, x, y) => ({ type: "object_option", id, x, y, clickType: 1 });
  const TARGETS = [
    ["the bookcase", [3363, 3333, 0], S.PORTAL, { [LETTER]: 2 }, () => BOOKCASE],
    ["the case", [3260, 3450, 1], S.STATUETTE, { [LETTER]: 3 }, () => CASE],
    ["the empty alcove", [2721, 4892, 0], S.STATUETTE, { [LETTER]: 3, [RETRIEVED]: true },
      (f) => ({ type: "item_on_object", itemId: I.STATUETTE, slot: slotOf(f, I.STATUETTE), widgetId: 149 << 16, objectId: 6306, x: 2725, y: 4896 })],
    ["a statuette", [2721, 4892, 0], S.REPLACED, { [LETTER]: 3 }, () => alcove(6303, 2718, 4899)],
    ["the temple door", [2721, 4900, 0], S.OPEN, { [LETTER]: 3 }, () => alcove(6310, 2720, 4912)],
  ];
  for (const [name, tile, value, attributes, packet] of TARGETS) {
    const setOff = async () => {
      const f = timedActor(t, tile, value, attributes, [I.DISPLAY_CABINET_KEY, ...(name === "the empty alcove" ? [I.STATUETTE] : [])]);
      for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
      const before = progress(f), from = at(f);
      await f.connection.dispatch([packet(f)]);
      h.tick(f);
      assert.notDeepEqual(at(f), from, `${name}: on the way`);
      return { f, before };
    };
    // Left alone, or with something pressed that doesn't stop a walk, they get there.
    for (const [label, press] of [["nothing", () => {}], CLOSES[2], CLOSES[3], ["a side tab", (f) => send(f, SIDE_TAB)]]) {
      const { f, before } = await setOff();
      await press(f);
      h.ticks(f, 16);
      assert.notDeepEqual(progress(f), before, `${name}, ${label}: done`);
    }
    // A player who has logged out is ticked no more, and the walk with them; the harness would go on. One moved by a
    // tile still walks there.
    for (const [label, leave, ticks] of [...LEAVES.filter(([way]) => way !== "logging out" && way !== "being moved one tile"), CLOSES[0], CLOSES[1]]) {
      const { f, before } = await setOff();
      await leave(f);
      h.ticks(f, ticks + 12);
      const now = progress(f);
      if (label === "death") now.pack = before.pack;
      assert.deepEqual(now, before, `${name}, ${label}`);
      nothingUp(f, `${name}, ${label}`);
      if (label !== "death") assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${name}, ${label}`);
    }
  }
});

test("the open skull shuts after 11 ticks whatever the player does, but for a logout", async (t) => {
  for (const [label, leave] of EVERY_WAY) {
    const f = timedActor(t, UZER.tile, S.CONVINCE, {}, [I.STRANGE_IMPLEMENT]);
    await uses(I.STRANGE_IMPLEMENT)(f, person(...UZER.npc));
    h.ticks(f, 2);
    assert.equal(varbit(f, HEAD_OPEN), 1, label);
    await leave(f);
    h.ticks(f, 20);
    assert.equal(varbit(f, HEAD_OPEN), label === "logging out" ? 1 : 0, label);
    assert.equal(quest().getStage(f.player), S.CONVINCE);
  }
});

test("the completion scroll left by any way: the reward stands, once, and the skull shuts with the scroll", async (t) => {
  for (const [label, leave] of EVERY_WAY) {
    const f = timedActor(t, UZER.tile, S.CONVINCE, {}, [I.STRANGE_IMPLEMENT, I.GOLEM_PROGRAM]);
    for (const id of [I.STRANGE_IMPLEMENT, I.GOLEM_PROGRAM]) { await uses(id)(f, person(...UZER.npc)); h.ticks(f, 2); }
    for (let i = 0; i < 3; i++) await h.continueLine(f);
    const paid = progress(f);
    assert.deepEqual([paid.stage, paid.points, count(f, I.GOLEM_PROGRAM)], [S.COMPLETE, 1, 0], label);
    await leave(f);
    h.ticks(f, 20);
    const now = progress(f);
    assert.deepEqual([now.stage, now.points, now.xp], [paid.stage, paid.points, paid.xp], label);
    if (label === "logging out") continue;
    // Still up: the scroll itself, or the level-up box the reward held back until the scroll was gone.
    for (let i = 0; i < 4 && (f.player.getInterfaceId() > 0 || packets(f).getChatboxGroupId() >= 0); i++) {
      if (f.player.getInterfaceId() === 153) assert.equal(varbit(f, HEAD_OPEN), 1, label);
      packets(f).sendInterfaceRemoval();
      h.ticks(f, 2);
    }
    assert.equal(varbit(f, HEAD_OPEN), 0, label);
  }
});

test("a talk opened at the end of a run or a walk goes on like any other", async (t) => {
  for (const running of [true, false]) for (const [dx, dy] of [[-7, 0], [-6, -3], [-5, 1]]) {
    const f = timedActor(t, [UZER.npc[1][0] + dx, UZER.npc[1][1] + dy, 0], S.UNSTARTED, {});
    f.player.setRunning?.(running);
    await h.talk(f, person(...UZER.npc));
    await h.continueLine(f);
    await h.choose(f, "Yes.");
    assert.equal(quest().getStage(f.player), S.REPAIR, `${running} ${dx},${dy}`);
  }
});
