// Run after `yarn build`: node --test tests/making-history-parity.test.cjs
//
// Making History against the public normal-world recordings on rsprox.com, cited by their first eight characters:
// docs/quests/making-history/README.md has the table of them.
// Real Player, PlayerSession and ClientConnection, plugins, cache and map: clicks are packets, ticks are World.process's.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const { MODES, ownSong } = require("./helpers/own-song.cjs");
const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");

const JORRAL = [3490, [2437, 3347]], ERIN = [8722, [2658, 3316]], BLANIN = [3496, [2674, 3670]], DRON = [3495, [2656, 3698]];
const DROALAK = [6128, [3658, 3470]], MELINA = [6127, [3671, 3481]], LATHAS = [9228, [2578, 3293, 1]];
const DIG_TILE = [2442, 3140, 0], FAR = [3222, 3218, 0];
const TRADER = "quest.making_history.trader", GHOST = "quest.making_history.ghost", WARR = "quest.making_history.warr", BITS = "quest.making_history.bits";
const STARTED = 1, COMPLETE = 2;
const JOURNAL_GIVEN = 1, SCROLL_GIVEN = 2, DRON_TOLD = 4, FULL_STORY = 8, KING_SEEN = 16, LETTER_GIVEN = 64;
const ALL_TOLD = { [TRADER]: 3, [GHOST]: 3, [WARR]: 2, [BITS]: JOURNAL_GIVEN | SCROLL_GIVEN | DRON_TOLD };
const WITH_LETTER = { ...ALL_TOLD, [BITS]: ALL_TOLD[BITS] | FULL_STORY | LETTER_GIVEN };
const WITH_REPLY = { ...ALL_TOLD, [BITS]: WITH_LETTER[BITS] | KING_SEEN };
const MESSAGEBOX = 229, FADE = 174, BANK = 12, CREATION_MENU = 270;

const menuOpens = new WeakMap();
let I;
before(async () => {
  h.key = "making_history";
  await h.setup([[2437, 3347], [2658, 3316], [2442, 3140], [2674, 3670], [2656, 3698], [3658, 3470], [3671, 3481], [2578, 3293], [3222, 3218]],
    { definitions: true });
  I = h.core.ItemIdentifiers;
  h.PM.createApi("HistoryOpens").onCustomEvent("interface:opened", ({ player, groupId }) => {
    if (groupId === CREATION_MENU) menuOpens.set(player, (menuOpens.get(player) ?? 0) + 1);
  });
  new (require("../dist/game/definition/loader/impl/ShopDefinitionLoader").ShopDefinitionLoader)().load();
  ShopManager.initialize();
});
after(() => h.teardown());

const count = (f, id) => f.player.getInventory().getAmount(id);
const slotOf = (f, id) => f.player.getInventory().getSlotForItemId(id);
const give = (f, id, amount = 1) => f.player.getInventory().add(new h.core.Item(id, amount), false);
const chatbox = (f) => f.player.getPacketSender().getChatboxGroupId();
const beside = ([, [x, y, z = 0]]) => [x, y - 1, z];
/** Game messages; the music tracks of the places the tests move a player through aside. */
const texts = (f) => f.messages.filter((m) => m.type === undefined).map((m) => String(m.text))
  .filter((text) => !text.startsWith("You have unlocked a new music track"));
const clear = (f) => { f.calls.length = 0; f.messages.length = 0; f.animations.length = 0; };
const varbits = (f, id) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === id).map((c) => c.args[1]);

function actor(t, { at, stage = STARTED, attributes = {}, items = [], ghostspeak = true } = {}) {
  const f = h.actor(t, { at, stage, done: ["priest_in_peril", "the_restless_ghost"], attributes, amulet: ghostspeak });
  for (const name of items) give(f, I[name]);
  h.tick(f);
  clear(f);
  return f;
}

const dig = async (f) => {
  await f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: slotOf(f, I.SPADE), itemId: I.SPADE, option: "Dig" }]);
  for (let i = 0; i < 5 && !h.shown(f); i++) h.tick(f);
};
const feel = async (f) => {
  const from = f.messages.length;
  await f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: slotOf(f, I.ENCHANTED_KEY), itemId: I.ENCHANTED_KEY, option: "Feel" }]);
  h.tick(f);
  return f.messages.slice(from).map((m) => m.text);
};
const useOn = async (f, a, b) => {
  await f.connection.dispatch([{ type: "inventory_use_on", slot: slotOf(f, a), itemId: a, target: { kind: "inventory", slot: slotOf(f, b), id: b } }]);
  h.tick(f);
};

/** Starts a scene's talk or box and continues it (answering menus with `picks`) until `at` shows. */
async function until(f, start, at, picks = []) {
  const queue = [...picks];
  await start(f);
  for (let i = 0; i < 160; i++) {
    const line = h.shown(f);
    if (line?.text.includes(at)) return;
    if (!line || !line.text) h.tick(f); // a black screen, or the tour's empty box
    else if (line.who === "menu") await h.choose(f, queue.shift());
    else await h.continueLine(f);
  }
  assert.fail(`"${at}" never came; said ${JSON.stringify(f.said.slice(-3))}`);
}
const talkTo = (who) => (f) => h.talk(f, h.spawn(f, ...who));
const goOn = (f, pick) => (pick ? h.choose(f, pick) : h.continueLine(f));

// --- A talk or box its player has left ----------------------------------------------------------------

const START_PICKS = ["Tell me more."];
const QUIZ = ["I'm after important answers.", "Why, you're the famous warrior Dron!", "An iron mace", "Breakfast", "Lunch", "Bunnies", "Red", "36", "8",
  "Fifth and Fourth", "North East side of town", "Blanin", "Fluffy", "12, but what does that have to do with anything?"];
/** Every step that changes something: its set-up, how it starts, the line or menu it hangs on, the picks before, and the menu's answer. */
const STEPS = {
  "the start": [{ at: beside(JORRAL), stage: 0 }, talkTo(JORRAL), "Yes.|No.", START_PICKS, "Yes."],
  "Erin's key": [{ at: beside(ERIN) }, talkTo(ERIN), "Why not. I can't use it anyway.", ["Ask about the outpost."]],
  "the dig": [{ at: DIG_TILE, attributes: { [TRADER]: 1 }, items: ["SPADE", "ENCHANTED_KEY"] }, dig, "You use the spade and find a chest."],
  "the chest": [{ at: DIG_TILE, attributes: { [TRADER]: 2 }, items: ["ENCHANTED_KEY", "CHEST"] }, (f) => useOn(f, I.ENCHANTED_KEY, I.CHEST), "You look in the chest"],
  "Blanin": [{ at: beside(BLANIN) }, talkTo(BLANIN), "I know this sounds strange"],
  "Dron": [{ at: beside(DRON), attributes: { [WARR]: 1 } }, talkTo(DRON), "You would.", QUIZ],
  "Droalak's errand": [{ at: beside(DROALAK) }, talkTo(DROALAK), "OK, well perhaps you could give her"],
  "Melina's amulet": [{ at: beside(MELINA), attributes: { [GHOST]: 1 }, items: ["SAPPHIRE_AMULET"] }, talkTo(MELINA), "Goodbye."],
  "Droalak's scroll": [{ at: beside(DROALAK), attributes: { [GHOST]: 2 } }, talkTo(DROALAK), "Of course. Let me know if it was of any use"],
  "the journal": [{ at: beside(JORRAL), attributes: { [TRADER]: 3 }, items: ["JOURNAL_4"] }, talkTo(JORRAL), "Interesting."],
  "Dron's story": [{ at: beside(JORRAL), attributes: { [WARR]: 2 } }, talkTo(JORRAL), "It seems you're lucky"],
  "the scroll": [{ at: beside(JORRAL), attributes: { [GHOST]: 3 }, items: ["SCROLL"] }, talkTo(JORRAL), "Very interesting. So there was"],
  "the letter": [{ at: beside(JORRAL), attributes: ALL_TOLD }, talkTo(JORRAL), "You've got that right!"],
  "the King's reply": [{ at: beside(LATHAS), attributes: WITH_LETTER, items: ["LETTER_4"] }, talkTo(LATHAS), "Very well, I will comply", ["Talk about the outpost."]],
  "the finale": [{ at: beside(JORRAL), attributes: WITH_REPLY, items: ["LETTER_5"] }, talkTo(JORRAL), "Take a look at the artefacts"],
};
async function reach(t, name) {
  const [setup, start, at, picks] = STEPS[name];
  const f = actor(t, setup);
  await until(f, start, at, picks);
  clear(f);
  return f;
}

/** What the ways out bring, and the amulet a death takes off. */
const SUPPLIES = () => new Set([I.LAW_RUNE, I.AIR_RUNE, I.FIRE_RUNE, I.VARROCK_TELEPORT, I.GHOSTSPEAK_AMULET]);
/** What the quest keeps of the player. */
const kept = (f) => ({
  stage: h.stage(f),
  attributes: [TRADER, GHOST, WARR, BITS].map((key) => f.player.getAttribute(key) ?? 0),
  pack: f.player.getInventory().getItems().filter((item) => item?.getId() > 0 && !SUPPLIES().has(item.getId())).map((item) => `${item.getId()}x${item.getAmount()}`).sort(),
  xp: [h.core.Skill.PRAYER, h.core.Skill.CRAFTING].map((skill) => f.player.getSkillManager().getExperience(skill)),
});
/** What takes a player out of a talk; the spell and the tablet by their clicks. */
const WAYS_OUT = {
  "moved away": (f) => f.player.moveTo(new h.core.Location(...FAR)),
  dead: (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "in a forced move": (f) => {
    const { ForceMovement, Location } = h.core;
    h.core.TaskManager.submit(new h.core.ForceMovementTask(f.player, 2,
      new ForceMovement(f.player.getLocation().clone(), new Location(1, 0), 0, 60, 1, 819)));
  },
  "casting a teleport": async (f) => {
    for (const [id, amount] of [[I.LAW_RUNE, 1], [I.AIR_RUNE, 3], [I.FIRE_RUNE, 1]]) give(f, id, amount);
    f.player.getSkillManager().setMaxLevels(h.core.Skill.MAGIC, 70);
    f.player.getSkillManager().setCurrentLevel(h.core.Skill.MAGIC, 70, false);
    await f.connection.dispatch([{ type: "widget_action", widgetId: (218 << 16) | 26, groupId: 218, childId: 26, buttonNum: 1 }]);
    f.connection.processTurnPackets();
    assert.equal(f.player.isTeleportingReturn(), true, "the cast has begun");
  },
  "breaking a teleport tablet": async (f) => {
    give(f, I.VARROCK_TELEPORT);
    await f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: slotOf(f, I.VARROCK_TELEPORT), itemId: I.VARROCK_TELEPORT, option: "Break" }]);
    f.connection.processTurnPackets();
    assert.equal(f.player.isTeleportingReturn(), true, "the tablet is broken");
  },
  "logged out": (f) => {
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    f.player.setRegistered(false);
  },
};
for (const name of Object.keys(STEPS)) {
  test(`a talk left behind: ${name}`, async (t) => {
    const pick = STEPS[name][4];
    const f = await reach(t, name);
    const was = kept(f);
    await goOn(f, pick);
    assert.notDeepEqual(kept(f), was, "the step changes something for a player who is there");
    for (const [way, leave] of Object.entries(WAYS_OUT)) {
      const g = await reach(t, name);
      const before = kept(g);
      await leave(g);
      if (h.shown(g)) await goOn(g, pick);
      h.ticks(g, 2);
      assert.deepEqual(kept(g), before, way);
      assert.equal(h.shown(g), null, `${way}: no line, box or menu comes after it`);
    }
  });
}

/** Another feature's lone box, sent as features send one: over whatever is up, with nothing closed first. */
const otherBox = (f) => h.core.StatementDialogue.send(f.player, "Another feature's box.");
/** The client's answer to the box or menu that is up now, on the tick it is given. */
function answerNow(f, pick) {
  const group = chatbox(f);
  const packet = pick
    ? { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: h.MultiChatboxPrompt.getPending(f.player).options.indexOf(pick) + 1 }
    : { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : 4), childIndex: -1 };
  return () => f.connection.dispatch([packet], true);
}
const MAIN_MODAL = (161 << 16) | 16, CHAT_MODAL = (162 << 16) | 568;
const mounted = (f, target) => f.player.getPacketSender().getSubInterfaceAt(target)?.groupId;
/** Windows other features open over a talk, by the calls they open them with: how, and whether it is still there. */
const WINDOWS = {
  "the bank": [(f) => f.player.getBank(0).open(), (f) => f.player.getInterfaceId() === BANK && mounted(f, MAIN_MODAL) === BANK],
  "a floater modal": [(f) => f.player.getPacketSender().sendSubInterface((161 << 16) | 18, 259, 0),
    (f) => mounted(f, (161 << 16) | 18) === 259 && chatbox(f) < 0],
  "a main modal": [(f) => f.player.getPacketSender().sendSubInterface(MAIN_MODAL, 259, 0), (f) => mounted(f, MAIN_MODAL) === 259],
  "a creation menu": [(f) => f.player.getPacketSender().sendCreationMenu(new h.core.CreationMenu("How many?", [I.BRONZE_DAGGER], { execute() {} })),
    (f) => mounted(f, CHAT_MODAL) === CREATION_MENU && f.player.getCreationMenu() !== null],
  "an amount prompt": [(f) => {
    f.player.setEnteredAmountAction({ execute() {} });
    f.player.getPacketSender().sendEnterAmountPrompt("How many?");
  }, (f) => f.player.getEnteredAmountAction() !== null],
  "a name prompt": [(f) => {
    f.player.setEnteredSyntaxAction({ execute() {} });
    f.player.getPacketSender().sendEnterInputPrompt("What name?");
  }, (f) => f.player.getEnteredSyntaxAction() !== null],
};
for (const name of Object.keys(STEPS)) {
  test(`another feature's box or window over a talk: ${name}`, async (t) => {
    const pick = STEPS[name][4];
    for (const sameTick of [true, false]) {
      const f = await reach(t, name), was = kept(f), answer = answerNow(f, pick);
      otherBox(f);
      if (sameTick) await answer();
      h.ticks(f, 8);
      assert.deepEqual(kept(f), was, `a lone box, ${sameTick ? "with the talk's own Continue on the same tick" : "left up"}`);
      if (!sameTick) assert.equal(chatbox(f), MESSAGEBOX, "the other box is left up");
    }
    for (const [what, [open, isOpen]] of Object.entries(WINDOWS)) {
      const f = await reach(t, name), was = kept(f);
      open(f);
      if (what === "a creation menu") assert.equal(menuOpens.get(f.player), 1);
      assert.ok(isOpen(f), `${what} opens`);
      h.ticks(f, 8);
      assert.ok(isOpen(f), `${what} stays open`);
      assert.equal(h.shown(f), null, `${what}: the talk is over`);
      assert.deepEqual(kept(f), was, what);
    }
  });
}

for (const group of [229, 231, 217, 193]) {
  test(`a replacement ${group} continues immediately, after a tick or after a move`, async (t) => {
    for (const when of ["now", "tick", "move"]) {
      for (const box of [217, 231, 229]) {
        const f = box === 229 ? await reach(t, "the dig") : actor(t, { at: beside(JORRAL), stage: 0 });
        if (box !== 229) await talkTo(JORRAL)(f);
        if (box === 231) await h.continueLine(f);
        assert.equal(chatbox(f), box);
        const was = kept(f);
        if (group === 229) otherBox(f);
        if (group === 231) new h.core.NpcDialogue(0, 306, "Another NPC.").send(f.player);
        if (group === 217) new h.core.PlayerDialogue(0, "Another line.").send(f.player);
        if (group === 193) new h.core.ItemStatementDialogue(0, I.BUCKET, "A bucket.").send(f.player);
        if (when === "move") WAYS_OUT["moved away"](f);
        if (when === "tick") h.tick(f);
        assert.equal(chatbox(f), group);
        const child = { 229: 4, 231: 5, 217: 5, 193: 0 }[group];
        await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | child, childIndex: group === 193 ? 0 : -1 }], true);
        assert.equal(chatbox(f), -1);
        assert.deepEqual(kept(f), was);
      }
    }
  });
}

for (const amount of [true, false]) {
  test(`a same-tick ${amount ? "amount" : "name"} answer ends Jorral's talk`, async (t) => {
    const f = actor(t, { at: beside(JORRAL), stage: 0 });
    await talkTo(JORRAL)(f);
    const answers = [], action = { execute: (...args) => answers.push(args.at(-1)) };
    if (amount) {
      f.player.setEnteredAmountAction(action);
      f.player.getPacketSender().sendEnterAmountPrompt("How many?");
    } else {
      f.player.setEnteredSyntaxAction(action);
      f.player.getPacketSender().sendEnterInputPrompt("What name?");
    }
    await f.connection.dispatch([amount ? { type: "dialogue_amount", amount: 5 } : { type: "dialogue_input", value: "abc" }], true);
    assert.deepEqual(answers, [amount ? 5 : "abc"]);
    assert.equal(chatbox(f), -1);
  });
}

test("a normal last box closes only its own talk", async (t) => {
  const f = await reach(t, "Blanin"), floater = (161 << 16) | 18;
  f.player.getPacketSender().sendSubInterface(floater, 259, 1);
  clear(f);
  await h.continueLine(f);
  assert.equal(chatbox(f), -1);
  assert.equal(mounted(f, floater), 259);
  assert.ok(!f.calls.some((c) => c.name === "sendInterfaceRemoval"));
});

test("King Lathas: Talk about something else closes only the menu", async (t) => {
  const f = actor(t, { at: beside(LATHAS), attributes: WITH_LETTER, items: ["LETTER_4"] });
  const pick = "Talk about something else.", floater = (161 << 16) | 18;
  await until(f, talkTo(LATHAS), pick);
  f.player.getPacketSender().sendSubInterface(floater, 259, 1);
  clear(f);
  await h.choose(f, pick);
  assert.equal(chatbox(f), -1);
  assert.ok(!f.calls.some((c) => c.name === "sendInterfaceRemoval"));
  assert.equal(mounted(f, floater), 259);
});

test("the Silver merchant yields to the Song of the Elves tax talk", async (t) => {
  const f = actor(t, { at: beside(ERIN), stage: COMPLETE });
  h.quest("song_of_the_elves").setStage(f.player, 50);
  await talkTo(ERIN)(f);
  await h.continueLine(f);
  assert.match(h.shown(f).text, /new taxes/);
});

// --- Scenes that hold the player ------------------------------------------------------------------------

const VARBIT_CUTSCENE = 542, VARBIT_MINIMAP = 6719, VARBIT_MUSEUM = 1390;
const fadeUp = (f) => f.player.getPacketSender().getSubInterfaceAt((161 << 16) | 1)?.groupId === FADE;
const isHeld = (f) => f.player.getMovementQueue().isMovementBlocked();
/** Each scene: the line it follows, how long it lasts, the line that comes after it, and the ticks to leave it on. */
const SCENES = {
  "the tour of the outpost": [{ at: beside(JORRAL), stage: 0 }, "That's what I like to hear.", START_PICKS, 57, "If all goes well, I hope", [0, 1, 10, 56]],
  "the black screen in Dron's story": [{ at: beside(JORRAL), attributes: { [WARR]: 2 } }, "Well...", [], 6, "And then I asked him", [0, 2, 4]],
  "the black screen in the finale": [{ at: beside(JORRAL), attributes: WITH_REPLY, items: ["LETTER_5"] }, "I can now continue with my plans", [], 6, "Take a look at the artefacts", [0, 2, 4]],
};
async function enter(t, name, ticks = 0) {
  const [setup, at, picks] = SCENES[name];
  const f = actor(t, setup);
  await until(f, talkTo(JORRAL), at, picks);
  await h.continueLine(f);
  h.ticks(f, ticks);
  assert.ok(isHeld(f), `${name} holds the player`);
  return f;
}
for (const name of Object.keys(SCENES)) {
  test(`${name}: a creation menu opens once and ends the scene`, async (t) => {
    const f = await enter(t, name, 2);
    const [open, up] = WINDOWS["a creation menu"];
    open(f);
    h.ticks(f, 60);
    assert.deepEqual([menuOpens.get(f.player), up(f), isHeld(f), fadeUp(f)], [1, true, false, false]);
  });
}
for (const type of ["NORMAL", "TELE_TAB"]) for (const at of [0, 1, 2, 10, 56]) {
  test(`the tour leaves a ${type} teleport in control at tick ${at}`, async (t) => {
    const f = await enter(t, "the tour of the outpost", at);
    h.core.TeleportHandler.teleport(f.player, new h.core.Location(...FAR), h.core.TeleportType[type], false);
    h.tick(f);
    assert.equal(f.player.isTeleportingReturn(), true);
    for (let n = 0; n < 10 && f.player.isTeleportingReturn(); n++) {
      assert.ok(isHeld(f));
      assert.equal(f.player.isUntargetable(), true);
      h.tick(f);
    }
    assert.equal(f.player.isTeleportingReturn(), false);
    assert.equal(f.player.isUntargetable(), false);
    assert.equal(isHeld(f), false);
    assert.equal(fadeUp(f), false);
  });
}
for (const mode of MODES) {
  test(`the tour leaves the player's own song on in ${mode} mode`, async (t) => {
    const f = await enter(t, "the tour of the outpost"), check = ownSong(f.player, mode);
    h.ticks(f, 63);
    check(141);
  });
}
const send = (f, packet) => f.connection.dispatch([packet]);
test("rsprox 242/900278 ticks 32-93: the song goes with the tour's jingle and comes back as it ends; the clear overlay goes with the talk", async (t) => {
  const f = await enter(t, "the tour of the outpost"), music = [], session = f.player.getSession();
  const song = session.getCurrentMusicTrack();
  const sendFrame = session.sendClientPacket.bind(session);
  session.sendClientPacket = (frame) => {
    if (frame[0] === 0x85 || frame[0] === 0x84) music.push(frame.toString("hex"));
    return sendFrame(frame);
  };
  h.ticks(f, 57);
  assert.ok(h.shown(f)?.text.startsWith("If all goes well"));
  // option_areasounds_override: 25 on every account (577cff7c ticks 326 and 381).
  assert.deepEqual(f.calls.filter((c) => c.name === "sendConfig" && c.args[0] === 5589).map((c) => c.args[1]), [25, 0]);
  h.ticks(f, 6);
  assert.ok(song > 0);
  assert.deepEqual(music, [`85${song.toString(16).padStart(4, "0")}0000000000000000`, "84008d000000"]);
  assert.equal(session.getCurrentMusicTrack(), song);
  assert.equal(fadeUp(f), true);
  await h.continueLine(f);
  await h.choose(f, "No.");
  while (h.shown(f)) await h.continueLine(f);
  h.ticks(f, 1);
  assert.equal(fadeUp(f), false);
});

test("577cff7c ticks 1306-1374 and 1638-1647: the clear overlay goes as Jorral's letter comes, and with the scroll", async (t) => {
  const f = actor(t, { at: beside(JORRAL), attributes: { ...ALL_TOLD, [BITS]: JOURNAL_GIVEN | SCROLL_GIVEN } });
  await until(f, talkTo(JORRAL), "You've got that right!");
  assert.equal(fadeUp(f), true);
  await h.continueLine(f);
  assert.deepEqual([count(f, I.LETTER_4), fadeUp(f)], [1, false]);
  const g = await reach(t, "the finale");
  await h.continueLine(g);
  assert.deepEqual([h.stage(g), fadeUp(g)], [COMPLETE, true]);
  await g.connection.dispatch([{ type: "interface_close" }]);
  h.tick(g);
  assert.equal(fadeUp(g), false);
});

/** Clicks that would close the talk's chat. */
const HELD_CLICKS = {
  Escape: (f) => send(f, { type: "interface_close" }),
  "the run orb": (f) => send(f, { type: "varp_transmit", varpId: 173, value: f.player.isRunningReturn() ? 0 : 1 }),
  "an emote": (f) => send(f, { type: "widget_action", widgetId: (216 << 16) | 2, groupId: 216, childId: 2, slot: 1, buttonNum: 1 }),
  "a spell": (f) => send(f, { type: "widget_action", widgetId: (218 << 16) | 26, groupId: 218, childId: 26, buttonNum: 1 }),
  "a walk": (f) => send(f, { type: "move", x: f.player.getLocation().getX() - 1, y: f.player.getLocation().getY() }),
};
for (const [name, [, , , length, next, ticks]] of Object.entries(SCENES)) {
  test(`${name}: held for ${length} ticks whatever is clicked, then the talk goes on`, async (t) => {
    const f = await enter(t, name), from = f.tick, tile = f.player.getLocation().clone();
    for (const click of Object.values(HELD_CLICKS)) {
      await click(f);
      h.tick(f);
    }
    while (!h.shown(f)?.text && f.tick - from < length + 5) h.tick(f);
    assert.ok(h.shown(f)?.text.includes(next), "the next line");
    assert.equal(f.tick - from, length);
    assert.equal(isHeld(f), false);
    assert.ok(tile.equals(f.player.getLocation()), "nothing moved them");
  });
  test(`${name}: every way out of it lets the player go, and nothing of it comes after`, async (t) => {
    // Its tabs closed, the tour leaves no spell or tablet to click.
    const ways = Object.entries(WAYS_OUT).filter(([way]) => !/teleport/.test(way) || length < 57);
    for (const at of ticks) {
      for (const [way, leave] of ways) {
        const f = await enter(t, name, at), before = kept(f);
        if (/teleport/.test(way)) {
          // Clicks are held; one cast from a command or a trap isn't.
          h.core.TeleportHandler.teleport(f.player, new h.core.Location(...FAR), h.core.TeleportType.NORMAL, false);
        } else await leave(f);
        clear(f);
        h.ticks(f, 1);
        assert.equal(h.shown(f), null, `${way} at ${at}`);
        h.ticks(f, length + 3);
        assert.deepEqual(kept(f), before, `${way} at ${at}`);
        assert.equal(h.shown(f), null, `${way} at ${at}: no line after it`);
        if (way === "logged out") continue;
        assert.equal(isHeld(f), false, `${way} at ${at}: free to walk`);
        assert.equal(fadeUp(f), false, `${way} at ${at}: no black screen left up`);
        const sender = f.player.getPacketSender();
        assert.deepEqual([sender.getVarbit(VARBIT_CUTSCENE), sender.getVarbit(VARBIT_MINIMAP)], [0, 0], `${way} at ${at}`);
        assert.deepEqual(varbits(f, VARBIT_MUSEUM).filter(Boolean), [], `${way} at ${at}: the museum doesn't open after it`);
      }
    }
  });
  test(`${name}: another feature's box over it ends it and stays up`, async (t) => {
    for (const at of ticks) {
      const f = await enter(t, name, at), before = kept(f);
      otherBox(f);
      h.ticks(f, length + 3);
      assert.equal(chatbox(f), MESSAGEBOX, `at ${at}`);
      assert.deepEqual([kept(f), h.shown(f), isHeld(f), fadeUp(f)], [before, null, false, false], `at ${at}`);
    }
  });
}

// --- Chat heads -------------------------------------------------------------------------------------------

const RECORDED_HEADS = require("./data/making-history-recorded-heads.json");
/** Together these reach every recorded line: who, their set-up and the menu answers. */
const TALKS = [
  [JORRAL, { stage: 0 }, ["Tell me more.", "Yes."]],
  [ERIN, { stage: COMPLETE, items: ["ENCHANTED_KEY", "STEEL_KEY_RING"] }, ["Ask about the outpost."]],
  [ERIN, {}, ["Ask about the outpost."]],
  [BLANIN, {}, []],
  [DRON, { attributes: { [WARR]: 1 } }, QUIZ],
  [DROALAK, {}, []],
  [MELINA, { attributes: { [GHOST]: 1 }, items: ["SAPPHIRE_AMULET"] }, []],
  [DROALAK, { attributes: { [GHOST]: 2 } }, []],
  [JORRAL, { attributes: { [TRADER]: 3, [GHOST]: 3, [WARR]: 2 }, items: ["JOURNAL_4", "SCROLL"] }, []],
  [LATHAS, { attributes: WITH_LETTER, items: ["LETTER_4"] }, ["Talk about the outpost."]],
  [JORRAL, { attributes: WITH_REPLY, items: ["LETTER_5"] }, []],
];
test("577cff7c, 98a0c03b, d189294a, d36f2685, 093cf5f9, 08cdf3ea, rsprox.net 1702: every recorded line has its recorded head", async (t) => {
  const left = new Set(Object.keys(RECORDED_HEADS));
  // A global fallback happens to agree on "Hello again." Check the quest entry independently too.
  const heads = require("../plugins/quests/makinghistory/data/chatheads.json");
  assert.equal(heads.player["Hello again."], RECORDED_HEADS["player|Hello again."]);
  for (const [who, setup, picks] of TALKS) {
    const f = actor(t, { at: beside(who), ...setup }), queue = [...picks], sender = f.player.getPacketSender();
    if (who === ERIN && setup.stage === COMPLETE) {
      await useOn(f, I.ENCHANTED_KEY, I.STEEL_KEY_RING);
      assert.equal(count(f, I.ENCHANTED_KEY), 0);
      const ring = f.player.getInventory().get(slotOf(f, I.STEEL_KEY_RING));
      f.player.getBank(0).add(ring, false);
      f.player.getInventory().deleteNumber(I.STEEL_KEY_RING, 1);
    }
    let head = null, npcHead = null, words = null;
    const watched = (name, note) => {
      const original = sender[name].bind(sender);
      sender[name] = (...args) => { note(...args); return original(...args); };
    };
    watched("sendInterfaceAnimation", (uid, animation) => { if ([231, 217].includes(uid >>> 16)) head = animation; });
    watched("sendNpcHeadOnInterface", (npcId) => { npcHead = npcId; });
    watched("sendString", (text, uid) => { if ([231, 217].includes(uid >>> 16) && (uid & 0xffff) === 6) words = text; });
    await h.talk(f, h.spawn(f, ...who));
    for (let i = 0; i < 160; i++) {
      const line = h.shown(f);
      if (line?.who === "menu") {
        if (!queue.length) break;
        await h.choose(f, queue.shift());
        continue;
      }
      if (!line || !line.text) { h.tick(f); continue; }
      const player = line.who === "PLAYER", key = `${player ? "player" : npcHead}|${line.text}`;
      if (line.who !== "StatementDialogue") {
        assert.equal(head, RECORDED_HEADS[key], key);
        left.delete(key);
      }
      if (line.text.startsWith("That's what I like")) assert.equal(words, "That's what I like to hear.<br>Let me tell you about the outpost...");
      await h.continueLine(f);
    }
  }
  assert.deepEqual([...left], [], "recorded lines no talk came to");
});

// --- The buried chest ---------------------------------------------------------------------------------------

test("577cff7c tick 547, d189294a 27197, 093cf5f9 940, 08cdf3ea 4435: the journal takes the first free slot, then the chest goes", async (t) => {
  const f = await reach(t, "the chest");
  const chest = slotOf(f, I.CHEST), free = f.player.getInventory().getItems().findIndex((item) => !item || item.getId() <= 0);
  assert.ok(free > chest);
  await h.continueLine(f);
  assert.deepEqual([count(f, I.CHEST), slotOf(f, I.JOURNAL_4)], [0, free]);
  // With no slot free it takes the chest's.
  const full = await reach(t, "the chest"), at = slotOf(full, I.CHEST);
  give(full, I.SPADE, 26);
  assert.equal(full.player.getInventory().getFreeSlots(), 0);
  await h.continueLine(full);
  assert.deepEqual([count(full, I.CHEST), slotOf(full, I.JOURNAL_4)], [0, at]);
});

test("two digs, two keys on the chest or two Continues on one tick give one chest and one journal", async (t) => {
  const f = actor(t, { at: DIG_TILE, attributes: { [TRADER]: 1 }, items: ["SPADE", "ENCHANTED_KEY"] });
  const spade = { type: "inventory_action", widgetId: 149 << 16, slot: slotOf(f, I.SPADE), itemId: I.SPADE, option: "Dig" };
  const go = { type: "dialogue_continue", widgetId: (MESSAGEBOX << 16) | 4, childIndex: -1 };
  await f.connection.dispatch([spade, spade], true);
  h.ticks(f, 2);
  await f.connection.dispatch([go, go], true);
  h.ticks(f, 2);
  assert.equal(count(f, I.CHEST), 1);
  const open = { type: "inventory_use_on", slot: slotOf(f, I.ENCHANTED_KEY), itemId: I.ENCHANTED_KEY, target: { kind: "inventory", slot: slotOf(f, I.CHEST), id: I.CHEST } };
  await f.connection.dispatch([open, open], true);
  h.ticks(f, 2);
  await f.connection.dispatch([go, go], true);
  h.ticks(f, 2);
  assert.deepEqual([count(f, I.CHEST), count(f, I.JOURNAL_4), h.shown(f)], [0, 1, null]);
});

test("the chest comes up from every tile the recordings dug on, and the key steams there", async (t) => {
  const tiles = { d36f2685: [2438, 3142], "093cf5f9": [2438, 3144], d189294a: [2439, 3139], "08cdf3ea": [2440, 3140], "577cff7c, 98a0c03b": [2442, 3140] };
  for (const [recording, [x, y]] of Object.entries(tiles)) {
    const f = actor(t, { at: [x, y, 0], attributes: { [TRADER]: 1 }, items: ["SPADE", "ENCHANTED_KEY"] });
    assert.deepEqual(await feel(f), ["The key is steaming. It must be right below your feet."], recording);
    await dig(f);
    assert.equal(h.shown(f)?.text, "You use the spade and find a chest. Wonder what's inside?", recording);
    assert.deepEqual(f.animations.map((a) => a.id), [830], recording);
    await h.continueLine(f);
    assert.equal(count(f, I.CHEST), 1, recording);
  }
  // Ours: the edge of the square.
  const f = actor(t, { at: [2442, 3145, 0], attributes: { [TRADER]: 1 }, items: ["SPADE", "ENCHANTED_KEY"] });
  assert.deepEqual(await feel(f), ["Ouch! It's burning hot"]);
  await dig(f);
  assert.equal(h.shown(f), null);
});

// --- The end ------------------------------------------------------------------------------------------------

for (const [way, leave] of Object.entries(WAYS_OUT)) {
  test(`museum preview ends without completion: ${way}`, async (t) => {
    const f = await reach(t, "the finale"), sender = f.player.getPacketSender();
    assert.equal(sender.getVarbit(VARBIT_MUSEUM), 1);
    await leave(f);
    h.ticks(f, 10);
    assert.equal(h.stage(f), STARTED);
    assert.equal(sender.getVarbit(VARBIT_MUSEUM), 0);
    assert.deepEqual(varbits(f, VARBIT_MUSEUM).filter(Boolean), []);
  });
}

test("577cff7c tick 1645, 98a0c03b 1661, d189294a 28657: the scroll's model, place, lines and jingle", async (t) => {
  const f = await reach(t, "the finale"), sender = f.player.getPacketSender(), sent = [];
  for (const name of ["sendJingle", "sendItemOnInterfaces", "sendInterfacePosition"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { sent.push([name, ...args]); return original(...args); };
  }
  await h.continueLine(f);
  assert.equal(h.stage(f), COMPLETE);
  assert.equal(sender.getVarbit(VARBIT_MUSEUM), 1);
  assert.deepEqual(sent.filter(([name]) => name === "sendJingle"), [["sendJingle", 152, 6325]]);
  assert.deepEqual(sent.find(([name, uid]) => name === "sendItemOnInterfaces" && uid === ((153 << 16) | 5))?.slice(2, 4), [I.ENCHANTED_KEY, 400]);
  assert.deepEqual(sent.find(([name]) => name === "sendInterfacePosition")?.slice(1), [(153 << 16) | 5, 78, 128]);
  const lines = new Map(f.calls.filter((c) => c.name === "sendString" && c.args[1] >>> 16 === 153).map((c) => [c.args[1] & 0xffff, c.args[0]]));
  assert.equal(lines.get(4), "You have completed Making History!");
  assert.deepEqual([9, 10, 11, 12, 13, 14, 15].map((child) => lines.get(child)), ["3 Quest Points", "1,000 Prayer XP", "1,000 Crafting XP", "750 Coins", "The Enchanted Key", "", ""]);
  assert.deepEqual([count(f, I.COINS), count(f, I.LETTER_5), count(f, I.ENCHANTED_KEY)], [750, 0, 1]);
});

test("Jorral announces Making History on the start tick", async (t) => {
  const f = await reach(t, "the start");
  await h.choose(f, "Yes.");
  assert.equal(h.stage(f), STARTED);
  assert.deepEqual(f.messages.filter(({ text }) => text.startsWith("You've started a new quest:")).map(({ tick, text }) =>
    [tick, text.replace(/<[^>]+>/g, "")]), [[f.tick, "You've started a new quest: Making History"]]);
});

// --- Erin -----------------------------------------------------------------------------------------------------

test("Erin calls the guards while he remembers a theft, and talks again once he has forgotten it", async (t) => {
  const f = actor(t, { at: beside(ERIN) }), { player } = f;
  const skill = h.core.Skill.THIEVING;
  player.getSkillManager().setMaxLevels(skill, 99);
  player.getSkillManager().setCurrentLevel(skill, 99, false);
  let stall;
  for (let x = 2653; x <= 2663 && !stall; x++) {
    for (let y = 3310; y <= 3321 && !stall; y++) {
      stall = h.core.MapObjects.getObjectsAt(new h.core.Location(x, y, 0), null)
        .find((o) => o.getDefinition().getName() === "Silver stall");
    }
  }
  assert.ok(stall);
  const tile = stall.getLocation(), clickType = stall.getDefinition().getActions().indexOf("Steal-from") + 1;
  await h.dispatch(f, { type: "object_option", id: stall.getId(), x: tile.getX(), y: tile.getY(), clickType });
  const stolen = () => player.getAttribute("thieving:stall-thefts")?.silver !== undefined;
  for (let n = 0; n < 12 && !stolen(); n++) h.tick(f);
  assert.ok(stolen(), JSON.stringify(texts(f)));
  assert.ok([I.SILVER_ORE, I.SILVER_BAR, I.TIARA].some((id) => count(f, id)));
  const erin = h.spawn(f, ...ERIN);
  await h.talk(f, erin);
  assert.equal(h.shown(f), null);
  h.ticks(f, 500);
  const event = { player, username: player.getUsername() };
  h.PM.emitPlayerLogout(event);
  h.PM.emitPlayerLogin(event);
  h.ticks(f, 999);
  assert.ok(stolen(), "logging back in restarted the wait");
  h.tick(f);
  assert.equal(stolen(), false);
  await until(f, (g) => h.talk(g, erin), "Why not. I can't use it anyway.", ["Ask about the outpost."]);
});

test("Erin's stall is open to a player on the quest", async (t) => {
  for (const attributes of [{}, { [TRADER]: 1 }, { [TRADER]: 3 }]) {
    const f = actor(t, { at: beside(ERIN), attributes, items: attributes[TRADER] === 3 ? ["JOURNAL_4"] : ["ENCHANTED_KEY"] });
    const said = await h.converse(f, () => h.talk(f, h.spawn(f, ...ERIN)), ["Yes please."]);
    assert.ok(!said.includes("PLAYER: Yes please."));
    assert.deepEqual(f.player.getPacketSender().getOpenSubInterfaces().map((m) => m.groupId).filter((g) => [300, 301].includes(g)).sort(), [300, 301]);
    assert.equal(ShopManager.isOpen(f.player), true, "his shop opens");
  }
});

// --- Lost items, and what changes hands ------------------------------------------------------------------------

/** Where an item that isn't lost can be; the grave is a real death's, with pricier items to keep. */
const KEPT_AT = {
  "in the bank": (f, id) => { f.player.getInventory().deleteNumber(id, 1); f.player.getBank(0).add(new h.core.Item(id, 1), false); },
  "on the ground": (f, id) => {
    f.player.getInventory().deleteNumber(id, 1);
    h.core.ItemOnGroundManager.registerLocation(f.player, new h.core.Item(id, 1), f.player.getLocation().clone());
  },
  "in Death's Office": (f, id) => {
    KEPT_AT["in a grave"](f, id);
    require("../plugins/world/gravestones/Timer.Gravestones").expire(f.player);
    const state = { player: f.player, grave: null, office: [] };
    h.PM.emitCustomEvent("gravestones:state", state);
    assert.ok(!state.grave && state.office.some((entry) => entry.id === id));
  },
  "in a grave": (f, id) => {
    for (const price of [I.ABYSSAL_WHIP, I.DRAGON_CHAINBODY, I.BANDOS_CHESTPLATE]) give(f, price);
    const at = f.player.getLocation().clone();
    f.player.setHitpoints(0);
    f.player.appendDeath();
    for (let i = 0; i < 20 && f.player.isDyingReturn(); i++) h.tick(f);
    f.player.getInventory().resetItems();
    f.player.moveTo(at);
    h.ticks(f, 2);
    const state = { player: f.player, grave: null, office: [] };
    h.PM.emitCustomEvent("gravestones:state", state);
    assert.ok(state.grave?.items.some((entry) => entry.id === id), "the grave has it");
  },
};
/** The item, who gives another, what the player has done, the menu's answer and the words that go with one that is lost. */
const LOST = [
  ["ENCHANTED_KEY", ERIN, { [TRADER]: 1 }, ["Ask about the outpost."], "Keep trying. Have you noticed"],
  ["SCROLL", DROALAK, { [GHOST]: 3 }, [], "It's a good job I stuck around"],
  ["LETTER_4", JORRAL, WITH_LETTER, [], "Ok. Just don't lose it again!"],
  ["LETTER_5", LATHAS, WITH_REPLY, ["Talk about the outpost."], "Very well, take another."],
];
for (const [item, who, attributes, picks, words] of LOST) {
  test(`${item}: given again once it is lost, and never a second while the player has it somewhere`, async (t) => {
    const talk = async (f) => (await h.converse(f, () => h.talk(f, h.spawn(f, ...who)), picks)).join("\n");
    const f = actor(t, { at: beside(who), attributes });
    assert.ok((await talk(f)).includes(words));
    assert.equal(count(f, I[item]), 1);
    for (const [where, put] of Object.entries(KEPT_AT)) {
      const g = actor(t, { at: beside(who), attributes, items: [item] });
      put(g, I[item]);
      g.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(I.GHOSTSPEAK_AMULET, 1));
      assert.equal(count(g, I[item]), 0);
      const said = await talk(g);
      assert.equal(count(g, I[item]), 0, where);
      // Erin says the same to a player with the key.
      if (item !== "ENCHANTED_KEY") assert.ok(!said.includes(words), where);
    }
  });
}

test("a chest or a journal the player has somewhere else isn't dug up again; one that is lost is, by the key's temperature", async (t) => {
  for (const [item, trader, words] of [["CHEST", 2, "You already have the chest"], ["JOURNAL_4", 3, "You already have the journal"]]) {
    for (const [where, put] of Object.entries(KEPT_AT)) {
      const f = actor(t, { at: DIG_TILE, attributes: { [TRADER]: trader }, items: [item] });
      put(f, I[item]);
      give(f, I.SPADE);
      give(f, I.ENCHANTED_KEY);
      assert.deepEqual(await feel(f), [words], where);
      await dig(f);
      h.ticks(f, 2);
      if (h.shown(f)) await h.continueLine(f);
      assert.equal(count(f, I.CHEST), 0, where);
    }
    const f = actor(t, { at: DIG_TILE, attributes: { [TRADER]: trader }, items: ["SPADE", "ENCHANTED_KEY"] });
    assert.deepEqual(await feel(f), ["The key is steaming. It must be right below your feet."]);
    await dig(f);
    await h.continueLine(f);
    assert.equal(count(f, I.CHEST), 1);
  }
});

test("Jorral's letter with a full pack: he says so, nothing moves on, and it comes once there is room", async (t) => {
  for (const [attributes, items] of [[ALL_TOLD, 28], [WITH_LETTER, 28]]) {
    const f = actor(t, { at: beside(JORRAL), attributes }), jorral = h.spawn(f, ...JORRAL);
    give(f, I.SPADE, items);
    const said = await h.converse(f, () => h.talk(f, jorral));
    assert.equal(said.at(-1), "Jorral: Well I would give you the letter if you had space to carry it.");
    assert.equal(f.player.getAttribute(BITS) & LETTER_GIVEN, attributes[BITS] & LETTER_GIVEN);
    f.player.getInventory().deleteNumber(I.SPADE, 1);
    await h.converse(f, () => h.talk(f, jorral));
    assert.equal(count(f, I.LETTER_4), 1);
  }
  // Filled between his refusal's check and the letter itself.
  const f = await reach(t, "the letter"), was = kept(f);
  give(f, I.SPADE, 28);
  await h.continueLine(f);
  assert.deepEqual([count(f, I.LETTER_4), f.player.getAttribute(BITS)], [0, was.attributes[3]]);
});

const HAND_OVERS = { "the journal": "JOURNAL_4", "the scroll": "SCROLL", "Melina's amulet": "SAPPHIRE_AMULET", "the King's reply": "LETTER_4", "the finale": "LETTER_5" };
for (const [name, item] of Object.entries(HAND_OVERS)) {
  test(`${name}: nothing moves on for a player who no longer has it at the box that takes it`, async (t) => {
    const f = await reach(t, name);
    f.player.getInventory().deleteNumber(I[item], 1);
    const was = kept(f), floater = (161 << 16) | 18;
    f.player.getPacketSender().sendSubInterface(floater, 259, 1);
    clear(f);
    await h.continueLine(f);
    assert.deepEqual(kept(f), was);
    if (["SAPPHIRE_AMULET", "LETTER_4", "LETTER_5"].includes(item)) {
      assert.equal(chatbox(f), -1);
      assert.ok(!f.calls.some((c) => c.name === "sendInterfaceRemoval"));
      assert.equal(mounted(f, floater), 259);
    }
  });
}

for (const remove of [false, true]) {
  test(`the chest and amulet stay tied to the clicked slot (emptied: ${remove})`, async (t) => {
    for (const kind of ["amulet", "chest", "reversed"]) {
      const amulet = kind === "amulet", id = amulet ? I.SAPPHIRE_AMULET : I.CHEST;
      const f = actor(t, { at: beside(MELINA), attributes: { [GHOST]: 1, [TRADER]: 2 } });
      give(f, id);
      give(f, I.ENCHANTED_KEY);
      give(f, id);
      const inv = f.player.getInventory(), reversed = kind === "reversed";
      const target = amulet ? { kind: "npc", id: h.spawn(f, ...MELINA).getIndex() }
        : { kind: "inventory", id: reversed ? I.ENCHANTED_KEY : id, slot: reversed ? 1 : 2 };
      await until(f, () => h.dispatch(f, { type: "inventory_use_on", slot: amulet || reversed ? 2 : 1,
        itemId: amulet || reversed ? id : I.ENCHANTED_KEY, target }), amulet ? "Goodbye." : "You look in the chest");
      if (remove) inv.deleteAtSlot(2);
      await h.continueLine(f);
      assert.equal(inv.get(0)?.getId(), id, kind);
      assert.notEqual(inv.get(2)?.getId(), id, kind);
      if (amulet) assert.equal(f.player.getAttribute(GHOST), remove ? 1 : 2);
      else assert.equal(count(f, I.JOURNAL_4), remove ? 0 : 1);
    }
  });
}

test("Droalak drops no second scroll when one reaches the bank during the full-pack talk", async (t) => {
  const f = actor(t, { at: beside(DROALAK), attributes: { [GHOST]: 2 } });
  give(f, I.SPADE, 28);
  await until(f, talkTo(DROALAK), "Of course. Let me know");
  f.player.getBank(0).add(new h.core.Item(I.SCROLL, 1), false);
  await h.continueLine(f);
  assert.ok(!h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).some((g) => g.getItem().getId() === I.SCROLL));
});

test("the quest journal names the letter the player has", (t) => {
  const page = (attributes, items) => h.quest().buildJournal(actor(t, { at: beside(JORRAL), attributes, items }).player, h.quest()).join("\n");
  assert.ok(page(WITH_REPLY, ["LETTER_5"]).includes("I should take King Lathas's letter back to Jorral."));
  assert.ok(page(WITH_REPLY, []).includes("I should ask King Lathas for another letter for Jorral."));
});

// --- The ghosts ---------------------------------------------------------------------------------------------

test("post-quest Droalak stays without ghostspeak", async (t) => {
  for (const id of [6128, 3494]) {
    const f = actor(t, { at: beside(DROALAK), ghostspeak: false, stage: COMPLETE, attributes: ALL_TOLD });
    const said = await h.converse(f, talkTo([id, DROALAK[1]]).bind(null, f));
    assert.ok(!said.some((s) => /outpost|thank|Jorral/i.test(s)), JSON.stringify(said));
    assert.equal(f.player.getAttribute(BITS) & 32, 0);
  }
});

test("the enchanted ghostspeak amulet works at both ghosts", async (t) => {
  for (const who of [DROALAK, MELINA]) {
    const f = actor(t, { at: beside(who), ghostspeak: false, attributes: { [GHOST]: who === MELINA ? 1 : 0 }, items: ["SAPPHIRE_AMULET"] });
    f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(4250, 1));
    await talkTo(who)(f);
    assert.equal(h.shown(f).who, "PLAYER");
  }
});

test("Droalak and Melina are understood with Morytania legs 2 or better, as with the amulet (Wiki)", async (t) => {
  const heard = async (who, legs, setup) => {
    const f = actor(t, { at: beside(who), ghostspeak: false, ...setup });
    if (legs) f.player.getEquipment().setItem(h.core.Equipment.LEG_SLOT, new h.core.Item(I[legs], 1));
    return (await h.converse(f, () => h.talk(f, h.spawn(f, ...who))))[0];
  };
  for (const legs of ["MORYTANIA_LEGS_2", "MORYTANIA_LEGS_3", "MORYTANIA_LEGS_4"]) {
    assert.equal(await heard(DROALAK, legs), "PLAYER: Hello. Are you Droalak?", legs);
    assert.equal(await heard(MELINA, legs, { attributes: { [GHOST]: 1 }, items: ["SAPPHIRE_AMULET"] }), "PLAYER: If you don't mind me asking, are you Melina?", legs);
  }
  for (const legs of [null, "MORYTANIA_LEGS_1"]) assert.equal(await heard(DROALAK, legs), "Droalak: wooo wooo", String(legs));
});

// --- The quests in progress, newest first ----------------------------------------------------------------------

const RECENT_VARBIT = 16741, LAST_STARTED_VARBIT = 16760, LAST_COMPLETED_VARBIT = 16767, MAKING_HISTORY_ID = 97, ENCHANTED_KEY_ID = 98, OTHER = 5;
test("577cff7c ticks 1374, 1473, 1645, 98a0c03b, d189294a: each letter puts the quest first again, and its end The Enchanted Key", async (t) => {
  for (const [name, first] of [["the letter", MAKING_HISTORY_ID], ["the King's reply", MAKING_HISTORY_ID], ["the finale", ENCHANTED_KEY_ID]]) {
    const f = await reach(t, name), sender = f.player.getPacketSender();
    f.player.setAttribute("quests:recent", [OTHER, MAKING_HISTORY_ID]);
    const started = sender.getVarbit(LAST_STARTED_VARBIT);
    await h.continueLine(f);
    assert.equal(sender.getVarbit(RECENT_VARBIT), first, name);
    assert.equal(sender.getVarbit(RECENT_VARBIT + 1), OTHER, name);
    assert.equal(sender.getVarbit(LAST_STARTED_VARBIT), started, name);
    if (first === ENCHANTED_KEY_ID) assert.equal(sender.getVarbit(LAST_COMPLETED_VARBIT), MAKING_HISTORY_ID);
  }
});

async function dissolve(t) {
  const { sites } = require("../plugins/quests/makinghistory/data/enchanted-key.json");
  const last = sites.at(-1);
  const f = actor(t, { at: [last.x, last.y, 0], stage: COMPLETE, items: ["SPADE", "ENCHANTED_KEY"],
    attributes: { "enchanted-key:order": sites.map((s) => s.key), "enchanted-key:treasures-found": 10 } });
  const sender = f.player.getPacketSender();
  assert.equal(sender.getVarbit(RECENT_VARBIT), ENCHANTED_KEY_ID);
  await dig(f);
  assert.equal(chatbox(f), 193);
  assert.equal(sender.getVarbit(12393), 1);
  clear(f);
  // The harness records only outer calls. A close can also send busy inside a packet sender call.
  const send = sender.sendVarbit.bind(sender);
  f.busy = [];
  sender.sendVarbit = (id, value) => {
    if (id === 12393) f.busy.push(value);
    return send(id, value);
  };
  return f;
}

function finished(f, busy = 0) {
  assert.equal(f.player.getDialogueManager().isActive(), false);
  assert.ok(!f.player.getAttribute("quests:recent").includes(ENCHANTED_KEY_ID));
  assert.equal(f.player.getAttribute("quests:last-completed")[0], ENCHANTED_KEY_ID);
  assert.equal(f.player.getPacketSender().getVarbit(12393), busy);
  if (busy) assert.ok(!f.busy.includes(0), "no transient busy clear");
}

const FLOATER = (161 << 16) | 18;
const continueItem = (f) => f.connection.dispatch([{ type: "dialogue_continue", widgetId: 193 << 16, childIndex: 0 }], true);
for (const [name, open, target, group, busy] of [
  ["overlay", (f) => f.player.getPacketSender().sendSubInterface(FLOATER, 259, 1), FLOATER, 259],
  ...[0, 1].map((tab) => [`bank tab ${tab}`, (f) => f.player.getBank(tab).open(), MAIN_MODAL, BANK, 1]),
  ...[MAIN_MODAL, FLOATER].flatMap((uid) => [0, 3].map((type) =>
    [`modal ${type} on ${uid & 65535}`, (f) => f.player.getPacketSender().sendSubInterface(uid, 259, type), uid, 259])),
  ["busy modal", (f) => f.player.getPacketSender().setBusyModal(true).sendSubInterface(MAIN_MODAL, 259, 0), MAIN_MODAL, 259, 1],
  ["creation menu", WINDOWS["a creation menu"][0], CHAT_MODAL, CREATION_MENU],
]) {
  test(`dissolve box: ${name} survives Continue`, async (t) => {
    const f = await dissolve(t);
    open(f);
    if (group === CREATION_MENU) assert.equal(menuOpens.get(f.player), 1);
    if (name !== "overlay") finished(f, busy);
    await continueItem(f);
    h.ticks(f, 2);
    finished(f, busy);
    assert.equal(mounted(f, target), group);
    if (group === CREATION_MENU) assert.ok(f.player.getCreationMenu());
    else assert.equal(chatbox(f), -1);
    if (group === BANK) assert.equal(f.player.getInterfaceId(), BANK);
    assert.ok(!f.calls.some((c) => c.name === "sendInterfaceRemoval"));
  });
}

for (const amount of [true, false]) {
  test(`dissolve box: same-tick ${amount ? "amount" : "name"} prompt`, async (t) => {
    const f = await dissolve(t), answers = [], action = { execute: (...args) => answers.push(args.at(-1)) };
    if (amount) {
      f.player.setEnteredAmountAction(action);
      f.player.getPacketSender().sendEnterAmountPrompt("How many?");
    } else {
      f.player.setEnteredSyntaxAction(action);
      f.player.getPacketSender().sendEnterInputPrompt("What name?");
    }
    await f.connection.dispatch([amount ? { type: "dialogue_amount", amount: 5 } : { type: "dialogue_input", value: "abc" }], true);
    assert.deepEqual(answers, [amount ? 5 : "abc"]);
    assert.equal(chatbox(f), -1);
    finished(f);
  });
}
for (const group of [229, 231, 217, 193]) {
  test(`dissolve box: a lone ${group} takes its own Continue`, async (t) => {
    for (const when of ["now", "tick", "move"]) {
      const f = await dissolve(t);
      f.player.getPacketSender().sendSubInterface(FLOATER, 259, 1);
      if (group === 229) otherBox(f);
      if (group === 231) new h.core.NpcDialogue(0, 306, "Another NPC.").send(f.player);
      if (group === 217) new h.core.PlayerDialogue(0, "Another line.").send(f.player);
      if (group === 193) new h.core.ItemStatementDialogue(0, I.BUCKET, "A bucket.").send(f.player);
      if (when === "move") WAYS_OUT["moved away"](f);
      if (when === "tick") { h.tick(f); finished(f); }
      assert.equal(chatbox(f), group);
      await (group === 193 ? continueItem(f) : answerNow(f)());
      finished(f);
      assert.equal(chatbox(f), -1);
      assert.equal(mounted(f, FLOATER), 259);
      assert.ok(!f.calls.some((c) => c.name === "sendInterfaceRemoval"));
    }
  });
}

for (const way of ["moved away", "in a forced move", "casting a teleport", "breaking a teleport tablet"]) {
  test(`dissolve box: ${way}`, async (t) => {
    const f = await dissolve(t);
    await WAYS_OUT[way](f);
    h.tick(f);
    assert.equal(chatbox(f), -1);
    finished(f, way.includes("teleport") ? 1 : 0);
  });
}

function resetHistory(f) {
  const request = { player: f.player, key: "making_history", action: "reset" };
  h.PM.emitCustomEvent("quests:admin", request);
  assert.equal(request.handled, true);
  assert.equal(request.error, undefined);
  assert.equal(h.stage(f), 0);
  assert.equal(f.player.getPacketSender().getVarbit(13717), 0);
}

for (const [exit, leave] of [
  ["Continue", continueItem],
  ["stale close", (f) => h.PM.emitCustomEvent("interface:closed", { player: f.player, interfaceId: 193 })],
  ["logout", WAYS_OUT["logged out"]],
]) {
  test(`parent reset during dissolve: ${exit} cannot complete the key`, async (t) => {
    const f = await dissolve(t), sender = f.player.getPacketSender();
    const recent = () => [RECENT_VARBIT, LAST_STARTED_VARBIT, LAST_COMPLETED_VARBIT].map((id) => sender.getVarbit(id));
    resetHistory(f);
    const before = recent(), busy = sender.getVarbit(12393);
    assert.ok(!before.includes(ENCHANTED_KEY_ID));
    await leave(f);
    h.ticks(f, 2);
    assert.deepEqual(recent(), before);
    assert.ok(!f.player.getAttribute("quests:last-completed").includes(ENCHANTED_KEY_ID));
    assert.deepEqual([h.stage(f), sender.getVarbit(13717), busy, chatbox(f)], [0, 0, 0, -1]);
  });
}

test("parent reset during dissolve: preserve another busy owner", async (t) => {
  for (const open of [(f) => f.player.getPacketSender().setBusyModal(true), (f) => f.player.getBank(0).open(), WAYS_OUT["casting a teleport"]]) {
    const f = await dissolve(t), sender = f.player.getPacketSender();
    await open(f);
    resetHistory(f);
    assert.equal(sender.getVarbit(12393), 1);
    assert.ok(!f.busy.includes(0));
    assert.notEqual(chatbox(f), 193);
  }
});

for (const exit of ["continue", "unrelated close", "logout", "reset"]) {
  test(`the eleventh dig and its dissolve box: ${exit}`, async (t) => {
    const f = await dissolve(t), sender = f.player.getPacketSender();
    if (exit === "unrelated close") {
      sender.sendSubInterface((161 << 16) | 18, 259, 1);
      sender.closeInterface(259);
      assert.deepEqual([chatbox(f), sender.getVarbit(12393), sender.getVarbit(RECENT_VARBIT)], [193, 1, ENCHANTED_KEY_ID]);
    }
    if (exit === "logout") WAYS_OUT["logged out"](f);
    else await h.continueLine(f);
    assert.ok(!f.player.getAttribute("quests:recent").includes(ENCHANTED_KEY_ID));
    assert.equal(f.player.getAttribute("quests:last-completed")[0], ENCHANTED_KEY_ID);
    if (exit === "reset") {
      require("../plugins/quests/QuestCommand.plugin")._test.questCommand({ player: f.player, parts: ["quest", "the_enchanted_key", "reset"] });
      assert.notEqual(sender.getVarbit(LAST_COMPLETED_VARBIT), ENCHANTED_KEY_ID);
      assert.ok(!f.player.getAttribute("quests:last-completed").includes(ENCHANTED_KEY_ID));
    }
  });
}

// --- Dron's questions --------------------------------------------------------------------------------------------

test("Dron: a wrong answer, North West side of town among them, gets an insult and ends the talk", async (t) => {
  const insults = ["Don't waste my time!", "You know nothing!", "Leave me alone!", "Wrong, wrong, wrong!"].map((line) => `Dron: ${line}`);
  for (const [at, wrong] of [[3, "A steel mace"], [10, "North West side of town"], [10, "North side of the town"], [13, "14"]]) {
    const f = actor(t, { at: beside(DRON), attributes: { [WARR]: 1 } });
    const said = await h.converse(f, () => h.talk(f, h.spawn(f, ...DRON)), [...QUIZ.slice(0, at === 3 ? 2 : at), wrong]);
    assert.ok(insults.includes(said.at(-1)), `${wrong}: ${said.at(-1)}`);
    assert.equal(f.player.getAttribute(WARR), 1);
  }
});
