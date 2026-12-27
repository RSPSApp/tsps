// Run after `yarn build`: node --test tests/witchs-house-capture.test.cjs
//
// Witch's House against its public recordings (docs/quests/witchs-house/README.md). Real Player, PlayerSession and
// ClientConnection, the real plugins, cache and map; the clicks under test are packets and every tick is World.process. No
// client ran. The fixtures set the stage, the levels, the items and the starting tile, and kill the experiment, by hand.
// Recordings are named by their first letters: bbe, ef3, b02, cc7, 4df, b1b and bf3 on rsprox.com, 3246 on rsprox.net.
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { PlayerDialogue } = require("../dist/game/model/dialogues/entries/impl/PlayerDialogue");
const { CreationMenu } = require("../dist/game/model/menu/CreationMenu");
const { encodeProjectiles, encodeSound } = require("../dist/net/protocol/ClientProtocol");
const Noticeboard = require("../plugins/skills/shootingstars/Noticeboard.ShootingStars");

const FORMS = [3996, 3997, 3998, 3999], BOY = 3994, NORA = 3995, MOUSE = 4000;
const TABLET = 8007, BALL = 2407, DOOR_KEY = 2409, MAGNET = 2410, SHED_KEY = 2411, CHEESE = 1985, LEATHER_GLOVES = 1059;
const POT = [2867, 2900, 3474], CUPBOARD = [2868, 2898, 9873], OPEN_CUPBOARD = 2869, FOUNTAIN = [2864, 2909, 3470], GATE = [2865, 2902, 9874], SHED_DOOR = [2863, 2934, 3463];
const BACK_DOOR = [2862, 2901, 3465], HOLE = [2870, 2903, 3466], MODAL = 153;
const BY_BOY = [2928, 3455, 0], IN_SHED = [2934, 3463, 0], SHED_SOUTH = [2936, 3459, 0], ON_HOLE = [2903, 3466, 0], BY_CUPBOARD = [2899, 9874, 0];
const MAIN_TARGET = (161 << 16) | 16, FRIENDS_SETUP = 94, WHIP = 4151;
let core;
const areaSounds = [];

before(async () => {
  Noticeboard.resetForTests(); // in memory, so a star landing writes no save
  h.key = "witchs_house";
  await h.setup([[2928, 3456], [2903, 3466], [2898, 9873], [2935, 3462], [3222, 3218]], { definitions: true });
  core = h.core;
  const play = core.Sounds.playAreaSound.bind(core.Sounds);
  core.Sounds.playAreaSound = (options) => { areaSounds.push(options); return play(options); };
});
after(() => h.teardown());

function actor(t, { stage = 0, items = [], at, level = 90 }) {
  const f = h.actor(t, { at, stage, items, done: [], attributes: { "account:onboarded": true } });
  const skills = f.player.getSkillManager();
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.HITPOINTS, core.Skill.MAGIC]) skills.setMaxLevels(skill, level, false).setCurrentLevels(skill, level, false);
  f.player.getSession().setTurnPacketProcessor(() => {
    const { first } = f;
    f.first = null;
    first?.();
    f.connection.processTurnPackets();
  });
  f.seen = [];
  const sender = f.player.getPacketSender();
  const note = (target, name, pick) => {
    const original = target[name].bind(target);
    target[name] = (...args) => { f.seen.push([f.tick, name, ...pick(...args)]); return original(...args); };
  };
  note(f.player, "performAnimation", (a) => [a.getId(), a.getDelay()]);
  note(sender, "sendSoundEffect", (id, _loops, delay) => [id, delay]);
  note(sender, "sendJingle", (...args) => args);
  note(sender, "sendInterfacePosition", (...args) => args);
  note(sender, "sendInterfaceAnimation", (widget, id) => [widget >>> 16, id]);
  f.frames = [];
  const session = f.player.getSession(), sendFrame = session.sendClientPacket.bind(session);
  session.sendClientPacket = (frame) => { f.frames.push([f.tick, Buffer.from(frame)]); return sendFrame(frame); };
  t.after(() => { for (const npc of own(f)) core.World.getNpcs().remove(npc); });
  go(f, 2);
  return f;
}

function go(f, count = 1) { for (let i = 0; i < count; i++) { f.tick++; core.World.process(); } }
/**
 * Sends a click, which the next tick reads. The tick runs its tasks before that, so what has to come between them, in the same
 * turn as the click, goes in `f.first`.
 */
const send = (f, packet) => f.connection.dispatch([packet]);
const stage = (f) => h.quest().getStage(f.player);
const tile = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];
/** Where it came out: it wanders from its first tick on. */
const home = (npc) => [npc.getSpawnPosition().getX(), npc.getSpawnPosition().getY()];
const of = (f, name, from = 0) => f.seen.filter((s) => s[1] === name && s[0] >= from).map(([tick, , ...rest]) => [tick, ...rest]);
const texts = (f, from = 0) => f.messages.filter((m) => m.tick >= from).map((m) => m.text);
const says = (f, text) => f.messages.filter((m) => String(m.text).includes(text)).map((m) => m.tick);
const own = (f, ids = [...FORMS, MOUSE]) => [...core.World.getNpcs()].filter((n) => n && ids.includes(n.getId()) && n.getOwner?.() === f.player && n.isRegistered());
const count = (f, id) => f.player.getInventory().getAmount(id);
const box = (f) => h.shown(f)?.text ?? null;
const clickLoc = (f, [id, x, y], clickType = 1) => send(f, { type: "object_option", id, x, y, clickType });
const useOnLoc = (f, itemId, [objectId, x, y], slot = f.player.getInventory().getSlotForItemId(itemId)) => send(f, { type: "item_on_object", objectId, x, y, itemId, slot, widgetId: 149 << 16 });
const drop = (f, itemId, slot = f.player.getInventory().getSlotForItemId(itemId)) => send(f, { type: "inventory_action", itemId, slot, widgetId: 149 << 16, option: "Drop" });
const chatbox = (f) => f.player.getPacketSender().getChatboxGroupId();
const goOn = (f, group = chatbox(f)) => send(f, { type: "dialogue_continue", widgetId: (group << 16) | ({ 217: 5, 231: 5, 229: 4 }[group] ?? 0), childIndex: -1 });
const removals = (f) => f.calls.filter((call) => call.name === "sendInterfaceRemoval").length;
const useOn = (f, itemId, npc, slot = f.player.getInventory().getSlotForItemId(itemId)) => send(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot, widgetId: 149 << 16 });
const teleTo = (f, at) => f.player.moveTo(new core.Location(at[0], at[1], at[2] ?? 0));
const pickAt = (f, childIndex) => send(f, { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex });
const pick = (f, option) => pickAt(f, h.MultiChatboxPrompt.getPending(f.player).options.indexOf(option) + 1);
function until(f, done, what, limit = 25) { for (let i = 0; i < limit; i++) { if (done()) return; go(f); } assert.fail(`${what} within ${limit} ticks`); }

async function talkToBoy(f) {
  const boy = f.boy ??= h.spawn(f, BOY, [2928, 3456, 0]);
  await send(f, { type: "npc_option", index: boy.getIndex(), clickType: 1 });
  until(f, () => box(f), "the Boy's first line");
}
/** Goes on until this line, box or menu is up. */
async function talkUntil(f, text) {
  for (let i = 0; i < 20; i++) {
    const shown = h.shown(f);
    assert.ok(shown, `the talk ended before "${text}"`);
    if (shown.text.includes(text)) return;
    if (shown.who === "menu") await pick(f, shown.text.split("|")[0]); else await goOn(f);
    go(f);
  }
  assert.fail(`never "${text}"`);
}
const heads = (f) => of(f, "sendInterfaceAnimation").filter(([, group]) => group === 217 || group === 231).map(([, , id]) => id);

/** What another feature opens over whatever is up, as they do it: a box sent on its own, and a menu. */
const OTHERS = {
  193: (f) => core.ItemStatementDialogue.send(f.player, CHEESE, "Somebody else's box."),
  217: (f) => PlayerDialogue.send(f.player, "Somebody else's box.", 588),
  229: (f) => core.StatementDialogue.send(f.player, "Somebody else's box."),
  231: (f) => new core.NpcDialogue(0, BOY, "Somebody else's box.", "Boy", 588).send(f.player),
  219: (f) => h.PM.createApi("WitchsHouseTest").sendMultiChatboxPrompt(f.player, "Somebody else's menu", "One", () => { f.picked = (f.picked ?? 0) + 1; }, "Two", () => {}),
};

test("the start: varp 226, the message and the player's answer on one tick, with the recorded heads (bbe t327)", async (t) => {
  const f = actor(t, { at: BY_BOY });
  await talkToBoy(f);
  await talkUntil(f, "The boy sobs.");
  await talkUntil(f, "Yes.|No.");
  assert.equal(stage(f), 0);
  const from = f.tick + 1;
  await pick(f, "Yes.");
  go(f);
  assert.equal(stage(f), 1);
  assert.equal(box(f), "Ok, I'll see what I can do.");
  assert.deepEqual(texts(f, from).filter((text) => /new quest/.test(text)).length, 1);
  assert.match(texts(f, from)[0], /^You've started a new quest: .*Witch's House/);
  await goOn(f); go(f);
  assert.equal(box(f), "Thanks, mister!");
  assert.deepEqual(heads(f), [567, 554, 613, 588, 567]);
  await goOn(f); go(f);
  assert.equal(box(f), null);
  await talkToBoy(f);
  await talkUntil(f, "Well, it's in the shed in that garden.");
  assert.deepEqual(heads(f).slice(5), [554, 610, 614], "b02 t6040-6046, 4df t1078-1084");
  assert.equal(says(f, "new quest").length, 1, "said once");
});

test("the Boy after the quest, with the head recorded (3246 t347)", async (t) => {
  const f = actor(t, { at: BY_BOY, stage: 7 });
  await talkToBoy(f);
  assert.equal(box(f), "Thank you for getting my ball back!");
  assert.deepEqual(of(f, "sendInterfaceAnimation").map(([, ...a]) => a), [[231, 567]]);
});

test("the Boy's other two lines are message boxes as his sobs are", async (t) => {
  const f = actor(t, { at: BY_BOY });
  for (const [picks, line] of [[["Well if you're not going to answer, I'll go."], "The boy sniffs slightly."], [["What's the matter?", "No."], "The boy starts crying again."]]) {
    await talkToBoy(f);
    for (const option of picks) {
      await talkUntil(f, option.startsWith("What") || option.startsWith("Well") ? "What's the matter?|" : "Yes.|No.");
      await pick(f, option);
      go(f);
    }
    await talkUntil(f, line);
    assert.equal(chatbox(f), 229, line);
    await goOn(f); go(f);
    assert.deepEqual([box(f), stage(f)], [null, 0]);
  }
});

const LEFT = {
  "moved away": (f) => f.player.moveTo(new core.Location(3222, 3218, 0)),
  "in a teleport": (f) => core.TeleportHandler.teleport(f.player, new core.Location(3222, 3218, 0), core.TeleportType.NORMAL, false),
  "in a forced move": (f) => core.TaskManager.submit(new core.ForceMovementTask(f.player, 6, new core.ForceMovement(f.player.getLocation().clone(), new core.Location(0, -1, 0), 0, 170, 2, 0))),
  "dead": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
};
for (const [how, leave] of Object.entries(LEFT)) {
  test(`a talk continued ${how} starts nothing and hands nothing in`, async (t) => {
    const start = actor(t, { at: BY_BOY });
    await talkToBoy(start);
    await talkUntil(start, "Yes.|No.");
    await pick(start, "Yes.");
    start.first = () => leave(start);
    go(start, 2);
    assert.equal(stage(start), 0, "not started");

    const f = actor(t, { at: BY_BOY, stage: 6, items: [BALL] });
    await talkToBoy(f);
    await talkUntil(f, "Thank you so much!");
    await goOn(f);
    f.first = () => leave(f);
    go(f, 2);
    assert.equal(stage(f), 6, "not finished");
    if (how !== "dead") assert.equal(count(f, BALL), 1, "the ball is kept");
  });
}

/** Every kind of chatbox of the quest: where the player stands, what they have, and how it comes up. */
const OURS = {
  "the Boy's line": { at: BY_BOY, open: async (f) => { await talkToBoy(f); }, shows: "Hello young man." },
  "the Boy's message box": { at: BY_BOY, open: async (f) => { await talkToBoy(f); await talkUntil(f, "The boy sobs."); }, shows: "The boy sobs." },
  "the Boy's last box": { at: BY_BOY, open: async (f) => { await talkToBoy(f); await talkUntil(f, "What's the matter?|"); await pick(f, "Well if you're not going to answer, I'll go."); go(f); await talkUntil(f, "sniffs"); }, shows: "The boy sniffs slightly." },
  "the Boy's menu": { at: BY_BOY, open: async (f) => { await talkToBoy(f); await talkUntil(f, "Yes.|No."); }, shows: "Yes.|No." },
  "the hand-in": { at: BY_BOY, stage: 6, items: [BALL], open: async (f) => { await talkToBoy(f); await talkUntil(f, "Thank you so much!"); }, shows: "Thank you so much!" },
  "the pot": { at: [2900, 3473, 0], stage: 1, open: (f) => clickLoc(f, POT), shows: "under the flower pot" },
  "the fountain": { at: [2910, 3469, 0], stage: 5, open: (f) => clickLoc(f, FOUNTAIN, 2), shows: "Inside it you find a small key" },
  "the cupboard": { at: BY_CUPBOARD, stage: 1, open: async (f) => { await shutCupboard(f); await clickLoc(f, CUPBOARD); }, shows: "You find a magnet" },
  "the back door": { at: [2901, 3466, 0], stage: 1, open: (f) => clickLoc(f, BACK_DOOR), shows: "It's locked." },
  "the mouse": { at: [2903, 3467, 0], stage: 2, items: [CHEESE], open: (f) => useOnLoc(f, CHEESE, HOLE), shows: "A mouse runs out" },
  "the magnet": { at: [2903, 3467, 0], stage: 2, items: [CHEESE, MAGNET], open: async (f) => {
    await useOnLoc(f, CHEESE, HOLE);
    until(f, () => own(f).length, "the mouse");
    await useOn(f, MAGNET, own(f)[0]);
  }, shows: "You attach the magnet" },
};
/** Puts the actor back as they came and brings the box up again. */
async function reopen(f, ours) {
  const inventory = f.player.getInventory();
  h.quest().setStage(f.player, ours.stage ?? 0);
  for (const id of [BALL, DOOR_KEY, MAGNET, SHED_KEY, CHEESE]) inventory.deleteNumber(id, inventory.getAmount(id));
  for (const id of ours.items ?? []) inventory.add(new core.Item(id, 1), false);
  teleTo(f, ours.at);
  go(f, 2);
  await ours.open(f);
  until(f, () => box(f)?.includes(ours.shows), ours.shows);
}
const state = (f) => [stage(f), count(f, BALL)];

for (const [name, ours] of Object.entries(OURS)) {
  test(`${name}: any other box or menu over it is left alone and works, continued at once or later, with a main interface up too`, async (t) => {
    const f = actor(t, { at: ours.at, stage: ours.stage });
    const sender = f.player.getPacketSender();
    for (const [group, open] of Object.entries(OTHERS)) for (const wait of [0, 2]) {
      const what = `${group} ${wait ? "continued later" : "continued in the turn it opens"}`;
      await reopen(f, ours);
      const before = state(f);
      f.picked = 0;
      const from = removals(f);
      let said;
      const opens = () => { open(f); if (wait) sender.sendInterface(MODAL); said = f.messages.length; };
      if (wait) {
        opens();
        go(f, wait);
        assert.deepEqual([chatbox(f), removals(f)], [Number(group), from], `${what}: still up`);
      } else f.first = opens;
      if (group === "219") await pickAt(f, 1); else await goOn(f, Number(group));
      go(f);
      assert.equal(chatbox(f), -1, `${what}: its own Continue closes it, and nothing of the talk comes after`);
      assert.deepEqual([state(f), f.messages.slice(said)], [before, []], `${what}: nothing of the talk goes on`);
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
  "a make menu": [(f) => f.player.getPacketSender().sendCreationMenu(new CreationMenu("What would you like to make?", [CHEESE], { execute() {} })), (f) => f.player.getCreationMenu() != null && f.player.getPacketSender().isSubInterfaceOpen(270)],
  "an amount prompt": [(f) => { f.player.setEnteredAmountAction({ execute() {} }); f.player.getPacketSender().sendEnterAmountPrompt("How many?"); }, (f) => f.player.getPacketSender().hasInputPrompt()],
};
for (const [name, ours] of Object.entries(OURS)) {
  test(`${name}: a window opened over it ends it and stays open, continued at once or later`, async (t) => {
    const f = actor(t, { at: ours.at, stage: ours.stage });
    for (const [window, [open, up]] of Object.entries(WINDOWS)) for (const wait of [0, 2]) {
      const what = `${window}, ${wait ? "continued later" : "continued in the turn it opens"}`;
      await reopen(f, ours);
      const before = state(f), from = removals(f), group = chatbox(f);
      let said;
      const opens = () => { open(f); said = f.messages.length; };
      if (wait) {
        opens();
        go(f, wait);
        assert.deepEqual([up(f), f.player.getDialogueManager().isActive(), h.MultiChatboxPrompt.getPending(f.player)], [true, false, null], `${what}: the talk is over`);
      } else f.first = opens;
      if (group === 219) await pickAt(f, 1); else await goOn(f, group);
      go(f, 2);
      assert.deepEqual([state(f), f.messages.slice(said)], [before, []], `${what}: nothing of the talk goes on`);
      assert.ok(!f.player.getDialogueManager().isActive(), `${what}: no talk is left behind it`);
      // A menu picked as a prompt opens over it closes every interface itself, whoever's it is (MultiChatboxPrompt).
      if (group === 219 && !wait && window === "an amount prompt") assert.equal(removals(f) - from, 1, what);
      else assert.deepEqual([up(f), removals(f) - from], [true, 0], `${what}: it stays open`);
      f.player.getPacketSender().sendInterfaceRemoval();
    }
  });
}

test("a box of the quest that is the last one closes itself alone", async (t) => {
  for (const name of ["the Boy's last box", "the pot", "the fountain", "the cupboard", "the back door", "the mouse", "the magnet"]) {
    const f = actor(t, { at: OURS[name].at });
    await reopen(f, OURS[name]);
    const from = removals(f);
    await goOn(f);
    go(f);
    assert.deepEqual([chatbox(f), removals(f) - from], [-1, 0], name);
    assert.ok(!f.player.getDialogueManager().isActive(), name);
  }
});

test("the back door's words stay up for a player moved out of a talk with the Boy in the same turn", async (t) => {
  const at = [2901, 3466, 0], f = actor(t, { at, stage: 1 });
  f.boy = h.spawn(f, BOY, [2902, 3466, 0]); // beside the door, so that one turn has both
  await talkToBoy(f);
  f.first = () => {
    teleTo(f, at);
    f.player.setNeedsPlacement(false); // or the click waits for the next tick, when the talk has gone by itself
  };
  await clickLoc(f, BACK_DOOR);
  until(f, () => box(f)?.includes("It's locked."), "the door's words", 3);
  go(f, 3);
  assert.deepEqual([chatbox(f), box(f).includes("It's locked.")], [217, true]);
});

test("the hand-in: the ball's jingle and scroll (bbe t975)", async (t) => {
  const f = actor(t, { at: BY_BOY, stage: 6, items: [BALL, DOOR_KEY] });
  await talkToBoy(f);
  await talkUntil(f, "Thank you so much!");
  assert.deepEqual(heads(f), [589, 567]);
  assert.equal(count(f, BALL), 1, "until the talk is over");
  await goOn(f); go(f);
  assert.deepEqual([stage(f), count(f, BALL), count(f, DOOR_KEY)], [7, 0, 1]);
  assert.deepEqual(of(f, "sendJingle").map(([, ...args]) => args), [[154, 5869]]);
  assert.deepEqual(f.calls.filter((c) => c.name === "sendItemOnInterfaces" && c.args[1] === BALL).map((c) => c.args[2]), [400]);
  assert.deepEqual(of(f, "sendInterfacePosition").map(([, , x, y]) => [x, y]), [[78, 128]]);
});

test("the flower pot: the reach, and nothing before the quest or with the key kept elsewhere", async (t) => {
  const search = async (f) => { await clickLoc(f, POT); go(f, 2); };
  const f = actor(t, { at: [2900, 3473, 0], stage: 1 });
  await search(f);
  assert.deepEqual([count(f, DOOR_KEY), box(f)], [1, "You find a key hidden under the flower pot."]);
  assert.deepEqual(of(f, "performAnimation").map(([, ...a]) => a), [[827, 5]], "bbe t359");
  await search(f);
  assert.equal(texts(f).at(-1), "You already have the key, and there's nothing else interesting here.", "3246 t682");
  assert.deepEqual([count(f, DOOR_KEY), of(f, "performAnimation").length], [1, 2]);

  const early = actor(t, { at: [2900, 3473, 0] });
  await search(early);
  assert.deepEqual([count(early, DOOR_KEY), texts(early).at(-1)], [0, "You don't find anything interesting."]);
  const banked = actor(t, { at: [2900, 3473, 0], stage: 1 });
  banked.player.getBank(0).add(new core.Item(DOOR_KEY, 1), false);
  await search(banked);
  assert.deepEqual([count(banked, DOOR_KEY), texts(banked).at(-1)], [0, "You don't find anything interesting."]);
});

test("the cupboard: two reaches, and a game message with the magnet held (bbe t396-397, 4df t539)", async (t) => {
  const f = actor(t, { at: BY_CUPBOARD, stage: 1 });
  await shutCupboard(f);
  await clickLoc(f, CUPBOARD);
  until(f, () => count(f, MAGNET), "the magnet");
  const [first, second] = of(f, "performAnimation");
  assert.deepEqual([first.slice(1), second.slice(1), second[0] - first[0], f.tick - first[0]], [[542, 0], [542, 5], 1, 1]);
  assert.deepEqual([stage(f), box(f)], [2, "You find a magnet in the cupboard."]);
  await clickLoc(f, [OPEN_CUPBOARD, CUPBOARD[1], CUPBOARD[2]]);
  go(f, 2);
  assert.deepEqual(of(f, "performAnimation").slice(2).map(([, ...a]) => a), [[542, 5]]);
  assert.deepEqual([box(f), texts(f).at(-1), count(f, MAGNET)], [null, "You don't find anything else that you need.", 1]);
});

/** Shuts it if somebody has it open. */
async function shutCupboard(f) {
  if (cupboardShut()) return;
  await clickLoc(f, [OPEN_CUPBOARD, CUPBOARD[1], CUPBOARD[2]], 2);
  until(f, cupboardShut, "the cupboard shut", 5);
}
const cupboardShut = () => Boolean(core.MapObjects.get(CUPBOARD[0], new core.Location(CUPBOARD[1], CUPBOARD[2], 0)));

test("the closed cupboard with the magnet held opens and says so (3246 t3158-3159)", async (t) => {
  const f = actor(t, { at: BY_CUPBOARD, stage: 2, items: [MAGNET] });
  await shutCupboard(f);
  const from = f.tick + 1;
  await clickLoc(f, CUPBOARD);
  go(f, 3);
  const [first, second] = of(f, "performAnimation", from);
  assert.deepEqual([first.slice(1), second.slice(1), second[0] - first[0]], [[542, 0], [542, 5], 1]);
  assert.deepEqual(says(f, "You don't find anything else that you need."), [second[0]]);
  assert.deepEqual([cupboardShut(), box(f), count(f, MAGNET)], [false, null, 1]);
});

test("a player who leaves the cupboard or the mouse hole before the step comes gets nothing of it", async (t) => {
  const walk = (x, y) => (f) => f.player.getMovementQueue().walkStep(x, y);
  for (const [how, leave] of [["moved away", LEFT["moved away"]], ["walks off", walk(1, 0)]]) {
    const f = actor(t, { at: BY_CUPBOARD, stage: 1 });
    await shutCupboard(f);
    const from = f.tick;
    await clickLoc(f, CUPBOARD);
    f.player.getSession().setTurnPacketProcessor(() => { f.connection.processTurnPackets(); if (of(f, "performAnimation", from).length) return; });
    until(f, () => of(f, "performAnimation", from).length, "the reach");
    leave(f);
    if (how === "walks off") f.player.setLocation(new core.Location(2900, 9874, 0));
    go(f, 3);
    assert.deepEqual([count(f, MAGNET), stage(f), box(f), cupboardShut()], [0, 1, null, true], how);

    const c = actor(t, { at: [2903, 3467, 0], stage: 2, items: [CHEESE] });
    await useOnLoc(c, CHEESE, HOLE);
    until(c, () => of(c, "performAnimation").length, "the reach at the hole");
    if (how === "walks off") c.player.setLocation(new core.Location(2902, 3467, 0)); else leave(c);
    go(c, 3);
    assert.deepEqual([count(c, CHEESE), own(c).length, box(c)], [1, 0, null], how);
  }
});

test("cheese on the hole: the mouse, the box and the sounds a tick after the reach (bbe t437-442)", async (t) => {
  const f = actor(t, { at: [2903, 3467, 0], stage: 2, items: [CHEESE, CHEESE, MAGNET] });
  await useOnLoc(f, CHEESE, HOLE);
  until(f, () => of(f, "performAnimation").length, "the reach");
  assert.deepEqual([of(f, "performAnimation")[0].slice(1), count(f, CHEESE), own(f).length], [[827, 5], 2, 0]);
  go(f);
  assert.deepEqual([count(f, CHEESE), own(f).map(home), box(f)], [1, [[2903, 3466]], "A mouse runs out of the hole."]);
  assert.deepEqual(of(f, "sendSoundEffect", f.tick).map(([, ...s]) => s), [[2739, 0], [710, 10]]);
  const [mouse] = own(f);
  await useOn(f, MAGNET, mouse);
  until(f, () => stage(f) === 3, "the back door");
  assert.deepEqual(of(f, "sendSoundEffect", f.tick).map(([, ...s]) => s), [[2400, 10], [2940, 15]]);
  assert.deepEqual([count(f, MAGNET), own(f).length], [0, 0]);
  assert.equal(chatbox(f), 229, "bbe t442");
  assert.match(box(f), /^You attach the magnet to the mouse's harness\./);
});

test("of two magnets the one used on the mouse goes", async (t) => {
  const f = actor(t, { at: [2903, 3467, 0], stage: 2, items: [MAGNET, CHEESE, MAGNET] });
  await useOnLoc(f, CHEESE, HOLE);
  until(f, () => own(f).length, "the mouse");
  await useOn(f, MAGNET, own(f)[0], 2);
  until(f, () => stage(f) === 3, "the door unlocked");
  assert.deepEqual(f.player.getInventory().getItems().slice(0, 3).map((item) => (item?.getAmount() > 0 ? item.getId() : null)), [MAGNET, null, null]);
});

test("dropped cheese brings the mouse too; a player on its tile steps west and the box waits (4df t575-577)", async (t) => {
  const f = actor(t, { at: ON_HOLE, stage: 2, items: [CHEESE] });
  await drop(f, CHEESE);
  go(f);
  assert.deepEqual([of(f, "performAnimation").map(([, ...a]) => a), count(f, CHEESE)], [[[827, 5]], 1]);
  go(f);
  assert.deepEqual([count(f, CHEESE), own(f).map(home), tile(f.player), box(f)], [0, [[2903, 3466]], [2902, 3466], null]);
  assert.deepEqual(of(f, "sendSoundEffect").map(([, ...s]) => s), [[2739, 0], [710, 10]], "no second drop sound");
  go(f);
  assert.equal(box(f), "A mouse runs out of the hole.");

  for (const [why, start] of [["outside the room", { at: [2902, 3468, 0], stage: 2 }], ["before the quest", { at: ON_HOLE, stage: 0 }], ["after it", { at: ON_HOLE, stage: 7 }]]) {
    const plain = actor(t, { ...start, items: [CHEESE] });
    await drop(plain, CHEESE);
    go(plain, 3);
    assert.deepEqual([count(plain, CHEESE), own(plain).length], [0, 0], `${why} it is dropped like any other`);
  }
});

const slots = (f) => f.player.getInventory().getItems().slice(0, 3).map((item) => (item?.getAmount() > 0 ? item.getId() : null));
for (const [how, put] of [["dropped", (f) => drop(f, CHEESE, 2)], ["used on the hole", (f) => useOnLoc(f, CHEESE, HOLE, 2)]]) {
  for (const clicks of [1, 2]) {
    test(`of two cheeses the one clicked is ${how}, with ${clicks} click${clicks > 1 ? "s" : ""} on it before the world moves on`, async (t) => {
      const f = actor(t, { at: how === "dropped" ? ON_HOLE : [2903, 3467, 0], stage: 2, items: [CHEESE, DOOR_KEY, CHEESE] });
      for (let i = 0; i < clicks; i++) await put(f);
      go(f, 4);
      assert.deepEqual([slots(f), own(f).length], [[CHEESE, DOOR_KEY, null], 1]);
    });
  }
}

test("a cheese that has left its slot before the mouse comes is not taken, nor another that lies there now", async (t) => {
  const f = actor(t, { at: ON_HOLE, stage: 2, items: [CHEESE, DOOR_KEY, CHEESE] });
  await drop(f, CHEESE, 2);
  go(f);
  const inventory = f.player.getInventory(), [first, , last] = inventory.getItems();
  inventory.setItem(0, last).setItem(2, first);
  go(f, 4);
  assert.deepEqual([slots(f), own(f).length], [[CHEESE, DOOR_KEY, CHEESE], 0]);
});

test("the fountain's words before the diary is read (b02 t5831) and after (bbe t607)", async (t) => {
  for (const [at, words] of [[3, "You search the fountain and find a secret compartment! Inside it you find a small key. You take the key."],
    [5, "You search for the secret compartment mentioned in the diary. Inside it you find a small key. You take the key."]]) {
    const f = actor(t, { at: [2910, 3469, 0], stage: at });
    await clickLoc(f, FOUNTAIN, 2);
    until(f, () => count(f, SHED_KEY), "the key");
    assert.equal(box(f), words);
  }
});

/** Wiki (Gate (witch's house)), with every form of them the cache lets a player wear. */
const GLOVES = ["BUNNY_PAWS", "CLUE_HUNTER_GLOVES", "CORMORANTS_GLOVE", "CORMORANTS_GLOVE_2", "EXPERT_MINING_GLOVES", "FREMENNIK_GLOVES", "GHOSTLY_GLOVES", "GLOVES_OF_SILENCE",
  "GREY_GLOVES", "HAM_GLOVES", "HOLY_WRAPS", "LEATHER_GLOVES", "MINING_GLOVES", "MOURNER_GLOVES", "ORNATE_GLOVES", "PENANCE_GLOVES", "PENANCE_GLOVES_2", "PURPLE_GLOVES", "RED_GLOVES",
  "ROCK_SHELL_GLOVES", "SKELETAL_GLOVES", "SNOW_IMP_COSTUME_GLOVES_2", "SPINED_GLOVES", "SPOOKIER_GLOVES", "SUPERIOR_MINING_GLOVES", "TEAL_GLOVES", "WHITE_GLOVES", "VOID_KNIGHT_GLOVES",
  "VOID_KNIGHT_GLOVES_L_", "VOID_KNIGHT_GLOVES_OR_", "VOID_KNIGHT_GLOVES_L_OR_", "YELLOW_GLOVES", "ICE_GLOVES"];
const BY_GATE = [2903, 9874, 0];

test("the gate: every glove on the Wiki's list, worn by its own Wear, opens it (void knight's: 3246 t2312, t2497)", async (t) => {
  const f = actor(t, { at: BY_GATE, stage: 1 });
  for (const skill of core.Skill.values?.() ?? Object.values(core.Skill).filter((s) => s?.getIndex)) f.player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  h.quest("wanted").setStage(f.player, h.quest("wanted").completionValue); // White gloves ask for it
  const { ItemIdentifiers: I, Equipment } = core, equipment = f.player.getEquipment();
  const wrong = [];
  for (const name of GLOVES) {
    const id = I[name];
    f.player.getInventory().add(new core.Item(id, 1), false);
    await send(f, { type: "inventory_action", itemId: id, slot: f.player.getInventory().getSlotForItemId(id), widgetId: 149 << 16, option: "Wear" });
    go(f, 1);
    const slot = [Equipment.HANDS_SLOT, Equipment.WEAPON_SLOT].find((at) => equipment.get(at)?.getId() === id);
    if (slot === undefined) { wrong.push([name, "not worn", texts(f).at(-1)]); f.player.getInventory().deleteNumber(id, 1); continue; }
    const shocks = says(f, "you feel a shock").length;
    await clickLoc(f, GATE);
    for (let i = 0; i < 4 && tile(f.player)[0] === 2903; i++) go(f);
    if (says(f, "you feel a shock").length !== shocks || tile(f.player)[0] === 2903) wrong.push([name, "shocked"]);
    go(f, 3);
    equipment.setItem(slot, new core.Item(-1, 0));
    teleTo(f, BY_GATE);
    go(f, 2);
  }
  assert.deepEqual(wrong, []);
});

test("the gate's shock: its sound, then a fifth of the Hitpoints the player has (3246 t2504-2505)", async (t) => {
  const f = actor(t, { at: BY_GATE, stage: 1 });
  f.player.getEquipment().setItem(core.Equipment.HANDS_SLOT, new core.Item(core.ItemIdentifiers.BARROWS_GLOVES, 1));
  f.player.setHitpoints(50);
  await clickLoc(f, GATE);
  until(f, () => says(f, "you feel a shock").length, "the shock");
  assert.equal(f.player.getHitpoints(), 50);
  assert.deepEqual(of(f, "sendSoundEffect", f.tick).map(([, id]) => id), [575]);
  go(f, 2);
  assert.equal(f.player.getHitpoints(), 40);
  assert.equal(says(f, "you feel a shock").length, 1);
});

/** Kills the form by a real death. */
const kill = (npc) => { npc.setHitpoints(0); };
const experiment = (f) => own(f, FORMS)[0];
async function enter(f) {
  await clickLoc(f, SHED_DOOR);
  until(f, () => tile(f.player)[0] >= 2934, "the way into the shed");
  go(f, 3);
}
async function shed(t, options = {}) {
  const f = actor(t, { at: [2933, 3463, 0], stage: 5, items: [SHED_KEY], ...options });
  await enter(f);
  f.player.moveTo(new core.Location(...(options.stand ?? IN_SHED)));
  go(f);
  assert.equal(own(f, FORMS).length, 1);
  return f;
}

test("each next form comes out a tick after the last hit, from the middle of the shed, with its sound", async (t) => {
  // The player's tile -> where the 1-tile spider and the 2-tile bear and wolf are first seen.
  for (const [stand, spider, larger] of [[SHED_SOUTH, [2936, 3461], [2936, 3461]], [[2935, 3463, 0], [2935, 3462], null], [IN_SHED, [2934, 3462], [2935, 3462]]]) {
    const f = await shed(t, { stand });
    for (const index of [0, 1, 2]) {
      const old = experiment(f);
      assert.equal(old.getId(), FORMS[index]);
      areaSounds.length = 0;
      kill(old);
      const killed = f.tick;
      assert.ok(experiment(f) === old, "still there on the tick of the hit");
      assert.deepEqual(says(f, "The shapeshifters' body").length, index);
      go(f);
      const next = experiment(f);
      assert.deepEqual([own(f, FORMS).length, next.getId(), next.getHitpoints()], [1, FORMS[index + 1], [31, 41, 51][index]]);
      assert.equal(says(f, "The shapeshifters' body").at(-1), killed + 1);
      assert.deepEqual(areaSounds.filter((s) => [537, 300, 2181].includes(s.soundId)).map((s) => [s.soundId, s.x, s.y, s.radius]), [[[537, 300, 2181][index], 2935, 3462, 10]]);
      const seen = index === 0 ? spider : larger;
      if (seen) assert.deepEqual(tile(next), seen, `form ${index + 2} with the player on ${stand}`);
    }
  }
});

test("no next form comes for a player who teleports away, dies or is in a forced move on the killing tick", async (t) => {
  for (const [how, leave] of [["moved away", LEFT["moved away"]], ["in a teleport", LEFT["in a teleport"]], ["dead", LEFT.dead], ["in a forced move", LEFT["in a forced move"]]]) {
    const f = await shed(t);
    areaSounds.length = 0;
    kill(experiment(f));
    leave(f);
    go(f, 4);
    assert.deepEqual([own(f, FORMS).length, says(f, "The shapeshifter").length], [0, 0], how);
    assert.equal(areaSounds.filter((s) => [537, 300, 2181].includes(s.soundId)).length, 0, how);
    until(f, () => !f.player.isDyingReturn() && !f.player.isTeleportingReturn() && !f.player.getForceMovement(), "the way out");
    f.player.getInventory().deleteNumber(SHED_KEY, 1);
    f.player.getInventory().add(new core.Item(SHED_KEY, 1), false);
    teleTo(f, [2933, 3463]);
    go(f, 2);
    await enter(f);
    assert.deepEqual(own(f, FORMS).map((npc) => npc.getId()), [FORMS[0]], `${how}: the next way in starts over`);
  }
});

test("a new form gives up under the old one's hold and waits, for a player it is not aggressive to", async (t) => {
  const f = await shed(t, { stand: [2935, 3463, 0] });
  experiment(f).getCombat().attack(f.player);
  go(f, 6);
  kill(experiment(f));
  go(f, 4);
  const spider = experiment(f);
  assert.equal(spider.getId(), FORMS[1]);
  assert.equal(spider.getCombat().getTarget() ?? null, null, "it has given up");
  const hp = f.player.getHitpoints();
  go(f, 14);
  assert.ok(f.player.getHitpoints() >= hp, "and does not swing");
});

test("the forms' own sounds: the blob's attack, the bear's attack and hurt, the wolf's death (bbe t667, t725, t801; b02 t5940)", async (t) => {
  const f = await shed(t, { stand: [2935, 3463, 0] });
  const heard = (id, from) => of(f, "sendSoundEffect", from).some(([, sound]) => sound === id);
  /** The form goes for the player until this sound comes; it may have given up. */
  const attacks = (sound) => {
    const from = f.tick;
    until(f, () => {
      if (!experiment(f).getCombat().getTarget()) experiment(f).getCombat().attack(f.player);
      return heard(sound, from);
    }, `sound ${sound}`);
  };
  attacks(2566);
  for (let i = 0; i < 2; i++) { kill(experiment(f)); go(f); }
  const bear = experiment(f), from = f.tick;
  assert.equal(bear.getId(), FORMS[2]);
  attacks(300);
  f.player.getCombat().attack(bear);
  until(f, () => heard(302, from), "the bear's hurt");
  f.player.getCombat().reset();
  kill(experiment(f));
  until(f, () => experiment(f)?.getId() === FORMS[3], "the wolf");
  const wolf = experiment(f);
  wolf.getMovementQueue().setBlockMovement(true);
  go(f, 4);
  assert.ok(!heard(911, 0));
  wolf.getCombat().addDamage(f.player, 51);
  kill(wolf);
  until(f, () => heard(911, 0), "the wolf's death", 3);
});

test("the wolf is beaten as its body goes (bbe t800-806)", async (t) => {
  const f = await shed(t);
  for (let i = 0; i < 3; i++) { kill(experiment(f)); go(f); }
  const wolf = experiment(f);
  assert.equal(wolf.getId(), FORMS[3]);
  wolf.getMovementQueue().setBlockMovement(true); // a walking one falls later
  go(f, 4);
  wolf.getCombat().addDamage(f.player, 51);
  kill(wolf);
  const killed = f.tick;
  go(f, 5);
  assert.deepEqual([stage(f), own(f, FORMS).length], [5, 1], "not while it lies there");
  until(f, () => stage(f) === 6, "the end", 4);
  assert.deepEqual([f.tick - killed, own(f, FORMS).length, says(f, "You finally kill").length], [6, 0, 1]);
  go(f, 5);
  assert.equal(says(f, "You finally kill").length, 1);
});

test("a wolf nobody is credited with, a logout and a way back in all count", async (t) => {
  const dying = async (from = IN_SHED) => {
    const f = await shed(t);
    for (let i = 0; i < 3; i++) { kill(experiment(f)); go(f); }
    f.player.moveTo(new core.Location(...from));
    go(f, 2);
    kill(experiment(f));
    f.killed = f.tick;
    go(f, 2);
    assert.equal(stage(f), 5);
    return f;
  };
  const uncredited = await dying();
  until(uncredited, () => stage(uncredited) === 6, "the end", 9);
  const leaver = await dying();
  h.PM.emitPlayerLogout({ player: leaver.player, username: leaver.player.getUsername() });
  assert.equal(stage(leaver), 6);
  const back = await dying([2933, 3463, 0]);
  await clickLoc(back, SHED_DOOR);
  until(back, () => stage(back) === 6, "the end", 4);
  assert.ok(back.tick - back.killed < 6, "before the body goes");
  assert.deepEqual(own(back, FORMS).filter((n) => n.getHitpoints() > 0).map((n) => n.getId()), [FORMS[0]], "and a fresh one is out");
});

const BALL_TILE = [2935, 3460];
const take = (f, [x, y] = BALL_TILE) => send(f, { type: "ground_item_action", itemId: BALL, x, y, option: "Take", optionIndex: 3 });

test("one ball a player (4df t1037, cc7 t18558), and none after the quest", async (t) => {
  const f = actor(t, { at: [2935, 3461, 0], stage: 6 });
  const manager = h.PM.createApi("WitchsHouseTest").getItemOnGroundManager();
  const lay = (owner, x, y) => manager.registerLocation(owner.player, new core.Item(BALL, 1), new core.Location(x, y, 0));
  lay(f, ...BALL_TILE);
  await take(f);
  until(f, () => count(f, BALL) === 1, "the ball", 5);
  lay(f, ...BALL_TILE);
  await take(f);
  go(f, 3);
  assert.deepEqual([count(f, BALL), texts(f).at(-1)], [1, "You already have the boys ball..."]);

  const banked = actor(t, { at: [2935, 3461, 0], stage: 6 });
  banked.player.getBank(0).add(new core.Item(BALL, 1), false);
  lay(banked, ...BALL_TILE);
  await take(banked);
  go(banked, 3);
  assert.deepEqual([count(banked, BALL), texts(banked).at(-1)], [0, "You already have the boys ball..."]);

  const done = actor(t, { at: [2928, 3454, 0], stage: 7 });
  lay(done, 2928, 3453);
  await take(done, [2928, 3453]);
  go(done, 3);
  assert.deepEqual([count(done, BALL), texts(done).at(-1)], [0, "Another ball! The witch must have found another one. You decide to leave this one here."]);
});

test("with the shed's own ball gone, the wolf's lies on its crate in the open world, also for a player who has gone into an instance", async (t) => {
  for (const gone of [false, true]) {
    const f = await shed(t);
    for (let i = 0; i < 3; i++) { kill(experiment(f)); go(f); }
    const wolf = experiment(f);
    wolf.getMovementQueue().setBlockMovement(true);
    for (const pile of [...core.World.getItems()].filter((ground) => ground.getItem().getId() === BALL)) core.ItemOnGroundManager.deregister(pile);
    go(f, 4);
    wolf.getCombat().addDamage(f.player, 51);
    kill(wolf);
    go(f, 2);
    const room = gone ? new core.PrivateArea([new core.Boundary(BALL_TILE[0] - 20, BALL_TILE[0] + 20, BALL_TILE[1] - 20, BALL_TILE[1] + 20, 0)]) : null;
    room?.enter(f.player);
    until(f, () => stage(f) === 6, "the end", 9);
    const balls = [...core.World.getItems()].filter((ground) => ground.getItem().getId() === BALL && ground.getOwner() === f.player.getUsername());
    assert.equal(balls.length, 1, "one ball");
    assert.ok(balls[0].getPrivateArea() === null, gone ? "gone" : "there");
    assert.ok(balls[0].getPosition().equals(new core.Location(...BALL_TILE, 0)));
    assert.ok(f.player.getPrivateArea() === room, "still in there");
    room?.leave(f.player, false);
  }
});

const graves = (f) => { const held = { player: f.player, grave: null, office: [] }; h.PM.emitCustomEvent("gravestones:state", held); return held; };
/** A death that puts it in a gravestone: the three whips are worth more, and those are what a death keeps. */
function dieWith(f, id) {
  for (const [item, amount] of [[WHIP, 3], [id, 1]]) for (let i = 0; i < amount; i++) f.player.getInventory().add(new core.Item(item, 1), false);
  h.PM.emitCustomEvent("gravestones:met-death", { player: f.player }); // not the first death, whose grave waits for Death's talk
  LEFT.dead(f);
  until(f, () => !f.player.isDyingReturn(), "the respawn");
  assert.deepEqual([count(f, id), graves(f).grave?.items.map((item) => item.id)], [0, [id]], "in the grave");
}
/** Where an item can be kept but in the pack, and how it gets there. A death leaves the door key in the pack (always-kept-on-death.json). */
const KEPT = {
  "in the bank": (f, id) => { f.player.getBank(0).add(new core.Item(id, 1), false); },
  "in a gravestone": (f, id) => {
    if (id !== DOOR_KEY) return dieWith(f, id);
    f.player.setAttribute("gravestones:grave", { x: 2928, y: 3440, z: 0, duration: 1500, items: [{ id, amount: 1, meta: null }] });
  },
  "at Death's Office": (f, id) => {
    if (id === DOOR_KEY) return f.player.setAttribute("gravestones:office", [{ id, amount: 1, meta: null }]);
    dieWith(f, id);
    f.player.getAttribute("gravestones:grave").duration = 1; // its 15 minutes are over
    until(f, () => !graves(f).grave, "the grave's end");
    assert.deepEqual(graves(f).office.map((item) => item.id), [id], "at the office");
  },
};
for (const [where, keep] of Object.entries(KEPT)) {
  test(`with one ${where} there is no second ball, in the shed or out of it, nor a second magnet, shed key or door key`, async (t) => {
    const lay = (f, [x, y]) => h.PM.createApi("WitchsHouseTest").getItemOnGroundManager().registerLocation(f.player, new core.Item(BALL, 1), new core.Location(x, y, 0));
    for (const at of [BALL_TILE, [2928, 3453]]) {
      const f = actor(t, { at: [at[0], at[1] + 1, 0], stage: 6 });
      keep(f, BALL);
      teleTo(f, [at[0], at[1] + 1]);
      go(f, 2);
      lay(f, at);
      await take(f, at);
      go(f, 3);
      assert.deepEqual([count(f, BALL), texts(f).at(-1)], [0, "You already have the boys ball..."], `the ball at ${at}`);
    }
    const magnet = actor(t, { at: BY_CUPBOARD, stage: 2 });
    keep(magnet, MAGNET);
    teleTo(magnet, BY_CUPBOARD);
    go(magnet, 2);
    await shutCupboard(magnet);
    await clickLoc(magnet, CUPBOARD);
    go(magnet, 3);
    await clickLoc(magnet, [OPEN_CUPBOARD, CUPBOARD[1], CUPBOARD[2]]);
    go(magnet, 2);
    assert.deepEqual([count(magnet, MAGNET), says(magnet, "You don't find anything else that you need.").length], [0, 2]);
    const key = actor(t, { at: [2910, 3469, 0], stage: 5 });
    keep(key, SHED_KEY);
    teleTo(key, [2910, 3469]);
    go(key, 2);
    await clickLoc(key, FOUNTAIN, 2);
    go(key, 3);
    assert.deepEqual([count(key, SHED_KEY), box(key)], [0, "You already have the key that was in the secret compartment in this fountain."]);
    const door = actor(t, { at: [2900, 3473, 0], stage: 1 });
    keep(door, DOOR_KEY);
    await clickLoc(door, POT);
    go(door, 2);
    assert.deepEqual([count(door, DOOR_KEY), texts(door).at(-1)], [0, "You don't find anything interesting."]);
  });
}

test("one dropped does not count: the only ball can be picked up again, and the key and the magnet be had twice", async (t) => {
  const f = actor(t, { at: [2928, 3454, 0], stage: 6, items: [BALL] });
  await drop(f, BALL);
  go(f, 2);
  assert.equal(count(f, BALL), 0);
  await take(f, tile(f.player));
  until(f, () => count(f, BALL) === 1, "the ball again", 4);
  const key = actor(t, { at: [2910, 3469, 0], stage: 5, items: [SHED_KEY] });
  await drop(key, SHED_KEY);
  go(key, 2);
  await clickLoc(key, FOUNTAIN, 2);
  until(key, () => count(key, SHED_KEY) === 1, "a second key", 4);
  const magnet = actor(t, { at: BY_CUPBOARD, stage: 2, items: [MAGNET] });
  await shutCupboard(magnet);
  await drop(magnet, MAGNET);
  go(magnet, 2);
  await clickLoc(magnet, CUPBOARD);
  until(magnet, () => count(magnet, MAGNET) === 1, "a second magnet", 4);
});

test("with no experiment there, one comes out in the Wiki's words", async (t) => {
  const f = actor(t, { at: [2935, 3461, 0], stage: 5 });
  h.PM.createApi("WitchsHouseTest").getItemOnGroundManager().registerLocation(f.player, new core.Item(BALL, 1), new core.Location(...BALL_TILE, 0));
  const attack = f.player.getSkillManager().getCurrentLevel(core.Skill.ATTACK);
  await take(f);
  until(f, () => own(f, FORMS).length === 1, "the experiment", 5);
  assert.deepEqual([count(f, BALL), texts(f).at(-1)], [0, "A shapeshifter appears, and knocks you back from the ball!"]);
  assert.equal(f.player.getSkillManager().getCurrentLevel(core.Skill.ATTACK), attack, "no drain");
  await take(f);
  go(f, 3);
  assert.ok(says(f, "glares at you").length >= 1, "the next try gets the glare");
});

// --- Nora

const witches = () => [...core.World.getNpcs()].filter((npc) => npc?.getId() === NORA);
const removeWitches = () => { for (const npc of witches()) core.World.getNpcs().remove(npc); };
const PLAYER_SYNC = 20, NPC_INFO = 21; // the server's packet ids (ServerPackets.ts)
const shouts = (f) => f.frames.filter(([, frame]) => frame[0] === NPC_INFO && frame.includes("Stop! Thief!")).map(([tick]) => tick);

/** The world's own witch, held on `x`: whether the player there gets her shout. */
function looks(f, x, at) {
  removeWitches();
  const witch = h.spawn(f, NORA, [x, 3463, 0]);
  witch.getMovementQueue().setBlockMovement(true);
  teleTo(f, at);
  go(f, 2); // one for the garden to have the player, one for her to look
  return shouts(f).length > 0;
}

test("she sees whom the recordings show her seeing, and nobody else", (t) => {
  // [player's tile, Nora's first and last x while they stood there within three tiles]: never a shout.
  const unseen = [[[2901, 3463], 2904, 2904], [[2924, 3460], 2921, 2927], [[2933, 3463], 2930, 2930], [[2912, 3466], 2909, 2909], [[2913, 3466], 2910, 2916],
    [[2920, 3466], 2917, 2923], [[2916, 3460], 2913, 2919], [[2902, 3460], 2904, 2905], [[2902, 3466], 2904, 2905], [[2915, 3460], 2915, 2918], [[2917, 3460], 2914, 2914],
    [[2928, 3466], 2925, 2930], [[2926, 3466], 2923, 2929], [[2907, 3460], 2904, 2910], [[2927, 3466], 2924, 2930], [[2917, 3460], 2916, 2920], [[2921, 3466], 2922, 2922], [[2923, 3460], 2921, 2921]];
  // b02 t6028, 4df t668 and t1066, cc7 t18586: her tile and theirs as that tick began.
  const caught = [[[2914, 3460], 2912], [[2923, 3466], 2921], [[2914, 3460], 2914], [[2921, 3460], 2920]];
  const wrong = [];
  // One player for them all: nobody is caught until the last ones, who are players of their own.
  const f = actor(t, { at: BY_BOY, stage: 5 });
  for (const [at, from, to] of unseen) for (let x = from; x <= to; x++) if (looks(f, x, at)) wrong.push([at, x]);
  for (const [at, x] of caught) {
    const seen = actor(t, { at: BY_BOY, stage: 5 });
    if (!looks(seen, x, at)) wrong.push(["missed", at, x]);
    teleTo(seen, [3222, 3218]);
    go(seen, 2);
  }
  assert.deepEqual(wrong, []);
});

/** The world's own witch, from the west end eastwards, and a player in her way. */
async function caughtBy(t, options = {}) {
  removeWitches();
  const f = actor(t, { at: BY_BOY, stage: 6, items: [BALL, SHED_KEY, DOOR_KEY, ...(options.items ?? [])] });
  f.witch = h.spawn(f, NORA, [2909, 3463, 0]);
  go(f, 1);
  teleTo(f, options.at ?? [2914, 3460]);
  if (options.seen === false) return f;
  until(f, () => shouts(f).length, "the shout", 25);
  f.shout = f.tick;
  return f;
}

test("a catch: the walk goes on, the curse on 2, out by the Boy on 6 without the ball and the shed key (cc7 t18586-18592)", async (t) => {
  const f = await caughtBy(t);
  await send(f, { type: "move", worldX: 2905, worldY: 3460, modifierFlags: 0, run: false });
  const x = [];
  const stood = tile(f.witch);
  let cast;
  for (let i = 1; i <= 5; i++) {
    const at = tile(f.player);
    go(f);
    x.push(tile(f.player)[0]);
    if (i === 2) cast = at;
  }
  assert.ok(x[3] < x[0], `still walking after the shout: ${x}`);
  assert.equal(x[4], x[3], "held from the tick after the last step recorded");
  assert.deepEqual([count(f, BALL), count(f, SHED_KEY)], [1, 1]);
  assert.deepEqual(tile(f.witch), stood, "she stands still");

  // The curse as the client gets it: her words and hands, what flies, what hits, and both sounds.
  const sent = f.frames.filter(([tick]) => tick === f.shout + 2).map(([, frame]) => frame);
  const has = (id, bytes) => sent.some((frame) => frame[0] === id && frame.includes(Buffer.from(bytes)));
  assert.ok(has(NPC_INFO, "Klarata... Sepptento... Valkan!"), "her words");
  assert.ok(has(NPC_INFO, [1, 128, 108, 0, 0, 0, 0, 92]), "graphic 108 at height 92 on her");
  assert.ok(has(PLAYER_SYNC, [129, 0, 0, 110, 0, 100, 0, 124]), "graphic 110 with delay 100 at height 124 on the player");
  const [witchX, witchY] = stood, one = (frame) => sent.filter((other) => other.equals(frame)).length;
  const at = (px, py) => ({ x: px, y: py, level: 0 });
  assert.equal(one(encodeProjectiles([{ projectileId: 109, source: at(witchX, witchY), target: at(...cast), sourceHeight: 124, endHeight: 124, slope: 16, startPos: 128,
    startCycleOffset: 61, endCycleOffset: 100, targetActor: { kind: "player", index: f.player.getIndex() }, sourceActor: { kind: "npc", index: f.witch.getIndex() } }])), 1, "projectile 109");
  assert.equal(one(encodeSound(127, { ...at(witchX, witchY), loops: 1, delay: 0, radius: 10 })), 1, "sound 127 from her");
  assert.equal(one(encodeSound(126, { ...at(...cast), loops: 1, delay: 100, radius: 10 })), 1, "sound 126 on the player");

  go(f);
  assert.deepEqual([tile(f.player), count(f, BALL), count(f, SHED_KEY), count(f, DOOR_KEY), stage(f)], [[2929, 3456], 0, 0, 1, 6]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.deepEqual(shouts(f), [f.shout]);
  go(f, 2);
  assert.notDeepEqual(tile(f.witch), stood, "and walks on");
});

/** Every other way out of a catch, by the thing itself: how it starts, and where it leaves the player. */
const spell = async (f) => {
  const { widgetId } = core.CacheDefinitions.getSpellByName("Varrock Teleport");
  await send(f, { type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, slot: -1, buttonNum: 1 });
};
const EXITS = {
  "a teleport spell": { items: ["LAW_RUNE", "FIRE_RUNE", "AIR_RUNE", "AIR_RUNE", "AIR_RUNE"], start: spell, held: (p) => p.isTeleportingReturn(), away: true },
  "a teleport tablet": { items: ["VARROCK_TELEPORT"], held: (p) => p.isTeleportingReturn(), away: true,
    start: (f) => send(f, { type: "inventory_action", itemId: TABLET, slot: f.player.getInventory().getSlotForItemId(TABLET), widgetId: 149 << 16, option: "Break" }) },
  "a death": { start: LEFT.dead, held: (p) => p.isDyingReturn(), away: true },
  "a forced move": { start: LEFT["in a forced move"], held: (p) => p.getForceMovement() != null, away: false },
};
for (const [how, exit] of Object.entries(EXITS)) {
  const items = (exit.items ?? []).map((name) => () => core.ItemIdentifiers[name]);
  const start = (t, options) => caughtBy(t, { ...options, items: items.map((id) => id()) });

  test(`${how} on any tick of a catch: the ball and the shed key are lost, and she lets go`, async (t) => {
    for (let tick = 0; tick <= 5; tick++) {
      const f = await start(t), queue = f.player.getMovementQueue();
      go(f, tick);
      const from = tile(f.player);
      await exit.start(f);
      if (exit.away) until(f, () => exit.held(f.player) || tile(f.player)[0] === 2929, `${how} begun`, 3);
      // Begun too late: she has put them out first.
      if (tile(f.player)[0] === 2929) { assert.ok(tick >= 4); assert.deepEqual([count(f, BALL), count(f, SHED_KEY)], [0, 0]); continue; }
      go(f, 1);
      assert.deepEqual([count(f, BALL), count(f, SHED_KEY), count(f, DOOR_KEY)], [0, 0, 1], `${how} on ${tick}`);
      for (let i = 0; i < 15 && exit.held(f.player); i++) {
        if (exit.away) assert.equal(queue.isMovementBlocked(), true, `${how} on ${tick}: its own hold stands`);
        go(f);
      }
      assert.deepEqual(shouts(f).filter((at) => at > f.shout && exit.away), [], `${how} on ${tick}: no second catch`);
      assert.equal(queue.isMovementBlocked(), false, `${how} on ${tick}: free again`);
      if (exit.away) {
        const landed = tile(f.player);
        assert.ok(landed[0] > 2940 || landed[1] < 3440, `${how} on ${tick}: at ${landed}`);
        go(f, 8);
        assert.deepEqual([tile(f.player), stage(f)], [landed, 6], "and not fetched back");
      } else assert.deepEqual(tile(f.player), [from[0], from[1] - 1], `${how} on ${tick}: where it was going`);
    }
  });

  test(`${how} begun before she sees the player: no catch, and nothing lost`, async (t) => {
    const f = await start(t, { seen: false });
    removeWitches();
    go(f, 2);
    await exit.start(f);
    until(f, () => exit.held(f.player), `${how} begun`, 3);
    const witch = h.spawn(f, NORA, [2914, 3463, 0]); // where cc7 t18586 has her see such a player
    witch.getMovementQueue().setBlockMovement(true);
    for (let i = 0; i < 15 && exit.held(f.player); i++) {
      assert.deepEqual([count(f, BALL), shouts(f)], [1, []]);
      go(f);
    }
    assert.deepEqual([shouts(f), count(f, BALL), count(f, SHED_KEY)], [[], 1, 1]);
  });
}

test("a logout in a catch: by the Boy without the ball, or left to the death or the teleport that has the player", async (t) => {
  const leave = (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  for (let tick = 0; tick <= 5; tick++) {
    const f = await caughtBy(t);
    go(f, tick);
    leave(f);
    assert.deepEqual([tile(f.player), count(f, BALL), count(f, SHED_KEY)], [[2929, 3456], 0, 0], `on ${tick}`);
    // A forced move ends with the logout, so that player is put out by the Boy too, and stays there.
    const g = await caughtBy(t);
    go(g, tick);
    LEFT["in a forced move"](g);
    leave(g);
    go(g, 8);
    assert.deepEqual([tile(g.player), count(g, BALL), count(g, SHED_KEY)], [[2929, 3456], 0, 0], `in a forced move on ${tick}`);
    for (const how of ["dead", "in a teleport"]) {
      const g = await caughtBy(t);
      go(g, tick);
      const at = tile(g.player);
      LEFT[how](g);
      leave(g);
      assert.deepEqual([tile(g.player), count(g, BALL), count(g, SHED_KEY)], [at, 0, 0], `${how} on ${tick}`);
      go(g, 8);
      assert.notDeepEqual(tile(g.player), [2929, 3456]);
    }
  }
});
