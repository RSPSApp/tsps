// Run after `yarn build`: node --test tests/regicide-stale-talks.test.cjs
// Regicide's talks belong to where they were begun. Each is left at its steps, by each way out, and then answered: nothing
// more of it may happen. Ours: no public recording shows a player leaving any of them. Real packets, plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const { CreationMenu } = require("../dist/game/model/menu/CreationMenu");

const BITS = "quest.regicide.varp329";
const NPC = { KOFTIK: 3413, CHEMIST: 1146, HINING: 3437, LATHAS: 9228, IORWERTH: 638, TRACKER: 889, LAZY_GUARD: 1114, ARIANWYN: 3432 };
const ITEM = { IORWERTHS_MESSAGE: 3207, PENDANT: 3208, BOOK: 3230, RABBIT: 3228, COINS: 995, DAGGER: 1205, LAW: 563, AIR: 556, FIRE: 554, TABLET: 8007 };
const AT = { lathas: [2579, 3292, 1], koftik: [2012, 4713, 1], iorwerth: [2205, 3252, 0], tracker: [2242, 3150, 0],
  chemist: [2934, 3207, 0], catapult: [2183, 3188, 0], road: [2600, 3297, 0], hining: [2186, 3150, 0] };
const LUMBRIDGE = [3222, 3218, 0];
const LETTER = 463, BANK = 12, SCROLL = 153, MAKE_MENU = 270, FRIENDS_SETUP = 94, MAIN_TARGET = (161 << 16) | 16;
const OTHER = "Another matter.";
let core;

before(async () => {
  h.key = "regicide";
  await h.setup([...Object.values(AT), LUMBRIDGE, [3213, 3424]].map(([x, y]) => [x, y]));
  core = h.core;
});
after(() => h.teardown());

const PLAN = "I assume you have a plan?";
/** name -> where, at what stage and with what it is held, and the picks its menus are answered with. */
const TALKS = {
  "Lathas's start": { at: "lathas", npc: NPC.LATHAS, stage: 1, picks: [PLAN, "Yes."] },
  "Koftik's food": { at: "koftik", npc: NPC.KOFTIK, stage: 2, picks: ["Yes please."] },
  "Iorwerth's first talk": { at: "iorwerth", npc: NPC.IORWERTH, stage: 3 },
  "the tracker's refusal": { at: "tracker", npc: NPC.TRACKER, stage: 4 },
  "Iorwerth's pendant": { at: "iorwerth", npc: NPC.IORWERTH, stage: 5 },
  "the tracker and the pendant": { at: "tracker", npc: NPC.TRACKER, stage: 5, items: [ITEM.PENDANT] },
  "the tracker's tip": { at: "tracker", npc: NPC.TRACKER, stage: 7 },
  "Iorwerth's book": { at: "iorwerth", npc: NPC.IORWERTH, stage: 10 },
  "Iorwerth's lost book": { at: "iorwerth", npc: NPC.IORWERTH, stage: 11 },
  "Iorwerth's ingredients": { at: "iorwerth", npc: NPC.IORWERTH, stage: 11, bits: 1 << 4, items: [ITEM.BOOK], pick: /^I need / },
  "the Chemist": { at: "chemist", npc: NPC.CHEMIST, stage: 11, pick: /./ },
  "the guard's rabbit": { at: "catapult", npc: NPC.LAZY_GUARD, stage: 11, items: [ITEM.RABBIT] },
  "Iorwerth's scroll": { at: "iorwerth", npc: NPC.IORWERTH, stage: 12 },
  "Iorwerth's lost scroll": { at: "iorwerth", npc: NPC.IORWERTH, stage: 13 },
  Arianwyn: { at: "road", stage: 13, items: [ITEM.IORWERTHS_MESSAGE] },
  "Lathas's reward": { at: "lathas", npc: NPC.LATHAS, stage: 14, items: [ITEM.IORWERTHS_MESSAGE] },
  "General Hining": { at: "hining", npc: NPC.HINING, stage: 9 },
};

async function open(t, spec) {
  const [x, y, z] = AT[spec.at];
  const f = h.actor(t, { stage: spec.stage, at: [x + (spec.npc ? 1 : 3), y, z], items: spec.items ?? [], done: ["underground_pass"], attributes: { [BITS]: spec.bits ?? 0 } });
  for (const skill of ["AGILITY", "CRAFTING", "HITPOINTS", "MAGIC"]) {
    f.player.getSkillManager().setMaxLevels(core.Skill[skill], 60);
    f.player.getSkillManager().setCurrentLevel(core.Skill[skill], 60, false);
  }
  for (const [id, amount] of [[ITEM.LAW, 1], [ITEM.AIR, 3], [ITEM.FIRE, 1], [ITEM.TABLET, 1]]) f.player.getInventory().add(new core.Item(id, amount), false);
  if (spec.npc) {
    f.npc = h.spawn(f, spec.npc, AT[spec.at]);
    await h.talk(f, f.npc);
  } else {
    h.tick(f);
    await h.dispatch(f, { type: "move", worldX: x - 25, worldY: y, modifierFlags: 0, run: false });
    for (let i = 0; i < 14 && !h.shown(f); i++) h.tick(f);
  }
  return f;
}

const reading = (f) => f.player.getInterfaceId() === LETTER;
const ready = (f) => Boolean(h.shown(f)) || reading(f);
const CARRIED = new Set([ITEM.LAW, ITEM.AIR, ITEM.FIRE, ITEM.TABLET]);
const pack = (f) => f.player.getInventory().getItems().filter((item) => item?.getId() > 0 && !CARRIED.has(item.getId())).map((item) => `${item.getId()}x${item.getAmount()}`).join();
const state = (f) => JSON.stringify({ stage: h.stage(f), bits: Number(f.player.getAttribute(BITS)) || 0, pack: pack(f) });

/** Continues the line, closes the letter or answers the menu that is up. */
async function answer(f, spec, used) {
  const line = h.shown(f);
  if (!line) return f.connection.dispatch([{ type: "interface_close" }]).then(() => h.tick(f));
  if (line.who !== "menu") return h.continueLine(f);
  const options = line.text.split("|");
  const pick = spec.pick ? options.find((option) => spec.pick.test(option)) : (spec.picks ?? []).slice(used.at++).find((option) => options.includes(option));
  assert.ok(pick, `no answer to ${line.text}`);
  return h.choose(f, pick);
}
/** Plays `steps` answers of the talk; returns each state it had with the box that was up. */
async function advance(f, spec, steps) {
  const used = { at: 0 }, states = [];
  let picked = 0;
  for (let idle = 0; states.length < steps && idle < 6;) {
    if (!ready(f)) { idle++; h.tick(f); continue; }
    idle = 0;
    states.push(state(f));
    if (h.shown(f)?.who === "menu") picked++;
    if (reading(f)) f.letters = (f.letters ?? 0) + 1;
    await answer(f, spec, used);
  }
  return { states, used, picked };
}

const move = (f, tile) => f.player.moveTo(new core.Location(...tile));
const press = (f, widgetId, slot = -1) => f.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, slot, buttonNum: 1 }]);
/** The ways out of a talk. `covers`: the player stays, and what has opened over the talk stays too. */
const EXITS = {
  "moved far": (f) => move(f, LUMBRIDGE),
  "moved a tile": (f) => { const at = f.player.getLocation(); move(f, [at.getX() + 1, at.getY(), at.getZ()]); },
  "moved with the NPC gone": (f) => { if (f.npc) core.World.getNpcs().remove(f.npc); move(f, LUMBRIDGE); },
  "a forced move": (f) => core.TaskManager.submit(new core.ForceMovementTask(f.player, 5,
    new core.ForceMovement(f.player.getLocation().clone(), new core.Location(2, 0, 0), 0, 150, 0, -1))),
  "a teleport spell": (f) => press(f, core.CacheDefinitions.getSpellByName("Varrock Teleport").widgetId),
  "a teleport tablet": (f) => f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: f.player.getInventory().getSlotForItemId(ITEM.TABLET), itemId: ITEM.TABLET, option: "Break" }]),
  "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
};
const sender = (f) => f.player.getPacketSender();
const removals = (f) => f.calls.filter(({ name }) => name === "sendInterfaceRemoval").length;
/** What other features open over a talk, by their own calls, and whether it is still up as they left it. */
const COVERS = {
  "another box": [(f) => f.player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, OTHER))),
    (f) => h.shown(f)?.text === OTHER],
  "a lone box": [(f) => core.StatementDialogue.send(f.player, OTHER), (f) => sender(f).getChatboxGroupId() === 229],
  "the bank": [(f) => f.player.getBank(0).open(), (f) => f.player.getInterfaceId() === BANK && sender(f).isSubInterfaceOpen(BANK)],
  "a main modal": [(f) => sender(f).sendSubInterface(MAIN_TARGET, FRIENDS_SETUP, 0), (f) => sender(f).getSubInterfaceAt(MAIN_TARGET)?.groupId === FRIENDS_SETUP],
  "a make menu": [(f) => sender(f).sendCreationMenu(new CreationMenu("What would you like to make?", [ITEM.BOOK], { execute() {} })),
    (f) => f.player.getCreationMenu() != null && sender(f).isSubInterfaceOpen(MAKE_MENU)
      && f.calls.filter(({ name, args }) => name === "sendSubInterface" && args[1] === MAKE_MENU).length === 1],
  "an amount prompt": [(f, execute = () => {}) => { f.player.setEnteredAmountAction({ execute }); sender(f).sendEnterAmountPrompt("How many?"); },
    (f) => f.player.getEnteredAmountAction() != null],
  "a text prompt": [(f, execute = () => {}) => { f.player.setEnteredSyntaxAction({ execute }); sender(f).sendEnterInputPrompt("Whose?"); },
    (f) => f.player.getEnteredSyntaxAction() != null],
};

for (const [name, reply, expected] of [
  ["an amount prompt", { type: "dialogue_amount", amount: 7 }, 7],
  ["a text prompt", { type: "dialogue_input", value: "Alice" }, "Alice"],
]) {
  test(`Lathas's reward: answering ${name} before the next tick ends the old talk`, async (t) => {
    const f = await open(t, TALKS["Lathas's reward"]);
    const first = h.shown(f), had = state(f), box = sender(f).getChatboxGroupId();
    assert.ok(first);
    const [cover, armed] = COVERS[name], answers = [];
    cover(f, (value) => answers.push(value));
    assert.ok(armed(f));
    await f.connection.dispatch([reply]);
    f.connection.processTurnPackets();
    assert.deepEqual(answers, [expected]);
    assert.equal(armed(f), false);

    await h.dispatch(f, { type: "dialogue_continue", widgetId: (box << 16) | 5, childIndex: -1 });
    assert.equal(h.shown(f), null);
    assert.equal(state(f), had);
    await h.talk(f, f.npc);
    assert.deepEqual(h.shown(f), first);
  });
}

/** Steps worth leaving at: the first, the last, and each whose state differs from the one before or after it. */
const telling = (states, end) => states.map((had, step) => step).filter((step) => step === 0 || step === states.length - 1
  || states[step] !== (states[step + 1] ?? end) || states[step] !== states[step - 1]);

for (const [name, spec] of Object.entries(TALKS)) {
  test(`${name}: answered after leaving, nothing more of it happens`, async (t) => {
    const whole = await open(t, spec);
    const { states, picked } = await advance(whole, spec, spec.pick ? 12 : 60);
    assert.ok(states.length > 1, `it plays (${states.length} steps)`);
    // A menu picked closes every interface itself, whoever's it is (MultiChatboxPrompt), and so does the completion scroll.
    if (!spec.pick) assert.equal(removals(whole), picked + (spec.stage === 14 ? 1 : 0) + (whole.letters ?? 0), "nothing but its own box is closed");
    const faults = [];
    const leaveAt = async (step, how, leave, stays, later) => {
      const f = await open(t, spec);
      const { used } = await advance(f, spec, step);
      if (!ready(f)) return;
      const had = state(f), shown = h.shown(f)?.text;
      const box = sender(f).getChatboxGroupId();
      await leave(f);
      if (/box$/.test(how)) {
        // The Continue is that box's own: it closes it, and nothing of the talk comes after.
        h.ticks(f, 2);
        if (!stays(f)) faults.push(`${how} at ${step}: it is gone`);
        await h.continueLine(f);
        stays = undefined;
        if (sender(f).getChatboxGroupId() >= 0) faults.push(`${how} at ${step}: still up`);
      } else if (later) {
        h.ticks(f, 2);
        if (box >= 0) await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (box << 16) | 5, childIndex: -1 }]);
        // Answered in the tick the player left in, before anything else looks at them.
      } else if (shown && h.shown(f)?.text === shown) await answer(f, spec, used);
      const window = reading(f);
      if (window) await f.connection.dispatch([{ type: "interface_close" }]);
      h.ticks(f, 6);
      const now = state(f);
      if (how === "a death" ? JSON.parse(now).stage !== JSON.parse(had).stage || JSON.parse(now).bits !== JSON.parse(had).bits : now !== had) faults.push(`${how} at ${step}: ${had} -> ${now}`);
      if (stays ? !stays(f) : h.shown(f)) faults.push(`${how} at ${step}: ${stays ? "what covered it is gone" : `still says ${h.shown(f).text}`}`);
    };
    for (const step of telling(states, state(whole))) {
      for (const [how, leave] of Object.entries(EXITS)) await leaveAt(step, how, leave);
      // The king's last line closed where the player stands completes the quest, as walking off does (regicide-talk).
      if (spec.stage === 14 && step === states.length - 1) continue;
      for (const [how, [cover, stays]] of Object.entries(COVERS)) for (const later of [false, true]) {
        if (later && /box$/.test(how)) continue;
        await leaveAt(step, how, cover, stays, later);
      }
    }
    assert.deepEqual(faults, []);
  });
}

test("a walk off the chat ends it as before", async (t) => {
  const f = await open(t, TALKS["Iorwerth's pendant"]);
  const at = f.player.getLocation();
  await h.dispatch(f, { type: "move", worldX: at.getX() + 1, worldY: at.getY(), modifierFlags: 0, run: false });
  h.ticks(f, 4);
  assert.equal(h.shown(f), null);
  assert.equal(pack(f), "");
});

/** What a player may do in a talk where they stand, and a logout. */
const STAYS = {
  "Escape": (f) => f.connection.dispatch([{ type: "interface_close" }]),
  "the run orb": (f) => f.connection.dispatch([{ type: "varp_transmit", varpId: 173, value: 1 }]),
  "an emote": (f) => f.connection.dispatch([{ type: "emote", index: 0, loop: false }]),
  "a side tab": (f) => press(f, (161 << 16) | 59),
  "a one-tile walk": (f) => { const at = f.player.getLocation(); return f.connection.dispatch([{ type: "move", worldX: at.getX() + 1, worldY: at.getY(), modifierFlags: 0, run: false }]); },
  "a logout": (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }),
};
for (const [name, spec] of Object.entries(TALKS)) {
  test(`${name}: closed on the spot or logged out of at any line, it gives nothing it had not given`, async (t) => {
    const whole = await open(t, spec);
    const { states } = await advance(whole, spec, spec.pick ? 12 : 60);
    for (const step of telling(states, state(whole))) for (const [how, act] of Object.entries(STAYS)) {
      const f = await open(t, spec);
      await advance(f, spec, step);
      if (!ready(f)) continue;
      const had = state(f), box = sender(f).getChatboxGroupId(), shown = h.shown(f)?.text, letter = reading(f), what = `${how} at ${step}`;
      await act(f);
      const still = shown !== undefined && h.shown(f)?.text === shown;
      if (how !== "a logout") h.ticks(f, 4);
      // The king's last line closed where the player stands completes the quest (regicide-talk).
      if (spec.stage === 14 && step === states.length - 1) {
        if (how !== "a side tab") assert.equal(h.stage(f), 15, `${what}: completes`);
        continue;
      }
      if (how === "a logout") { assert.equal(state(f), had, what); continue; }
      if (!letter && how !== "a side tab") {
        assert.equal(still && h.shown(f)?.text === shown, false, `${what}: closed`);
        // The Continue that was on its way.
        if (box >= 0) await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (box << 16) | 5, childIndex: -1 }]);
        h.ticks(f, 4);
      }
      assert.equal(state(f), had, what);
    }
  });
}
