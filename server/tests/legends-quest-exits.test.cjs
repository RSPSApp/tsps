// Run after `yarn build`: node --test tests/legends-quest-exits.test.cjs
//
// Legends' Quest: every kind of chatbox it opens, and what follows one some ticks later, for a player who is taken out of
// it or has another feature's box or window over it. Real Player, PlayerSession and ClientConnection, the real plugins,
// cache and map; clicks are packets and every tick is World.process. No client ran. The fixtures set the stage, the items,
// the levels and the tile by hand. No recording has a talk of the quest cut short: what is asserted here is ours.
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { STAGE, NPC, ITEM, ATTR, LOC } = require("../plugins/quests/legendsquest/Common.LegendsQuest");
const Guild = require("../plugins/quests/legendsquest/TalkGuild.LegendsQuest");
const { PlayerDialogue } = require("../dist/game/model/dialogues/entries/impl/PlayerDialogue");
const { CreationMenu } = require("../dist/game/model/menu/CreationMenu");

const HUT = [2724, 3368, 0], HALL = [2724, 3378, 0], JUNGLE = [2790, 2925, 0], EDGE = [2790, 2940, 0];
const INSIDE = [2791, 9328, 0], SPRING = [2390, 4690, 0], AWAY = [3222, 3218, 0];
const MODAL = 153, MAIN_TARGET = (161 << 16) | 16, FRIENDS_SETUP = 94, TABLET = 8007;
let core, common;

before(async () => {
  h.key = "legends_quest";
  await h.setup([[2724, 3368], [2728, 3348], [2379, 4712], [2852, 2917], [2809, 9332], [2798, 2940], [2792, 9328], [2391, 4690], [3222, 3218]], { definitions: true });
  core = h.core;
  common = Guild.registeredCommon();
  const { guild } = common.units;
  common.units.guild = { ...guild, meetsRequirements: () => true };
});
after(() => h.teardown());

function go(f, count = 1) { for (let i = 0; i < count; i++) { f.tick++; core.World.process(); } }
const send = (f, packet) => f.connection.dispatch([packet]);
const chatbox = (f) => f.player.getPacketSender().getChatboxGroupId();
const box = (f) => h.shown(f)?.text ?? null;
const goOn = (f, group = chatbox(f)) => send(f, { type: "dialogue_continue", widgetId: (group << 16) | ({ 217: 5, 231: 5, 229: 4 }[group] ?? 0), childIndex: -1 });
const pickAt = (f, childIndex) => send(f, { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex });
const pending = (f) => h.MultiChatboxPrompt.getPending(f.player);
const removals = (f) => f.calls.filter((call) => call.name === "sendInterfaceRemoval").length;
const active = (f) => f.player.getDialogueManager().isActive() || pending(f) != null;
function until(f, done, what, limit = 25) { for (let i = 0; i < limit; i++) { if (done()) return; go(f); } assert.fail(`${what} within ${limit} ticks; up: ${box(f)}`); }

function actor(t, at) {
  const f = h.actor(t, { at, stage: 0, done: [], attributes: { "account:onboarded": true } });
  const skills = f.player.getSkillManager();
  for (const skill of Object.values(core.Skill).filter((s) => typeof s === "object" || typeof s === "number")) {
    try { skills.setMaxLevels(skill, 80, false).setCurrentLevels(skill, 80, false); } catch { /* not a skill */ }
  }
  f.player.getSession().setTurnPacketProcessor(() => {
    const { first } = f;
    f.first = null;
    first?.();
    f.connection.processTurnPackets();
  });
  f.npc = {};
  t.after(() => { for (const id of Object.values(NPC)) common.despawn(f.player, id); });
  go(f, 2);
  return f;
}

async function talk(f, id, tile) {
  const npc = f.npc[id] ??= h.spawn(f, id, tile);
  npc.getMovementQueue().setBlockMovement?.(true);
  await send(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
  until(f, () => box(f), "the first line");
}
async function useOnNpc(f, itemId, id, tile) {
  const npc = f.npc[id] ??= h.spawn(f, id, tile);
  await send(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: 149 << 16 });
  until(f, () => box(f), "the first line");
}
async function useItems(f, itemId, onItemId) {
  const inventory = f.player.getInventory();
  await send(f, { type: "inventory_use_on", slot: inventory.getSlotForItemId(itemId), itemId, target: { kind: "inventory", slot: inventory.getSlotForItemId(onItemId), itemId: onItemId } });
  until(f, () => box(f), "the box");
}
const option = (f, itemId, name) => send(f, { type: "inventory_action", itemId, slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: 149 << 16, option: name });
/** Goes on until this line, box or menu is up; menus on the way take the pick that starts so, or their first. */
async function upTo(f, text, picks = []) {
  for (let i = 0; i < 60; i++) {
    const shown = h.shown(f);
    if (shown?.text.includes(text)) return;
    if (shown?.who === "menu") {
      const options = shown.text.split("|");
      await pickAt(f, Math.max(0, options.findIndex((o) => picks.some((p) => o.startsWith(p)))) + 1);
    } else if (shown) await goOn(f);
    go(f);
  }
  assert.fail(`never "${text}"; said ${JSON.stringify(f.said.slice(-3))}`);
}

/**
 * Every kind of chatbox the quest opens: where its player stands, the stage, what they hold, how it comes up, and and
 * how many ticks after its Continue its last effect lands. `keeps`: its Continue changes nothing, being words alone.
 */
const OURS = {
  "Radimus's notes": { at: HUT, stage: 0, open: async (f) => { await talk(f, NPC.RADIMUS_HUT, HUT); await upTo(f, "Radimus Erkle gives you some notes", ["Yes"]); }, shows: "Radimus Erkle gives you some notes" },
  "the hand-in": { at: HUT, stage: STAGE.GILDED, items: [ITEM.GILDED_TOTEM, ITEM.RADIMUS_NOTES_COMPLETE], open: async (f) => { await talk(f, NPC.RADIMUS_HUT, HUT); await upTo(f, "Well, you've completed"); }, shows: "Well, you've completed" },
  "the training menu": { at: HALL, stage: STAGE.RETURNED, open: async (f) => { await talk(f, NPC.RADIMUS_GUILD, HALL); await upTo(f, "* Attack *", ["Yes"]); }, shows: "* Attack *" },
  "the last line": { at: HALL, stage: STAGE.TRAINED_4, open: (f) => talk(f, NPC.RADIMUS_GUILD, HALL), shows: "Right, that's all the training" },
  "the forester's box": { at: EDGE, stage: STAGE.MAPPED, items: [ITEM.RADIMUS_NOTES_COMPLETE], open: async (f) => { await useOnNpc(f, ITEM.RADIMUS_NOTES_COMPLETE, NPC.FORESTER_F, [2791, 2940, 0]); await upTo(f, "She takes out a strange looking object", ["Go ahead"]); }, shows: "She takes out a strange looking object" },
  "the notes' menu": { at: JUNGLE, stage: STAGE.STARTED, items: [ITEM.RADIMUS_NOTES], open: async (f) => { await option(f, ITEM.RADIMUS_NOTES, "Read"); go(f); await upTo(f, "Read Mission Briefing."); }, shows: "Read Mission Briefing.", keeps: true },
  "Echned's menu": { at: SPRING, stage: STAGE.ECHNED, open: async (f) => { await talk(f, NPC.ECHNED_ZEKIN, [2391, 4690, 0]); until(f, () => box(f), "a line"); await upTo(f, "|"); }, shows: "|", keeps: true },
  "the seeds in the bowl": { at: JUNGLE, stage: STAGE.DEMON_FIRE, items: [ITEM.YOMMI_SEEDS, ITEM.BLESSED_BOWL_PURE], open: (f) => useItems(f, ITEM.YOMMI_SEEDS, ITEM.BLESSED_BOWL_PURE), shows: "seeds", late: 2 },
  "Ungadulu's seeds": { at: INSIDE, stage: STAGE.DEMON_FIRE, open: async (f) => { await talk(f, NPC.UNGADULU, [2792, 9327, 0]); await upTo(f, "Here you are, take these", ["I need to collect"]); }, shows: "Here you are, take these" },
  "Echned's dagger": { at: SPRING, stage: STAGE.ECHNED, open: async (f) => { await talk(f, NPC.ECHNED_ZEKIN, [2391, 4690, 0]); await upTo(f, "you must use this weapon on Viyeldi", ["Who", "I'll do what I must", "Yes"]); }, shows: "you must use this weapon on Viyeldi" },
};
const inPack = (f) => f.player.getInventory().getItems().filter((item) => item && item.getId() > 0).map((item) => [item.getId(), item.getAmount()]).sort((a, b) => a[0] - b[0]);
const state = (f) => ({ stage: h.stage(f), pack: inPack(f), attack: f.player.getSkillManager().getExperience(core.Skill.ATTACK), map: f.player.getAttribute(ATTR.MAP) ?? null });

/** Puts the actor back as they came and brings the box up again. */
async function reopen(f, ours) {
  const inventory = f.player.getInventory();
  for (const [id, amount] of inPack(f)) inventory.deleteNumber(id, amount);
  h.quest().setStage(f.player, ours.stage);
  f.player.setAttribute("quest.legends_quest.schema", 1);
  for (const id of ours.items ?? []) inventory.add(new core.Item(id, id === ITEM.YOMMI_SEEDS ? 3 : 1), false);
  f.player.moveTo(new core.Location(...ours.at));
  go(f, 2);
  await ours.open(f);
  until(f, () => box(f)?.includes(ours.shows), ours.shows);
}
const answer = (f, group = chatbox(f)) => (group === 219 ? pickAt(f, 1) : goOn(f, group));

test("each of them, continued with nothing in the way, goes on", async (t) => {
  for (const [name, ours] of Object.entries(OURS)) {
    const f = actor(t, ours.at);
    await reopen(f, ours);
    const was = state(f);
    await answer(f);
    go(f, 3);
    if (ours.keeps) assert.ok(active(f), name); else assert.notDeepEqual(state(f), was, name);
  }
});

const forced = (f) => core.TaskManager.submit(new core.ForceMovementTask(f.player, 6, new core.ForceMovement(f.player.getLocation().clone(), new core.Location(0, -1, 0), 0, 170, 2, 0)));
const LEFT = {
  "shifted directly": (f) => f.player.setLocation(new core.Location(f.player.getLocation().getX() + 1, f.player.getLocation().getY(), 0)),
  "moved away": (f) => f.player.moveTo(new core.Location(...AWAY)),
  "in a teleport by spell": (f) => core.TeleportHandler.teleport(f.player, new core.Location(...AWAY), core.TeleportType.NORMAL, false),
  "in a forced move": forced,
  "dead": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
};
for (const [how, leave] of Object.entries(LEFT)) {
  test(`continued ${how}, none of them goes on, and none is left behind`, async (t) => {
    for (const [name, ours] of Object.entries(OURS)) {
      const f = actor(t, ours.at);
      await reopen(f, ours);
      const was = state(f);
      await answer(f);
      f.first = () => leave(f);
      go(f, 8);
      const now = state(f);
      if (how === "dead") { delete now.pack; delete was.pack; }
      assert.deepEqual(now, was, name);
      assert.ok(!active(f), `${name}: no talk is left`);
    }
  });
}

const PACKETS = {
  Escape: { type: "interface_close" },
  "a one-tile walk": (f) => ({ type: "move", worldX: f.player.getLocation().getX() + 1, worldY: f.player.getLocation().getY(), modifierFlags: 0, run: false }),
  // The engine closes an open chat for these two, as for the walk.
  "the run orb": { type: "varp_transmit", varpId: 173, value: 1 },
  "an emote": { type: "emote", index: 0, loop: false },
  "a teleport tablet": (f) => { f.player.getInventory().add(new core.Item(TABLET, 1), false); return { type: "inventory_action", itemId: TABLET, slot: f.player.getInventory().getSlotForItemId(TABLET), widgetId: 149 << 16, option: "Break" }; },
};
for (const [how, packet] of Object.entries(PACKETS)) {
  test(`after ${how}, the Continue of any of them does nothing more`, async (t) => {
    for (const [name, ours] of Object.entries(OURS)) {
      const f = actor(t, ours.at);
      await reopen(f, ours);
      const was = state(f), group = chatbox(f);
      await send(f, typeof packet === "function" ? packet(f) : packet);
      go(f, 1);
      await answer(f, group);
      go(f, 8);
      const now = state(f);
      now.pack = now.pack.filter(([id]) => id !== TABLET);
      assert.deepEqual(now, was, name);
      assert.ok(!active(f), `${name}: no talk is left`);
    }
  });
}

test("a side tab leaves each of them up, and its Continue still goes on", async (t) => {
  for (const [name, ours] of Object.entries(OURS)) {
    const f = actor(t, ours.at);
    await reopen(f, ours);
    const was = state(f), shown = box(f);
    await send(f, { type: "varp_transmit", varpId: 168, value: 4 });
    go(f, 2);
    assert.equal(box(f), shown, name);
    await answer(f);
    go(f, 3);
    if (!ours.keeps) assert.notDeepEqual(state(f), was, name);
  }
});

test("a logout in any of them keeps the stage and the items as they were", async (t) => {
  for (const [name, ours] of Object.entries(OURS)) {
    const f = actor(t, ours.at);
    await reopen(f, ours);
    const was = state(f);
    await answer(f);
    f.first = () => { h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }); core.World.getPlayers().remove(f.player); f.player.setRegistered?.(false); };
    go(f, 4);
    assert.deepEqual(state(f), was, name);
  }
});

/** What another feature opens over whatever is up, as they do it: a box sent on its own, and a menu. */
const OTHERS = {
  193: (f) => core.ItemStatementDialogue.send(f.player, 995, "Somebody else's box."),
  217: (f) => PlayerDialogue.send(f.player, "Somebody else's box.", 588),
  229: (f) => core.StatementDialogue.send(f.player, "Somebody else's box."),
  231: (f) => new core.NpcDialogue(0, NPC.UNGADULU, "Somebody else's box.", "Somebody", 588).send(f.player),
  219: (f) => h.PM.createApi("LegendsQuestTest").sendMultiChatboxPrompt(f.player, "Somebody else's menu", "One", () => { f.picked = (f.picked ?? 0) + 1; }, "Two", () => {}),
};
for (const [name, ours] of Object.entries(OURS)) {
  test(`${name}: any other box or menu over it is left alone and works, continued at once or later, with a main interface up too`, async (t) => {
    const f = actor(t, ours.at), sender = f.player.getPacketSender();
    for (const [group, open] of Object.entries(OTHERS)) for (const wait of [0, 2]) {
      const what = `${group} ${wait ? "continued later" : "continued in the turn it opens"}`;
      await reopen(f, ours);
      const was = state(f), from = removals(f);
      f.picked = 0;
      let said;
      const opens = () => { open(f); if (wait) sender.sendInterface(MODAL); said = f.messages.length; };
      if (wait) {
        opens();
        go(f, wait);
        assert.deepEqual([chatbox(f), removals(f)], [Number(group), from], `${what}: still up`);
      } else f.first = opens;
      await answer(f, Number(group));
      go(f, 1 + (ours.late ?? 0));
      assert.equal(chatbox(f), -1, `${what}: its own Continue closes it`);
      assert.deepEqual([state(f), f.messages.slice(said)], [was, []], `${what}: nothing of the talk goes on`);
      assert.ok(!f.player.getDialogueManager().isActive(), `${what}: no talk is left behind it`);
      // A picked menu closes every interface itself, whoever's it is (MultiChatboxPrompt).
      if (group === "219") assert.deepEqual([f.picked, removals(f) - from], [1, 1], what);
      else assert.deepEqual([removals(f) - from, f.player.getInterfaceId() === MODAL], [0, wait > 0], `${what}: the main interface stays`);
      sender.sendInterfaceRemoval();
    }
  });
}

/** The windows other features open over a chatbox, by their own calls, and whether each is still up. */
const WINDOWS = {
  "the bank": [(f) => f.player.getBank(0).open(), (f) => f.player.getInterfaceId() === 12 && f.player.getPacketSender().isSubInterfaceOpen(12)],
  "a main modal": [(f) => f.player.getPacketSender().sendSubInterface(MAIN_TARGET, FRIENDS_SETUP, 0), (f) => f.player.getPacketSender().getSubInterfaceAt(MAIN_TARGET)?.groupId === FRIENDS_SETUP],
  "a make menu": [(f) => f.player.getPacketSender().sendCreationMenu(new CreationMenu("What would you like to make?", [1985], { execute() {} })), (f) => f.player.getCreationMenu() != null && f.player.getPacketSender().isSubInterfaceOpen(270)],
  "an amount prompt": [(f) => { f.player.setEnteredAmountAction({ execute() {} }); f.player.getPacketSender().sendEnterAmountPrompt("How many?"); }, (f) => f.player.getPacketSender().hasInputPrompt()],
};
for (const [name, ours] of Object.entries(OURS)) {
  test(`${name}: a window opened over it ends it and stays open, continued at once or later`, async (t) => {
    const f = actor(t, ours.at);
    for (const [window, [open, up]] of Object.entries(WINDOWS)) for (const wait of [0, 2]) {
      const what = `${window}, ${wait ? "continued later" : "continued in the turn it opens"}`;
      await reopen(f, ours);
      const was = state(f), from = removals(f), group = chatbox(f);
      let said;
      const opens = () => { open(f); said = f.messages.length; };
      if (wait) {
        opens();
        go(f, wait);
        assert.deepEqual([up(f), active(f)], [true, false], `${what}: the talk is over`);
      } else f.first = opens;
      await answer(f, group);
      go(f, 2 + (ours.late ?? 0));
      assert.deepEqual([state(f), f.messages.slice(said)], [was, []], `${what}: nothing of the talk goes on`);
      assert.ok(!f.player.getDialogueManager().isActive(), `${what}: no talk is left behind it`);
      assert.deepEqual([up(f), removals(f) - from], [true, 0], `${what}: it stays open`);
      f.player.getPacketSender().sendInterfaceRemoval();
    }
  });
}

test("a second player's talk goes on when the first one's is cut short", async (t) => {
  const ours = OURS["the training menu"], one = actor(t, HALL), two = actor(t, HALL);
  await reopen(one, ours);
  await reopen(two, ours);
  const was = state(two).attack;
  one.player.moveTo(new core.Location(...AWAY));
  go(one, 2);
  assert.ok(!active(one));
  await pickAt(two, 1);
  go(two);
  assert.deepEqual([h.stage(one), h.stage(two), state(two).attack - was], [STAGE.RETURNED, STAGE.TRAINED_1, 30000]);
});

for (const place of ["bank", "ground", "grave", "office", "pack", "weapon"]) {
  test("Echned gives no replacement for a dark dagger in the " + place, async (t) => {
    const f = actor(t, SPRING), player = f.player, id = ITEM.DARK_DAGGER;
    const item = new core.Item(id, 1);
    const stored = () => {
      const query = { player, grave: null, office: [] };
      h.PM.emitCustomEvent("gravestones:state", query);
      return query;
    };
    if (place === "bank") player.getBank(0).adds(id, 1);
    else if (place === "weapon") player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, item);
    else if (place === "ground") core.ItemOnGroundManager.registerLocation(player, item, player.getLocation().clone(), null);
    else player.getInventory().add(item, false);
    if (place === "grave" || place === "office") {
      const WHIP = 4151;
      for (let i = 0; i < 3; i++) player.getInventory().add(new core.Item(WHIP, 1), false);
      h.PM.emitCustomEvent("gravestones:met-death", { player });
      LEFT.dead(f);
      go(f, 12);
      assert.ok(stored().grave?.items.some((i) => i.id === id));
      if (place === "office") {
        player.getAttribute("gravestones:grave").duration = 1;
        until(f, () => !stored().grave, "grave expiry", 120);
        assert.ok(stored().office.some((i) => i.id === id));
      }
      player.moveTo(new core.Location(...SPRING));
      go(f, 3);
    }
    h.quest().setStage(player, STAGE.DAGGER);
    if (place === "pack" || place === "weapon") {
      await talk(f, NPC.ECHNED_ZEKIN, [2391, 4690, 0]);
      await upTo(f, "Why do you return");
    } else {
      await OURS["Echned's dagger"].open(f);
      await goOn(f);
      go(f, 3);
    }
    assert.equal(player.getInventory().getAmount(id), place === "pack" ? 1 : 0);
  });
}

test("Viyeldi Attack changes only the equipped dagger and stops its messages on interruption", async (t) => {
  const slot = core.Equipment.WEAPON_SLOT;
  for (const exit of ["stay", "bank", "move", "swap", "unarmed"]) {
    const f = actor(t, [2378, 4712, 0]), eq = f.player.getEquipment();
    h.quest().setStage(f.player, STAGE.DAGGER);
    f.player.getInventory().adds(ITEM.DARK_DAGGER, 1);
    f.player.getInventory().adds(ITEM.DARK_DAGGER, 1);
    if (exit !== "unarmed") eq.setItem(slot, new core.Item(ITEM.DARK_DAGGER, 1));
    const npc = common.spawn(f.player, NPC.VIYELDI, [2379, 4712, 0]);
    await send(f, { type: "npc_option", index: npc.getIndex(), clickType: 2 });
    go(f);
    const start = f.tick;
    assert.equal(f.player.getInventory().getAmount(ITEM.DARK_DAGGER), 2);
    if (exit === "unarmed") {
      assert.match(box(f), /already deceased/);
      assert.equal(common.attr(f.player, ATTR.VIYELDI), 0);
      continue;
    }
    assert.equal(eq.getItems()[slot].getId(), ITEM.GLOWING_DAGGER);
    assert.equal(common.attr(f.player, ATTR.VIYELDI), 1);
    assert.equal(common.findSpawn(f.player, NPC.VIYELDI), npc);
    if (exit === "stay") await send(f, { type: "npc_option", index: npc.getIndex(), clickType: 2 });
    if (exit === "bank") f.player.getBank(0).open();
    if (exit === "move") LEFT["shifted directly"](f);
    if (exit === "swap") eq.setItem(slot, new core.Item(ITEM.DARK_DAGGER, 1));
    go(f, 13);
    // e3c9417b t1174-1188 and fa746e61 t6852-6866: deletion with the crumple.
    if (exit === "stay") assert.equal(common.findSpawn(f.player, NPC.VIYELDI), npc);
    go(f);
    assert.equal(common.findSpawn(f.player, NPC.VIYELDI), null, exit);
    assert.deepEqual(f.messages.filter((m) => /Viyeldi/.test(m.text)).map((m) => m.tick - start),
      exit === "stay" ? [0, 2, 11, 14] : [0], exit);
  }
});

test("Radimus Talk-to completes only on his open last line and preserves a window opened after dispatch", async (t) => {
  for (const openLine of [false, true]) for (const [name, [open, up]] of Object.entries(WINDOWS)) {
    const f = actor(t, HALL);
    if (openLine) await reopen(f, OURS["the last line"]);
    else {
      h.quest().setStage(f.player, STAGE.TRAINED_4);
      f.player.setAttribute("quest.legends_quest.schema", 1);
      f.npc[NPC.RADIMUS_GUILD] = h.spawn(f, NPC.RADIMUS_GUILD, HALL);
    }
    const click = () => send(f, { type: "npc_option", index: f.npc[NPC.RADIMUS_GUILD].getIndex(), clickType: 1 });
    await click();
    f.first = () => open(f);
    go(f, 6);
    assert.deepEqual([h.stage(f), up(f)], [STAGE.TRAINED_4, true], name);
    f.player.getPacketSender().sendInterfaceRemoval();
    await click();
    go(f, 3);
    assert.equal(h.stage(f), STAGE.TRAINED_4);
    assert.match(box(f), /^Right, that's all the training/);
    await click();
    go(f, 2);
    assert.equal(h.stage(f), STAGE.COMPLETE);
    assert.equal(f.calls.filter((c) => c.name === "sendString" && c.args[0] === "You have completed the Legends' Quest!").length, 1);
  }
});

test("a displaced player's Talk-to on the last line gives no completion", async (t) => {
  for (const leave of Object.values(LEFT)) {
    const f = actor(t, HALL);
    await reopen(f, OURS["the last line"]);
    await send(f, { type: "npc_option", index: f.npc[NPC.RADIMUS_GUILD].getIndex(), clickType: 1 });
    f.first = () => leave(f);
    go(f, 6);
    assert.equal(h.stage(f), STAGE.TRAINED_4);
  }
});

const LATER = {
  "the pole": { at: [2851, 2917, 0], stage: STAGE.DEMON_FINAL, items: [ITEM.YOMMI_TOTEM], open: async (f) => {
    await send(f, { type: "item_on_object", objectId: LOC.TOTEM_POLE, x: 2852, y: 2917, itemId: ITEM.YOMMI_TOTEM,
      slot: f.player.getInventory().getSlotForItemId(ITEM.YOMMI_TOTEM), widgetId: core.Inventory.INTERFACE_ID });
  }, shows: "" },
  "the shoots in the bowl": { ...OURS["the seeds in the bowl"] },
  "the next training": { at: HALL, stage: STAGE.RETURNED, open: async (f) => { await OURS["the training menu"].open(f); await pickAt(f, 1); go(f); }, shows: "The training increases your Attack" },
  "the map's section": { at: JUNGLE, stage: STAGE.STARTED, items: [ITEM.RADIMUS_NOTES, ITEM.PAPYRUS, ITEM.CHARCOAL], open: async (f) => { await option(f, ITEM.RADIMUS_NOTES, "Complete"); go(f); }, shows: "You prepare" },
};
test("mapping checks Crafting again after the potion boost drains", async (t) => {
  t.mock.method(Math, "random", () => 0.9);
  const map = LATER["the map's section"], f = actor(t, map.at);
  const skills = f.player.getSkillManager(), skill = core.Skill.CRAFTING;
  skills.setMaxLevels(skill, 49, false).setCurrentLevels(skill, 50, false);
  await reopen(f, map);
  const was = state(f);
  await goOn(f);
  go(f);
  assert.equal(skills.getCurrentLevel(skill), 50);
  f.player.setAttribute("potions:drain-timer", 25);
  require("../plugins/items/Potions.plugin")._test.sendBoostDrainTimer({ player: f.player });
  assert.equal(skills.getCurrentLevel(skill), 49);
  go(f, 2);
  assert.deepEqual(state(f), was);
  assert.match(box(f), /Crafting level of at least 50/);
  await goOn(f);
  go(f);
  assert.ok(!active(f) && !common.isBusy(f.player));
  skills.setCurrentLevels(skill, 50, false);
  await map.open(f);
  await goOn(f);
  go(f, 3);
  assert.equal(common.attr(f.player, ATTR.MAP), 1);
  assert.equal(f.player.getInventory().getAmount(ITEM.PAPYRUS), 0);
});

for (const input of ["Escape", "the run orb", "an emote", "a side tab"]) {
  test("Gujuo's blessing during meditation: " + input, async (t) => {
    const f = actor(t, JUNGLE);
    h.quest().setStage(f.player, STAGE.VESSEL);
    f.player.setAttribute("quest.legends_quest.schema", 1);
    f.player.getInventory().adds(ITEM.GOLD_BOWL, 1);
    const meditate = async () => {
      await talk(f, NPC.GUJUO, [2791, 2925, 0]);
      await upTo(f, "Very well, Bwana", ["Yes please"]);
      await goOn(f);
      go(f);
      assert.match(f.messages.at(-1).text, /deep meditation/);
    };
    await meditate();
    const was = state(f);
    await send(f, PACKETS[input] ?? { type: "varp_transmit", varpId: 168, value: 4 });
    go(f, 20);
    if (input !== "a side tab") {
      assert.ok(!active(f));
      assert.equal(box(f), null);
      assert.ok(!f.said.some((line) => line.text.includes("deep trance")));
      assert.deepEqual(state(f), was);
      await meditate();
      go(f, 20);
    }
    assert.match(box(f), /deep trance/);
    await goOn(f);
    go(f);
    assert.equal(f.player.getInventory().getAmount(ITEM.BLESSED_BOWL), 1);
  });
}

for (const [name, ours] of Object.entries(LATER)) {
  test(name + " leaves a replacement chat alone", async (t) => {
    for (const [group, open] of Object.entries(OTHERS)) {
      const f = actor(t, ours.at);
      await reopen(f, ours);
      await goOn(f);
      go(f);
      const was = state(f);
      open(f);
      go(f, 6);
      assert.deepEqual([state(f), chatbox(f)], [was, Number(group)]);
    }
  });
  test(`${name}, a tick after its box: nothing comes for a player taken away, dead, off the tile or in a window by then`, async (t) => {
    t.mock.method(Math, "random", () => 0.9);
    const gone = { ...LEFT, "a tile off": (f) => f.player.setLocation(new core.Location(ours.at[0] + 1, ours.at[1], 0)), "in the bank": (f) => f.player.getBank(0).open() };
    for (const [how, leave] of Object.entries(gone)) {
      const f = actor(t, ours.at);
      await reopen(f, ours);
      await goOn(f);
      go(f);
      const was = state(f);
      leave(f);
      go(f, 8);
      const now = state(f);
      if (how === "dead") { delete now.pack; delete was.pack; }
      assert.deepEqual(now, was, how);
      assert.ok(!active(f), `${how}: no box comes up`);
      if (how === "in the bank") assert.ok(WINDOWS["the bank"][1](f), "the bank stays");
    }
  });
}

for (const gate of [true, false]) {
  test((gate ? "locked gate" : "forester") + " leaves a replacement box or menu alone", async (t) => {
    for (const group of [null, 219, 231]) {
      const f = actor(t, gate ? [2809, 9332, 0] : EDGE);
      h.quest().setStage(f.player, STAGE.BULLROARER);
      if (gate) {
        const id = LOC.LOCK_GATE_R;
        const clickType = core.ObjectDefinition.forId(id).getInteractions().indexOf("Open") + 1;
        await send(f, { type: "object_option", id, x: 2809, y: 9332, clickType });
        until(f, () => f.animations.some((a) => a.id === 810), "push");
      } else {
        h.spawn(f, NPC.FORESTER_F, [2791, 2940, 0]);
        f.player.getInventory().add(new core.Item(ITEM.BULLROARER, 1), false);
        await option(f, ITEM.BULLROARER, "Swing");
        go(f, 2);
      }
      assert.equal(chatbox(f), -1);
      if (group) OTHERS[group](f);
      go(f, 4);
      assert.equal(chatbox(f), group ?? (gate ? 229 : 231));
      if (group === 231) assert.ok(!active(f));
    }
  });
}

test("Ungadulu possessed: a player gone before the drain's hit is not hit, and has their levels back (t3373-3378 without an exit)", async (t) => {
  for (const [how, leave] of Object.entries({
    stays: () => {}, ...LEFT, ...OTHERS, ...Object.fromEntries(Object.entries(WINDOWS).map(([k, [open]]) => [k, open])),
    logout: (f) => { h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }); f.player.setRegistered(false); },
    ...Object.fromEntries(Object.entries(PACKETS).map(([k, p]) => [k, (f) => send(f, typeof p === "function" ? p(f) : p)])),
  })) {
    const f = actor(t, INSIDE), hits = [], queue = f.player.getCombat().getHitQueue(), pend = queue.addPendingDamage.bind(queue);
    await reopen(f, { at: INSIDE, stage: STAGE.SACRED_WATER, open: (a) => talk(a, NPC.UNGADULU, [2792, 9327, 0]), shows: "" });
    queue.addPendingDamage = (list, ...rest) => { hits.push(...list); return pend(list, ...rest); };
    const level = () => f.player.getSkillManager().getCurrentLevel(core.Skill.ATTACK);
    const full = level();
    for (let i = 0; i < 40 && level() === full; i++) { if (box(f)) await goOn(f); go(f); }
    assert.equal(level(), full - 1, "the drain");
    if (how === "logout") {
      const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
      const save = PlayerSave.fromPlayer(f.player);
      assert.equal(level(), full - 1);
      await leave(f);
      const back = actor(t, INSIDE);
      save.applyToPlayer(back.player);
      h.PM.emitPlayerLogin({ player: back.player, username: back.player.getUsername(), isNewAccount: false });
      assert.equal(back.player.getSkillManager().getCurrentLevel(core.Skill.ATTACK), full);
    } else await leave(f);
    go(f, 2);
    assert.deepEqual([hits.length, level()], [how === "stays" ? 1 : 0, full], how);
  }
});

test("the hand-in's fade is lifted for a player taken out of it, and does not start again", async (t) => {
  for (const [how, leave] of Object.entries(LEFT)) {
    const f = actor(t, HUT), fades = [];
    const sender = f.player.getPacketSender(), mount = sender.mountSubInterface.bind(sender);
    sender.mountSubInterface = (...args) => { if (args[1] === 174) fades.push(args[3].postScripts[0].args[0]); return mount(...args); };
    await reopen(f, OURS["the hand-in"]);
    await goOn(f);
    go(f);
    assert.deepEqual([h.stage(f), fades.length], [STAGE.RETURNED, 1], how);
    leave(f);
    go(f, 8);
    assert.deepEqual([fades.length, sender.isSubInterfaceOpen(174), active(f)], [1, false, false], how);
  }
});

const VIYELDI_AT = [2379, 4712, 0], BESIDE_VIYELDI = [2379, 4713, 0];
/** Tiles away -> where the player stands, on the only way in, from the north. */
const FROM_VIYELDI = { 2: [2378, 4714, 0], 3: [2379, 4715, 0], 5: [2378, 4717, 0] };

test("Viyeldi Attack from a distance walks to him and strikes on arrival", async (t) => {
  const slot = core.Equipment.WEAPON_SLOT;
  for (const away of [2, 3, 5]) for (const again of [false, true]) {
    const f = actor(t, FROM_VIYELDI[away]), what = `${away} tiles${again ? ", clicked again on the way" : ""}`;
    h.quest().setStage(f.player, STAGE.DAGGER);
    f.player.getEquipment().setItem(slot, new core.Item(ITEM.DARK_DAGGER, 1));
    const npc = common.spawn(f.player, NPC.VIYELDI, VIYELDI_AT), start = f.tick;
    const weapon = () => f.player.getEquipment().getItems()[slot].getId();
    const attack = () => send(f, { type: "npc_option", index: npc.getIndex(), clickType: 2 });
    await attack();
    go(f);
    if (away > 2) assert.equal(weapon(), ITEM.DARK_DAGGER, `${what}: not before he is reached`);
    if (again && away > 2) await attack();
    until(f, () => weapon() === ITEM.GLOWING_DAGGER, `${what}: the strike`);
    assert.ok(f.tick - start >= Math.ceil((away - 1) / 2), `${what}: the way there comes first`);
    assert.ok(f.player.getLocation().isWithinDistance(npc.getLocation(), 1), what);
    assert.equal(common.attr(f.player, ATTR.VIYELDI), 1, what);
    const struck = f.tick;
    go(f, 15);
    assert.deepEqual(f.messages.filter((m) => /Viyeldi/.test(m.text)).map((m) => m.tick - struck), [0, 2, 11, 14], what);
    assert.equal(common.findSpawn(f.player, NPC.VIYELDI), null, what);
  }
});

test("Viyeldi Attack from a distance does nothing after a walk that is cut short, or for a player no longer able on arrival", async (t) => {
  const slot = core.Equipment.WEAPON_SLOT;
  const { "shifted directly": _, ...left } = LEFT;
  const cuts = {
    ...left,
    "another click": (f) => send(f, { type: "move", worldX: FROM_VIYELDI[5][0], worldY: FROM_VIYELDI[5][1], modifierFlags: 0, run: false }),
    "moved beside him": (f) => f.player.moveTo(new core.Location(...BESIDE_VIYELDI)),
    "in the bank": (f) => f.player.getBank(0).open(),
    "without the dagger": (f) => f.player.getEquipment().setItem(slot, new core.Item(-1, 0)),
    "with another weapon": (f) => f.player.getEquipment().setItem(slot, new core.Item(1277, 1)),
    "past the stage": (f) => h.quest().setStage(f.player, STAGE.DEMON_SPRING),
    "with him slain": (f) => common.setAttr(f.player, ATTR.VIYELDI, 1),
    "with him gone": (f) => common.despawn(f.player, NPC.VIYELDI),
  };
  for (const [how, cut] of Object.entries(cuts)) {
    const f = actor(t, FROM_VIYELDI[5]), eq = f.player.getEquipment();
    h.quest().setStage(f.player, STAGE.DAGGER);
    eq.setItem(slot, new core.Item(ITEM.DARK_DAGGER, 1));
    const npc = common.spawn(f.player, NPC.VIYELDI, VIYELDI_AT);
    await send(f, { type: "npc_option", index: npc.getIndex(), clickType: 2 });
    go(f, 2);
    assert.equal(eq.getItems()[slot].getId(), ITEM.DARK_DAGGER, how);
    const slain = how === "with him slain" ? 1 : 0;
    await cut(f);
    go(f, 10);
    assert.notEqual(eq.getItems()[slot]?.getId(), ITEM.GLOWING_DAGGER, how);
    assert.equal(common.attr(f.player, ATTR.VIYELDI), slain, how);
    assert.ok(!f.messages.some((m) => /Viyeldi/.test(m.text)), how);
  }
});

/** The fourth training claimed, its box still up. */
async function fourthClaim(f) {
  await reopen(f, { ...OURS["the training menu"], stage: STAGE.TRAINED_3 });
  await pickAt(f, 1);
  go(f);
  assert.deepEqual([h.stage(f), box(f)], [STAGE.TRAINED_4, "The training increases your Attack experience."]);
}

test("Radimus answers Talk-to at once over any chatbox but his open last line (fa746e61 t8632, t8679)", async (t) => {
  const f = actor(t, [HALL[0] + 1, HALL[1], 0]);
  const click = () => send(f, { type: "npc_option", index: f.npc[NPC.RADIMUS_GUILD].getIndex(), clickType: 1 });
  // Between two claims an open box has always given way.
  await reopen(f, { ...OURS["the training menu"], stage: STAGE.TRAINED_2 });
  await pickAt(f, 1);
  go(f);
  assert.match(box(f), /^The training increases/);
  await click();
  go(f, 2);
  assert.match(box(f), /^Hello again!/);

  await fourthClaim(f);
  await click();
  go(f, 2);
  assert.equal(h.stage(f), STAGE.TRAINED_4);
  assert.match(box(f), /^Right, that's all the training/);
  await click();
  go(f, 2);
  assert.equal(h.stage(f), STAGE.COMPLETE);

  for (const [group, open] of Object.entries(OTHERS)) for (const over of ["the claim's box", "his last line", "nothing"]) for (const queued of [false, true]) {
    const what = `${group} over ${over}${queued ? ", opened in the click's turn" : ""}`;
    if (over === "the claim's box") await fourthClaim(f); else await reopen(f, OURS["the last line"]);
    if (over === "nothing") { f.player.getPacketSender().sendInterfaceRemoval(); go(f, 2); }
    if (queued) { await click(); f.first = () => open(f); } else { open(f); await click(); }
    go(f, 2);
    assert.deepEqual([h.stage(f), chatbox(f)], [STAGE.TRAINED_4, 231], what);
    assert.match(box(f), /^Right, that's all the training/, what);
    await click();
    go(f, 2);
    assert.equal(h.stage(f), STAGE.COMPLETE, what);
    f.player.getPacketSender().sendInterfaceRemoval(); // the completion scroll
  }

  for (const [name, [open, up]] of Object.entries(WINDOWS)) {
    await fourthClaim(f);
    open(f);
    await click();
    go(f, 3);
    assert.deepEqual([h.stage(f), up(f)], [STAGE.TRAINED_4, true], name);
    f.player.getPacketSender().sendInterfaceRemoval();
  }
});

/** Clear rows of the jungle and of the cave north of the flames, walked from the one tile to the other. */
const PATH = [2776, 2932, 0], PATH_END = [2790, 2932, 0], FLAMES = [2783, 9335, 0], FLAMES_END = [2795, 9335, 0];

/** Every item of the quest whose use opens a box: the stage, what is held, and the click. */
const uses = (itemId, name, stage, ...more) => ({ stage, items: [itemId, ...more], use: (f) => option(f, itemId, name) });
const WALKING = {
  "the notes": uses(ITEM.RADIMUS_NOTES, "Read", STAGE.STARTED),
  "the finished notes": uses(ITEM.RADIMUS_NOTES_COMPLETE, "Read", STAGE.MAPPED),
  "the dark dagger": uses(ITEM.DARK_DAGGER, "Investigate", STAGE.DAGGER),
  "Complete on the notes": uses(ITEM.RADIMUS_NOTES, "Complete", STAGE.STARTED, ITEM.PAPYRUS, ITEM.CHARCOAL),
  "the sketch": uses(ITEM.SKETCH, "Look", STAGE.VESSEL),
  "the seeds": uses(ITEM.YOMMI_SEEDS, "Look", STAGE.DEMON_FIRE),
  "the germinated seeds": uses(ITEM.YOMMI_SEEDS_GERMINATED, "Look", STAGE.GERMINATED),
  "the bravery potion": uses(ITEM.BRAVERY_POTION, "Drink", STAGE.SOURCE),
  "the scrawled note": uses(ITEM.SCRAWLED_NOTE, "Read", STAGE.MET_UNGADULU),
  "the scribbled note": uses(ITEM.SCRIBBLED_NOTE, "Read", STAGE.MET_UNGADULU),
  "the scrumpled note": uses(ITEM.SCRUMPLED_NOTE, "Read", STAGE.MET_UNGADULU),
  "the shaman's tome": uses(ITEM.SHAMANS_TOME, "Read", STAGE.MET_UNGADULU),
  "the heart crystal": uses(ITEM.HEART_CRYSTAL, "Look-at", STAGE.HEART_CRYSTAL),
  "the glowing heart crystal": uses(ITEM.HEART_CRYSTAL_GLOWING, "Look-at", STAGE.HEART_CRYSTAL),
  "the seeds on the bowl": { stage: STAGE.DEMON_FIRE, items: [ITEM.YOMMI_SEEDS, ITEM.BLESSED_BOWL_PURE], use: (f) => useItems(f, ITEM.YOMMI_SEEDS, ITEM.BLESSED_BOWL_PURE) },
};
const at = (f) => { const tile = f.player.getLocation(); return [tile.getX(), tile.getY(), tile.getZ()]; };
const walkTo = (f, [worldX, worldY]) => send(f, { type: "move", worldX, worldY, modifierFlags: 0, run: false });
const walking = (f) => f.player.getMovementQueue().size() > 0;
/** The item used two ticks into a walk from PATH to PATH_END, and its box up. */
async function useWalking(f, { stage, items, use }) {
  h.quest().setStage(f.player, stage);
  f.player.setAttribute("quest.legends_quest.schema", 1);
  for (const id of items) f.player.getInventory().add(new core.Item(id, id === ITEM.YOMMI_SEEDS ? 3 : 1), false);
  await walkTo(f, PATH_END);
  go(f, 2);
  assert.ok(walking(f), "on the way");
  await use(f);
  go(f);
  assert.ok(box(f), "the box is up");
  assert.ok(walking(f), "still on the way");
}

test("an item's box opened on a walk stays up to the walk's end and after it, and a new walk ends it", async (t) => {
  for (const [name, ours] of Object.entries(WALKING)) for (const next of ["on the way", "at the end"]) {
    const f = actor(t, PATH), what = `${name}, a new walk ${next}`;
    await useWalking(f, ours);
    const shown = box(f);
    go(f, next === "on the way" ? 1 : 12);
    assert.deepEqual([box(f), active(f)], [shown, true], what);
    if (next === "at the end") assert.deepEqual(at(f), PATH_END, what);
    await walkTo(f, PATH);
    go(f, 2);
    assert.deepEqual([box(f), active(f), chatbox(f)], [null, false, -1], what);
  }
});

test("the notes completed on a walk are mapped, from the option and from the Read menu; a new walk click stops the drawing", async (t) => {
  t.mock.method(Math, "random", () => 0.9);
  for (const from of ["Complete", "Read"]) for (const again of [null, PATH, PATH_END]) {
    const f = actor(t, PATH), what = `${from}, ${again ? `a new walk to ${again}` : "the walk goes on"}`;
    await useWalking(f, { ...WALKING["Complete on the notes"], use: (a) => option(a, ITEM.RADIMUS_NOTES, from) });
    if (from === "Read") {
      await goOn(f);
      go(f);
      assert.match(box(f), /Read Mission Briefing/, what);
      await pickAt(f, 2);
      go(f);
    }
    assert.match(box(f), /^You prepare/, what);
    assert.ok(walking(f), what);
    await goOn(f);
    if (again) await walkTo(f, again);
    go(f, 3);
    assert.deepEqual([common.attr(f.player, ATTR.MAP), f.player.getInventory().getAmount(ITEM.PAPYRUS)], again ? [0, 1] : [1, 0], what);
    if (again) continue;
    const drawn = box(f);
    assert.ok(drawn, what);
    await goOn(f);
    go(f, 3);
    assert.ok(box(f) && box(f) !== drawn, `${what}: the status sheet`);
    go(f, 12);
    assert.deepEqual([at(f), active(f)], [PATH_END, true], what);
  }
});

test("a box opened on a walk still ends for a player taken away on the way or after it", async (t) => {
  for (const [how, leave] of Object.entries(LEFT)) for (const ended of [false, true]) {
    // One tile on, on the tick of a step, cannot be told from the step.
    if (how === "shifted directly" && !ended) continue;
    const f = actor(t, PATH), what = `${how} ${ended ? "after the walk" : "on the way"}`;
    await useWalking(f, WALKING["the notes"]);
    if (ended) go(f, 12);
    assert.ok(active(f), what);
    leave(f);
    go(f, 8);
    assert.ok(!active(f), what);
  }
});

test("Attack on Ungadulu from outside the flames, made on a walk, keeps its box to the walk's end", async (t) => {
  const f = actor(t, FLAMES), npc = h.spawn(f, NPC.UNGADULU, [2792, 9327, 0]);
  npc.getMovementQueue().setBlockMovement?.(true);
  h.quest().setStage(f.player, STAGE.MET_UNGADULU);
  await walkTo(f, FLAMES_END);
  go(f, 2);
  const clickType = npc.getCurrentDefinition(f.player).getActions().indexOf("Attack") + 1;
  await send(f, { type: "npc_option", index: npc.getIndex(), clickType });
  go(f);
  const shown = box(f);
  assert.ok(shown);
  assert.ok(walking(f));
  go(f, 10);
  assert.deepEqual([box(f), at(f)], [shown, FLAMES_END]);
});
