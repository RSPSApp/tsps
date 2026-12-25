// Run after `yarn build`: node --test tests/the-golem-exits.test.cjs
//
// Leaving The Golem's talks, boxes and timed steps half-way: whatever takes the player away or shuts the box, the line,
// option or box still on their screen does nothing (ours: no public recording). Real Player, packets, plugins, cache
// and map; every talk of the quest's page is left at each of its lines and menus.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");

const KEY = "the_golem";
const S = { UNSTARTED: 0, REPAIR: 1, PORTAL: 2, STATUETTE: 3, REPLACED: 4, OPEN: 5, SEEN: 6, CONVINCE: 7, COMPLETE: 10 };
const HEAD_OPEN = 353;
const LETTER = "quest.the_golem.letter", CLAY = "quest.the_golem.clay", RETRIEVED = "quest.the_golem.retrieved_statuette";
const [GOLEM, ELISSA, CURATOR] = [6277, 5138, 5214];
const FAR = [3222, 3222, 0];

let I;
before(async () => {
  h.key = KEY;
  await h.setup([[3490, 3090], [2720, 4900], [3257, 3450], [3370, 3430], [3360, 3335], [3222, 3222]]);
  I = h.core.ItemIdentifiers;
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
/** What only shuts the box. */
const CLOSES = [
  ["a one-tile walk", (f) => walk(f, 1), 2],
  ["a longer walk", (f) => walk(f, 3), 4],
  ["Escape", (f) => send(f, { type: "interface_close" }), 1],
  ["the run orb", (f) => send(f, { type: "varp_transmit", varpId: 173, value: f.player.isRunningReturn() ? 0 : 1 }), 1],
  ["an emote", (f) => send(f, { type: "widget_action", widgetId: (216 << 16) | 2, groupId: 216, childId: 2, buttonNum: 1, slot: 2 }), 1],
];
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
      for (const [label, leave, ticks] of [...LEAVES, ...CLOSES]) for (const click of clicks) {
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
  assert.equal(ask(), true);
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
  for (const [label, leave] of [...LEAVES, CLOSES[0]]) {
    const f = timedActor(t, [3366, 3333, 0], S.PORTAL, { [LETTER]: 2 });
    await h.dispatch(f, BOOKCASE);
    await leave(f);
    h.ticks(f, 8);
    // A teleport's cast outlasts the search: the player still stands there when the notes turn up.
    assert.equal(count(f, I.VARMENS_NOTES), label.startsWith("a teleport") ? 1 : 0, label);
    nothingUp(f, label);
    if (label === "logging out") continue;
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

test("the case: gone after the statuette is out, its box doesn't follow; one statuette", async (t) => {
  for (const [label, leave] of [...LEAVES, CLOSES[0]]) {
    const f = timedActor(t, [3257, 3452, 1], S.STATUETTE, { [LETTER]: 3 }, [I.DISPLAY_CABINET_KEY]);
    await h.dispatch(f, CASE);
    assert.equal(f.player.getAttribute(RETRIEVED), true);
    await leave(f);
    h.ticks(f, 8);
    nothingUp(f, label);
    if (label !== "death") assert.equal(count(f, I.STATUETTE), 1, label);
  }
});
