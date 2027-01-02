/**
 * NPCs whose Talk-to transcript says they give, sell or heal, but nothing happened.
 *
 * NpcDialogues plays the Wiki transcripts (npc-dialogues.json). A transcript's "receive"/"heal"
 * action steps and hand-out messages only do something when a plugin owns them, and an unanswered
 * condition takes the first branch of its run. Other plugins own some of these (Bartenders.plugin.js
 * for four pubs, Tutors.plugin.js, the skillcape sellers); for the ones below nothing did, so:
 *   - pubs refused everyone ("I don't seem to have enough money") or poured a pint that never
 *     arrived and took no coins;
 *   - Edgeville monks and Abbot Langley said "Ok." and healed nothing;
 *   - the Varrock Museum information clerk offered every visitor a Kudos reward and "taught" them
 *     Mining, and his museum map was never handed over;
 *   - a gnome woman's worm was promised but not given (the Lumbridge Guide's security book is only in his
 *     transcript's Historical section since the revision 242 rework, so it is not handed out);
 *   - Aggie fined an insult without taking anything, the Al Kharid silk trader, Smoggy and the
 *     Miscellania Flower Girl sold or gave nothing, Fritz handed over no bucket, and the hunting
 *     experts' free Hunter kit never arrived;
 *   - Selim's Keris, Leon's kebbit bolts, Malignius Mortifer's brown apron, the Apothecary's lost hat and
 *     Junior Jim's replacement captain's log were announced and never handed over;
 *   - the Varrock tramp thanked the player for a coin he never got, Gardener Gunnhild's rake and iron sickle,
 *     Stankers' poison chalice and the Strange Old Man's crumbling tome never arrived, and Bast offered the stew
 *     he has only in a league;
 *   - Daga's dragon scimitar, Roy's Bloody Bracer, the Arena book, the Queen help book, the leather shields flyer, a
 *     shipyard worker's tea and the High Priest of Sophanem's second circlet were sold or promised and never came;
 *   - nor did Tegdak's ancient mace, Kamen's food, Golrie's book and pebble, and Ned's free rope;
 *   - Zaff's Bryophyta's staff, a second captain's log from Junior Jim, and the lost books of
 *     Ranulph, Snowflake, Advisor Ghrim and Nomad never came either.
 *
 * The Forester's Arms (KandarinDiaryFinish.AchievementDiaries.js) and the Khazard barman
 * (Trail.SecretsOfTheNorth.js) are sold elsewhere, so they are not here. A sale needs room for what it
 * sells (counting the slot that paying with every coin frees, as Bartenders does); without it nothing
 * is taken and the player is told, and Bast answers his own "not enough inventory space" branch.
 *
 * Each entry is scoped to its transcript page (and to the default variant for conditions), so other
 * pages that share wording are untouched. Facts (prices, heal amounts) are the transcripts' own or
 * the OSRS Wiki's: monks heal 2 + 20% of Hitpoints, Abbot Langley 4 + 12%, and a gnome woman's worm
 * is a king worm.
 */

const { questNamed, loadTranscripts } = require("../quests/QuestRuntime");
const { stillTalking } = require("./StillTalking");
const { understandsGhosts } = require("../areas/PortPhasmatysBarrier.plugin");

let pluginApi = null;
const core = () => pluginApi.core;
const ids = () => core().ItemIdentifiers;

/** Rising Sun Inn barmaids: three ales at 3 coins, and they buy empty beer glasses at 2 coins each. */
const RISING_SUN = {
  price: 3,
  drinks: { "an asgarnian ale": "ASGARNIAN_ALE", "a wizard's mind bomb": "WIZARDS_MIND_BOMB", "a dwarven stout": "DWARVEN_STOUT" },
  glasses: true,
  // Each sale prints a spam line before the barmaid's thanks (rsprox 930088 tick 496, 922023; Mind Bomb and
  // Stout: rev 240 911352 ticks 907 and 917).
  bought: {
    ASGARNIAN_ALE: "You buy an Asgarnian Ale.",
    WIZARDS_MIND_BOMB: "You buy a Wizard's Mind Bomb.",
    DWARVEN_STOUT: "You buy a Dwarven Stout.",
  },
};

/** page -> { price, drinks: receive text (lower case) -> ItemIdentifiers key, messages?: message text -> key }. */
const PUBS = new Map([
  ["Emily", RISING_SUN],
  ["Kaylee", RISING_SUN],
  ["Tina", RISING_SUN],
  ["Bartender (Jolly Boar Inn)", { price: 2, drinks: { beer: "BEER" } }],
  ["Bartender (Flying Horse Inn)", { price: 2, drinks: { "a beer": "BEER" } }],
  ["Lucy", { price: 2, drinks: { "a beer": "BEER" } }],
  // Megan's transcript prints "Megan has given you a beer." before its receive step, so she is paid
  // on that line: a full bag refuses before it, and the receive step must not sell a second time.
  ["Megan", { price: 2, drinks: {}, messages: { "megan has given you a beer.": "BEER" } }],
  // Keldagrim.
  ["Barmaid", { price: 2, drinks: { beer: "BEER", stew: ["STEW", 20] } }],
  ["Kjut", { price: 1, drinks: { kebab: "KEBAB" } }],
  ["Barman (King's Axe Inn)", { price: 1, drinks: {
    "a beer for 1 coin": "BEER", "a dwarven stout for 2 coins": ["DWARVEN_STOUT", 2], "a jug of wine for 10 coins": ["JUG_OF_WINE", 10],
  } }],
  // The stew's "has 20 coins" branch has no end, so its "does not have" condition (WxPt3K) is asked
  // after the sale; it answers false right after one.
  ["Barman (Ratpit bar)", { price: 2, drinks: { beer: "BEER", stew: ["STEW", 20] }, afterSale: ["WxPt3K"] }],
  // Kourend, Prifddinas, Meiyerditch.
  // "If the player has 4 coins:" (qKrnvL) comes before "...does not have enough inventory space:" (NDmAIr).
  ["Bast", { price: 4, drinks: { beer: "BEER" }, room: { has: "qKrnvL", full: "NDmAIr", item: "BEER" } }],
  ["Eira", { price: 2, drinks: { "a beer": "BEER", "a glass of cider": "CIDER", "a bowl of stew": ["STEW", 20], "a glass of elven dawn": ["ELVEN_DAWN", 6] } }],
  ["Despoina Callidra", { price: 2, drinks: { "blood pint": "BLOOD_PINT" } }],
  // Yanille: the pint messages are the sale. The "cheap beer" is an ordinary beer (rsprox 242/930038: coins 20,000 to
  // 19,998 and beer 1917 in the box's item). Greenman's ale is Bartenders.plugin.js's.
  ["Bartender (Dragon Inn)", { price: 2, drinks: {}, messages: { "you buy a pint of dragon bitter.": "DRAGON_BITTER", "you buy a pint of cheap beer.": "BEER" } }],
  // Her first talk (a "first-time-talking" variant) offers the same beer.
  ["Raqueel", { price: 5, drinks: { beer: "BEER" }, anyVariant: true }],
  // The waterskin is paid for on its "You buy a full waterskin" line, before and after Spirits of the Elid.
  ["Ali the Carter", { price: 1000, drinks: {}, messages: { "you buy a full waterskin for 1000 coins!": "WATERSKIN_4_" } }],
  // Slepe, after Carl has fled (Wiki: Roy). Coins, bracer and its item box come together (rsprox 392, rev 231, tick 1559).
  ["Roy", { price: 99, drinks: {}, messages: { "you buy a bloody bracer.": "BLOODY_BRACER" }, box: true }],
]);

const NUMBER_WORDS = { one: 1, two: 2, three: 3 };
const AMOUNT = "(\\d[\\d,]*|one|two|three)";
/** The transcripts' coin wordings, each with how it reads the player's coins. */
const COIN_WORDINGS = [
  // "If the player has at least 2 coins:", "...does not have two coins in their inventory:", "...3 or more coins:"
  [new RegExp(`^if the player (has|does have|does not have|doesn't have) (?:at least |least )?${AMOUNT} (?:or more )?coins?(?: in their inventory| on them)?$`),
    (m, n) => (m[1] === "has" || m[1] === "does have" ? (c) => c >= n : (c) => c < n)],
  [new RegExp(`^if the player has less than ${AMOUNT} coins?$`), (_m, n) => (c) => c < n],
  [new RegExp(`^if the player has more than ${AMOUNT} coins?(?: in their inventory)?$`), (_m, n) => (c) => c > n],
  [new RegExp(`^if the player has ${AMOUNT} coins? or fewer(?: in their inventory)?$`), (_m, n) => (c) => c <= n],
  // Keldagrim's "With 2 gp:" / "Without 2 gp:", "With 1 coin:"
  [new RegExp(`^(with|without) ${AMOUNT} (?:gp|coins?)$`), (m, n) => (m[1] === "with" ? (c) => c >= n : (c) => c < n)],
];

/** A test of the player's coins for a coin condition, or null when the text is not one. */
function coinTest(text) {
  const plain = String(text ?? "").trim().toLowerCase().replace(/[:.]$/, "");
  for (const [pattern, build] of COIN_WORDINGS) {
    const match = pattern.exec(plain);
    if (!match) continue;
    const raw = match[match.length - 1];
    const amount = NUMBER_WORDS[raw] ?? Number(raw.replace(/,/g, ""));
    return build(match, amount);
  }
  return null;
}

/** Heals: page -> { stepId, flat, percent }. */
const HEALS = new Map([
  ["Monk", { stepId: "prJy2t", flat: 2, percent: 20, closable: true }],
  ["Abbot Langley", { stepId: "SEVAB_", flat: 4, percent: 12 }],
  // Varlamore: 2 + a fifth of Hitpoints, no cooldown (Wiki: Nelta of Ralos, Cuali).
  ["Nelta of Ralos", { stepId: "MLxbKY", flat: 2, percent: 20 }],
  ["Cuali, Teoki of Ralos", { stepId: "tPkytL", flat: 2, percent: 20 }],
  // 2 + 20% on all three Wiki pages.
  ["Litlihui, Teoki of Ralos", { stepId: "cYQ70D", flat: 2, percent: 20 }],
  ["Xopanatl, Teoki of Ralos", { stepId: "ghIck-", flat: 2, percent: 20 }],
  ["Yolotli, Teoki of Ralos", { stepId: "iRZ2oV", flat: 2, percent: 20 }],
]);

/** NPCs whose page is not their cache name, for `offer`. */
const OFFER_PAGES = new Map([[7769, "Shop keeper (Fossil Island)"], [2583, "Dark Mage (Abyss)"]]);

const MUSEUM = "Information clerk";
const MUSEUM_HAS_REWARDS = "bU8ZZL";
const MUSEUM_NO_REWARDS = "XVrZwL";
/**
 * "Would I qualify, then?": the Kudos from which and below which each answer applies. The dig (Bone Voyage) asks for
 * 100, and the museum has 243 to give (Wiki: Bone Voyage, Kudos).
 */
const MUSEUM_KUDOS = new Map([["t2Ov3U", [0, 100]], ["eNO8YQ", [100, 243]], ["MMe-Sc", [243, Infinity]]]);
const MUSEUM_MAP_STEP = "SBlG_X";


const RAT_PITS_MANUAL = "BOOK_3"; // 6767, the ratcatchers' book
const RAT_PITS_HANDOUT = { give: [[RAT_PITS_MANUAL, 1]], box: [RAT_PITS_MANUAL] };
const TAN_LEATHER_LEVEL = 78; // Wiki: Tan Leather

const GNOME_WOMAN = "Gnome woman";
const GNOME_WORM_MESSAGE = "cWfr94";

const HUNTER_KIT_ATTRIBUTE = "dialogue-handouts:hunter-kit-received";
const FRITZ_EXPLAINED_ATTRIBUTE = "dialogue-handouts:fritz-explained";
const FRITZ = "Fritz the Glassblower";
const FRITZ_GLASS_PRICE = 20;
/** Sir Gerry's notes are given once; after that his own variant says he is in no condition to talk. */
const KNIGHT_NOTES_ATTRIBUTE = "dialogue-handouts:knights-notes-given";
const SIR_GERRY_NPC = 5929;
const SIR_GERRY_AFTER = "standard-dialogue-trying-to-talk-to-the-knight-after-receiving-his-notes";

const has = (key) => (player) => player.getInventory().contains(ids()[key]);
const wears = (...keys) => (player) => keys.some((key) => player.getEquipment().contains(ids()[key]));
const coinsAtLeast = (n) => (player) => coins(player) >= n;
const coinsBelow = (n) => (player) => coins(player) < n;
const hasQuest = (player, name) => questNamed(name)?.isComplete(player) === true;
/** Carried, worn or banked; a bank placeholder is not the item. */
const owns = (player, ...keys) => core().Bank.owns(player, keys.map((key) => ids()[key]));
const needsRatPitsManual = (p) => !has(RAT_PITS_MANUAL)(p) && !fullBag(p);
/** An airtight pot, or the pot and lid it is made of (Malignius's bone seeds). */
const lidded = (p) => has("AIRTIGHT_POT")(p) || (has("POT")(p) && has("POT_LID")(p));
/** Whether the player wears an item of the god's (Lobby.HallowedSepulchre.js answers for Guthix). */
function wearsGod(player, god) {
  const query = { player, god, count: 0 };
  pluginApi.emitCustomEvent("godwars:god-items", query);
  return query.count > 0;
}
/** The spell also needs the hard Fremennik diary (Wiki: Tan Leather; Lunar.CraftingSpells.js refuses the cast without it). */
function castsTanLeather(player) {
  const diary = { player, diary: "fremennik", tier: "hard", complete: false };
  pluginApi.emitCustomEvent("diary:is-complete", diary);
  return diary.complete === true && player.getSpellbook() === core().MagicSpellbook.LUNAR
    && player.getSkillManager().getCurrentLevel(core().Skill.MAGIC) >= TAN_LEATHER_LEVEL;
}
/** Whole or decayed. */
const ownsColossalPouch = (player) => owns(player, "COLOSSAL_POUCH", "COLOSSAL_POUCH_3");
const spikeAndCoins = (key, price) => (player) => has(key)(player) && coins(player) >= price;
const hunterKitTaken = (player) => player.getAttribute(HUNTER_KIT_ATTRIBUTE) === true;

const wounded = (p) => p.getSkillManager().getCurrentLevel(core().Skill.HITPOINTS) < p.getSkillManager().getMaxLevel(core().Skill.HITPOINTS);
const fullBag = (p) => p.getInventory().getFreeSlots() === 0;
const count = (key) => (p) => p.getInventory().getAmount(ids()[key]);
/** No room for the item once paying its price has freed what it can. */
const noRoomFor = (key, price) => (p) => !hasRoom(p, ids()[key], price);
const roomFor = (key, price) => (p) => hasRoom(p, ids()[key], price);
/** Coins at least the price and room for the item. */
const canBuy = (key, price) => (p) => coins(p) >= price && hasRoom(p, ids()[key], price);

/** Three slots for his three dishes, one of them the coins' if he takes them all. */
const hasKamenRoom = (p) => p.getInventory().getFreeSlots() + (coins(p) === 75 ? 1 : 0) >= 3;

/** Zaff's talk for someone carrying Bryophyta's essence; its "Talk about something else." is his ordinary menu. */
const ZAFF_ESSENCE = "standard-dialogue-with-bryophyta-s-essence-in-inventory";
const WHAT_LIES_BELOW_SEE_ZAFF = 80; // STAGE_SEE_ZAFF in WhatLiesBelow.Quest.js
function zaffVariant({ player, npcId }) {
  if (npcId !== core().NpcIdentifiers.ZAFF || !player || !has("BRYOPHYTAS_ESSENCE")(player)) return null;
  // What Lies Below has its own talks with him, from the one Rat Burgiss sends the player for.
  const quest = questNamed("What Lies Below");
  return quest?.getStage(player) >= WHAT_LIES_BELOW_SEE_ZAFF && !quest.isComplete(player) ? null : ZAFF_ESSENCE;
}
/** "Talk about something else.": his ordinary talk, which the page's "same as above" stands for. */
function zaffSomethingElse(choice) {
  if (pageOf(choice) !== "Zaff" || choice.option !== "Talk about something else.") return;
  const world = core().WorldDefinition.isMembersWorld() === false ? "free-to-play" : "members";
  choice.steps = loadTranscripts(pluginApi)?.Zaff?.variants?.[`standard-dialogue-${world}-worlds`];
}
const anyVarrockDiary = (player) => ["easy", "medium", "hard", "elite"].some((tier) => {
  const request = { player, diary: "varrock", tier, complete: false };
  pluginApi.emitCustomEvent("diary:is-complete", request);
  return request.complete === true;
});

const GUNNHILD_POOR = "Oh, I'm sorry, I don't have enough money.";

/** Chathead animations: chatquiz1, chathap1, chatcon1, chatneu1, chatshifty1, chatsad1 and chatsad2. */
const CHAT_HEAD = Object.freeze({ QUIZ_1: 554, HAPPY_1: 567, CONFUSED_1: 575, NEUTRAL_1: 588, SHIFTY_1: 592, SAD_1: 610, SAD_2: 611 });

/**
 * Keldagrim mines: more dwarven helmets at 60,000 coins each. The Wiki marks the sale itself as missing; it follows
 * rsprox 3243 (rev 233, world 367, ticks 1982-2182): the player's line, the menu, then coins, helmets and his thanks at once.
 */
const RUPERT = "Rupert the Beard";
const RUPERT_PRICE = 60000;
const RUPERT_MENU_STEP = "rupert:how-many";
const RUPERT_SALE = [
  { player: "Okay, that sounds fair.", expression: CHAT_HEAD.HAPPY_1 },
  { type: "action", id: RUPERT_MENU_STEP },
  { npc: "There you are! I hope my helmets serve you well enough, old cabbage.", expression: CHAT_HEAD.SAD_2 },
  { player: "Thanks, Rupert!", expression: CHAT_HEAD.HAPPY_1 },
];

/**
 * Draynor: "You mad old witch" costs 5 coins (21-100 carried), 20 (101+) or a pot of flour, gone as she first answers:
 * rsprox 232/03198 (world 367): "Oh, you like to call a witch names do you?" and the 20 coins at 1754, the box at 1759.
 */
const AGGIE = {
  conditions: {
    "2FpbvQ": (p) => coins(p) >= 21 && coins(p) <= 100,
    "b-i7IK": coinsAtLeast(101),
    N62aqF: has("POT_OF_FLOUR"),
  },
  chosen: {
    "2FpbvQ": { take: [["COINS", 5]] },
    "b-i7IK": { take: [["COINS", 20]] },
    N62aqF: { take: [["POT_OF_FLOUR", 1]] },
  },
  steps: {},
};

/** A page that sells one food for 10 coins as its "has enough money" branch starts. */
const tenCoinFood = (key, enough, poor) => ({
  conditions: { [enough]: coinsAtLeast(10), [poor]: coinsBelow(10) },
  chosen: { [enough]: { pay: 10, give: [[key, 1]] } },
  steps: {},
});

const GOLRIE_STEPS = {
  "Vxh-OJ": { give: [["CADARN_LINEAGE", 1]], box: ["CADARN_LINEAGE"] },
  "8I7WUW": { give: [["GLARIALS_PEBBLE", 1]], box: ["GLARIALS_PEBBLE"] },
};

/**
 * Single-NPC hand-outs: page -> { conditions: step id -> answer(player), steps: step id -> what it does,
 * chosen: condition's step id -> what it does as its branch starts, with the branch's first line }.
 * A step `take`s and `give`s [ItemIdentifiers key, amount] pairs; `pay` is the coins it costs (nothing
 * happens without them) and `set` an attribute it records. A refused step (no coins or no room) ends the
 * conversation, so its thanks never play; `continueIfRefused` keeps a tail that is not about the item.
 * `box` draws a message step as an item box with these items ([one] or [left, right]). `offer` is the page's own
 * gate on a menu entry the dump lists without a condition: its text -> whether this player gets it.
 * `drops` gives with a full pack too, at the player's feet.
 * `chat` is each line's recorded chathead animation.
 * `poor` is the player's own line when they can't `pay`, and `says` the box an action step shows (with `box`).
 */
const SCRIPTED = new Map([
  ["Aggie", AGGIE],
  // These quests have their own copy of her talk, with the same steps.
  ["Land of the Goblins", AGGIE],
  ["Prince Ali Rescue", AGGIE],
  // Al Kharid: silk at 3 coins, or 2 after haggling. Paid on the "You buy some silk" box, not the later
  // receive step: rsprox 232/03169 (world 367): 2 gp, box and silk both at 4040; 3 gp, box 3945, coins and silk 3947.
  ["Silk trader", {
    conditions: { f8mJhp: coinsAtLeast(2), "13HCow": coinsBelow(2), pMw6wc: coinsAtLeast(3), "4lSDFL": coinsBelow(3) },
    steps: { eEkQ65: { pay: 2, give: [["SILK", 1]] }, GZnaVK: { pay: 3, give: [["SILK", 1]] } },
  }],
  // Morytania legs 2 and up stand in for the amulet his page names (Wiki: Ghostspeak amulet).
  ["Scout (Ghorrock Dungeon)", { conditions: { i6bAsw: understandsGhosts, "k-Sa4y": (p) => !understandsGhosts(p) }, steps: {} }],
  // Ver Sinhaza: after Sins of the Father too, both of his "After completing" answers about Drakan hold, and the later one is meant.
  ["Garth (Theatre of Blood)", {
    conditions: { FVFx7q: (p) => hasQuest(p, "A Taste of Hope") && !hasQuest(p, "Sins of the Father") },
    steps: {},
  }],
  // Hosidius: a spare tinderbox for anyone without one.
  ["Smoggy", {
    conditions: { oPQRWJ: has("TINDERBOX"), pARrXm: (p) => p.getInventory().getFreeSlots() === 0, AlGHpw: (p) => !has("TINDERBOX")(p) },
    steps: { "0H6WY_": { give: [["TINDERBOX", 1]] } },
  }],
  // Miscellania: mixed flowers for 15 coins, before and after Throne of Miscellania (that quest's
  // plugin plays her "Your Royal Highness" variant once it is complete).
  ["Flower Girl", {
    conditions: { rBbG5u: coinsBelow(15), Erp96M: coinsAtLeast(15), aH3NJK: coinsBelow(15), cbWfzH: coinsAtLeast(15) },
    steps: { "3BZDDw": { pay: 15, give: [["MIXED_FLOWERS", 1]] }, U8t13z: { pay: 15, give: [["MIXED_FLOWERS", 1]] } },
  }],
  // Entrana: the old bucket from his glassmaking talk, once. His later transcript (buying molten
  // glass) is not built, so he keeps his first one.
  // The rest of his talk explains glassmaking, so a refused bucket does not cut it short.
  [FRITZ, {
    // His subsequent talk (buying molten glass at 20 a piece, and the bucket
    // reminder) answers by what the player is carrying.
    conditions: {
      q_7clY: has("MOLTEN_GLASS"),
      "lxEvc-": (p) => !has("MOLTEN_GLASS")(p),
      CDlPy6: has("BUCKET"),
      "sicHA-": (p) => !has("BUCKET")(p),
    },
    steps: { "sC8-cm": { give: [["BUCKET", 1]], set: FRITZ_EXPLAINED_ATTRIBUTE, once: true, continueIfRefused: true } },
  }],
  // One free Hunter kit, from either hunting expert.
  ["Hunting expert", {
    conditions: { MlYQUf: (p) => !hunterKitTaken(p), "3R_LQX": hunterKitTaken },
    steps: { "CWHR-2": { give: [["HUNTER_KIT", 1]], set: HUNTER_KIT_ATTRIBUTE } },
  }],
  ["Hunting expert (Rellekka Hunter area)", {
    conditions: { wGdCQE: (p) => !hunterKitTaken(p), O57vBG: hunterKitTaken },
    steps: { oSFo_b: { give: [["HUNTER_KIT", 1]], set: HUNTER_KIT_ATTRIBUTE } },
  }],
  // Al Kharid: another Keris or partisan. He takes Osman's place after Beneath Cursed Sands (Wiki: Selim), so the
  // option is there only once it is done (`offer`). Coins and item change hands as the item box opens (rsprox
  // 232/03170 ticks 5118 and 5280, a character with the quest done).
  ["Selim", {
    offer: { "Could you sell me another Keris?": (p) => hasQuest(p, "Beneath Cursed Sands") },
    conditions: { ZH7QVC: coinsBelow(20000), "1f3Siz": coinsAtLeast(20000), D3sMpc: coinsBelow(60000), "-dvb1Z": coinsAtLeast(60000) },
    steps: {
      "-nvHfO": { pay: 20000, give: [["KERIS", 1]], box: ["KERIS"] },
      DIC4H2: { pay: 60000, give: [["KERIS_PARTISAN", 1]], box: ["KERIS_PARTISAN"] },
    },
    // rsprox.net recording 3170 (revision 232, a normal world), ticks 4465-5279: the same at every visit.
    chat: {
      "Do you need something?": CHAT_HEAD.QUIZ_1,
      "I'm good, thanks.": CHAT_HEAD.NEUTRAL_1,
      "Could you sell me another Keris?": CHAT_HEAD.QUIZ_1,
      "Would you like a dagger or a partisan?": CHAT_HEAD.QUIZ_1,
      "Actually, I'm good.": CHAT_HEAD.NEUTRAL_1,
      "A dagger.": CHAT_HEAD.QUIZ_1,
      "A partisan.": CHAT_HEAD.QUIZ_1,
      "That will be 20,000 coins.": CHAT_HEAD.SHIFTY_1,
      "That will be 60,000 coins.": CHAT_HEAD.SHIFTY_1,
      "That's too much.": CHAT_HEAD.SAD_1,
      "Well you know where I am if you reconsider.": CHAT_HEAD.SHIFTY_1,
      "I'll take one.": CHAT_HEAD.NEUTRAL_1,
      "Actually, I don't seem to have enough money on me.": CHAT_HEAD.CONFUSED_1,
    },
  }],
  // Yanille: 12 bolts for a spike and a fee (Wiki: Leon, Kebbit bolts).
  ["Leon", {
    conditions: {
      x25rrX: spikeAndCoins("KEBBIT_SPIKE", 20), mJ9qsA: (p) => !spikeAndCoins("KEBBIT_SPIKE", 20)(p),
      nKBgcA: spikeAndCoins("LONG_KEBBIT_SPIKE", 40), n0Nc3u: (p) => !spikeAndCoins("LONG_KEBBIT_SPIKE", 40)(p),
    },
    steps: {
      Q1AnJe: { take: [["KEBBIT_SPIKE", 1]], pay: 20, give: [["KEBBIT_BOLTS", 12]], box: ["KEBBIT_BOLTS"] },
      RMT2EV: { take: [["LONG_KEBBIT_SPIKE", 1]], pay: 40, give: [["LONG_KEBBIT_BOLTS", 12]], box: ["LONG_KEBBIT_BOLTS"] },
      dE6iVz: { box: ["KEBBIT_SPIKE", "COINS"] },
      or3kMj: { box: ["LONG_KEBBIT_SPIKE", "COINS"] },
    },
  }],
  // Port Sarim, after Swan Song, to anyone not carrying one (rsprox 233/00466 tick 360).
  ["Malignius Mortifer", {
    conditions: {
      eDFsOt: (p) => !has("BROWN_APRON")(p) && hasQuest(p, "Swan Song"),
      "WY1P-s": (p) => hasQuest(p, "Swan Song"),
      dcsM6Y: (p) => !lidded(p), bSe5rk: lidded,
      vru3nc: (p) => !["guthix", "saradomin", "zamorak"].some((god) => wearsGod(p, god)),
      UWJGm6: (p) => wearsGod(p, "guthix"), jryy0n: (p) => wearsGod(p, "saradomin"), MUfg6T: (p) => wearsGod(p, "zamorak"),
    },
    steps: {
      cimSOb: { give: [["BROWN_APRON", 1]] },
      "7zebjo": {}, // the seeds came with his line
    },
    // The seeds come and the pot goes as his line opens (rsprox 233/00466 ticks 2515, 3535 and 4332).
    lines: {
      "Yes, yes, have fun with them!": {
        take: (p) => (has("AIRTIGHT_POT")(p) ? [["AIRTIGHT_POT", 1]] : [["POT", 1], ["POT_LID", 1]]), give: [["BONE_SEEDS", 1]],
      },
    },
  }],
  // Gwenith's prophecy follows the god whose gear is worn.
  ["Marwolaeth Dawnsio", {
    conditions: {
      "8KIX1k": (p) => wearsGod(p, "saradomin"), "4-dHug": (p) => wearsGod(p, "zamorak"),
      tL5EQ1: (p) => !wearsGod(p, "saradomin") && !wearsGod(p, "zamorak"),
    },
    steps: {},
  }],
  // The ratcatchers' book about the pits, to whoever carries none. Ours: a full pack is not offered it, and goes on to
  // the questions (not recorded).
  ["Jimmy Dazzler", { conditions: { QiZF2E: needsRatPitsManual }, steps: { QbMtVs: RAT_PITS_HANDOUT } }],
  ["Smokin' Joe", { conditions: { nIZexF: needsRatPitsManual }, steps: { cN_OTi: RAT_PITS_HANDOUT } }],
  ["Hooknosed Jack", { conditions: { jGEgnd: needsRatPitsManual }, steps: { bLIoXo: RAT_PITS_HANDOUT } }],
  // Rimmington: a sieve for making imp repellent. It comes as the player continues past the last line (rsprox 233/00468
  // ticks 4555 to 4559).
  ["Chemist", {
    conditions: { OFCmPS: (p) => has("IMP_REPELLENT")(p) && has("BUTTERFLY_JAR")(p), "gt-MU-": (p) => owns(p, "SIEVE") },
    steps: {},
    lines: { "Fair enough.": { after: true, give: [["SIEVE", 1]] } },
  }],
  // Forthos Dungeon's tanner, lost his trade to Tan Leather.
  ["Eodan", { conditions: { k0R9ns: castsTanLeather, OcWIjE: (p) => !castsTanLeather(p) }, steps: {} }],
  // Varrock: the hat of A Tail of Two Cats, once it is lost; nobody owns both (Wiki: Doctor's hat). The hat
  // arrives as its item box opens (rsprox 232/03219 tick 5291).
  ["Apothecary", {
    conditions: { l2g7zf: (p) => hasQuest(p, "A Tail of Two Cats") && !owns(p, "DOCTORS_HAT", "NURSE_HAT") },
    steps: {
      eI2tqU: { give: [["NURSE_HAT", 1]] },
      "02CkCw": { box: ["NURSE_HAT"] },
      UW5iDU: { give: [["DOCTORS_HAT", 1]] },
      Xgot9z: { box: ["DOCTORS_HAT"] },
    },
  }],
  // The Pandemonium: a lost captain's log, with its item box (rsprox 229/00672 tick 879).
  ["Junior Jim", {
    conditions: { "sG-kBP": (p) => !owns(p, "CAPTAINS_LOG_2"), "87eQY_": (p) => owns(p, "CAPTAINS_LOG_2") },
    steps: {
      "59uVyL": { give: [["CAPTAINS_LOG_2", 1]], box: ["CAPTAINS_LOG_2"] },
      kqqzfi: { give: [["CAPTAINS_LOG_2", 1]], box: ["CAPTAINS_LOG_2"] },
    },
  }],
  // Varrock: the coin goes as he thanks for it (rsprox 232/03216 tick 2632).
  ["Tramp", {
    conditions: { "eC-QW0": coinsAtLeast(1), oNd1jQ: coinsBelow(1) },
    steps: { YcvhmA: { pay: 1 } },
  }],
  // Miscellania: 15 coins each; the line without them is rsprox 227/910365 tick 2302, a sale 227/910438 tick 651.
  ["Gardener Gunnhild", {
    conditions: {},
    steps: {
      "PQ6-FG": { pay: 15, give: [["RAKE", 1]], poor: GUNNHILD_POOR },
      r7VTts: { pay: 15, give: [["IRON_SICKLE", 1]], poor: GUNNHILD_POOR },
    },
  }],
  // Slepe: an old piece of parchment. Before Sins of the Father his talk asks whether the player has it; after the
  // start the page hands it over without asking (Wiki: Transcript:Hameln the Jester, whose box pictures the scroll).
  ["Hameln the Jester", {
    conditions: { LqJ06a: (p) => !owns(p, "BURIED_ALIVE"), mIXC5M: (p) => owns(p, "BURIED_ALIVE") },
    steps: {
      "1BHTx8": { give: [["BURIED_ALIVE", 1]], box: ["BURIED_ALIVE"] },
      MWkNHo: { give: [["BURIED_ALIVE", 1]], box: ["BURIED_ALIVE"] },
    },
  }],
  // The coal trucks: free, as many as asked for (Wiki: Stankers, Poison chalice).
  ["Stankers", { conditions: {}, steps: { "DaUoz-": { give: [["POISON_CHALICE", 1]] } } }],
  // Barrows: one of his talks (Wiki: Crumbling tome, 1/4). The box is the one he gives the same book with in
  // His Faithful Servants (rsprox 242/930019, 227/910449 tick 24234).
  ["Strange Old Man", {
    conditions: {},
    steps: { gzPl7a: { give: [["CRUMBLING_TOME", 1]], box: ["CRUMBLING_TOME"], says: "The Strange Old Man gives you a book." } },
  }],
  // Sales and hand-ins whose transcripts say what changes hands. The sale happens on the step that names it.
  // Yanille's Warrens: 2 coins (his own line), the beer on the "You buy a pint of beer!" message.
  ["Bartender (The Warrens)", {
    conditions: { H_88Ey: coinsBelow(2), t6ONg4: noRoomFor("BEER", 2) },
    steps: { vNZM2R: { pay: 2, give: [["BEER", 1]] } },
  }],
  // Rusty Anchor Inn: the transcript marks the sale "unavailable" right before its beer receive step, so the beer is
  // sold on that marker (its id) and the branch carries on to the receive step, which nothing handles. The barcrawl's
  // "8 coins" conditions stay unanswered.
  ["Bartender (Rusty Anchor Inn)", {
    conditions: { fpjt2q: coinsBelow(2), "6DwCep": coinsAtLeast(2) },
    steps: { "9MxdGC": { pay: 2, give: [["BEER", 1]] } },
  }],
  // Blue Moon Inn cook: a cabbage for 1 coin.
  ["Cook (Blue Moon Inn)", {
    conditions: { YySqxF: coinsBelow(1), "1Q53KI": noRoomFor("CABBAGE", 1) },
    steps: { a5ku52: { pay: 1, give: [["CABBAGE", 1]] } },
  }],
  // Blurberry Bar: lemon, orange or cocktail shaker, 20 coins each; a full bag is refused before the price is checked.
  ["Barman (Blurberry Bar)", {
    conditions: {
      u48UVD: noRoomFor("LEMON", 20), Uz0Sc0: roomFor("LEMON", 20), rp2AQr: coinsBelow(20), "fv--AN": coinsAtLeast(20),
      xX9GTZ: noRoomFor("ORANGE", 20), XK_ZV1: roomFor("ORANGE", 20), f0xnJ3: coinsBelow(20), gFtoNQ: coinsAtLeast(20),
      cvtETf: noRoomFor("COCKTAIL_SHAKER", 20), fdGodU: roomFor("COCKTAIL_SHAKER", 20), zXYkP3: coinsBelow(20), "-2xb77": coinsAtLeast(20),
    },
    steps: {
      "1PXK4k": { pay: 20, give: [["LEMON", 1]] },
      IPon6d: { pay: 20, give: [["ORANGE", 1]] },
      dv2sus: { pay: 20, give: [["COCKTAIL_SHAKER", 1]] },
    },
  }],
  // Canifis: Moonlight mead for 5 coins.
  ["Roavar", {
    conditions: { iriTQ3: coinsBelow(5), TuPrCF: coinsAtLeast(5) },
    steps: { NOxZw7: { pay: 5, give: [["MOONLIGHT_MEAD", 1]] } },
  }],
  // Dorgesh-Kaan's other food sellers, 10 coins each: the pages write the sale only as "There you go."
  // Coins and food change with that line (rsprox 232/03189 tick 178 Durgok, 03192 tick 1771 Gundik, 03193 ticks 1035 Zenkog,
  // 1347 Turgok and 1596 Markog).
  ["Durgok", tenCoinFood("FROGBURGER", "IQDdv-", "lENjYd")],
  ["Gundik", tenCoinFood("BAT_SHISH", "AUhff2", "rB1UVK")],
  ["Markog", tenCoinFood("FROGSPAWN_GUMBO", "HjqUQE", "FFSTvN")],
  ["Turgok", tenCoinFood("GREEN_GLOOP_SOUP", "cYMWFo", "JZzZ-V")],
  ["Zenkog", tenCoinFood("FINGERS", "9hVFrY", "opDPNT")],
  // The Lady of the Waves' ticket for 25 coins, which Captain Shanks takes (LadyOfTheWaves.plugin.js); both change
  // with her line (rsprox 242/1002282 tick 5997).
  ["Seravel", {
    conditions: { fY6dec: coinsBelow(25), zrWjOA: coinsAtLeast(25), "5DV2Fy": coinsBelow(25), WGfa75: coinsAtLeast(25) },
    chosen: { zrWjOA: { pay: 25, give: [["SHIP_TICKET", 1]] }, WGfa75: { pay: 25, give: [["SHIP_TICKET", 1]] } },
    steps: {},
  }],
  // Coated frogs' legs for 10 coins; each refusal has its own branch.
  ["Tindar", {
    conditions: {
      LLUjwD: coinsBelow(10), M_x9yg: (p) => coins(p) >= 10 && !hasRoom(p, ids().COATED_FROGS_LEGS, 10), "9onJZf": canBuy("COATED_FROGS_LEGS", 10),
    },
    steps: { aP3D4k: { pay: 10, give: [["COATED_FROGS_LEGS", 1]] } },
  }],
  // Dyes: the materials and 25 coins. Each recipe's refusals come in the transcript's order: materials, then coins.
  ["Ali the dyer", {
    conditions: {
      SOGXrI: (p) => count("REDBERRIES")(p) < 3, rEAMPj: coinsBelow(25), "oK8JI-": (p) => count("REDBERRIES")(p) >= 3 && coins(p) >= 25,
      tvSh4d: (p) => count("ONION")(p) < 2, rZVXqr: coinsBelow(25), "xQOz-g": (p) => count("ONION")(p) >= 2 && coins(p) >= 25,
      QnWIa2: (p) => count("WOAD_LEAF")(p) < 2, fMLc3X: coinsBelow(25), "7tZTqp": (p) => count("WOAD_LEAF")(p) >= 2 && coins(p) >= 25,
    },
    steps: {
      "4Lev7y": { take: [["REDBERRIES", 3]], pay: 25, give: [["RED_DYE", 1]] },
      v4VRtn: { take: [["ONION", 2]], pay: 25, give: [["YELLOW_DYE", 1]] },
      suEMyS: { take: [["WOAD_LEAF", 2]], pay: 25, give: [["BLUE_DYE", 1]] },
    },
  }],
  // The yin yang amulet for 100 coins; coins and amulet change as its item box opens (rsprox 240/911357 tick 128).
  ["Makeover Mage", {
    conditions: { "6lki0i": coinsBelow(100), ezWCks: noRoomFor("YIN_YANG_AMULET", 100), CfWavq: canBuy("YIN_YANG_AMULET", 100) },
    steps: { XHjd3R: { pay: 100, give: [["YIN_YANG_AMULET", 1]], box: ["YIN_YANG_AMULET"] } },
  }],
  // Abyss: another Abyssal book or small pouch, free. The Wiki gives a replacement "if lost", so each is offered only to
  // someone without one (carried, worn or banked). A Colossal pouch's owner is offered the pouch and refused it (rsprox
  // 1840 tick 9778 has the option in the menu).
  ["Dark Mage (Abyss)", {
    whileTalking: true,
    offer: {
      "Can I have another Abyssal book?": (p) => !owns(p, "ABYSSAL_BOOK"),
      "Can I have a new essence pouch?": (p) => ownsColossalPouch(p) || !owns(p, "SMALL_POUCH"),
    },
    conditions: {
      jN6foC: fullBag, "1YGw3u": (p) => !fullBag(p),
      // No room comes first, a Colossal pouch in it or not (rsprox 1850 tick 734).
      "hYNoY-": (p) => ownsColossalPouch(p) && !fullBag(p), eYvhQV: fullBag, n0byFG: (p) => !ownsColossalPouch(p) && !fullBag(p),
    },
    steps: { lEu8nw: { give: [["ABYSSAL_BOOK", 1]] }, jCkMif: { give: [["SMALL_POUCH", 1]] } },
  }],
  // Great Kourend salt mine: a free spare spade to anyone without one.
  ["Konoo", {
    conditions: { BEn7WS: (p) => !has("SPADE")(p), y6p_N_: fullBag, WuzD98: (p) => !fullBag(p), tGXDeR: has("SPADE") },
    steps: { "3rNw0S": { give: [["SPADE", 1]] } },
  }],
  // Fossil Island: the lost note book, offered only to someone with none (carried, worn or banked).
  ["Shop keeper (Fossil Island)", {
    offer: { "I've lost my notebook.": (p) => !owns(p, "FOSSIL_ISLAND_NOTE_BOOK") },
    conditions: { HSK_HJ: fullBag, "-8goby": (p) => !fullBag(p) },
    steps: { s1ZaI4: { give: [["FOSSIL_ISLAND_NOTE_BOOK", 1]] } },
  }],
  // The knight in the snow hands over his notes once (rsprox 234/03279: Knight's notes 11842 as the box opens); a
  // second talk plays his "almost comatose" variant. The Wiki has no way to get lost notes back (Sir Gerry, Knight's
  // notes), and Sir Tiffy's delivery gives no reward, so nobody is held up by it.
  ["Knight (Sir Gerry)", {
    conditions: { P5ToAz: (p) => !hasQuest(p, "Recruitment Drive"), Uzyr_O: (p) => hasQuest(p, "Recruitment Drive") },
    steps: {
      LcyhqX: { give: [["KNIGHTS_NOTES", 1]], box: ["KNIGHTS_NOTES"], set: KNIGHT_NOTES_ATTRIBUTE, once: true },
      fPeKct: { give: [["KNIGHTS_NOTES", 1]], box: ["KNIGHTS_NOTES"], set: KNIGHT_NOTES_ATTRIBUTE, once: true },
    },
  }],
  // Varlamore healers: the heal itself is in HEALS; these answer whether the player needs one.
  ["Nelta of Ralos", { conditions: { lniHXm: (p) => !wounded(p), RmoVG_: wounded }, steps: {} }],
  ["Cuali, Teoki of Ralos", { conditions: { MnuUX_: (p) => !wounded(p), MyLYoV: wounded }, steps: {} }],
  // Ape Atoll: his shop stocks the dragon scimitar only after Monkey Madness I (Wiki: Daga), so he is asked for one then.
  ["Daga", {
    offer: { "Do you have any Dragon Scimitars in stock?": (p) => hasQuest(p, "Monkey Madness I") },
    conditions: { txjf6x: coinsAtLeast(100000), q_qAFn: coinsBelow(100000) },
    steps: { US69Fa: { pay: 100000, give: [["DRAGON_SCIMITAR", 1]], box: ["DRAGON_SCIMITAR"] } },
  }],
  // Ranging Guild: a free flyer to anyone not carrying one.
  ["Shield master", {
    conditions: {
      "-OTN5n": (p) => !has("LEATHER_SHIELDS_FLYER")(p), "3k-4ps": has("LEATHER_SHIELDS_FLYER"),
      OtW__U: (p) => !has("LEATHER_SHIELDS_FLYER")(p), c3ZrCp: has("LEATHER_SHIELDS_FLYER"),
    },
    steps: { "Y-3FaM": { give: [["LEATHER_SHIELDS_FLYER", 1]] }, oP15qO: { give: [["LEATHER_SHIELDS_FLYER", 1]] } },
  }],
  // Karamja: a cup of tea for anyone in the right boots or hat (Wiki: Shipyard Worker).
  ["Shipyard Worker (Shipyard)", {
    conditions: {
      EDNaWZ: (p) => !wears("BUILDERS_BOOTS", "CARPENTERS_BOOTS")(p), rc4KdU: wears("BUILDERS_BOOTS", "CARPENTERS_BOOTS"),
      "9lHYJ-": (p) => !wears("HARD_HAT", "CARPENTERS_HELMET")(p), "FN2l-O": wears("HARD_HAT", "CARPENTERS_HELMET"),
    },
    steps: { "v-518e": { give: [["CUP_OF_TEA_2", 1]], box: ["CUP_OF_TEA_2"] } },
  }],
  // Mage Training Arena: the Arena book for 200 coins, to anyone without one.
  ["Rewards Guardian (Mage Training Arena)", {
    conditions: {
      YgHXTV: (p) => !owns(p, "ARENA_BOOK"), Dne0F9: (p) => owns(p, "ARENA_BOOK"),
      uSLowD: coinsAtLeast(200), "hz7-n1": coinsBelow(200),
    },
    steps: { amGo1s: { pay: 200, give: [["ARENA_BOOK", 1]] } },
  }],
  // Barbarian Assault: a free Queen help book.
  ["Commander Connad", {
    conditions: { lEimS0: has("QUEEN_HELP_BOOK"), KsLfU9: fullBag },
    steps: { hqvHYd: { give: [["QUEEN_HELP_BOOK", 1]] } },
  }],
  // Sophanem, after Beneath Cursed Sands: another circlet, uncharged, for 10,000 coins (Wiki: Circlet of water).
  ["High Priest (Sophanem)", {
    conditions: { g8laVG: coinsBelow(10000), "5VDa96": coinsAtLeast(10000) },
    steps: { "9AQhu0": { pay: 10000, give: [["CIRCLET_OF_WATER_UNCHARGED_", 1]], box: ["CIRCLET_OF_WATER_UNCHARGED_"] } },
  }],
  // Dorgesh-Kaan: a lost ancient mace for 1,000 coins (Wiki: Ancient mace). The coins, the mace and its item
  // box come together (rsprox 232/03193 tick 3506); Kamen's and Golrie's boxes below are the Wiki transcripts'.
  ["Tegdak", {
    conditions: {
      LSjn_H: coinsBelow(1000), faMGMY: (p) => coins(p) >= 1000 && noRoomFor("ANCIENT_MACE", 1000)(p), Jww6Lf: canBuy("ANCIENT_MACE", 1000),
    },
    steps: { jd6am5: { pay: 1000, give: [["ANCIENT_MACE", 1]], box: ["ANCIENT_MACE"] } },
  }],
  // Underground Pass: a meat pie, bread and stew for 75 coins (Wiki: Kamen). His quest pages are that quest's own.
  ["Kamen", {
    conditions: { R8vyq8: (p) => !hasKamenRoom(p), QQglA9: coinsBelow(75), sVUswe: (p) => hasKamenRoom(p) && coins(p) >= 75 },
    steps: { dpKhqe: { pay: 75, give: [["MEAT_PIE", 1], ["BREAD", 1], ["STEW", 1]], box: ["STEW", "MEAT_PIE"] } },
  }],
  // The book and the pebble, each to anyone not carrying it. During The Path of Glouphrie its own page offers both
  // (rsprox 1694 tick 2885, 2010391 tick 382), without the conditions of his page for after it.
  ["Golrie", {
    offer: {
      "Found anything interesting recently?": (p) => !has("CADARN_LINEAGE")(p),
      "I lost that pebble.": (p) => !has("GLARIALS_PEBBLE")(p),
    },
    conditions: {},
    steps: GOLRIE_STEPS,
  }],
  ["The Path of Glouphrie", { conditions: {}, steps: GOLRIE_STEPS }],
  // Draynor: a second rope for free after The Fremennik Isles (Wiki: Ned). Prince Ali Rescue sells the first.
  ["Ned", {
    conditions: { XCSVv3: (p) => !fullBag(p), PNswI5: (p) => !fullBag(p) },
    steps: { "337_6B": { give: [["ROPE", 1]] } },
  }],
  // Varrock: Bryophyta's staff, uncharged, for the essence and 50,000 coins (Wiki: Bryophyta's staff); no battlestaff.
  ["Zaff", {
    conditions: { RlSrwI: anyVarrockDiary, "6dobRs": (p) => hasQuest(p, "What Lies Below"), r5FRTX: coinsBelow(50000) },
    steps: {
      D6QBzn: { box: ["BRYOPHYTAS_ESSENCE"] },
      erQonm: {
        box: ["BRYOPHYTAS_ESSENCE", "COINS"],
        take: [["BRYOPHYTAS_ESSENCE", 1]], pay: 50000, give: [["BRYOPHYTAS_STAFF_UNCHARGED_", 1]],
        poor: "Oh, I don't have enough coins. I'll come back later.",
      },
      sRofB9: { box: ["BRYOPHYTAS_STAFF_UNCHARGED_"] },
    },
  }],
  // Auburnvale, after Vale Totems (Wiki: Sacraments of Ent Folk).
  ["Ranulph", {
    conditions: { qwaA3j: has("SACRAMENTS_OF_ENT_FOLK"), MdLtwG: (p) => !has("SACRAMENTS_OF_ENT_FOLK")(p) },
    steps: { dMUMGJ: { give: [["SACRAMENTS_OF_ENT_FOLK", 1]], box: ["SACRAMENTS_OF_ENT_FOLK"] } },
  }],
  // Weiss: the lost book (Wiki: Weiss fire notes).
  ["Snowflake", {
    conditions: { JkH1aG: (p) => !owns(p, "WEISS_FIRE_NOTES") },
    steps: { "8DGaPQ": { give: [["WEISS_FIRE_NOTES", 1]], box: ["WEISS_FIRE_NOTES"] } },
  }],
  // Miscellania: his book comes as he offers it, on the ground with a full pack (Wiki transcript). Over NPC Contact (no npc)
  // he hands out nothing, as Ghrim.ManagingMiscellania.js answers.
  ["Advisor Ghrim", {
    conditions: { "2bJa5p": (p, { npc }) => (npc === null ? null : !owns(p, "GHRIMS_BOOK")) },
    chosen: { "2bJa5p": { give: [["GHRIMS_BOOK", 1]], drops: true } },
    steps: {},
  }],
  // Soul Wars, after the demonstration (Wiki: Soul wars guide).
  ["Nomad", {
    conditions: { H9AjBg: has("SOUL_WARS_GUIDE"), vaY1V7: (p) => !has("SOUL_WARS_GUIDE")(p) },
    steps: { EI_HSP: { give: [["SOUL_WARS_GUIDE", 1]], box: ["SOUL_WARS_GUIDE"] } },
  }],
  // His stew is a Trailblazer Reloaded League option.
  ["Bast", { conditions: { "2TNYNd": () => false }, steps: {} }],
]);

/** Glasses each player handed over in this conversation, paid on the next "2 coins" step. */
const glassesTaken = new WeakMap();
/** Conversations (their `playing` record) whose last step sold something, for a pub's `afterSale`. */
const justSold = new WeakSet();

const pageOf = (event) => event.playing?.page;
const isDefaultVariant = (event) => !event.playing?.variant || /^standard/.test(event.playing.variant);
const coins = (player) => player.getInventory().getAmount(ids().COINS);
const glasses = (player) => player.getInventory().getAmount(ids().BEER_GLASS);

/** Whether the inventory can take the item, counting the slot freed by paying with every coin. */
function hasRoom(player, itemId, price = 0) {
  const inventory = player.getInventory();
  if (inventory.getFreeSlots() > 0) return true;
  if (price > 0 && coins(player) === price) return true;
  const definition = core().ItemDefinition?.forId?.(itemId);
  return inventory.contains(itemId) && (definition?.isStackable?.() ?? definition?.isNoted?.() ?? false);
}

function noRoom(player) {
  player.sendMessage("You don't have enough inventory space.");
}

function give(player, itemId, amount = 1) {
  // forceAdd drops it at the player's feet when the inventory is full, rather than losing it.
  player.getInventory().forceAdd(player, new (core().Item)(itemId, amount));
}

function answerCondition(event) {
  const { player } = event;
  const page = pageOf(event);
  if (!player || !page) return null;
  // Where healing is closed, the monk's own "On a PvP or Deadman world" branch ("Sorry, no.").
  if (page === "Monk" && /non-deadman world|or deadman world/i.test(event.text ?? "") && !healingAllowed(player)) {
    return !/non-deadman/i.test(event.text);
  }
  if (page === MUSEUM) {
    if (event.stepId === MUSEUM_HAS_REWARDS || event.stepId === MUSEUM_NO_REWARDS) {
      // The members Museum answers; a free world has no reward to give.
      const query = { player, has: false };
      pluginApi?.emitCustomEvent?.("museum:clerk-has-rewards", query);
      return query.has === (event.stepId === MUSEUM_HAS_REWARDS);
    }
    if (!MUSEUM_KUDOS.has(event.stepId)) return null;
    const [from, below] = MUSEUM_KUDOS.get(event.stepId);
    const query = { player, kudos: 0 };
    pluginApi.emitCustomEvent("museum:get-kudos", query);
    return query.kudos >= from && query.kudos < below;
  }
  const scripted = SCRIPTED.get(page)?.conditions[event.stepId];
  if (scripted) return scripted(player, event);
  const pub = PUBS.get(page);
  if (!pub || !(pub.anyVariant || isDefaultVariant(event))) return null;
  if (pub.afterSale?.includes(event.stepId) && event.playing && justSold.has(event.playing)) {
    justSold.delete(event.playing);
    return false;
  }
  if (pub.room && event.stepId === pub.room.has) return coins(player) >= pub.price && hasRoom(player, ids()[pub.room.item], pub.price);
  if (pub.room && event.stepId === pub.room.full) return !hasRoom(player, ids()[pub.room.item], pub.price);
  const text = String(event.text ?? "").trim().toLowerCase();
  if (pub.glasses) {
    if (text === "if the player does not have any empty beer glasses in their inventory:") return glasses(player) === 0;
    if (text === "if the player has one empty beer glass in their inventory:") return glasses(player) === 1;
    if (text === "if the player has two or more empty beer glasses in their inventory:") return glasses(player) >= 2;
  }
  if (text === "if the player's inventory is full:") return player.getInventory().getFreeSlots() === 0;
  const test = coinTest(text);
  return test ? test(coins(player)) : null;
}

/** Sells one drink: takes the price, gives the item. Without the coins or the room nothing changes. */
function sell(player, spec, price) {
  const [key, cost] = Array.isArray(spec) ? spec : [spec, price];
  const itemId = ids()[key];
  if (itemId == null) return false;
  if (coins(player) < cost) {
    player.sendMessage("You don't have enough coins.");
    return false;
  }
  if (!hasRoom(player, itemId, cost)) {
    noRoom(player);
    return false;
  }
  player.getInventory().deleteNumber(ids().COINS, cost);
  give(player, itemId);
  return true;
}

function onPubStep(event, pub) {
  const { player, step } = event;
  const text = String(event.text ?? step?.text ?? "").trim().toLowerCase();
  if (step?.type === "message") {
    if (event.kind !== "message") return;
    const spec = pub.messages?.[text];
    // A refused sale ends the talk: the transcript's thanks are for a drink the player did not get.
    if (spec && !sell(player, spec, pub.price)) event.handled = event.end = true;
    else if (spec && pub.box) event.box = { items: [ids()[spec]] };
    return;
  }
  if (pub.glasses && step?.type === "action" && !step.action) {
    if (text === "the empty beer glass is removed from the player's inventory.") {
      const taken = Math.min(1, glasses(player));
      if (taken) player.getInventory().deleteNumber(ids().BEER_GLASS, taken);
      glassesTaken.set(player, taken);
      event.handled = true;
    } else if (text === "all empty beer glasses are removed from the player's inventory.") {
      const taken = glasses(player);
      if (taken) player.getInventory().deleteNumber(ids().BEER_GLASS, taken);
      glassesTaken.set(player, taken);
      event.handled = true;
    }
    return;
  }
  if (step?.type !== "action" || step.action !== "receive") return;
  if (pub.glasses && (text === "2 coins" || text === "2 coins per empty beer glass")) {
    const taken = glassesTaken.get(player) ?? 0;
    glassesTaken.delete(player);
    if (taken) give(player, ids().COINS, 2 * taken);
    event.handled = true;
    return;
  }
  const spec = pub.drinks[text];
  if (!spec) return;
  event.handled = true;
  if (!sell(player, spec, pub.price)) { event.end = true; return; }
  if (event.playing) justSold.add(event.playing);
  const bought = pub.bought?.[Array.isArray(spec) ? spec[0] : spec];
  if (bought) player.getPacketSender().sendTypedMessage(core().ChatType.SPAM, bought);
}

/** "npc-healing:allowed" { player, allowed }: content that stops NPC healing (Deadman). Inert with no listener. */
function healingAllowed(player) {
  const request = { player, allowed: true };
  pluginApi.emitCustomEvent?.("npc-healing:allowed", request);
  return request.allowed;
}

/** `closable`: monks don't heal where healing is closed; Abbot Langley still does (Wiki: Abbot Langley). */
function heal(player, { flat, percent, closable }) {
  if (closable && !healingAllowed(player)) return;
  const skills = player.getSkillManager();
  const { Skill } = core();
  const max = skills.getMaxLevel(Skill.HITPOINTS);
  const current = skills.getCurrentLevel(Skill.HITPOINTS);
  const healed = Math.min(max, current + flat + Math.floor((max * percent) / 100));
  if (healed > current) skills.setCurrentLevel(Skill.HITPOINTS, healed, true);
}

/** Runs a scripted step; false when it is refused (no coins or no room) and nothing changed. */
function runScripted(player, { take = [], give: gives = [], pay = 0, set, once, drops }) {
  const inventory = player.getInventory();
  if (typeof take === "function") take = take(player);
  if (once && set && player.getAttribute(set) === true) return true;
  if (pay && coins(player) < pay) { player.sendMessage("You don't have enough coins."); return false; }
  // Taking an item (or every coin) frees its slot.
  const freed = take.some(([key, amount]) => inventory.getAmount(ids()[key]) <= amount);
  if (!drops && !freed && gives.some(([key]) => !hasRoom(player, ids()[key], pay))) { noRoom(player); return false; }
  if (pay) inventory.deleteNumber(ids().COINS, pay);
  for (const [key, amount] of take) inventory.deleteNumber(ids()[key], Math.min(amount, inventory.getAmount(ids()[key])));
  for (const [key, amount] of gives) give(player, ids()[key], amount);
  if (set) player.setAttribute(set, true);
  return true;
}

/**
 * The most helmets the player can take and pay for. The recorded menu stopped at the nine free slots, with coins for 15;
 * stopping at the coins too is ours.
 */
function mostHelmets(player) {
  const free = player.getInventory().getFreeSlots();
  // Paying with every coin frees their slot.
  const room = coins(player) === RUPERT_PRICE * (free + 1) ? free + 1 : free;
  return Math.min(room, Math.floor(coins(player) / RUPERT_PRICE));
}

/** Rupert's "how many" menu. The talk waits for the answer, and goes on to his closing lines once the helmets are sold. */
function askHowManyHelmets(event) {
  const { player } = event;
  const most = mostHelmets(player);
  event.handled = true;
  if (most < 1) {
    if (coins(player) < RUPERT_PRICE) player.sendMessage("You don't have enough coins.");
    else noRoom(player);
    event.end = true;
    return;
  }
  const helmet = ids().DWARVEN_HELMET;
  event.wait = (resume) => player.getPacketSender().sendCreationMenu(new (core().CreationMenu)("Dwarven helmet: 60,000 coins each", [helmet], {
    execute: (_item, chosen) => {
      const amount = Math.min(chosen, mostHelmets(player));
      if (amount < 1 || !stillTalking(player)) return player.getDialogueManager().reset();
      player.getInventory().deleteNumber(ids().COINS, RUPERT_PRICE * amount);
      give(player, helmet, amount);
      resume();
    },
  }, { mode: 20, maxAmount: most, lastAmount: 1 }));
}

/** Leaves out the menu entries this player isn't offered (`offer`). */
function onMenu(notice) {
  const { player, definition } = notice;
  const offer = (SCRIPTED.get(definition?.getName?.()) ?? SCRIPTED.get(OFFER_PAGES.get(notice.npcId)))?.offer;
  if (!player || !offer || !Array.isArray(notice.options)) return;
  notice.options = notice.options.filter(({ text }) => !Object.hasOwn(offer, text) || offer[text](player));
}

function onLine(event) {
  const chat = SCRIPTED.get(pageOf(event))?.chat, text = String(event.text ?? "");
  if (chat && Object.hasOwn(chat, text)) event.expression = chat[text];
  const handed = SCRIPTED.get(pageOf(event))?.lines?.[text];
  if (handed && event.player) event[handed.after ? "after" : "before"] = () => runScripted(event.player, handed);
  // Fritz quotes 20 gold a piece for every molten glass carried ("... [amount] gold pieces!").
  if (pageOf(event) === FRITZ && event.player && text.includes("[amount]")) {
    event.text = text.replace("[amount]", String(FRITZ_GLASS_PRICE * event.player.getInventory().getAmount(ids().MOLTEN_GLASS)));
  }
}

/** A condition's branch starts: its first line shows next. */
function onChosen(event) {
  const scripted = SCRIPTED.get(pageOf(event))?.chosen?.[event.stepId];
  // Refused (no room): the talk stops before "There you go."
  if (scripted && event.player && !runScripted(event.player, scripted)) event.end = true;
}

function onAction(event) {
  const { player, step } = event;
  const page = pageOf(event);
  if (!player || !step || !page) return;
  const pub = PUBS.get(page);
  if (pub) return onPubStep(event, pub);

  // Message steps are emitted twice (as an action, then as kind "message"); act once.
  if (step.type === "message" && event.kind !== "message") return;
  if (step.saysBox) { event.box = { items: step.saysBox.map((key) => ids()[key]) }; return; }
  // Fritz's sale: he takes every molten glass carried at 20 gold a piece (the
  // quote line above has already named the total).
  if (page === FRITZ && (step.id === "fng54P" || step.id === "cG1f5t")) {
    if (step.id === "fng54P") {
      const held = player.getInventory().getAmount(ids().MOLTEN_GLASS);
      if (held > 0) {
        player.getInventory().deleteNumber(ids().MOLTEN_GLASS, held);
        give(player, ids().COINS, FRITZ_GLASS_PRICE * held);
      }
    }
    if (step.type === "action") event.handled = true;
    return;
  }
  if (page === RUPERT) {
    if (step.id === "FiabQj") event.steps = RUPERT_SALE;
    else if (step.id === RUPERT_MENU_STEP) askHowManyHelmets(event);
    return;
  }
  const scripted = SCRIPTED.get(page)?.steps[step.id];
  if (scripted) {
    // `whileTalking`: nothing for a player who has died or been moved away since, or once the NPC is gone.
    if (SCRIPTED.get(page).whileTalking && !stillTalking(player, event.npc)) {
      event.handled = event.end = true;
      return;
    }
    if (scripted.poor && coins(player) < scripted.pay) {
      event.handled = true;
      event.steps = [{ player: scripted.poor }, { type: "end" }];
      return;
    }
    const done = runScripted(player, scripted);
    // "dialogue:sold" { player, npcId, seller }: an item paid for in a talk (Miscellania's approval listens).
    if (done && scripted.pay && scripted.give) pluginApi.emitCustomEvent?.("dialogue:sold", { player, npcId: event.npcId, seller: page });
    if (step.type === "action" || step.type === "unavailable") event.handled = true;
    // A refusal stops the talk before its thanks ("Thanks! I will put this to good use."); a refused
    // message step also skips its "gives you" line (handled), as the refusal message was sent.
    if (!done && !scripted.continueIfRefused) event.handled = event.end = true;
    else if (done && scripted.says) event.steps = [{ type: "message", id: step.id, text: scripted.says, saysBox: scripted.box }];
    else if (done && scripted.box && step.type === "message") event.box = { items: scripted.box.map((key) => ids()[key]) };
    return;
  }
  const healSpec = HEALS.get(page);
  if (healSpec && step.id === healSpec.stepId) {
    heal(player, healSpec);
    if (step.type === "action") event.handled = true;
    return;
  }
  if (page === MUSEUM && step.id === MUSEUM_MAP_STEP) {
    if (!player.getInventory().contains(ids().MUSEUM_MAP)) give(player, ids().MUSEUM_MAP);
    event.handled = true;
    return;
  }
  if (page === GNOME_WOMAN && step.id === GNOME_WORM_MESSAGE) {
    give(player, ids().KING_WORM);
    event.box = { items: [ids().KING_WORM] };
  }
}

module.exports = {
  name: "DialogueHandouts",
  description: "NPCs whose dialogue says they sell, give, take or heal (pubs, monks, traders, guides) actually do it.",
  coinTest,
  _test: { PUBS, HEALS, SCRIPTED, coinTest, answerCondition, onChosen, onAction, setApi: (api) => { pluginApi = api; } },
  register(api) {
    pluginApi = api;
    api.persistAttribute(HUNTER_KIT_ATTRIBUTE, false);
    api.persistAttribute(FRITZ_EXPLAINED_ATTRIBUTE, false);
    api.persistAttribute(KNIGHT_NOTES_ATTRIBUTE, false);
    api.onNpcDialogueVariant((event) => (event.npcId === SIR_GERRY_NPC && event.player?.getAttribute(KNIGHT_NOTES_ATTRIBUTE) === true ? SIR_GERRY_AFTER : null));
    api.onNpcDialogueVariant(zaffVariant);
    api.onNpcDialogueCondition(answerCondition);
    api.onCustomEvent("npc-dialogue:condition", onChosen);
    api.onCustomEvent("npc-dialogue:action", onAction);
    api.onCustomEvent("npc-dialogue:choice", zaffSomethingElse);
    api.onCustomEvent("npc-dialogue:line", onLine);
    api.onCustomEvent("npc-dialogue:menu", onMenu);
  },
};
