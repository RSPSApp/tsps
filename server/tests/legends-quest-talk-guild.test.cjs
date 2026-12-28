// From server/: node --test tests/legends-quest-talk-guild.test.cjs (after yarn build).
//
// Legends' Quest at the guild: the gate guards, Radimus Erkle (start, again, hand-in, training, completion,
// after the quest), the jungle foresters and the cupboard in Radimus's hut, against the user's capture
// "Legends' Quest" (rev 243) and the Wiki. Talks and clicks go through the real packet path; each test
// asserts what the player sees (lines, menus, boxes, messages and their kind) and what changes (stage,
// items, experience) on which continue. Ticks in the comments are the capture's.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const { STAGE, NPC, ITEM, ATTR } = require("../plugins/quests/legendsquest/Common.LegendsQuest");
const Talk = require("../plugins/quests/legendsquest/TalkGuild.LegendsQuest");
const { CREATION_MENU_GROUP_ID, CREATION_MENU_FIRST_ITEM_COMPONENT } = require("../dist/net/packet/PacketSender");

h.key = "legends_quest";
const HUT = [2724, 3368, 0];
const HALL = [2724, 3378, 0];
const GATE = [2728, 3348, 0];
const JUNGLE = [2790, 2940, 0];

let core;
let common;
before(async () => {
  await h.setup([[2724, 3368], [2728, 3348]]);
  core = h.core;
  common = Talk.registeredCommon();
});
after(() => h.teardown());

const SPAM = () => core.ChatType.SPAM;
const MESBOX = "StatementDialogue";
const OBJBOX = "ItemStatementDialogue";
const GUARD = "Legends' Guard";
const RADIMUS = "Radimus Erkle";
const FORESTER = "Jungle forester";

/** A player, with the guild's own answer about the requirements stood in (the Guild unit's is its own test). */
function actor(t, { stage = 0, items = [], at = HUT, eligible = true, pronouns, lacking } = {}) {
  const f = h.actor(t, { stage, items: [], at, done: [] });
  for (const item of items) {
    const [id, amount] = Array.isArray(item) ? item : [item, 1];
    f.player.getInventory().add(new core.Item(id, amount), false);
  }
  f.gate = [];
  f.fadeArgs = [];
  const sender = f.player.getPacketSender();
  for (const name of ["mountSubInterface", "closeSubInterface"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => {
      f.calls.push({ tick: f.tick, name, args });
      if (name === "mountSubInterface") for (const script of args[3]?.postScripts ?? []) f.fadeArgs.push(script.args);
      return original(...args);
    };
  }
  const previous = common.units.guild;
  common.units.guild = {
    meetsRequirements: () => eligible,
    missingRequirements: () => lacking ?? { questPoints: 0, quests: [], skills: [] },
    openGate: (player) => { if (player === f.player) f.gate.push(f.tick); },
  };
  t.after(() => { common.units.guild = previous; });
  if (pronouns !== undefined) t.mock.method(f.player.getAppearance(), "getPronouns", () => pronouns);
  return f;
}
function guard(t, f, id = NPC.GUARD_1) {
  const npc = h.spawn(f, id, [GATE[0] - 2, GATE[1], 0]);
  f.overhead = [];
  // The harness sends no NPC updates: the guard is in view.
  t.mock.method(f.player, "getLocalNpcs", () => [npc]);
  npc.forceChat = (text) => { f.overhead.push({ tick: f.tick, text }); return npc; };
  return npc;
}
const said = (f) => f.said.map((s) => (s.who === "menu" ? `MENU: ${s.text}` : `${s.who}: ${s.text}`));
const game = (f) => f.messages.filter((m) => m.type === undefined).map((m) => m.text).filter((text) => text && !text.startsWith("You have unlocked"));
const spam = (f) => f.messages.filter((m) => m.type === SPAM()).map((m) => m.text);
const count = (f, id) => f.player.getInventory().getAmount(id);
const xp = (f, skill) => f.player.getSkillManager().getExperience(core.Skill[skill]);
const current = (f) => f.player.getDialogueManager().getCurrent?.();
/** The words in the NPC chatbox now, held or not. */
const chatText = (f) => String(f.calls.findLast((c) => c.name === "sendString" && c.args[1] === ((231 << 16) | 6))?.args[0] ?? "").replace(/<br>/g, " ").replace(/\s+/g, " ").trim();
/** The fade scripts sent with the atmosphere overlay. */
const overlay = (f) => f.fadeArgs;

/** Continues or answers until the chat shows `text` (a line's start or a menu's options). */
async function until(f, text, picks = [], limit = 80) {
  const queue = [...picks];
  for (let i = 0; i < limit; i++) {
    const line = h.shown(f);
    if (line && (line.text.startsWith(text))) return line;
    if (!line) { h.tick(f); continue; }
    if (line.who === "menu") {
      if (!queue.length) assert.fail(`menu "${line.text}" before "${text}"; said ${JSON.stringify(said(f).slice(-6))}`);
      await h.choose(f, queue.shift());
    } else await h.continueLine(f);
  }
  assert.fail(`never shown: "${text}"; said ${JSON.stringify(said(f).slice(-8))}`);
}
async function useOn(f, itemId, npc) {
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  await f.connection.dispatch([{ type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot, widgetId: core.Inventory.INTERFACE_ID << 16 }]);
  for (let i = 0; i < 12 && !h.shown(f); i++) h.tick(f);
}

// ---- the gate guards -------------------------------------------------------------------------------------

test("guards before the quest: Talk-to walks the recorded conversation, addressed as sir, and ends at the gate (t58-143)", async (t) => {
  const f = actor(t, { at: GATE });
  const npc = guard(t, f);
  const lines = await h.converse(f, () => h.talk(f, npc), [
    "How do I get in here?", "Can I speak to someone in charge?", "Can I go on the quest?",
    "Who is Grand Vizier Erkle?", "Yes, I'd like to talk to Grand Vizier Erkle.",
  ]);
  assert.deepEqual(game(f), ["You approach a nearby guard..."]);
  assert.deepEqual(lines, [
    `${GUARD}: Yes sir, how can I help you?`,
    "MENU[Select an option]: What is this place?|How do I get in here?|Can I speak to someone in charge?|It's okay, thanks.",
    "PLAYER: How do I get in here?",
    `${GUARD}: Well sir, you'll need to be a legendary citizen of Gielinor.`,
    `${GUARD}: If you want to enter the Legends' Guild, you'll be invited to complete a quest. Once you have completed that quest, you'll be a fully fledged member of the Guild.`,
    // t81: three options; the dump has two.
    "MENU[Select an option]: What is this place?|Can I speak to someone in charge?|Can I go on the quest?",
    "PLAYER: Can I speak to someone in charge?",
    `${GUARD}: Well sir, Radimus Erkle is the Grand Vizier of the Legends Guild. He's a very busy man. And he'll only talk to those people eligible for the quest.`,
    // t102: the dump has "Can I go on the quest?" twice here.
    "MENU[Select an option]: Can I go on the quest?|What kind of quest is it?",
    "PLAYER: Can I go on the quest?",
    `${MESBOX}: The guard gets out a scroll of paper and starts looking through it.`,
    `${GUARD}: Well, it looks as if you are eligible for the quest. Grand Vizier Erkle will give you the details about the quest. You can go and talk to him about it if you like?`,
    "MENU[Select an option]: Who is Grand Vizier Erkle?|Yes, I'd like to talk to Grand Vizier Erkle.|Some other time perhaps.",
    "PLAYER: Who is Grand Vizier Erkle?",
    `${GUARD}: He is the head of the Legends Guild. His full name is Radimus Erkle. Would you like to talk to him about the quest?`,
    "MENU[Select an option]: Yes, I'd like to talk to Grand Vizier Erkle.|Some other time perhaps.",
    "PLAYER: Yes, I'd like to talk to Grand Vizier Erkle.",
    `${GUARD}: Ok, very well... You need to go into the building on the left, he's in his study.`,
    `${MESBOX}: The guard unlocks the gate and pushes it open for you.`,
    `${GUARD}: Good Luck!`,
  ]);
  assert.equal(f.gate.length, 1, "the gate opens once, on Good Luck!'s continue");
  assert.equal(h.shown(f), null);
  assert.equal(h.stage(f), 0, "the guards do not start the quest");
});

test("guards before the quest: the gate brings the nearer guard over; What is this place / What kind / Thanks (t64-72, t152)", async (t) => {
  const f = actor(t, { at: GATE });
  guard(t, f);
  const lines = await h.converse(f, async () => { assert.equal(common.units.talk.gateGuards(f.player, null), true); h.tick(f); }, [
    "What is this place?", "What kind of quest is it?", "Thanks for your help.",
  ]);
  assert.deepEqual(game(f), ["A nearby guard approaches you..."]);
  assert.deepEqual(lines.slice(2), [
    "PLAYER: What is this place?",
    `${GUARD}: This is the Legends' Guild, sir!`,
    `${GUARD}: Legendary citizens of Gielinor are invited on a quest in order to become members of the guild.`,
    "MENU[Select an option]: Can I go on the quest?|What kind of quest is it?",
    "PLAYER: What kind of quest is it?",
    `${GUARD}: Well, to be honest sir, I'm not really sure. You'll need to talk to Grand Vizier Erkle to find that out.`,
    "MENU[Select an option]: Can I go on the quest?|Thanks for your help.",
    "PLAYER: Thanks for your help.",
    `${GUARD}: You're welcome...`,
  ]);
  // t72: spam, on the tick the line shows; no box.
  assert.deepEqual(spam(f), ["The Guard marches off on patrol again."]);
  const welcome = f.said.find((s) => s.text === "You're welcome...");
  assert.equal(f.messages.find((m) => m.type === SPAM()).tick <= welcome.tick, true, "with the line, not after its continue");
  assert.deepEqual(f.gate, []);
});

test("guards before the quest: every route to 'Can I go on the quest?' checks the requirements; madam and no address (Wiki)", async (t) => {
  const lacking = { questPoints: 12, quests: [{ key: "a", name: "Heroes' Quest" }, { key: "b", name: "Underground Pass" }, { key: "c", name: "Waterfall Quest" }], skills: [] };
  const f = actor(t, { at: GATE, eligible: false, pronouns: 1, lacking });
  const npc = guard(t, f);
  const lines = await h.converse(f, () => h.talk(f, npc), ["What is this place?", "Can I go on the quest?", "Which quests do I need to complete?"]);
  assert.equal(lines[0], `${GUARD}: Yes madam, how can I help you?`);
  assert.equal(lines.includes(`${GUARD}: This is the Legends' Guild, madam!`), true);
  const tail = lines.slice(lines.indexOf("PLAYER: Can I go on the quest?") + 1);
  assert.equal(tail[0], `${MESBOX}: The guard gets out a scroll of paper and starts looking through it.`);
  assert.equal(tail.some((line) => line.includes("eligible for the quest")), false, "not waved through");
  assert.equal(tail.some((line) => line.includes("12 more quest points")), true, tail.join(" / "));
  assert.equal(tail.some((line) => line.includes("Heroes' Quest, Underground Pass and Waterfall Quest")), true, tail.join(" / "));
  assert.equal(tail.some((line) => !line.startsWith("MENU") && /\[|\]/.test(line)), false, "no bracket of the dump reaches the player");
  assert.deepEqual(f.gate, []);

  const g = actor(t, { at: GATE, pronouns: 2 });
  const other = guard(t, g, NPC.GUARD_2);
  const plain = await h.converse(g, () => h.talk(g, other), ["It's okay, thanks."]);
  assert.equal(plain[0], `${GUARD}: Yes, how can I help you?`);
});

test("guards during the quest: a nod as spam and the guard's overhead, no chatbox (t8268)", async (t) => {
  const f = actor(t, { at: GATE, stage: STAGE.STARTED });
  const npc = guard(t, f);
  await h.talk(f, npc);
  h.ticks(f, 3);
  assert.deepEqual(spam(f), ["A guard nods at you as you walk past."]);
  assert.deepEqual(f.overhead.map((o) => o.text), ["Hope the quest is going well, sir!"]);
  assert.deepEqual(f.said.filter((s) => s.who !== "menu").map((s) => s.text).filter((text) => !text.startsWith("Hope")), []);
  assert.equal(h.shown(f), null);
});

test("guards after the quest: salute, two shouted lines that move on by themselves, then the welcome (t8755-8761)", async (t) => {
  const f = actor(t, { at: GATE, stage: STAGE.COMPLETE });
  const npc = guard(t, f);
  await h.talk(f, npc);
  const start = f.tick;
  for (let i = 0; i < 8 && !h.shown(f)?.text.startsWith("Welcome"); i++) h.tick(f);
  assert.deepEqual(spam(f), ["The guards salute you as you walk past."]);
  assert.deepEqual(f.overhead.map((o) => o.text), ["! ! ! Attention ! ! !", "Legends' Guild Member Approaching!"]);
  const chat = f.calls.filter((c) => c.name === "sendString" && c.args[1] === ((231 << 16) | 6));
  assert.deepEqual(chat.map((c) => String(c.args[0]).replace(/<br>/g, " ")), [
    "! ! ! Attention ! ! !", "Legends' Guild Member Approaching!",
    "Welcome sir! I hope you enjoy your time in the Legends' Guild.",
  ]);
  // t8755, t8757, t8759: two ticks apart, no click; each shout on its chat line's tick.
  assert.deepEqual(chat.map((c) => c.tick - chat[0].tick), [0, 2, 4]);
  assert.deepEqual(f.overhead.map((o) => o.tick - chat[0].tick), [0, 2]);
  assert.equal(start >= 0, true);
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
});

// ---- Radimus Erkle: the start --------------------------------------------------------------------------------

test("Radimus: the quest starts on the notes box's continue, not on 'Yes.' (t192-247)", async (t) => {
  const f = actor(t);
  const npc = h.spawn(f, NPC.RADIMUS_HUT, HUT);
  await h.talk(f, npc);
  assert.equal(current(f).getNpcId(), NPC.RADIMUS_HUT, "the head is the hut spawn's");
  assert.equal(h.shown(f).who, RADIMUS);
  await until(f, "Yes.|No.", ["Yes actually, what's involved?"]);
  assert.equal(f.said.at(-1).title, "Start the Legends' Quest?");
  await h.choose(f, "Yes.");
  await until(f, "Radimus Erkle gives you some notes and a map.");
  assert.equal(h.shown(f).who, OBJBOX);
  assert.equal(current(f).getItemId?.() ?? current(f).itemId, ITEM.RADIMUS_NOTES);
  assert.equal(h.stage(f), 0, "not yet (t237)");
  assert.equal(count(f, ITEM.RADIMUS_NOTES), 0);
  await h.continueLine(f);
  // t238: the varp, the notes and the message on the continue.
  assert.equal(h.stage(f), STAGE.STARTED);
  assert.equal(count(f, ITEM.RADIMUS_NOTES), 1);
  assert.deepEqual(game(f), [QuestRuntime.questStartMessage(f.player, "Legends' Quest")]);
  await until(f, "Radimus shuffles around the back of his desk");
  assert.equal(h.shown(f).who, MESBOX);
  for (let i = 0; i < 20 && h.shown(f); i++) await h.continueLine(f);
  assert.equal(h.shown(f), null);
  assert.equal(count(f, ITEM.RADIMUS_NOTES), 1, "one copy only");
});

test("Radimus: 'No.' leaves the quest unstarted; a player the guards would refuse finds him busy (Ours)", async (t) => {
  const f = actor(t);
  const npc = h.spawn(f, NPC.RADIMUS_HUT, HUT);
  await h.talk(f, npc);
  await until(f, "Yes.|No.", ["Yes actually, what's involved?"]);
  await h.choose(f, "No.");
  for (let i = 0; i < 20 && h.shown(f); i++) await h.continueLine(f);
  assert.equal(h.stage(f), 0);
  assert.equal(count(f, ITEM.RADIMUS_NOTES), 0);

  const g = actor(t, { eligible: false });
  const lines = await h.converse(g, () => h.talk(g, npc));
  assert.equal(lines.length > 0, true);
  assert.equal(lines.some((line) => line.startsWith("MENU")), false, "no start offer");
  assert.equal(h.stage(g), 0);
});

// ---- Radimus Erkle: again -----------------------------------------------------------------------------------

test("Radimus again with the notes: five options, each answer returns to them (t249-289)", async (t) => {
  const f = actor(t, { stage: STAGE.STARTED, items: [ITEM.RADIMUS_NOTES] });
  const npc = h.spawn(f, NPC.RADIMUS_HUT, HUT);
  const MENU = "It's alright, but I've forgotten what to do.|I need another machete.|I've run out of charcoal.|I've run out of papyrus.|I've completed the quest.";
  await h.talk(f, npc);
  assert.equal(h.shown(f).text, "Hello there, how is the quest going?");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, MENU);
  for (const pick of ["I need another machete.", "I've run out of charcoal.", "I've run out of papyrus.", "It's alright, but I've forgotten what to do.", "I've completed the quest."]) {
    const from = f.said.length;
    await h.choose(f, pick);
    await until(f, MENU);
    const between = f.said.slice(from, -1);
    assert.equal(between[0].who, "PLAYER", pick);
    assert.equal(between.some((s) => s.who === RADIMUS), true, pick);
  }
  // t270, t277: his muttering is a messagebox.
  assert.equal(f.said.filter((s) => s.who === MESBOX && /mutters/.test(s.text)).length >= 1, true);
  assert.equal(h.stage(f), STAGE.STARTED);
  assert.equal(count(f, ITEM.RADIMUS_NOTES), 1);
});

test("Radimus again without the notes: the lost-map menu; 30 coins buy a copy as 'Right then...' shows (t321-338)", async (t) => {
  const f = actor(t, { stage: STAGE.STARTED, items: [[ITEM.COINS, 100]] });
  f.player.setAttribute(ATTR.MAP, 3);
  const npc = h.spawn(f, NPC.RADIMUS_HUT, HUT);
  await h.talk(f, npc);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Terrible, I lost my map of the Kharazi jungle.|It's alright, but I've forgotten what to do.|Great, but I need another machete.|I've run out of charcoal.|I've run out of papyrus.");
  await h.choose(f, "Terrible, I lost my map of the Kharazi jungle.");
  await until(f, "Yes, I'll pay for it.|No, I won't pay for it.");
  await h.choose(f, "Yes, I'll pay for it.");
  assert.equal(h.shown(f).text, "Yes, I'll pay for it.");
  assert.equal(count(f, ITEM.COINS), 100, "not before the continue");
  await h.continueLine(f);
  // t335: coins, notes, message and his line on one tick.
  assert.equal(h.shown(f).text, "Right then. Please don't lose this one.");
  assert.equal(count(f, ITEM.COINS), 70);
  assert.equal(count(f, ITEM.RADIMUS_NOTES), 1);
  assert.deepEqual(game(f), ["You hand over 30 Gold Pieces."]);
  assert.equal(f.player.getAttribute(ATTR.MAP) | 0, 0, "Wiki: the map's progress is lost with the notes");
  await h.continueLine(f);
  // t336: back to the menu, now the one with the notes.
  assert.equal(h.shown(f).text, "It's alright, but I've forgotten what to do.|I need another machete.|I've run out of charcoal.|I've run out of papyrus.|I've completed the quest.");
  await h.choose(f, "I need another machete.");
  assert.equal(count(f, ITEM.RADIMUS_NOTES), 1, "no second copy");
  assert.equal(count(f, ITEM.COINS), 70);
});

test("Radimus again without the notes: no coins, and declining to pay (Wiki)", async (t) => {
  const f = actor(t, { stage: STAGE.STARTED, items: [[ITEM.COINS, 29]] });
  const npc = h.spawn(f, NPC.RADIMUS_HUT, HUT);
  await h.talk(f, npc);
  await h.continueLine(f);
  await h.choose(f, "Terrible, I lost my map of the Kharazi jungle.");
  for (let i = 0; i < 30 && h.shown(f) && h.shown(f).who !== "menu"; i++) await h.continueLine(f);
  if (h.shown(f)?.text.startsWith("Yes, I'll pay")) {
    await h.choose(f, "Yes, I'll pay for it.");
    for (let i = 0; i < 30 && h.shown(f) && h.shown(f).who !== "menu"; i++) await h.continueLine(f);
  }
  assert.equal(count(f, ITEM.COINS), 29);
  assert.equal(count(f, ITEM.RADIMUS_NOTES), 0);
  assert.equal(game(f).includes("You hand over 30 Gold Pieces."), false);
  assert.equal(f.said.some((s) => s.text.startsWith("Right then.")), false);

  const g = actor(t, { stage: STAGE.STARTED, items: [[ITEM.COINS, 100]] });
  await h.talk(g, npc);
  await h.continueLine(g);
  await h.choose(g, "Terrible, I lost my map of the Kharazi jungle.");
  await until(g, "Yes, I'll pay for it.|No, I won't pay for it.");
  await h.choose(g, "No, I won't pay for it.");
  for (let i = 0; i < 30 && h.shown(g) && h.shown(g).who !== "menu"; i++) await h.continueLine(g);
  assert.equal(count(g, ITEM.COINS), 100);
  assert.equal(count(g, ITEM.RADIMUS_NOTES), 0);
});

test("Radimus again: notes in the bank are not lost notes", async (t) => {
  const f = actor(t, { stage: STAGE.STARTED });
  f.player.getBank(0).add(new core.Item(ITEM.RADIMUS_NOTES, 1), false);
  const npc = h.spawn(f, NPC.RADIMUS_HUT, HUT);
  await h.talk(f, npc);
  await h.continueLine(f);
  assert.equal(h.shown(f).text.startsWith("It's alright, but I've forgotten what to do.|I need another machete."), true);
});

// ---- Radimus Erkle: the hand-in ---------------------------------------------------------------------------

test("Radimus: the totem and the map are handed in on one continue, behind a fade (t8293-8304)", async (t) => {
  const f = actor(t, { stage: STAGE.GILDED, items: [ITEM.GILDED_TOTEM, ITEM.RADIMUS_NOTES_COMPLETE] });
  const npc = h.spawn(f, NPC.RADIMUS_HUT, HUT);
  await h.talk(f, npc);
  await until(f, "You show the totem pole to Radimus.");
  assert.equal(h.shown(f).who, MESBOX);
  await until(f, "Radimus Erkle orders some guards to take the totem pole");
  assert.equal(h.shown(f).who, OBJBOX);
  assert.equal(count(f, ITEM.GILDED_TOTEM), 1, "still held at the box");
  await until(f, "Well, you've completed the tasks I set you");
  assert.equal(h.stage(f), STAGE.GILDED);
  const closesBefore = f.calls.filter((c) => c.name === "closeSubInterface").length;
  await h.continueLine(f);
  const at = f.tick;
  // t8299
  assert.equal(h.stage(f), STAGE.RETURNED);
  assert.equal(count(f, ITEM.GILDED_TOTEM), 0);
  assert.equal(count(f, ITEM.RADIMUS_NOTES_COMPLETE), 0);
  assert.equal(chatText(f), "Congratulations, welcome to the Legends' Guild. Please, go through to the main Legends' Guild building, and I will join you shortly.");
  assert.deepEqual(overlay(f).at(-1), [0, 255, 0, 0, 50], "fading to black");
  // No continue while the screen is black: a click does nothing.
  await h.continueLine(f);
  assert.equal(chatText(f).includes("building, and I"), true, "held");
  assert.equal(h.shown(f), null, "no continue yet");
  for (let i = 0; i < 6 && !h.shown(f)?.text.includes("building and I"); i++) h.tick(f);
  // t8302: three ticks on, the same words without the comma, with a continue.
  assert.equal(h.shown(f).text, "Congratulations, welcome to the Legends' Guild. Please, go through to the main Legends' Guild building and I will join you shortly.");
  assert.equal(f.said.at(-1).tick - at, 3);
  assert.deepEqual(overlay(f).at(-1), [0, 0, 0, 255, 50], "fading back in");
  assert.equal(current(f).getNpcId(), NPC.RADIMUS, "these two lines carry the shown form's head");
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
  assert.equal(f.calls.filter((c) => c.name === "closeSubInterface").length > closesBefore, true, "the overlay comes down");
});

test("ours: the totem or the notes put elsewhere in the pack before the hand-in: neither is taken and the talk ends", async (t) => {
  for (const moved of [0, 1]) {
    const f = actor(t, { stage: STAGE.GILDED, items: [ITEM.GILDED_TOTEM, ITEM.RADIMUS_NOTES_COMPLETE] });
    const npc = h.spawn(f, NPC.RADIMUS_HUT, HUT), inventory = f.player.getInventory();
    await h.talk(f, npc);
    await until(f, "Well, you've completed the tasks I set you");
    inventory.set(7, inventory.getItems()[moved]);
    inventory.set(moved, new core.Item(-1, 0));
    await h.continueLine(f);
    h.tick(f);
    assert.deepEqual([h.stage(f), count(f, ITEM.GILDED_TOTEM), count(f, ITEM.RADIMUS_NOTES_COMPLETE), h.shown(f), overlay(f).length], [STAGE.GILDED, 1, 1, null, 0]);
    // The next talk goes through.
    await h.talk(f, npc);
    await until(f, "Congratulations, welcome to the Legends' Guild.");
    assert.deepEqual([h.stage(f), count(f, ITEM.GILDED_TOTEM), count(f, ITEM.RADIMUS_NOTES_COMPLETE)], [STAGE.RETURNED, 0, 0]);
  }
});

test("Radimus at stage 45 without both items keeps to the 'again' conversation; nothing is taken", async (t) => {
  const f = actor(t, { stage: STAGE.GILDED, items: [ITEM.RADIMUS_NOTES_COMPLETE] });
  const npc = h.spawn(f, NPC.RADIMUS_HUT, HUT);
  await h.talk(f, npc);
  assert.equal(h.shown(f).text, "Hello there, how is the quest going?");
  for (let i = 0; i < 4 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
  assert.equal(h.stage(f), STAGE.GILDED);
  assert.equal(count(f, ITEM.RADIMUS_NOTES_COMPLETE), 1);
});

// ---- Radimus Erkle: training ---------------------------------------------------------------------------------

const MENUS = [
  "* Attack *|* Defence * |* Strength * |--- Go to Skill Menu 2 ----",
  "* Hitpoints * |* Prayer * |* Magic *|--- Go to Skill Menu 3 ----",
  "* Woodcutting * |* Crafting * |* Smithing * |--- Go to Skill Menu 4 ----",
  "* Herblore *|* Agility *|* Thieving *|--- Go to Skill Menu 1 ----",
];
const norm = (text) => text.replace(/\s+/g, " ").replace(/ \|/g, "|").trim();
const menuText = (f) => norm(h.shown(f)?.text ?? "");

test("Radimus in the guild: 'No' waits; 'Yes' offers four skills over four menus that lead round (t8320-8362)", async (t) => {
  const f = actor(t, { stage: STAGE.RETURNED, at: HALL });
  const npc = h.spawn(f, NPC.RADIMUS_GUILD, HALL);
  await h.talk(f, npc);
  assert.equal(current(f).getNpcId(), NPC.RADIMUS_GUILD);
  await until(f, "Yes, I'll train now.|No, I've got something else to do at the moment.");
  await h.choose(f, "No, I've got something else to do at the moment.");
  const lines = [];
  for (let i = 0; i < 10 && h.shown(f); i++) { lines.push(`${h.shown(f).who}: ${h.shown(f).text}`); await h.continueLine(f); }
  assert.equal(lines.length, 3, lines.join(" / "));
  assert.equal(lines[0], "PLAYER: No, I've got something else to do at the moment.");
  assert.equal(lines[1].startsWith(`${RADIMUS}: Very well. Return when you are able`), true, lines[1]);
  assert.equal(lines[2].startsWith(`${RADIMUS}: Now, please excuse me for a while`), true, lines[2]);
  assert.equal(h.stage(f), STAGE.RETURNED);

  await h.talk(f, npc);
  await until(f, "Yes, I'll train now.|No, I've got something else to do at the moment.");
  await h.choose(f, "Yes, I'll train now.");
  // t8340: straight to his line, no player line.
  assert.equal(h.shown(f).text, "You can choose four skills to increase your abilities in.");
  assert.equal(h.shown(f).who, RADIMUS);
  await h.continueLine(f);
  for (let i = 0; i < 4; i++) {
    assert.equal(menuText(f), norm(MENUS[i]), `menu ${i + 1}`);
    await h.choose(f, MultiChatboxPromptOptions(f).at(-1));
  }
  assert.equal(menuText(f), norm(MENUS[0]), "menu 4 leads back to menu 1");
});
const MultiChatboxPromptOptions = (f) => h.MultiChatboxPrompt.getPending(f.player).options;
const pick = (f, word) => MultiChatboxPromptOptions(f).find((option) => option.includes(word));

test("Radimus in the guild: four claims of 30,000 XP, the count going down, then the quest completes on his last line's continue (t8362-8401)", async (t) => {
  const f = actor(t, { stage: STAGE.RETURNED, at: HALL });
  const npc = h.spawn(f, NPC.RADIMUS_GUILD, HALL);
  const before = { HERBLORE: xp(f, "HERBLORE"), ATTACK: xp(f, "ATTACK") };
  await h.talk(f, npc);
  await until(f, "Yes, I'll train now.");
  await h.choose(f, "Yes, I'll train now.");
  await h.continueLine(f);
  for (let i = 0; i < 3; i++) await h.choose(f, MultiChatboxPromptOptions(f).at(-1));
  await h.choose(f, pick(f, "Herblore"));
  // t8363: on the click's tick.
  assert.equal(h.stage(f), STAGE.TRAINED_1);
  assert.equal(xp(f, "HERBLORE") - before.HERBLORE, 30000);
  assert.deepEqual([h.shown(f).who, h.shown(f).text], [MESBOX, "The training increases your Herblore experience."]);
  await h.continueLine(f);
  assert.equal(h.shown(f), null, "the chat closes (t8365)");
  h.tick(f);
  // t8366: a tick later.
  assert.equal(h.shown(f).text, "You can choose three skills to increase your abilities in.");
  await h.continueLine(f);
  assert.equal(menuText(f), norm(MENUS[0]));
  // The same skill may be chosen again (Wiki).
  const words = ["two skills", "one skill "];
  for (const expected of [STAGE.TRAINED_2, STAGE.TRAINED_3]) {
    await h.choose(f, pick(f, "Attack"));
    assert.equal(h.stage(f), expected);
    await h.continueLine(f);
    h.tick(f);
    assert.equal(h.shown(f).text, `You can choose ${words.shift()}to increase your abilities in.`.replace("skillsto", "skills to"));
    await h.continueLine(f);
  }
  await h.choose(f, pick(f, "Attack"));
  assert.equal(h.stage(f), STAGE.TRAINED_4);
  assert.equal(xp(f, "ATTACK") - before.ATTACK, 90000);
  assert.equal(h.quest().isComplete(f.player), false, "not on the fourth claim (t8398)");
  await h.continueLine(f);
  h.tick(f);
  assert.equal(h.shown(f).text, "Right, that's all the training I can offer you. I hope you're happy with your new skills. Do feel free to explore the rest of the building.");
  assert.equal(h.stage(f), STAGE.TRAINED_4);
  await h.continueLine(f);
  // t8401
  assert.equal(h.stage(f), STAGE.COMPLETE);
  assert.equal(h.quest().isComplete(f.player), true);
  assert.equal(Talk.complete(f.player), false, "once");
});

test("Radimus in the guild: a player who left mid-training is offered what is left; at 70 only his last line", async (t) => {
  const f = actor(t, { stage: STAGE.TRAINED_2, at: HALL });
  const npc = h.spawn(f, NPC.RADIMUS_GUILD, HALL);
  await h.talk(f, npc);
  await until(f, "Yes, I'll train now.");
  await h.choose(f, "Yes, I'll train now.");
  assert.equal(h.shown(f).text, "You can choose two skills to increase your abilities in.");
  assert.equal(current(f).getNpcId(), NPC.RADIMUS);

  const g = actor(t, { stage: STAGE.TRAINED_4, at: HALL });
  const xpBefore = xp(g, "ATTACK");
  await h.talk(g, npc);
  assert.equal(h.shown(g).text.startsWith("Right, that's all the training I can offer you."), true);
  await h.continueLine(g);
  assert.equal(h.stage(g), STAGE.COMPLETE);
  assert.equal(xp(g, "ATTACK"), xpBefore);
});

test("Radimus between two claims: \"Hello again!\" and the Yes/No, not the welcome to the hall (fa746e61 t8632-8637, t8656-8660, t8679-8683)", async (t) => {
  for (const stage of [STAGE.TRAINED_1, STAGE.TRAINED_2, STAGE.TRAINED_3]) {
    const f = actor(t, { stage, at: HALL });
    const npc = h.spawn(f, NPC.RADIMUS_GUILD, HALL);
    await h.talk(f, npc);
    assert.deepEqual([h.shown(f).who, h.shown(f).text, current(f).getNpcId(), Number(current(f).expression?.getAnimation?.() ?? current(f).expression)],
      [RADIMUS, "Hello again! Would you like to continue with your training?", NPC.RADIMUS_GUILD, 589]);
    await h.continueLine(f);
    assert.deepEqual([h.shown(f).title, h.shown(f).text], ["Select an option", "Yes, I'll train now.|No, I've got something else to do at the moment."]);
    await h.choose(f, "No, I've got something else to do at the moment.");
    assert.equal(h.shown(f).who, "PLAYER");
    await h.continueLine(f);
    assert.ok(h.shown(f).text.startsWith("Very well. Return when you are able"));
    assert.equal(h.stage(f), stage);
  }
  // Before the first claim he still welcomes the player to the hall (t8320, fa746e61 t8602).
  const f = actor(t, { stage: STAGE.RETURNED, at: HALL });
  await h.talk(f, h.spawn(f, NPC.RADIMUS_GUILD, HALL));
  assert.ok(h.shown(f).text.startsWith("Welcome to the Legends' Guild Main Hall."), h.shown(f).text);
});

test("a claim needs the menu's own stage: a stale skill click after the fourth claim gives nothing", async (t) => {
  const f = actor(t, { stage: STAGE.TRAINED_3, at: HALL });
  const npc = h.spawn(f, NPC.RADIMUS_GUILD, HALL);
  await h.talk(f, npc);
  await until(f, "Yes, I'll train now.");
  await h.choose(f, "Yes, I'll train now.");
  await h.continueLine(f);
  const pending = h.MultiChatboxPrompt.getPending(f.player);
  h.quest().setStage(f.player, STAGE.TRAINED_4);
  const before = xp(f, "ATTACK");
  assert.ok(pending);
  await h.choose(f, pick(f, "Attack"));
  assert.equal(xp(f, "ATTACK"), before);
  assert.equal(h.stage(f), STAGE.TRAINED_4);
});

// ---- saved-state migration ---------------------------------------------------------------------------------

test("migrate: an old save finished at 70 becomes 75 with no second reward; a 70 reached here stays 70", async (t) => {
  const old = actor(t, { stage: STAGE.TRAINED_4, at: HALL });
  const points = old.player.getQuestPoints?.() ?? null;
  const from = old.calls.length;
  assert.equal(Talk.migrate(old.player), true);
  assert.equal(h.stage(old), STAGE.COMPLETE);
  assert.equal(old.player.getQuestPoints?.() ?? null, points, "no quest points again");
  assert.deepEqual(old.messages.filter((m) => /completed|Congratulations/i.test(m.text)), [], "no completion message");
  assert.equal(old.calls.slice(from).some((c) => c.name === "sendSubInterface" && c.args.includes(153)), false, "no scroll");
  assert.equal(Talk.migrate(old.player), false, "once");

  // A player who trains under this schema and logs out before the last line.
  const f = actor(t, { stage: STAGE.TRAINED_3, at: HALL });
  assert.equal(Talk.migrate(f.player), false, "marked at the first login");
  const npc = h.spawn(f, NPC.RADIMUS_GUILD, HALL);
  await h.talk(f, npc);
  await until(f, "Yes, I'll train now.");
  await h.choose(f, "Yes, I'll train now.");
  await h.continueLine(f);
  await h.choose(f, pick(f, "Attack"));
  assert.equal(h.stage(f), STAGE.TRAINED_4);
  assert.equal(Talk.migrate(f.player), false);
  assert.equal(h.stage(f), STAGE.TRAINED_4, "still owed his last line and the scroll");

  // Other stages are only marked.
  const g = actor(t, { stage: STAGE.GILDED });
  assert.equal(Talk.migrate(g.player), false);
  assert.equal(h.stage(g), STAGE.GILDED);
  assert.equal(g.player.getAttribute(Talk.SCHEMA_ATTRIBUTE), 1);
});

// ---- Radimus Erkle: after the quest ------------------------------------------------------------------------

test("Radimus after the quest: the question and its three answers (t8417-8430)", async (t) => {
  const f = actor(t, { stage: STAGE.COMPLETE, at: HALL });
  const npc = h.spawn(f, NPC.RADIMUS_GUILD, HALL);
  for (const answer of ["It's legendary.", "It's okay.", "It's kind of lame."]) {
    const lines = await h.converse(f, () => h.talk(f, npc), [answer]);
    assert.deepEqual(lines, [
      `${RADIMUS}: Hello there! How are you enjoying the Legends' Guild?`,
      "MENU[Select an option]: It's legendary.|It's okay.|It's kind of lame.|Have you got anything for me?",
      `PLAYER: ${answer}`,
      `${RADIMUS}: That's nice. If you'll excuse me, I have other matters to attend to. Please feel free to explore the rest of the building.`,
    ]);
    assert.equal(h.shown(f), null);
  }
});

test("Radimus after the quest: a displaced or covered quantity menu gives no daggers", async (t) => {
  for (const how of ["shift", "bank", "prompt", "chat"]) {
    const f = actor(t, { stage: STAGE.COMPLETE, at: HALL });
    const npc = h.spawn(f, NPC.RADIMUS_GUILD, HALL);
    await h.talk(f, npc);
    await h.continueLine(f);
    await h.choose(f, "Have you got anything for me?");
    await until(f, "Radimus shows you a familiar-looking dark dagger.");
    await h.continueLine(f);
    assert.ok(f.player.getCreationMenu());
    const sender = f.player.getPacketSender();
    if (how === "shift") f.player.setLocation(new h.core.Location(HALL[0] + 1, HALL[1], 0));
    if (how === "bank") f.player.getBank(0).open();
    if (how === "prompt") {
      f.player.setEnteredAmountAction({ execute() {} });
      sender.sendEnterAmountPrompt("How many?");
    }
    if (how === "chat") h.core.StatementDialogue.send(f.player, "Another feature.");
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (CREATION_MENU_GROUP_ID << 16) | CREATION_MENU_FIRST_ITEM_COMPONENT, childIndex: 1 }]);
    h.tick(f);
    assert.equal(count(f, ITEM.DARK_DAGGER), 0, how);
    if (how === "bank") assert.equal(f.player.getInterfaceId(), 12);
    if (how === "prompt") assert.ok(sender.hasInputPrompt());
    if (how === "chat") assert.equal(sender.getChatboxGroupId(), 229);
  }
});

test("Radimus after the quest: the dark dagger, by the 'How many would you like?' menu (t8431-8445)", async (t) => {
  const f = actor(t, { stage: STAGE.COMPLETE, at: HALL });
  const npc = h.spawn(f, NPC.RADIMUS_GUILD, HALL);
  await h.talk(f, npc);
  await h.continueLine(f);
  await h.choose(f, "Have you got anything for me?");
  await until(f, "Radimus shows you a familiar-looking dark dagger.");
  assert.equal(h.shown(f).who, OBJBOX);
  await h.continueLine(f);
  const setup = f.player.getCreationMenu?.();
  assert.ok(setup, "the skillmulti is open");
  assert.equal(setup.getTitle(), "How many would you like?");
  assert.deepEqual(setup.getItems?.() ?? [ITEM.DARK_DAGGER], [ITEM.DARK_DAGGER]);
  assert.equal(count(f, ITEM.DARK_DAGGER), 0);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (CREATION_MENU_GROUP_ID << 16) | CREATION_MENU_FIRST_ITEM_COMPONENT, childIndex: 1 }]);
  h.tick(f);
  assert.equal(count(f, ITEM.DARK_DAGGER), 1);
  assert.deepEqual([h.shown(f).who, h.shown(f).text], [OBJBOX, "Radimus gives you another dagger."]);
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
});

// ---- the jungle foresters ------------------------------------------------------------------------------------

test("forester: Talk-to plays the recorded conversation for either forester (t893-920)", async (t) => {
  const f = actor(t, { stage: STAGE.MAPPED, at: JUNGLE, items: [ITEM.RADIMUS_NOTES_COMPLETE] });
  const npc = h.spawn(f, NPC.FORESTER_F, JUNGLE);
  await h.talk(f, npc);
  assert.equal(h.shown(f).who, FORESTER);
  const lines = [];
  for (let i = 0; i < 40 && h.shown(f) && h.shown(f).who !== "menu"; i++) { lines.push(h.shown(f)); await h.continueLine(f); }
  assert.equal(lines.length >= 1, true);
  assert.equal(h.stage(f), STAGE.MAPPED, "talking alone gives nothing");
  assert.equal(count(f, ITEM.BULLROARER), 0);
});

test("forester: the completed notes used on her; the bullroarer and stage 3 on the hand-over box's continue (t960-1020)", async (t) => {
  const f = actor(t, { stage: STAGE.MAPPED, at: JUNGLE, items: [ITEM.RADIMUS_NOTES_COMPLETE] });
  const npc = h.spawn(f, NPC.FORESTER_F, JUNGLE);
  await useOn(f, ITEM.RADIMUS_NOTES_COMPLETE, npc);
  assert.deepEqual([h.shown(f).who, h.shown(f).text], [OBJBOX, "You show the completed map of Kharazi Jungle to the Forester."]);
  await until(f, "Go ahead, make a copy!|You'll give me your what in return?|Sorry, I'm busy questing.");
  await h.choose(f, "You'll give me your what in return?");
  await until(f, "My Bullroarer! Look.");
  await h.continueLine(f);
  assert.equal(h.shown(f).who, OBJBOX, "the bullroarer's description is an objectbox");
  assert.equal(current(f).getItemId?.() ?? current(f).itemId, ITEM.BULLROARER);
  await until(f, "Go ahead, make a copy!|Sorry, I'm busy questing.");
  await h.choose(f, "Go ahead, make a copy!");
  await until(f, "The Jungle Forester takes out a scrap of parchment");
  assert.deepEqual([h.shown(f).who, h.shown(f).text], [MESBOX, "The Jungle Forester takes out a scrap of parchment and some charcoal. She studiously renders another copy of your map."]);
  await until(f, "She takes out a strange looking object and hands it to you.");
  assert.equal(h.shown(f).who, OBJBOX);
  assert.equal(h.stage(f), STAGE.MAPPED);
  assert.equal(count(f, ITEM.BULLROARER), 0);
  await h.continueLine(f);
  // t1018
  assert.equal(h.stage(f), STAGE.BULLROARER);
  assert.equal(count(f, ITEM.BULLROARER), 1);
  assert.equal(h.shown(f).text.startsWith("That's a Bullroarer"), true);
  assert.equal(count(f, ITEM.RADIMUS_NOTES_COMPLETE), 1, "she copies the map, the player keeps it");
});

test("forester: every option of every menu is answered by the forester and starts with the player's line (Wiki)", async (t) => {
  let f = null;
  const toMenu = async () => { for (let i = 0; i < 12 && h.shown(f) && h.shown(f).who !== "menu"; i++) await h.continueLine(f); };
  const walk = async (path) => {
    f = actor(t, { stage: STAGE.STARTED, at: JUNGLE, items: [ITEM.RADIMUS_NOTES] });
    await h.talk(f, h.spawn(f, NPC.FORESTER_F, JUNGLE));
    await toMenu(); for (const option of path) { await h.choose(f, option); await toMenu(); } };
  const menuNow = () => (h.shown(f)?.who === "menu" ? h.shown(f).text.split("|") : null);
  const seen = new Set();
  const queue = [[]];
  let thanked = 0;
  while (queue.length) {
    const path = queue.shift();
    await walk(path);
    const menu = menuNow();
    if (!menu || seen.has(menu.join("|"))) continue;
    seen.add(menu.join("|"));
    for (const option of menu) {
      await walk(path);
      await h.choose(f, option);
      const said = [];
      for (let i = 0; i < 12 && h.shown(f) && h.shown(f).who !== "menu"; i++) { said.push(h.shown(f)); await h.continueLine(f); }
      const where = `${path.join(" > ")} > ${option}`;
      assert.ok(said.length >= 2, `${where}: ${JSON.stringify(said)}`);
      assert.notEqual(said[0].who, FORESTER, `${where}: the player speaks first`);
      for (const line of said.slice(1)) assert.ok(line.who === FORESTER || line.who === said[0].who, `${where}: ${JSON.stringify(line)}`);
      if (/^ok(ay)?,? thanks\.$/i.test(option)) { thanked++; assert.match(said[1].text, /You're welcome! See you/); }
      queue.push([...path, option]);
    }
  }
  assert.ok(seen.size >= 5 && thanked >= 4, `${seen.size} menus, ${thanked} thanks`);
});

test("forester: the male forester's narration says He; declining gives nothing", async (t) => {
  const f = actor(t, { stage: STAGE.MAPPED, at: JUNGLE, items: [ITEM.RADIMUS_NOTES_COMPLETE] });
  const npc = h.spawn(f, NPC.FORESTER_M, JUNGLE);
  await useOn(f, ITEM.RADIMUS_NOTES_COMPLETE, npc);
  await until(f, "Go ahead, make a copy!");
  await h.choose(f, "Sorry, I'm busy questing.");
  for (let i = 0; i < 10 && h.shown(f); i++) await h.continueLine(f);
  assert.equal(h.stage(f), STAGE.MAPPED);
  assert.equal(count(f, ITEM.BULLROARER), 0);

  await useOn(f, ITEM.RADIMUS_NOTES_COMPLETE, npc);
  await until(f, "Go ahead, make a copy!");
  await h.choose(f, "Go ahead, make a copy!");
  await until(f, "The Jungle Forester takes out a scrap of parchment");
  assert.equal(h.shown(f).text.includes("He studiously renders"), true);
  await until(f, "He takes out a strange looking object and hands it to you.");
});

test("forester: the notes again with a bullroarer give no second one; without one during the quest she gives another (Wiki)", async (t) => {
  const f = actor(t, { stage: STAGE.BULLROARER, at: JUNGLE, items: [ITEM.RADIMUS_NOTES_COMPLETE, ITEM.BULLROARER] });
  const npc = h.spawn(f, NPC.FORESTER_F, JUNGLE);
  await h.converse(f, () => useOn(f, ITEM.RADIMUS_NOTES_COMPLETE, npc), []);
  assert.equal(count(f, ITEM.BULLROARER), 1);
  assert.equal(f.said.some((s) => s.text.startsWith("Go ahead, make a copy!")), false);

  const g = actor(t, { stage: STAGE.BULLROARER + 5, at: JUNGLE, items: [ITEM.RADIMUS_NOTES_COMPLETE] });
  await useOn(g, ITEM.RADIMUS_NOTES_COMPLETE, npc);
  await until(g, "Go ahead, make a copy!");
  await h.choose(g, "Go ahead, make a copy!");
  await until(g, "She takes out a strange looking object");
  await h.continueLine(g);
  assert.equal(count(g, ITEM.BULLROARER), 1);
  assert.equal(h.stage(g), STAGE.BULLROARER + 5, "the stage never goes back");
});

test("forester: another item gets the Wiki's refusal; an oomlie wrap buys a lost bullroarer back", async (t) => {
  const f = actor(t, { stage: STAGE.MAPPED, at: JUNGLE, items: [ITEM.CHARCOAL] });
  const npc = h.spawn(f, NPC.FORESTER_F, JUNGLE);
  const lines = await h.converse(f, () => useOn(f, ITEM.CHARCOAL, npc), []);
  assert.deepEqual(lines, [`${FORESTER}: Sorry, but I have no use for that.`]);
  assert.equal(count(f, ITEM.CHARCOAL), 1);

  const WRAP = 2343;
  const g = actor(t, { stage: STAGE.BULLROARER, at: JUNGLE, items: [WRAP] });
  const trade = await h.converse(g, () => useOn(g, WRAP, npc), ["Yes"]);
  assert.equal(trade[0], "MENU[Trade your Oomlie Wrap for a Bullroarer?]: Yes|No");
  assert.equal(count(g, WRAP), 0);
  assert.equal(count(g, ITEM.BULLROARER), 1);

  // Before the quest has given one, a wrap is any other item.
  const e = actor(t, { stage: STAGE.MAPPED, at: JUNGLE, items: [WRAP] });
  await h.converse(e, () => useOn(e, WRAP, npc), []);
  assert.equal(count(e, WRAP), 1);
  assert.equal(count(e, ITEM.BULLROARER), 0);
});

test("forester: hears a bullroarer swung outside the jungle and says so, once, with no message of her own (Wiki)", async (t) => {
  const f = actor(t, { stage: STAGE.BULLROARER, at: JUNGLE, items: [ITEM.BULLROARER] });
  const npc = h.spawn(f, NPC.FORESTER_F, JUNGLE);
  const lines = await h.converse(f, async () => { assert.equal(common.units.talk.foresterHearsBullroarer(f.player, npc), true); h.tick(f); }, []);
  assert.deepEqual(lines, [`${FORESTER}: You'll have better luck getting someone's attention if you use it in the jungle.`]);
  assert.deepEqual(game(f), [], "the swing's messages are the Jungle unit's");
  assert.equal(h.shown(f), null);
  assert.equal(h.stage(f), STAGE.BULLROARER);
  // Not over another chat, and not for an NPC that is no forester.
  await h.talk(f, npc);
  assert.equal(common.units.talk.foresterHearsBullroarer(f.player, npc), false);
  assert.equal(common.units.talk.foresterHearsBullroarer(f.player, h.spawn(f, NPC.GUARD_1, JUNGLE)), false);
});

// ---- the cupboard in Radimus's hut ----------------------------------------------------------------------------

test("cupboard: opens, and a search gives one machete (Wiki); none with one held, none with a full backpack, none for a member", async (t) => {
  const { CUPBOARD } = Talk;
  const tile = CUPBOARD.TILE;
  const f = actor(t, { stage: STAGE.STARTED, at: [2724, 3369, 0] });
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  await f.connection.dispatch([{ type: "object_option", id: CUPBOARD.CLOSED, x: tile[0], y: tile[1], clickType: 1 }]);
  for (let i = 0; i < 6; i++) h.tick(f);
  assert.equal(f.animations.some((a) => a.id === Talk.CUPBOARD_FX.OPEN_ANIM), true, "the opening animation");
  const open = core.MapObjects.get(CUPBOARD.OPEN, new core.Location(...tile), null);
  assert.ok(open, "the open cupboard stands there");
  t.after(() => {
    const now = core.MapObjects.get(CUPBOARD.OPEN, new core.Location(...tile), null);
    if (now) core.ObjectManager.replaceInPlace(now, new core.GameObject(CUPBOARD.CLOSED, now.getLocation().clone(), now.getType(), now.getFace(), null));
  });
  const search = core.ObjectDefinition.forId(CUPBOARD.OPEN).getInteractions?.() ?? core.ObjectDefinition.forId(CUPBOARD.OPEN).getActions?.();
  const searchClick = search.indexOf("Search") + 1;
  assert.equal(searchClick > 0, true);

  await h.clickObject(f, CUPBOARD.OPEN, tile, searchClick);
  assert.equal(h.shown(f).who, OBJBOX);
  assert.equal(count(f, ITEM.MACHETE), 1);
  await h.continueLine(f);
  await h.clickObject(f, CUPBOARD.OPEN, tile, searchClick);
  assert.equal(h.shown(f).who, MESBOX);
  assert.equal(count(f, ITEM.MACHETE), 1, "no second machete");
  await h.continueLine(f);

  const full = actor(t, { stage: STAGE.STARTED, at: [2724, 3369, 0], items: Array(28).fill(ITEM.PAPYRUS + 0).map(() => 1925) });
  assert.equal(full.player.getInventory().getFreeSlots(), 0);
  await h.clickObject(full, CUPBOARD.OPEN, tile, searchClick);
  assert.ok(h.shown(full));
  assert.equal(count(full, ITEM.MACHETE), 0);

  const member = actor(t, { stage: STAGE.COMPLETE, at: [2724, 3369, 0] });
  await h.clickObject(member, CUPBOARD.OPEN, tile, searchClick);
  assert.equal(h.shown(member).who, RADIMUS);
  for (let i = 0; i < 6 && h.shown(member); i++) await h.continueLine(member);
  assert.equal(count(member, ITEM.MACHETE), 0);
});

// ---- chathead animations ---------------------------------------------------------------------------------------

test("lines carry their recorded chathead animation (data/lines.json)", async (t) => {
  const lines = require("../plugins/quests/legendsquest/data/lines.json").lines;
  const f = actor(t, { stage: STAGE.STARTED, items: [ITEM.RADIMUS_NOTES] });
  const npc = h.spawn(f, NPC.RADIMUS_HUT, HUT);
  await h.talk(f, npc);
  const expected = lines["Radimus Erkle|Hello there, how is the quest going?"];
  assert.equal(Number.isInteger(expected), true);
  const expression = current(f).expression ?? current(f).getExpression?.();
  assert.equal(expression?.getAnimationId?.() ?? expression?.animationId ?? expression, expected);
});
