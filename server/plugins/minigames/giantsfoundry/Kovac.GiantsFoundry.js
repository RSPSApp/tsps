"use strict";

/**
 * Kovac (11472, shown by kovac_multi 11560 once Sleeping Giants is complete): commissions and
 * his Talk-to.
 *
 * - Talk-to plays the Wiki's "Transcript:Kovac" (npc-dialogues.json). This unit answers its
 *   "has a commission" conditions and fills in its "[sword style]" blanks; the "Make [sword
 *   style] sword." line hands out the commission it names.
 * - Commission (op4) gives one straight away (rsprox captures: commission_word_1/2 are set on
 *   the click's tick, then "Make <col=ef1020>Light Spiked</col> sword.").
 *
 * - Hand-in (op3), as captured (recording 101): "Hmm... sword look good. Hand over.", then on
 *   continuing "Kovac deposits 46,020 coins into your bank as payment.", the reputation varp,
 *   the preform and commission varbits clear, the preform leaves the player's hands, jingle
 *   293, the HUD closes and a message box reports the sword; after it the game message "Total
 *   swords made in the Giants Foundry: 31" and "Receive another commission?" (Yes./No.).
 *   Rewards are the Wiki's: XP (floor(q^2/73) + floor(1.5q) + 1) * 30, twice that in coins, the
 *   quality in Foundry Reputation and half the run energy back; a ruined sword gives 30 XP and
 *   60 coins.
 *
 * A commission is two words from enum 4372 on different axes: the first Broad, Narrow, Heavy
 * or Light, the second Heavy, Light, Flat or Spiked (the twelve pairs live OSRS hands out).
 */

const Shared = require("./Shared.GiantsFoundry");
const Preform = require("./Preform.GiantsFoundry");

const WORDS_ENUM = 4372;
const WORD = { NARROW: 1, LIGHT: 2, FLAT: 3, BROAD: 4, HEAVY: 5, SPIKED: 6 };
const FIRST_WORDS = [WORD.BROAD, WORD.NARROW, WORD.HEAVY, WORD.LIGHT];
const SECOND_WORDS = [WORD.HEAVY, WORD.LIGHT, WORD.FLAT, WORD.SPIKED];
/** Each word's axis: Broad-Narrow, Heavy-Light, Spiked-Flat. */
const AXIS = { 1: 0, 4: 0, 2: 1, 5: 1, 3: 2, 6: 2 };
const STYLE_COLOUR = "ef1020";
const STYLE_PLACEHOLDER = "[sword style]";

/** "Transcript:Kovac" conditions, by step id. */
const CONDITION = {
  NO_COMMISSION: ["Hponlh", "Gf7nCm"],
  HAS_COMMISSION: ["JVpUXP", "n4UTPI", "AGlqvx"],
};

/** Kovac's calm chat head for a line of one row (rsprox.com a8ee79f581054a2ea9b9326e10e70dcf ticks 1153, 1161 and 2705). */
const ONE_ROW_HEAD = 588;
const COMMISSION_STARTED = "commissionStarted";
const TUTORIAL = "tutorial";
const FIELD = { SWORDS: "swordsMade", BEST: "best" };
const JINGLE_HAND_IN = 293;
const FINISHED_SWORD_JINGLE_LENGTH_MS = 5000; // rsprox.com a8ee79f581054a2ea9b9326e10e70dcf t3299
const RUINED_REWARD = { xp: 30, coins: 60 };
const RUN_ENERGY_BACK = 50;
const MAX_COMPLETION = 1000;
const COINS = 995;
const COLLECTION_LOG_CATEGORY = "Giants' Foundry";

/** Every pair Kovac can ask for: the two words never share an axis. */
const PAIRS = FIRST_WORDS.flatMap((first) =>
  SECOND_WORDS.filter((second) => AXIS[first] !== AXIS[second]).map((second) => [first, second]));

function wordName(word) {
  const { CacheDefinitions } = Shared.core();
  return String(CacheDefinitions.getEnumValues(WORDS_ENUM).get(word) ?? "");
}

function words(player) {
  return [Shared.get(player, Shared.VARBIT.COMMISSION_WORD_1), Shared.get(player, Shared.VARBIT.COMMISSION_WORD_2)];
}

function hasCommission(player) {
  return words(player)[0] !== 0;
}

/** "Light Spiked", coloured as Kovac says it. */
function style(player) {
  const [first, second] = words(player);
  return `<col=${STYLE_COLOUR}>${wordName(first)} ${wordName(second)}</col>`;
}

/** Hands out a new commission and starts its timer (the hand-in reports the time taken). */
function giveCommission(player, pair = PAIRS[Math.floor(Math.random() * PAIRS.length)]) {
  Shared.set(player, Shared.VARBIT.COMMISSION_WORD_1, pair[0]);
  Shared.set(player, Shared.VARBIT.COMMISSION_WORD_2, pair[1]);
  Shared.setField(player, COMMISSION_STARTED, Date.now());
}

function clearCommission(player) {
  Shared.set(player, Shared.VARBIT.COMMISSION_WORD_1, 0);
  Shared.set(player, Shared.VARBIT.COMMISSION_WORD_2, 0);
  Shared.setField(player, COMMISSION_STARTED, null);
  Shared.setField(player, TUTORIAL, null);
}

/** Sleeping Giants hands out its Flat Broad commission ("giants-foundry:start-commission"). */
function startQuestCommission({ player, words: pair, tutorial }) {
  if (!player || !Array.isArray(pair) || hasCommission(player)) return;
  giveCommission(player, pair);
  if (tutorial) Shared.setField(player, TUTORIAL, true);
}

/** The quest takes its finished sword ("giants-foundry:discard-preform"). */
function discardPreform({ player, preserveQuality = false }) {
  if (player) clearPreform(player, preserveQuality);
}

/** The new commission's line, handing it out first. */
function commissionLine(player) {
  giveCommission(player);
  return `Make ${style(player)} sword.`;
}

const { taken } = require("../../world/Landing");
const CHAT_TARGET = (162 << 16) | 568;
const PRAYERS = 541, EMOTES = 216, RUN_TOGGLE = 173;
const talks = new Map();
const BUSY = 12393;

// Both recorded finished swords raise busy one cycle after Hand-in, including
// the fast Continue at t3299. A later write, even of the same value, owns it.
function startBusyTimer(player) {
  const talk = talks.get(player);
  talk.opened = Shared.tick();
  talk.initialWrites = player.getPacketSender().getBusyWrites();
}

function hold(player, talk) {
  if (talk.opened == null || Shared.tick() === talk.opened || talk.writes != null) return;
  const sender = player.getPacketSender();
  if (sender.getBusyWrites() !== talk.initialWrites || sender.getVarbit(BUSY)) return;
  sender.sendVarbit(BUSY, 1);
  talk.writes = sender.getBusyWrites();
}

function interrupts(player, packet) {
  if (!packet) return false;
  if (["move", "emote", "interface_close", "dialogue_amount", "dialogue_input"].includes(packet.type)) return true;
  if (packet.type === "varp_transmit") return packet.varpId === RUN_TOGGLE;
  if (packet.type !== "widget_action") return false;
  const { groupId, childId, buttonNum } = packet;
  return groupId === EMOTES ||
    (groupId === PRAYERS && Shared.core().PrayerHandler.prayerIdForChild(childId, player) !== null) ||
    player.getQuickPrayers().constructor.isToggleClick(groupId, childId, buttonNum);
}

function rememberBox(player, talk) {
  const sender = player.getPacketSender();
  talk.opens = sender.getInterruptibleInterfaceOpens();
  talk.mount = sender.getSubInterfaceAt(CHAT_TARGET);
  talk.continued = false;
}

function begin(player, owner, cancel) {
  const talk = { owner, cancel, tile: player.getLocation().clone(), serial: player.getTeleportSerial(),
    windows: player.getInterfaceOpens(), movement: player.getMovementQueue().getBlockMovementGeneration() };
  rememberBox(player, talk);
  talks.set(player, talk);
  return talk;
}

function retire(player) {
  const talk = talks.get(player);
  if (!talk) return;
  talks.delete(player);
  const sender = player.getPacketSender();
  if (talk.writes != null && sender.getBusyWrites() === talk.writes) sender.sendVarbit(BUSY, 0);
  if (talk.mount || !sender.getSubInterfaceAt(CHAT_TARGET)) sender.closeChatboxFor(talk.owner, talk.mount);
  const manager = player.getDialogueManager();
  if (manager.getOwner() === talk.owner) manager.reset();
  talk.cancel?.();
}

function check({ player, packet, targetUid }) {
  const talk = talks.get(player);
  if (!talk) return false;
  const sender = player.getPacketSender(), queue = player.getMovementQueue();
  const mount = sender.getSubInterfaceAt(CHAT_TARGET);
  const same = sender.getChatboxOwner() === talk.owner;
  // Named playback presents its next line under the same owner after a Continue.
  // A direct remount emits interface:opened and never qualifies.
  if (talk.cancel && talk.continued && same && targetUid == null &&
      sender.getInterruptibleInterfaceOpens() === talk.opens + 1 &&
      (!mount || mount.groupId === sender.getChatboxGroupId())) rememberBox(player, talk);
  if ((talk.writes != null && sender.getBusyWrites() !== talk.writes) ||
      !same || talk.mount !== mount || sender.getInterruptibleInterfaceOpens() !== talk.opens ||
      player.getInterfaceOpens() !== talk.windows || sender.hasInputPrompt() || interrupts(player, packet) ||
      !player.isRegistered() || player.isLoggingOut() || taken(player) || player.getForceMovement() ||
      player.getUpdateFlag().flagged(Shared.core().Flag.FORCED_MOVEMENT) ||
      queue.size() || queue.getBlockMovementGeneration() !== talk.movement ||
      player.getTeleportSerial() !== talk.serial || !player.getLocation().equals(talk.tile) ||
      !Shared.inRoom(player.getLocation())) {
    retire(player);
    return false;
  }
  hold(player, talk);
  if (talk.declined != null) {
    if (Shared.tick() !== talk.declined) retire(player);
    return false;
  }
  if (packet?.type === "dialogue_continue") talk.continued = true;
  return true;
}

function tick(player) {
  check({ player });
}

function leave({ player }) {
  retire(player);
}

function shutdown() {
  for (const player of talks.keys()) retire(player);
}

function talkTo({ player, npc, npcId }) {
  if (!isKovac(npcId)) return false;
  retire(player);
  let talk;
  function beforeSelect() {
    return !!talk && talks.get(player) === talk && check({ player });
  }
  const request = { player, npc, npcId, variant: "standard-dialogue", beforeSelect, handled: false };
  Shared.api().emitCustomEvent("npc-dialogue:start", request);
  const owner = player.getPacketSender().getChatboxOwner();
  if (request.handled && owner) talk = begin(player, owner, request.cancel);
  return request.handled;
}

function show(player, line, next) {
  const { DialogueChainBuilder, ActionDialogue } = Shared.core();
  const talk = talks.get(player);
  function advance() {
    if (talks.get(player) !== talk || !check({ player })) return;
    if (next) next();
    else retire(player);
  }
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    line, new ActionDialogue(1, { execute: advance }),
  ), talk.owner);
  rememberBox(player, talk);
}

function say(player, text, next, expression) {
  // Direct Commission and t1153, 1161 and 3298 use the map NPC, with its transformed name.
  const npc = talks.get(player).opened != null ? Shared.NPC.KOVAC_MULTI : Shared.NPC.KOVAC;
  show(player, new (Shared.core().NpcDialogue)(0, npc, text, Shared.NPC.KOVAC_NAME, expression), next);
}

function nameCommission(player) {
  say(player, commissionLine(player), null, ONE_ROW_HEAD);
}

/** Wiki: XP for a sword of quality q (30 at 0, 25,230 at 199). */
function swordXp(quality) {
  return (Math.floor((quality * quality) / 73) + Math.floor(1.5 * quality) + 1) * 30;
}

/** "52m 10s", or with hours "1h 2m 3s". */
function duration(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return hours > 0 ? `${hours}h ${minutes}m ${seconds}s` : `${minutes}m ${seconds}s`;
}

function formatNumber(value) {
  return Math.round(value).toLocaleString("en-US");
}

/** The personal best is the highest quality, the quicker sword breaking a tie. */
function better(a, b) {
  if (!b) return true;
  return a.quality > b.quality || (a.quality === b.quality && a.ms < b.ms);
}

function isUltimateIronman(player) {
  const query = { player, mode: "none" };
  Shared.api().emitCustomEvent("ironman:mode", query);
  return query.mode === "ultimate";
}

/** Kovac pays into the bank (Ultimate Ironmen into the inventory, Wiki). */
function pay(player, coins) {
  const { Bank, Item, ItemOnGroundManager } = Shared.core();
  // The search results have room whatever the bank holds, and are never saved.
  const bank = isUltimateIronman(player) ? null : player.getBanks?.()
    .find((tab, index) => index !== Bank.BANK_SEARCH_TAB_INDEX && (tab?.getFreeSlots?.() > 0 || tab?.contains?.(COINS)));
  const banked = bank ? bank.getAddableAmount(new Item(COINS, coins)) : 0;
  if (banked > 0) {
    bank.add(new Item(COINS, banked), true);
    bank.refreshItems?.();
    player.sendMessage(`Kovac deposits ${formatNumber(banked)} coins into your bank as payment.`);
  }
  const rest = coins - banked;
  if (rest === 0) return;
  // Ours, with its line: the Wiki does not say what live does with pay there is no room for.
  const carried = player.getInventory().getAddableAmount(new Item(COINS, rest));
  if (carried > 0) player.getInventory().adds(COINS, carried);
  if (carried < rest) {
    ItemOnGroundManager.registerLocation(player, new Item(COINS, rest - carried), player.getLocation().clone());
    const what = banked + carried > 0 ? "the rest of your payment" : "your payment";
    player.sendMessage(`You don't have enough inventory space, so ${what} has been placed on the ground.`);
  }
  player.getInventory().refreshItems();
}

/** Clears the finished preform and its commission. */
function clearPreform(player, preserveQuality = false) {
  Shared.stopWork(player);
  Preform.unequip(player);
  const cleared = [Shared.VARBIT.PREFORM_DIFFICULTY, Shared.VARBIT.COMPLETION, Shared.VARBIT.PREFORM_STORED];
  if (!preserveQuality) cleared.push(Shared.VARBIT.PREFORM_QUALITY, Shared.VARBIT.PREFORM_START_QUALITY);
  for (const varbit of cleared) {
    Shared.set(player, varbit, 0);
  }
  clearCommission(player);
}

function validHandIn(player) {
  const [first, second] = words(player);
  const q = Shared.get(player, Shared.VARBIT.PREFORM_QUALITY);
  return Number.isInteger(q) && q >= 0 && q <= 199 &&
    PAIRS.some(([a, b]) => a === first && b === second);
}

function handOver(player, swordInHand) {
  const weapon = player.getEquipment().get(Shared.core().Equipment.WEAPON_SLOT);
  if (weapon !== swordInHand.weapon || !Shared.wornPreform(player) || weapon.getAmount() !== 1 ||
      !validHandIn(player) || words(player).some((word, i) => word !== swordInHand.words[i]) ||
      Shared.field(player, COMMISSION_STARTED) !== swordInHand.started ||
      Shared.get(player, Shared.VARBIT.PREFORM_STORED) ||
      Shared.get(player, Shared.VARBIT.PREFORM_QUALITY) !== swordInHand.quality ||
      (swordInHand.quality > 0 && Shared.get(player, Shared.VARBIT.COMPLETION) < MAX_COMPLETION)) {
    retire(player);
    return;
  }
  const quality = Shared.get(player, Shared.VARBIT.PREFORM_QUALITY);
  const ruined = quality <= 0;
  const started = Number(Shared.field(player, COMMISSION_STARTED, Date.now()));
  const ms = Date.now() - started;
  const xp = ruined ? RUINED_REWARD.xp : swordXp(quality);
  const coins = ruined ? RUINED_REWARD.coins : xp * 2;
  clearPreform(player);
  pay(player, coins);
  const award = { player, minigame: "giants-foundry", points: quality };
  Shared.api().emitCustomEvent("minigame:points", award);
  Shared.setReputation(player, Shared.reputation(player) + award.points);
  Shared.addXp(player, "SMITHING", xp);
  player.setRunEnergy(Math.min(100, player.getRunEnergy() + RUN_ENERGY_BACK));
  player.getPacketSender().sendRunStatus?.();
  player.getPacketSender().sendJingle(JINGLE_HAND_IN, ruined ? 0 : FINISHED_SWORD_JINGLE_LENGTH_MS);
  const swords = (Number(Shared.field(player, FIELD.SWORDS, 0)) || 0) + 1;
  Shared.setField(player, FIELD.SWORDS, swords);
  const sword = { quality, ms };
  const previous = Shared.field(player, FIELD.BEST, null);
  const best = better(sword, previous) ? sword : previous;
  Shared.setField(player, FIELD.BEST, best);
  const report = [
    `Sword completed in: ${duration(ms)} at quality: ${quality}`,
    `Best completed in: ${duration(best.ms)} at quality: ${best.quality}`,
    `You're awarded: ${xp} Smithing XP and ${formatNumber(coins)} coins.`,
    `Total swords made in the Giants Foundry: ${swords}`,
  ].join("<br>");
  show(player, new (Shared.core().StatementDialogue)(0, report), () => {
    player.sendMessage(`Total swords made in the Giants Foundry: ${swords}`);
    offerCommission(player, "Receive another commission?");
  });
  Shared.api().emitCustomEvent("giants-foundry:sword-handed-in", { player, quality, swords });
}

function offerCommission(player, title) {
  const talk = talks.get(player);
  const pairs = ["Yes.", () => nameCommission(player), "No.", () => retire(player)];
  function beforeSelect(index) {
    if (talks.get(player) !== talk || !check({ player })) return false;
    // No at t3304 leaves the menu up until t3305.
    if (index === 1 && talk.opened != null) {
      talk.declined = Shared.tick();
      return false;
    }
    if (!hasCommission(player)) return true;
    retire(player);
    return false;
  }
  player.getPacketSender().withChatboxOwner(talk.owner, () =>
    Shared.core().MultiChatboxPrompt.showPrompt("GiantsFoundry", player, title, pairs, beforeSelect));
  rememberBox(player, talk);
}

function handIn({ player }) {
  retire(player);
  begin(player, {});
  if (!hasCommission(player)) {
    say(player, "You no sword to hand over. I give new commission if want?",
      () => offerCommission(player, "Receive new commission?"));
    return;
  }
  if (!Shared.wornPreform(player)) {
    say(player, `You no sword to hand over. Kovac give commission already. Go make me ${style(player)} sword.`);
    return;
  }
  if (!validHandIn(player)) return retire(player);
  const ruined = Shared.get(player, Shared.VARBIT.PREFORM_QUALITY) <= 0;
  if (!ruined && Shared.get(player, Shared.VARBIT.COMPLETION) < MAX_COMPLETION) {
    say(player, "Hmm... sword not finished yet. Keep working.", null, ONE_ROW_HEAD);
    return;
  }
  if (!ruined) startBusyTimer(player);
  const swordInHand = {
    weapon: player.getEquipment().get(Shared.core().Equipment.WEAPON_SLOT),
    words: words(player), started: Shared.field(player, COMMISSION_STARTED),
    quality: Shared.get(player, Shared.VARBIT.PREFORM_QUALITY),
  };
  if (ruined) say(player, "Sword no good. Give it here.", () => handOver(player, swordInHand));
  else say(player, "Hmm... sword look good. Hand over.", () => handOver(player, swordInHand), ONE_ROW_HEAD);
}

function swordCount(request) {
  if (request.category === COLLECTION_LOG_CATEGORY) request.count = Number(Shared.field(request.player, FIELD.SWORDS, 0)) || 0;
}

function commission({ player }) {
  retire(player);
  begin(player, {});
  startBusyTimer(player);
  if (hasCommission(player)) {
    say(player, `Kovac give commission already. Go make me ${style(player)} sword.`);
    return;
  }
  nameCommission(player);
}

function isKovac(npcId) {
  return npcId === Shared.NPC.KOVAC;
}

function answerCondition({ npcId, player, stepId }) {
  if (!isKovac(npcId)) return null;
  if (CONDITION.NO_COMMISSION.includes(stepId)) return !hasCommission(player);
  if (CONDITION.HAS_COMMISSION.includes(stepId)) return hasCommission(player);
  return null;
}

/** Fills "[sword style]"; the first line that names a new commission hands it out. */
function fillStyle(request) {
  if (!isKovac(request.npcId) || typeof request.text !== "string" || !request.text.includes(STYLE_PLACEHOLDER)) return;
  if (!hasCommission(request.player) && /^Make \[sword style\] sword\.$/.test(request.text)) {
    request.text = commissionLine(request.player);
    return;
  }
  request.text = request.text.split(STYLE_PLACEHOLDER).join(style(request.player));
}

module.exports = function attachKovac(api) {
  Shared.onTick(tick);
  api.onPlayerLogout(leave);
  api.onServerShutdown(shutdown);
  api.onCustomEvent("player:input", check);
  api.onCustomEvent("interface:opened", check);
  api.onCustomEvent("giants-foundry:leave", leave);
  api.onNpcInteraction(Shared.NPC.KOVAC_NAME, { "Talk-to": talkTo, Commission: commission, "Hand-in": handIn });
  api.onCustomEvent("collection-log:category-count", swordCount);
  api.onCustomEvent("giants-foundry:start-commission", startQuestCommission);
  api.onCustomEvent("giants-foundry:discard-preform", discardPreform);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", fillStyle);
};

Object.assign(module.exports, {
  WORD, PAIRS, swordXp, duration, better, words, hasCommission, style, giveCommission, clearCommission, commissionLine, wordName,
  COMMISSION_STARTED,
});
