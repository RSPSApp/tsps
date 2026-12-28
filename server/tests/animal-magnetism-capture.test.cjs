// Run after `yarn build`: node --test tests/animal-magnetism-capture.test.cjs
// Animal Magnetism against the user's capture AnimalMagnetism (rev 243): what each talk and click shows the
// player, and when its stage and items change. Real packets, real plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { MODES, ownSong } = require("./helpers/own-song.cjs");

const REQUIRED = ["the_restless_ghost", "ernest_the_chicken", "priest_in_peril"];
const AT = {
  ava: [3093, 3357, 0], witch: [3099, 3370, 0], malcolm: [3617, 3530, 0], alice: [3628, 3527, 0],
  crone: [3463, 3559, 0], turael: [2931, 3536, 0], tree: [3108, 3346, 0], mine: [2977, 3250, 0], east: [2990, 3250, 0],
};
const SPAWN = { ava: 4408, witch: 4410, malcolm: 4415, alice: 504, crone: 2996, turael: 13651, tree: 4418 };
const CUTSCENE_STATUS = 542;
const MINIMAP_STATE = 6719;
let core, I, Skill;

before(async () => {
  h.key = "animal_magnetism";
  await h.setup([AT.ava, AT.malcolm, AT.crone, AT.turael, AT.mine].map(([x, y]) => [x, y]));
  core = h.core;
  I = core.ItemIdentifiers;
  Skill = core.Skill;
});
after(() => h.teardown());

/** An account that can do the quest, beside `who` (an NPC of this quest, spawned for it). */
function actor(t, who, stage, { items = [], amulet = true, done = REQUIRED, levels = 60 } = {}) {
  const [x, y, z] = AT[who];
  const f = h.actor(t, { stage, at: [x + 1, y, z], amulet, done, items: [] });
  for (const skill of [Skill.SLAYER, Skill.CRAFTING, Skill.RANGED, Skill.WOODCUTTING]) {
    f.player.getSkillManager().setMaxLevels(skill, levels);
    f.player.getSkillManager().setCurrentLevel(skill, levels, false);
  }
  for (const entry of items) {
    const [id, amount] = Array.isArray(entry) ? entry : [entry, 1];
    f.player.getInventory().adds(id, amount);
  }
  f.npc = who in SPAWN ? h.spawn(f, SPAWN[who], AT[who]) : null;
  f.sent = [];
  const sender = f.player.getPacketSender();
  for (const name of ["sendInterfaceDisplayState", "sendCameraMoveTo", "sendCameraLookAt", "sendCameraReset", "sendJingle", "sendAreaSound", "sendInterface", "sendClientScript", "sendInterfacePosition"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { f.sent.push({ tick: f.tick, name, args }); return original(...args); };
  }
  return f;
}
/** The completion scroll's model: [item, zoom] and where it is placed. */
const SCROLL_MODEL = (153 << 16) | 5;
const scrollModel = (f) => ({
  item: f.calls.filter((call) => call.name === "sendItemOnInterfaces" && call.args[0] === SCROLL_MODEL).map((call) => call.args.slice(1)),
  place: f.sent.filter((call) => call.name === "sendInterfacePosition" && call.args[0] === SCROLL_MODEL).map((call) => call.args.slice(1)),
});
const count = (f, id) => f.player.getInventory().getAmount(id);
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const xp = (f, skill) => f.player.getSkillManager().getExperience(skill);
const sounds = (f, from = 0) => f.calls.filter((call) => call.name === "sendSoundEffect" && call.tick >= from).map((call) => call.args[0]);
const heads = (f) => f.calls.filter((call) => call.name === "sendNpcHeadOnInterface").map((call) => call.args[0]);
const texts = (f, from = 0) => f.messages.slice(from).map((message) => message.text).filter((text) => !/^You have unlocked a new music track/.test(text));
const talk = (f, picks = [], op = 1) => h.converse(f, () => h.talk(f, f.npc, op), picks);
const expression = (f) => {
  const current = f.player.getDialogueManager().getCurrent();
  return current?.expression ?? current?.getExpression?.();
};

/** Continues lines until `text` is the one shown (answering menus from `picks`). */
async function until(f, text, picks = []) {
  const queue = [...picks];
  for (let i = 0; i < 200; i++) {
    const line = h.shown(f);
    if (!line) { h.tick(f); continue; }
    if (line.who !== "menu" && line.text.startsWith(text)) return line;
    if (line.who === "menu") {
      assert.ok(queue.length, `menu "${line.text}" before "${text}"`);
      await h.choose(f, queue.shift());
    } else await h.continueLine(f);
  }
  assert.fail(`never reached "${text}"; said ${JSON.stringify(f.said.slice(-4))}`);
}

/** A fresh login is busy for its first ticks. */
function ready(f) {
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
}
async function useItems(f, a, b) {
  ready(f);
  await f.connection.dispatch([{ type: "inventory_use_on", slot: slotOf(f, a), itemId: a, target: { kind: "inventory", slot: slotOf(f, b), id: b } }]);
  h.tick(f);
}
async function itemOption(f, id, option) {
  ready(f);
  await f.connection.dispatch([{ type: "inventory_action", slot: slotOf(f, id), itemId: id, widgetId: 3214, option }]);
  h.tick(f);
}
async function button(f, group, child) {
  await f.connection.dispatch([{ type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child, buttonNum: 1 }]);
  h.tick(f);
}

// -----------------------------------------------------------------------------------------------
// Ava: the start
// -----------------------------------------------------------------------------------------------

test("Ava asks with the quest prompt; the quest starts when her last line is continued (107-121)", async (t) => {
  const f = actor(t, "ava", 0);
  await h.talk(f, f.npc);
  assert.match(h.shown(f).text, /^Hello and welcome to my humble abode\./);
  assert.equal(heads(f).at(-1), 4408, "the spawn's head, as live sends it");
  assert.equal(expression(f), 556);
  await h.continueLine(f);
  assert.deepEqual(h.shown(f), { who: "menu", text: "Yes.|No.", title: "Start the Animal Magnetism quest?" });
  await h.choose(f, "Yes.");
  assert.equal(h.shown(f).text, "I would be happy to make your home a better place.");
  await until(f, "I'll use one for my bed");
  assert.equal(h.stage(f), 0, "not while her last line is still up");
  await h.continueLine(f);
  assert.equal(h.stage(f), 10);
  assert.equal(h.shown(f).text, "Very well then, I shall await my mystery prize with bated breath.");
  assert.ok(texts(f).some((text) => /You've started a new quest/.test(text)));
});

test("No. keeps the quest unstarted", async (t) => {
  const f = actor(t, "ava", 0);
  const said = await talk(f, ["No."]);
  assert.equal(said[2], "PLAYER: I'm not much into interior design, to tell the truth.");
  assert.equal(h.stage(f), 0);
});

test("Ava's Trade and Devices are her busy line until the quest is done (158, 162, 2335)", async (t) => {
  const f = actor(t, "ava", 10);
  for (const op of [3, 4]) {
    await h.talk(f, f.npc, op);
    assert.equal(h.shown(f).text, "Hello there, I'm busy with my research. Come back in a bit, could you?");
    assert.equal(expression(f), 589);
    assert.notEqual(f.player.getInterfaceId(), 67);
    await h.continueLine(f);
    assert.equal(h.shown(f), null);
  }
  const done = actor(t, "ava", 240);
  ready(done);
  await done.connection.dispatch([{ type: "npc_option", index: done.npc.getIndex(), clickType: 4 }]);
  h.ticks(done, 3);
  assert.equal(done.player.getInterfaceId(), 67);
  const cost = done.calls.filter((call) => call.name === "sendString" && call.args[1] === ((67 << 16) | 6));
  assert.match(cost.at(-1).args[0], /999 coins/);
  // Trade is her shop then (3676).
  const shopper = actor(t, "ava", 240);
  ready(shopper);
  await shopper.connection.dispatch([{ type: "npc_option", index: shopper.npc.getIndex(), clickType: 3 }]);
  let opened = null;
  const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");
  const open = ShopManager.open;
  t.after(() => { ShopManager.open = open; });
  ShopManager.open = function (player, shopId, ...rest) { opened = shopId; return open.call(this, player, shopId, ...rest); };
  h.ticks(shopper, 3);
  assert.equal(h.shown(shopper), null, "no busy line");
  assert.equal(opened, 1031, "Ava's Odds and Ends");
});

test("without the requirements Ava only has her busy line", async (t) => {
  const f = actor(t, "ava", 0, { done: ["ernest_the_chicken"] });
  const said = await talk(f);
  assert.deepEqual(said, ["Ava: Hello there, I'm busy with my research. Come back in a bit, could you?"]);
  assert.equal(h.stage(f), 0);
});

// -----------------------------------------------------------------------------------------------
// The farm
// -----------------------------------------------------------------------------------------------

test("Malcolm needs a ghostspeak amulet; his message moves the stage when the talk ends (1028-1060)", async (t) => {
  const deaf = actor(t, "malcolm", 10, { amulet: false });
  await talk(deaf, ["I'm okay, thank you."]);
  assert.equal(h.stage(deaf), 10);
  const f = actor(t, "malcolm", 10);
  await h.talk(f, f.npc);
  assert.equal(heads(f).at(-1) ?? 4415, 4415);
  const said = await h.converse(f, async () => {}, ["Your animals don't look too healthy."]);
  assert.equal(h.stage(f), 20, said.join(" / "));
});

test("Morytania legs 2 or better stand in for the ghostspeak amulet with Malcolm (Wiki)", async (t) => {
  for (const legs of [I.MORYTANIA_LEGS_2, I.MORYTANIA_LEGS_4]) {
    const f = actor(t, "malcolm", 10, { amulet: false });
    f.player.getEquipment().setItem(core.Equipment.LEG_SLOT, new core.Item(legs, 1));
    const said = await talk(f, ["Your animals don't look too healthy."]);
    assert.equal(h.stage(f), 20, said.join(" / "));
  }
  const plain = actor(t, "malcolm", 10, { amulet: false });
  plain.player.getEquipment().setItem(core.Equipment.LEG_SLOT, new core.Item(I.MORYTANIA_LEGS_1, 1));
  assert.deepEqual(await talk(plain, ["Your animals don't look too healthy."]), ["Malcolm: Woo woo!"]);
  assert.equal(h.stage(plain), 10);
});

test("without the amulet or the legs Malcolm is never understood, at any stage (Wiki)", async (t) => {
  const before = actor(t, "malcolm", 0, { amulet: false });
  assert.deepEqual(await talk(before, ["Your animals don't look too healthy."]), ["Malcolm: Woo woo!"]);
  assert.equal(h.stage(before), 0);
  const savings = actor(t, "malcolm", 30, { amulet: false });
  assert.deepEqual(await talk(savings, ["Your animals don't look too healthy."]), ["Malcolm: Woo woo!"]);
  assert.equal(h.stage(savings), 30);

  const shop = actor(t, "malcolm", 100, { amulet: false, items: [[I.ECTO_TOKEN, 20]] });
  assert.deepEqual(await talk(shop, ["Could I buy those chickens now, then?", "Could I buy 2 chickens?"]), ["Malcolm: Woo woo!"]);
  assert.equal(count(shop, I.UNDEAD_CHICKEN), 0);
  assert.equal(count(shop, I.ECTO_TOKEN), 20);
  ready(shop);
  await shop.connection.dispatch([{ type: "item_on_npc", targetIndex: shop.npc.getIndex(), itemId: I.ECTO_TOKEN, slot: slotOf(shop, I.ECTO_TOKEN), widgetId: 149 << 16 }]);
  h.ticks(shop, 4);
  assert.equal(h.shown(shop), null, "no remark on an item either");
});

test("Alice greets and offers her menu before every quest line; the stage moves on the last continue (1113-1129)", async (t) => {
  const f = actor(t, "alice", 20);
  await h.talk(f, f.npc);
  assert.equal(h.shown(f).text, "Hello. How can I help you?");
  assert.equal(expression(f), 588);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "What are you selling?|Can you give me any Farming advice?|I'm okay, thank you.|I'm here about a quest.");
  await h.choose(f, "I'm here about a quest.");
  await until(f, "I have a message from Malcolm.");
  await until(f, "Ever since that day, I've not been able to speak to him.");
  await until(f, "I'll have a word with him, then");
  assert.equal(h.stage(f), 20);
  await h.continueLine(f);
  assert.equal(h.stage(f), 30);
  const again = await talk(f, ["I'm here about a quest."]);
  assert.deepEqual(again.slice(-3), ["PLAYER: I'm here about that quest.", "Alice: Have you spoken to my husband yet?", "PLAYER: I'm working on it"]);
  assert.equal(h.stage(f), 30);
});

test("Alice's other stages: savings, bank pass, the reminders and her thanks from stage 80 (1167-1299, 1579, 1649)", async (t) => {
  const savings = actor(t, "alice", 40);
  const said = await talk(savings, ["I'm here about a quest."]);
  assert.ok(said.includes("PLAYER: Malcolm says he put the cash in the bank."));
  assert.equal(h.stage(savings), 50);
  const bank = actor(t, "alice", 60);
  assert.ok((await talk(bank, ["I'm here about a quest."])).includes("PLAYER: Malcolm says he won't trust me with the bank pass."));
  assert.equal(h.stage(bank), 70);
  for (const [stage, line] of [[50, "Alice: Have you asked him about the bank pass?"], [70, "Alice: Have you found a way for me to talk to my husband yet?"], [76, "Alice: Have you handed him an enhanced amulet?"]]) {
    const f = actor(t, "alice", stage);
    const lines = await talk(f, ["I'm here about a quest."]);
    assert.equal(lines[0], "Alice: Hello. How can I help you?");
    assert.ok(lines.includes(line), `${stage}: ${lines.join(" / ")}`);
    assert.equal(h.stage(f), stage);
  }
  for (const stage of [80, 100, 200]) {
    const f = actor(t, "alice", stage);
    await h.talk(f, f.npc);
    assert.match(h.shown(f).text, /^Hello, friend, and thanks for allowing me to talk to my husband Malcolm\./);
    assert.equal(expression(f), 568);
    await h.continueLine(f);
    assert.equal(h.shown(f).text, "What are you selling?|Can you give me any Farming advice?|I'm okay, thank you.");
  }
});

// rsprox.com bddf481588aa420ea6249abd7f2f843b, ticks 6839-6867: Alice before Malcolm has been talked to.
test("Alice's first talk about the chickens has live's chat animations", async (t) => {
  const f = actor(t, "alice", 10);
  await h.talk(f, f.npc);
  for (const [text, animation] of [
    ["I am after one of your, er, unhealthier poultry.", 555],
    ["You need those useless, undead chickens?", 589],
    ["You need to talk to my husband", 589],
    ["Whyever would this be?", 554],
    ["Can't you see, he is dead.", 610],
  ]) {
    await until(f, text, ["I'm here about a quest."]);
    assert.equal(expression(f), animation, text);
  }
  await h.continueLine(f);
  assert.equal(h.stage(f), 10, "only Malcolm moves the quest on");
});

// rsprox.com 6a2e12566b9e46298af1fce846130f3c, tick 1051: Ghosts Ahoy is done, so the player reminds her of it.
test("after Ghosts Ahoy the player recalls Necrovarus to the crone with live's chat animation", async (t) => {
  const f = actor(t, "crone", 70, { done: [...REQUIRED, "ghosts_ahoy"] });
  await h.talk(f, f.npc);
  await until(f, "In addition, when I was attempting to thwart Necrovarus", ["I'm here about the farmers east of here."]);
  assert.equal(expression(f), 591);
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^Well, the poor young lady has such family problems/);
});

test("the crone: the hair is a message box, the amulet comes when the second talk ends (1411-1429, 1453)", async (t) => {
  const f = actor(t, "crone", 70);
  await h.talk(f, f.npc);
  assert.equal(h.shown(f).text, "I'm here about the farmers east of here.");
  await until(f, "In a flash, the crone whisks away an unseen hair from your shoulder.");
  assert.equal(f.player.getDialogueManager().getCurrent().constructor.name, "StatementDialogue");
  await until(f, "The second amulet will be useful");
  assert.equal(h.stage(f), 70);
  await h.continueLine(f);
  assert.equal(h.stage(f), 73);

  await h.talk(f, f.npc);
  await until(f, "Just being a good neighbour.");
  assert.equal(count(f, I.CRONE_MADE_AMULET), 0);
  assert.equal(h.stage(f), 73);
  await h.continueLine(f);
  assert.equal(count(f, I.CRONE_MADE_AMULET), 1);
  assert.equal(h.stage(f), 76);

  assert.ok((await talk(f)).includes("Old crone: Disgraceful! Deliver that amulet; a young lady's happiness depends upon it."));
  f.player.getInventory().deleteNumber(I.CRONE_MADE_AMULET, 1);
  const lost = await talk(f);
  assert.equal(lost.at(-1), "Old crone: Here you are; luckily, I saved some of Alice's hair in case you were careless. Which you were.");
  assert.equal(count(f, I.CRONE_MADE_AMULET), 1);

  const bare = actor(t, "crone", 73, { amulet: false });
  assert.equal((await talk(bare)).at(-1), "Old crone: I most certainly am, but you don't have an ghostspeak amulet.");
  assert.equal(h.stage(bare), 73);
});

// rsprox.com 6a2e12566b9e46298af1fce846130f3c, ticks 1033-1102, and c8aad1271f484ae8b7d09803c79f8a0d, 5742-5819.
test("after Ghosts Ahoy the crone asks which matter first, at every stage of this quest she has", async (t) => {
  const MENU = "I'm here about Necrovarus.|I'm here about the farmers east of here.";
  const FARMERS = "I'm here about the farmers east of here.";
  const f = actor(t, "crone", 70, { done: [...REQUIRED, "ghosts_ahoy"] });
  await h.talk(f, f.npc);
  assert.equal(h.shown(f).text, MENU);
  await h.choose(f, FARMERS);
  assert.equal(h.shown(f).text, FARMERS);
  await until(f, "In addition, when I was attempting to thwart Necrovarus");
  await until(f, "In a flash, the crone whisks away an unseen hair from your shoulder.");
  assert.equal(f.player.getDialogueManager().getCurrent().constructor.name, "StatementDialogue");
  await until(f, "The second amulet will be useful");
  assert.equal(h.stage(f), 70);
  await h.continueLine(f);
  assert.equal(h.stage(f), 73);

  await h.talk(f, f.npc);
  assert.equal(h.shown(f).text, MENU);
  await until(f, "Just being a good neighbour.", [FARMERS]);
  await h.continueLine(f);
  assert.equal(count(f, I.CRONE_MADE_AMULET), 1);
  assert.equal(h.stage(f), 76);
  assert.equal((await talk(f, [FARMERS])).at(-1), "Old crone: Disgraceful! Deliver that amulet; a young lady's happiness depends upon it.");

  // The other option is her Ghosts Ahoy answer and leaves this quest alone.
  const other = actor(t, "crone", 70, { done: [...REQUIRED, "ghosts_ahoy"] });
  const said = await talk(other, ["I'm here about Necrovarus."]);
  assert.match(said.at(-1), /^Old crone: So Necrovarus has let the ghosts go free/);
  assert.equal(h.stage(other), 70);

  // Walking off closes the menu with nothing changed, and two clicks in one tick open one menu.
  await h.talk(other, other.npc);
  const at = other.player.getLocation();
  await other.connection.dispatch([{ type: "move", worldX: at.getX(), worldY: at.getY() - 1, modifierFlags: 0, run: false }]);
  h.ticks(other, 2);
  assert.equal(h.shown(other), null);
  assert.equal(h.stage(other), 70);
  await other.connection.dispatch([{ type: "npc_option", index: other.npc.getIndex(), clickType: 1 }, { type: "npc_option", index: other.npc.getIndex(), clickType: 1 }]);
  for (let i = 0; i < 20 && !h.shown(other); i++) h.tick(other);
  assert.equal(h.shown(other).text, MENU);
});

// rsprox.com bddf481588aa420ea6249abd7f2f843b, ticks 7283 and 7353: no Ghosts Ahoy, no menu.
test("without Ghosts Ahoy the crone has no menu at stages 70, 73 and 76", async (t) => {
  for (const stage of [70, 73, 76]) {
    const f = actor(t, "crone", stage);
    await h.talk(f, f.npc);
    assert.equal(h.shown(f).text, "I'm here about the farmers east of here.");
    assert.equal(h.shown(f).who, "PLAYER");
  }
});

test("from stage 80 the crone is thanked, with no menu for a player without Ghosts Ahoy (2120)", async (t) => {
  const f = actor(t, "crone", 100);
  const said = await talk(f);
  assert.deepEqual(said.slice(0, 2), [
    "PLAYER: I'm here about the farmers east of here.",
    "PLAYER: Hello there, just dropping in to thank you again. It all went perfectly. Alice and Malcolm can communicate again.",
  ]);
  assert.equal(said.length, 5);
});

test("Malcolm takes the amulet when the talk ends; declining keeps it (1603-1631)", async (t) => {
  const f = actor(t, "malcolm", 76, { items: [I.CRONE_MADE_AMULET] });
  await talk(f, ["I don't think I'm ready to hand it over yet."]);
  assert.equal(h.stage(f), 76);
  assert.equal(count(f, I.CRONE_MADE_AMULET), 1);
  await h.talk(f, f.npc);
  await until(f, "Lucky we had such a brilliant idea.", ["Okay, you need it more than I do, I suppose."]);
  assert.equal(h.stage(f), 76);
  await h.continueLine(f);
  assert.equal(h.stage(f), 80);
  assert.equal(count(f, I.CRONE_MADE_AMULET), 0);
});

// -----------------------------------------------------------------------------------------------
// The chicken chase
// -----------------------------------------------------------------------------------------------

/** One tick of the scene: the harness's, and the actors' walks (the harness moves only the player). */
function sceneTick(f) {
  h.tick(f);
  for (const npc of core.World.getNpcs()) {
    if (npc?.__questSceneOwner === f.player) npc.getMovementQueue().process();
  }
}
const tileOf = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const actorOf = (f, id) => [...core.World.getNpcs()].find((npc) => npc?.__questSceneOwner === f.player && npc.getId() === id);
const SceneData = require("../plugins/quests/animalmagnetism/data/scene.json");
/** A scene actor's tile as a source tile of the farm. */
function sourceTile(f, npc) {
  const base = actorOf(f, 4414) ?? npc;
  void base;
  const here = npc.getLocation();
  const me = f.player.getLocation();
  // The player stands on the copy of (3630, 3533) for the whole scene.
  return [here.getX() - me.getX() + SceneData.at[0], here.getY() - me.getY() + SceneData.at[1]];
}
async function sceneLine(f, text, limit = 60) {
  for (let i = 0; i < limit; i++) {
    const line = h.shown(f);
    if (line && line.text.startsWith(text)) return line;
    assert.ok(!line || line.who !== "menu");
    sceneTick(f);
  }
  assert.fail(`scene line "${text}" never came; said ${JSON.stringify(f.said.slice(-3))}`);
}
async function sceneContinue(f) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 }]);
  sceneTick(f);
}

for (const mode of MODES) {
  test(`the chicken chase leaves the player's own song on in ${mode} mode`, async (t) => {
    const f = actor(t, "malcolm", 80);
    await h.talk(f, f.npc);
    await until(f, "Stand back while I catches 'em, ya city slicker.");
    const check = ownSong(f.player, mode);
    for (let i = 0; i < 200 && h.stage(f) < 100; i++) await (h.shown(f) ? sceneContinue(f) : sceneTick(f));
    for (let i = 0; i < 40; i++) await (h.shown(f) ? sceneContinue(f) : sceneTick(f));
    assert.equal(f.player.getPacketSender().getVarbit(CUTSCENE_STATUS), 0, "the scene is over");
    check(235, 236);
  });
}

test("Malcolm's chicken chase plays in a copy of the farm and ends clean (1674-1842, issue 3300)", async (t) => {
  const f = actor(t, "malcolm", 80);
  await h.talk(f, f.npc);
  await until(f, "Stand back while I catches 'em, ya city slicker.");
  assert.equal(h.stage(f), 80);
  const from = tileOf(f);
  const start = f.tick;
  await sceneContinue(f);
  assert.equal(h.stage(f), 90);
  assert.equal(h.shown(f), null, "the chat closes for the fade");
  for (let i = 0; i < 3; i++) sceneTick(f);
  assert.ok(f.tick - start >= 3);
  const inCopy = f.player.getLocation();
  assert.ok(inCopy.getX() !== 3618 || inCopy.getY() !== 3530, "the player is moved into the copy");
  assert.ok(actorOf(f, 4414), "Malcolm's scene form");
  assert.ok(actorOf(f, 4419), "the fowl");
  assert.equal(f.player.getPacketSender().getVarbit(CUTSCENE_STATUS), 1);
  assert.ok(f.player.getMovementQueue().isMovementBlocked?.() ?? true);

  const lines = [
    ["Here, chicky chicky!", 4414, 588],
    ["Git 'ere, yer pesky bird!", 4414, 588],
    ["Where'd she go?", 4414, 588],
    ["Git orf my laaand!", 4414, 614],
    ["You heard my husband: leave now!", 4422, 614],
    ["Always the same; I can never get these animals to myself.", 4420, 615],
    ["You killed Bessie!", 4422, 614],
    ["Buying cowhides and feathers - ahh, that chicken is next; feathers for me!", 4420, 568],
    ["Woo woo woo!", 4419, 588],
    ["Well, that's one way to catch a chicken, I suppose.", null, 588],
  ];
  const shownAt = [];
  const bessie = [];
  for (const [index, [text, head, anim]] of lines.entries()) {
    const continued = f.tick;
    const line = await sceneLine(f, text);
    shownAt.push(f.tick - continued);
    if (head) assert.equal(line.npcId, head, text);
    else assert.equal(line.who, "PLAYER");
    assert.equal(expression(f), anim, text);
    if (index === 0) {
      assert.ok(f.sent.some((call) => call.name === "sendCameraMoveTo"), "the camera is placed");
      assert.ok(f.sent.some((call) => call.name === "sendJingle" && call.args[0] === 235));
      assert.deepEqual(sourceTile(f, actorOf(f, 4414)), [3627, 3530], "Malcolm walked up two tiles");
    }
    if (index === 3) {
      assert.deepEqual(sourceTile(f, actorOf(f, 4421)), [3630, 3529], "the cow");
      assert.deepEqual(sourceTile(f, actorOf(f, 4420)), [3630, 3529], "the cow killer");
      assert.ok(actorOf(f, 4422), "Alice walks in");
      const cow = actorOf(f, 4421);
      for (const name of ["performAnimation", "showHitsplat"]) {
        const original = cow[name].bind(cow);
        cow[name] = (...args) => { bessie.push([name, f.tick, args[0]?.getId?.() ?? args[0]]); return original(...args); };
      }
    }
    if (index === 8) assert.equal(h.stage(f), 90);
    if (index === 9) {
      assert.equal(h.stage(f), 100, "Malcolm has bagged the fowl (1821)");
      assert.equal(actorOf(f, 4419), undefined, "the fowl is gone");
    }
    // A player reads for a moment: the next part starts from the continue, not from the line.
    for (let i = 0; i < 2; i++) sceneTick(f);
    await sceneContinue(f);
  }
  // Recorded gaps between a continue and the next line: 25 after the first chase, 18, 12, then the short ones.
  assert.deepEqual(shownAt.slice(1), [25, 18, 12, 0, 1, 2, 0, 9, 10]);
  assert.equal(actorOf(f, 4421), undefined, "Bessie is gone after the hit");
  // rsprox.com 6a2e12566b9e46298af1fce846130f3c: hit for 8 at 1275, seq 5851 at 1276.
  assert.deepEqual(bessie.map(([name, , value]) => [name, value]), [["showHitsplat", 8], ["performAnimation", 5851]]);
  assert.equal(bessie[1][1] - bessie[0][1], 1, "a tick after the hit");

  for (let i = 0; i < 12; i++) sceneTick(f);
  assert.deepEqual(tileOf(f), from, "back where the chase began");
  assert.equal(f.player.getPacketSender().getVarbit(CUTSCENE_STATUS), 0);
  assert.equal(f.player.getPacketSender().getVarbit(MINIMAP_STATE), 0);
  // Normal world 6a2e12566b9e46298af1fce846130f3c, ticks 1199 and 1304.
  assert.deepEqual(f.sent.filter((call) => call.name === "sendJingle").map((call) => call.args), [[235, 104000], [236, 5000]]);
  assert.equal(f.sent.filter((call) => call.name === "sendCameraReset").length >= 1, true);
  assert.equal([...core.World.getNpcs()].some((npc) => npc?.__questSceneOwner === f.player), false, "no actor is left behind");
  assert.equal(f.player.getMovementQueue().isMovementBlocked?.() ?? false, false, "the player can walk again");
  assert.equal(h.stage(f), 100);
});

/** Talks Malcolm into the chase on a recorded pair of tiles, up to its first line. */
async function startChase(t, playerTile, malcolmTile) {
  const f = actor(t, "malcolm", 80);
  f.npc.setLocation(new core.Location(...malcolmTile));
  f.player.moveTo(new core.Location(...playerTile));
  h.tick(f);
  await h.talk(f, f.npc);
  await until(f, "Stand back while I catches 'em, ya city slicker.");
  assert.deepEqual(tileOf(f), playerTile);
  await sceneContinue(f);
  await sceneLine(f, "Here, chicky chicky!");
  assert.notDeepEqual(tileOf(f), playerTile, "in the copy");
  return f;
}

// rsprox.com 6a2e12566b9e46298af1fce846130f3c (1196, 1313) and c8aad1271f484ae8b7d09803c79f8a0d (5937, 6058).
for (const [playerTile, malcolmTile] of [[[3621, 3530, 0], [3621, 3531, 0]], [[3613, 3528, 0], [3613, 3527, 0]]]) {
  test(`the chase ends on the tile it began from: ${playerTile.slice(0, 2)}`, async (t) => {
    const f = await startChase(t, playerTile, malcolmTile);
    for (let line = 0; line < 10; line++) {
      for (let i = 0; i < 60 && !h.shown(f); i++) sceneTick(f);
      assert.ok(h.shown(f), `line ${line} is up`);
      await sceneContinue(f);
    }
    for (let i = 0; i < 12; i++) sceneTick(f);
    assert.equal(h.stage(f), 100);
    assert.deepEqual(tileOf(f), playerTile);
  });
}

test("a chase cut short leaves the player on the tile it began from", async (t) => {
  const from = [3621, 3530, 0], malcolm = [3621, 3531, 0];
  const EXIT = "animal-magnetism:scene-exit";

  const gone = await startChase(t, from, malcolm);
  assert.deepEqual(gone.player.getAttribute(EXIT), from, "what a server stop would restore at login");
  const grave = { player: gone.player, tile: null };
  h.PM.emitCustomEvent("gravestones:grave-location", grave);
  assert.deepEqual(grave.tile, { x: from[0], y: from[1], z: from[2] }, "a death's grave");
  gone.player.getArea().leave(gone.player, true);
  assert.deepEqual(tileOf(gone), from, "a logout is saved there");

  const moved = await startChase(t, from, malcolm);
  moved.player.getArea().leave(moved.player, false);
  assert.deepEqual(tileOf(moved), from, "the copy ended some other way");
  assert.equal(moved.player.getPacketSender().getVarbit(CUTSCENE_STATUS), 0);
});

test("a logout inside the chase leaves stage 90 and Malcolm starts it again", async (t) => {
  const f = actor(t, "malcolm", 80);
  await h.talk(f, f.npc);
  await until(f, "Stand back while I catches 'em, ya city slicker.");
  await sceneContinue(f);
  await sceneLine(f, "Here, chicky chicky!");
  f.player.getArea().leave(f.player, true);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  for (let i = 0; i < 40; i++) sceneTick(f);
  assert.equal(h.stage(f), 90);
  assert.equal([...core.World.getNpcs()].some((npc) => npc?.__questSceneOwner === f.player), false);

  const back = actor(t, "malcolm", 90);
  await h.talk(back, back.npc);
  await until(back, "Stand back while I catches 'em, ya city slicker.");
  await sceneContinue(back);
  await sceneLine(back, "Here, chicky chicky!");
});

// -----------------------------------------------------------------------------------------------
// Chickens
// -----------------------------------------------------------------------------------------------

test("Malcolm sells as he thanks the player; every option of his menu answers (1858-1921)", async (t) => {
  const f = actor(t, "malcolm", 100, { items: [[I.ECTO_TOKEN, 25]] });
  await h.talk(f, f.npc);
  assert.equal(h.shown(f).text, "Hello, how can I help you? I'm sellin' if you have ecto- tokens.");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Could I buy those chickens now, then?|Your animals don't look too healthy.|I'm okay, thank you.|Where can I get these ecto-tokens?");
  await until(f, "Could I buy 2 chickens?", ["Could I buy those chickens now, then?", "Could I buy 2 chickens?"]);
  assert.equal(count(f, I.UNDEAD_CHICKEN), 0);
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^Great! I'm laying away me tokens/);
  assert.equal(count(f, I.UNDEAD_CHICKEN), 2);
  assert.equal(count(f, I.ECTO_TOKEN), 5);
  await h.continueLine(f);
  assert.equal(h.stage(f), 100, "buying does not move the stage");

  const poor = await talk(f, ["Could I buy those chickens now, then?", "Could I buy 1 chicken now?"]);
  assert.match(poor.at(-1), /^Malcolm: I'm not a charity here, ya know\./);
  assert.equal(count(f, I.UNDEAD_CHICKEN), 2);
  f.player.getInventory().adds(I.ECTO_TOKEN, 5);
  const one = await talk(f, ["Could I buy those chickens now, then?", "Could I buy 1 chicken now?"]);
  assert.match(one.at(-1), /^Malcolm: Ta, some day soon/);
  assert.equal(count(f, I.UNDEAD_CHICKEN), 3);
  assert.equal(count(f, I.ECTO_TOKEN), 0);

  assert.match((await talk(f, ["Could I buy those chickens now, then?", "Your animals don't look too healthy; I'll buy elsewhere."])).at(-1), /^Malcolm: Har har/);
  assert.equal((await talk(f, ["Where can I get these ecto-tokens?"]))[2], "PLAYER: Where can I get ecto-tokens?");
  assert.equal((await talk(f, ["I'm okay, thank you."])).at(-1), "PLAYER: I'm okay, thank you.");
  assert.ok((await talk(f, ["Your animals don't look too healthy."])).length > 4);
});

test("Ava takes both chickens when the talk ends (2337-2350); one at a time goes through stage 110", async (t) => {
  const f = actor(t, "ava", 100, { items: [[I.UNDEAD_CHICKEN, 2]] });
  await h.talk(f, f.npc);
  await until(f, "Here they are.");
  await h.continueLine(f);
  assert.equal(count(f, I.UNDEAD_CHICKEN), 2, "still held while she talks");
  const rest = await h.converse(f, async () => {});
  assert.equal(count(f, I.UNDEAD_CHICKEN), 0, rest.join(" / "));
  assert.equal(h.stage(f), 120);

  const single = actor(t, "ava", 100, { items: [I.UNDEAD_CHICKEN] });
  await talk(single);
  assert.equal(h.stage(single), 110);
  assert.equal(count(single, I.UNDEAD_CHICKEN), 0);
  const none = await talk(single);
  assert.equal(h.stage(single), 110, none.join(" / "));
  single.player.getInventory().adds(I.UNDEAD_CHICKEN, 1);
  const second = await talk(single);
  assert.equal(second[0], "PLAYER: Here's the second one for my reward.");
  assert.match(second[1], /^Ava: Amazing! Success!/);
  assert.equal(h.stage(single), 120);
  assert.equal(count(single, I.UNDEAD_CHICKEN), 0);

  const empty = actor(t, "ava", 100);
  await talk(empty);
  assert.equal(h.stage(empty), 100);
});

// -----------------------------------------------------------------------------------------------
// The magnet
// -----------------------------------------------------------------------------------------------

test("the Witch picks the iron when the talk ends, and turns curt once Ava has her magnet (2374-2436, 2841)", async (t) => {
  const f = actor(t, "witch", 120, { items: [[I.IRON_BAR, 5]] });
  await h.talk(f, f.npc);
  assert.equal(heads(f).at(-1), 4410);
  await h.converse(f, async () => {});
  assert.equal(h.stage(f), 130);
  await h.talk(f, f.npc);
  const first = h.shown(f);
  assert.equal(count(f, I.IRON_BAR), 5, first.text);
  await h.converse(f, async () => {});
  assert.equal(count(f, I.IRON_BAR), 0);
  assert.equal(count(f, I.SELECTED_IRON), 1);
  assert.equal(h.stage(f), 140);
  f.player.getInventory().deleteNumber(I.SELECTED_IRON, 1);
  await talk(f);
  assert.equal(count(f, I.SELECTED_IRON), 1, "a lost bar is replaced");

  const few = actor(t, "witch", 130, { items: [[I.IRON_BAR, 3]] });
  await talk(few);
  assert.equal(h.stage(few), 130);
  assert.equal(count(few, I.IRON_BAR), 3);

  const later = actor(t, "witch", 150);
  assert.deepEqual(await talk(later), [
    "Witch: Hello my ickle...oh, it's you. What do you want?",
    "PLAYER: I wondered whether you had anything interesting to say.",
    "Witch: Clearly not.",
  ]);
});

test("hammering the selected iron: wrong place, wrong way, then the magnet (2542, 2563, 2571)", async (t) => {
  const away = actor(t, "ava", 140, { items: [I.SELECTED_IRON, I.HAMMER] });
  await useItems(away, I.HAMMER, I.SELECTED_IRON);
  assert.deepEqual(texts(away).slice(-1), ["You aren't in the right area for this to work."]);
  assert.deepEqual(away.animations.map((a) => a.id), [5365]);
  assert.deepEqual(sounds(away), [3280]);
  assert.equal(h.shown(away), null, "a game message, no box");

  // The recorded tiles: refused on 2991,3250 (2542), answered on the mine's north edge at 2978,3250 (2571).
  const east = actor(t, "east", 140, { items: [I.SELECTED_IRON, I.HAMMER] });
  await useItems(east, I.HAMMER, I.SELECTED_IRON);
  assert.deepEqual(texts(east).slice(-1), ["You aren't in the right area for this to work."]);

  const f = actor(t, "mine", 140, { items: [I.SELECTED_IRON, I.HAMMER] });
  f.player.setPositionToFace(new core.Location(AT.mine[0] + 1, AT.mine[1] - 3, 0));
  h.tick(f);
  await useItems(f, I.SELECTED_IRON, I.HAMMER);
  assert.deepEqual(texts(f).slice(-1), ["You think that facing North might work better."]);
  assert.equal(count(f, I.BAR_MAGNET), 0);
  f.player.setPositionToFace(new core.Location(AT.mine[0] + 1, AT.mine[1] + 5, 0));
  h.tick(f);
  await useItems(f, I.HAMMER, I.SELECTED_IRON);
  assert.deepEqual(texts(f).slice(-1), ["You hammer the iron bar and create a magnet."]);
  assert.equal(count(f, I.BAR_MAGNET), 1);
  assert.equal(count(f, I.SELECTED_IRON), 0);
  assert.deepEqual(f.animations.map((a) => a.id), [5365, 5365]);
  assert.equal(h.stage(f), 140);
});

test("Ava takes the magnet with the Crafting message (2792-2803)", async (t) => {
  const f = actor(t, "ava", 140, { items: [I.BAR_MAGNET] });
  const before = xp(f, Skill.CRAFTING);
  await h.talk(f, f.npc);
  assert.equal(h.shown(f).text, "I've manufactured the magnet; here it is.");
  await h.continueLine(f);
  assert.equal(count(f, I.BAR_MAGNET), 1);
  assert.equal(h.stage(f), 140);
  await h.converse(f, async () => {});
  assert.equal(count(f, I.BAR_MAGNET), 0);
  assert.equal(h.stage(f), 150);
  assert.equal(xp(f, Skill.CRAFTING) - before, 50);
  assert.equal(texts(f).filter((text) => text === "Your work with the magnet increases your Crafting experience slightly.").length, 1);
});

// -----------------------------------------------------------------------------------------------
// Undead wood
// -----------------------------------------------------------------------------------------------

async function chop(f) {
  ready(f);
  await f.connection.dispatch([{ type: "npc_option", index: f.npc.getIndex(), clickType: 1 }]);
  for (let i = 0; i < 4; i++) h.tick(f);
}

test("a mithril axe bounces off the undead tree (2891-2900); without an axe only the refusal", async (t) => {
  const f = actor(t, "tree", 150, { items: [I.MITHRIL_AXE] });
  const from = f.messages.length;
  await chop(f);
  assert.equal(h.stage(f), 160);
  assert.deepEqual(f.animations.map((a) => a.id), [1254]);
  assert.deepEqual(sounds(f), [3274]);
  const line = f.messages.slice(from).find((message) => /bounces off the undead wood/.test(message.text));
  assert.ok(line, "the bounce message");
  assert.equal(line.tick, f.animations[0].tick + 1, "a tick after the swing");
  await chop(f);
  assert.equal(f.animations.length, 2);
  assert.equal(h.stage(f), 160);

  const bare = actor(t, "tree", 150);
  await chop(bare);
  assert.deepEqual(texts(bare).slice(-1), ["You don't have an axe which could possibly affect this wood."]);
  assert.equal(h.stage(bare), 150);
});

test("the blessed axe cuts twigs, more than one (3426-3435)", async (t) => {
  const f = actor(t, "tree", 180, { items: [I.BLESSED_AXE] });
  const random = Math.random;
  t.after(() => { Math.random = random; });
  const before = xp(f, Skill.WOODCUTTING);
  Math.random = () => 0.1;
  await chop(f);
  await chop(f);
  assert.equal(count(f, I.UNDEAD_TWIGS), 2);
  assert.equal(xp(f, Skill.WOODCUTTING) - before, 10);
  assert.deepEqual(f.animations.map((a) => a.id), [5383, 5383]);
  const cut = f.messages.filter((message) => message.text === "You cut some undead twigs.");
  assert.equal(cut.length, 2);
  assert.equal(cut[0].type, core.ChatType.SPAM);
  const tracked = f.sent.filter((call) => call.name === "sendClientScript" && call.args.includes(4417) && call.args.includes(I.UNDEAD_TWIGS));
  assert.equal(tracked.length, 2, "each twig goes in the loot tracker under the tree");
  Math.random = () => 0.9;
  await chop(f);
  assert.equal(count(f, I.UNDEAD_TWIGS), 2);
  assert.equal(f.animations.at(-1).id, 5384);
  const miss = f.messages.at(-1);
  assert.equal(miss.text, "You almost remove a suitable twig, but you don't quite manage it.");
  assert.equal(miss.type, core.ChatType.SPAM);
  assert.equal(h.stage(f), 180);
});

/**
 * One swing with its rolls set: the quest rolls `cut` and then the nest's `tile`, Woodcutting the `nest`'s chance and
 * then its `kind`. Everything else that rolls in those ticks keeps its own dice.
 */
async function swing(t, { cut = 0.1, tile = 0, nest = 0, kind = 0 } = {}) {
  const f = actor(t, "tree", 180, { items: [I.BLESSED_AXE] });
  ready(f);
  const from = f.messages.length, real = Math.random, fallen = [];
  const rolls = { "Items.AnimalMagnetism.js": [cut, tile], "Woodcutting.plugin.js": [nest, kind] };
  const random = t.mock.method(Math, "random", () => {
    const caller = new Error().stack.split("\n").find((line) => /plugins/.test(line)) ?? "";
    const own = Object.keys(rolls).find((file) => caller.includes(file));
    return own && rolls[own].length ? rolls[own].shift() : real();
  });
  const register = core.ItemOnGroundManager.registerLocation;
  const ground = t.mock.method(core.ItemOnGroundManager, "registerLocation", function (player, item, at, ...rest) {
    fallen.push({ id: item.getId(), at: `${at.getX()},${at.getY()},${at.getZ()}`, position: at, despawn: rest[1]?.despawnDelay });
    return register.call(this, player, item, at, ...rest);
  });
  await f.connection.dispatch([{ type: "npc_option", index: f.npc.getIndex(), clickType: 1 }]);
  h.ticks(f, 2);
  random.mock.restore();
  ground.mock.restore();
  const said = f.messages.slice(from).some((message) => /A bird's nest falls out of the tree\./.test(message.text));
  return { f, said, nest: fallen[0], twigs: count(f, I.UNDEAD_TWIGS) };
}

test("the blessed axe needs 35 Woodcutting and 18 Slayer, drained levels counting (Wiki: Undead tree)", async (t) => {
  for (const [skill, level, line] of [
    [Skill.WOODCUTTING, 34, "You need a Woodcutting level of 35 or more in order to cut this tree."],
    [Skill.SLAYER, 17, "Your need a Slayer level of 18 or more in order to properly use the axe on these trees."],
    [Skill.WOODCUTTING, 35, null], [Skill.SLAYER, 18, null],
  ]) {
    const f = actor(t, "tree", 180, { items: [I.BLESSED_AXE] });
    f.player.getSkillManager().setCurrentLevel(skill, level, false);
    const before = xp(f, Skill.WOODCUTTING), random = t.mock.method(Math, "random", () => 0.1);
    await chop(f);
    random.mock.restore();
    assert.deepEqual([count(f, I.UNDEAD_TWIGS), xp(f, Skill.WOODCUTTING) - before], line ? [0, 0] : [1, 5], `${skill} ${level}`);
    assert.equal(texts(f).includes(line), line != null);
  }
});

test("a cut twig may bring a bird nest down: 1 in 268, beside the player or on the tree's tile (Wiki: Undead tree)", async (t) => {
  const [x, y] = AT.tree;
  // Seed, ring and the three eggs (Wiki: since Forestry, no empty ones).
  const nests = [22798, I.BIRD_NEST_5, I.BIRD_NEST, I.BIRD_NEST_2, I.BIRD_NEST_3];

  const under = await swing(t, { nest: 1 / 268 - 1e-6 });
  assert.equal(under.nest.despawn, 200, "it lies there for 2 minutes (Wiki: Bird nest)");
  assert.ok(under.said && nests.includes(under.nest.id), "a nest on a roll under 1 in 268");
  assert.equal(under.twigs, 1, "the twig comes as well");
  const over = await swing(t, { nest: 1 / 268 + 1e-6 });
  assert.equal(over.said, false, "an ordinary tree's 1 in 256 does not apply");
  assert.equal(over.nest, undefined);
  assert.equal(over.twigs, 1);
  assert.equal((await swing(t, { cut: 0.9 })).nest, undefined, "a miss never brings one");

  // The player stands east of the tree: its tile and the seven others around the player, never the player's own.
  const tiles = new Set();
  for (let n = 0; n < 8; n++) tiles.add((await swing(t, { tile: (n + 0.5) / 8 })).nest.at);
  const around = [];
  for (let dx = 0; dx <= 2; dx++) for (let dy = -1; dy <= 1; dy++) if (dx !== 1 || dy !== 0) around.push(`${x + dx},${y + dy},0`);
  assert.deepEqual([...tiles].sort(), around.sort());
  assert.ok(tiles.has(`${x},${y},0`), "the tree's own tile");
});

test("a nest that falls can be picked up by whoever cut the twig", async (t) => {
  const { f, nest } = await swing(t, { tile: 0.99 });
  const at = nest.position;
  f.player.moveTo(at.clone());
  h.ticks(f, 2);
  await f.connection.dispatch([{ type: "ground_item_action", itemId: nest.id, x: at.getX(), y: at.getY(), clickType: 3, option: "Take" }]);
  h.ticks(f, 3);
  assert.equal(count(f, nest.id), 1);
});

test("Turael keeps his menu with the quest's option; his stage moves as he makes the offer (3152-3162)", async (t) => {
  const f = actor(t, "turael", 160);
  await h.talk(f, f.npc);
  assert.equal(h.shown(f).text, "'Ello, and what are you after then?");
  assert.equal(heads(f).at(-1), 13651);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "I need another assignment.|Have you any rewards for me, or anything to trade?|Let's talk about the difficulty of my assignments.|I'm here about a quest.|Er... Nothing...");
  await h.choose(f, "I'm here about a quest.");
  await until(f, "Blessed axes are too soft to cut normal wood");
  assert.equal(h.stage(f), 160);
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^If you can give me a mithril axe and a holy symbol of Saradomin/);
  assert.equal(h.stage(f), 170, "as the offer is shown");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Okay, so I'll see whether I can spare an axe and a symbol. Thanks.");
});

test("Turael makes the axe as he says so, refuses without both items, and replaces a lost one (3170-3196, 3349-3359)", async (t) => {
  const f = actor(t, "turael", 170, { items: [I.MITHRIL_AXE] });
  await h.talk(f, f.npc);
  await h.continueLine(f);
  assert.equal(h.shown(f).text.split("|")[3], "Hello, I'm here about those trees again.");
  const refused = await h.converse(f, async () => {}, ["Hello, I'm here about those trees again.", "I'd love one, thanks."]);
  assert.match(refused.at(-1), /You don't have a symbol in your pack/);
  assert.equal(h.stage(f), 170);
  assert.equal((await talk(f, ["Hello, I'm here about those trees again.", "Not right now."])).at(-1), "Turael: Goodbye then. You may, of course, return if you decide you want a new axe.");

  f.player.getInventory().adds(I.HOLY_SYMBOL, 1);
  await h.talk(f, f.npc);
  await until(f, "Here's a new axe; may it serve you well.", ["Hello, I'm here about those trees again.", "I'd love one, thanks."]);
  assert.equal(count(f, I.BLESSED_AXE), 1);
  assert.equal(count(f, I.MITHRIL_AXE) + count(f, I.HOLY_SYMBOL), 0);
  assert.equal(h.stage(f), 180);
  await h.continueLine(f);

  f.player.getInventory().deleteNumber(I.BLESSED_AXE, 1);
  await h.talk(f, f.npc);
  await h.continueLine(f);
  assert.equal(h.shown(f).text.split("|")[3], "I'm here about blessed axes again.");
  const none = await h.converse(f, async () => {}, ["I'm here about blessed axes again.", "Actually, yes."]);
  assert.ok(none.includes("Turael: I suppose you want a new axe?"), none.join(" / "));
  assert.match(none.at(-1), /^Turael: You'll need to hand over both a mithril axe and holy symbol of Saradomin\./);
  assert.equal(count(f, I.BLESSED_AXE), 0);
  f.player.getInventory().adds(I.MITHRIL_AXE, 1);
  f.player.getInventory().adds(I.HOLY_SYMBOL, 1);
  await h.talk(f, f.npc);
  await until(f, "Here's the replacement; be more careful with this one, eh?", ["I'm here about blessed axes again.", "Actually, yes."]);
  assert.equal(count(f, I.BLESSED_AXE), 1);
  assert.equal(count(f, I.MITHRIL_AXE) + count(f, I.HOLY_SYMBOL), 0);
  await h.continueLine(f);
  assert.equal((await talk(f, ["I'm here about blessed axes again.", "I can do without for now, thanks."])).at(-2), "PLAYER: Not right now.");

  const before = actor(t, "turael", 150);
  await h.talk(before, before.npc);
  for (let i = 0; i < 6 && h.shown(before)?.who !== "menu"; i++) await h.continueLine(before);
  assert.doesNotMatch(h.shown(before)?.text ?? "", /blessed axes|here about a quest|those trees/);
});

// -----------------------------------------------------------------------------------------------
// The notes and the container
// -----------------------------------------------------------------------------------------------

test("every axe of mithril or better bounces and moves the quest on; the reward without experience still gives the device", async (t) => {
  for (const axe of [I.INFERNAL_AXE, I._3RD_AGE_AXE, I.GILDED_AXE, I.CRYSTAL_AXE_INACTIVE_, I.RUNE_FELLING_AXE]) {
    const f = actor(t, "tree", 150, { items: [axe] });
    ready(f);
    await f.connection.dispatch([{ type: "npc_option", index: f.npc.getIndex(), clickType: 1 }]);
    h.ticks(f, 5);
    assert.equal(h.stage(f), 160, `axe ${axe}`);
  }
  const steel = actor(t, "tree", 150, { items: [I.STEEL_AXE] });
  ready(steel);
  await steel.connection.dispatch([{ type: "npc_option", index: steel.npc.getIndex(), clickType: 1 }]);
  h.ticks(steel, 5);
  assert.equal(h.stage(steel), 150);

  const f = actor(t, "ava", 230, { items: [I.A_CONTAINER] });
  const before = f.player.getSkillManager().getExperience(Skill.WOODCUTTING);
  h.quest().complete(f.player, { experience: false });
  assert.equal(f.player.getSkillManager().getExperience(Skill.WOODCUTTING), before);
  assert.equal(count(f, I.AVAS_ACCUMULATOR), 1);
});

test("two Chop clicks in one tick are one swing", async (t) => {
  const f = actor(t, "tree", 180, { items: [I.BLESSED_AXE] });
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0.1;
  ready(f);
  const click = { type: "npc_option", index: f.npc.getIndex(), clickType: 1 };
  await f.connection.dispatch([click, click]);
  h.ticks(f, 4);
  assert.equal(count(f, I.UNDEAD_TWIGS), 1);
});

test("Ava takes the twigs and hands out the notes when each talk ends (3494-3514)", async (t) => {
  const f = actor(t, "ava", 180, { items: [[I.UNDEAD_TWIGS, 2]] });
  await talk(f);
  assert.equal(h.stage(f), 190);
  assert.equal(count(f, I.UNDEAD_TWIGS), 1, "one twig is taken");
  await h.talk(f, f.npc);
  await until(f, "They are still stumping me.");
  assert.equal(count(f, I.RESEARCH_NOTES), 0);
  await h.converse(f, async () => {});
  assert.equal(count(f, I.RESEARCH_NOTES), 1);
  assert.equal(h.stage(f), 200);
  f.player.getInventory().deleteNumber(I.RESEARCH_NOTES, 1);
  await talk(f);
  assert.equal(count(f, I.RESEARCH_NOTES), 1, "lost notes are copied again");
});

const SWITCHES = [[24, 26, 50, 12], [27, 28, 51, 8], [30, 31, 52, 14], [33, 34, 53, 16], [36, 37, 54, 6], [39, 40, 55, 18], [42, 43, 56, 20], [45, 46, 57, 22], [48, 49, 58, 10]];
const OFF_BUTTONS = [23, 25, 29, 32, 35, 38, 41, 44, 47];
const hides = (f, from) => f.sent.filter((call) => call.name === "sendInterfaceDisplayState" && call.tick >= from).map((call) => [call.args[0] & 0xffff, call.args[1]]);

test("the research notes: each switch moves its scribble, and the right six translate them at once (3520-3555, issue 3300)", async (t) => {
  const f = actor(t, "ava", 200, { items: [I.RESEARCH_NOTES] });
  await itemOption(f, I.RESEARCH_NOTES, "Translate");
  assert.deepEqual(texts(f).slice(-1), ["You fiddle with the notes."]);
  assert.equal(f.player.getInterfaceId(), 480);

  // The second switch off and on again: its layer, its off twin and scribble 8.
  let from = f.tick + 1;
  await button(f, 480, SWITCHES[1][0]);
  assert.deepEqual(hides(f, from), [[28, true], [51, false], [8, true]]);
  assert.deepEqual(sounds(f, from), [3279]);
  from = f.tick + 1;
  await button(f, 480, OFF_BUTTONS[1]);
  assert.deepEqual(hides(f, from), [[28, false], [51, true], [8, false]]);

  for (const index of [0, 2, 3, 5, 6]) await button(f, 480, SWITCHES[index][0]);
  assert.equal(h.stage(f), 200);
  assert.equal(count(f, I.TRANSLATED_NOTES), 0);
  from = f.tick + 1;
  await button(f, 480, SWITCHES[7][0]);
  assert.deepEqual(hides(f, from), [[46, true], [57, false], [22, true]]);
  assert.deepEqual(sounds(f, from), [3279, 3283]);
  assert.deepEqual(texts(f).slice(-1), ["It suddenly all makes sense."]);
  assert.equal(count(f, I.TRANSLATED_NOTES), 1);
  assert.equal(count(f, I.RESEARCH_NOTES), 0);
  assert.equal(h.stage(f), 210);
  assert.equal(f.player.getInterfaceId(), 480, "the notes stay open");
  assert.equal(h.shown(f), null);
});

test("a wrong set of switches translates nothing, and reopening starts over", async (t) => {
  const f = actor(t, "ava", 200, { items: [I.RESEARCH_NOTES] });
  await itemOption(f, I.RESEARCH_NOTES, "Translate");
  for (const index of [0, 1, 2, 3, 5, 6, 7]) await button(f, 480, SWITCHES[index][0]);
  assert.equal(h.stage(f), 200);
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.tick(f);
  await itemOption(f, I.RESEARCH_NOTES, "Translate");
  for (const index of [0, 2, 3, 5, 6, 7]) await button(f, 480, SWITCHES[index][0]);
  assert.equal(h.stage(f), 210);
});

test("the pattern, the container (3577) and the reward (3580-3582)", async (t) => {
  const f = actor(t, "ava", 210, { items: [I.TRANSLATED_NOTES, I.HARD_LEATHER, I.POLISHED_BUTTONS] });
  await talk(f);
  assert.equal(h.stage(f), 220);
  assert.equal(count(f, I.TRANSLATED_NOTES), 0);
  assert.equal(count(f, I.A_PATTERN), 1);
  assert.match((await talk(f))[1], /^Ava: Your short-term memory loss worries me\./);

  const crafting = xp(f, Skill.CRAFTING);
  const from = f.messages.length;
  await useItems(f, I.HARD_LEATHER, I.A_PATTERN);
  assert.equal(count(f, I.A_CONTAINER), 1);
  assert.equal(count(f, I.A_PATTERN) + count(f, I.HARD_LEATHER) + count(f, I.POLISHED_BUTTONS), 0);
  assert.deepEqual(sounds(f).slice(-1), [3278]);
  assert.equal(xp(f, Skill.CRAFTING) - crafting, 50);
  assert.equal(f.messages.length, from, "no message");
  assert.equal(f.animations.length, 0, "no animation");
  assert.equal(h.stage(f), 230);

  const skills = [Skill.CRAFTING, Skill.FLETCHING, Skill.SLAYER, Skill.WOODCUTTING].map((skill) => xp(f, skill));
  await h.talk(f, f.npc);
  assert.match(h.shown(f).text, /^Wow, great, now the arrow manufacturer is ready for use/);
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^You are also skilled enough/);
  assert.equal(h.stage(f), 230);
  await h.continueLine(f);
  for (let i = 0; i < 3; i++) h.tick(f);
  assert.equal(h.stage(f), 240);
  assert.equal(count(f, I.A_CONTAINER), 0);
  assert.equal(count(f, I.AVAS_ACCUMULATOR), 1);
  assert.deepEqual([Skill.CRAFTING, Skill.FLETCHING, Skill.SLAYER, Skill.WOODCUTTING].map((skill, index) => xp(f, skill) - skills[index]), [1000, 1000, 1000, 2500]);
  // The scroll's lines in the recorded order (3582).
  const scroll = f.calls.filter((call) => call.name === "sendString" && (call.args[1] >> 16) === 153).map((call) => call.args[0]).filter(Boolean);
  assert.deepEqual(scroll.slice(-6), ["1 Quest Point", "2,500 Woodcutting XP", "1,000 Crafting XP", "1,000 Fletching XP", "1,000 Slayer XP", "An Ava's Device"]);
  assert.ok(texts(f).some((text) => /Congratulations, you've completed a quest/.test(text)));
  // rsprox.com c8aad1271f484ae8b7d09803c79f8a0d, tick 7183.
  assert.deepEqual(scrollModel(f), { item: [[I.AVAS_ACCUMULATOR, 400]], place: [[78, 128]] });
});

test("below 50 Ranged the reward is the attractor; missing container parts are named", async (t) => {
  const f = actor(t, "ava", 230, { items: [I.A_CONTAINER], levels: 40 });
  const said = await talk(f);
  assert.equal(said.length, 1, said.join(" / "));
  for (let i = 0; i < 3; i++) h.tick(f);
  assert.equal(h.stage(f), 240);
  assert.equal(count(f, I.AVAS_ATTRACTOR), 1);
  assert.equal(count(f, I.AVAS_ACCUMULATOR), 0);
  // rsprox.com 6a2e12566b9e46298af1fce846130f3c, tick 2449: the attractor in the pack, the accumulator on the scroll.
  assert.deepEqual(scrollModel(f), { item: [[I.AVAS_ACCUMULATOR, 400]], place: [[78, 128]] });

  const parts = actor(t, "ava", 220, { items: [I.A_PATTERN, I.POLISHED_BUTTONS] });
  await useItems(parts, I.A_PATTERN, I.POLISHED_BUTTONS);
  assert.deepEqual(texts(parts).slice(-1), ["You need hard leather as well as these 2 items."]);
  assert.equal(h.stage(parts), 220);

  const lost = actor(t, "ava", 230);
  await talk(lost);
  assert.equal(count(lost, I.A_PATTERN), 1, "a lost container gets a new pattern");
  lost.player.getInventory().adds(I.HARD_LEATHER, 1);
  lost.player.getInventory().adds(I.POLISHED_BUTTONS, 1);
  const crafting = xp(lost, Skill.CRAFTING);
  await useItems(lost, I.A_PATTERN, I.HARD_LEATHER);
  assert.equal(count(lost, I.A_CONTAINER), 1);
  assert.equal(xp(lost, Skill.CRAFTING), crafting, "the Crafting XP is paid once");
});

// -----------------------------------------------------------------------------------------------
// Items and the journal
// -----------------------------------------------------------------------------------------------

test("the crone-made amulet cannot be worn; a wielded chicken squawks once (3610)", async (t) => {
  const f = actor(t, "ava", 100, { items: [I.CRONE_MADE_AMULET, I.UNDEAD_CHICKEN], amulet: false });
  await itemOption(f, I.CRONE_MADE_AMULET, "Wear");
  assert.deepEqual(texts(f).slice(-2), ["Your ghostliness isn't ethereal enough to wear this.", "Perhaps you should wait a few hundred years or so?"]);
  assert.equal(count(f, I.CRONE_MADE_AMULET), 1);
  await itemOption(f, I.UNDEAD_CHICKEN, "Wield");
  assert.equal(f.player.getEquipment().get(core.Equipment.WEAPON_SLOT)?.getId(), I.UNDEAD_CHICKEN);
  assert.deepEqual(sounds(f).filter((id) => id === 3277), [3277]);
  // Swung at an undead chicken it is anma_human_sack_attack with the unarmed punch (1950).
  const { WeaponProfiles } = require("../dist/game/content/combat/WeaponProfile");
  assert.equal(WeaponProfiles.attackAnimation(f.player, -1), 5439);
  assert.equal(WeaponProfiles.get(f.player).attackSound, core.Sound.WEAPON_UNARMED_PUNCH);
  assert.equal(core.Sound.WEAPON_UNARMED_PUNCH.getId(), 2566);
});

test("destroying the amulet, the axe or the twigs names where the next comes from (1451, 3184, 3443)", async (t) => {
  const f = actor(t, "ava", 180, { items: [I.CRONE_MADE_AMULET, I.BLESSED_AXE, I.UNDEAD_TWIGS] });
  const notes = {
    [I.CRONE_MADE_AMULET]: "I can obtain a replacement for this from the crone who lives west of the Port Phasmatys farm.",
    [I.BLESSED_AXE]: "I can obtain a replacement axe from the Burthorpe Slayer Master.",
    [I.UNDEAD_TWIGS]: "I can chop more wood from undead trees using my blessed axe.",
  };
  for (const [id, note] of Object.entries(notes)) {
    const from = f.tick + 1;
    await itemOption(f, Number(id), "Destroy");
    const script = f.sent.filter((call) => call.name === "sendClientScript" && call.tick >= from && call.args[0] === 814).at(-1);
    assert.ok(script, `the confirmation opens for ${id}`);
    assert.ok(JSON.stringify(script.args).includes(JSON.stringify(note).slice(1, -1)), JSON.stringify(script.args));
    await f.connection.dispatch([{ type: "interface_close" }]);
    h.tick(f);
  }
});

test("the journal is live's at the stages the capture opened it (171, 1937, 3504)", (t) => {
  const journal = require("../plugins/quests/animalmagnetism/data/journal.json");
  const f = actor(t, "ava", 10);
  const build = () => h.quest().buildJournal(f.player, h.quest());
  assert.deepEqual(build(), journal.captured[10].lines);
  assert.match(build()[0], /^<col=800000>Ava<col=000080> has asked me for <col=800000>undead chickens<col=000080>\./);
  h.quest().setStage(f.player, 100);
  assert.equal(build().length, 20);
  assert.match(build()[18], /caught some chickens; now I need to buy 2 from him/);
  h.quest().setStage(f.player, 190);
  assert.equal(build().length, 43);
  assert.ok(build().slice(3, 39).every((line) => line.startsWith("<str>")));
  for (const stage of [20, 30, 40, 50, 60, 70, 73, 76, 80, 90, 110, 120, 130, 140, 150, 160, 170, 180, 200, 210, 220, 230, 240]) {
    h.quest().setStage(f.player, stage);
    assert.ok(build().length >= 5, `stage ${stage} has a journal`);
  }
});

test("every effect hangs on a line of the dump, and every captured line has its chat animation", () => {
  const { lines } = require("../plugins/quests/animalmagnetism/data/lines.json");
  const dump = JSON.stringify(require("../data/definitions/npc-dialogues.json")["Animal Magnetism"]).replace(/\[([^\]\/]+)\/[^\]]+\]/g, "$1");
  const missing = Object.keys(lines).filter((key) => /^(Ava|Alice|Malcolm|Old crone|Witch)\|/.test(key)).map((key) => key.split("|")[1])
    .filter((text) => !dump.includes(JSON.stringify(text).slice(1, -1)));
  // The NPCs' own pages hold what they say outside the quest.
  const pages = JSON.stringify(["Alice", "Malcolm", "Old crone", "Witch", "Ava", "Turael"].map((page) => require("../data/definitions/npc-dialogues.json")[page]));
  assert.deepEqual(missing.filter((text) => !pages.includes(JSON.stringify(text).slice(1, -1))), []);
});

// -----------------------------------------------------------------------------------------------
// Other owners and odd states
// -----------------------------------------------------------------------------------------------

test("chickens bought into a full pack land at the player's feet; Malcolm's remarks on items (Wiki)", async (t) => {
  const f = actor(t, "malcolm", 100, { items: [[I.ECTO_TOKEN, 20]] });
  // The token stack's slot is the only room: one bird fits it.
  while (f.player.getInventory().getFreeSlots() > 0) f.player.getInventory().add(new core.Item(I.POT, 1), false);
  await talk(f, ["Could I buy those chickens now, then?", "Could I buy 2 chickens?"]);
  assert.equal(count(f, I.ECTO_TOKEN), 0);
  assert.equal(count(f, I.UNDEAD_CHICKEN), 1, "one fits");
  const dropped = core.World.getItems().filter((entry) => entry.getItem().getId() === I.UNDEAD_CHICKEN && entry.getPosition().equals(f.player.getLocation()));
  assert.equal(dropped.length, 1, "the other is on the ground under the player");

  const use = async (id) => {
    ready(f);
    await f.connection.dispatch([{ type: "item_on_npc", targetIndex: f.npc.getIndex(), itemId: id, slot: slotOf(f, id), widgetId: 149 << 16 }]);
    for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
    const line = h.shown(f)?.text ?? null;
    if (line) await h.continueLine(f);
    return line;
  };
  assert.equal(await use(I.UNDEAD_CHICKEN), "I sells but I dunt be a-buyin'.");
  assert.equal(await use(I.POT), "Wot use is that there stuff to a ghosty like meself?");
});

test("two chickens asked for with 15 ecto-tokens: refused, nothing sold (Wiki)", async (t) => {
  const f = actor(t, "malcolm", 100, { items: [[I.ECTO_TOKEN, 15]] });
  const said = await talk(f, ["Could I buy those chickens now, then?", "Could I buy 2 chickens?"]);
  assert.match(said.at(-1), /I'm not a charity here, ya know\./);
  assert.ok(!said.some((line) => /^PLAYER: Could I buy 1 chicken now\?/.test(line)), "the one-chicken line is not said");
  assert.equal(count(f, I.ECTO_TOKEN), 15);
  assert.equal(count(f, I.UNDEAD_CHICKEN), 0);
});

test("Escape or a world click cannot strand the chase", async (t) => {
  const f = actor(t, "malcolm", 80);
  await h.talk(f, f.npc);
  await until(f, "Stand back while I catches 'em, ya city slicker.");
  await sceneContinue(f);
  await sceneLine(f, "Here, chicky chicky!");
  await f.connection.dispatch([{ type: "interface_close" }]);
  sceneTick(f);
  assert.equal(h.shown(f)?.text, "Here, chicky chicky!", "the line stays up");
  const me = f.player.getLocation();
  await f.connection.dispatch([{ type: "move", worldX: me.getX() + 2, worldY: me.getY(), modifierFlags: 0 }]);
  for (let i = 0; i < 3; i++) sceneTick(f);
  assert.equal(h.shown(f)?.text, "Here, chicky chicky!");
  assert.ok(f.player.getLocation().equals(me));
  await sceneContinue(f);
  await sceneLine(f, "Git 'ere, yer pesky bird!");
});

test("Ava after the quest: her quiver sub-menu, the orbs and the cannonballs are not offered to a player without them", async (t) => {
  const f = actor(t, "ava", 240);
  await h.talk(f, f.npc);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Devices, please.|I'd like information, please.|More options...");
  await h.choose(f, "More options...");
  assert.equal(h.shown(f).text, "I'd like to see your stuff for sale, please.|I'll just head off, I think.|Previous options...");
  await h.choose(f, "Previous options...");
  await h.choose(f, "Devices, please.");
  for (let i = 0; i < 4 && f.player.getInterfaceId() !== 67; i++) { if (h.shown(f)) await h.continueLine(f); else h.tick(f); }
  assert.equal(f.player.getInterfaceId(), 67, "straight to Ava's Devices");
  const assembler = f.calls.filter((call) => call.name === "sendString" && call.args[1] === ((67 << 16) | 16)).at(-1);
  assert.equal(assembler.args[0], "<col=ff0000>Requires completion of Dragon Slayer II</col>", "as recorded (3655)");
});


test("a While Guthix Sleeps player gets Aya for the blessed axe, by her name", async (t) => {
  const f = actor(t, "turael", 160, { items: [I.MITHRIL_AXE, I.HOLY_SYMBOL] });
  f.player.getPacketSender().sendVarbit(10782, 1);
  assert.equal(f.npc.getContentId(f.player), core.NpcIdentifiers.AYA);
  await h.talk(f, f.npc);
  for (let i = 0; i < 6 && h.shown(f)?.who !== "menu"; i++) {
    assert.equal(h.shown(f).who, "Aya");
    await h.continueLine(f);
  }
  assert.ok(h.shown(f).text.split("|").includes("I'm here about a quest."), h.shown(f).text);
  const said = await h.converse(f, async () => {}, ["I'm here about a quest."]);
  assert.ok(said.some((line) => /^PLAYER: I'm here about a quest\. Ava said she saw you hanging around/.test(line)), said.join(" / "));
  assert.ok(said.some((line) => /^Aya: /.test(line)) && !said.some((line) => /^Turael: /.test(line)), said.join(" / "));
  assert.equal(h.stage(f), 170);
  await h.talk(f, f.npc);
  for (let i = 0; i < 6 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
  await h.converse(f, async () => {}, ["Hello, I'm here about those trees again.", "I'd love one, thanks."]);
  assert.equal(count(f, I.BLESSED_AXE), 1);
  assert.equal(h.stage(f), 180);

  const ava = actor(t, "ava", 160);
  ava.player.getPacketSender().sendVarbit(10782, 1);
  const lines = await talk(ava);
  assert.ok(lines.some((line) => /I did see Aya poking around the trees/.test(line)), lines.join(" / "));
  assert.ok(!lines.some((line) => /Turael|\[/.test(line)), lines.join(" / "));
});

test("Ghosts Ahoy keeps the crone once Animal Magnetism no longer needs her; a finished quest leaves Turael his own menu", async (t) => {
  const f = actor(t, "crone", 230);
  h.quest("ghosts_ahoy").setStage(f.player, 3);
  const said = await talk(f);
  assert.ok(!said.some((line) => /dropping in to thank you again/.test(line)), said.join(" / "));
  assert.ok(said.length >= 2, said.join(" / "));

  const done = actor(t, "turael", 240);
  await h.talk(done, done.npc);
  for (let i = 0; i < 6 && h.shown(done)?.who !== "menu"; i++) await h.continueLine(done);
  // His page keeps the replacement axe after the quest (Wiki, Blessed axe); the quest's own options are gone.
  assert.equal(h.shown(done).text, "I need another assignment.|Have you any rewards for me, or anything to trade?|Let's talk about the difficulty of my assignments.|I'm here about blessed axes again.|Er... Nothing...");
});

test("the notes without the item, after a relog and once translated", async (t) => {
  const f = actor(t, "ava", 200, { items: [I.RESEARCH_NOTES] });
  await itemOption(f, I.RESEARCH_NOTES, "Translate");
  for (const index of [0, 2, 3]) await button(f, 480, SWITCHES[index][0]);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.PM.emitPlayerLogin({ player: f.player });
  await itemOption(f, I.RESEARCH_NOTES, "Translate");
  for (const index of [5, 6, 7]) await button(f, 480, SWITCHES[index][0]);
  assert.equal(h.stage(f), 200, "the three switches from before the relog are on again");
  for (const index of [0, 2, 3]) await button(f, 480, SWITCHES[index][0]);
  assert.equal(h.stage(f), 210);
  assert.equal(count(f, I.TRANSLATED_NOTES), 1);
  // Nothing left to translate: the open interface's switches are dead.
  const from = f.tick + 1;
  await button(f, 480, OFF_BUTTONS[0]);
  assert.deepEqual(hides(f, from), []);
  assert.equal(count(f, I.TRANSLATED_NOTES), 1);
});

const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const JsonPersistence = require("../plugins/persistence/JsonPlayerPersistence.plugin");

test("the stage and the quest's items survive a disk-format save and reload, mid-quest and inside the chase", async (t) => {
  let codec;
  JsonPersistence.register({
    getSkillManager: () => require("../dist/game/content/skill/SkillManager").SkillManager,
    setPlayerPersistence: (backend) => { codec = backend; }, log() {},
  });
  const roundTrip = (f, who) => {
    const raw = JSON.parse(JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec)), codec.reviver.bind(codec));
    const g = actor(t, who, 0, { amulet: false });
    codec.hydratePlayerSave(raw).applyToPlayer(g.player);
    h.PM.emitPlayerLogin({ player: g.player, username: g.player.getUsername(), isNewAccount: false });
    return g;
  };
  const f = actor(t, "ava", 200, { items: [I.RESEARCH_NOTES, I.UNDEAD_TWIGS] });
  const g = roundTrip(f, "ava");
  assert.equal(h.stage(g), 200);
  assert.equal(count(g, I.RESEARCH_NOTES), 1);
  await itemOption(g, I.RESEARCH_NOTES, "Translate");
  for (const index of [0, 2, 3, 5, 6, 7]) await button(g, 480, SWITCHES[index][0]);
  assert.equal(h.stage(g), 210);

  // Saved in the middle of the chase: stage 90, and Malcolm plays it again from the start.
  const scene = actor(t, "malcolm", 80);
  await h.talk(scene, scene.npc);
  await until(scene, "Stand back while I catches 'em, ya city slicker.");
  await sceneContinue(scene);
  await sceneLine(scene, "Here, chicky chicky!");
  const back = roundTrip(scene, "malcolm");
  assert.equal(h.stage(back), 90);
  assert.equal(back.player.getPacketSender().getVarbit(CUTSCENE_STATUS) ?? 0, 0, "no cutscene state in the save");
  await h.talk(back, back.npc);
  await until(back, "Stand back while I catches 'em, ya city slicker.");
});

test("items shown to Ava before she has her chickens get her remarks (Wiki transcript, Using items on Ava)", async (t) => {
  const f = actor(t, "ava", 10, { items: [I.FEATHER, I.RAW_CHICKEN_3, I.POT, I.UNDEAD_CHICKEN] });
  const use = async (id) => {
    ready(f);
    const from = f.said.length;
    await f.connection.dispatch([{ type: "item_on_npc", targetIndex: f.npc.getIndex(), itemId: id, slot: slotOf(f, id), widgetId: 149 << 16 }]);
    for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
    const line = h.shown(f)?.text ?? null;
    if (line) await h.continueLine(f);
    void from;
    return line;
  };
  assert.equal(await use(I.FEATHER), "What are you doing? I'm not ticklish.");
  assert.equal(await use(I.RAW_CHICKEN_3), "What are you doing? Trying to infect me with some vile disease?");
  assert.equal(await use(I.POT), "I'm not sure what you are trying to do, are you sure you aren't slightly deranged?");
  assert.equal(await use(I.UNDEAD_CHICKEN), null, "the quest's own chicken is not one of them");
});
