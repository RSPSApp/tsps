// Run after `yarn build`: node --test tests/the-feud-exits.test.cjs
// The Feud left half-way: a talk at every line and menu, and every act of some ticks on every tick, by a real death, a
// teleport spell, a tablet, a move, a forced movement, a logout, a step, Escape, the interface around it, any other box, also
// one continued in the tick it came up, and any window: the bank, another main modal, a creation menu, a prompt. Nothing is said, given, taken, trained or moved on after.
// Real packets, tasks, maps and every plugin. Each case has a control that plays the same thing on the spot.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
// The plugins keep the Math.random they load with, so the dice are loaded here, before them.
const chance = Math.random;
let rigged = null;
Math.random = () => (rigged ? rigged() : chance());
const lucky = async (play) => { rigged = () => 0; try { return await play(); } finally { rigged = null; } };
h.key = "the_feud";
require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
const { PlayerDialogue } = require("../dist/game/model/dialogues/entries/impl/PlayerDialogue");
const { NpcDialogue } = require("../dist/game/model/dialogues/entries/impl/NpcDialogue");
const { FIELDS, VARBIT } = require("../plugins/quests/thefeud/State.TheFeud");

const LUMBRIDGE = [3222, 3218, 0];
const FIELD = [3300, 3100, 0];
const TOWN = [3352, 2960, 0];
const SPELLBOOK = 218;
const [COINS, BEER, KEYS, JEWELS, BLACKJACK, DUNG, RECEIPT, POISON, CHARM, BASKET, BASKET_FULL, SAUCE, DISGUISE, GLOVES] =
  [995, 1917, 4589, 4590, 4599, 4601, 4603, 4604, 4605, 4606, 4607, 4610, 4611, 1059];
const [MORRISANE, DRUNK, BARMAN, KEBABS, CAMELS, HAG, OPERATOR, URCHIN, MAYOR, LEADER, BOSS, BANDIT, THUG, VILLAGER, SNAKE, RUGS] =
  [3533, 11871, 11873, 11875, 11877, 11880, 11888, 3539, 6134, 6136, 1974, 1975, 6138, 6139, 3544, 17];
const TOUGH_GUY = 3551, CHAMPION = 738;

before(() => h.setup([TOWN, [3374, 2975], [3302, 3211], LUMBRIDGE, [3300, 3100]].map(([x, y]) => [x, y])));
after(() => h.teardown());

/** Who with, at what stage and with what: every talk the quest writes. */
const TALKS = {
  "Ali Morrisane, the start": { npc: MORRISANE, stage: 0 },
  "Ali Morrisane, on the way": { npc: MORRISANE, stage: 3 },
  "Ali Morrisane, the end": { npc: MORRISANE, stage: 27 },
  "Drunken Ali": { npc: DRUNK, stage: 1 },
  "Drunken Ali's first beer": { npc: DRUNK, stage: 1, use: BEER },
  "Drunken Ali's third beer": { npc: DRUNK, stage: 1, set: { drink: 2 }, use: BEER },
  "the barman": { npc: BARMAN, stage: 17 },
  "the barman, warned": { npc: BARMAN, stage: 27 },
  "the kebab seller": { npc: KEBABS, stage: 18 },
  "the camels, wanted": { npc: CAMELS, stage: 3 },
  "a lost receipt": { npc: CAMELS, stage: 4 },
  "a thug on the feud": { npc: THUG, stage: 2, set: { talkGangs: 1 } },
  "a bandit on the feud": { npc: BANDIT, stage: 2, set: { talkGangs: 2 } },
  "a thug's receipt": { npc: THUG, stage: 4, items: [RECEIPT, RECEIPT] },
  "a bandit's receipt": { npc: BANDIT, stage: 4, set: { compGangs: 2 }, items: [RECEIPT] },
  "a thug on the traitor": { npc: THUG, stage: 16 },
  "a thug, after": { npc: THUG, stage: 25 },
  "a bandit, after": { npc: BANDIT, stage: 26 },
  "the operator's offer": { npc: OPERATOR, stage: 5 },
  "the operator's blackjack": { npc: OPERATOR, stage: 9 },
  "the operator's keys": { npc: OPERATOR, stage: 12 },
  "the operator, the keys lost": { npc: OPERATOR, stage: 13 },
  "the operator, no keys to the door": { npc: OPERATOR, stage: 14 },
  "the operator and the jewels": { npc: OPERATOR, stage: 15, items: [JEWELS] },
  "the operator, the traitor named": { npc: OPERATOR, stage: 16, set: { foundTrait: 1 } },
  "the operator, the deed done": { npc: OPERATOR, stage: 23 },
  "the hag, first": { npc: HAG, stage: 17 },
  "the hag's snake": { npc: HAG, stage: 17, set: { hagList: 1, metWitch: 1 }, items: [BASKET_FULL] },
  "the hag's dung": { npc: HAG, stage: 18, items: [DUNG] },
  "the hag, the poison lost": { npc: HAG, stage: 22 },
  "the hag, after the quest": { npc: HAG, stage: 28 },
  "the urchin's distraction": { npc: URCHIN, stage: 7, beside: VILLAGER },
  "the urchin's pay": { npc: URCHIN, stage: 9 },
  "the urchin's double pay": { npc: URCHIN, stage: 9, set: { urchin: 2 } },
  "the urchin once more": { npc: URCHIN, stage: 9, set: { urchin: 1, urchinAgain: 1 }, beside: VILLAGER },
  "the Menaphite leader": { npc: LEADER, stage: 24 },
  "a villager, the first fight won": { npc: VILLAGER, stage: 25 },
  "the bandit leader": { npc: BOSS, stage: 25, set: { talkVillager: 1 } },
  "a villager, the second fight won": { npc: VILLAGER, stage: 26, set: { talkVillager: 1 } },
  "the mayor": { npc: MAYOR, stage: 26, set: { talkVillager: 2 } },
  "a lure": { npc: VILLAGER, stage: 9, wield: BLACKJACK, option: 4 },
  "the urchin, the villager not picked in time": { npc: URCHIN, stage: 8, beside: VILLAGER },
  "the rug merchant": { npc: RUGS, stage: 1 },
  "the coin on the bowl": { loc: [6230, 3355, 2953], use: COINS, stage: 17, at: [3355, 2954, 0] },
  "the picture over the safe": { loc: [6276, 3374, 2974], stage: 14, at: [3374, 2975, 1] },
  "the desk": { loc: [6275, 3367, 2966], stage: 14, at: [3367, 2967, 0] },
  "the bed": { loc: [6274, 3372, 2972], stage: 14, at: [3374, 2973, 1] },
};

const wear = (f, slot, id) => f.player.getEquipment().setItem(h.core.Equipment[slot], new h.core.Item(id, 1));
/** One actor's scope: it leaves the world with everything it brought. */
async function each(play) {
  const hooks = [];
  try { return await play({ after: (hook) => hooks.push(hook) }); } finally {
    for (const hook of hooks.reverse()) hook();
    for (const npc of [...h.core.World.getNpcs()]) if ([TOUGH_GUY, CHAMPION].includes(npc?.getId?.())) h.core.World.getNpcs().remove(npc);
    h.core.World.getNpcs().releaseHeldSlots();
  }
}

function actor(t, { stage, set = {}, items = [], at = TOWN, thieving = 99 }) {
  const f = h.actor(t, { done: [], at, stage, items });
  const { Skill } = h.core, skills = f.player.getSkillManager();
  for (const [skill, level] of [["THIEVING", thieving], ["AGILITY", 99], ["MAGIC", 50]]) {
    skills.setMaxLevels(Skill[skill], level, false).setCurrentLevel(Skill[skill], level, false);
  }
  skills.setExperience(Skill.THIEVING, thieving === 99 ? 14_000_000 : h.core.SkillManager.getExperienceForLevel(thieving));
  for (const [id, amount] of [[COINS, 5000], [8008, 1], [563, 10], [556, 30], [557, 10]]) f.player.getInventory().add(new h.core.Item(id, amount), false);
  const fields = () => { for (const [field, value] of Object.entries(set)) f.player.setAttribute(FIELDS[field].attribute, value); };
  fields();
  h.quest().setStage(f.player, stage); // who shows follows the fields
  fields(); // starting the quest clears them
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  h.tick(f);
  return f;
}

/** Everything of the quest a stale click could change, and what is said. */
const state = (f) => ({
  stage: h.stage(f),
  fields: Object.fromEntries(Object.entries(FIELDS).map(([field, { attribute }]) => [field, Number(f.player.getAttribute(attribute)) || 0])),
  thieving: f.player.getSkillManager().getExperience(h.core.Skill.THIEVING),
  floor: h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).length,
});
/** The pack without what a teleport costs. */
const pack = (f) => f.player.getInventory().getItems().filter((item) => item?.getId() > 0 && ![8008, 563, 556, 557].includes(item.getId()))
  .map((item) => `${item.getId()} x${item.getAmount()}`).sort();
const widget = (group, child) => ({ type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child, buttonNum: 1 });
let spell;
function lumbridgeSpell() {
  for (let child = 0; spell === undefined && child < 400; child++) {
    if (h.core.CacheDefinitions.getSpellName((SPELLBOOK << 16) | child, -1)?.toLowerCase() === "lumbridge teleport") spell = child;
  }
  return spell;
}
const send = async (f, packet) => { await f.connection.dispatch([packet]); f.connection.processTurnPackets(); };
const at = (f) => f.player.getLocation();
/** Ways that say nothing about the open box themselves: the click on it still comes. */
const AWAY = {
  "a move": (f) => { f.player.moveTo(new h.core.Location(...LUMBRIDGE)); },
  "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "a teleport spell": (f) => send(f, widget(SPELLBOOK, lumbridgeSpell())),
  "a tablet": (f) => send(f, { type: "inventory_action", itemId: 8008, widgetId: 3214, option: "Break",
    slot: f.player.getInventory().getItems().findIndex((item) => item?.getId() === 8008) }),
  "a forced movement": (f) => { // still on the way as the click comes
    const { ForceMovement, ForceMovementTask, Location, TaskManager } = h.core;
    TaskManager.submit(new ForceMovementTask(f.player, 6, new ForceMovement(at(f).clone(), new Location(0, -1), 0, 30, 0, 0)));
  },
};
/** Ways that end a talk by themselves, or leave it as it is: nothing more is clicked. */
const ASIDE = {
  "Escape": (f) => send(f, { type: "interface_close" }),
  "a step": (f) => send(f, { type: "move", worldX: at(f).getX(), worldY: at(f).getY() - 1, modifierFlags: 0, run: false }),
  "an emote": (f) => send(f, widget(216, 2)),
  "the run orb": (f) => send(f, widget(160, 28)),
  "a side tab": (f) => send(f, widget(548, 64)),
  "a logout": (f) => {
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    h.core.TaskManager.cancelTasks(f.player);
    h.core.World.getPlayers().remove(f.player);
    f.player.setRegistered(false);
  },
};
let CHATHEADS = {}; // without the quest's data only the test of the heads fails
try { CHATHEADS = require("../plugins/quests/data/the-feud-chatheads.json"); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }
const OTHER = "An unrelated line.";
const BOXES = {
  "a statement": (f) => f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, OTHER))),
  "a lone message box": (f) => h.core.StatementDialogue.send(f.player, OTHER),
  "a menu": (f) => h.PM.createApi("TheFeudOtherBox").sendMultiChatboxPrompt(f.player, OTHER, ...["Yes.", "No."].flatMap((option) => [option, () => { f.answered = (f.answered ?? 0) + 1; }])),
  "an item box": (f) => h.core.ItemStatementDialogue.send(f.player, BEER, OTHER),
  "a lone line of the player's": (f) => PlayerDialogue.send(f.player, OTHER, 588),
  "a lone line of an NPC's": (f) => new NpcDialogue(0, MORRISANE, OTHER).send(f.player),
};
const box = (f) => [f.player.getPacketSender().getChatboxGroupId(), f.player.getPacketSender().getChatboxOwner()];
/** Windows over the box, by the calls that open them. */
const MAIN_MODAL = (161 << 16) | 16, CHAT_MODAL = (162 << 16) | 568, CREATION_MENU = 270;
const prompt = (set, ask) => (f) => { f.player[set]({ execute() { assert.fail("answered"); } }); f.player.getPacketSender()[ask](OTHER); };
const WINDOWS = {
  "the bank": (f) => { f.player.getBank(0).open(); },
  "a main modal": (f) => { f.player.getPacketSender().sendSubInterface(MAIN_MODAL, 331, 0); },
  "a creation menu": (f) => { f.player.getPacketSender().sendCreationMenu(new h.core.CreationMenu("Other", [BEER], { execute() { assert.fail("answered"); } })); },
  "an amount prompt": prompt("setEnteredAmountAction", "sendEnterAmountPrompt"),
  "a name prompt": prompt("setEnteredSyntaxAction", "sendEnterInputPrompt"),
};
/** What is open besides the talk's own box: every modal by where it is, and what the prompts wait to do. */
const windows = (f) => ({
  modals: [...f.player.getPacketSender().subInterfaceTargets].filter(([, { type }]) => type === 0 || type === 3).map(([group, { targetUid }]) => `${group} on ${targetUid}`).sort(),
  prompts: [f.player.getEnteredAmountAction() ?? null, f.player.getEnteredSyntaxAction() ?? null],
});
/** What `windows` has once `how` has been opened by itself. */
const WINDOW_OF = { "a main modal": `331 on ${MAIN_MODAL}`, "a creation menu": `${CREATION_MENU} on ${CHAT_MODAL}`, "the bank": `12 on ${MAIN_MODAL}` };
const BANK_SIDE = `15 on ${(161 << 16) | 74}`;
/** Opens `how`; gives the check that it is open, and nothing else but `under`. */
function openWindow(f, how, under = []) {
  WINDOWS[how](f);
  const { prompts } = windows(f);
  const modals = [...(WINDOW_OF[how] ? [WINDOW_OF[how]] : []), ...(how === "the bank" ? [BANK_SIDE] : []), ...under].sort();
  assert.equal(prompts.filter(Boolean).length, WINDOW_OF[how] ? 0 : 1, `${how}: opened`);
  return (where) => {
    assert.deepEqual(windows(f).modals, modals, `${where}: the window stays`);
    assert.ok(windows(f).prompts.every((action, n) => action === prompts[n]), `${where}: the prompt stays`);
  };
}

/** A click on the box or menu of `group`: Continue, or an option. */
const press = (f, group, option = 1) => f.connection.dispatch([group === 219
  ? { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: option }
  : { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : group === 229 ? 4 : 0), childIndex: -1 }]);

async function begin(t, talk) {
  const f = actor(t, { ...talk, items: [...(talk.items ?? []), ...(talk.use && talk.use !== COINS ? [talk.use] : [])] });
  if (talk.wield) wear(f, "WEAPON_SLOT", talk.wield);
  if (talk.loc) {
    await (talk.use ? useOnLoc(f, talk.use, ...talk.loc) : clickLoc(f, ...talk.loc));
    for (let i = 0; i < 8 && !h.shown(f); i++) h.tick(f);
    assert.ok(h.shown(f), "the talk begins");
    return f;
  }
  const npc = h.spawn(f, talk.npc, [TOWN[0] + 1, TOWN[1], 0]);
  if (talk.beside) h.spawn(f, talk.beside, [TOWN[0] + 2, TOWN[1], 0]);
  if (talk.use) {
    const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === talk.use);
    await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: talk.use, slot, widgetId: 149 << 16 });
    for (let i = 0; i < 8 && !h.shown(f); i++) h.tick(f);
  } else await h.talk(f, npc, talk.option ?? 1);
  assert.ok(h.shown(f), "the talk begins");
  return f;
}
async function answer(f, option) {
  const line = h.shown(f);
  if (line?.who === "menu") return option ? h.choose(f, option) : undefined;
  if (line) return h.continueLine(f);
  h.tick(f);
}
/** Plays `path` (an option for each menu, null for a line). */
async function replay(t, talk, path) {
  const f = await begin(t, talk);
  for (const option of path) await answer(f, option);
  for (let i = 0; i < 4 && !h.shown(f); i++) h.tick(f);
  return f;
}

/** Each line's recorded head beside the one sent for it (the-feud-chatheads.json): lines checked, over all the talks. */
const checkedHeads = new Set();
function watchHeads(f) {
  const heads = {}, sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation) => { heads[uid >> 16] = animation; return animate(uid, animation); };
  return (line) => {
    const player = line.who === "PLAYER", names = Object.keys(CHATHEADS).filter((name) => (player ? /^player( to |$)/.test(name) : name === line.who));
    const known = names.map((name) => CHATHEADS[name][line.text]).filter((head) => head !== undefined);
    if (!known.length) return;
    assert.ok(known.includes(heads[player ? 217 : 231]), `${line.who}: ${line.text}: ${heads[player ? 217 : 231]}, recorded ${known}`);
    checkedHeads.add(`${line.who}: ${line.text}`);
  };
}

/** Every line and option of a talk once, by its words: the paths to them. */
async function paths(talk) {
  const seen = new Set(), found = [], open = [[]];
  while (open.length) {
    const path = open.pop();
    await each(async (t) => {
      const f = await replay(t, talk, path), check = watchHeads(f);
      for (let at = [...path]; at.length < 90;) {
        const line = h.shown(f);
        if (!line) return;
        if (at.length > path.length && line.who !== "menu") check(line);
        if (line.who === "menu") {
          for (const option of line.text.split("|")) {
            const key = `${line.text}>${option}`;
            if (seen.has(key)) continue;
            seen.add(key);
            found.push({ path: [...at], option, text: `"${option}"` });
            open.push([...at, option]);
          }
          return;
        }
        const key = `${line.who}: ${line.text}`;
        if (!seen.has(key)) {
          seen.add(key);
          found.push({ path: [...at], option: null, text: line.text });
        }
        await answer(f);
        for (let i = 0; i < 4 && !h.shown(f); i++) h.tick(f);
        at.push(null);
      }
    });
  }
  return found;
}

/** Every way at every point takes some twenty minutes: here each point gets a move and one of the others in turn. FEUD_EXITS=all has them all. */
const ALL = process.env.FEUD_EXITS === "all";
const WAYS = [...Object.entries(AWAY).map(([how, leave]) => ({ how, leave, click: true })),
  ...Object.entries(ASIDE).map(([how, leave]) => ({ how, leave })), ...Object.entries(BOXES).map(([how, leave]) => ({ how, leave, over: true })),
  ...Object.entries(BOXES).map(([how, leave]) => ({ how: `${how}, continued at once,`, leave, over: true, atOnce: true })),
  ...Object.keys(WINDOWS).flatMap((how) => [{ how, window: true }, { how: `${how}, the talk clicked at once,`, window: how, atOnce: true }])];
/** A line too long for one chatbox: every way for each of its two. */
const LONG = /^No, now hang on|^your own nephew/;
const waysAt = (index, text) => (ALL || LONG.test(text) ? WAYS : [WAYS[0], WAYS[1 + (index % (WAYS.length - 1))]]);
let turn = 0;

for (const [name, talk] of Object.entries(TALKS)) {
  test(`${name}: left at any line or menu, it goes on to nothing`, async () => {
    const points = await paths(talk);
    assert.ok(points.length > 0, "the walk found the talk");
    for (const { path, option, text } of points) {
      for (const { how, leave, click, over, atOnce, window } of waysAt(turn++, text)) {
        await each(async (t) => {
          const f = await replay(t, talk, path);
          const where = `${how} at ${text}`;
          const [was, carried, said] = [state(f), pack(f), f.said.length];
          const [group] = box(f), chosen = option === null ? 1 : h.shown(f).text.split("|").indexOf(option) + 1;
          if (window) {
            const stays = openWindow(f, window === true ? how : window);
            if (!atOnce) h.tick(f);
            await press(f, group, chosen);
            h.ticks(f, 12);
            stays(where);
            assert.deepEqual([state(f), pack(f), f.said.slice(said)], [was, carried, []], where);
            return;
          }
          await leave(f);
          const other = over ? box(f) : null;
          if (atOnce) { // the old box's click, and the click on the new one that the talk under it would take for its own
            await press(f, group, chosen);
            const itsOwn = other[0] === group; // a click on the new one then
            if (!itsOwn || (group === 219 && chosen > 2)) await press(f, other[0]); // it has two options
            f.connection.processTurnPackets();
            if (/^a menu/.test(how)) assert.deepEqual([f.answered, box(f)[0]], [1, -1], `${where}: the other menu is answered`);
            else if (!/^a statement/.test(how)) assert.deepEqual(box(f), other, `${where}: the other box stays`);
          }
          if (click && h.shown(f)) await answer(f, option);
          h.ticks(f, 3);
          if (over && !atOnce) {
            assert.deepEqual(box(f), other, `${where}: the other box stays`);
            await press(f, other[0]);
            h.tick(f);
            if (how === "a menu") assert.equal(f.answered, 1, `${where}: the other menu is answered`);
          }
          h.ticks(f, 9);
          const dead = how === "a death"; // it leaves the pack on the floor
          assert.deepEqual({ ...state(f), floor: dead ? was.floor : state(f).floor }, was, where);
          if (!dead) assert.deepEqual(pack(f), carried, where);
          assert.deepEqual(f.said.slice(said).filter((line) => line.who !== "DeathLine" && line.text !== OTHER && !line.title?.includes(OTHER)), [], where);
          if ((click && !dead) || atOnce) assert.equal(f.player.getInterfaceId(), -1, where);
        });
      }
    }
  });
}

test("a window over the urchin's pause: he says no more, and it stays", async () => {
  const talk = TALKS["the urchin once more"];
  for (const how of Object.keys(WINDOWS)) for (const on of [0, 1]) await each(async (t) => {
    const f = await begin(t, talk);
    for (let i = 0; i < 20 && h.shown(f); i++) await answer(f, h.shown(f).who === "menu" ? h.shown(f).text.split("|")[0] : undefined);
    assert.equal(f.said.at(-1).text, "Okay, let's do it again.");
    h.ticks(f, on);
    assert.equal(h.shown(f), null, "in the pause");
    const said = f.said.length, stays = openWindow(f, how);
    h.ticks(f, 8);
    stays(`${how} on tick ${on}`);
    assert.equal(f.said.length, said, how);
  });
  await each(async (t) => { // and without one he goes on
    const f = await begin(t, talk);
    for (let i = 0; i < 20 && h.shown(f); i++) await answer(f);
    for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
    assert.ok(h.shown(f), "goes on");
  });
});

test("the recorded chat heads went out with the talks above", () => {
  assert.ok(checkedHeads.size >= 200, String(checkedHeads.size));
});

/**
 * The acts of some ticks: how each starts, how long until it is over, and what the control run changes. `ends`: the ways aside
 * that end it, beside a logout; under every other it goes on to its end (a held player can't step). `boxes`: another box or
 * window ends it, too.
 */
const clickLoc = (f, id, x, y) => h.dispatch(f, { type: "object_option", id, x, y, clickType: 1 });
const useOnLoc = (f, itemId, id, x, y) => h.dispatch(f, { type: "item_on_object", itemId, objectId: id, x, y, widgetId: 149 << 16,
  slot: f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId) });
const until = (f, done, most = 25) => { for (let i = 0; i < most && !done(); i++) h.tick(f); };
const ACTS = {
  "hiding behind the cactus": { ticks: 1, boxes: true, ends: ["a step"], stage: 13, at: [3364, 2966, 0], async start(f) {
    wear(f, "HANDS_SLOT", GLOVES);
    wear(f, "HEAD_SLOT", DISGUISE);
    await clickLoc(f, 6277, 3363, 2967);
    until(f, () => f.player.getMovementQueue().size() === 0, 6);
  }, done: (f) => h.stage(f) === 14 },
  "the safe opening": { ticks: 9, ends: ["a step", "Escape"], stage: 14, set: { mayorsDoor: 1 }, at: [3374, 2975, 1], async start(f) {
    await clickLoc(f, 6276, 3374, 2974);
    until(f, () => h.shown(f));
    await h.continueLine(f);
    until(f, () => f.player.getInterfaceId() === 330);
    for (const digit of [1, 1, 2, 3, 5, 8]) { await send(f, widget(330, digit + 2)); if (digit !== 8) h.ticks(f, 3); }
  }, done: (f) => f.player.getInventory().getAmount(JEWELS) === 1 },
  "a pocket picked": { ticks: 3, stage: 6, start: (f) => clickNpc(f, VILLAGER, 3), done: (f) => h.stage(f) === 7 },
  "a villager knocked out": { ticks: 1, stage: 10, at: FIELD, start: (f) => knockOut(f), done: (f) => h.stage(f) === 11 },
  "the pocket of one knocked out": { ticks: 3, stage: 10, at: FIELD, async start(f) {
    const villager = await knockOut(f);
    until(f, () => h.stage(f) === 11, 4);
    await f.connection.dispatch([{ type: "npc_option", index: villager.getIndex(), clickType: 3 }]);
    h.tick(f);
  }, done: (f) => h.stage(f) === 12 },
  "the keys in the villa's door": { ticks: 1, boxes: true, ends: ["a step"], stage: 14, items: [4589], at: [3369, 2970, 0], async start(f) {
    await useOnLoc(f, 4589, 6240, 3370, 2970);
    until(f, () => state(f).fields.mayorsDoor === 1, 4);
    assert.deepEqual([state(f).fields.mayorsDoor, at(f).getX()], [1, 3370], "unlocked, and still outside");
  }, done: (f) => state(f).fields.mayorsDoor === 1 && at(f).getX() >= 3371 && at(f).getX() <= 3373 && at(f).getY() === 2970 },
  "a pocket caught": { ticks: 5, stage: 7, start: (f) => clickNpc(f, VILLAGER, 3), done: (f) => f.player.getTimers().has(h.core.TimerKey.STUN) },
  "charming a snake": { ticks: 13, boxes: true, ends: ["a step"], stage: 17, at: FIELD, items: [CHARM, BASKET], async start(f) {
    h.tick(f);
    const snake = h.spawn(f, SNAKE, [FIELD[0] + 1, FIELD[1], 0]);
    await h.dispatch(f, { type: "item_on_npc", targetIndex: snake.getIndex(), itemId: CHARM, widgetId: 149 << 16,
      slot: f.player.getInventory().getItems().findIndex((item) => item?.getId() === CHARM) });
    until(f, () => f.animations.some(({ id }) => id === 1878));
  }, done: (f) => f.player.getInventory().getAmount(BASKET_FULL) === 1 },
  "a snake that won't be charmed": { ticks: 3, boxes: true, ends: ["a step"], dice: 0.9999, stage: 17, at: [FIELD[0] - 1, FIELD[1], 0], items: [CHARM, BASKET], async start(f) {
    const snake = h.spawn(f, SNAKE, FIELD);
    await h.dispatch(f, { type: "item_on_npc", targetIndex: snake.getIndex(), itemId: CHARM, widgetId: 149 << 16,
      slot: f.player.getInventory().getItems().findIndex((item) => item?.getId() === CHARM) });
    assert.equal(snake.getMovementQueue().isMovementBlocked(), true, "held still");
  }, done: (f) => f.said.some(({ text }) => text === "Your snake charming skills are insufficient to pacify the creature.") },
};
async function knockOut(f) {
  wear(f, "WEAPON_SLOT", BLACKJACK);
  const villager = h.spawn(f, VILLAGER, [FIELD[0] + 1, FIELD[1], 0]);
  await f.connection.dispatch([{ type: "npc_option", index: villager.getIndex(), clickType: 5 }]);
  h.tick(f);
  assert.ok(f.animations.some(({ id }) => id === 401), "swung");
  return villager;
}
async function clickNpc(f, id, clickType) {
  const npc = h.spawn(f, id, [TOWN[0] + 1, TOWN[1], 0]);
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType }]);
  h.ticks(f, 1);
}
const started = (t, act, first) => lucky(async () => {
  if (act.dice) rigged = () => act.dice;
  const f = actor(t, act);
  await first?.(f);
  await act.start(f);
  return f;
});
const held = (f) => f.player.getMovementQueue().isMovementBlocked();

for (const [name, act] of Object.entries(ACTS)) {
  test(`${name}: broken off on any tick, nothing comes of it`, async () => {
    for (const [how, first] of [["on the spot"], ...Object.entries(BOXES)]) await each(async (t) => {
      const f = await started(t, act, first);
      const from = f.tick;
      until(f, () => act.done(f), act.ticks + 4);
      if (!first) assert.equal(f.tick - from, act.ticks, "and when it should");
      assert.ok(act.done(f), `played ${how}${first ? " open before it" : ""}, it ends as it should`);
    });
    for (const [how, aside] of Object.entries(ASIDE)) {
      for (let on = 0; on < act.ticks; on++) await each(async (t) => {
        const f = await started(t, act);
        h.ticks(f, on);
        const where = `${how} on tick ${on}`;
        assert.equal(act.done(f), false, `${where}: not over yet`);
        const was = state(f), carried = pack(f), ends = how === "a logout" || Boolean(act.ends?.includes(how));
        const step = [at(f).getX(), at(f).getY() - 1];
        await aside(f);
        h.ticks(f, act.ticks + 6);
        assert.equal(act.done(f), !ends, `${where}: ${ends ? "it ends" : "it goes on"}`);
        if (ends) assert.deepEqual([state(f), pack(f)], [was, carried], where);
        if (name === "a snake that won't be charmed" && how === "a step") assert.deepEqual([at(f).getX(), at(f).getY()], step, `${where}: where they walked`);
        assert.equal(held(f), false, `${where}: free to walk`);
      });
    }
    for (const [how, leave] of [...Object.entries(AWAY), ...(act.boxes ? [...Object.entries(BOXES), ...Object.entries(WINDOWS)] : [])]) {
      for (let on = 0; on < act.ticks; on++) {
        await each(async (t) => {
          const f = await started(t, act);
          h.ticks(f, on);
          const where = `${how} on tick ${on}`;
          assert.equal(act.done(f), false, `${where}: not over yet`);
          const was = state(f), carried = pack(f);
          const stays = how in WINDOWS ? openWindow(f, how) : null;
          if (!stays) await leave(f);
          const other = how in BOXES ? box(f) : null;
          h.ticks(f, act.ticks + 6);
          // A held player, and one with a window open, can't teleport: the act goes on.
          if (/teleport|tablet/.test(how) && at(f).isWithinDistance(new h.core.Location(...act.at ?? TOWN), 5)) return void assert.equal(act.done(f), true, where);
          assert.equal(act.done(f), false, where);
          const dead = how === "a death";
          assert.deepEqual({ ...state(f), floor: dead ? was.floor : state(f).floor }, was, where);
          if (!dead) assert.deepEqual(pack(f), carried, where);
          if (stays) stays(where);
          else if (other) assert.deepEqual(box(f), other, `${where}: the other box stays`);
          else if (!dead) assert.equal(f.player.getInterfaceId(), -1, where);
          if (!dead) assert.equal(held(f), false, `${where}: free to walk`);
        });
      }
    }
  });
}

test("moved away over an unconscious villager: not held again a tick later", async () => {
  await each(async (t) => {
    const f = await started(t, ACTS["the pocket of one knocked out"]);
    h.tick(f);
    f.player.moveTo(new h.core.Location(...LUMBRIDGE));
    h.ticks(f, 1);
    assert.equal(held(f), false);
  });
});

test("a second pocket off the same unconscious villager: the refusal is for whoever is still there", async () => {
  for (const leave of [null, AWAY["a move"], AWAY["a forced movement"], AWAY["a death"]]) await each(async (t) => {
    const act = ACTS["the pocket of one knocked out"];
    const f = await started(t, act);
    until(f, () => act.done(f), 6);
    const villager = f.npcs.at(-1);
    await f.connection.dispatch([{ type: "npc_option", index: villager.getIndex(), clickType: 3 }]);
    f.connection.processTurnPackets();
    h.core.TaskManager.processWalkTo(f.player.getIndex());
    await leave?.(f);
    h.ticks(f, 3);
    assert.equal(f.messages.filter(({ text }) => text === "You fail to pick the villager's pocket.").length, leave ? 0 : 1);
  });
});

test("a pocket judged as it is picked: a boost that has run out, a last slot filled", async () => {
  const pocket = ACTS["a pocket picked"], coins = (f) => f.player.getInventory().getAmount(COINS);
  const { THIEVING } = h.core.Skill;
  await each(async (t) => { // base 29, boosted to 30: the potions' own minute ends it
    const f = actor(t, { ...pocket, thieving: 29 });
    f.player.getSkillManager().setCurrentLevel(THIEVING, 30, false);
    const had = [coins(f), state(f).thieving];
    await pocket.start(f);
    f.player.setAttribute("potions:drain-timer", 25);
    require("../plugins/items/Potions.plugin.js")._test.sendBoostDrainTimer({ player: f.player });
    assert.equal(f.player.getSkillManager().getCurrentLevel(THIEVING), 29, "run out");
    h.ticks(f, 6);
    assert.deepEqual([h.stage(f), coins(f), state(f).thieving], [6, ...had]);
  });
  await each(async (t) => {
    const f = actor(t, pocket), inventory = f.player.getInventory();
    inventory.deleteNumber(COINS, 5000);
    while (inventory.getFreeSlots() > 1) inventory.adds(1511, 1);
    await pocket.start(f);
    inventory.adds(1511, 1);
    const had = state(f).thieving, animations = f.animations.length;
    h.ticks(f, 6);
    assert.deepEqual([h.stage(f), coins(f), state(f).thieving, f.animations.slice(animations).some(({ id }) => id === 881)], [6, 0, had, false]);
  });
});

test("a knock-out needs 30 Thieving as it is now", async () => {
  await each(async (t) => {
    const f = actor(t, { stage: 10, at: FIELD });
    f.player.getSkillManager().setCurrentLevel(h.core.Skill.THIEVING, 29, false);
    wear(f, "WEAPON_SLOT", BLACKJACK);
    await lucky(async () => {
      await f.connection.dispatch([{ type: "npc_option", index: h.spawn(f, VILLAGER, [FIELD[0] + 1, FIELD[1], 0]).getIndex(), clickType: 5 }]);
      h.ticks(f, 3);
    });
    assert.deepEqual([h.stage(f), f.messages.at(-1).text], [10, "You need a Thieving level of at least 30 to do this."]);
  });
});

/** The safe under a window that doesn't take its place. */
const under = (how) => (WINDOW_OF[how]?.endsWith(`on ${MAIN_MODAL}`) ? [] : [`330 on ${MAIN_MODAL}`]);

test("a seventh turn of the dial under any other box or window: it stays, and the dial starts again", async () => {
  for (const [how, open] of Object.entries({ ...BOXES, ...WINDOWS })) await each(async (t) => {
    const act = ACTS["the safe opening"], f = actor(t, act);
    await clickLoc(f, 6276, 3374, 2974);
    until(f, () => h.shown(f));
    await h.continueLine(f);
    until(f, () => f.player.getInterfaceId() === 330);
    for (const digit of [1, 1, 2, 3, 5, 7]) { await send(f, widget(330, digit + 2)); h.ticks(f, 3); }
    const stays = how in WINDOWS ? openWindow(f, how, under(how)) : await open(f);
    const other = box(f);
    // The bank takes the safe's place: nothing of the safe is there to click.
    await send(f, widget(330, 3));
    h.ticks(f, 2);
    if (how in WINDOWS) stays(how);
    else assert.deepEqual([box(f), f.player.getInterfaceId()], [other, 330], how);
    assert.equal(f.said.some(({ text }) => text.startsWith("A rather loud clank")), false, how);
    assert.equal(f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === VARBIT.SAFE_DIGIT).at(-1).args[1], 0, how);
  });
});

test("the champion dead: his words are for whoever stands there, with no other box up", async () => {
  const words = "I have defeated your champion, now get out of town.";
  for (const [how, leave] of [["there", null], ["a forced movement", AWAY["a forced movement"]], ...Object.entries({ ...BOXES, ...WINDOWS })]) await each(async (t) => {
    const f = actor(t, { stage: 25, set: { talkVillager: 1, banditBoss: 1 } });
    await h.talk(f, h.spawn(f, BOSS, [TOWN[0] + 1, TOWN[1], 0]));
    const champion = [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === CHAMPION);
    assert.ok(champion, "sent");
    const stays = how in WINDOWS ? openWindow(f, how) : await leave?.(f);
    const other = box(f);
    h.PM.emitNpcDeath({ npc: champion, npcId: CHAMPION, killer: f.player, player: f.player });
    h.tick(f);
    assert.equal(h.stage(f), 26, how);
    assert.equal(f.said.some(({ text }) => text === words), !leave, how);
    if (how in BOXES) assert.deepEqual(box(f), other, how);
    if (how in WINDOWS) stays(how);
  });
});

test("the Tough Guy dead: the operator's words are for whoever has no other box or window up", async () => {
  for (const [how, leave] of [["there", null], ...Object.entries({ ...BOXES, ...WINDOWS })]) await each(async (t) => {
    const f = actor(t, { stage: 24 });
    await h.talk(f, h.spawn(f, LEADER, [TOWN[0] + 1, TOWN[1], 0]));
    for (let i = 0; i < 40 && h.shown(f); i++) await h.continueLine(f);
    const toughGuy = [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === TOUGH_GUY);
    assert.ok(toughGuy, "sent");
    h.PM.emitNpcDeath({ npc: toughGuy, npcId: TOUGH_GUY, killer: f.player, player: f.player });
    assert.equal(h.stage(f), 25, how);
    const stays = how in WINDOWS ? openWindow(f, how) : await leave?.(f);
    const other = box(f);
    h.ticks(f, 15);
    assert.equal(f.said.some(({ text }) => text.startsWith("No doubt I haven't seen")), !leave, how);
    if (how in BOXES) assert.deepEqual(box(f), other, how);
    if (how in WINDOWS) stays(how);
  });
});

/** These go on under another box or window, or, the safe, stay shut: it must stay as it was opened. */
for (const [name, act] of Object.entries(ACTS).filter(([, { boxes }]) => !boxes)) {
  test(`${name}: another box or window opened on any tick stays`, async () => {
    for (const how of Object.keys(WINDOWS)) for (let on = 0; on < act.ticks; on++) await each(async (t) => {
      const f = await started(t, act), safe = name === "the safe opening";
      h.ticks(f, on);
      assert.equal(act.done(f), false, `${how} on tick ${on}: not over yet`);
      const stays = openWindow(f, how, safe ? under(how) : []);
      h.ticks(f, act.ticks + 6);
      stays(`${how} on tick ${on}`);
      if (safe) assert.deepEqual([act.done(f), h.stage(f)], [false, 14], `${how} on tick ${on}: no jewels`);
    });
    for (const [how, open] of Object.entries(BOXES)) {
      for (let on = 0; on < act.ticks; on++) {
        await each(async (t) => {
          const f = await started(t, act);
          h.ticks(f, on);
          assert.equal(act.done(f), false, `${how} on tick ${on}: not over yet`);
          await open(f);
          const other = box(f);
          h.ticks(f, act.ticks + 6);
          assert.deepEqual(box(f), other, `${how} on tick ${on}`);
          if (name !== "the safe opening") return;
          assert.deepEqual([act.done(f), f.player.getInterfaceId()], [false, 330], "the safe stays shut");
        });
        if (name === "the safe opening" && on < 5) await each(async (t) => {
          const f = await started(t, act);
          h.ticks(f, on);
          await open(f);
          h.ticks(f, 6 - on); // up as the safe would open, gone before it would be emptied
          await h.continueLine(f);
          h.ticks(f, act.ticks + 6);
          assert.equal(act.done(f), false, `${how} on tick ${on}, closed again`);
        });
      }
    }
  });
}

test("the beer poisoned and its player gone: the poison is a vial all the same, and nothing is said", async () => {
  const drop = (f) => send(f, { type: "inventory_action", itemId: POISON, widgetId: 3214, option: "Drop",
    slot: f.player.getInventory().getItems().findIndex((item) => item?.getId() === POISON) });
  const ways = { "a move": AWAY["a move"], "a teleport spell": AWAY["a teleport spell"], "a forced movement": AWAY["a forced movement"], "a logout": ASIDE["a logout"], "the poison dropped": drop };
  for (const [how, leave] of Object.entries(ways)) for (let on = 0; on < 4; on++) {
    await each(async (t) => {
      const f = actor(t, { stage: 22, at: [3355, 2957, 0], items: [POISON] });
      await useOnLoc(f, POISON, 6246, 3356, 2957);
      until(f, () => h.stage(f) === 23, 6);
      h.ticks(f, on);
      await leave(f);
      if (how === "a logout") assert.equal(f.player.getInventory().getAmount(229), 1, `${how} on tick ${on}: before the save`);
      h.ticks(f, 8);
      assert.deepEqual([h.stage(f), f.player.getInventory().getAmount(POISON), f.player.getInventory().getAmount(229), state(f).floor], [23, 0, 1, 0], `${how} on tick ${on}`);
      if (how !== "the poison dropped") assert.equal(f.messages.some(({ text }) => text === "You poison the drink."), false, how);
    });
  }
});
