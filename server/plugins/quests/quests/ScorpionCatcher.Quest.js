/**
 * Scorpion Catcher (members).
 *
 * The words come from the "Scorpion Catcher" transcript page:
 *   Thormac (5232): starting-off-* -> finishing-up (complete)
 *   Seer    (5231): first-scorpion-* -> second-and-third-scorpions-*
 *
 * This plugin supplies the variant selector for Thormac and the Seer, the start
 * hook, the prose-condition answers, the cage-on-scorpion catching and the
 * completion action. The quest scorpions (5228-5230) are spawned by the world,
 * and Peksa's quest variant is replayed because the index gives him a separate
 * standard page with no variant selector.
 *
 * Two live playthroughs agree on what follows (rsprox recordings 3f36c1561aa94790844c8031213e9995, "A", and
 * 5fbe0e5802594c26bc370ccee2875537, "B"; rev 243, ticks below are A's / B's):
 * - Thormac hands the cage over with his line about the village of Seers, before he asks the start question (t744 / t263).
 * - The Seer's mirror scene plays with the chatbox closed, a message every 4 ticks (t880-892 / t345-357), and varp 76
 *   goes to 2 as he names the crack in the wall (t897 / t361).
 * - Old wall 2117 is walked through: an invisible wall stands in for it and leaf 1631 beside it for two ticks, with
 *   sound 62 (t1129-1131 / t832-834). It opens the tick after the player arrives, and they step through on that tick.
 * - A caught scorpion leaves the world on the tick of the message (t954, t1135, t1236 / t844, t984, t1164), and the cage
 *   that holds it takes the used cage's slot. How long it stays away was not recorded; the NPC definition's respawn
 *   time is used.
 *
 * Stages: 0 unstarted, 1 started, 2 first hint known, 3 optional second
 * Seer detail, 4 complete. After the first hint the three scorpions may be
 * caught in any order. Durable completion stage 4 is sent as varp 76 value 6:
 * cache quest DB row 126 requires >= 6 for completion.
 *
 * Requirements: the OSRS Wiki marks Alfred Grimhand's Barcrawl as the only
 * "[required to start]" requirement and 31 Prayer as "[not required to start]"
 * (it is needed to join the order at the Monastery, plugins/areas/EdgevilleMonastery.plugin.js). The Barcrawl is answered through the quest runtime by
 * name, so the start gate is enforced here; Prayer is still not treated as a
 * substitute for it.
 *
 * Every talk, and Thormac's enchanting screen, ends for a player who dies, teleports or is moved away, and a talk whose
 * chat another box has taken (world/ScopedTalks.js; ours: no public recording continues such a line).
 *
 * Picking a scorpion up stings: the message, and a tick later 3 damage with the player's own hurt sound, wherever they
 * stood, and no poison (rsprox.net 469, rev 233, t2625-2626, t2708-2709, t2712-2713; after the quest too).
 *
 * The post-quest battlestaff service uses the cache interface 332 "thormac" ("What would you like to enchant?"), which
 * lists one "Enchant" button per elemental battlestaff.
 */
module.exports = function registerScorpionCatcherQuest(api) {
  const { Skill, Item, ItemIdentifiers, NpcIdentifiers, ObjectIdentifiers } = api.core;
  const { questStartMessage, registerQuest, startTranscript, refreshQuestList } = require("../QuestRuntime");
  const { ownsAnywhere } = require("../OwnedItems.Quests");
  const PassThroughLoc = require("../../objects/PassThroughLoc");
  const PlayerHitSounds = require("../../combat/PlayerHitSounds.plugin");
  const { died } = require("../../world/Landing");
  const { createTalks, gone } = require("../../world/ScopedTalks");

  const PAGE = "Scorpion Catcher";

  const THORMAC_NPC_ID = NpcIdentifiers.THORMAC;
  const SEER_NPC_ID = NpcIdentifiers.SEER;
  const PEKSA_NPC_ID = NpcIdentifiers.PEKSA;
  const SECRET_WALL_ID = ObjectIdentifiers.OLD_WALL;
  /** The leaf that stands past the Old wall while it is open. */
  const SECRET_WALL_OPEN_ID = 1631;
  const SECRET_WALL_SOUND = 62;
  const SECRET_WALL_OPEN_TICKS = 2;

  const FIRST_SCORPION_NPC_ID = NpcIdentifiers.KHARID_SCORPION;
  const SECOND_SCORPION_NPC_ID = NpcIdentifiers.KHARID_SCORPION_2;
  const THIRD_SCORPION_NPC_ID = NpcIdentifiers.KHARID_SCORPION_3;

  const VARP_SCORPION_CATCHER = 76;
  const WIRE_COMPLETE = 6;
  const STAGE_STARTED = 1;
  const STAGE_FIRST_HINT = 2;
  const STAGE_SECOND_HINT = 3;
  const STAGE_COMPLETE = 4;

  const EMPTY_CAGE = ItemIdentifiers.SCORPION_CAGE;
  const FULL_CAGE = ItemIdentifiers.SCORPION_CAGE_8;

  /** Cache interface "thormac": "What would you like to enchant?". */
  const ENCHANT_INTERFACE = 332;
  const MAIN_MODAL_TARGET_UID = (161 << 16) | 16;
  /** The transcript's target name for that interface. */
  const ENCHANT_TARGET = "Thormac's battlestaff enchanting";
  /** OSRS Wiki (Battlestaff): 40,000 coins; 30,000/20,000 with the Hard/Elite Kandarin diaries. */
  const ENCHANT_PRICE = 40000;
  const HARD_ENCHANT_PRICE = 30000;
  const ELITE_ENCHANT_PRICE = 20000;
  const COINS = ItemIdentifiers.COINS;
  /** Where his line on the price leaves it open; he names the player's own (Wiki: Thormac, 21 April 2016). */
  const PRICE_BLANK = "[20,000 / 30,000 / 40,000]";
  const THORMAC_PAGE = "Thormac";
  /** The interface's "Enchant" buttons, one per elemental battlestaff (cache script 330). */
  const ENCHANT_STAFF_BY_BUTTON = new Map([
    [3, ItemIdentifiers.SMOKE_BATTLESTAFF],
    [4, ItemIdentifiers.AIR_BATTLESTAFF],
    [5, ItemIdentifiers.WATER_BATTLESTAFF],
    [6, ItemIdentifiers.EARTH_BATTLESTAFF],
    [7, ItemIdentifiers.FIRE_BATTLESTAFF],
    [8, ItemIdentifiers.LAVA_BATTLESTAFF],
    [9, ItemIdentifiers.MUD_BATTLESTAFF],
    [10, ItemIdentifiers.STEAM_BATTLESTAFF],
    [11, ItemIdentifiers.MIST_BATTLESTAFF],
    [12, ItemIdentifiers.DUST_BATTLESTAFF],
  ]);
  /** An elemental battlestaff becomes the mystic staff of the same element. */
  const MYSTIC_STAFF_BY_BATTLESTAFF = new Map([
    [ItemIdentifiers.AIR_BATTLESTAFF, ItemIdentifiers.MYSTIC_AIR_STAFF],
    [ItemIdentifiers.WATER_BATTLESTAFF, ItemIdentifiers.MYSTIC_WATER_STAFF],
    [ItemIdentifiers.EARTH_BATTLESTAFF, ItemIdentifiers.MYSTIC_EARTH_STAFF],
    [ItemIdentifiers.FIRE_BATTLESTAFF, ItemIdentifiers.MYSTIC_FIRE_STAFF],
    [ItemIdentifiers.LAVA_BATTLESTAFF, ItemIdentifiers.MYSTIC_LAVA_STAFF],
    [ItemIdentifiers.MUD_BATTLESTAFF, ItemIdentifiers.MYSTIC_MUD_STAFF],
    [ItemIdentifiers.STEAM_BATTLESTAFF, ItemIdentifiers.MYSTIC_STEAM_STAFF],
    [ItemIdentifiers.SMOKE_BATTLESTAFF, ItemIdentifiers.MYSTIC_SMOKE_STAFF],
    [ItemIdentifiers.MIST_BATTLESTAFF, ItemIdentifiers.MYSTIC_MIST_STAFF],
    [ItemIdentifiers.DUST_BATTLESTAFF, ItemIdentifiers.MYSTIC_DUST_STAFF],
    // Wiki (Thormac): the ornamented steam and lava battlestaves become the ornamented mystic staves.
    [ItemIdentifiers.STEAM_BATTLESTAFF_3, ItemIdentifiers.MYSTIC_STEAM_STAFF_3],
    [ItemIdentifiers.LAVA_BATTLESTAFF_3, ItemIdentifiers.MYSTIC_LAVA_STAFF_3],
  ]);
  /**
   * The steam and lava buttons also show the ornamented staff (cache script 330, thormac_setup: steam_battlestaff_pretty,
   * lava_battlestaff_pretty) and take whichever is held, the plain one first. The cache's highlight (proc 332) counts
   * only the ornamented steam staff; the Wiki lists both, so both are taken.
   */
  const ORNAMENTED_BY_BATTLESTAFF = new Map([
    [ItemIdentifiers.STEAM_BATTLESTAFF, ItemIdentifiers.STEAM_BATTLESTAFF_3],
    [ItemIdentifiers.LAVA_BATTLESTAFF, ItemIdentifiers.LAVA_BATTLESTAFF_3],
  ]);

  /** cage item -> which scorpions it holds (bit 1 first, 2 second, 4 third). */
  const CAGE_MASK_BY_ITEM = new Map([
    [ItemIdentifiers.SCORPION_CAGE, 0],
    [ItemIdentifiers.SCORPION_CAGE_2, 1],
    [ItemIdentifiers.SCORPION_CAGE_5, 2],
    [ItemIdentifiers.SCORPION_CAGE_7, 4],
    [ItemIdentifiers.SCORPION_CAGE_3, 3],
    [ItemIdentifiers.SCORPION_CAGE_4, 5],
    [ItemIdentifiers.SCORPION_CAGE_6, 6],
    [ItemIdentifiers.SCORPION_CAGE_8, 7],
  ]);
  const CAGE_ITEM_BY_MASK = new Map(
    [...CAGE_MASK_BY_ITEM].map(([itemId, mask]) => [mask, itemId])
  );
  const CAGE_ITEM_IDS = [...CAGE_MASK_BY_ITEM.keys()];

  const SCORPION_BIT_BY_NPC = new Map([
    [FIRST_SCORPION_NPC_ID, 1],
    [SECOND_SCORPION_NPC_ID, 2],
    [THIRD_SCORPION_NPC_ID, 4],
  ]);

  /** The completion's jingle (t1352 / t1278). */
  const COMPLETION_JINGLE = 154;

  const START_HOOK = "quest:scorpion-catcher:start";
  /** "finishing-up" ends with this action. */
  const COMPLETE_ACTION_ID = "QeBozC";
  /** Picking a scorpion up: 3 damage, the tick after its message (rsprox.net 469; Wiki: always 3). */
  const STING_DAMAGE = 3;
  const STING_TICKS = 1;
  /** Thormac hands the cage over as he says this. */
  const CAGE_LINE = "If you go up to the village of Seers, to the North of here, one of them will be able to tell you where the scorpions are now.";
  /** The Seer looks into his mirror once this is continued. */
  const MIRROR_LINE = "Let me look into my looking glass.";
  /** varp 76 goes to 2 as this shows. */
  const FIRST_HINT_LINE = "The scorpion seems to be going through some crack in the wall. It's gone into some sort of secret room.";
  /** The mirror scene as live words it; the transcript's three steps drop "his" from the last. */
  const MIRROR_MESSAGES = [
    "The seer produces a small mirror",
    "The seer gazes into the mirror",
    "The seer smoothes his hair with his hand",
  ];
  const MIRROR_STEP_IDS = new Set(["6gXj06", "Nzys5a", "RffiPC"]);
  const MIRROR_MESSAGE_TICKS = 4;
  const SEER_RETRIEVED_OPTION = "I've retrieved the scorpion from near the spiders.";

  let quest;
  /** The guard every quest talk goes through, and Thormac's after it. */
  const talks = createTalks(api, [PAGE, THORMAC_PAGE]);
  /** Players with Thormac's enchanting interface open (or about to) -> their teleports so far. */
  const enchanting = new WeakMap();

  const has = (player, itemId) => player.getInventory().getAmount(itemId) > 0;

  function barcrawlComplete(player) {
    const request = { player, name: "Alfred Grimhand's Barcrawl", complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }
  const ownsAnyCage = (player) => CAGE_ITEM_IDS.some((itemId) => has(player, itemId));
  const ownsFullCage = (player) => has(player, FULL_CAGE);

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I returned all three Kharid scorpions to Thormac.</str>",
        "<str>He can now enchant battlestaves for me.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage === 0) {
      return [
        "I can start this quest by speaking to <col=800000>Thormac</col>",
        "in the <col=800000>Sorcerer's Tower</col> south-west of Catherby.",
        "",
        "I need to complete Alfred Grimhand's Barcrawl first.",
      ];
    }
    const lines = ["<str>Thormac asked me to recover his three Kharid scorpions.</str>", ""];
    const hasFirst = [ItemIdentifiers.SCORPION_CAGE_2, ItemIdentifiers.SCORPION_CAGE_3, ItemIdentifiers.SCORPION_CAGE_4, FULL_CAGE].some((id) => has(player, id));
    const hasSecond = [ItemIdentifiers.SCORPION_CAGE_5, ItemIdentifiers.SCORPION_CAGE_3, ItemIdentifiers.SCORPION_CAGE_6, FULL_CAGE].some((id) => has(player, id));
    const hasThird = [ItemIdentifiers.SCORPION_CAGE_7, ItemIdentifiers.SCORPION_CAGE_4, ItemIdentifiers.SCORPION_CAGE_6, FULL_CAGE].some((id) => has(player, id));
    if (stage === STAGE_STARTED) {
      return [...lines, "I should ask a <col=800000>Seer</col> where the scorpions escaped to."];
    }
    if (stage >= STAGE_FIRST_HINT) {
      lines.push(
        hasFirst
          ? "<str>I caught the scorpion in the secret room near spiders and coffins.</str>"
          : "One scorpion is in a <col=800000>secret room</col> near spiders and two coffins."
      );
    }
    if (stage >= STAGE_SECOND_HINT) {
      lines.push(
        hasSecond
          ? "<str>I caught the scorpion hidden at the Barbarian Outpost.</str>"
          : "One scorpion was taken to the <col=800000>Barbarian Outpost</col>.",
        hasThird
          ? "<str>I caught the scorpion upstairs in the Edgeville Monastery.</str>"
          : "One scorpion is upstairs by brown robes in the <col=800000>Monastery</col>."
      );
    } else {
      if (hasSecond) lines.push("<str>I caught the scorpion hidden at the Barbarian Outpost.</str>");
      if (hasThird) lines.push("<str>I caught the scorpion upstairs in the Edgeville Monastery.</str>");
    }
    if (hasFirst && hasSecond && hasThird) {
      lines.push("", "I should take the full cage back to <col=800000>Thormac</col>.");
    }
    return lines;
  }

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.STRENGTH, 6625);
  }

  /** The scorpion's hit, with the player's own hurt sound. None for one who has died since the message. */
  function sting(player) {
    if (died(player)) return;
    const { HitDamage, HitMask } = api.core;
    const hit = new HitDamage(STING_DAMAGE, HitMask.RED).onApplied((dealt) => {
      if (dealt > 0) PlayerHitSounds.playOwnHurtSound(player);
    });
    player.getCombat().getHitQueue().addPendingDamage([hit]);
  }

  function selectVariant({ npcId, player }) {
    const stage = quest.getStage(player);
    if (npcId === THORMAC_NPC_ID) {
      // After completion the Thormac page owns the thank-you and battlestaff service.
      if (stage >= STAGE_COMPLETE) return null;
      if (stage >= STAGE_STARTED && ownsFullCage(player)) {
        return "finishing-up";
      }
      if (stage === 0) {
        return barcrawlComplete(player)
          ? "starting-off-with-the-requirements"
          : "starting-off-without-the-requirements";
      }
      return "starting-off-subsequent-dialogue";
    }
    if (npcId === SEER_NPC_ID) {
      // Leave the standard Seer page (and Mourning's End Part I) alone when this
      // quest is unstarted or finished.
      if (stage < STAGE_STARTED || stage >= STAGE_COMPLETE) return null;
      if (stage === STAGE_STARTED) return "first-scorpion-help-from-a-seer";
      if (stage === STAGE_FIRST_HINT) {
        return has(player, ItemIdentifiers.SCORPION_CAGE_2) ||
          has(player, ItemIdentifiers.SCORPION_CAGE_3) ||
          has(player, ItemIdentifiers.SCORPION_CAGE_4) ||
          ownsFullCage(player)
          ? "second-and-third-scorpions-more-help-from-a-seer"
          : "first-scorpion-subsequent-dialogue";
      }
      return "second-and-third-scorpions-more-help-from-a-seer";
    }
    return null;
  }

  function answerCondition({ player, npcId, text }) {
    if (npcId !== THORMAC_NPC_ID && npcId !== SEER_NPC_ID) return null;
    const value = String(text).toLowerCase();
    if (value.includes("full inventory")) return false;
    void player;
    return null;
  }

  /** The empty cage, unless the player still has one somewhere; with no room for it, it lands at the player's feet. */
  function giveCage(player) {
    if (CAGE_ITEM_IDS.some((itemId) => ownsAnywhere(api, player, itemId))) return false;
    player.getInventory().forceAdd(player, new Item(EMPTY_CAGE, 1));
    return true;
  }

  function handleStartHook({ player, npcId, hook }) {
    if (npcId !== THORMAC_NPC_ID || hook !== START_HOOK) return;
    if (quest.getStage(player) < STAGE_STARTED) {
      giveCage(player);
      quest.setStage(player, STAGE_STARTED);
      player.sendMessage(questStartMessage(player, PAGE)); // with varp 76, before his reply shows (t751 / t272)
    }
  }

  /** The lines a live effect lands on (see the header's ticks). */
  function handleLine(event) {
    const { player, npcId, text } = event;
    if (event.playing?.page === THORMAC_PAGE) event.text = text.replace(PRICE_BLANK, () => enchantPrice(player).toLocaleString("en-US"));
    if (event.playing?.page !== PAGE) return;
    if (npcId === THORMAC_NPC_ID && text === CAGE_LINE) {
      event.before = () => {
        if (giveCage(player)) player.sendMessage("Thormac gives you a cage.");
      };
    } else if (npcId === SEER_NPC_ID && text === MIRROR_LINE) {
      event.after = () => lookIntoMirror(event);
      event.pauseTicks = MIRROR_MESSAGES.length * MIRROR_MESSAGE_TICKS;
    } else if (npcId === SEER_NPC_ID && text === FIRST_HINT_LINE) {
      event.before = () => {
        if (quest.getStage(player) === STAGE_STARTED) quest.setStage(player, STAGE_FIRST_HINT);
      };
    }
  }

  /** The Seer's mirror: a message as the chatbox closes and one every 4 ticks, while the conversation goes on. */
  function lookIntoMirror(event) {
    const { player } = event;
    const [first, ...rest] = MIRROR_MESSAGES;
    player.sendMessage(first);
    const going = talks.going(event);
    rest.forEach((message, index) => later(player, (index + 1) * MIRROR_MESSAGE_TICKS, () => {
      if (going()) player.sendMessage(message);
    }));
  }

  function handleAction(event) {
    const { player, npcId, stepId, action, target } = event;
    if (npcId === SEER_NPC_ID && MIRROR_STEP_IDS.has(stepId)) {
      event.handled = true; // lookIntoMirror sent it
      return;
    }
    if (npcId === THORMAC_NPC_ID && action === "open_interface" && target === ENCHANT_TARGET) {
      openEnchantInterface(event);
      return;
    }
    if (npcId !== THORMAC_NPC_ID || stepId !== COMPLETE_ACTION_ID) return;
    if (quest.isComplete(player)) return;
    if (!ownsFullCage(player)) return;
    event.handled = true;
    player.getInventory().deleteNumber(FULL_CAGE, 1);
    quest.complete(player);
  }

  /**
   * The post-quest battlestaff service: Thormac's standard page opens the cache
   * interface "thormac", which offers one "Enchant" button per elemental
   * battlestaff. The screen stays open after the conversation ends, until the player closes it.
   */
  function later(player, ticks, fn) {
    const { CountdownTask, TaskManager } = api.core;
    TaskManager.submit(new CountdownTask(player, ticks, () => {
      if (player.isRegistered?.() === false) return;
      fn();
    }));
  }

  function openEnchantInterface(event) {
    const { player } = event;
    if (!quest.isComplete(player)) return;
    event.handled = true;
    event.end = true;
    enchanting.set(player, player.getTeleportSerial?.());
    // Ending the conversation closes its window on this tick, which would remove
    // an interface opened now. Open Thormac's screen once that close has finished.
    later(player, 1, () => {
      if (!stillEnchanting(player) || !quest.isComplete(player)) return;
      const sender = player.getPacketSender();
      // A newer main interface takes priority over this deferred optional service.
      if (sender.getSubInterfaceAt(MAIN_MODAL_TARGET_UID)) {
        enchanting.delete(player);
        return;
      }
      sender.sendInterface(ENCHANT_INTERFACE);
    });
  }

  /** Whether the player is still with Thormac for his service; it ends for one who has died or been moved away. */
  function stillEnchanting(player) {
    if (!enchanting.has(player)) return false;
    if (!gone(player) && enchanting.get(player) === player.getTeleportSerial?.()) return true;
    enchanting.delete(player);
    return false;
  }

  function enchantPrice(player) {
    const request = { player, diary: "kandarin", tier: "elite", complete: false };
    api.emitCustomEvent("diary:is-complete", request);
    if (request.complete) return ELITE_ENCHANT_PRICE;
    request.tier = "hard";
    api.emitCustomEvent("diary:is-complete", request);
    return request.complete ? HARD_ENCHANT_PRICE : ENCHANT_PRICE;
  }

  /** "Enchant" on one of the interface's battlestaff buttons. */
  function handleEnchantClick(event) {
    const { player } = event;
    if (event.groupId !== ENCHANT_INTERFACE) return;
    if (!enchanting.has(player)) return;
    if (!stillEnchanting(player)) {
      event.handled = true;
      player.getPacketSender().closeInterface(ENCHANT_INTERFACE);
      return;
    }
    const button = MYSTIC_STAFF_BY_BATTLESTAFF.has(event.itemId)
      ? event.itemId
      : ENCHANT_STAFF_BY_BUTTON.get(event.childId);
    if (button === undefined) return;
    event.handled = true;
    const inventory = player.getInventory();
    const ornamented = ORNAMENTED_BY_BATTLESTAFF.get(button);
    const staff = !inventory.getAmount(button) && ornamented !== undefined && inventory.getAmount(ornamented) ? ornamented : button;
    if (!inventory.getAmount(staff)) {
      player.sendMessage("You do not have that battlestaff.");
      return;
    }
    const price = enchantPrice(player);
    if (inventory.getAmount(COINS) < price) {
      player.sendMessage("You do not have enough coins to pay for that.");
      return;
    }
    inventory.deleteNumber(staff, 1);
    inventory.deleteNumber(COINS, price);
    inventory.adds(MYSTIC_STAFF_BY_BATTLESTAFF.get(staff), 1);
    player.sendMessage("Thormac enchants your battlestaff into a mystic staff.");
  }

  /** The Seer's optional second conversation: where the other two scorpions are. */
  function handleChoice({ player, npcId, option }) {
    if (npcId !== SEER_NPC_ID) return;
    const stage = quest.getStage(player);
    if (option === SEER_RETRIEVED_OPTION && stage === STAGE_FIRST_HINT) {
      quest.setStage(player, STAGE_SECOND_HINT);
    }
  }

  /** Thormac's talks and, while the quest has him, the Seer's: his own talk and Mourning's End Part I's are not this quest's. */
  function talkOwned(event) {
    const stage = quest.getStage(event.player);
    const ours = event.npcId === THORMAC_NPC_ID
      || (event.npcId === SEER_NPC_ID && stage >= STAGE_STARTED && stage < STAGE_COMPLETE);
    if (ours) talks.play(event);
  }

  /** A lost cage can be replaced by talking to Thormac again while in progress. */
  function handleThormacRecovery(event) {
    const { player, npcId, clickType, definition } = event;
    if (npcId !== THORMAC_NPC_ID) return;
    const action = definition?.getActions?.()?.[(clickType ?? 1) - 1];
    if (action && action !== "Talk-to") return;
    const stage = quest.getStage(player);
    if (stage < STAGE_STARTED || stage >= STAGE_COMPLETE || gone(player)) return;
    giveCage(player);
  }

  /** Peksa's quest variant has the scorpion information; the index only defaults to his shop page. */
  function handlePeksa(event) {
    const { player, npcId, clickType, definition } = event;
    if (npcId !== PEKSA_NPC_ID) return;
    const action = definition?.getActions?.()?.[(clickType ?? 1) - 1];
    if (action && action !== "Talk-to") return;
    const stage = quest.getStage(player);
    if (stage < STAGE_FIRST_HINT || stage >= STAGE_COMPLETE) return;
    event.handled = true;
    startTranscript(api, player, npcId, PAGE, "second-and-third-scorpions-brotherly-love", undefined, event.npc ?? null, { scoped: true });
  }

  /** Picking a scorpion up stings for 3 hitpoints; the cage is the way to catch it. */
  function handleScorpionInteraction(event) {
    const { player, npcId, clickType, definition } = event;
    if (!SCORPION_BIT_BY_NPC.has(npcId)) return;
    const actions = definition?.getActions?.();
    if (actions && actions[(clickType ?? 1) - 1] !== "Pick-up") return;
    event.handled = true;
    player.sendMessage("The scorpion stings you!");
    later(player, STING_TICKS, () => sting(player));
  }

  function requiredStageForScorpion() {
    // Once the Seer gives the first location, the Wiki and Quest Helper allow
    // all three scorpions to be caught in any order.
    return STAGE_FIRST_HINT;
  }

  function onCageOnScorpion(event) {
    const scorpionBit = SCORPION_BIT_BY_NPC.get(event.npcId ?? event.target?.getId?.());
    if (scorpionBit === undefined) return;
    const currentMask = CAGE_MASK_BY_ITEM.get(event.itemId);
    if (currentMask === undefined) return;
    event.handled = true;
    const { player } = event;
    if (quest.getStage(player) < requiredStageForScorpion()) {
      player.sendMessage("You do not know where this scorpion belongs.");
      return;
    }
    if ((currentMask & scorpionBit) !== 0) {
      player.sendMessage("You've already caught this scorpion.");
      return;
    }
    const nextItemId = CAGE_ITEM_BY_MASK.get(currentMask | scorpionBit);
    if (nextItemId === undefined) return;
    player.getInventory().setItem(event.slot, new Item(nextItemId, 1)).refreshItems();
    player.sendMessage("You catch a scorpion!");
    takeScorpion(event.target);
  }

  /** The caught scorpion leaves the world, for everyone, and comes back after its definition's respawn time. */
  function takeScorpion(npc) {
    if (!npc) return;
    const { NPCRespawnTask, TaskManager } = api.core;
    api.removeNpc(npc);
    TaskManager.submit(new NPCRespawnTask(npc, npc.getDefinition().getRespawn()));
  }

  /** The secret room wall by the spiders opens once the first hint is known. */
  function handleSecretWall(event) {
    if (event.objectId !== SECRET_WALL_ID) return;
    const { player } = event;
    if (quest.getStage(player) < STAGE_FIRST_HINT) {
      player.sendMessage("It looks like an ordinary wall.");
      event.handled = true;
      return;
    }
    event.handled = true;
    walkThroughSecretWall(player, event.object);
  }

  /** The search is answered before the tick's movement, so the wall opens and the player steps through on one tick. */
  function routeSecretWall(event) {
    if (event.objectId === SECRET_WALL_ID && event.clickType === 1) event.operateBeforeMovement = true;
  }

  /** Opens the wall for two ticks and walks the player through it, in or out (the header's captured sequence). */
  function walkThroughSecretWall(player, wall) {
    const { CacheDefinitions, CountdownTask, TaskManager } = api.core;
    const at = wall.getLocation();
    const here = player.getLocation();
    const face = wall.getFace() & 3;
    const [dx, dy] = PassThroughLoc.PAST_EDGE[face];
    const destination = PassThroughLoc.wallDoorDestination(wall, here);
    player.sendMessage("You've found a secret door!");
    const restore = PassThroughLoc.swapLocs(api.core,
      [[SECRET_WALL_ID, at.getX(), at.getY(), at.getZ()]],
      [
        [CacheDefinitions.getLocId("inviswall"), at.getX(), at.getY(), at.getZ(), 0, face],
        [SECRET_WALL_OPEN_ID, at.getX() + dx, at.getY() + dy, at.getZ(), 0, (face + 1) & 3],
      ]);
    player.getPacketSender().sendSound(SECRET_WALL_SOUND, 1, 0);
    // Searched from beside the wall, the player steps in front of it first.
    const inFront = (here.getX() - at.getX()) * dy === 0 && (here.getY() - at.getY()) * dx === 0;
    PassThroughLoc.walk(api, player, inFront ? [destination] : [[at.getX(), at.getY()], destination]);
    // Not tied to the player: the wall shuts even if they log out.
    TaskManager.submit(new CountdownTask(null, SECRET_WALL_OPEN_TICKS, restore));
  }

  function handleLogin({ player }) {
    refreshQuestList(player);
  }

  function handleInterfaceClosed({ player, interfaceId }) {
    // Dialogue end also emits a close for the chatbox. Only Thormac's screen
    // ends the enchanting service.
    if (interfaceId !== ENCHANT_INTERFACE) return;
    enchanting.delete(player);
  }

  function handleLogout({ player }) {
    enchanting.delete(player);
  }

  quest = registerQuest(api, {
    key: "scorpion_catcher",
    name: "Scorpion Catcher",
    varpId: VARP_SCORPION_CATCHER,
    // Durable saves stay on stage 4; the native wire needs varp 76 >= 6.
    varpValue(stage) {
      return stage >= STAGE_COMPLETE ? WIRE_COMPLETE : stage;
    },
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    xpRewards: [{ skillId: Skill.STRENGTH.getIndex(), amount: 6625, label: "Strength" }],
    completionJingleId: COMPLETION_JINGLE,
    completionJingleLengthMs: 5869,
    scrollItemId: ItemIdentifiers.SCORPION_CAGE_2,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  talks.listen("npc-dialogue:hook", handleStartHook);
  talks.listen("npc-dialogue:line", handleLine);
  talks.listen("npc-dialogue:action", handleAction);
  talks.listen("npc-dialogue:choice", handleChoice);
  talks.holdAll();
  api.onNpcInteraction(handleThormacRecovery);
  api.onNpcInteraction(talkOwned);
  api.onNpcInteraction(handlePeksa);
  api.onNpcInteraction(handleScorpionInteraction);
  api.onItemOnNpc(onCageOnScorpion);
  api.onObjectInteraction(handleSecretWall);
  api.onObjectRoute(routeSecretWall);
  api.onPlayerLogin(handleLogin);
  api.onInterfaceActionClick(handleEnchantClick);
  api.onCustomEvent("interface:closed", handleInterfaceClosed);
  api.onPlayerLogout(handleLogout);
};
