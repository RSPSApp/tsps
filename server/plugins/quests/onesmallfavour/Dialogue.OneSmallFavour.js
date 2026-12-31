/**
 * One Small Favour's conversations: which transcript section each NPC plays at each stage, the answers to its
 * conditions, the boxes its message steps show, and the stage each step moves the quest to. Ticks are the user's
 * revision 243 capture's (OneSmallFavour.bin); the text the triggers key on is the imported transcript's, which
 * osrsreboxed-db aligned with that capture.
 *
 * An NPC's own options in a quest menu (Wiki `quest=no`) carry no steps of their own, or call a reference to another
 * transcript ("(Quest dialogue shows)", "Continues in Transcript:Current Affairs"); choosing one ends this
 * conversation and plays the option from the NPC's own dialogue, as live continues in it (t1652, t1975, t2128,
 * t3363). Aggie's dyes, the Apothecary's potions and Cromperty's essence claim are run by their own pages' plugins,
 * so those options go the same way.
 */
module.exports = function attachDialogue(api, osf) {
  const { STAGE, NPC, ITEM, PAGE, state, has, owns, ownedCount, add, take, amount, talks } = osf;
  const { questStartMessage } = require("../QuestRuntime");

  const A = "the-various-favours-are-asked-";
  const B = "heading-back-to-complete-the-favours-";
  const START_HOOK = "quest:one-small-favour:start";
  /** Ours: no capture or Wiki text for refusing the start. */
  const REQUIREMENTS_MESSAGE =
    "You need to have completed Shilo Village and Rune Mysteries, with 36 Agility, 25 Crafting, 18 Herblore and 30 Smithing, before Yanni will ask this favour.";
  const NOT_ENOUGH_COINS = "You don't have enough coins."; // Ours: the transcript has no line for it

  /** Players whose conversation is being handed to the NPC's own dialogue: our selector stands aside once. */
  const passing = new WeakSet();
  /** The vane part a player is fixing or fitting, for the conditions of the section that says so. */
  const pendingPart = new WeakMap();

  const isPage = (page) => String(page ?? "").replace(/^Transcript:/, "") === PAGE;
  // `pages` lists every page that reaches the NPC (the Apothecary's eight); once a transcript plays, only it counts.
  const onPage = (event) => (event.playing ? isPage(event.playing.page) : (event.pages ?? []).some((entry) => isPage(entry?.page ?? entry)));
  const idOf = (event) => event.definition?.getId?.() ?? event.npcId;
  const is = (set, id) => (set instanceof Set ? set.has(id) : set === id);
  const otherQuest = (player, key, what) => {
    const request = { player, key, complete: false, started: false, stage: 0 };
    api.emitCustomEvent(`quest:${what}`, request);
    return what === "is-complete" ? request.complete === true : what === "is-started" ? request.started === true : request.stage | 0;
  };

  // ==========================================================================
  // Which section plays
  // ==========================================================================

  function variantFor(player, npcId, stage) {
    const holds = (itemId, count = 1) => has(player, itemId, count);
    const lost = (itemId) => !owns(player, itemId);
    if (stage <= 0) return npcId === NPC.YANNI ? "starting-up-speaking-to-yanni-salika" : null;

    if (npcId === NPC.YANNI) {
      if (stage >= STAGE.REWARDED) return null;
      if (stage === STAGE.MAHOGANY && holds(ITEM.RED_MAHOGANY_LOG)) return "finishing-up-returning-to-yanni-salika-with-the-red-mahogany";
      return "starting-up-speaking-to-yanni-salika-returning-to-yanni-without-completing-the-favour";
    }
    if (NPC.FORESTERS.has(npcId)) {
      const ask = `${A}asking-jungle-forester-for-red-mahogany`;
      if (stage === STAGE.STARTED) return ask;
      if (stage < STAGE.BRIAN) return lost(ITEM.BLUNT_AXE) ? `${ask}-returning-to-the-jungle-forester-after-losing-the-blunt-axe`
        : `${ask}-returning-to-the-jungle-forester-without-completing-the-favour`;
      if (stage < STAGE.WITNESS) return `${ask}-returning-to-the-jungle-forester-without-completing-the-favour`;
      // Brian's box hands the axe over before its continue moves 265 to 270; a player who closed it there still holds the axe.
      if (stage === STAGE.WITNESS || stage === STAGE.SHARP_AXE) return holds(ITEM.SHARPENED_AXE) ? `${B}jungle-forester-with-the-sharpened-axe`
        : `${ask}-returning-to-the-jungle-forester-without-completing-the-favour`;
      if (stage === STAGE.MAHOGANY) return lost(ITEM.RED_MAHOGANY_LOG) ? `${B}jungle-forester-losing-the-red-mahogany-logs`
        : `${B}jungle-forester-with-the-red-mahogany`;
      return null;
    }
    if (npcId === NPC.SHANKS) {
      if (stage === STAGE.AXE) return `${A}asking-captain-shanks-for-axe-sharpening`;
      if (stage === STAGE.SHANKS) return `${A}asking-captain-shanks-for-axe-sharpening-talking-to-captain-shanks-again`;
      return null;
    }
    if (npcId === NPC.BRIAN) {
      if (stage === STAGE.AXE || stage === STAGE.SHANKS) return `${A}asking-brian-to-sharpen-the-axe`;
      if (stage < STAGE.WITNESS) return `${A}asking-brian-to-sharpen-the-axe-returning-to-brian-without-completing-the-favour`;
      if (stage === STAGE.WITNESS) return `${B}brian-before-getting-the-axe`;
      if (stage === STAGE.SHARP_AXE) return lost(ITEM.SHARPENED_AXE) ? `${B}brian-without-the-axe` : `${B}brian-with-the-axe`;
      return null;
    }
    if (NPC.AGGIES.has(npcId)) {
      if (stage === STAGE.BRIAN) return `${A}asking-aggie-to-be-a-character-witness`;
      if (stage < STAGE.JIMMY_FREED) {
        // Between the ask and Jimmy's release Aggie is shared: Prince Ali Rescue's paste plays while it runs.
        const princeAli = otherQuest(player, "prince_ali_rescue", "is-started") && !otherQuest(player, "prince_ali_rescue", "is-complete");
        return stage > STAGE.BRIAN && !princeAli
          ? `${A}asking-aggie-to-be-a-character-witness-returning-to-aggie-without-completing-the-favour` : null;
      }
      if (stage === STAGE.JIMMY_FREED) return `${B}aggie`;
      return null;
    }
    if (NPC.JOHANHUS.has(npcId)) {
      if (stage === STAGE.AGGIE) return `${A}asking-johanhus-about-jimmy-s-release`;
      if (stage > STAGE.AGGIE && stage < STAGE.CAGES_DELIVERED) {
        return `${A}asking-johanhus-about-jimmy-s-release-returning-to-johanhus-without-completing-the-favour`;
      }
      if (stage === STAGE.CAGES_DELIVERED) return `${B}johanhus`;
      return null;
    }
    if (npcId === NPC.FRED) {
      if (stage === STAGE.JOHANHUS) return `${A}asking-fred-for-chickens`;
      if (stage === STAGE.FRED) return `${A}asking-fred-for-chickens-returning-to-fred-before-speaking-to-seth`;
      if (stage >= STAGE.CAGES_DELIVERED && stage < STAGE.JIMMY_FREED) return `${B}fred`;
      return null;
    }
    if (npcId === NPC.SETH) {
      const ask = `${A}asking-seth-groats-for-chickens`;
      if (stage === STAGE.FRED) return ask;
      if (stage === STAGE.SETH) return `${ask}-talking-to-him-again-before-talking-to-horvik`;
      if (stage > STAGE.SETH && stage < STAGE.CHICKEN_CAGES) return `${ask}-after-accepting-a-new-favour-from-horvik`;
      if (stage === STAGE.CHICKEN_CAGES) {
        return holds(ITEM.CHICKEN_CAGE, 5) ? `${B}seth-with-all-chicken-cages` : `${B}seth-without-all-the-chicken-cages`;
      }
      if (stage === STAGE.CAGES_DELIVERED) return `${B}seth-after-delivering-the-cages-before-rescuing-jimmy`;
      return null;
    }
    if (npcId === NPC.HORVIK) {
      if (stage === STAGE.SETH) return `${A}asking-horvik-about-chicken-cages`;
      if (stage > STAGE.SETH && stage < STAGE.SALTS) return `${A}asking-horvik-about-chicken-cages-returning-to-horvik-without-medicine`;
      if (stage === STAGE.SALTS) {
        const tincture = holds(ITEM.HERBAL_TINCTURE);
        const salts = holds(ITEM.BREATHING_SALTS);
        if (tincture && salts) return `${B}horkiv-giving-the-items-to-horkiv-with-the-tincture-and-breathing-salts`;
        if (tincture) return `${B}horkiv-giving-the-items-to-horkiv-with-only-the-herbal-tincture`;
        if (salts) return `${B}horkiv-giving-the-items-to-horkiv-with-only-breathing-salts`;
        return `${A}asking-horvik-about-chicken-cages-returning-to-horvik-without-medicine`;
      }
      if (stage === STAGE.MEDICINE) {
        const cages = amount(player, ITEM.PIGEON_CAGE);
        if (cages >= 5) return `${B}horkiv-getting-the-chicken-cages-with-enough-pigeon-cages`;
        return cages > 0 ? `${B}horkiv-getting-the-chicken-cages-without-enough-pigeon-cages`
          : `${B}horkiv-getting-the-chicken-cages-without-any-pigeon-cages`;
      }
      if (stage === STAGE.CHICKEN_CAGES) {
        return cagesMissing(player) === 0 ? `${B}horkiv-with-all-the-chicken-cages`
          : `${B}horkiv-getting-the-chicken-cages-without-some-of-the-chicken-cages`;
      }
      return null;
    }
    if (npcId === NPC.APOTHECARY) {
      const ask = `${A}asking-the-apothecary-for-medicine`;
      if (stage === STAGE.HORVIK || stage === STAGE.TINCTURE) return ask;
      if (stage === STAGE.POT_SMASHED) {
        return `${ask}-speaking-to-the-apothecary-after-refusing-to-go-to-barbarian-village`;
      }
      if (stage > STAGE.POT_SMASHED && stage < STAGE.POT_LIDS) return `${ask}-returning-to-the-apothecary-without-the-airtight-pot`;
      if (stage === STAGE.POT_LIDS) {
        return holds(ITEM.AIRTIGHT_POT) ? `${B}apothecary-with-an-airtight-pot` : `${ask}-returning-to-the-apothecary-without-the-airtight-pot`;
      }
      if (stage === STAGE.SALTS) {
        return lost(ITEM.BREATHING_SALTS) ? `${B}apothecary-without-breathing-salts` : `${B}apothecary-with-breathing-salts`;
      }
      return null;
    }
    if (npcId === NPC.TASSIE) {
      if (stage === STAGE.APOTHECARY) return `${A}tassie-s-request`;
      if (stage > STAGE.APOTHECARY && stage < STAGE.HAMMERSPIKE_YIELDS) {
        return `${A}tassie-s-request-returning-to-tassie-without-completing-the-favour`;
      }
      if (stage === STAGE.HAMMERSPIKE_YIELDS) return `${B}tassie`;
      // Ours: the lesson again (and its clay) for a player with no lid, pot or clay left; the Wiki has no line for it.
      if (stage === STAGE.POT_LIDS && ![ITEM.UNFIRED_POT_LID, ITEM.POT_LID, ITEM.AIRTIGHT_POT].some((id) => owns(player, id)) && !holds(ITEM.SOFT_CLAY)) {
        return `${B}tassie`;
      }
      return null;
    }
    if (npcId === NPC.HAMMERSPIKE) {
      if (stage === STAGE.TASSIE) return `${A}dealing-with-hammerspike-talking-to-hammerspike`;
      if (stage > STAGE.TASSIE && stage < STAGE.SANFEW_AGREED) {
        return `${A}dealing-with-hammerspike-returning-to-hammerspike-without-completing-the-favour`;
      }
      if (stage === STAGE.SANFEW_AGREED) return `${B}hammerspike-reporting-to-hammerspike`;
      if (stage >= STAGE.GANG && stage < STAGE.GANG_THREE) return `${B}hammerspike-after-he-changes-his-mind`;
      if (stage >= STAGE.GANG_THREE && stage < STAGE.REWARDED) return `${B}hammerspike-after-defeating-his-men`;
      return null;
    }
    if (NPC.GANG.has(npcId)) {
      if (stage >= STAGE.TASSIE && stage < STAGE.GANG) return `${A}dealing-with-hammerspike-talking-to-hammerspike-s-gang-members`;
      return null;
    }
    if (npcId === NPC.SANFEW) {
      if (stage === STAGE.HAMMERSPIKE) return `${A}asking-sanfew-to-take-hammerspike-as-an-initiate`;
      if (stage > STAGE.HAMMERSPIKE && stage < STAGE.TRASH_INSTALLED) {
        return `${A}asking-sanfew-to-take-hammerspike-as-an-initiate-returning-to-sanfew-without-completing-the-favour`;
      }
      if (stage === STAGE.TRASH_INSTALLED) return `${B}sanfew`;
      return null;
    }
    if (NPC.BLEEMADGE.has(npcId)) {
      const tea = `${A}giving-bleemadge-the-tea-and-talking-about-sanfew-s-favour`;
      if (stage === STAGE.SANFEW || stage === STAGE.TEA_MADE) {
        return osf.hasGuthixRest(player) ? tea : `${A}talking-to-bleemadge-without-guthix-s-rest`;
      }
      if (stage === STAGE.TEA_GIVEN) return `${tea}-before-accepting-bleemadge-s-favour`;
      if (stage > STAGE.TEA_GIVEN && stage < STAGE.REPORT_SHOWN) return `${tea}-returning-to-bleemadge-without-completing-the-favour`;
      if (stage === STAGE.REPORT_SHOWN) return `${B}bleemadge`;
      return null;
    }
    if (npcId === NPC.ARHEIN) {
      // The ask only (88, 90); in between Arhein is his own (CurrentAffairs.Quest.js keeps out on the same stages).
      if (stage === STAGE.BLEEMADGE || stage === STAGE.ARHEIN) return `${A}talking-t-r-a-s-h-to-arhein`;
      if (stage === STAGE.REPORT) {
        return holds(ITEM.WEATHER_REPORT) ? `${B}arheim-with-the-weather-report` : `${A}talking-t-r-a-s-h-to-arhein`;
      }
      if (stage === STAGE.REPORT_SHOWN) return `${B}arheim-after-submitting-the-weather-report`;
      return null;
    }
    if (npcId === NPC.FARSIGHT) {
      const vane = `${B}farsight-weather-vane-talking-to-farsight-after-`;
      if (stage === STAGE.ARHEIN) return `${A}asking-farsight-for-a-forecast`;
      if (stage > STAGE.ARHEIN && stage < STAGE.PETRA_FREED) {
        return `${A}asking-farsight-for-a-forecast-talking-to-phantuwti-fanstuwi-farsight-again`;
      }
      if (stage >= STAGE.PETRA_FREED && stage < STAGE.SHOW_VANE) return `${B}farsight-after-freeing-petra`;
      if (stage >= STAGE.SHOW_VANE && stage < STAGE.VANE_PARTS) return `${B}farsight-before-fixing-the-weather-vane`;
      if (stage === STAGE.VANE_PARTS) return osf.vanePartsLost(player) ? `${vane}losing-the-parts` : `${vane}retrieving-the-parts`;
      if (stage === STAGE.VANE_FIXED) return `${B}farsight-after-repairing-the-weather-vane`;
      if (stage === STAGE.REPORT) {
        return lost(ITEM.WEATHER_REPORT) ? `${B}farsight-after-losing-the-weather-report` : `${B}farsight-with-the-weather-report`;
      }
      return null;
    }
    if (NPC.CROMPERTY.has(npcId)) {
      if (stage === STAGE.SCULPTURE) return `${A}asking-wizard-cromperty-for-a-spell`;
      if (stage > STAGE.SCULPTURE && stage < STAGE.IRON_OXIDE) {
        return `${A}asking-wizard-cromperty-for-a-spell-returning-to-wizard-cromperty-without-completing-the-favour`;
      }
      if (stage === STAGE.IRON_OXIDE) {
        return holds(ITEM.IRON_OXIDE) ? `${B}wizard-cromperty-with-the-iron-oxide`
          : `${A}asking-wizard-cromperty-for-a-spell-returning-to-wizard-cromperty-without-completing-the-favour`;
      }
      if (stage >= STAGE.SCROLL && stage < STAGE.PETRA_FREED) {
        return lost(ITEM.ANIMATE_ROCK_SCROLL) ? `${B}wizard-cromperty-after-losing-the-animate-rock-scroll`
          : `${B}wizard-cromperty-with-the-animate-rock-scroll`;
      }
      return null;
    }
    if (npcId === NPC.TINDEL) {
      const ask = `${A}asking-tindel-marchant-for-iron-oxide`;
      if (stage === STAGE.CROMPERTY) return ask;
      if (stage >= STAGE.TINDEL && stage < STAGE.COMFY_MATTRESS) {
        return lost(ITEM.STODGY_MATTRESS) ? `${ask}-returning-to-tindel-marchant-after-losing-the-mattress`
          : `${ask}-returning-to-tindel-marchant-without-completing-the-favour`;
      }
      if (stage === STAGE.COMFY_MATTRESS) return `${B}tindel-with-the-feathered-mattress`;
      if (stage === STAGE.IRON_OXIDE) return lost(ITEM.IRON_OXIDE) ? `${B}tindel-after-losing-the-iron-oxide` : `${B}tindel-with-the-iron-oxide`;
      return null;
    }
    if (NPC.RANTZ.has(npcId)) {
      if (stage === STAGE.TINDEL) return `${A}asking-rantz-the-ogre-for-a-mattress`;
      if (stage >= STAGE.RANTZ && stage < STAGE.LIGHTS_ON) return `${A}asking-rantz-the-ogre-for-a-mattress-returning-to-rantz-without-completing-the-favour`;
      if (stage === STAGE.LIGHTS_ON) return `${B}rantz-after-helping-with-the-gnome-glider`;
      if (stage === STAGE.COMFY_MATTRESS) {
        return lost(ITEM.COMFY_MATTRESS) ? `${B}rantz-after-losing-the-comfy-mattress` : `${B}rantz-with-the-comfy-mattress`;
      }
      return null;
    }
    if (NPC.GNORMADIUM.has(npcId)) {
      const help = `${A}helping-gnormadium-with-the-gnome-glider`;
      if (stage >= STAGE.COMPLETE) return { page: "Gnormadium Avlafrim", variant: "after-one-small-favour" };
      if (stage === STAGE.RANTZ) return help;
      if (stage === STAGE.LIGHTS) {
        if (!holds(ITEM.CHISEL)) return `${help}-obtaining-a-chisel`;
        return osf.gemWanted(player) ? `${help}-obtaining-more-uncut-gems` : `${help}-before-repairing-the-lights`;
      }
      if (stage === STAGE.LIGHTS_FIXED) return `${help}-after-fixing-the-lights`;
      if (stage >= STAGE.LIGHTS_ON) return `${help}-talking-to-gnormadium-again`;
      return null;
    }
    return null;
  }

  /** Players whose Talk-to is being looked at -> whether this quest's page is what it plays: the first plugin to name a section wins. */
  const choosing = new WeakMap();

  function selectVariant(event) {
    const { player } = event;
    if (!player || passing.has(player)) return null;
    const variant = variantFor(player, idOf(event), state.getStage(player));
    if (variant && choosing.has(player)) choosing.set(player, true);
    return variant;
  }

  // ==========================================================================
  // Conditions
  // ==========================================================================

  /** Conditions named by their text: the NPCs' own options and the start's warning. */
  const TEXT_CONDITIONS = new Map([
    ["If the player has a combat level less than 45:", (p) => p.getSkillManager().getCombatLevel() < 45],
    ["If Aggie is in her one-option form:", (p, e) => idOf(e) === NPC.AGGIE_ONE_OPTION],
    ["If Aggie is in her two-option form:", (p, e) => idOf(e) === NPC.AGGIE_TWO_OPTION],
    ["After the Ratcatchers quest:", (p) => otherQuest(p, "ratcatchers", "is-complete")],
    ["If player has not started Romeo & Juliet:", (p) => !otherQuest(p, "romeo_and_juliet", "is-started")],
    ["If the player has completed Romeo & Juliet:", (p) => otherQuest(p, "romeo_and_juliet", "is-complete")],
    ["If Eadgar's Ruse has been completed:", (p) => otherQuest(p, "eadgars_ruse", "is-complete")],
    ["If Zogre Flesh Eaters has been partially completed:",
      (p) => otherQuest(p, "zogre_flesh_eaters", "is-started") && !otherQuest(p, "zogre_flesh_eaters", "is-complete")],
    ["If Current Affairs has not been started:", (p) => !otherQuest(p, "current_affairs", "is-started")],
    ["If the medium Ardougne Diary is completed:", (p) => {
      const request = { player: p, diary: "ardougne", tier: "medium", complete: false };
      api.emitCustomEvent("diary:is-complete", request);
      return request.complete === true;
    }],
  ]);
  /** Romeo & Juliet's stage 40: Father Lawrence has been talked to (RomeoAndJuliet.Quest.js STAGE.LAWRENCE). */
  const ROMEO_LAWRENCE = 40;

  const coinsAtLeast = (n) => (p) => has(p, ITEM.COINS, n);
  const coinsBelow = (n) => (p) => !has(p, ITEM.COINS, n);
  const vaneRoom = new WeakMap();
  const CONDITIONS = new Map([
    ["b6-Anp", (p) => !has(p, ITEM.BLUNT_AXE)],
    ["-e5oRH", (p) => !has(p, ITEM.STEEL_BAR, 3)],
    ["mqzK4R", (p) => has(p, ITEM.STEEL_BAR, 3)],
    ["ICVUtB", (p) => !owns(p, ITEM.HERBAL_TINCTURE)],
    ["q6QSGi", coinsBelow(10)], ["ikhDn6", coinsAtLeast(10)],
    ["88K3dn", coinsBelow(500)], ["a5al5_", coinsAtLeast(500)],
    ["sxngz5", (p) => !has(p, ITEM.STODGY_MATTRESS)], ["mdWr29", (p) => !has(p, ITEM.STODGY_MATTRESS)],
    ["J4DYx2", (p) => has(p, ITEM.STODGY_MATTRESS)], ["ZP9lkf", (p) => has(p, ITEM.STODGY_MATTRESS)],
    ["dMyGSb", coinsBelow(200)], ["nHmTio", coinsAtLeast(200)],
    ["eJqjrp", coinsBelow(200)], ["psbw4U", coinsAtLeast(200)],
    ["yXCvko", coinsBelow(100)], ["gfEKIx", coinsAtLeast(100)],
    ["fJ6la5", (p) => !osf.nearSculpture(p)], ["uqtVzz", (p) => osf.nearSculpture(p)],
    // The vane search's two gates follow each other in the record: the room is decided at the first, before its three
    // parts are handed out, or the second ("fewer than three free") would pass too and show the no-room box after them.
    ["VDA6gD", (p) => { const room = p.getInventory().getFreeSlots() >= 3; vaneRoom.set(p, room); return room; }],
    ["qb1gKa", (p) => { const room = vaneRoom.has(p) ? vaneRoom.get(p) : p.getInventory().getFreeSlots() >= 3; vaneRoom.delete(p); return !room; }],
    ["pCOOeX", (p) => pendingPart.get(p) === "ornament"], ["W2jBPO", (p) => pendingPart.get(p) === "directionals"],
    ["rSHT3a", (p) => pendingPart.get(p) === "pillar"],
    ["-WkeEZ", (p) => pendingPart.get(p) === "ornament"], ["oVMhAI", (p) => pendingPart.get(p) === "directionals"],
    ["uOuBas", (p) => pendingPart.get(p) === "pillar"],
    ["BZUOhc", (p) => osf.vaneComplete(p)],
    ["ih_c4H", (p) => !has(p, ITEM.AIRTIGHT_POT)], ["dWiVwe", (p) => has(p, ITEM.AIRTIGHT_POT)],
    ["kykUbG", coinsBelow(200)], ["wWGutE", coinsAtLeast(200)],
    ["u6jo5G", (p) => !has(p, ITEM.CHICKEN_CAGE)], ["tbn-SK", (p) => has(p, ITEM.CHICKEN_CAGE)],
    ["Eeseq9", coinsBelow(200)], ["o-UH8V", coinsAtLeast(200)],
    ["kdHSLb", (p) => amount(p, ITEM.PIGEON_CAGE) < cagesMissing(p)],
    ["_qMM3G", (p) => !has(p, ITEM.COINS, 100 * cagesMissing(p))],
    ["c0pX3D", (p) => amount(p, ITEM.PIGEON_CAGE) >= cagesMissing(p) && has(p, ITEM.COINS, 100 * cagesMissing(p))],
  ]);

  /** Horvik's blanks: "[a/the] pigeon cage[s] and [X] gold" for the cages still missing, 100 coins each (Wiki). */
  function fillCages(text, missing) {
    return text.replace("[a/the]", missing === 1 ? "a" : "the").replace(/cage\[s\]/g, missing === 1 ? "cage" : "cages")
      .replace("[X]", String(100 * missing));
  }

  /** The option for too few cages, "[a single/X] pigeon cage[s]", and the player's line on it, "[number] pigeon cages". */
  function fillFew(text, cages) {
    return text.replace(/\[(?:a single\/X|number)\] pigeon cage(?:\[s\]|s)/, cages === 1 ? "a single pigeon cage" : `${cages} pigeon cages`);
  }

  /** The cages Seth still lacks, wherever the player has put the others. */
  function cagesMissing(player) {
    return Math.max(0, 5 - ownedCount(player, ITEM.CHICKEN_CAGE));
  }

  function answerCondition(event) {
    if (!event.player || !onPage(event)) return null;
    const byId = CONDITIONS.get(event.stepId);
    if (byId) return byId(event.player, event);
    const text = String(event.text ?? "");
    if (text.startsWith("If the player has started the Romeo & Juliet quest and talked to Father Lawrence")) {
      const stage = otherQuest(event.player, "romeo_and_juliet", "get-stage");
      return stage >= ROMEO_LAWRENCE && !otherQuest(event.player, "romeo_and_juliet", "is-complete");
    }
    const byText = TEXT_CONDITIONS.get(text);
    return byText ? byText(event.player, event) : null;
  }

  // ==========================================================================
  // Menus
  // ==========================================================================

  // OSF's copies of an option can differ from the NPC's own page by punctuation alone (Aggie's
  // "Can you make dyes for me, please?" vs her page's "Can you make dyes for me please?").
  const bare = (text) => (typeof text === "string" ? text.replace(/[,.!?]/g, "").trim() : text);
  const findOption = (options, text) => (options ?? []).find((option) => option.text === text)
    ?? (options ?? []).find((option) => bare(option.text) === bare(text));
  function nestedOption(option, text) {
    for (const step of option?.steps ?? []) {
      if (step?.type !== "choice") continue;
      const found = findOption(step.options, text);
      if (found) return found;
    }
    return null;
  }

  /**
   * Live's menus where the transcript shows the first time only: Phantuwti's quest option skips to the part of the
   * talk the player stopped at (t5738 "I'll run you through...", t5799 "Why can't you get a clear picture?"), and
   * Gnormadium names the gem the player needs (t4615 "I need a new opal to fix the lights.").
   */
  function adjustMenu(notice) {
    const { player } = notice;
    if (!player) return;
    const options = notice.options ?? [];
    const apothecary = notice.npcId === NPC.APOTHECARY && findOption(options, "Talk about One Small Favour.");
    if (apothecary) {
      const steps = apothecaryFavour(apothecary.steps, state.getStage(player));
      if (steps) notice.options = options.map((option) => (option === apothecary ? { ...option, steps } : option));
      return;
    }
    // Cromperty's "Chat." is a choice only beside the essence claim, which his own unit takes out without the Ardougne
    // Diary's reward: 7f3bb30e t3442-t3451 goes straight on.
    if (isPage(notice.playing?.page) && NPC.CROMPERTY.has(notice.npcId) && options.length === 1 && options[0].text === "Chat.") {
      notice.direct = true;
      return;
    }
    // Sanfew's menu has the dwarf only once he has been asked about dwarves (e7f12737 t1911-t1923, fc1f7ab9 t1892-t1904).
    const dwarf = notice.npcId === NPC.SANFEW && findOption(options, "A dwarf I know wants to become an initiate.");
    if (dwarf) {
      if (notice.chosen === "Do you accept dwarves?") askedOfDwarves.add(notice.playing);
      if (!askedOfDwarves.has(notice.playing)) notice.options = options.filter((option) => option !== dwarf);
      return;
    }
    const released = findOption(options, "I've released Petra, she should have returned.");
    if (released && notice.npcId === NPC.FARSIGHT) {
      const stage = state.getStage(player);
      if (stage !== STAGE.RUN_THROUGH && stage !== STAGE.COMPLICATED) return;
      const runThrough = nestedOption(released, "I'll run you through if you don't give me that weather report.");
      const picture = stage === STAGE.COMPLICATED ? nestedOption(runThrough, "Why can't you get a clear picture?") : runThrough;
      if (!picture) return;
      const replacement = stage === STAGE.COMPLICATED
        ? { ...picture, steps: [{ player: "Why can't you get a clear picture?" }, ...picture.steps] }
        : picture;
      notice.options = options.map((option) => (option === released ? replacement : option));
      return;
    }
    const cageOption = options.find((option) => String(option.text).includes("pigeon cage[s] and [X] gold"));
    if (cageOption) {
      const missing = cagesMissing(player);
      quotedCages.set(notice.playing, missing);
      notice.options = options.map((option) => (option === cageOption ? fillWith(option, (text) => fillCages(text, missing)) : option));
      return;
    }
    const fewOption = options.find((option) => String(option.text).includes("[a single/X] pigeon cage[s]"));
    if (fewOption) {
      const cages = amount(player, ITEM.PIGEON_CAGE);
      notice.options = options.map((option) => (option === fewOption ? fillWith(option, (text) => fillFew(text, cages)) : option));
      return;
    }
    const gemOption = options.find((option) => String(option.text).includes("[opal/jade/red topaz]"));
    if (gemOption) {
      const gem = osf.gemWanted(player);
      if (!gem) return;
      pendingGem.set(notice.playing, gem); // keep the offer with this playback, even if another light needs a gem later
      notice.options = options.map((option) => (option === gemOption ? fillGem(option, gem) : option));
    }
  }

  /** Talks in which Sanfew has been asked whether he accepts dwarves. */
  const askedOfDwarves = new WeakSet();

  /**
   * The Apothecary's breathing salts. At 62 he is asked after them alone, "for Horvik", and gets them out again: the pot is
   * smashed only on the line that sets 63 (e7f12737 t1406-t1433, after a talk left at t1406). An empty box with no continue
   * stands for a tick where he turns to look for them, picks them up and stumbles (t1385, t1400, t1404).
   */
  function apothecaryFavour(steps, stage) {
    if (stage !== STAGE.HORVIK && stage !== STAGE.TINCTURE) return null;
    const played = [];
    for (const step of steps ?? []) {
      played.push(step);
      const emptyBox = APOTHECARY_PAUSES.get(step.id ?? step.text);
      if (emptyBox) played.push({ type: "action", id: emptyBox });
    }
    if (stage === STAGE.HORVIK) return played;
    const looking = played.findIndex((step) => String(step.text).startsWith("Oh, yes, breathing salts...erm"));
    return looking < 0 ? null : [{ player: "What about the breathing salts for Horvik?" }, ...played.slice(looking)];
  }

  /** The empty box for a tick, and the talk after it if it is still the one waiting. */
  function emptyBox(event, animation) {
    const { player, npc } = event;
    const dialogues = player.getDialogueManager();
    const sender = player.getPacketSender();
    event.handled = true;
    event.wait = (resume) => {
      const waiting = dialogues.getCurrent();
      const owner = dialogues.getOwner() ?? {}, going = talks.going(event); // the talk's own box
      if (animation) npc?.performAnimation?.(new api.core.Animation(animation, 30));
      sender.withChatboxOwner(owner, () => api.core.StatementDialogue.send(player, "", false));
      osf.later(player, 1, () => { if (going() && dialogues.getCurrent() === waiting && sender.getChatboxOwner() === owner) resume(); });
    };
  }

  function fillWith(value, fill) {
    if (Array.isArray(value)) return value.map((entry) => fillWith(entry, fill));
    if (typeof value === "string") return fill(value);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, fillWith(entry, fill)]));
  }

  function fillGem(value, gem) {
    if (Array.isArray(value)) return value.map((entry) => fillGem(entry, gem));
    if (typeof value === "string") return value.replace(/\[opal\/jade\/red topaz\]/g, gem);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, fillGem(entry, gem)]));
  }

  // ==========================================================================
  // Handing an option to the NPC's own dialogue
  // ==========================================================================

  /** Own options whose mechanics live in the NPC's own page (dyes, insults, potions, essence, diaries). */
  const OWN_PAGE_OPTIONS = new Set([
    "What could you make for me?", "Can you make dyes for me, please?", "You mad old witch, you can't help me.",
    "Can you make potions for me?", "Talk about the Ratcatchers Quest.", "Claim free pure essence.",
    "I have a question about my Achievement Diary.",
  ]);

  function playsElsewhere(event) {
    if (OWN_PAGE_OPTIONS.has(event.option)) return true;
    const option = event.chosen ?? osf.optionNamed(event.option, event.stepId, event.playing);
    if (!option) return false;
    const steps = option.steps ?? [];
    if (steps.length === 0) return true;
    return steps.length === 1 && steps[0].type === "call" && osf.isReferenceBranch(steps[0].branch);
  }

  // Another plugin holding a transcript for a quest stage (Captain Shanks's, LadyOfTheWaves) asks whether this is a hand-over.
  api.onCustomEvent("one-small-favour:handing-over", (request) => {
    if (request?.player && passing.has(request.player)) request.passing = true;
  });

  const DECLINES = new Set(["I'm okay, thanks.", "Ok, thanks.", "Hmm, sorry, not interested."]);

  /**
   * The NPC's own copy of the option picked: in its first menu or one menu down ("Talk about something else." >
   * "Talk about Romeo & Juliet."), else in a menu under a condition (the Apothecary's follows his Combat path voucher check).
   */
  function ownOption(steps, text) {
    const inMenu = (menu) => findOption(menu?.options, text) ?? (menu?.options ?? []).map((entry) => nestedOption(entry, text)).find(Boolean);
    const menus = (list) => (list ?? []).flatMap((step) => (step?.type === "choice" ? [step] : step?.type === "condition" ? menus(step.steps) : []));
    return inMenu(steps.find((step) => step?.type === "choice")) ?? menus(steps).map(inMenu).find(Boolean) ?? null;
  }

  function handOver(event) {
    const { player, npc, option } = event;
    const npcId = event.npcId;
    passing.add(player);
    try {
      const request = {
        player, npc, npcId, handled: false,
        select: (steps) => {
          const own = ownOption(steps, option);
          if (own) return own.steps;
          // A way out of the menu ("I'm okay, thanks.") that the NPC's own page doesn't have just ends the chat.
          return DECLINES.has(option) ? [] : steps;
        },
      };
      talks.endAt(event);
      event.end = true;
      api.emitCustomEvent("npc-dialogue:start", request);
    } finally {
      passing.delete(player);
    }
  }

  // ==========================================================================
  // Choices
  // ==========================================================================

  /** [npc, option, stage it applies at, stage it moves to]: the recorded pick that moved varp 416. */
  const CHOICE_STAGES = [
    [NPC.AGGIES, "Oh, okay, I'll see if I can find Jimmy.", STAGE.BRIAN, STAGE.AGGIE],
    [NPC.JOHANHUS, "Ok, Jimmy has to be worth more than a few scrawny chickens!", STAGE.AGGIE, STAGE.JOHANHUS],
    [NPC.SETH, "Oh, ok! I guess it's not that much further to Varrock!", STAGE.FRED, STAGE.SETH],
    [NPC.APOTHECARY, "I guess I can go to the Barbarian Village.", STAGE.POT_SMASHED, STAGE.APOTHECARY],
    [NPC.TASSIE, "Ok, I'll deal with Hammerspike!", STAGE.APOTHECARY, STAGE.TASSIE],
    [NPC.HAMMERSPIKE, "Ok, another favour...I think I can manage that.", STAGE.TASSIE, STAGE.HAMMERSPIKE],
    [NPC.SANFEW, "Yep, it's a deal.", STAGE.HAMMERSPIKE, STAGE.SANFEW],
    [NPC.BLEEMADGE, "Ok, I'll go and get you some T.R.A.S.H.", STAGE.TEA_GIVEN, STAGE.BLEEMADGE],
    [NPC.ARHEIN, "Yes, Ok, I'll do it!", STAGE.BLEEMADGE, STAGE.ARHEIN],
    [NPC.FARSIGHT, "Yes, Ok, I'll do it.", STAGE.ARHEIN, STAGE.FARSIGHT],
    [NPC.CROMPERTY, "Oh! Ok, one more 'small favour' isn't going to kill me...I hope!", STAGE.SCULPTURE, STAGE.CROMPERTY],
    [NPC.RANTZ, "Ok, I'll see what I can do.", STAGE.TINDEL, STAGE.RANTZ],
    [NPC.GNORMADIUM, "Yes, I'll take a look at them.", STAGE.RANTZ, STAGE.LIGHTS],
    [NPC.FARSIGHT, "I'll run you through if you don't give me that weather report.", STAGE.PETRA_FREED, STAGE.RUN_THROUGH],
    [NPC.BLEEMADGE, "Hey there, did you get your T.R.A.S.H?", STAGE.REPORT_SHOWN, STAGE.TRASH_INSTALLED],
    [NPC.AGGIES, "Good news! Jimmy has been released!", STAGE.JIMMY_FREED, STAGE.WITNESS],
  ];

  function handleChoice(event) {
    const { player, option } = event;
    if (!player || !onPage(event)) return;
    const npcId = idOf(event);
    if (npcId !== NPC.YANNI && playsElsewhere(event)) {
      handOver(event);
      return;
    }
    const stage = state.getStage(player);
    for (const [npcs, text, from, to] of CHOICE_STAGES) {
      if (text === option && is(npcs, npcId) && stage === from) {
        state.setStage(player, to);
        return;
      }
    }
    if (npcId === NPC.TINDEL && option === "Okay, here's 100 coins for another mattress..." && !has(player, ITEM.COINS, 100)) {
      talks.endAt(event);
      player.sendMessage(NOT_ENOUGH_COINS);
      return;
    }
    // The page has no step for it: his words are that another costs 100 coins.
    if (NPC.CROMPERTY.has(npcId) && option === "Ok, here you go!" && stage >= STAGE.SCROLL) {
      if (owns(player, ITEM.ANIMATE_ROCK_SCROLL)) return talks.endAt(event);
      if (!take(player, ITEM.COINS, 100)) {
        talks.endAt(event);
        player.sendMessage(NOT_ENOUGH_COINS);
        return;
      }
      add(player, ITEM.ANIMATE_ROCK_SCROLL);
      return;
    }
    if (npcId === NPC.FARSIGHT && option === "Ok, I'll pay for them!") {
      if (!osf.vanePartsLost(player)) return talks.endAt(event); // all found meanwhile: nothing to pay for
      if (!take(player, ITEM.COINS, 1000)) {
        talks.endAt(event);
        player.sendMessage(NOT_ENOUGH_COINS);
        return;
      }
      osf.regrantVaneParts(player);
    }
  }

  // ==========================================================================
  // Lines
  // ==========================================================================

  /** [npc, line, stage it applies at, stage it moves to]: varp 416 moved on continuing these lines. */
  const LINE_STAGES = [
    [NPC.FRED, "Well, do you know someone who does have a month's supply?", STAGE.JOHANHUS, STAGE.FRED],
    [NPC.APOTHECARY, "Oh blimey...I've dropped the pot and smashed it!", STAGE.TINCTURE, STAGE.POT_SMASHED],
    [NPC.GNORMADIUM, "Hmm. That seems a tad unlikely to me, but let's flick the switch here and see, shall we?!",
      STAGE.LIGHTS_FIXED, STAGE.LIGHTS_ON],
    [NPC.FARSIGHT, "Well, it's complicated",
      STAGE.RUN_THROUGH, STAGE.COMPLICATED],
    [NPC.FARSIGHT, "Just show me it!", STAGE.COMPLICATED, STAGE.SHOW_VANE],
    [NPC.SANFEW, "What's that? He's agreed to take me...well that's wonderful! Many thanks.", STAGE.TRASH_INSTALLED, STAGE.SANFEW_AGREED],
    [NPC.HAMMERSPIKE, "Ha, ha ha ha! How funny is that!",
      STAGE.SANFEW_AGREED, STAGE.GANG],
    [NPC.HAMMERSPIKE, "Ok then, fair enough....I'll leave her alone",
      STAGE.GANG_THREE, STAGE.HAMMERSPIKE_YIELDS],
    // t7571: Horvik takes the tincture and the salts with this line (two slots emptied, 240 to 245).
    [NPC.HORVIK, "Great! Let's have a look at them then!", STAGE.SALTS, STAGE.MEDICINE,
      (player) => has(player, ITEM.BREATHING_SALTS) && take(player, ITEM.HERBAL_TINCTURE, 1) && take(player, ITEM.BREATHING_SALTS, 1)],
    [NPC.JOHANHUS, "Good...I have things to do and I've had enough of people messing me about.", STAGE.CAGES_DELIVERED, STAGE.JIMMY_FREED],
    [NPC.PETRA, "Oh, right, yes, well I guess I'd better go back there", STAGE.SECOND_CAST, STAGE.PETRA_FREED],
    [NPC.SHANKS, "Well...the choice is yours! Do like me and never do favours", STAGE.AXE, STAGE.SHANKS],
  ];

  /** arhein_met, which Current Affairs sets on "The name's Arhein. ..." and saves. */
  const ARHEIN_MET_VARBIT = 18283;
  /** To a player he hasn't met, Arhein introduces himself before the menu (a21ec6db t7439-t7455). */
  const ARHEIN_INTRODUCTION = [
    { player: "Hello! Who are you?" },
    { type: "line", speaker: "Arhein", speaker_ids: [NPC.ARHEIN],
      text: "The name's Arhein. I'm a local merchant. I have a variety of useful goods to sell here, and I also use my ship to deliver various items further afield." },
  ];

  /** Lines that hand something over (the transcript says so in words, with no step of its own). */
  const LINE_GIFTS = [
    [NPC.FORESTERS, "I know. Another jungle forester found it and returned it to me.", ITEM.BLUNT_AXE, (s) => s >= STAGE.AXE && s < STAGE.BRIAN],
    [NPC.FARSIGHT, "Well, I knew you were going to say that! Here you go", ITEM.WEATHER_REPORT, (s) => s === STAGE.REPORT],
    [NPC.APOTHECARY, "No problem, I'll just rustle up another one for you.", ITEM.HERBAL_TINCTURE, (s) => s > STAGE.POT_SMASHED && s < STAGE.MEDICINE],
  ];

  function handleLine(event) {
    const { player } = event;
    if (!player || !onPage(event)) return;
    const npcId = idOf(event);
    const text = String(event.text ?? "");
    const stage = state.getStage(player);
    if (npcId === NPC.ARHEIN && text === "Hello again!" && player.getPacketSender().getVarbit(ARHEIN_MET_VARBIT) === 0) {
      event.text = "Hello there!";
      event.steps = ARHEIN_INTRODUCTION;
      return;
    }
    const after = event.after;
    const then = (action) => {
      event.after = () => {
        after?.();
        action();
      };
    };
    // Tindel thanks the player one line before the payment box. Check on both continues.
    if (npcId === NPC.TINDEL && text === "Okay, here's 100 coins for another mattress...") {
      then(() => { if (!has(player, ITEM.COINS, 100)) shortOfCoins(event); });
      return;
    }
    for (const [npcs, line, from, to, effect] of LINE_STAGES) {
      if (!text.startsWith(line) || !is(npcs, npcId) || stage > from) continue;
      // Lines are built ahead of being shown (up to the next line with an `after`), so the stage is checked on the
      // continue, when advance re-reads it; the scene a stage line plays is set up only when it applies now.
      then(() => {
        if (state.getStage(player) !== from) return;
        if (effect?.(player) === false) return endTalk(player);
        state.advance(player, from, to);
      });
      if (stage === from) osf.onStageLine?.(event, to);
      return;
    }
    for (const [npcs, line, who, animation, when] of LINE_ANIMATIONS) {
      // Short lines match whole ("Great!" is also how three other lines start); long ones by their opening.
      if (!(text === line || (line.length >= 20 && text.startsWith(line))) || !is(npcs, npcId)) continue;
      const actor = who === "player" ? player : event.npc;
      const perform = () => actor?.performAnimation?.(new api.core.Animation(animation));
      if (when === "continue") then(perform);
      else {
        const before = event.before;
        event.before = () => { before?.(); perform(); };
      }
    }
    if (is(NPC.HAMMERSPIKE, npcId) && text.startsWith(GANG_LAUGH_CUE)) {
      // t2806-2807: a gang member laughs overhead the tick after Hammerspike's line shows.
      const before = event.before;
      event.before = () => { before?.(); osf.later(player, 1, () => osf.gangLaugh?.(player, event.npc)); };
    }
    for (const [npcs, line, itemId, when] of LINE_GIFTS) {
      if (text.startsWith(line) && is(npcs, npcId) && when(stage) && !owns(player, itemId)) {
        then(() => { if (when(state.getStage(player)) && !owns(player, itemId)) add(player, itemId); });
        return;
      }
    }
    if (text.includes("[opal/jade/red topaz]")) {
      const gem = pendingGem.get(event.playing) ?? osf.gemWanted(player);
      if (gem) event.text = text.replace("[opal/jade/red topaz]", gem);
    }
    osf.onLine?.(event, npcId, stage);
  }

  // ==========================================================================
  // Messages and actions
  // ==========================================================================

  /**
   * Body animations live plays with a line: `show` as the line appears, `continue` as the player continues past it
   * (the box after it). Tindel's quarrel (t4118-4136, anger1-4 on whoever speaks), the Apothecary picking up the salts
   * and stumbling are behind his empty boxes (EMPTY_BOXES), Farsight compiling the report (t6205).
   */
  const COMPILING = 909; // human_mapping
  const LINE_ANIMATIONS = [
    [NPC.TINDEL, "I'm not paying you 100 coins for that stinky mattress.", "player", 1743, "show"],
    [NPC.TINDEL, "Okay, then I won't.", "player", 1744, "show"],
    [NPC.TINDEL, "Good!", "npc", 1744, "show"],
    [NPC.TINDEL, "Great!", "player", 1745, "show"],
    [NPC.TINDEL, "Get out!", "npc", 1745, "show"],
    [NPC.TINDEL, "GLADLY!", "player", 1746, "show"],
    [NPC.TINDEL, "Grrrr!", "npc", 1746, "show"],
    [NPC.FARSIGHT, "Oh, thanks so much...you can't believe how helpful it is", "npc", COMPILING, "continue"],
  ];
  /** What the Apothecary does behind each empty box, by the step it follows and by the box. */
  const APOTHECARY_PAUSES = new Map([
    ["No problem, pleased to help.", "osf:empty-box"],
    ["Yep, here they are....", "osf:empty-box-pick-up"],
    ["qbL14u", "osf:empty-box-stumble"],
  ]);
  const PICK_UP_SALTS = 827, STUMBLE = 846;
  const EMPTY_BOXES = new Map([["osf:empty-box", null], ["osf:empty-box-pick-up", PICK_UP_SALTS], ["osf:empty-box-stumble", STUMBLE]]);
  const GANG_LAUGH_CUE = "Good...I mean great! Come back when Sanfew has";

  const pendingGem = new WeakMap();
  const quotedCages = new WeakMap();
  const item = (id) => ({ items: [id] });
  const pair = (a, b) => ({ items: [a, b] });
  const STATEMENT = { statement: true };

  /**
   * Message steps by id: the box live showed (objectbox with its item, objectbox_double, or messagebox) and what the
   * step does. `stage: [from, to]` moves varp 416 when the box is continued, as the capture does, and what the box
   * `takes` and `hands` over goes with it: a box closed before its continue leaves the quest and the pack as they were
   * (e7f12737 t527 and t1375, c5626bac t909, t1014, t1894, t2315 and t2622). `take` and `give` go as the box shows. A thing
   * given is one the player has nowhere; got back since the talk began, it is neither given nor paid for. A tool (`tool`) need
   * only be carried, and clay (`more`) is given whatever they have.
   */
  const MESSAGES = new Map([
    ["RzuWDD", { box: item(ITEM.BLUNT_AXE), hands: ITEM.BLUNT_AXE, stage: [STAGE.STARTED, STAGE.AXE] }],
    ["ZnDUL6", { box: item(ITEM.HERBAL_TINCTURE), hands: ITEM.HERBAL_TINCTURE, stage: [STAGE.HORVIK, STAGE.TINCTURE] }],
    ["qbL14u", { box: item(ITEM.BREATHING_SALTS) }],
    // From 80 as well: a tea bought or brewed before Sanfew's recipe still serves once he has told it.
    // t3297: the tea leaves the inventory as this box is continued, with 86; its action step (30_mgi) comes after.
    ["AL3iNH", { box: item(ITEM.GUTHIX_REST_3), stage: [STAGE.SANFEW, STAGE.TEA_GIVEN], onContinue: (player) => osf.takeGuthixRest(player) }],
    ["QVgWFx", { box: item(ITEM.STODGY_MATTRESS), give: ITEM.STODGY_MATTRESS, now: [STAGE.CROMPERTY, STAGE.TINDEL] }],
    ["XDJxj8", { box: item(ITEM.STODGY_MATTRESS), pay: 100, give: ITEM.STODGY_MATTRESS }],
    ["S8UwpK", { pay: 10, give: ITEM.CHISEL, tool: true }],
    ["khx7U0", { box: item(ITEM.COMFY_MATTRESS), take: ITEM.STODGY_MATTRESS, give: ITEM.COMFY_MATTRESS, now: [STAGE.LIGHTS_ON, STAGE.COMFY_MATTRESS] }],
    ["AjI0FX", { box: item(ITEM.COMFY_MATTRESS), take: ITEM.STODGY_MATTRESS, pay: 200, give: ITEM.COMFY_MATTRESS }],
    ["bkR9OA", { box: pair(ITEM.COMFY_MATTRESS, ITEM.IRON_OXIDE), take: ITEM.COMFY_MATTRESS, give: ITEM.IRON_OXIDE,
      now: [STAGE.COMFY_MATTRESS, STAGE.IRON_OXIDE] }],
    ["yPSGYz", { box: pair(ITEM.COINS, ITEM.IRON_OXIDE), pay: 200, give: ITEM.IRON_OXIDE }],
    // t5284: the oxide becomes the scroll in its slot, with 145, as the second box is continued; an Escape before it
    // keeps the oxide and stage 140.
    ["TVeRFq", { box: item(ITEM.IRON_OXIDE) }],
    ["Bza02G", { box: item(ITEM.ANIMATE_ROCK_SCROLL), takes: [ITEM.IRON_OXIDE, 1], hands: ITEM.ANIMATE_ROCK_SCROLL,
      stage: [STAGE.IRON_OXIDE, STAGE.SCROLL] }],
    // He writes as the box shows and once more as he hands the report over (c5626bac t905, t909).
    ["J0bzxQ", { box: item(ITEM.WEATHER_REPORT), hands: ITEM.WEATHER_REPORT, stage: [STAGE.VANE_FIXED, STAGE.REPORT],
      onContinue: (_player, event) => { event.npc?.performAnimation?.(new api.core.Animation(COMPILING)); } }],
    ["uMblPY", { box: item(ITEM.WEATHER_REPORT), takes: [ITEM.WEATHER_REPORT, 1], stage: [STAGE.REPORT, STAGE.REPORT_SHOWN] }],
    // 7f3bb30e t5320: a second one for a player who carries some.
    ["r-WDZ7", { box: item(ITEM.SOFT_CLAY), give: ITEM.SOFT_CLAY, more: true, now: [STAGE.HAMMERSPIKE_YIELDS, STAGE.POT_LIDS] }],
    ["CNZzA5", { box: item(ITEM.SOFT_CLAY) }],
    ["HwUNbQ", { box: item(ITEM.AIRTIGHT_POT) }],
    ["RWoHyM", { box: STATEMENT }],
    // t7496: the box, and "The Apothecary gives you some breathing salts." in the chat with it.
    // The pot goes with the salts (243/970399 t1684, 243/971837 t5438), not when it is shown.
    ["2zkKoZ", { box: item(ITEM.BREATHING_SALTS), take: ITEM.AIRTIGHT_POT, give: ITEM.BREATHING_SALTS, now: [STAGE.POT_LIDS, STAGE.SALTS],
      chat: "The Apothecary gives you some breathing salts." }],
    ["tBZ_3K", { box: item(ITEM.BREATHING_SALTS), take: ITEM.AIRTIGHT_POT, pay: 200, give: ITEM.BREATHING_SALTS }],
    ["RGnIIu", { box: item(ITEM.PIGEON_CAGE_BOX) }],
    ["fdhnse", { box: STATEMENT }],
    ["mLqEi5", { box: STATEMENT }],
    ["do1_2-", { box: item(ITEM.CHICKEN_CAGE) }],
    ["QI-MkK", { box: item(ITEM.CHICKEN_CAGE), takes: [ITEM.CHICKEN_CAGE, 5], stage: [STAGE.CHICKEN_CAGES, STAGE.CAGES_DELIVERED] }],
    ["unKHdm", { box: item(ITEM.SHARPENED_AXE), hands: ITEM.SHARPENED_AXE, stage: [STAGE.WITNESS, STAGE.SHARP_AXE] }],
    ["pQ4G8_", { box: item(ITEM.RED_MAHOGANY_LOG), takes: [ITEM.SHARPENED_AXE, 1], hands: ITEM.RED_MAHOGANY_LOG, stage: [STAGE.WITNESS, STAGE.MAHOGANY] }],
    ["0DCnZC", { box: item(ITEM.RED_MAHOGANY_LOG), pay: 200, give: ITEM.RED_MAHOGANY_LOG }],
    ["-A_EOB", { box: item(ITEM.STEEL_KEY_RING) }],
    ["YJ8qFw", { box: pair(ITEM.ANTIQUE_LAMP, ITEM.ANTIQUE_LAMP) }],
    // The note in blue on lines of its own (fc1f7ab9 t2800).
    ["HBrQGQ", { box: STATEMENT, text: (text) => text.replace(/(It reads,) ?('.*Cromp\.\.\.) ?(\.\.rently.*)$/, "$1 <br><col=0000ff>$2 <br><col=0000ff>$3") }],
    ["NHdEV4", { box: STATEMENT }],
    ["p9lJYE", { box: STATEMENT }],
    ["_rAzFg", { box: STATEMENT }],
    ["jUx6wG", { box: STATEMENT }],
    ["pCW_ta", { box: STATEMENT }],
    ["LFXwI8", { box: item(ITEM.BROKEN_ORNAMENT) }],
    ["tGR6yI", { box: item(ITEM.BROKEN_DIRECTIONALS) }],
    ["YS3u_-", { box: item(ITEM.BROKEN_PILLAR) }],
    ["xfzTuc", { box: item(ITEM.ORNAMENT) }],
    ["HcMSzd", { box: item(ITEM.DIRECTIONALS) }],
    ["V5ywNF", { box: item(ITEM.PILLAR) }],
    ["d7iIGS", { box: item(ITEM.ORNAMENT) }],
    ["5Oxk_Y", { box: item(ITEM.DIRECTIONALS) }],
    ["YmddNA", { box: item(ITEM.PILLAR) }],
    ["uR5HcX", { box: { items: [ITEM.COINS] }, gem: true }],
  ]);

  function shortOfCoins(event) {
    talks.endAt(event);
    event.player.sendMessage(NOT_ENOUGH_COINS);
  }

  function handleMessage(event) {
    const { player, stepId } = event;
    if (!player || !onPage(event)) return;
    const entry = MESSAGES.get(stepId);
    osf.onMessage?.(event);
    if (!entry) return;
    if (entry.gem) return sellGem(event);
    if (entry.run) {
      const missing = quotedCages.get(event.playing);
      quotedCages.delete(event.playing);
      if (!missing || missing !== cagesMissing(player)) return talks.endAt(event);
      if (!has(player, ITEM.PIGEON_CAGE, missing)) return talks.endAt(event);
      if (!entry.run(player, missing)) return shortOfCoins(event);
      event.text = fillCages(String(event.text), missing);
    }
    const held = entry.give && !entry.more && (entry.tool ? has : owns)(player, entry.give);
    if (held && !entry.now) return talks.endAt(event);
    if (!held && entry.take && !has(player, entry.take)) return talks.endAt(event); // gone since the talk began: nothing is given for it
    if (entry.pay && !take(player, ITEM.COINS, entry.pay)) return shortOfCoins(event);
    if (entry.take && !held) take(player, entry.take, 1);
    if (entry.give && !held) add(player, entry.give);
    if (entry.chat) player.sendMessage(entry.chat);
    if (entry.now) state.advance(player, entry.now[0], entry.now[1]);
    if (entry.box) event.box = { ...entry.box };
    if (entry.text) event.text = entry.text(String(event.text));
    if (entry.stage) {
      const [from, to] = entry.stage;
      const after = event.after;
      event.after = () => {
        after?.();
        const stage = state.getStage(player);
        if (stage < from || stage >= to) return;
        // What it takes was there when the talk began; gone since, the talk ends with nothing changed.
        if (entry.takes && !take(player, ...entry.takes)) return endTalk(player);
        if (entry.onContinue?.(player, event) === false) return endTalk(player);
        if (entry.hands && !owns(player, entry.hands)) add(player, entry.hands);
        state.advance(player, from, to);
      };
    }
  }

  /** Ends the talk from inside one of its steps: no more of it plays. */
  const endTalk = (player) => talks.end(player);

  /** Gnormadium's sale (t4629): 500 coins for the gem the player needs, counted against his supply of it. */
  function sellGem(event) {
    const { player } = event;
    const gem = pendingGem.get(event.playing);
    pendingGem.delete(event.playing);
    if (!gem || !osf.needsGem(player, gem)) return talks.endAt(event);
    if (!take(player, ITEM.COINS, 500)) return shortOfCoins(event);
    osf.countGemBought(player, gem);
    add(player, ITEM.UNCUT[gem]);
    event.text = String(event.text).replace("[opal/jade/red topaz]", gem);
    event.box = { items: [ITEM.COINS, ITEM.UNCUT[gem]] };
  }

  /** Action steps by id. */
  function handleAction(event) {
    if (event.kind === "message") return handleMessage(event);
    const { player, stepId } = event;
    if (!player || !onPage(event)) return;
    if (EMPTY_BOXES.has(stepId)) {
      emptyBox(event, EMPTY_BOXES.get(stepId));
      return;
    }
    switch (stepId) {
      case "xC0PO1": // Brian keeps the axe (t925)
        if (!take(player, ITEM.BLUNT_AXE, 1)) return endTalk(player);
        state.advance(player, STAGE.AXE, STAGE.BRIAN);
        return;
      case "bR3mg_": // Horvik takes the bars (t2053)
        if (!take(player, ITEM.STEEL_BAR, 3)) return endTalk(player);
        state.advance(player, STAGE.SETH, STAGE.HORVIK);
        return;
      case "30_mgi": // the tea is taken with the box before it (AL3iNH)
        return;
      case "rEm3R4": { // Horvik's cages (t7581-7582)
        if (!take(player, ITEM.PIGEON_CAGE, 5)) return endTalk(player);
        add(player, ITEM.CHICKEN_CAGE, 5);
        state.advance(player, STAGE.MEDICINE, STAGE.CHICKEN_CAGES);
        return;
      }
      case "0hbmgc": // Seth takes the cages with the box before it (QI-MkK)
      case "f0A05v": // the forester takes the sharpened axe and gives the log with the box before them (pQ4G8_)
      case "tY7TjH":
        return;
      case "HIa9CW": // Brian's spare sharpened axe
        if (!owns(player, ITEM.SHARPENED_AXE)) add(player, ITEM.SHARPENED_AXE);
        return;
      case "_KicpJ":
        event.handled = true;
        if (!osf.reward(player)) endTalk(player);
        return;
      default:
        osf.onAction?.(event);
    }
  }

  /** The Wiki's "(Continues in ...)" for Horvik's partial cage swap: each missing cage for a pigeon cage and 100 coins. */
  function swapCages(player, missing) {
    if (!take(player, ITEM.PIGEON_CAGE, missing)) return false;
    if (!take(player, ITEM.COINS, 100 * missing)) {
      add(player, ITEM.PIGEON_CAGE, missing);
      return false;
    }
    add(player, ITEM.CHICKEN_CAGE, missing);
    return true;
  }
  MESSAGES.get("mLqEi5").run = swapCages;

  // ==========================================================================
  // The start
  // ==========================================================================

  /** The Wiki marks all four skill requirements boostable, so the current level counts. */
  function meetsRequirements(player) {
    const skills = player.getSkillManager();
    const { Skill } = api.core;
    return otherQuest(player, "shilo_village", "is-complete") && otherQuest(player, "rune_mysteries", "is-complete")
      && skills.getCurrentLevel(Skill.AGILITY) >= 36 && skills.getCurrentLevel(Skill.CRAFTING) >= 25
      && skills.getCurrentLevel(Skill.HERBLORE) >= 18 && skills.getCurrentLevel(Skill.SMITHING) >= 30;
  }

  function handleHook(event) {
    if (event.hook !== START_HOOK) return;
    const { player } = event;
    if (state.getStage(player) !== STAGE.NOT_STARTED) return;
    if (!meetsRequirements(player)) {
      talks.endAt(event);
      event.end = true;
      player.sendMessage(REQUIREMENTS_MESSAGE);
      return;
    }
    // t246: varp 416 0 -> 5 and the start message on the pick.
    osf.markCurrentSave(player);
    state.setStage(player, STAGE.STARTED);
    player.sendMessage(questStartMessage(player, osf.NAME));
  }

  /** Rantz's live ids (14793, 14794) have no transcript of their own, so his Talk-to is taken here at the quest's stages. */
  function talkRantz(event) {
    const { player } = event;
    if (passing.has(player)) return false;
    const variant = variantFor(player, [...NPC.RANTZ][0], state.getStage(player));
    if (!variant) return false;
    talks.play(player, idOf(event), variant, event.npc ?? null);
    return true;
  }

  /**
   * A Talk-to that plays the quest's page is started with an owner, so that its boxes are told from anyone else's and it can be
   * ended for good (Talk.OneSmallFavour.js). One that would play another page is left as it is: nothing of it has started.
   */
  function ownTalk(event) {
    const { player, npc, npcId, clickType, definition } = event;
    if (event.handled || !player || definition?.getActions?.()?.[clickType - 1] !== "Talk-to" || !PARTNERS.has(definition.getName())) return;
    if (passing.has(player) || !variantFor(player, idOf(event), state.getStage(player))) return;
    choosing.set(player, false);
    const request = { player, npc, npcId, handled: false, select: (steps) => (choosing.get(player) ? steps : []) };
    if (talks.start(request)) event.handled = true;
    choosing.delete(player);
  }
  const PARTNERS = new Set(["Yanni Salika", "Jungle forester", "Captain Shanks", "Brian", "Aggie", "Johanhus Ulsbrecht", "Fred the Farmer", "Seth Groats",
    "Horvik", "Apothecary", "Tassie Slipcast", "Hammerspike Stoutbeard", "Dwarf gang member", "Sanfew", "Captain Bleemadge", "Arhein",
    "Phantuwti Fanstuwi Farsight", "Tindel Marchant", "Wizard Cromperty", "Gnormadium Avlafrim"]);

  /** The blunt axe used on Bob (t767): his one line sends the player to Brian. The axe stays. */
  function axeOnBob(event) {
    const npcId = event.npcId ?? event.target?.getId?.();
    if (npcId !== NPC.BOB || event.itemId !== ITEM.BLUNT_AXE) return;
    event.handled = true;
    talks.play(event.player, npcId, `${A}asking-brian-to-sharpen-the-axe-using-the-blunt-axe-on-bob-optional`, event.target ?? null);
  }

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  // Through the talks' guard: silent for a player who has been moved away from the talk (Quest.js, osf.talks).
  osf.talks.listen("npc-dialogue:menu", adjustMenu);
  osf.talks.listen("npc-dialogue:choice", handleChoice);
  osf.talks.listen("npc-dialogue:line", handleLine);
  osf.talks.listen("npc-dialogue:action", handleAction);
  osf.talks.listen("npc-dialogue:hook", handleHook);
  api.onNpcInteraction("Rantz", { "Talk-to": talkRantz });
  // At 280 with a lamp dropped or lost, Yanni gives it back (Rewards.returnLamps); otherwise his own talk.
  api.onNpcInteraction("Yanni Salika", { "Talk-to": (event) => !passing.has(event.player) && osf.returnLamps(event.player) });
  api.onItemOnNpc(axeOnBob);
  // Once every plugin is in, so that one with an answer of its own to these NPCs comes first, whatever it is.
  api.onServerStartup?.(() => api.onNpcInteraction(ownTalk));

  Object.assign(osf, { variantFor, pendingPart, handOver, swapCages, MESSAGES, CHOICE_STAGES, LINE_STAGES, LINE_GIFTS, LINE_ANIMATIONS });
};
