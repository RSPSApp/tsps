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

/** Every line and option of a talk once, by its words: the paths to them. */
async function paths(talk) {
  const seen = new Set(), found = [], open = [[]];
  while (open.length) {
    const path = open.pop();
    await each(async (t) => {
      const f = await replay(t, talk, path);
      for (let at = [...path]; at.length < 90;) {
        const line = h.shown(f);
        if (!line) return;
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

const clickLoc = (f, id, x, y) => h.dispatch(f, { type: "object_option", id, x, y, clickType: 1 });
const useOnLoc = (f, itemId, id, x, y) => h.dispatch(f, { type: "item_on_object", itemId, objectId: id, x, y, widgetId: 149 << 16,
  slot: f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId) });
const until = (f, done, most = 25) => { for (let i = 0; i < most && !done(); i++) h.tick(f); };
