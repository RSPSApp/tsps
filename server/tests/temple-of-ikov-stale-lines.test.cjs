// Run after `yarn build`: node --test tests/temple-of-ikov-stale-lines.test.cjs
//
// Every talk, menu and box of Temple of Ikov, left at every line: moved far away, teleporting or dead, and then the line
// continued or the option picked. Nothing may follow. A step, a run, Escape, the run orb, an emote, a side tab and a
// logout close the chat, and a continue after them does nothing either. Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { PluginManager } = require("../dist/plugins/PluginManager");

const [INN_LUCIEN, HOUSE_LUCIEN, WINELDA, GUARDIAN, FIRE_WARRIOR] = [13645, 13644, 3447, 3446, 3448];
const LUMBRIDGE = [3222, 3222, 0], RUN_VARP = 173, SIDE = "quest.temple_of_ikov.side";
const [GUARDIANS_SIDE, LUCIENS_SIDE] = [{ [SIDE]: 1 }, { [SIDE]: 2 }];
const AT = { [INN_LUCIEN]: [2574, 3322, 0], [HOUSE_LUCIEN]: [3122, 3484, 0], [WINELDA]: [2655, 9876, 0], [GUARDIAN]: [2638, 9899, 0], [FIRE_WARRIOR]: [2646, 9866, 0] };
let core, I;

before(async () => {
  h.key = "temple_of_ikov";
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
  await h.setup([...Object.values(AT), LUMBRIDGE, [2671, 9804]], { definitions: true });
  ({ core } = h);
  I = core.ItemIdentifiers;
});
after(h.teardown);

/** One actor's scope: out of the world again before the next one comes. */
async function each(play) {
  const hooks = [];
  try { return await play({ after: (hook) => hooks.push(hook) }); } finally {
    for (const hook of hooks.reverse()) hook();
    core.World.getNpcs().releaseHeldSlots();
  }
}

const amount = (f, id) => f.player.getInventory().getAmount(id);
const tile = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const fought = (f) => f.npc.getCombat().getTarget() === f.player;
const onGround = (f) => core.ItemOnGroundManager.ownedBy(f.player.getUsername()).map((item) => item.getItem().getId());

const start = (picks) => [INN_LUCIEN, { stage: 0 }, picks, (f) => h.stage(f) === 10 && amount(f, I.PENDANT_OF_LUCIEN) === 1];
const intro = (picks) => [WINELDA, { stage: 40 }, picks, (f) => h.stage(f) === 50];
const hostile = (picks, setup = { stage: 60 }) => [GUARDIAN, setup, picks, fought];
const SEEK = "I seek the Staff of Armadyl.", REWARD = "Lucien will give me a grand reward for it!", BATH = "You're right, it's time for my yearly bath.";
const KINDS = "What are your kind and what are you doing here?", FOOL = "Out of my way fool!";
/** Talk -> [whom, how the player comes, the picks, what it leads to when nobody leaves]. */
const TALKS = {
  "the start, for his reason": start(["Why can't you get it yourself?", "Yes."]),
  "the start, for the reward": start(["What's the reward?!", "Yes."]),
  "the start, refused": [INN_LUCIEN, { stage: 0 }, ["Why can't you get it yourself?", "No."], (f) => h.stage(f) === 0],
  "the start, too dangerous": [INN_LUCIEN, { stage: 0 }, ["Oh no! Sounds far too dangerous!"], (f) => h.stage(f) === 0],
  "Lucien again at the inn": [INN_LUCIEN, { stage: 10, items: ["PENDANT_OF_LUCIEN"] }, [], (f) => h.stage(f) === 10],
  "the pendant lost, at the inn": [INN_LUCIEN, { stage: 10 }, [], (f) => amount(f, I.PENDANT_OF_LUCIEN) === 1],
  "the pendant lost, at his house": [HOUSE_LUCIEN, { stage: 20 }, [], (f) => amount(f, I.PENDANT_OF_LUCIEN) === 1],
  "Lucien without the staff": [HOUSE_LUCIEN, { stage: 60, items: ["PENDANT_OF_LUCIEN"] }, [], (f) => h.stage(f) === 60],
  "Lucien and the staff": [HOUSE_LUCIEN, { stage: 60, items: ["PENDANT_OF_LUCIEN", "STAFF_OF_ARMADYL"], attributes: LUCIENS_SIDE }, ["Yes! Here it is."],
    (f) => h.stage(f) === 80 && amount(f, I.STAFF_OF_ARMADYL) === 0],
  "Lucien, to be killed": [HOUSE_LUCIEN, { stage: 70, attributes: GUARDIANS_SIDE }, [], (f) => h.stage(f) === 70],
  "after the quest, Lucien's pendant": [HOUSE_LUCIEN, { stage: 80, attributes: LUCIENS_SIDE }, [], (f) => amount(f, I.PENDANT_OF_LUCIEN) === 1],
  "Winelda's introduction, mocked": intro(["Yes we do!"]),
  "Winelda's introduction": intro(["Yes I do!"]),
  "Winelda's introduction, not bothered": intro(["Nah, not bothered!"]),
  "Winelda without roots": [WINELDA, { stage: 50 }, [], (f) => h.stage(f) === 50],
  "Winelda with some roots": [WINELDA, { stage: 50, items: ["LIMPWURT_ROOT"] }, [], (f) => amount(f, I.LIMPWURT_ROOT) === 1],
  "Winelda with the roots": [WINELDA, { stage: 50, items: Array(20).fill("LIMPWURT_ROOT") }, [], (f) => h.stage(f) === 60 && amount(f, I.LIMPWURT_ROOT) === 0],
  "Winelda again": [WINELDA, { stage: 60 }, [], (f) => tile(f)[0] === 2664],
  "a Guardian, helped": [GUARDIAN, { stage: 60 }, [SEEK, REWARD, BATH, "Ok! I'll help!"], (f) => h.stage(f) === 70 && amount(f, I.ARMADYL_PENDANT) === 1],
  "a Guardian, given time": [GUARDIAN, { stage: 60 }, [SEEK, REWARD, BATH, "I need time to think."], (f) => h.stage(f) === 60],
  "a Guardian, betrayed": hostile([SEEK, REWARD, BATH, "No! I shall not turn against my employer!"]),
  "a Guardian, called names": hostile([SEEK, REWARD, "How dare you call me a fool!"]),
  "a Guardian, left in a hurry": hostile([SEEK, REWARD, "I just thought of something I must do!"]),
  "a Guardian, robbed": hostile([SEEK, "Give it to me!"]),
  "a Guardian and a collector": hostile([SEEK, "I collect rare and powerful artefacts."]),
  "a Guardian, threatened": hostile([FOOL, "Then you must die!"]),
  "a Guardian, asked why": [GUARDIAN, { stage: 60 }, [FOOL, "Why not?!"], (f) => !fought(f)],
  "a Guardian, left in peace": [GUARDIAN, { stage: 60 }, [FOOL, "You're right, I will go now."], (f) => !fought(f)],
  "a Guardian on Armadyl": [GUARDIAN, { stage: 60 }, [KINDS, "What is the Armadyl?", "Ah ok, thanks."], (f) => !fought(f)],
  "a Guardian on the Mahjarrat": hostile([KINDS, "Who are the Mahjarrat?", "Did you say Lucien?", "How dare you call me a fool!"]),
  "a Guardian and Lucien's pendant": hostile([], { stage: 60, worn: "PENDANT_OF_LUCIEN" }),
  "a Guardian and the staff": [GUARDIAN, { stage: 60, items: ["STAFF_OF_ARMADYL"], attributes: LUCIENS_SIDE }, [], (f) => !fought(f)],
  "a Guardian, still helped": [GUARDIAN, { stage: 70, items: ["ARMADYL_PENDANT"], attributes: GUARDIANS_SIDE }, [], (f) => amount(f, I.ARMADYL_PENDANT) === 1],
  "a Guardian, their pendant lost": [GUARDIAN, { stage: 70, attributes: GUARDIANS_SIDE }, [], (f) => amount(f, I.ARMADYL_PENDANT) === 1],
  "after the quest, the Guardians' pendant": [GUARDIAN, { stage: 80, attributes: GUARDIANS_SIDE }, ["Can I have another pendant?"], (f) => amount(f, I.ARMADYL_PENDANT) === 1],
  "after the quest, a Guardian and Lucien's friend": hostile([], { stage: 80, attributes: LUCIENS_SIDE }),
  "the Fire Warrior, challenged": [FIRE_WARRIOR, { stage: 30 }, ["A mighty hero!"], fought],
  "the Fire Warrior and a pilgrim": [FIRE_WARRIOR, { stage: 30 }, ["A humble pilgrim."], (f) => !fought(f)],
  "the lever on its bracket": [null, { stage: 10, items: ["LEVER"], at: [2671, 9805, 0], open: async (f) => {
    await f.connection.dispatch([{ type: "item_on_object", widgetId: core.Inventory.INTERFACE_ID, objectId: 86, x: 2671, y: 9804,
      itemId: I.LEVER, slot: f.player.getInventory().getSlotForItemId(I.LEVER) }]);
    for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
  } }, [], (f) => amount(f, I.LEVER) === 0 && core.ObjectManager.objectsAt(new core.Location(2671, 9804, 0)).some((object) => object.getOwner() === f.player)],
};

const teleport = (type) => (f) => core.TeleportHandler.teleport(f.player, new core.Location(...LUMBRIDGE), core.TeleportType[type], false);
const packet = (make) => async (f) => { await f.connection.dispatch([make(f)]); f.connection.processTurnPackets(); };
const widget = (group, child, extra = {}) => ({ type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child, buttonNum: 1, ...extra });
const EXITS = {
  "a move": (f) => { f.player.moveTo(new core.Location(...LUMBRIDGE)); },
  "a move within the dungeon": (f) => { f.player.moveTo(new core.Location(2660, 9806, 0)); },
  "a teleport spell": teleport("NORMAL"),
  "a teleport tablet": teleport("TELE_TAB"),
  "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "a step": packet((f) => ({ type: "move", worldX: tile(f)[0], worldY: tile(f)[1] + 1, modifierFlags: 0, run: false })),
  "a run": packet((f) => ({ type: "move", worldX: tile(f)[0] - 2, worldY: tile(f)[1], modifierFlags: 0, run: true })),
  Escape: packet(() => ({ type: "interface_close" })),
  "the run orb": packet((f) => ({ type: "varp_transmit", varpId: RUN_VARP, value: f.player.isRunningReturn() ? 0 : 1 })),
  "an emote": packet(() => widget(216, 2, { slot: 0 })),
  "a click in a side tab": packet(() => widget(541, 9)),
  "a logout": (f) => { f.player.onLogout(); core.World.getPlayers().remove(f.player); f.gone = true; },
};

/** The exits with a landing or a respawn to wait for. */
const FAR = new Set(["a teleport spell", "a teleport tablet", "a death"]);

async function open(t, whom, { stage, items = [], attributes = {}, worn, at, open: opens, full = 0 }) {
  const f = h.actor(t, { stage, at: at ?? [AT[whom][0], AT[whom][1] + 1, 0], done: [], items: items.map((name) => I[name]),
    attributes: { "account:onboarded": true, ...attributes } }); // no first talk with Death
  if (worn) f.player.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(I[worn], 1));
  for (let i = 0; i < full; i++) f.player.getInventory().add(new core.Item(I.BUCKET, 1), false);
  h.ticks(f, 2);
  await meet(f, whom, opens);
  return f;
}
async function meet(f, whom, opens) {
  if (whom === null) await opens(f);
  else {
    f.npc = h.spawn(f, whom, AT[whom]);
    if (whom === FIRE_WARRIOR) f.npc.setOwner(f.player);
    await h.talk(f, f.npc);
  }
}

/** Continues the line on screen or picks the menu's next option; false when there is nothing left to do. */
async function goOn(f, picks) {
  for (let i = 0; i < 4 && !h.shown(f); i++) h.tick(f);
  const line = h.shown(f);
  if (!line || (line.who === "menu" && !picks.length)) return false;
  await (line.who === "menu" ? h.choose(f, picks.shift()) : h.continueLine(f));
  return true;
}

const saved = (f) => ({
  stage: h.stage(f), side: f.player.getAttribute(SIDE), points: f.player.getAttribute(h.QuestRuntime.QUEST_POINTS_ATTRIBUTE) ?? 0,
  lucien: f.player.getPacketSender().getVarbit(10753), xp: f.player.getSkillManager().getExperience(core.Skill.RANGED),
});
const pack = (f) => f.player.getInventory().getItems().map((item) => [item?.getId(), item?.getAmount()].join("x"));

/** What was left already, by speaker, stage, line, pick and exit: talks that open alike play their first lines once. */
const played = new Set();
for (const [name, [whom, setup, picks, leadsTo]] of Object.entries(TALKS)) {
  test(`${name}: left at any line, it gives, moves on and opens nothing`, async () => {
    const shown = [];
    await each(async (t) => {
      const f = await open(t, whom, setup), left = [...picks];
      for (let was = left.length; ; was = left.length) {
        for (let i = 0; i < 4 && !h.shown(f); i++) h.tick(f);
        const line = h.shown(f), pick = left[0];
        if (!await goOn(f, left)) break;
        shown.push([line.text, left.length < was ? pick : ""].join("|"));
      }
      h.ticks(f, 12);
      assert.ok(shown.length > 0 && !left.length, "it plays to its end");
      assert.ok(leadsTo(f), "left alone it does what it should");
    });
    for (let depth = 0; depth < shown.length; depth++) for (const [how, leave] of Object.entries(EXITS)) await each(async (t) => {
      const key = JSON.stringify([whom, setup.stage, setup.attributes, setup.items, shown[depth], how]);
      if (played.has(key)) return;
      played.add(key);
      const f = await open(t, whom, setup), left = [...picks];
      for (let i = 0; i < depth; i++) assert.ok(await goOn(f, left));
      for (let i = 0; i < 4 && !h.shown(f); i++) h.tick(f);
      const line = h.shown(f), what = `${how} at "${line.text}"`, group = f.player.getPacketSender().getChatboxGroupId();
      const was = saved(f), carried = pack(f), said = f.said.length, opened = [], sender = f.player.getPacketSender();
      const ground = onGround(f), openBox = sender.sendChatboxInterface.bind(sender), from = tile(f);
      await leave(f);
      sender.sendChatboxInterface = (id, ...rest) => { opened.push(id); return openBox(id, ...rest); };
      // The client's answer to what it had on screen.
      await f.connection.dispatch([line.who === "menu"
        ? { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: line.text.split("|").indexOf(left[0]) + 1 }
        : { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : group === 229 ? 4 : 0), childIndex: -1 }]);
      f.connection.processTurnPackets();
      if (how !== "a death") assert.deepEqual([pack(f), onGround(f)], [carried, ground], what);
      if (!f.gone) h.ticks(f, FAR.has(how) ? 12 : 4);
      assert.deepEqual(saved(f), was, what);
      if (how !== "a death") assert.deepEqual([pack(f), onGround(f)], [carried, ground], what);
      assert.equal(f.gone ? null : h.shown(f), null, `${what}: ${h.shown(f)?.text}`);
      assert.deepEqual(f.said.slice(said).filter(({ text }) => text !== line.text), [], what);
      assert.deepEqual(opened, [], `${what}: a box`);
      if (f.npc) assert.equal(fought(f), false, `${what}: a fight`);
      if (how.startsWith("a teleport") || how === "a move") assert.deepEqual(tile(f), LUMBRIDGE, what);
      if (["Escape", "the run orb", "an emote", "a click in a side tab"].includes(how)) assert.deepEqual(tile(f), from, what);
    });
  });
}

test("whoever is gone from the world mid-talk gives, takes and starts nothing, and the talk can be had again", async () => {
  for (const name of ["the start, for his reason", "Lucien and the staff", "Winelda's introduction", "Winelda with the roots", "a Guardian, helped",
    "a Guardian, threatened", "the Fire Warrior, challenged"]) {
    const [whom, setup, picks, leadsTo] = TALKS[name];
    for (let depth = 0, more = true; more; depth++) await each(async (t) => {
      const f = await open(t, whom, setup), left = [...picks], fresh = JSON.stringify([saved(f), pack(f)]);
      for (let i = 0; i < depth; i++) if (!await goOn(f, left)) { more = false; return; }
      for (let i = 0; i < 4 && !h.shown(f); i++) h.tick(f);
      if (!h.shown(f)) { more = false; return; }
      const what = `${name}, line ${depth}`, before = [saved(f), pack(f)];
      core.World.getNpcs().remove(f.npc);
      for (let i = 0; i < 20 && await goOn(f, left); i++);
      h.ticks(f, 4);
      assert.deepEqual([saved(f), pack(f), h.shown(f)], [...before, null], what);
      // Told once, or not at all from the last line, which nothing follows.
      assert.ok(f.messages.filter(({ text }) => text === "I can't reach that!").length <= 1, what);
      if (JSON.stringify(before) !== fresh) return; // it had given or moved on already
      core.World.getNpcs().releaseHeldSlots();
      const rest = [...picks];
      await meet(f, whom, setup.open);
      while (await goOn(f, rest));
      h.ticks(f, 12);
      assert.ok(leadsTo(f), `${what}: had again`);
    });
  }
});

/** The player logged out and in again: a new Player from what was saved. */
function relog(t, f) {
  EXITS["a logout"](f);
  f.player.setAttribute("temple-of-ikov:stage-layout", 2); // set at their first login: their stage is not one of the old numbering
  const save = PlayerSave.fromPlayer(f.player), again = h.actor(t, { at: tile(f), done: [] });
  save.applyToPlayer(again.player);
  PluginManager.emitPlayerLogin({ player: again.player, username: again.player.getUsername() });
  h.ticks(again, 2);
  return again;
}

test("logged out at any line and in again: nothing lost, nothing left open, and the talk can be had again", async () => {
  const relogged = new Set();
  let again = 0;
  for (const [name, [whom, setup, picks, leadsTo]] of Object.entries(TALKS)) for (let depth = 0, more = true; more; depth++) await each(async (t) => {
    const f = await open(t, whom, setup), left = [...picks], before = [saved(f), pack(f)];
    for (let i = 0; i < depth; i++) assert.ok(await goOn(f, left));
    for (let i = 0; i < 4 && !h.shown(f); i++) h.tick(f);
    const line = h.shown(f), what = `${name}, line ${depth}`;
    if (!line || (line.who === "menu" && !left.length)) { more = false; return; }
    const key = JSON.stringify([whom, setup.stage, setup.attributes, setup.items, line.text, left[0]]);
    if (relogged.has(key)) return;
    relogged.add(key);
    const was = [saved(f), pack(f)], back = relog(t, f);
    if (f.npc) core.World.getNpcs().remove(f.npc);
    assert.equal(h.shown(back), null, what);
    assert.deepEqual([saved(back), pack(back)], was, what);
    if (JSON.stringify(was) !== JSON.stringify(before)) return; // it has given or moved on already
    await meet(back, whom, setup.open);
    const rest = [...picks];
    while (await goOn(back, rest));
    h.ticks(back, 12);
    assert.ok(leadsTo(back), `${what}: had again`);
    again++;
  });
  assert.ok(again > 40, `${again} talks had again`);
});
