/**
 * Yama's contracts (docs/yama.md, "Contracts"; Wiki: Yama#Contracts; rsprox 799, 3347, 3386, 3389,
 * 3431, 800). Their rules are data (data/yama.json contracts): Common.rulesFor lays a contract's
 * over the plain fight's and the fight's units read them. This unit is the rest:
 * - Read (captured): the contract's terms and reward on yama_contract.
 * - Signing (captured): a contract used on Yama plays the transcript's "any contract" talk; at
 *   its "Yes." the contract burns up with the captured message, Yama says "Good luck." and the
 *   fight starts as a Challenge does. Oathplate Acquisition first asks for the piece on the
 *   skillmulti menu (mode 33) and confirms it in an item box.
 * - The overlay (captured): yama_contract_fight on the atmosphere overlay with the contract and
 *   its model, sent again 8 ticks after each fade of the Judge's trips (the fade uses the same
 *   slot); closed with "<contract>, fulfilled." on the kill, or when the fight ends otherwise.
 * - What the contract does to the challenger: protection prayers going off, run energy draining,
 *   halved range, halved or no healing, the prayer bonus's effects, Wretched Strength, enhanced
 *   special attacks.
 * - The reward in place of his loot, the contract dropped again where the Wiki says so, and the
 *   Purifying sigil made from its five pieces.
 * A contract is spent at signing: a death or an escape loses it (captured, Wiki).
 */
const Common = require("./Common.Yama");
const Hits = require("./Hits.Yama");

const SIGNING_VARIANT = "using-items-on-yama-any-contract";
const VICTORIES_CONDITION = "defeated at least";
const OATHPLATE_CONDITION = "contract of oathplate acquisition";
const PIECE_PROMPT = "Which piece of oathplate would you like to receive?";
const PICKED_LINE = /^You picked (Oathplate \w+), are you sure\?$/;
const WANT_OPTION = /^Yes, I want the (Oathplate \w+)\.$/;
const BURN_LINE = /^The \[contract name\] burns up/;
/** skillmulti_setup's first argument for the piece menu (rsprox 3347). */
const PIECE_MENU_MODE = 33;
const PET_SOURCE = "yama:contract-of-familiar-acquisition";
const FULL_ENERGY_UNITS = 10000;

const list = () => Common.data.contracts.list;
const sessionOf = (player) => require("./Domain.Yama").sessionOf(player);
const isThrone = (npcId) => npcId === Common.data.npcs.throne || npcId === Common.data.npcs.throneYama;

/** [key, contract] of a contract item, or null. */
function byItem(itemId) {
  return Object.entries(list()).find(([, contract]) => contract.item === itemId) ?? null;
}

/** The player's contract fight still running, or null. */
function fightOf(player) {
  const fight = player?.isPlayer?.() ? sessionOf(player)?.fight : null;
  return fight?.contract && !fight.stopped && !fight.over ? fight : null;
}

// ------------------------------------------------------------------ Read

function read({ player, itemId }) {
  const contract = byItem(itemId)?.[1];
  if (!contract) return false;
  const { read: layout } = Common.data.contracts;
  const sender = player.getPacketSender();
  layout.terms.forEach((component, i) => sender.sendString(contract.terms[i] ?? "", (layout.interface << 16) | component));
  sender.sendString(contract.rewardText, (layout.interface << 16) | layout.reward);
  sender.sendInterface(layout.interface);
  return true;
}

// ------------------------------------------------------------------ signing

/** A contract used on Yama on his throne: the transcript's talk, for the contract in hand. */
function useOnThrone(event) {
  const { player, target, npcId, itemId } = event;
  const found = byItem(itemId);
  if (!found || !isThrone(npcId)) return;
  const session = sessionOf(player);
  if (!session || target?.__yamaSession !== session || session.fight) return;
  event.handled = true;
  player.getMovementQueue().reset();
  player.setPositionToFace(target.getLocation());
  // Ours: no recording holds a contract out before Yama's own is signed (they drop from him).
  const Throne = require("./Throne.Yama");
  if (!Throne.signed(player)) {
    Throne.offerFirst(player, target);
    return;
  }
  session.signing = { key: found[0], item: itemId, choice: null };
  Common.api.emitCustomEvent("npc-dialogue:start", {
    player, npc: target, npcId: Common.data.npcs.throneYama, variant: SIGNING_VARIANT, handled: false,
  });
}

/** The signing still under way for this conversation, or null. */
function signingOf(player, npcId) {
  if (!isThrone(npcId)) return null;
  const session = sessionOf(player);
  return session?.signing && !session.fight ? session : null;
}

function answerCondition({ player, npcId, text }) {
  const session = signingOf(player, npcId);
  if (!session) return null;
  const prose = String(text);
  if (prose.includes(VICTORIES_CONDITION)) {
    return Common.count(player, Common.SUCCESS_COUNT_ATTRIBUTE) >= Common.data.contracts.messages.victories;
  }
  if (prose.includes(OATHPLATE_CONDITION)) return Boolean(list()[session.signing.key].choice);
  return null;
}

/** The oathplate piece is asked on the skillmulti menu (captured), then the talk carries on from that option. */
function askPiece(notice) {
  const { player, npcId } = notice;
  const session = signingOf(player, npcId);
  if (!session || notice.prompt !== PIECE_PROMPT) return;
  const pieces = list()[session.signing.key].choice ?? [];
  if (!pieces.length) return;
  notice.handled = true;
  const options = notice.options;
  const { CreationMenu } = Common.core;
  player.getPacketSender().sendCreationMenu(new CreationMenu(PIECE_PROMPT, pieces.map(([item]) => item), {
    execute: (chosen) => {
      const index = pieces.findIndex(([item]) => item === chosen);
      if (index < 0 || signingOf(player, npcId) !== session) return;
      player.getPacketSender().sendInterfaceRemoval();
      confirmPiece(session, options, pieces[index]);
    },
  }, { mode: PIECE_MENU_MODE, maxAmount: 1, lastAmount: 1 }));
}

/** The transcript from the piece's option on: the "are you sure?" box, and "Yes" to the burning. */
function confirmPiece(session, options, [, optionText]) {
  const option = options.find((entry) => entry.text === optionText);
  const { player, throne } = session;
  if (!option || !throne) return;
  Common.api.emitCustomEvent("npc-dialogue:start", {
    player, npc: throne, npcId: Common.data.npcs.throneYama, variant: SIGNING_VARIANT, handled: false,
    select: (steps) => [...option.steps, ...burning(steps)],
  });
}

/** The branch of the variant that ends in the contract burning up (its first "Yes."), and where in it. */
function burnBranch(steps) {
  for (const step of steps ?? []) {
    for (const branch of [step.steps, ...(step.options ?? []).map((option) => option.steps)]) {
      if (!Array.isArray(branch)) continue;
      const at = branch.findIndex((entry) => entry.type === "message" && BURN_LINE.test(String(entry.text)));
      if (at >= 0) return { branch, at };
      const deeper = burnBranch(branch);
      if (deeper) return deeper;
    }
  }
  return null;
}

/** The variant's steps from the contract burning up on (where its "continue" jumps lead). */
function burning(steps) {
  const found = burnBranch(steps);
  return found ? found.branch.slice(found.at) : [];
}

/**
 * "Yes." to "Sign the contract?". The transcript writes every later "Yes." as "same as above";
 * the page has other contracts' "Yes." above it too (his first contract's), so the talk is sent
 * on into this variant's own.
 */
function agree(choice) {
  const { player, npc, npcId } = choice;
  const session = signingOf(player, npcId);
  const { signLine, yes } = Common.data.contracts.messages;
  if (!session || choice.prompt !== signLine || choice.option !== yes) return;
  choice.end = true;
  Common.api.emitCustomEvent("npc-dialogue:start", {
    player, npc: npc ?? session.throne, npcId: Common.data.npcs.throneYama, variant: SIGNING_VARIANT, handled: false,
    select: (steps) => burnBranch(steps)?.branch ?? [],
  });
}

function followChoice(choice) {
  agree(choice);
  const { player, npcId, option } = choice;
  const session = signingOf(player, npcId);
  const wanted = session && WANT_OPTION.exec(String(option));
  if (!wanted) return;
  const piece = (list()[session.signing.key].choice ?? []).find(([, , name]) => name.toLowerCase() === wanted[1].toLowerCase());
  if (piece) session.signing.choice = piece[0];
}

/** The transcript's messages: the piece's item box, and the contract burning up, where the fight starts. */
function followMessages(message) {
  const { player, npcId } = message;
  if (message.kind !== "message") return;
  const session = signingOf(player, npcId);
  if (!session) return;
  const text = String(message.text ?? "");
  const picked = PICKED_LINE.exec(text);
  if (picked) {
    const piece = (list()[session.signing.key].choice ?? []).find(([, , name]) => name === picked[1]);
    if (piece) message.box = { items: [piece[0]] };
    return;
  }
  if (!BURN_LINE.test(text)) return;
  message.handled = true;
  if (!sign(session)) message.end = true;
}

/** The contract burns up and the fight begins. False when it can't (the contract is gone). */
function sign(session) {
  const { player, signing } = session;
  const contract = list()[signing.key];
  const inventory = player.getInventory();
  if (session.ended || session.fight || !inventory.contains(signing.item)) return false;
  if (contract.choice?.length && !signing.choice) return false;
  inventory.delete(signing.item, 1);
  player.sendMessage(Common.data.contracts.messages.burn.replace("{name}", contract.name));
  session.signing = null;
  session.contract = { key: signing.key, choice: signing.choice };
  require("./Fight.Yama").challenge(session);
  return true;
}

// ------------------------------------------------------------------ the overlay

function showOverlay(fight) {
  if (!fight.contract || fight.stopped || fight.over) return;
  const { overlay } = Common.data.contracts;
  const contract = list()[fight.contract.key];
  fight.player.getPacketSender().sendSubInterface(Common.OVERLAY_ATMOSPHERE_UID, overlay.interface, 1, {
    postScripts: [{ scriptId: overlay.script, args: [contract.item, contract.model] }],
  });
}

function closeOverlay(fight) {
  if (!fight.contract || fight.overlayClosed) return;
  fight.overlayClosed = true;
  if (fight.player.isRegistered?.()) fight.player.getPacketSender().closeSubInterface(Common.OVERLAY_ATMOSPHERE_UID);
}

/** A fade of the Judge's trip took the overlay's slot: it comes back 8 ticks after the fade began. */
function afterFade(fight) {
  if (!fight.contract) return;
  fight.at(Common.data.contracts.overlay.resendAfterFadeTicks, () => showOverlay(fight));
}

// ------------------------------------------------------------------ the fight

/** A fight starts: its contract (if the session signed one), taken from the session. */
function take(session) {
  const contract = session.contract ?? null;
  session.contract = null;
  return contract && list()[contract.key] ? contract : null;
}

/** Yama's own numbers under the contract: his pool and levels. */
function strengthen(fight) {
  if (!fight.contract) return;
  const { rules, yama } = fight;
  yama.setMaxHitpoints(rules.hp);
  yama.setHitpoints(rules.hp);
  if (rules.levels) {
    const stats = [...yama.getDefinition().getStats()];
    const { attack, strength, defence, ranged, magic } = rules.levels;
    [attack, strength, defence, ranged, magic].forEach((level, i) => { stats[i] = level; });
    yama.setCombatOverride({ stats });
  }
}

/** Every tick of a contract fight: the prayers it turns off, the run energy it takes, the loss at none. */
function process(fight) {
  if (!fight.contract || fight.over) return;
  severPrayers(fight);
  const { player } = fight;
  const drain = fight.rules.player.energyDrain;
  if (drain && fight.state !== "summoning") {
    if (fight.tick % drain.everyTicks === 0) takeEnergy(fight, drain.units);
    // Wiki: at 0% run energy the challenger dies.
    if (player.getRunEnergyUnits() <= 0) fight.forfeited = true;
  }
  // A death the contract deals (no run energy, a lethal explosion) takes what the challenger has
  // each tick until they are dead: food eaten as it lands doesn't save them.
  if ((fight.forfeited || fight.lethalBlast) && player.getHitpoints() > 0) Hits.damage(player, player.getHitpoints(), { whole: true });
}

/** Divine Severance: a protection prayer goes off once it has been on for its ticks, however it came on. */
function severPrayers(fight) {
  const ticks = fight.rules.player.protectionOffAfterTicks;
  if (!ticks) return;
  const { PrayerHandler } = Common.core;
  const since = fight.prayersOnSince ??= new Map();
  for (const prayer of PrayerHandler.PROTECTION_PRAYERS) {
    if (!PrayerHandler.isActivated(fight.player, prayer)) {
      since.delete(prayer);
      continue;
    }
    if (!since.has(prayer)) since.set(prayer, fight.tick);
    if (fight.tick - since.get(prayer) < ticks) continue;
    since.delete(prayer);
    PrayerHandler.deactivatePrayer(fight.player, prayer);
  }
}

/** Yama's damage on the challenger, as it lands. */
function hurt(fight, amount) {
  const drain = fight.rules.player.energyDrain;
  if (drain && !fight.over) takeEnergy(fight, drain.unitsPerDamage * amount);
}

function takeEnergy(fight, units) {
  const { player } = fight;
  if (units <= 0) return;
  player.setRunEnergyUnits(Math.max(0, Math.min(FULL_ENERGY_UNITS, player.getRunEnergyUnits()) - units));
  player.getPacketSender().sendRunEnergy();
}

/** The kill: the overlay goes and the contract is fulfilled, before the success count (captured). */
function fulfil(fight) {
  if (!fight.contract) return;
  closeOverlay(fight);
  fight.player.sendMessage(Common.data.contracts.messages.fulfilled.replace("{name}", list()[fight.contract.key].name));
}

/** What the kill leaves in front of the throne: `drops` (his own loot), or the contract's reward. */
function loot(fight, drops) {
  if (!fight.contract) return drops;
  const { player, rules } = fight;
  const contract = list()[fight.contract.key];
  // `drops` is his roll: under a reward contract only its unique and tertiary rows (noStandardLoot).
  const rows = [...drops];
  const reward = [...contract.reward];
  if (fight.contract.choice) reward.push([fight.contract.choice, 1]);
  for (const [itemId, amount] of reward) {
    rows.push({ itemId, amount });
    Common.api.emitCustomEvent("collection-log:obtain", { player, itemId, amount });
  }
  if (rules.returned) rows.push({ itemId: contract.item, amount: 1 });
  if (rules.petChance > 0 && Math.random() < rules.petChance) {
    Common.api.emitCustomEvent("pets:award", { player, itemId: Common.data.contracts.pet, source: PET_SOURCE, awarded: false });
  }
  return rows;
}

/**
 * A reward contract's kill skips his standard loot; the unique and tertiary rolls stay (Wiki:
 * uniques can drop from any contracted fight; rsprox 799: a dossier beside the reward). Done as
 * the roll is made ("npc-drops:add", before anything reads the drops: the valuable-drop line,
 * the collection log).
 */
function noStandardLoot(event) {
  const fight = event.npc?.__yamaFight;
  if (!fight?.contract || fight.rules.loot !== "reward") return;
  uniqueRowsOnly(event);
}

/** Cuts the roll to the table's reward chain and tertiary rows (Grid Master: "Yama ONLY rolls drops from the unique table"). */
function uniqueRowsOnly(event) {
  const request = { player: event.player, npc: event.npc, npcId: event.npcId, source: null };
  Common.api.emitCustomEvent("npc-drops:describe", request);
  const table = request.source?.table;
  // The ordered uniques (the table's reward chain) and the tertiary drops.
  const kept = new Set([
    ...(table?.reward_chain?.stages ?? []).flatMap((stage) => stage.entries),
    ...(table?.tertiary ?? []),
  ].map((entry) => entry.item_id));
  const rows = event.drops.filter((row) => kept.has(row.itemId));
  event.drops.length = 0;
  event.drops.push(...rows);
}

// ------------------------------------------------------------------ the challenger under a contract

/** Sensory Clouding: the challenger's weapons reach half as far. */
function shortenReach(event) {
  const fight = fightOf(event.attacker);
  const share = fight?.rules.player.attackRangeShare ?? 1;
  if (share < 1) event.distance = Math.max(1, Math.floor(event.distance * share));
}

/** Familiar Acquisition: the challenger's special attacks always hit. */
function sureSpecials(roll) {
  const fight = fightOf(roll.attacker);
  if (fight?.rules.player.specials?.sureHit && roll.attacker.isSpecialActivated()) roll.forceAccurate = true;
}

/** The whole percent of their hitpoints the challenger is missing. */
function missingPercent(player) {
  const max = player.getSkillManager().getMaxLevel(Common.core.Skill.HITPOINTS);
  return max > 0 ? Math.floor(100 * Math.max(0, max - player.getHitpoints()) / max) : 0;
}

/**
 * The challenger's hits on Yama and his flares: the prayer bonus's damage (Glyphic), Wretched
 * Strength's floor (Bloodied; Wiki: the flares too).
 */
function challengerDamage({ attacker, target, combatType, damage, accurate }) {
  const fight = fightOf(attacker);
  if (!fight || !accurate || (target !== fight.yama && !(target?.__yamaFlare && target.__yamaSession?.fight === fight))) return;
  const { rules } = fight;
  let value = damage.getDamage();
  if (rules.player.prayerBonusDamage > 0 && value > 0) {
    // In ten-thousandths, so the floor is of whole numbers.
    const perPoint = Math.round(rules.player.prayerBonusDamage * 10000);
    value = Math.floor(value * (10000 + perPoint * Math.max(0, prayerBonus(attacker))) / 10000);
  }
  if (rules.wretched) {
    const max = Common.core.DamageFormulas.sourceMaxHit(attacker, combatType);
    value = Math.max(value, Math.floor(max * missingPercent(attacker) / 100));
  }
  if (value !== damage.getDamage()) damage.setDamage(value);
}

const prayerBonus = (player) => Number(player.getBonusManager().getOtherBonus()[Common.core.BonusManager.PRAYER]) || 0;

/**
 * Glyphic Attenuation: the prayer bonus speeds the drain up. The engine drains a point per
 * (60 + 2 x bonus) of drain effect; scaling the effect makes that 60 - 2 x bonus, 40 at least.
 */
function drainRate(entity, drainEffect) {
  const resistance = fightOf(entity)?.rules.player.prayerDrainResistance;
  if (!resistance) return drainEffect;
  const bonus = prayerBonus(entity);
  const usual = Math.max(1, 60 + 2 * bonus);
  const under = Math.max(resistance.least, resistance.base + resistance.perBonus * bonus);
  return drainEffect * usual / under;
}

/** Forfeit Breath: run energy doesn't come back by itself during the fight (captured). */
function energyRestore(entity, units) {
  const drain = fightOf(entity)?.rules.player.energyDrain;
  return drain && drain.restores === false ? 0 : units;
}

/** Familiar Acquisition: special attack energy comes back twice as fast. */
function specialRestoreDelay(entity, delayTicks) {
  const share = fightOf(entity)?.rules.player.specials?.restoreDelayShare;
  return share ? Math.max(1, Math.floor(delayTicks * share)) : delayTicks;
}

/**
 * The share of a heal or restoration the challenger keeps: the acquisition contracts halve all of
 * it, Familiar leaves none of what food and potions give (Wiki: "via consumables").
 */
function restoreShare(player) {
  const fight = fightOf(player);
  if (!fight) return 1;
  const { restoreShare: all, consumableShare } = fight.rules.player;
  return fight.consumingTick === fight.tick ? all * consumableShare : all;
}

/**
 * An eat or drink is going ahead ("food:eating", "potions:drinking": after every refusal, right
 * before its effects): what heals and restores until it is done is a consumable's.
 */
function consuming({ player }) {
  const fight = fightOf(player);
  if (fight) fight.consumingTick = fight.tick;
}

/** The eat or drink is done: healing after it (a blood spell the same tick) is no longer its own. */
function consumed({ player }) {
  const fight = fightOf(player);
  if (fight) fight.consumingTick = null;
}

/** A food's later heal (a hunter meat's second) is a consumable's too: under Familiar it is taken back. */
function delayedHeal({ player, hitpointsBefore, heal }) {
  const fight = fightOf(player);
  if (!fight || !(heal > 0)) return;
  // The share every heal keeps has been applied already (stats:heal).
  const { consumableShare } = fight.rules.player;
  if (consumableShare < 1) player.setHitpoints(hitpointsBefore + Math.floor(heal * consumableShare));
}

function lessHealing(heal) {
  const share = restoreShare(heal.player);
  if (share < 1) heal.amount = Math.floor(heal.amount * share);
}

function lessPrayer(restore) {
  if (restore.skill !== Common.core.Skill.PRAYER) return;
  const share = restoreShare(restore.player);
  if (share < 1) restore.amount = Math.floor(restore.amount * share);
}

// ------------------------------------------------------------------ the Purifying sigil

/** Two of the sigil's pieces used on one another, with all five carried, make the sigil (Wiki). */
function assembleSigil(event) {
  const { sigil } = Common.data.contracts;
  const { player, usedItemId, usedWithItemId } = event;
  if (usedItemId === usedWithItemId || !sigil.pieces.includes(usedItemId) || !sigil.pieces.includes(usedWithItemId)) return;
  event.handled = true;
  const inventory = player.getInventory();
  if (!sigil.pieces.every((piece) => inventory.contains(piece))) {
    player.sendMessage(sigil.missing);
    return;
  }
  // Captured: the sigil takes the used piece's slot. That piece goes with it; the other four go
  // by id, so a spare copy of any piece is left alone.
  inventory.setItem(event.usedItemSlot, new Common.core.Item(sigil.item, 1));
  for (const piece of sigil.pieces) if (piece !== usedItemId) inventory.delete(piece, 1);
  inventory.refreshItems();
  player.performAnimation(new Common.core.Animation(sigil.anim));
  player.performGraphic(Hits.graphic(sigil.spot));
  Hits.sound(player, { id: sigil.sound });
  const { DialogueChainBuilder, ItemStatementDialogue } = Common.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, sigil.item, sigil.message)));
}

function attachContracts(api) {
  for (const contract of Object.values(list())) api.onItemAction(contract.name, { Read: read });
  api.onItemOnNpc(useOnThrone);
  api.onItemOnItem(assembleSigil);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:menu", askPiece);
  api.onCustomEvent("npc-dialogue:choice", followChoice);
  api.onCustomEvent("npc-dialogue:action", followMessages);
  api.onCustomEvent("npc-drops:add", noStandardLoot);
  api.onCustomEvent("stats:heal", lessHealing);
  api.onCustomEvent("skills:restore", lessPrayer);
  api.onCustomEvent("food:eating", consuming);
  api.onCustomEvent("potions:drinking", consuming);
  api.onCustomEvent("food:eaten", consumed);
  api.onCustomEvent("potions:drunk", consumed);
  api.onCustomEvent("food:delayed-heal", delayedHeal);
  api.onCombatAttackDistance(shortenReach);
  api.onCombatHitRoll(sureSpecials);
  api.onCombatHitDamage(challengerDamage);
  api.registerPrayerDrainRateModifier(drainRate);
  api.registerSpecialEnergyRestoreModifier(specialRestoreDelay);
  api.registerRunEnergyRestoreModifier(energyRestore);
}

module.exports = {
  attachContracts, byItem, fightOf, read, take, strengthen, process, hurt, fulfil, loot, showOverlay, closeOverlay, afterFade,
  burning, missingPercent, drainRate, noStandardLoot, uniqueRowsOnly, lessHealing, lessPrayer, consuming, consumed, delayedHeal, assembleSigil, challengerDamage,
};
