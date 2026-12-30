"use strict";

/**
 * Rogue Trader (Wiki: Rogue Trader; issue #2623): after The Feud, Ali Morrisane (3533, Al Kharid) sends the player on
 * three errands that unlock his stock: runes (Aubury), blackjacks (the Pollnivneach seller) and clothes (Siamun), and
 * the first of them pays with cheaper magic carpets.
 *
 * Evidence: 1003246 (rev 243, a local recording) for the whole of it, by the defensive route; rsprox 3169 (rev 232) and 1756
 * (rev 227) for Ali's start, 3170 (rev 232, with the offensive route) and 549 (rev 227) for the errands
 * (found by the varbits 911-922 and NPC 3533). Varbits: 911 blackjacks, 912 clothes, 913 runes, 914 cheapflights,
 * 915 justchanged_garments, 916 justchanged_weapons, 917 justobt_runes, 919 bj_urchingloat, 920 bjtold_ali, 922 stallvar.
 * The generated npc-dialogues.json has Ali Morrisane's variant standard-dialogue-after-completing-rogue-trader (the blackjack,
 * clothes and runes/casket menus and the expand-your-business answers), which Ali's later visits use, cut to what the player has
 * unlocked; it has no page for the miniquest's own conversations (Ali's introduction, reminders, reports and thanks, Aubury's
 * proposal, Siamun, the blackjack seller, the street urchin) and must not be edited, so that wording is held in
 * plugins/npcs/data/rogue-trader.json: scenes copied from the captures, and "wikiScenes" from Transcript:Rogue Trader
 * for the branches no capture has. The heads' recorded animations are in plugins/quests/data/chathead-animations.json. The player's progress is one saved attribute, resent as varbits at login.
 *
 * The start, as captured: the introduction, then the first errand (Siamun's if Icthlarin's Little Helper is done, which
 * sets 912), then a menu. "So what's in this for me?" gives the carpet discount (914) the first time, then goes on to
 * the next errand; "Ok I'll get on to it." goes straight on (blackjacks, 911; then runes, 913). The last menu's "Ok"
 * ends with the junk line (ten coins) and the shop.
 *
 * The runes errand (3170): once Ali has asked (913 = 1) Aubury's menu gains "Actually, I'm here with a business proposal
 * from Ali Morrisane." (913 = 2, 917 = 1; injected into the generated Aubury dialogue, which is not edited). Ali then
 * takes the runes from the player's request on: "Hang on a second." (922 = 1), the small and large caskets (Force,
 * Pick, Examine lock; plugins/npcs/rogue-trader/Runedoku.RogueTrader.js is the sudoku), 913 = 3 once the small one is
 * open and 5 once the large one is, and the per-player rune shops (Shops.RogueTrader.js). Wiki rates for the rolls,
 * drains and XP; the messages that are not in a capture are marked "ours" where they are sent.
 *
 * The blackjack errand (3170): the seller (6135) takes the proposal (911 = 2), the street urchin (3539) charges 100 gold, the
 * seller is robbed (the timed scenes are plugins/npcs/rogue-trader/Scenes.RogueTrader.js) (916 = 2, 919 = 1) and shows the defensive blackjacks (911 = 4); on Ali's request (920) the player lets
 * the seller hit twice for the offensive ones (911 = 3). 922 follows the stock last viewed: 1 runes, 2 blackjacks, 5 the
 * Menaphite clothes, 3 the desert outfits.
 *
 * The clothes errand (3170, 549): Siamun (4205) takes three dyes (912 = 3, the Menaphite clothing) or three pelts of a kind (912 = 4,
 * the desert outfits) and switches between them when Ali has reported (915); Ali's menus list the unlocked stocks and, with
 * all three errands done, the expand-your-business option (Wiki).
 *
 * The finish (549): the first talk with all three done thanks the player and sets 914, and 914 makes the magic carpets cheaper
 * (MagicCarpets asks "rogue-trader:cheap-flights"). The shop owners' generated remarks require those three errands and Prince Ali Rescue
 * (Wiki, Post-errand task). The four Alis in Al Kharid (6552-6555, the same pages as 5957-5960) talk from those pages.
 * "I hear you work for Ali Morrisane..." appears after any Al Kharid merchant is asked about him, and the threat line
 * after Ellis, the shop assistant, or the shop keeper.
 */

const QuestRuntime = require("../quests/QuestRuntime");
const DATA = require("./data/rogue-trader.json");
const Runedoku = require("./rogue-trader/Runedoku.RogueTrader");
const Shops = require("./rogue-trader/Shops.RogueTrader");
const Scenes = require("./rogue-trader/Scenes.RogueTrader");
const HEADS = require("../quests/data/chathead-animations.json");

const ALI = 3533;
const SELLER = 6135, URCHIN = 3539, AUBURY = 2886, SIAMUN = 4205;
/** ics_little_linen2_nospots: the head every recording sends for Siamun (3170, 549, 1003246). */
const SIAMUN_HEAD = 11601;
/** Whose head a line shows, and the name over it (chathead-animations.json has the recorded animations by that name). */
const SPEAKERS = {
  ali: [ALI, "Ali Morrisane"], seller: [SELLER, "Blackjack seller"], urchin: [URCHIN, "Street urchin"],
  aubury: [AUBURY, "Aubury"], siamun: [SIAMUN_HEAD, "Siamun"],
};
const ALIS_DISCOUNT_WARES = 1008; // shops.json "Ali's Discount Wares."
const STATE = "rogue-trader:state";
/** state key -> varbit (names from the decode). */
const VARBITS = {
  blackjacks: 911, clothes: 912, runes: 913, cheapflights: 914, garments: 915, weapons: 916,
  obtRunes: 917, urchinGlove: 919, toldAli: 920, stallvar: 922,
};
const JUNK_PRICE = 10;
const MAIN_MODAL = (161 << 16) | 16;
/** Wiki (Ali's Discount Wares., Junk): one of these, 1/5 each; rsprox 3169 t8287 gave a raw chicken for 10 coins. */
const JUNK_ITEMS = [1265, 1925, 946, 2138, 590]; // bronze pickaxe, bucket, knife, raw chicken, tinderbox
const LOCKPICK = 1523;
const FEUD_URCHIN = "the-feud:urchin"; // TheFeud State: 1 once he has been paid
const OPEN_SOUND = 1227, PICK_SOUND = 1228, LOCKED_SOUND = 2402;
/** Picking a lock: human_openingchest_mid, and the result four ticks later (1003246 t838-842, 3170 t319-323). */
const PICK_ANIMATION = 2094, PICK_TICKS = 4;
const WILLOW_BLACKJACK = 4600, WILLOW_BLACKJACK_PRICE = 600;
let shops, runedoku, scenes;
const talkingTo = new WeakMap(); // the Ali the player is talking to, for the generated page's conversation

let api;
const core = () => api.core;
const done = (name, player) => QuestRuntime.questNamed(name)?.isComplete(player) === true;
const icthlarin = (player) => done("Icthlarin's Little Helper", player);

// --------------------------------------------------------------- state

function state(player) {
  const saved = player.getAttribute(STATE);
  return saved && typeof saved === "object" ? saved : {};
}
const get = (player, key) => Number(state(player)[key]) || 0;
function set(player, key, value) {
  if (get(player, key) === value) return;
  player.setAttribute(STATE, { alisSeen: 0, ...state(player), [key]: value });
  if (VARBITS[key] !== undefined) player.getPacketSender().sendVarbit(VARBITS[key], value);
  showAlis(player);
}
function syncVarbits({ player }) {
  keepAlis(player);
  for (const [key, id] of Object.entries(VARBITS)) {
    const value = get(player, key);
    if (value) player.getPacketSender().sendVarbit(id, value);
  }
  showAlis(player);
  showAsked(player);
}

/**
 * The four Alis appear on the first talk with Ali Morrisane after all three errands (desert_alkharid_alis_visible, with
 * "Still selling." continued: 1003246 t2513).
 */
const ALIS_VISIBLE = 1353;
function showAlis(player) {
  if (get(player, "alisSeen")) player.getPacketSender().sendVarbit(ALIS_VISIBLE, 1);
}
/** A save from before `alisSeen` was kept had them as soon as the three errands were done, and still has them. */
function keepAlis(player) {
  const saved = state(player);
  if (saved.alisSeen !== undefined || Object.keys(saved).length === 0) return;
  player.setAttribute(STATE, { ...saved, alisSeen: allDone(player) ? 1 : 0 });
}

/**
 * What the player has heard about Ali's men: ali_knowledge, and who made the threats (smith, farmer, tailor, guard: the four Alis).
 * Ellis, threatened "with a hammer and a pair of scissors", sets the smith's and the tailor's (1003246 t4096); the others' follow
 * their own lines the same way (ours).
 */
const ASKED_VARBIT = 1345;
const SMITH = 1347, FARMER = 1348, TAILOR = 1349, GUARD = 1350;
const THREATS = [SMITH, FARMER, TAILOR, GUARD];
function showAsked(player) {
  if (!get(player, "askedMerchant")) return;
  player.getPacketSender().sendVarbit(ASKED_VARBIT, 1);
  THREATS.forEach((id, bit) => { if (get(player, "threats") & (1 << bit)) player.getPacketSender().sendVarbit(id, 1); });
}

// --------------------------------------------------------------- dialogue

/**
 * Plays scene lines ([who, text] pairs, with ["set", key, value] marks that change the state, and ["sound", id] marks,
 * where the capture does, between two lines) and then `then`. An action only ends a chain, so a mark splits it in two.
 */
function play(player, items, then = null) {
  if (items.length === 0) { if (then) then(); return; }
  const marker = items.findIndex((item) => item[0] === "set" || item[0] === "sound" || item[0] === "do");
  if (marker < 0) return say(player, items, then);
  const [kind, key, value] = items[marker];
  const after = () => {
    if (kind === "set") set(player, key, value);
    else if (kind === "do") key();
    else player.getPacketSender().sendSound(key, 1, 0);
    play(player, items.slice(marker + 1), then);
  };
  if (marker === 0) return after();
  say(player, items.slice(0, marker), after);
}

/** A message box (interface 229); its text reaches the chat as a mesbox message too. */
function messageBox(index, text) {
  return new (core().StatementDialogue)(index, text);
}

const nameOf = (player) => player.getDisplayName?.() ?? player.getUsername();
const named = (player, text) => text.replace("[player name]", nameOf(player));

/**
 * A chat line with its recorded head animation. Unrecorded ones follow the recordings' rule: chatneu1 to chatneu4
 * (588-591), by how many rows the line takes.
 */
const PLAIN_HEAD = 588, ROW_LENGTH = 55;
function lineOf(player, index, who, text) {
  const { NpcDialogue, PlayerDialogue } = core();
  const said = named(player, text);
  const [head, name] = SPEAKERS[who] ?? [];
  const animation = HEADS[name ?? "player"]?.[text] ?? PLAIN_HEAD + Math.min(3, Math.floor((said.length - 1) / ROW_LENGTH));
  return who === "player" ? new PlayerDialogue(index, said, animation) : new NpcDialogue(index, head, said, name, animation);
}

function say(player, lines, then) {
  const { DialogueChainBuilder, ActionDialogue } = core();
  const builder = new DialogueChainBuilder();
  let index = 0;
  for (const [who, text] of lines) {
    builder.add(who === "box" ? messageBox(index, named(player, text)) : lineOf(player, index, who, text));
    index += 1;
  }
  if (then) {
    const end = new ActionDialogue(index, { execute: () => {
      const main = player.getPacketSender().getSubInterfaceAt(MAIN_MODAL);
      then();
      // Nothing followed (no line, menu, shop): the continued line closes (1003246 t845, t1582).
      const over = player.getDialogueManager().getCurrent() === end && !core().MultiChatboxPrompt.getPending(player);
      if (over && player.getPacketSender().getSubInterfaceAt(MAIN_MODAL) === main) player.getPacketSender().sendInterfaceRemoval();
    } });
    builder.add(end);
  }
  player.getDialogueManager().startDialogues(builder);
}

function choose(player, ...options) {
  api.sendMultiChatboxPrompt(player, "Select an option", ...options.flatMap(([label, action]) => [label, () => action()]));
}

/**
 * Runs `action` once, `ticks` game ticks from now, unless the player has gone by then (a shop opened from the generated page's
 * action step must come after the page closes, as the page closes after the step: NpcDialogues closes first only for open_shop).
 */
function later(ticks, player, action) {
  const { Task, TaskManager } = core();
  TaskManager.submit(new (class extends Task {
    constructor() { super(Math.max(1, ticks), null, false); }
    execute() {
      this.stop();
      // A newer main interface owns this target; leave it in place.
      if (player.isRegistered?.() === true && !player.getPacketSender().getSubInterfaceAt(MAIN_MODAL)) action();
    }
  })());
}

const scene = (name) => DATA.scenes[name];
const wiki = (name) => DATA.wikiScenes[name];

// --------------------------------------------------------------- the start

/** "Despite your best efforts...": ten coins and a junk item (Wiki: only with the coins and a free slot), then the shop or not. */
function junkSale(player) {
  const inventory = player.getInventory();
  const { ItemIdentifiers, Item } = core();
  if (inventory.getAmount(ItemIdentifiers.COINS) >= JUNK_PRICE && inventory.getFreeSlots() > 0) {
    inventory.deleteNumber(ItemIdentifiers.COINS, JUNK_PRICE);
    inventory.addItem(new Item(JUNK_ITEMS[Math.floor(Math.random() * JUNK_ITEMS.length)], 1));
    player.sendMessage(DATA.scenes.junk);
  }
}

function junk(player, labels = ["No I'm really too busy.", "Ok"]) {
  junkSale(player);
  choose(player,
    [labels[0], () => say(player, [["player", "No, I'm really too busy."]], null)],
    [labels[1], () => core().ShopManager.open(player, ALIS_DISCOUNT_WARES)]);
}

function finish(player) {
  say(player, scene("getGoing"), () => junk(player));
}

/** The errand after the one just given: blackjacks (when Siamun's came first), then runes, then the goodbye. */
function nextErrand(player) {
  if (icthlarin(player) && !get(player, "blackjacks")) {
    play(player, [...scene("blackjackErrand"), ["set", "blackjacks", 1]], () => askAgain(player, "okLater"));
  } else if (!get(player, "runes")) {
    runesBriefing(player);
  } else {
    finish(player);
  }
}

/** The runes briefing: Ali's idea, the Rune Mysteries answer, Aubury (913 = 1 at "Oh yes, the rune seller from Varrock."). */
function runesLines(player) {
  return [...scene("runesBriefing"), ...(done("Rune Mysteries", player) ? scene("runesRuneMysteries") : []), ...scene("runesMarket")];
}

function runesBriefing(player) {
  play(player, runesLines(player), () => askAgain(player, "okLater"));
}

function whatsInIt(player) {
  const reward = get(player, "cheapflights") ? scene("discountReminder") : scene("discountOffer");
  play(player, [...scene("whatsInIt"), ...reward], () => nextErrand(player));
}

/** The menu after an errand: "So what's in this for me?" or the Ok that moves on. */
function askAgain(player, ok) {
  choose(player,
    ["So what's in this for me?", () => whatsInIt(player)],
    [ok === "okFirst" ? "Ok I'll get on to it." : "Ok I'll see what I can do.", () => say(player, scene(ok), () => nextErrand(player))]);
}

function introduction(player) {
  const first = icthlarin(player)
    ? [...scene("siamunErrand"), ["set", "clothes", 1]]
    : [...wiki("blackjackErrandNoIcthlarin"), ["set", "blackjacks", 1]];
  play(player, [...scene("hello"), ...scene("introduction"), ...first], () => askAgain(player, "okFirst"));
}

// --------------------------------------------------------------- later visits

/** "Who did you want me to talk to again?": the errands still open (1003246 t1281-1299, t2023-2030), Aubury's from the Wiki. */
function reminders(player) {
  return [
    ...(!icthlarin(player) ? wiki("reminderWho") : get(player, "clothes") < 3 ? scene("reminderSiamun") : [["player", "Who did you want me to talk to again?"]]),
    ...(get(player, "runes") < 2 ? wiki("reminderAubury") : []),
    ...(get(player, "blackjacks") < 3 ? scene("reminderBlackjacks") : []),
    ...scene("reminderEnd"),
  ];
}

function reminderMenu(player) {
  choose(player,
    ["Who did you want me to talk to again?", () => say(player, [...reminders(player), ...wiki("lookUp")], () => reminderMenu(player))],
    ["Ya, I'll get to it soon.", () => say(player, [...wiki("yaSoon"), ...scene("getGoing")], () => junk(player))]);
}

/**
 * The errands are given by the introduction's chain, and each one's state is set just before a menu the player can leave (1756 shows a
 * player doing so), or before Icthlarin's Little Helper was done: such a player would never be given the rest and could never finish
 * (the seller, Aubury and allDone all wait for their state). A later visit gives every errand still at 0, in the introduction's order:
 * Siamun's if Icthlarin's Little Helper is done (912 = 1, 3169 t8233-8238), the blackjack seller's (911 = 1), then the runes (913 = 1).
 * Ours: the wording on a later visit is the introduction's, the blackjack errand without its first line when Siamun's was not given.
 */
function catchUp(player) {
  if (!started(player)) return [];
  const lines = [];
  const ilh = icthlarin(player);
  if (ilh && !get(player, "clothes")) lines.push(...scene("siamunErrand"), ["set", "clothes", 1]);
  if (!get(player, "blackjacks")) lines.push(...(ilh ? scene("blackjackErrand") : wiki("blackjackErrandNoIcthlarin")), ["set", "blackjacks", 1]);
  if (!get(player, "runes")) lines.push(...runesLines(player));
  return lines;
}

function again(player) {
  play(player, [...scene("hello"), ...(icthlarin(player) ? [] : wiki("sigh")), ...catchUp(player), ...wiki("lookUp")], () => reminderMenu(player));
}

function started(player) {
  return get(player, "blackjacks") || get(player, "clothes") || get(player, "runes");
}

// --------------------------------------------------------------- the runes errand (rsprox 3170)

/**
 * Aubury's menu gains the proposal while Ali's request is open (913 = 1); his other lines stay the generated dialogue's.
 * "npc-dialogue:start" resolves the variant a normal Talk-to would and hands its steps to `select`, which gets a copy: the
 * option goes into the choice that holds "Yes please!" (the shop menu), never into another choice. Rune Mysteries is
 * required (the Wiki) and its own conversation is left alone: a player in the middle of it is not touched here.
 */
function auburyTalk(event) {
  const { player } = event;
  if (!done("Rune Mysteries", player)) return false;
  const asked = get(player, "runes") === 1;
  const waiting = get(player, "obtRunes") === 1; // agreed, and Ali has not heard yet (1003246 t509-516)
  if (!asked && !waiting) return false;
  const request = {
    player, npc: event.npc, npcId: event.npcId,
    select: (steps) => {
      const copy = JSON.parse(JSON.stringify(steps));
      const at = copy.findIndex((step) => step.type === "choice" && step.options?.some((option) => option.text === "Yes please!"));
      if (at < 0) return copy;
      if (waiting) return [...scene("auburyAgain").map(([who, text]) => ({ [who === "player" ? "player" : "npc"]: named(player, text) })), ...copy.slice(at)];
      const lines = scene("auburyProposal");
      const { options } = copy[at];
      const no = options.findIndex((option) => /no thank you/i.test(option.text)); // the refusal stays last (1003246 t448)
      options.splice(no < 0 ? options.length : no, 0, {
        text: lines[0][1],
        steps: lines.map(([who, text]) => (who === "hook" ? { type: "action", hook: text } : { [who === "player" ? "player" : "npc"]: text })),
      });
      return copy;
    },
  };
  api.emitCustomEvent("npc-dialogue:start", request);
  if (request.handled) event.handled = true;
  return request.handled === true;
}

/** Wiki: stat_random for the rolls; `low` and `high` are the success chart's values out of 256 at levels 1 and 99. */
function roll(player, skill, low, high) {
  const level = player.getSkillManager().getCurrentLevel(skill);
  const chance = Math.floor((low * (99 - level)) / 98 + (high * (level - 1)) / 98) + 1;
  return Math.random() * 256 < chance;
}
/** Wiki: a failed attempt drains 0-3 levels (a quarter each), the same from both skills. Says whether it took any. */
function drain(player, ...skills) {
  const amount = Math.floor(Math.random() * 4);
  if (!amount) return false;
  const manager = player.getSkillManager();
  for (const skill of skills) manager.setCurrentLevel(skill, Math.max(1, manager.getCurrentLevel(skill) - amount));
  return true;
}

function advance(player, kind) {
  if (get(player, "runes") < TARGET[kind]) set(player, "runes", TARGET[kind]);
  const items = shops.contents(kind);
  const rate = shops.discount();
  const price = shops.offer(items, rate);
  choose(player,
    [`Buy all the runes for ${price}`, () => buyAll(player, items, price)],
    ["Find out what the runes are.", () => { shops.addSurplus(player, items); shops.openDump(player, items, rate); }]);
}

function buyAll(player, items, price) {
  const { ItemIdentifiers, Item } = core();
  const inventory = player.getInventory();
  if (inventory.getAmount(ItemIdentifiers.COINS) < price) {
    player.sendMessage("You don't have enough coins to buy all the runes."); // ours
    return;
  }
  // Room first, on a copy with the coins already gone (they may free their slot): nothing is paid for runes that do not fit.
  const preview = new (core().Inventory)(player).setItems(inventory.getCopiedItems());
  preview.deleted(ItemIdentifiers.COINS, price, false);
  for (const [id, count] of items) {
    const rune = new Item(id, count);
    if (preview.getAddableAmount(rune) < count) {
      inventory.full();
      return;
    }
    preview.add(rune, false);
  }
  inventory.deleteNumber(ItemIdentifiers.COINS, price);
  for (const [id, count] of items) inventory.addItem(new Item(id, count));
  say(player, scene("buyAll"));
}

/**
 * The "arms tire" and "fingers get numb" boxes come only with an attempt that drained a level: 3170 t302, t323 and t532 and
 * 1003246 t842 and t1106 have both, 3170 t247 and 1003246 t1122 neither.
 */
function force(player, kind) {
  const { Skill } = core();
  const messages = DATA.scenes.messages;
  if (kind === "small" && roll(player, Skill.STRENGTH, 70, 170) && roll(player, Skill.AGILITY, 120, 255)) {
    player.getPacketSender().sendSound(OPEN_SOUND, 1, 0);
    say(player, [["box", messages.forceOpen]], () => {
      player.getSkillManager().addExperiences(Skill.STRENGTH, 2.5);
      player.getSkillManager().addExperiences(Skill.AGILITY, 2.5);
      advance(player, "small");
    });
    return;
  }
  const tired = drain(player, Skill.STRENGTH, Skill.AGILITY) ? [["box", messages.armsTire]] : [];
  say(player, [...tired, ...(kind === "large" ? scene("largeForceFail") : [["box", messages.failChest]])]);
}

/** Alive, and with no conversation or menu open. */
const free = (player) => player.getHitpoints() > 0 && !player.getDialogueManager().getCurrent() && !core().MultiChatboxPrompt.getPending(player);

/** The runedoku's lock gives: the box is open from here on, though 913 only shows it as the puzzle closes (1003246 t1084-1087). */
const TARGET = { small: 3, large: 5 };
function lockGives(player, kind) {
  player.sendMessage(DATA.scenes.messages.click);
  if (get(player, "runes") < TARGET[kind]) player.setAttribute(STATE, { ...state(player), runes: TARGET[kind] });
}

/** The puzzle closed: the offer, unless the player has gone, died or opened something else (ours). */
const OFFER_RANGE = 5;
function solvedPuzzle(player, kind, from) {
  player.getPacketSender().sendVarbit(VARBITS.runes, get(player, "runes"));
  const here = player.getLocation().isWithinDistance(from, OFFER_RANGE) && !player.getPacketSender().getSubInterfaceAt(MAIN_MODAL);
  if (here && free(player)) advance(player, kind);
}

function pick(player, kind) {
  const { Animation } = core();
  player.getPacketSender().sendInterfaceRemoval();
  player.performAnimation(new Animation(PICK_ANIMATION));
  player.getPacketSender().sendSound(PICK_SOUND, 1, 0);
  // Walking off, dying or starting another conversation in the meantime drops the attempt (ours).
  const from = player.getLocation().clone();
  later(PICK_TICKS, player, () => { if (player.getLocation().equals(from) && free(player)) picked(player, kind); });
}

function picked(player, kind) {
  const { Skill } = core();
  const messages = DATA.scenes.messages;
  const lockpick = player.getInventory().contains(LOCKPICK);
  if (kind === "small" && roll(player, Skill.THIEVING, 70, lockpick ? 240 : 170)) {
    player.getSkillManager().addExperiences(Skill.THIEVING, 5);
    player.getPacketSender().sendSound(OPEN_SOUND, 1, 0);
    say(player, [["box", "You pick the lock."]], () => advance(player, "small")); // ours: the success line is not captured
    return;
  }
  const numb = drain(player, Skill.THIEVING) ? [["box", messages.pickFail]] : [];
  if (lockpick && Math.random() < 0.2) {
    player.getInventory().deleteNumber(LOCKPICK, 1);
    player.getSkillManager().addExperiences(Skill.THIEVING, 0.5);
    player.sendMessage("Your lockpick snaps."); // ours
  }
  play(player, [...numb, ["sound", LOCKED_SOUND], ...(kind === "large" ? scene("largePickFail") : [])]);
}

function methodMenu(player, kind) {
  choose(player,
    ["Force box.", () => force(player, kind)],
    ["Pick lock.", () => pick(player, kind)],
    ["Examine lock.", () => runedoku.open(player, kind)]);
}

function casketMenu(player) {
  const runes = get(player, "runes");
  const small = () => say(player, scene("smallCasketPick"), () => methodMenu(player, "small"));
  const large = () => say(player, scene("largeCasketPick"), () => methodMenu(player, "large"));
  const leave = ["On second thoughts I don't really need any runes.", () => say(player, [["player", "On second thoughts I don't really need any runes."]])];
  if (runes < 3) {
    choose(player, ["Try opening a small casket of runes", small], ["Try opening a large casket of runes", large], leave);
    return;
  }
  const options = [["Try to open a small casket of runes", small], ["Try to open a large casket of runes", large],
    ["Buy elemental runes.", () => { set(player, "stallvar", 1); shops.openRetail(player); }]];
  if (runes >= 5) options.push(["Buy other runes.", () => { set(player, "stallvar", 1); shops.openWholesale(player); }]);
  choose(player, ...options, leave);
}

/** "I would like to have a look at your selection of runes." */
function runesStock(player) {
  const first = [...scene("hangOn"), ...(get(player, "stallvar") ? [] : [["set", "stallvar", 1]])];
  const lines = get(player, "runes") === 2 ? [...first, ...scene("runesNoStock")] : first;
  play(player, lines, () => casketMenu(player));
}

// Ali's conversation after Rogue Trader: this plugin plays the greeting, the reports and the thanks (captured, one page a line: the
// generated page's engine would split a line of about 200 characters into two pages, which 3170 does not), then the menu and what
// follows are the generated page's variant "standard-dialogue-after-completing-rogue-trader" (the blackjack, clothes, runes and
// general stock menu, the expand-your-business answers, the junk sale), started with "npc-dialogue:start" and cut to what the player
// has unlocked, with a "Who did you want me to talk to again?" added while an errand is open and the runes option left to this
// plugin's casket conversation (3170).
const ALI_VARIANT = "standard-dialogue-after-completing-rogue-trader";
const ACTION = "rogue-trader";
const unlocked = {
  blackjacks: (player) => get(player, "blackjacks") >= 3,
  clothes: (player) => get(player, "clothes") >= 3,
  runes: (player) => get(player, "runes") >= 2,
};

function aliVariantSteps(player, steps) {
  const copy = JSON.parse(JSON.stringify(steps));
  const at = copy.findIndex((step) => step.type === "choice");
  if (at < 0) return copy;
  const choice = copy[at];
  choice.options = choice.options.filter((option) => {
    if (option.text.includes("selection of blackjacks")) return unlocked.blackjacks(player);
    if (option.text.includes("selection of clothes")) return unlocked.clothes(player);
    if (option.text.includes("selection of runes")) return unlocked.runes(player);
    // Only once a merchant has told the player about Ali's men: absent at 1003246 t2549, t3181 and t3607, there at t4132 after Ellis.
    if (option.text.includes("expand your business")) return allDone(player) && get(player, "askedMerchant") === 1;
    return true;
  });
  for (const option of choice.options) {
    if (option.text.includes("selection of runes")) option.steps = [{ type: "action", action: ACTION, target: "runes" }];
  }
  const expand = choice.options.find((option) => option.text.includes("expand your business"));
  for (const step of expand?.steps ?? []) {
    if (step.npc === "That is regrettable, I'm afraid.") step.npc = "That is regrettable."; // 1003246 t4165
  }
  if (!allDone(player)) {
    choice.options.push({ text: "Who did you want me to talk to again?", steps: [{ type: "action", action: ACTION, target: "who" }] });
  }
  return [choice, ...copy.slice(at + 1)]; // the page's greeting is left out: the plugin has played it
}

function aliMenu(player) {
  const request = {
    player, npc: talkingTo.get(player), npcId: ALI, exact: true,
    variant: { page: "Ali Morrisane", variant: ALI_VARIANT },
    select: (steps) => aliVariantSteps(player, steps),
  };
  api.emitCustomEvent("npc-dialogue:start", request);
  return request.handled === true;
}

function viewBlackjacks(player) {
  set(player, "stallvar", 2);
  shops.openBlackjacks(player, get(player, "blackjacks") === 3 ? "offensive" : "defensive");
}

function allDone(player) {
  return get(player, "blackjacks") >= 3 && get(player, "clothes") >= 3 && get(player, "runes") >= 2;
}

function viewClothes(player) {
  const menaphite = get(player, "clothes") === 3;
  set(player, "stallvar", menaphite ? 5 : 3);
  shops.openClothes(player, menaphite ? "menaphite" : "desert");
}

/** The generated page's action steps, for Ali: the stocks, the junk sale, and this plugin's own conversations. */
function aliAction(request) {
  if (request.npcId !== ALI) return;
  const { player, action, target } = request;
  if (action === ACTION && target === "runes") { request.handled = true; runesStock(player); return; }
  if (action === ACTION && target === "who") {
    request.handled = true;
    say(player, reminders(player), () => aliMenu(player));
    return;
  }
  // The page closes after an action it did not take; the shop opens once it has.
  if (action === "open_interface" && String(target).startsWith("Ali's Discount Wares.#Blackjacks")) {
    request.handled = true; request.end = true; later(1, player, () => viewBlackjacks(player)); return;
  }
  if (action === "open_interface" && String(target).startsWith("Ali's Discount Wares.#Clothing")) {
    request.handled = true; request.end = true; later(1, player, () => viewClothes(player)); return;
  }
  if (action === "receive" && String(request.text).includes("Ali's Discount Wares")) { request.handled = true; junkSale(player); }
}

/** The exact generated shopkeeper conditions, scoped to their Al Kharid NPCs. */
const DOMMIK = 2879, ELLIS = 3231, KARIM = 2877, ZEKE = 2875;
const AL_KHARID_SHOP_ASSISTANT = 2818, AL_KHARID_SHOP_KEEPER = 2817;
const SHOPKEEPER_CONDITIONS = new Map([
  [DOMMIK, "After Rogue Trader:"],
  [ELLIS, "With Rogue Trader completed?"],
  [AL_KHARID_SHOP_ASSISTANT, "After Rogue Trader:"],
  [AL_KHARID_SHOP_KEEPER, "After Rogue Trader:"],
  [KARIM, "After Rogue Trader"],
  [ZEKE, "After Rogue Trader"],
]);

const ASKED_ANY = "If the player has asked any of the Al Kharid merchants about Ali Morrisane:";
const ASKED_THREAT = "If the player has asked Ellis, the Shop assistant, or the Shop keeper (possibly other Al Kharid merchants as well) about Ali Morrisane:";
const MERCHANT_ASKS = new Set([
  "What do you know about Ali Morrisane?",
  "What can you tell me about Ali Morrisane?",
  "What do you think of Ali Morrisane?",
]);

/** Whose men each merchant says came round: hammers, rakes, scissors and swords ("threatened to cut my head off"). */
const THREATENED_BY = new Map([
  [ELLIS, [SMITH, TAILOR]], [DOMMIK, [TAILOR]], [ZEKE, [SMITH]], [KARIM, [GUARD]],
  [AL_KHARID_SHOP_ASSISTANT, THREATS], [AL_KHARID_SHOP_KEEPER, THREATS],
]);

/** Preserve Ali's Captain Dalbur guard; other conditions belong to their own providers. */
function aliCondition(request) {
  if (request.text === ASKED_ANY) return get(request.player, "askedMerchant") === 1;
  if (request.text === ASKED_THREAT) return get(request.player, "askedThreat") === 1;
  if (request.npcId === ALI && /Captain Dalbur/.test(String(request.text))) return false;
  if (SHOPKEEPER_CONDITIONS.has(request.npcId) && SHOPKEEPER_CONDITIONS.get(request.npcId) === request.text) {
    return allDone(request.player) && done("Prince Ali Rescue", request.player);
  }
  return null;
}

/**
 * Asking a merchant about Ali is what unlocks the four Alis' extra lines and Ali's "expand your business" option.
 */
function merchantAsked(event) {
  if (!MERCHANT_ASKS.has(event.option)) return;
  const merchants = new Set([DOMMIK, ELLIS, KARIM, ZEKE, AL_KHARID_SHOP_ASSISTANT, AL_KHARID_SHOP_KEEPER]);
  if (!merchants.has(event.npcId)) return;
  set(event.player, "askedMerchant", 1);
  if (event.npcId === ELLIS || event.npcId === AL_KHARID_SHOP_ASSISTANT || event.npcId === AL_KHARID_SHOP_KEEPER) {
    set(event.player, "askedThreat", 1);
  }
  const heard = THREATENED_BY.get(event.npcId) ?? [];
  set(event.player, "threats", THREATS.reduce((bits, id, bit) => (heard.includes(id) ? bits | (1 << bit) : bits), get(event.player, "threats")));
  showAsked(event.player);
}

function onHook(event) {
  if (event.hook === "rogue-trader:aubury") {
    set(event.player, "runes", 2);
    set(event.player, "obtRunes", 1);
  }
}

/** Ali's reports of finished errands come once, after the greeting (3170 t1105-1124). */
function reports(player) {
  const lines = [];
  if (get(player, "blackjacks") >= 3 && !get(player, "toldAli")) lines.push(...scene("aliBlackjackReport"));
  if (get(player, "clothes") >= 3 && !get(player, "garments")) lines.push(...scene("aliClothesReport"));
  // 549 t3727: the first talk with all three done thanks the player and gives the carpet discount, unless it was asked for early.
  if (allDone(player) && !get(player, "cheapflights")) lines.push(...scene("aliFinish"));
  return lines;
}

function returnVisit(player) {
  const lines = [
    ...scene("hello"),
    ...(allDone(player) && !get(player, "alisSeen") ? [["set", "alisSeen", 1]] : []),
    ...(get(player, "obtRunes") ? [...scene("goodJob"), ["set", "obtRunes", 0]] : []),
    ...catchUp(player),
    ...reports(player),
  ];
  play(player, lines, () => aliMenu(player));
}

/**
 * The Trade option: each unlocked stock, then the general one (3170 t496, t809); with nothing unlocked, a piece of junk and
 * straight to the general stock (1003246 t197-201).
 */
function trade(event) {
  const { player, npcId } = event;
  if (npcId !== ALI || !done("The Feud", player)) return false;
  event.handled = true;
  if (get(player, "runes") < 2 && get(player, "blackjacks") < 3 && get(player, "clothes") < 3) {
    junkSale(player);
    core().ShopManager.open(player, ALIS_DISCOUNT_WARES);
    return true;
  }
  talkingTo.set(player, event.npc);
  const options = [];
  if (get(player, "blackjacks") >= 3) options.push(["View blackjacks.", () => viewBlackjacks(player)]);
  if (get(player, "clothes") >= 3) options.push(["View clothes.", () => viewClothes(player)]);
  if (get(player, "runes") >= 2) options.push(["View runes.", () => casketMenu(player)]);
  options.push(["View general stock.", () => core().ShopManager.open(player, ALIS_DISCOUNT_WARES)]);
  choose(player, ...options);
  return true;
}

// --------------------------------------------------------------- the blackjack errand (rsprox 3170)

/** Wiki success chart "Taking a hit": Defence 100 at level 1 to 255 at 99, out of 256. */
const hitHolds = (player) => roll(player, core().Skill.DEFENCE, 100, 255);
function chickenOut(player) {
  say(player, wiki("bjSkip"));
}

const pickOne = (lines) => lines[Math.min(lines.length - 1, Math.floor(Math.random() * lines.length))];

/**
 * The seller hits twice (3170 t1197-1257, 1003246 t1712-1734); a hit that gets through knocks the player out and ends it there.
 * Either blow can get either cry: 1003246's first had the one 3170's second had (even odds are ours).
 */
function offensive(player, seller) {
  const cry = () => pickOne([scene("bjHit1"), scene("bjHit2")])[0][1];
  const blow = (after) => scenes.blow(player, seller, { holds: hitHolds(player), line: cry(), after });
  play(player, scene("bjOffensiveAsk"), () => choose(player,
    ["Umm... on second thoughts I might give it a skip.", () => chickenOut(player)],
    ["I'm sure. No pain no gain. Grrr!", () => play(player, scene("bjOffensiveSure"), () => blow(() => choose(player,
      ["Go again.", () => play(player, scene("bjOffensiveAgain"),
        () => blow(() => play(player, [["set", "weapons", 1], ...scene("bjOffensiveEnd")])))],
      ["Chicken out.", () => chickenOut(player)])))]));
}

function cunningMenu(player, seller) {
  choose(player,
    ["Hmm... I'll have to think of a cunning plan.", () => play(player, scene("bjCunning"), () => urchinCalls(player))],
    ["I bet you couldn't knock me out with your blackjack.", () => offensive(player, seller)]);
}

const urchinCalls = (player) => scenes.urchinCalls(player, named(player, scene("bjPsst")));

/** The timed theft: 916 = 2 and 919 = 1 as the box about the swing comes up. */
function theft(player, seller) {
  const lines = scene("bjTheft").filter((line) => line[0] !== "set");
  scenes.theft(player, seller, lines, () => {
    set(player, "urchinPaid", 0);
    play(player, [["set", "weapons", 2], ["set", "urchinGlove", 1], ["box", scene("bjTheftBox")]]);
  });
}

function sellerNear(player) {
  for (const npc of core().World.getNpcs()) {
    if (npc?.getId?.() === SELLER && npc.getLocation().isWithinDistance(player.getLocation(), 15)) return npc;
  }
  return null;
}

/**
 * The urchin's last line continued: the player steps up to the seller and the theft plays by itself. From beside him it starts
 * at once (3170 t726), after a step three ticks from the line (1003246 t1838-1841, 549 t3611-3614). If they walk off instead, or he
 * is nowhere near, talking to him starts it.
 */
const STALL_FRONT = [3352, 2971, 0];
const SETTLE_TICKS = 2;
function goToSeller(player) {
  const seller = sellerNear(player);
  if (!seller) return;
  const front = new (core().Location)(...STALL_FRONT);
  const there = () => player.getLocation().equals(front);
  const ready = () => { if (there() && !scenes.isPlaying(player) && get(player, "urchinPaid")) theft(player, seller); };
  if (there()) return ready();
  player.getPacketSender().sendInterfaceRemoval();
  player.getMovementQueue().walkToTile(front, () => later(SETTLE_TICKS, player, ready));
}

/** Trade (1003246 t1569-1582, t3909): one plain willow blackjack at a time. The Wiki: once The Feud is done. */
function sellerTrade(event) {
  const { player } = event;
  if (!done("The Feud", player)) return false;
  event.handled = true;
  if (scenes.isPlaying(player)) return true;
  say(player, scene("bjStock"), () => choose(player,
    ["I'll take it.", () => say(player, [["player", "I'll take it."]], () => buyBlackjack(player))],
    ["No thanks.", () => say(player, [["player", "No thanks."]])]));
  return true;
}

function buyBlackjack(player) {
  const { ItemIdentifiers, Item } = core();
  const inventory = player.getInventory();
  const coins = inventory.getAmount(ItemIdentifiers.COINS);
  if (coins < WILLOW_BLACKJACK_PRICE) {
    player.sendMessage("You don't have enough coins to buy that."); // ours
    return;
  }
  if (inventory.getFreeSlots() < 1 && coins !== WILLOW_BLACKJACK_PRICE) {
    inventory.full();
    return;
  }
  inventory.deleteNumber(ItemIdentifiers.COINS, WILLOW_BLACKJACK_PRICE);
  inventory.addItem(new Item(WILLOW_BLACKJACK, 1));
}

/** The defensive route is under way: the first time round (911 = 2), or again after the offensive one. */
const defensiveOpen = (player) => get(player, "blackjacks") === 2 || get(player, "redo") === 1;

function sellerTalk(event) {
  const { player } = event; // found by the "Blackjack seller" hook: a multi-NPC, its event id is the resolved form
  if (!done("The Feud", player) || !get(player, "blackjacks")) return false;
  event.handled = true;
  if (scenes.isPlaying(player)) return true;
  const seller = event.npc;
  const blackjacks = get(player, "blackjacks");
  if (blackjacks === 1) {
    play(player, scene("bjProposal"), () => cunningMenu(player, seller));
  } else if (defensiveOpen(player) && get(player, "weapons") === 2) {
    // The report to Ali is due again, as it is after the offensive route (3170 t1257).
    // Settled with 911 itself, so closing the chat on an earlier line loses nothing.
    play(player, scene("bjFinishDefensive").flatMap((item) => (item[1] === "blackjacks" ? [["set", "redo", 0], ["set", "toldAli", 0], item] : [item])));
  } else if (defensiveOpen(player) && get(player, "urchinPaid")) {
    theft(player, seller);
  } else if (get(player, "redo")) {
    play(player, [...scene("bjAskAgain"), ...scene("bjCunning")], () => urchinCalls(player));
  } else if (blackjacks === 2) {
    play(player, scene("bjAskAgain"), () => cunningMenu(player, seller)); // 1003246 t1755-1766
  } else if (get(player, "toldAli")) {
    // Ali has asked for a different variety: 4 -> 3 is the captured knock-out; 3 -> 4 goes round the cunning plan again, and Ali keeps
    // the offensive stock until it is done, as he keeps the defensive one (ours).
    play(player, scene("bjAgain"), () => choose(player,
      blackjacks === 4 ? ["I bet you couldn't knock me out with your blackjack.", () => offensive(player, seller)]
        : ["Hmm... I'll have to think of a cunning plan.", () => play(player, scene("bjCunning"), () => { set(player, "redo", 1); urchinCalls(player); })],
      ["Hmmm... I'll get back to you on this.", () => say(player, [["player", "Hmmm... I'll get back to you on this."]])]));
  } else {
    say(player, wiki("bjSellerAfter"));
  }
  return true;
}

/** 100 gold after the Feud payment, otherwise the wiki's 300. */
function urchinPrice(player) {
  const paid = Number(player.getAttribute(FEUD_URCHIN)) === 1;
  return paid ? 100 : 300;
}

function urchinTalk(event) {
  const { player } = event;
  if (!done("The Feud", player) || get(player, "blackjacks") < 2) return false;
  if (scenes.isPlaying(player)) { event.handled = true; return true; }
  if (defensiveOpen(player) && get(player, "weapons") !== 2) {
    event.handled = true;
    const { ItemIdentifiers } = core();
    // Paid once: he only repeats the plan (the captured line after the payment, ours here).
    if (get(player, "urchinPaid")) return say(player, scene("bjUrchinPaid").slice(1), () => goToSeller(player)), true;
    const price = urchinPrice(player);
    const quote = price === 100 ? scene("bjUrchin").at(-1) : wiki("bjUrchinOwes")[0];
    play(player, [...scene("bjUrchin").slice(0, -1), quote], () => {
      if (player.getInventory().getAmount(ItemIdentifiers.COINS) < price) return say(player, wiki("bjUrchinBroke"));
      choose(player,
        ["Woah! That's far too much.", () => say(player, [["player", "Woah! That's far too much."]])],
        // The coins go as the player's line is continued (1003246 t1837, 3170 t725).
        ["Fair enough, here you go.", () => say(player, scene("bjUrchinPaid").slice(0, 1), () => {
          if (player.getInventory().getAmount(ItemIdentifiers.COINS) < price) return say(player, wiki("bjUrchinBroke"));
          player.getInventory().deleteNumber(ItemIdentifiers.COINS, price);
          set(player, "urchinPaid", 1);
          say(player, scene("bjUrchinPaid").slice(1), () => goToSeller(player));
        })]);
    });
    return true;
  }
  event.handled = true;
  say(player, wiki("bjUrchinAfter"));
  return true;
}

// --------------------------------------------------------------- the clothes errand (rsprox 3170, 549)

/** Slots of real (not preset) items of this id: [[slot, amount]]. */
function realSlots(player, id) {
  const slots = [];
  player.getInventory().getItems().forEach((item, slot) => {
    if (item && item.getId() === id && item.isPresetItem?.() !== true) slots.push([slot, item.getAmount()]);
  });
  return slots;
}
const sum = (slots) => slots.reduce((total, [, amount]) => total + amount, 0);

/** Wiki: three pots of dye of any colour, or three pelts of one kind (cowhide, grey wolf fur, snakeskin, bear fur, wool). */
function materials(player, kind) {
  const { ItemIdentifiers: I } = core();
  const taken = [];
  if (kind !== "pelts") {
    const dyes = [I.RED_DYE, I.YELLOW_DYE, I.BLUE_DYE, I.ORANGE_DYE, I.GREEN_DYE, I.PURPLE_DYE, I.BLACK_DYE, I.PINK_DYE];
    let need = 3;
    for (const id of dyes) for (const [slot, amount] of realSlots(player, id)) if (need > 0) { const use = Math.min(amount, need); taken.push([slot, use]); need -= use; }
    if (need === 0) return { kind: "dye", taken };
    taken.length = 0;
  }
  if (kind !== "dye") {
    for (const id of [I.COWHIDE, I.GREY_WOLF_FUR, I.SNAKESKIN, I.SNAKESKIN_2, I.BEAR_FUR, I.WOOL]) {
      const slots = realSlots(player, id);
      if (sum(slots) >= 3) {
        let need = 3;
        for (const [slot, amount] of slots) if (need > 0) { const use = Math.min(amount, need); taken.push([slot, use]); need -= use; }
        return { kind: "pelts", taken };
      }
    }
  }
  return null;
}

/** Sends the player away from Siamun with no materials; `kind` is what he has asked for. */
function noMaterials(player, kind) {
  const again = kind === "pelts" ? scene("siaPeltsAgain") : wiki("siaWhatAgain"); // 1003246 t2741; the Wiki has only the dyes' answer
  play(player, scene("siaNo"), () => choose(player,
    ["Umm... What do you need again?", () => say(player, again)],
    ["Ok.", () => say(player, wiki("siaOkOnly"))]));
}

/**
 * After "Unless you've got the materials on you?": the player's "Yup", and only when that line is continued are the materials looked
 * at again, taken from where they are then, and the outfit set (3170 t1063: the varbit comes with the line after "Yup"). Items
 * dropped or moved while the lines play are therefore never paid for twice or taken from a slot that now holds something else.
 * `kind` limits what he asks for.
 */
function checkMaterials(player, kind, yup, thanks) {
  if (!materials(player, kind)) return noMaterials(player, kind);
  play(player, yup, () => {
    const found = materials(player, kind);
    if (!found) return noMaterials(player, kind);
    for (const [slot, amount] of found.taken) player.getInventory().deleteAtSlot(slot, amount);
    const outfit = found.kind === "dye" ? 3 : 4;
    set(player, "clothes", outfit);
    set(player, "garments", 0); // either way: Ali has to report on the new outfit before Siamun offers the next switch
    play(player, [["box", found.kind === "dye" ? scene("messages").giveDye : scene("messages").givePelts], ...thanks]);
  });
}

/** The "What do you mean by animal pelt?" / "Ok, I'll get you the materials." menu. */
function materialsMenu(player, kind, ok, yup, thanks) {
  choose(player,
    ["What do you mean by animal pelt?", () => play(player, [scene("siaWhatPelt")[0], scene("siaWhatPelt")[1], ["set", "clothes", Math.max(2, get(player, "clothes"))], ...scene("siaWhatPelt").slice(2)], () => checkMaterials(player, kind, yup, thanks))],
    ["Ok, I'll get you the materials.", () => play(player, [["set", "clothes", Math.max(2, get(player, "clothes"))], ...ok], () => checkMaterials(player, kind, yup, thanks))]);
}

function siamunTalk(event) {
  const { player, npcId } = event;
  if (npcId !== SIAMUN || !done("The Feud", player) || !get(player, "clothes")) return false;
  event.handled = true;
  const clothes = get(player, "clothes");
  if (clothes === 1) {
    play(player, scene("siaFirst"), () => materialsMenu(player, "any", scene("siaOkMaterials"), scene("siaYup"), scene("siaThanks")));
  } else if (clothes === 2) {
    play(player, wiki("siaTwo"), () => checkMaterials(player, "any", scene("siaYup"), scene("siaThanks")));
  } else if (!get(player, "garments")) {
    say(player, scene("siaAfter"));
  } else if (clothes === 3) {
    play(player, scene("siaDesertAsk"), () => materialsMenu(player, "pelts", scene("siaDesertOk"), scene("siaYupDesert"), scene("siaThanksDesert")));
  } else {
    // Dyes need no explaining: straight on, with no menu (1003246 t3444-3452).
    play(player, [...scene("siaDyeAsk"), ...scene("siaDesertOk")], () => checkMaterials(player, "dye", scene("siaYupDesert"), scene("siaThanksDesert")));
  }
  return true;
}

function talkTo(event) {
  const { player, npcId } = event;
  if (npcId !== ALI || !done("The Feud", player)) return false;
  event.handled = true;
  talkingTo.set(player, event.npc);
  if (get(player, "runes") >= 2 || get(player, "blackjacks") >= 3 || get(player, "clothes") >= 3) returnVisit(player);
  else if (started(player)) again(player);
  else introduction(player);
  return true;
}

module.exports = {
  name: "RogueTrader",
  description: "Ali Morrisane's Rogue Trader errands after The Feud (runes, blackjacks, clothes) that unlock his stock and cheaper magic carpets.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    api.persistAttribute(STATE, {});
    shops = Shops.attach(api);
    runedoku = Runedoku.attach(api, { clicked: lockGives, opened: solvedPuzzle });
    scenes = Scenes.attach(api, { lineOf });
    api.onNpcInteraction("Ali Morrisane", { "Talk-to": talkTo, Trade: trade });
    // Using the Al Kharid flyer on Ali after the errands: his expired-voucher talk.
    api.onItemOnNpc((event) => {
      const { player, itemId } = event;
      const npcId = event.target?.getContentId?.(player) ?? event.npcId ?? event.target?.getId?.();
      if (!player || npcId !== ALI || itemId !== core().ItemIdentifiers.AL_KHARID_FLYER || !allDone(player)) return;
      event.handled = QuestRuntime.startTranscript(api, player, npcId, "Ali Morrisane",
        "standard-dialogue-after-completing-rogue-trader-using-an-al-kharid-flyer-on-ali-morrisane", null, event.target ?? event.npc ?? null) !== false;
    });
    api.onNpcInteraction("Aubury", { "Talk-to": auburyTalk });
    api.onNpcInteraction("Blackjack seller", { "Talk-to": sellerTalk, Trade: sellerTrade });
    api.onNpcInteraction("Street urchin", { "Talk-to": urchinTalk });
    api.onNpcInteraction("Siamun", { "Talk-to": siamunTalk });
    api.onCustomEvent("npc-dialogue:hook", onHook);
    api.onCustomEvent("npc-dialogue:action", aliAction);
    api.onCustomEvent("npc-dialogue:choice", merchantAsked);
    api.onNpcDialogueCondition(aliCondition);
    api.onPlayerLogin(syncVarbits);
    api.onCustomEvent("shop:sell-price", (request) => {
      // Ali pays half the value for runes, in his casket, elemental and other-runes shops (Wiki: buymultiplier=500).
      if (!shops.isRuneShop(request.shopId)) return;
      const price = shops.sellPrice(request.itemId);
      if (price !== null) request.price = price;
    });
    api.onCustomEvent("rogue-trader:cheap-flights", (query) => { if (get(query.player, "cheapflights")) query.cheap = true; });
  },
};
