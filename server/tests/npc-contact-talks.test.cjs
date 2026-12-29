// Run after `yarn build`: node --test tests/npc-contact-talks.test.cjs
//
// Every NPC Contact contact answers (docs/npc-contact.md): real plugins, dialogue data, Player and packets; a contact is
// the list's own script trigger. The lines are the Wiki's Transcript:Astral_Contact unless a test says otherwise.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const HOME = [3165, 3487, 0]; // the Grand Exchange: none of the contacts is in view
const LIST = 75;
const LAST_CONTACT_VARBIT = 5006;
const CONTACT = {
  JIMMY: 1, BERT: 2, LANTHUS: 3, GHRIM: 4, DARK_MAGE: 5, TURAEL: 6, MAZCHNA: 7, VANNAKA: 8, CHAELDAR: 9, NIEVE: 10, DURADEL: 11,
  MURPHY: 12, CYRISUS: 13, SMOGGY: 14, GINEA: 15, WATSON: 16, RANDOM: 17, KRYSTILIA: 18, GUARD: 19, KONAR: 20, AMY: 21, SPRIA: 22, MORTIMER: 23,
};
const BUSY = "What do you want? Can't you see I'm busy?";

let core;
const varbitId = (name) => core.CacheDefinitions.getVarbitId(name);
const npcId = (name) => core.CacheDefinitions.getNpcId(name);
const objId = (name) => core.CacheDefinitions.getObjId(name);
const skill = (name) => core.Skill[name];
const Tasks = () => require("../plugins/skills/slayer/Tasks.Slayer");

before(async () => {
  await h.setup([[3165, 3487], [2553, 3080]]);
  core = h.core;
  // A league relic's offer of tasks, with an amount to type.
  h.PM.createApi("NpcContactTalksTest").onCustomEvent("slayer:task-offer", (request) => {
    if (Offers.has(request.player)) Object.assign(request, { choices: 3, amount: { min: 1, max: 5 } });
  });
});
after(() => h.teardown());

/** A player who has unlocked every contact, standing where none of them is near. */
function player(t, { at = HOME, varbits = {}, attributes = {}, quests = [], ...rest } = {}) {
  const f = h.actor(t, { at, done: ["hand_in_the_sand", ...quests], attributes, ...rest });
  const sender = f.player.getPacketSender();
  for (const name of ["COOKING", "FISHING", "MAGIC", "CONSTRUCTION", "SLAYER", "ATTACK", "STRENGTH", "DEFENCE", "HITPOINTS"]) {
    f.player.getSkillManager().setMaxLevels(skill(name), 99);
    f.player.getSkillManager().setCurrentLevel(skill(name), 99, false);
  }
  const unlocked = {
    handsand_quest: 160, porcine: 40, wilderness_master_warning: 1, konar_spoken: 1, mortimer_introduction: 1, dream_prog: 28,
    zeah_playerhasvisited: 1, zeah_shayzien_metcrimefighter: 1, trail_watson_spoken: 1, con_contract_discussed: 1, ...varbits,
  };
  for (const [name, value] of Object.entries(unlocked)) sender.sendVarbit(varbitId(name), value);
  sender.sendConfig(359, 100); // Throne of Miscellania
  sender.sendConfig(492, 4); // Enter the Abyss
  sender.sendConfig(76, 6); // Barbarian Outpost, the Barcrawl's card
  h.quest("alfred-grimhands-barcrawl").setStage(f.player, 2);
  h.tick(f);
  f.messages.length = 0;
  return f;
}

const zigzag = (value) => (value << 1) ^ (value >> 31);

/** The contact list's Contact op, as cs2 9732 triggers it. */
async function contact(f, id, alt = 0) {
  f.player.getPacketSender().sendInterface(LIST);
  await h.dispatch(f, {
    type: "local_trigger", widgetId: (LIST << 16) | 4, childIndex: -1, itemId: -1, argsData: Buffer.from([zigzag(id), zigzag(alt)]), opcodeParam: 0,
  });
}

/** What is said after contacting `id`, answering the menus with `picks`. */
async function talk(f, id, picks = [], alt = 0) {
  const said = await h.converse(f, () => contact(f, id, alt), picks);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.tick(f);
  return said.map((line) => line.replace(/^MENU\[[^\]]*\]: /, "MENU: "));
}

const messages = (f) => f.messages.map(({ text }) => text);
const menus = (said) => said.filter((line) => line.startsWith("MENU: ")).map((line) => line.slice(6).split("|"));

/** The NPC beside the player and in their view. */
function beside(f, id) {
  const { x, y, z } = f.player.getLocation();
  const npc = h.spawn(f, id, [x + 1, y, z]);
  if (!f.player.getLocalNpcs().includes(npc)) f.player.getLocalNpcs().push(npc);
  return npc;
}

test("every contact answers, none with the fallback message", async (t) => {
  const f = player(t);
  const first = {
    [CONTACT.JIMMY]: "PLAYER: Hello?",
    [CONTACT.BERT]: "PLAYER: Hi there Bert.",
    [CONTACT.LANTHUS]: "PLAYER: Hello Lanthus.",
    [CONTACT.GHRIM]: "PLAYER: Good day Ghrim!",
    [CONTACT.DARK_MAGE]: `Dark Mage: ${BUSY}`,
    [CONTACT.MURPHY]: "PLAYER: Hello there",
    [CONTACT.CYRISUS]: "PLAYER: Hello mate. What are you up to now?",
    [CONTACT.GUARD]: "Barbarian guard: 'Ello again, wherever you are! Do you want me to show you how to smash your vials when you finish drinking them?",
    [CONTACT.AMY]: "PLAYER: I'd like a construction contract.",
  };
  for (const [name, id] of Object.entries(CONTACT)) {
    const said = await talk(f, id);
    assert.ok(said.length > 0, `${name} says something`);
    if (first[id]) assert.equal(said[0], first[id]);
    assert.deepEqual(messages(f).filter((text) => text.startsWith("You contact")), [], name);
    assert.equal(f.player.getPacketSender().getVarbit(LAST_CONTACT_VARBIT), id);
  }
});

test("someone who could walk over is told so, once, and gets nothing else", async (t) => {
  const near = [
    [CONTACT.JIMMY, "honest_jimmy", "Honest Jimmy: I figured, seeing as I can see you over there! I don't make deals like this."],
    [CONTACT.LANTHUS, "castlewars_judge", "Lanthus: No you're not. You're standing over there. Leave me alone!"],
    [CONTACT.MURPHY, "murphy", "Murphy: That's so rude when you may as well just speak to me in person!"],
    [CONTACT.TURAEL, "slayer_master_1_tureal", "Turael: You could just talk to me, you know - I am standing right here."],
    [CONTACT.KRYSTILIA, "slayer_master_7", "Krystilia: Oi, I'm just over here - come and talk to me properly."],
    [CONTACT.KONAR, "slayer_master_8", "Konar quo Maten: Bringer of death, why do you insist on using such magic when I'm right next to you? Come and talk to me."],
    [CONTACT.MORTIMER, "slayer_master_mortimer_vis", "Mortimer: I may be a skeleton, but I still have feelings! Come talk to me face to... face."],
  ];
  for (const [id, gameval, line] of near) {
    const f = player(t);
    beside(f, npcId(gameval));
    const said = await talk(f, id);
    assert.equal(said.at(-1), line);
    assert.deepEqual(menus(said), []);
  }
  const f = player(t);
  beside(f, npcId("misc_advisor_ghrim_2ops"));
  assert.deepEqual((await talk(f, CONTACT.GHRIM)).slice(-2), ["Advisor Ghrim: Very amusing, Your Royal Highness. I can see you talking.", "PLAYER: Oops."]);
});

test("the masters who have taken over answer for the ones who left", async (t) => {
  const f = player(t, { varbits: { wgs_hero_part_1_vis: 1, mm2_slayer_master: 1 } });
  for (const [id, name] of [[CONTACT.TURAEL, "Aya"], [CONTACT.MAZCHNA, "Achtryn"], [CONTACT.NIEVE, "Steve"], [CONTACT.DURADEL, "Kuradal"]]) {
    const said = await talk(f, id);
    assert.ok(said[0].startsWith(`${name}: `), `${name}: ${said[0]}`);
    assert.ok(menus(said)[0].includes("I need another assignment."), JSON.stringify(said));
  }
});

// ------------------------------------------------------------------------------------------------ the spell's right-click

const SPELLBOOK = 218;
function spellChild(name) {
  for (let child = 0; child < 400; child++) {
    if (core.CacheDefinitions.getSpellName((SPELLBOOK << 16) | child, -1) === name) return child;
  }
  throw new Error(`no spell ${name}`);
}

async function cast(f, option) {
  const childId = spellChild("Astral Contact");
  await h.dispatch(f, { type: "widget_action", groupId: SPELLBOOK, childId, widgetId: (SPELLBOOK << 16) | childId, slot: -1, buttonNum: option });
  h.ticks(f, 8);
}

function lunarCaster(t, options) {
  const f = player(t, { ...options, quests: ["lunar_diplomacy"] });
  f.player.setSpellbook(core.MagicSpellbook.LUNAR);
  for (const rune of ["AIR_RUNE", "ASTRAL_RUNE", "COSMIC_RUNE"]) f.player.getInventory().add(new core.Item(core.ItemIdentifiers[rune], 100), false);
  return f;
}

test("the spell's second option contacts the last contact at once, and opens the list without one", async (t) => {
  const f = lunarCaster(t);
  await cast(f, 2);
  assert.equal(f.player.getInterfaceId(), LIST, "nobody contacted yet");
  await talk(f, CONTACT.MURPHY);
  const said = await h.converse(f, () => cast(f, 2));
  assert.equal(said[0], "PLAYER: Hello there");
  assert.notEqual(f.player.getInterfaceId(), LIST);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.ASTRAL_RUNE), 98, "both casts are paid");
  f.player.getPacketSender().sendInterfaceRemoval();
  h.tick(f);
  await cast(f, 1);
  assert.equal(f.player.getInterfaceId(), LIST, "its first option is the list as before");
});

test("the last contact comes back at login", (t) => {
  const f = player(t, { attributes: { "npc-contact:last": CONTACT.KONAR } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(f.player.getPacketSender().getVarbit(LAST_CONTACT_VARBIT), CONTACT.KONAR);
});

test("a last contact who is locked by now opens the list", async (t) => {
  const f = lunarCaster(t);
  await talk(f, CONTACT.CYRISUS);
  f.player.getPacketSender().sendVarbit(varbitId("wgs"), 700);
  await cast(f, 2);
  assert.equal(f.player.getInterfaceId(), LIST);
  f.messages.length = 0;
  await contact(f, CONTACT.CYRISUS);
  assert.deepEqual(messages(f), ["You take a moment of silence in honour of your fallen friend, Cyrisus."]);
});

// ------------------------------------------------------------------------------------------------ Amy

const LAST_TIER = "construction:contract-last-tier";
const DISCUSSED = "construction:contract-discussed";
const CONTRACT = "construction:contract";

test("Amy offers the tiers, repeats a contract in hand, and gives the last tier by its own option", async (t) => {
  const f = lunarCaster(t, { attributes: { [DISCUSSED]: true } });
  require("../plugins/skills/construction/House.Construction").houseStateFor(f.player).owned = true;
  const offered = await talk(f, CONTACT.AMY);
  assert.deepEqual(offered.slice(0, 2), ["PLAYER: I'd like a construction contract.", "Amy: What kind of contract would you like?"]);
  assert.deepEqual(menus(offered)[0].at(-1), "I'll pass actually.");
  f.player.setAttribute(LAST_TIER, 3);
  await cast(f, 1);
  assert.equal(f.player.getPacketSender().getVarp(261), 4, "the list names Expert");
  const given = await talk(f, CONTACT.AMY, [], 1);
  assert.match(given[0], /^Amy: Please could you go see /);
  assert.equal(f.player.getAttribute(CONTRACT).tier, 3);
  assert.match((await talk(f, CONTACT.AMY)).at(-1), /You're currently on an <col=ff0000>Expert Contract<\/col>/);
  // The spell's own "Last-tier contract", with Amy the last contact.
  f.player.setAttribute(CONTRACT, null);
  const again = await h.converse(f, () => cast(f, 3));
  assert.match(again[0], /^Amy: Please could you go see /);
  assert.equal(f.player.getAttribute(CONTRACT).tier, 3);
});

// ------------------------------------------------------------------------------------------------ the Dark Mage

const REPAIR = "Can you repair my pouches?";
const BOOK = "Can I have another Abyssal book?";
const POUCH = "Can I have a new essence pouch?";
const NOTHING = "Actually, I don't need anything right now.";

test("the Dark Mage repairs pouches carried and banked, and his menu comes back with Thanks (rsprox 1840, 1850)", async (t) => {
  const f = player(t);
  const [medium, decayedMedium, large, decayedLarge] = ["MEDIUM_POUCH", "MEDIUM_POUCH_2", "LARGE_POUCH", "LARGE_POUCH_2"].map((name) => core.ItemIdentifiers[name]);
  f.player.getInventory().add(new core.Item(decayedMedium, 1), false);
  f.player.getBank(0).add(new core.Item(decayedLarge, 1), false);
  const said = await talk(f, CONTACT.DARK_MAGE, [REPAIR, "Thanks."]);
  assert.deepEqual(menus(said), [[BOOK, REPAIR, POUCH, NOTHING], [BOOK, POUCH, "Thanks."]]);
  assert.deepEqual(said.filter((line) => !line.startsWith("MENU")), [
    `Dark Mage: ${BUSY}`, `PLAYER: ${REPAIR}`, "Dark Mage: Fine. A simple transfiguration spell should resolve things for you.",
    "PLAYER: Thanks.", "Dark Mage: Now can you leave me alone? I can't keep affording these distractions!",
  ]);
  assert.deepEqual([medium, decayedMedium].map((id) => f.player.getInventory().getAmount(id)), [1, 0]);
  assert.deepEqual([large, decayedLarge].map((id) => f.player.getBank(0).getAmount(id)), [1, 0]);
  assert.deepEqual(menus(await talk(f, CONTACT.DARK_MAGE, [NOTHING]))[0], [BOOK, POUCH, NOTHING], "nothing left to repair");
});

test("the Dark Mage's repair is done on his own line, and a banked pouch goes back into its placeholder, whichever tab has it", async (t) => {
  const f = player(t);
  const { MEDIUM_POUCH, MEDIUM_POUCH_2, LARGE_POUCH, LARGE_POUCH_2, GIANT_POUCH, GIANT_POUCH_2, LOGS } = core.ItemIdentifiers;
  f.player.getInventory().add(new core.Item(LARGE_POUCH_2, 1), false);
  const bank = f.player.getBank(0);
  bank.getItems()[0] = new core.Item(MEDIUM_POUCH, 0);
  bank.getItems()[1] = new core.Item(LOGS, 5);
  bank.getItems()[2] = new core.Item(MEDIUM_POUCH_2, 1);
  bank.getItems()[3] = new core.Item(GIANT_POUCH_2, 1);
  f.player.getBank(1).getItems()[0] = new core.Item(GIANT_POUCH, 0);
  const pouches = [];
  t.mock.method(f.player.getPacketSender(), "sendString", ((send) => (text, ...rest) => {
    if (text === REPAIR || String(text).startsWith("Fine. A simple")) pouches.push([String(text).slice(0, 4), f.player.getInventory().getAmount(LARGE_POUCH)]);
    return send(text, ...rest);
  })(f.player.getPacketSender().sendString.bind(f.player.getPacketSender())));
  await talk(f, CONTACT.DARK_MAGE, [REPAIR, "Thanks."]);
  assert.deepEqual(pouches.filter(([line]) => line === "Can ").at(-1), ["Can ", 0], "still decayed while the player asks");
  assert.deepEqual(pouches.find(([line]) => line === "Fine"), ["Fine", 1]);
  const held = (tab) => f.player.getBank(tab).getItems().filter((item) => item && item.getId() >= 0).map((item) => [item.getId(), item.getAmount()]);
  assert.deepEqual([held(0), held(1)], [[[MEDIUM_POUCH, 1], [LOGS, 5]], [[GIANT_POUCH, 1]]], "no placeholder left behind");
});

test("the Dark Mage hands out one small pouch and one book, and refuses them with a full pack", async (t) => {
  const f = player(t);
  const { SMALL_POUCH, ABYSSAL_BOOK, COLOSSAL_POUCH } = core.ItemIdentifiers;
  const said = await talk(f, CONTACT.DARK_MAGE, [BOOK, POUCH]);
  assert.ok(said.includes("Dark Mage: Here. Be more careful with your belongings in future."), JSON.stringify(said));
  assert.deepEqual([SMALL_POUCH, ABYSSAL_BOOK].map((id) => f.player.getInventory().getAmount(id)), [1, 1]);
  const nothing = await talk(f, CONTACT.DARK_MAGE);
  assert.deepEqual(menus(nothing), [], "both are owned, so there is nothing to choose from");
  assert.equal(f.player.getInventory().getAmount(SMALL_POUCH), 1);

  const full = player(t);
  for (let i = 0; i < 28; i++) full.player.getInventory().add(new core.Item(core.ItemIdentifiers.LOGS, 1), false);
  const refused = await talk(full, CONTACT.DARK_MAGE, [POUCH]);
  assert.equal(refused.at(-1), "Dark Mage: Don't waste my time if you don't have enough free space to take it.");
  assert.equal(full.player.getInventory().getAmount(SMALL_POUCH), 0);

  const colossal = player(t);
  colossal.player.getInventory().add(new core.Item(COLOSSAL_POUCH, 1), false);
  const already = await talk(colossal, CONTACT.DARK_MAGE, [POUCH]);
  assert.ok(already.some((line) => line.startsWith("Dark Mage: You already have a Colossal Pouch.")), JSON.stringify(already));
  assert.equal(colossal.player.getInventory().getAmount(SMALL_POUCH), 0);
  for (let i = 0; i < 27; i++) colossal.player.getInventory().add(new core.Item(core.ItemIdentifiers.LOGS, 1), false);
  assert.equal((await talk(colossal, CONTACT.DARK_MAGE, [POUCH])).at(-1),
    "Dark Mage: Don't waste my time if you don't have enough free space to take it.", "a full pack comes first (rsprox 1850 tick 734)");
});

// ------------------------------------------------------------------------------------------------ Bert

const SAND_DAY = "ardougne-bert-sand:last-delivery";
const SAND_ENABLED = "ardougne-bert-sand:enabled";
const bankedSand = (f) => f.player.getBanks().reduce((sum, bank, tab) => sum + (tab === core.Bank.BANK_SEARCH_TAB_INDEX ? 0 : bank?.getAmount(core.ItemIdentifiers.BUCKET_OF_SAND) ?? 0), 0);

test("Bert delivers the day's sand once", async (t) => {
  const f = player(t);
  const said = await talk(f, CONTACT.BERT);
  assert.deepEqual(said.slice(-2), ["Bert: Ah, keep yer 'air on, I'll leg I' to tha bank wit' some sand fer ya.", "PLAYER: Thanks!"]);
  assert.equal(messages(f).at(-1), "Bert delivers the sand to your bank.");
  assert.equal(bankedSand(f), 84);
  assert.deepEqual((await talk(f, CONTACT.BERT)).slice(-3), [
    "PLAYER: Could you hand some sand into my bank?",
    "Bert: I be a wee bi' busy to 'elp wit' yon sand, come back tomorra.",
    "PLAYER: Ok Bert, I'll come back for my sand a bit later on then!",
  ]);
  assert.equal(bankedSand(f), 84);
});

test("Bert's words when the sand has no room: more space for a full bank, less sand for a stack at its limit", async (t) => {
  const SAND = core.ItemIdentifiers.BUCKET_OF_SAND, LIMIT = 2147483647;
  const { MAX_SLOTS, BANK_SEARCH_TAB_INDEX: TABS } = core.Bank;
  const fill = (f, sand) => {
    const items = Array.from({ length: MAX_SLOTS }, (_, i) => new core.Item(10000 + i, 1));
    if (sand) items[0] = new core.Item(SAND, sand);
    for (let tab = 0; tab < TABS; tab++) f.player.getBank(tab).setItems(items.slice(tab * MAX_SLOTS / TABS, (tab + 1) * MAX_SLOTS / TABS));
  };
  const asked = async (f) => (await talk(f, CONTACT.BERT)).slice(-2);
  const refused = (f, sand) => assert.deepEqual([bankedSand(f), f.player.getAttribute(SAND_DAY) ?? null], [sand, null]);

  const full = player(t);
  fill(full);
  const [bert, reply] = await asked(full);
  assert.match(bert, /^Bert: Eeee, ye've go' no free space in yon bank .* Make some room /);
  assert.equal(reply, "PLAYER: Ok, I'll make some more space in my bank and come back!");
  refused(full, 0);

  for (const crowded of [false, true]) {
    const f = player(t);
    if (crowded) fill(f, LIMIT - 83);
    else f.player.getBank(0).add(new core.Item(SAND, LIMIT - 83), false);
    const [line, answer] = await asked(f);
    assert.match(line, /^Bert: Eeee, ye've go' too much sand in yon bank .* Use some o' it /);
    assert.equal(answer, "PLAYER: Ok, I'll use some of my sand and come back!");
    refused(f, LIMIT - 83);
    f.player.getBank(0).deleteNumber(SAND, 1);
    assert.equal((await asked(f)).at(-1), "PLAYER: Thanks!");
    assert.equal(bankedSand(f), LIMIT);
  }
});

test("Bert delivers nothing to an Ultimate Ironman, from the Dragon Inn, or with deliveries turned off", async (t) => {
  const ultimate = player(t, { attributes: { "ironman:mode": "ultimate" } });
  assert.match((await talk(ultimate, CONTACT.BERT)).at(-2), /^Bert: Eeee, ye've go' no free space in yon bank /);
  const inn = player(t, { at: [2553, 3080, 0] });
  assert.equal((await talk(inn, CONTACT.BERT)).at(-1), "Bert: Oh ar. Hey, then why ya standon' so close? Speak in person please!");
  const off = player(t, { attributes: { [SAND_ENABLED]: false } });
  const again = "I'd like daily sand deliveries again";
  const said = await talk(off, CONTACT.BERT, [again]);
  assert.ok(menus(said)[0].includes(again), JSON.stringify(said));
  for (const f of [ultimate, inn, off]) {
    assert.equal(bankedSand(f), 0);
    assert.equal(f.player.getAttribute(SAND_DAY) ?? null, null);
  }
  assert.equal(off.player.getAttribute(SAND_ENABLED), true, "his own menu's option turns them on");
});

// ------------------------------------------------------------------------------------------------ a talk cut short

/** What a talk can change: the pack, the bank, the player's attributes (tasks, settings, the kingdom) and the open window. */
function belongings({ player }) {
  const amounts = (container) => container.getItems().filter((item) => item?.isValid()).map((item) => `${item.getId()} x ${item.getAmount()}`);
  const banks = player.getBanks().filter((bank, tab) => bank && tab !== core.Bank.BANK_SEARCH_TAB_INDEX);
  const text = (value) => { try { return JSON.stringify(value); } catch { return "circular"; } };
  // Closing any window resets the item waiting to be destroyed: not the talk's doing.
  const attributes = [...player.attributes].filter(([key]) => key !== "destroy-item:pending").map(([key, value]) => [String(key), text(value)]);
  return JSON.stringify([amounts(player.getInventory()), banks.flatMap(amounts), attributes, player.getInterfaceId()]);
}

/** Plays a talk `start` opens, `cut` as its line number `at` shows; what the player had then and has afterwards, and the lines shown. */
async function played(f, start, picks, at = 0, cut = null, closesMenu = false) {
  const queue = [...picks];
  let had = belongings(f), lines = 0;
  await start();
  for (let idle = 0; idle < 4;) {
    const shown = h.shown(f);
    if (!shown) { idle++; h.tick(f); continue; }
    idle = 0;
    if (++lines === at) {
      had = belongings(f);
      const prompt = closesMenu && shown.who === "menu" ? h.MultiChatboxPrompt.getPending(f.player) : null;
      const selected = prompt?.options.indexOf(queue[0]);
      cut(f);
      if (prompt) {
        assert.ok(selected >= 0, "the expected option was present before movement");
        assert.equal(h.MultiChatboxPrompt.getPending(f.player) ?? null, null, "movement closes the question");
        queue.shift();
        await f.connection.dispatch([{ type: "dialogue_continue",
          widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: selected + 1 }]);
        h.tick(f);
        assert.equal(h.shown(f), null, "an answer to the closed question does not reopen it");
        continue;
      }
    }
    if (shown.who !== "menu") { await h.continueLine(f); continue; }
    if (!queue.length) break;
    await h.choose(f, queue.shift());
  }
  for (let i = 0; i < 3; i++) h.tick(f); // a task or window that opens after the talk
  return { had, has: belongings(f), lines };
}

// Dead on the very tick of the click: a turn later the death has closed the chatbox.
const DEAD = (f) => { f.player.getHitpoints = () => 0; };
const LEFT = (f) => f.player.setRegistered(false);
const FARING = "How is the Kingdom faring?";
const KINGDOM = "managing-miscellania:kingdom";

/** A player each contact has something for: a decayed pouch, a house, and a kingdom with goods to collect. */
function wanting(t, attributes = {}) {
  const f = player(t, { attributes: { [DISCUSSED]: true, ...attributes }, quests: ["throne_of_miscellania"] });
  const { Common } = require("../plugins/world/ManagingMiscellania.plugin.js")._test;
  require("../plugins/skills/construction/House.Construction").houseStateFor(f.player).owned = true;
  f.player.getInventory().add(new core.Item(core.ItemIdentifiers.MEDIUM_POUCH_2, 1), false);
  const kingdom = Common.kingdomOf(f.player);
  kingdom.points = 762;
  kingdom.workers.wood = 5;
  Common.save(f.player, kingdom);
  return f;
}

const TASK = "I need another assignment.";
for (const [name, picks, attributes] of [
  ["GHRIM", [FARING, "Yes"]], ["GHRIM", [FARING, "No"]], ["BERT", []], ["BERT", ["I'd like daily sand deliveries again"], { [SAND_ENABLED]: false }],
  ["DARK_MAGE", [REPAIR]], ["DARK_MAGE", [POUCH]], ["DARK_MAGE", ["Can I have another Abyssal book?"]], ["AMY", ["Beginner Contract"]],
  ["GUARD", ["Yes please, I want to smash my vials."]],
  ["GUARD", ["Yes please, I want to stop smashing my vials."], { "alfred-grimhands-barcrawl:auto-smash": true }],
  ["VANNAKA", [TASK]], ["KRYSTILIA", [TASK]], ["KONAR", [TASK]], ["MORTIMER", [TASK]],
]) {
  test(`${name} does nothing by magic for a player who dies or leaves meanwhile, at any line (${picks.at(-1) ?? "no menu"})`, async (t) => {
    const at = async (line, cut) => {
      const f = wanting(t, attributes);
      const result = await played(f, () => contact(f, CONTACT[name]), picks, line, cut);
      f.player.setRegistered(true);
      return result;
    };
    const whole = await at(0, null);
    assert.notEqual(whole.has, whole.had, "the whole talk does something");
    for (const cut of [DEAD, LEFT]) {
      for (let line = 1; line <= whole.lines; line++) {
        const { had, has } = await at(line, cut);
        assert.equal(has, had, `line ${line} ${cut}`);
      }
    }
  });
}

/** What is chosen once the talk itself is over: `reach` gets there, `answer` is the player's last click. */
const Offers = new WeakSet();
const amount = (f, count) => h.dispatch(f, { type: "dialogue_amount", amount: count });
const pickMortimers = (f) => h.dispatch(f, { type: "dialogue_continue", widgetId: core.CacheDefinitions.getComponentId("slayer_task_choice:content"), childIndex: 0 });
const askOffered = async (f) => { Offers.add(f.player); await h.converse(f, () => contact(f, CONTACT.VANNAKA), [TASK]); };
const pickOffered = (f) => h.choose(f, h.shown(f).text.split("|")[0]);
const askMortimer = (f) => h.converse(f, () => contact(f, CONTACT.MORTIMER), [TASK]);
const PIN = "1234", PIN_HASH = "bank-pin:hash";
const askGhrim = async (f) => {
  f.player.setAttribute(PIN_HASH, require("../plugins/interface/bankpin/Common.BankPin").hash(f.player, PIN));
  await h.converse(f, () => contact(f, CONTACT.GHRIM), [FARING, "No"]);
};
for (const [name, reach, answer, outcome] of [
  ["Mortimer's task", askMortimer, pickMortimers, (f) => Boolean(Tasks().current(f.player))],
  ["an offered task", askOffered, pickOffered, (f) => Boolean(f.player.getEnteredAmountAction())],
  ["an offered task's amount", async (f) => { await askOffered(f); await pickOffered(f); }, (f) => amount(f, 3), (f) => Boolean(Tasks().current(f.player))],
  ["the kingdom's window after the Bank PIN", askGhrim, (f) => amount(f, Number(PIN)),
    (f) => f.player.getInterfaceId() === require("../plugins/world/ManagingMiscellania.plugin.js")._test.Interface.GROUP],
]) {
  test(`chosen after the talk, ${name} is not for a player who has died or left`, async (t) => {
    for (const cut of [null, DEAD, LEFT]) {
      const f = wanting(t);
      await reach(f);
      assert.equal(outcome(f), false);
      cut?.(f);
      await answer(f);
      for (let i = 0; i < 3; i++) h.tick(f);
      assert.equal(outcome(f), cut === null, String(cut));
      f.player.setRegistered(true);
    }
  });
}

test("Mortimer's talk after the pick ends with a player who dies or leaves", async (t) => {
  const picked = async (line, cut) => {
    const f = wanting(t);
    f.player.getPacketSender().sendVarbit(varbitId("slayer_points"), 100);
    await askMortimer(f);
    const result = await played(f, () => pickMortimers(f), ["Can I cancel that task? (100 Points)"], line, cut);
    f.player.setRegistered(true);
    return result;
  };
  const whole = await picked(0, null);
  assert.ok(whole.lines > 2, "it is played to its end");
  for (const cut of [DEAD, LEFT]) {
    for (let line = 1; line <= whole.lines; line++) {
      const { had, has } = await picked(line, cut);
      assert.equal(has, had, `line ${line} ${cut}`);
    }
  }
});

test("Ghrim in person collects nothing and opens nothing once the two are parted", async (t) => {
  const id = npcId("misc_advisor_ghrim_2ops");
  const away = (f) => f.player.moveTo(new core.Location(HOME[0], HOME[1] + 20, 0));
  const inPerson = async (line, cut) => {
    const f = wanting(t);
    const npc = beside(f, id);
    const start = () => h.PM.emitCustomEvent("npc-dialogue:start", { player: f.player, npc, npcId: id, handled: false });
    const result = await played(f, start, [FARING, "Yes"], line, cut && (() => cut(f, npc)), cut === away);
    f.player.setRegistered(true);
    return { ...result, kingdom: f.player.getAttribute(KINGDOM) };
  };
  const whole = await inPerson(0, null);
  assert.equal(whole.kingdom.points, 0, "he collects when nobody leaves");
  assert.equal(JSON.parse(whole.has).at(-1), require("../plugins/world/ManagingMiscellania.plugin.js")._test.Interface.GROUP);
  const gone = (f, npc) => core.World.getNpcs().remove(npc);
  for (const cut of [DEAD, LEFT, away, gone]) {
    for (let line = 1; line <= whole.lines; line++) {
      const { had, has } = await inPerson(line, cut);
      assert.equal(has, had, `line ${line} ${cut}`);
    }
  }
});

// ------------------------------------------------------------------------------------------------ the minigames

const JIMMY_TIME = "How much time till the next game of Trouble Brewing starts?";
const JIMMY_COUNT = "How many people are waiting for a game to start?";

test("Honest Jimmy counts the people waiting for Trouble Brewing", async (t) => {
  const { queues } = require("../plugins/minigames/troublebrewing/Lobby.TroubleBrewing");
  const f = player(t);
  const empty = await talk(f, CONTACT.JIMMY, [JIMMY_TIME, JIMMY_COUNT, "I have no idea what you're talking about."]);
  assert.ok(empty.includes("Honest Jimmy: There are 0 people on Dan's team, and 0 on San's. There needs to be one on each in order for a game to start!"), JSON.stringify(empty));
  assert.ok(empty.includes("Honest Jimmy: No-one's waiting at the moment. Perhaps you can get some people interested."));
  assert.equal(empty.at(-1), "Honest Jimmy: Then sling yer 'ook!");
  const [a, b, c] = [player(t), player(t), player(t)].map((other) => other.player);
  t.after(() => { queues.red.clear(); queues.blue.clear(); });
  // Only a player in the waiting room keeps a place.
  const { WAITING } = require("../plugins/minigames/troublebrewing/Common.TroubleBrewing");
  for (const [other, team] of [[a, "red"], [b, "blue"], [c, "blue"]]) {
    other.setLocation(new h.core.Location(...WAITING[team].spawn));
    queues[team].add(other);
  }
  const some = await talk(f, CONTACT.JIMMY, [JIMMY_COUNT]);
  assert.ok(some.includes("Honest Jimmy: There is one person on Dan's team..."), JSON.stringify(some));
  assert.ok(some.includes("Honest Jimmy: ... and there are 2 people on San's team. Anything else?"), JSON.stringify(some));
  queues.red.clear(); queues.blue.clear();
  const cook = player(t);
  cook.player.getSkillManager().setMaxLevels(skill("COOKING"), 39);
  await contact(cook, CONTACT.JIMMY);
  assert.equal(h.shown(cook), null, "locked below 40 Cooking");
});

test("Murphy says whether the trawler is at sea and who is waiting", async (t) => {
  const f = player(t);
  assert.ok((await talk(f, CONTACT.MURPHY)).includes("Murphy: The boat is just sitting waiting for someone to join. How about it?"));
});

test("Lanthus tells when the next game starts and who is in the waiting rooms", async (t) => {
  const f = player(t);
  const HOW_LONG = "How long till another game starts?", HOW_MANY = "How many people are waiting in each room?", BYE = "That is all. Now keep out of trouble.";
  const said = await talk(f, CONTACT.LANTHUS, [HOW_LONG, HOW_MANY, BYE]);
  assert.deepEqual(menus(said), Array(3).fill([HOW_LONG, HOW_MANY, BYE]));
  assert.ok(said.includes("Lanthus: There's no one in the Zamorak room,"), JSON.stringify(said));
  assert.ok(said.includes("Lanthus: and there's no one in the Saradomin room."));
  assert.deepEqual(said.slice(-3), [`PLAYER: ${BYE}`, "Lanthus: Y-yes.", "PLAYER: I'm watching you, Lanthus."]);
});

test("Lanthus' minutes and rooms, from the game he is given", () => {
  const attachLanthus = require("../plugins/minigames/castlewars/Lanthus.CastleWars");
  const state = { phase: "idle", seconds: 0, minutes: 0, saradomin: 0, zamorak: 0 };
  let answer = null;
  const api = { core, onCustomEvent: (name, handler) => { answer = handler; }, emitCustomEvent: (name, request) => { api.request = request; request.handled = true; } };
  attachLanthus(api, {
    getPhase: () => state.phase, startSecondsLeft: () => state.seconds, gameMinutesLeft: () => state.minutes,
    queueCounts: () => ({ saradomin: state.saradomin, zamorak: state.zamorak }),
  });
  answer({ contactId: CONTACT.LANTHUS, player: {}, npcId: 1, near: false, handled: false });
  const [howLong, howMany] = api.request.steps.at(-1).options;
  const played = (option) => option.steps.flatMap((step) => (step.play ? step.play({}) : [step])).filter((step) => step.npc).map((step) => step.npc);
  const next = (change) => { Object.assign(state, change); return played(howLong)[0]; };
  assert.match(next({}), /when there are people in b-both rooms/);
  assert.equal(next({ phase: "starting", seconds: 45 }), "The n-next game starts in 1 minute. Sir.");
  assert.equal(next({ seconds: 121 }), "The n-next game starts in 3 minutes. Sir.");
  assert.equal(next({ phase: "active", minutes: 20 }), "The n-next game starts in 20 minutes. Sir.");
  Object.assign(state, { zamorak: 1, saradomin: 5 });
  assert.deepEqual(played(howMany), ["There's one person in the Zamorak room,", "and there are 5 people in the Saradomin room."]);
});

// ------------------------------------------------------------------------------------------------ the rest

test("Cyrisus has four talks, told in turn, and keeps his place", async (t) => {
  const f = player(t);
  const first = [];
  for (let i = 0; i < 5; i++) first.push((await talk(f, CONTACT.CYRISUS)).slice(0, 2).join(" / "));
  assert.equal(new Set(first.slice(0, 4)).size, 4, JSON.stringify(first));
  assert.equal(first[4], first[0]);
  assert.equal(f.player.getAttribute("npc-contact:cyrisus-talks"), 5);
});

test("Advisor Ghrim answers the two questions about the kingdom", async (t) => {
  const f = player(t, { quests: ["throne_of_miscellania"] });
  const HOW = "How do I manage the kingdom?";
  const said = await talk(f, CONTACT.GHRIM, [HOW]);
  assert.deepEqual(menus(said)[0], ["How is the Kingdom faring?", HOW, "That's all, thanks."]);
  assert.ok(said.length > 9, JSON.stringify(said));
  assert.ok(!said.some((line) => line.includes("my book")), "his book can't be had by the spell (Wiki)");
  const bye = await talk(f, CONTACT.GHRIM, ["That's all, thanks."]);
  assert.equal(bye.at(-1), "Advisor Ghrim: Very well, your Royal Highness. If you have any further problems, please talk to me in person.");
});

test("Advisor Ghrim's approval rating by the spell counts the days still owed, an Ultimate Ironman's too", async (t) => {
  const { Common } = require("../plugins/world/ManagingMiscellania.plugin.js")._test;
  for (const [mode, points] of [["none", 0], ["none", 762], ["ultimate", 0], ["ultimate", 762]]) {
    const f = player(t, { quests: ["throne_of_miscellania", "royal_trouble"], attributes: { "ironman:mode": mode } });
    h.PM.emitCustomEvent("miscellania:set-approval", { player: f.player, value: 100 });
    const today = Common.today();
    Common.save(f.player, { ...Common.kingdomOf(f.player), points, lastDay: today - 5, lastVisitDay: today - 5 });
    const said = await talk(f, CONTACT.GHRIM, points > 0 && mode === "none" ? [FARING, "No"] : [FARING]);
    const rating = said.map((line) => line.match(/approval rating is (\d+)%/)?.[1]).filter(Boolean);
    assert.deepEqual(rating, [String(Common.approvalPercent(Common.favour(f.player)))], `${mode}, ${points} points: ${JSON.stringify(said)}`);
    assert.ok(Common.favour(f.player) < 100, "five days' worth less");
  }
});

test("the kingdom's window by the spell moves workers but not money (Wiki: Astral Contact)", async (t) => {
  const f = player(t, { quests: ["throne_of_miscellania"] });
  const { Common, Interface } = require("../plugins/world/ManagingMiscellania.plugin.js")._test;
  const { COINS } = core.ItemIdentifiers;
  f.player.getInventory().add(new core.Item(COINS, 500000), false);
  const kingdom = () => Common.kingdomOf(f.player);
  const press = (child) => h.dispatch(f, { type: "widget_action", groupId: Interface.GROUP, childId: child, widgetId: Interface.uid(child), slot: -1, buttonNum: 1 });
  const coffers = async () => {
    f.messages.length = 0;
    const amounts = [];
    t.mock.method(f.player, "setEnteredAmountAction", (action) => { if (action) amounts.push(action); });
    await press(Interface.COMPONENT.deposit);
    await press(Interface.COMPONENT.withdraw);
    f.player.setEnteredAmountAction.mock.restore();
    return amounts;
  };

  await h.converse(f, () => contact(f, CONTACT.GHRIM), ["How is the Kingdom faring?"]);
  assert.equal(f.player.getInterfaceId(), Interface.GROUP, "his window opens");
  kingdom().coffer = 10000;
  assert.deepEqual(await coffers(), [], "neither asks for an amount");
  assert.equal(new Set(messages(f)).size, 1, JSON.stringify(messages(f)));
  Interface.depositAmount(f.player, 1000);
  Interface.withdrawAmount(f.player, 1000);
  assert.deepEqual([kingdom().coffer, f.player.getInventory().getAmount(COINS)], [10000, 500000]);
  const before = kingdom().workers.fish | 0;
  await press(Interface.BUTTONS.fish[before > 0 ? 1 : 0]);
  assert.notEqual(kingdom().workers.fish | 0, before, "his subjects can be moved");

  f.player.getPacketSender().sendInterfaceRemoval();
  Interface.open(f.player);
  assert.equal((await coffers()).length, 2, "in person both ask for an amount");
});

test("Captain Ginea reports the next gang meeting without being asked", async (t) => {
  const said = await talk(player(t), CONTACT.GINEA);
  assert.ok(said.every((line) => line.startsWith("Captain Ginea: ")), JSON.stringify(said));
  assert.match(said[0], /gang/i);
  assert.doesNotMatch(said.join(" "), /\[/);
});

test("the barbarian guard turns vial smashing on and off", async (t) => {
  const SMASH = "alfred-grimhands-barcrawl:auto-smash";
  const f = player(t);
  await talk(f, CONTACT.GUARD, ["Yes please, I want to smash my vials."]);
  assert.equal(f.player.getAttribute(SMASH), true);
  const said = await talk(f, CONTACT.GUARD, ["Yes please, I want to stop smashing my vials."]);
  assert.match(said[0], /^Barbarian guard: 'Ello again, wherever you are! I see you're drinking like a barbarian/);
  assert.equal(f.player.getAttribute(SMASH), false);
});

test("Random: every character's talks play with a head of their own, and follow the player's quests", async (t) => {
  const Random = require("../plugins/interface/npccontact/Random.NpcContact");
  const f = player(t);
  const characters = Random.choices(f.player);
  assert.equal(characters.length, 26);
  for (let i = 0; i < characters.length; i++) {
    for (let j = 0; j < characters[i].length; j++) {
      const rolls = [(i + 0.5) / characters.length, (j + 0.5) / characters[i].length];
      const said = await h.converse(f, () => { assert.equal(Random.contactRandom(f.player, () => rolls.shift()), true); h.tick(f); });
      const expected = characters[i][j].steps.filter((step) => step.npc || step.player).length;
      assert.ok(said.length >= expected, `${characters[i][j].npc}: ${JSON.stringify(said)}`);
      f.player.getPacketSender().sendInterfaceRemoval();
      h.tick(f);
    }
  }
  const said = await talk(f, CONTACT.RANDOM);
  assert.ok(said.length > 0);
});

test("every talk of Random's that waits for a quest has its condition", () => {
  const { talks, WHEN } = require("../plugins/interface/npccontact/Random.NpcContact");
  assert.deepEqual(talks.filter((talk) => talk.when && !WHEN[talk.when]).map((talk) => talk.when), []);
});
