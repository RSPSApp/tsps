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
 *     he has only in a league.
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

const { questNamed } = require("../quests/QuestRuntime");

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
]);

const MUSEUM = "Information clerk";
const MUSEUM_HAS_REWARDS = "bU8ZZL";
const MUSEUM_NO_REWARDS = "XVrZwL";
/**
 * "Would I qualify, then?": the Kudos from which and below which each answer applies. The dig (Bone Voyage) asks for
 * 100, and the museum has 243 to give (Wiki: Bone Voyage, Kudos).
 */
const MUSEUM_KUDOS = new Map([["t2Ov3U", [0, 100]], ["eNO8YQ", [100, 243]], ["MMe-Sc", [243, Infinity]]]);
const MUSEUM_MAP_STEP = "SBlG_X";


const GNOME_WOMAN = "Gnome woman";
const GNOME_WORM_MESSAGE = "cWfr94";

const HUNTER_KIT_ATTRIBUTE = "dialogue-handouts:hunter-kit-received";
const FRITZ_EXPLAINED_ATTRIBUTE = "dialogue-handouts:fritz-explained";
const FRITZ = "Fritz the Glassblower";

const has = (key) => (player) => player.getInventory().contains(ids()[key]);
const coinsAtLeast = (n) => (player) => coins(player) >= n;
const coinsBelow = (n) => (player) => coins(player) < n;
const hasQuest = (player, name) => questNamed(name)?.isComplete(player) === true;
/** Carried, worn or banked. */
function owns(player, ...keys) {
  const held = (container) => keys.some((key) => container?.contains?.(ids()[key]));
  return held(player.getInventory()) || held(player.getEquipment()) || player.getBanks().some(held);
}
const spikeAndCoins = (key, price) => (player) => has(key)(player) && coins(player) >= price;
const hunterKitTaken = (player) => player.getAttribute(HUNTER_KIT_ATTRIBUTE) === true;

const GUNNHILD_POOR = "Oh, I'm sorry, I don't have enough money.";

/**
 * Single-NPC hand-outs: page -> { conditions: step id -> answer(player), steps: step id -> what it does }.
 * A step `take`s and `give`s [ItemIdentifiers key, amount] pairs; `pay` is the coins it costs (nothing
 * happens without them) and `set` an attribute it records. A refused step (no coins or no room) ends the
 * conversation, so its thanks never play; `continueIfRefused` keeps a tail that is not about the item.
 * `box` draws a message step as an item box with these items ([one] or [left, right]). `offer` is the page's own
 * gate on a menu entry the dump lists without a condition: its text -> whether this player gets it.
 * `poor` is the player's own line when they can't `pay`, and `says` the box an action step shows (with `box`).
 */
const SCRIPTED = new Map([
  // Draynor: "You mad old witch" costs 5 coins (21-100 carried), 20 (101+) or a pot of flour.
  ["Aggie", {
    conditions: {
      "2FpbvQ": (p) => coins(p) >= 21 && coins(p) <= 100,
      "b-i7IK": coinsAtLeast(101),
      N62aqF: has("POT_OF_FLOUR"),
    },
    steps: {
      ZgmmGS: { take: [["COINS", 5]] },
      EIPyFf: { take: [["COINS", 20]] },
      KCH5mX: { take: [["POT_OF_FLOUR", 1]] },
    },
  }],
  // Al Kharid: silk at 3 coins, or 2 after haggling. Paid on the "You buy some silk" box, not the later
  // receive step: rsprox 232/03169 (world 367): 2 gp, box and silk both at 4040; 3 gp, box 3945, coins and silk 3947.
  ["Silk trader", {
    conditions: { f8mJhp: coinsAtLeast(2), "13HCow": coinsBelow(2), pMw6wc: coinsAtLeast(3), "4lSDFL": coinsBelow(3) },
    steps: { eEkQ65: { pay: 2, give: [["SILK", 1]] }, GZnaVK: { pay: 3, give: [["SILK", 1]] } },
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
  [FRITZ, { conditions: {}, steps: { "sC8-cm": { give: [["BUCKET", 1]], set: FRITZ_EXPLAINED_ATTRIBUTE, once: true, continueIfRefused: true } } }],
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
    conditions: { eDFsOt: (p) => !has("BROWN_APRON")(p) && hasQuest(p, "Swan Song") },
    steps: { cimSOb: { give: [["BROWN_APRON", 1]] } },
  }],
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
    steps: { "59uVyL": { give: [["CAPTAINS_LOG_2", 1]], box: ["CAPTAINS_LOG_2"] } },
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
  // The coal trucks: free, as many as asked for (Wiki: Stankers, Poison chalice).
  ["Stankers", { conditions: {}, steps: { "DaUoz-": { give: [["POISON_CHALICE", 1]] } } }],
  // Barrows: one of his talks (Wiki: Crumbling tome, 1/4). The box is the one he gives the same book with in
  // His Faithful Servants (rsprox 242/930019, 227/910449 tick 24234).
  ["Strange Old Man", {
    conditions: {},
    steps: { gzPl7a: { give: [["CRUMBLING_TOME", 1]], box: ["CRUMBLING_TOME"], says: "The Strange Old Man gives you a book." } },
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
    // Kudos skill rewards are not built here, so the clerk never has one to give.
    if (event.stepId === MUSEUM_HAS_REWARDS) return false;
    if (event.stepId === MUSEUM_NO_REWARDS) return true;
    if (!MUSEUM_KUDOS.has(event.stepId)) return null;
    const [from, below] = MUSEUM_KUDOS.get(event.stepId);
    const query = { player, kudos: 0 };
    pluginApi.emitCustomEvent("museum:get-kudos", query);
    return query.kudos >= from && query.kudos < below;
  }
  const scripted = SCRIPTED.get(page)?.conditions[event.stepId];
  if (scripted) return scripted(player);
  const pub = PUBS.get(page);
  if (!pub || !isDefaultVariant(event)) return null;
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
function runScripted(player, { take = [], give: gives = [], pay = 0, set, once }) {
  const inventory = player.getInventory();
  if (once && set && player.getAttribute(set) === true) return true;
  if (pay && coins(player) < pay) { player.sendMessage("You don't have enough coins."); return false; }
  // Taking an item (or every coin) frees its slot.
  const freed = take.some(([key, amount]) => inventory.getAmount(ids()[key]) <= amount);
  if (!freed && gives.some(([key]) => !hasRoom(player, ids()[key], pay))) { noRoom(player); return false; }
  if (pay) inventory.deleteNumber(ids().COINS, pay);
  for (const [key, amount] of take) inventory.deleteNumber(ids()[key], Math.min(amount, inventory.getAmount(ids()[key])));
  for (const [key, amount] of gives) give(player, ids()[key], amount);
  if (set) player.setAttribute(set, true);
  return true;
}

/** Leaves out the menu entries this player isn't offered (`offer`). */
function onMenu(notice) {
  const { player, definition } = notice;
  const offer = SCRIPTED.get(definition?.getName?.())?.offer;
  if (!player || !offer || !Array.isArray(notice.options)) return;
  notice.options = notice.options.filter(({ text }) => !Object.hasOwn(offer, text) || offer[text](player));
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
  const scripted = SCRIPTED.get(page)?.steps[step.id];
  if (scripted) {
    if (scripted.poor && coins(player) < scripted.pay) {
      event.handled = true;
      event.steps = [{ player: scripted.poor }, { type: "end" }];
      return;
    }
    const done = runScripted(player, scripted);
    if (step.type === "action") event.handled = true;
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
  _test: { PUBS, HEALS, SCRIPTED, coinTest, answerCondition, onAction, setApi: (api) => { pluginApi = api; } },
  register(api) {
    pluginApi = api;
    api.persistAttribute(HUNTER_KIT_ATTRIBUTE, false);
    api.persistAttribute(FRITZ_EXPLAINED_ATTRIBUTE, false);
    api.onNpcDialogueCondition(answerCondition);
    api.onCustomEvent("npc-dialogue:action", onAction);
    api.onCustomEvent("npc-dialogue:menu", onMenu);
  },
};
