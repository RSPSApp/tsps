/**
 * Animal Magnetism: its conversations. The words are the dump's ("Animal Magnetism", and the "Malcolm",
 * "Alice", "Old crone", "Witch" and "Turael" pages for what those NPCs say outside it); this unit picks the
 * variant, answers the prose conditions and runs what a conversation does, when the user's capture
 * AnimalMagnetism (rev 243) does it:
 *
 * - A conversation's stage and items change when its last line is continued (1060, 1121, 1160, 1195, 1239,
 *   1292, 1422, 1429, 1631, 2350, 2422, 2429, 2803, 3500, 3514, 3569, 3582), not while it is being read.
 *   The exceptions are the capture's too: the quest starts when Ava's last line is continued, before the
 *   player's reply (121); Turael's stage moves as his offer is shown (3162) and his axe changes hands as he
 *   says so (3180, 3359); Malcolm's chickens are paid for as he thanks the player (1906).
 * - Alice greets and offers her shop menu before every quest line; from stage 80 she only thanks the
 *   player (1649). The crone thanks the player from stage 80 (the "Old crone" page's farmers answer), the
 *   Witch turns curt from stage 150 (2936), and Malcolm sells from stage 100 with the "Malcolm" page's menu.
 * - Turael keeps his own menu with one more option before "Er... Nothing...": the quest's at stage 160
 *   (3150), the trees' at 170 (3170), and his page's blessed axe option from 180 (3190).
 * - Ava's Trade and Devices before the quest is done are her busy line (3 clicks at 95-104).
 * - Each line is sent with the chat animation live sent with it (data/lines.json) and the head of the NPC
 *   as spawned (Ava 4408, the Witch 4410, Malcolm 4415), as every captured if_setnpchead has it.
 *
 * Ours (no recording and no Wiki text): the requirement messages before Ava's busy line; a hand-out with a
 * full inventory goes to the floor; Malcolm's sale with no room for the birds is refused with the plain
 * inventory message; a player at stage 210 without the translated notes gets the research notes again; the
 * second chicken's hand-in joins Ava's lines from "Amazing! Success!" on.
 */
const LINES = require("./data/lines.json").lines;

const P = "the-alive-undead-chickens-";
const V = {
  AVA_START: "starting-out-talking-to-ava",
  AVA_BUSY: "starting-out-trying-to-trade-ava",
  AVA_AGAIN: "starting-out-talking-to-ava-again",
  AVA_CHICKENS: "magnetism-the-next-task",
  AVA_NO_CHICKENS: "magnetism-the-next-task-speaking-to-ava-without-undead-chickens",
  AVA_WIELDING: "magnetism-the-next-task-speaking-to-ava-while-wielding-an-undead-chicken",
  AVA_ONE_CHICKEN: "magnetism-the-next-task-speaking-to-ava-with-one-undead-chicken",
  AVA_NEED_ANOTHER: "magnetism-the-next-task-speaking-to-ava-before-giving-her-another-chicken",
  AVA_SECOND_CHICKEN: "magnetism-the-next-task-handing-over-the-second-chicken-to-ava",
  AVA_BEFORE_WITCH: "magnetism-the-next-task-talking-to-ava-again-before-talking-to-the-witch",
  AVA_BEFORE_BARS: "magnetism-helpful-witch-talking-to-ava-before-giving-the-iron-bars-to-the-witch",
  AVA_BEFORE_MAGNET: "magnetism-helpful-witch-talking-to-ava-before-making-the-magnet",
  AVA_GIVE_MAGNET: "the-bark-has-bite-handing-the-magnet-to-ava",
  AVA_BEFORE_CHOPPING: "the-bark-has-bite-handing-the-magnet-to-ava-talking-to-ava-before-chopping-at-undead-trees",
  AVA_AFTER_BOUNCE: "the-bark-has-bite-returning-to-ava",
  AVA_BEFORE_AXE: "the-bark-has-bite-a-slayer-s-perspective-talking-to-ava-before-obtaining-a-blessed-axe",
  AVA_AFTER_AXE: "the-bark-has-bite-a-slayer-s-perspective-talking-to-ava-after-obtaining-a-blessed-axe",
  AVA_GIVE_TWIGS: "research-and-development-delivering-the-twigs",
  AVA_GIVE_NOTES: "research-and-development-talking-to-ava-again",
  AVA_LOST_NOTES: "research-and-development-talking-to-ava-again-talking-to-ava-after-losing-the-research-notes",
  AVA_HAS_NOTES: "research-and-development-talking-to-ava-again-talking-to-ava-with-the-notes",
  AVA_GIVE_TRANSLATED: "the-final-component-handing-in-the-notes",
  AVA_HAS_PATTERN: "the-final-component-handing-in-the-notes-talking-to-ava-again-with-the-pattern",
  AVA_LOST_PATTERN: "the-final-component-handing-in-the-notes-talking-to-ava-after-losing-the-pattern",
  AVA_LOST_CONTAINER: "the-final-component-handing-in-the-notes-talking-to-ava-having-lost-the-container-or-having-it-in-the-bank",
  AVA_GIVE_CONTAINER: "the-final-component-delivering-the-container",
  ALICE_FIRST: `${P}the-problem-a-matter-of-love-talking-to-alice`,
  ALICE_LOVE: `${P}the-problem-a-matter-of-love-talking-to-alice-again`,
  ALICE_LOVE_REPEAT: `${P}the-problem-a-matter-of-love-talking-to-alice-again-before-talking-to-her-husband-again`,
  ALICE_SAVINGS: `${P}the-problem-a-matter-of-savings-talking-to-alice`,
  ALICE_SAVINGS_REPEAT: `${P}the-problem-a-matter-of-savings-talking-to-alice-again-before-talking-to-her-husband-again`,
  ALICE_BANK: `${P}the-problem-a-matter-of-bank-accounts-talking-to-alice-again`,
  ALICE_BEFORE_AMULET: `${P}the-problem-a-matter-of-bank-accounts-talking-to-alice-before-obtaining-the-amulet`,
  ALICE_AMULET: `${P}returning-to-alice-speaking-to-alice`,
  ALICE_THANKS: `${P}returning-to-alice-speaking-to-alice-again`,
  MALCOLM_LOVE: `${P}the-problem-a-matter-of-love-talking-to-malcolm`,
  MALCOLM_LOVE_REPEAT: `${P}the-problem-a-matter-of-love-talking-to-malcolm-again-before-talking-to-alice`,
  MALCOLM_SAVINGS: `${P}the-problem-a-matter-of-savings-talking-to-malcolm`,
  MALCOLM_SAVINGS_REPEAT: `${P}the-problem-a-matter-of-savings-talking-to-malcolm-before-talking-to-alice-again`,
  MALCOLM_BANK: `${P}the-problem-a-matter-of-bank-accounts-talking-to-malcolm-again`,
  MALCOLM_BANK_REPEAT: `${P}the-problem-a-matter-of-bank-accounts-talking-to-malcolm-again-before-talking-to-alice-again`,
  MALCOLM_GIVE_AMULET: `${P}returning-to-alice-speaking-to-malcolm`,
  MALCOLM_CATCH: `${P}returning-to-alice-speaking-to-malcolm-again`,
  CRONE_FIRST: `${P}obtaining-the-amulet-speaking-to-the-old-crone`,
  CRONE_NO_AMULET: `${P}obtaining-the-amulet-speaking-to-the-old-crone-without-a-ghostspeak-amulet`,
  CRONE_NO_SPACE: `${P}obtaining-the-amulet-speaking-to-the-old-crone-without-inventory-space`,
  CRONE_AGAIN: `${P}obtaining-the-amulet-speaking-to-the-old-crone-again`,
  CRONE_LOST: `${P}obtaining-the-amulet-speaking-to-the-old-crone-after-losing-the-ghostspeak-amulet`,
  CRONE_DELIVER: `${P}obtaining-the-amulet-speaking-to-the-old-crone-before-delivering-the-amulet-to-alice`,
  WITCH_FIRST: "magnetism-helpful-witch",
  WITCH_GIVE_IRON: "magnetism-helpful-witch-talking-to-the-witch-again",
  WITCH_NO_IRON: "magnetism-helpful-witch-talking-to-the-witch-again-without-iron-bars",
  WITCH_SOME_IRON: "magnetism-helpful-witch-talking-to-the-witch-with-less-than-five-iron-bars",
  WITCH_LOST_IRON: "magnetism-helpful-witch-talking-to-the-witch-after-losing-the-selected-iron",
  WITCH_BEFORE_MAGNET: "magnetism-helpful-witch-talking-to-the-witch-before-making-the-magnet",
  WITCH_AFTER_MAGNET: "magnetism-helpful-witch-talking-to-the-witch-after-creating-the-magnet",
  TURAEL_QUEST: "the-bark-has-bite-a-slayer-s-perspective-turael",
  TURAEL_TREES: "the-bark-has-bite-a-slayer-s-perspective-talking-to-turael-or-aya-again",
};
const ITEM_VARIANTS = {
  FEATHER: "starting-out-using-items-on-ava-feather",
  RAW_CHICKEN: "starting-out-using-items-on-ava-raw-chicken",
  COOKED_CHICKEN: "starting-out-using-items-on-ava-cooked-chicken",
  RAW_UNDEAD_CHICKEN: "starting-out-using-items-on-ava-raw-chicken-undead", // the Wiki's "Raw chicken (undead)": item 4289
  OTHER: "starting-out-using-items-on-ava-other-items",
};
const MALCOLM_ITEM = { CHICKEN: "using-items-on-malcolm-undead-chicken", OTHER: "using-items-on-malcolm-any-other-item" };
const MALCOLM_PAGE = { page: "Malcolm", variant: "standard-dialogue" };
const CRONE_PAGE = { page: "Old crone", variant: "standard-dialogue-after-animal-magnetism-and-ghosts-ahoy" };
const WITCH_CURT = { page: "Witch", variant: "standard-dialogue-after-the-completion-of-animal-magnetism" };
const ALICE_DONE = { page: "Alice", variant: "after-completion-of-animal-magnetism" };
const TURAEL_PAGE = { page: "Turael", variant: "standard-dialogue-subsequent-visits-to-turael" };

const REQUIRED_QUESTS = [
  ["the_restless_ghost", "The Restless Ghost"],
  ["ernest_the_chicken", "Ernest the Chicken"],
  ["priest_in_peril", "Priest in Peril"],
];

function createTalk(api, common, { scene, devices }) {
  const { loadTranscripts, giveReward, questStartMessage, startTranscript } = require("../QuestRuntime");
  const { PAGE, STAGE, NPC, ITEM, ALICES, MALCOLMS, MASTERS, Skill, has } = common;
  const QUIVERS = [api.core.ItemIdentifiers.DIZANAS_QUIVER, api.core.ItemIdentifiers.BLESSED_DIZANAS_QUIVER];
  const REQUIRED_SKILLS = [[Skill.SLAYER, 18, "Slayer"], [Skill.CRAFTING, 19, "Crafting"], [Skill.RANGED, 30, "Ranged"], [Skill.WOODCUTTING, 35, "Woodcutting"]];

  // ---------------------------------------------------------------------------
  // Reading the dump
  // ---------------------------------------------------------------------------

  function steps(variant, page = PAGE) {
    const found = loadTranscripts(api)?.[page]?.variants?.[variant];
    if (!Array.isArray(found)) throw new Error(`${PAGE}: no "${variant}" transcript on ${page}`);
    return found;
  }
  const isLine = (step) => typeof step?.player === "string" || typeof step?.npc === "string" || step?.type === "line";
  const words = (step) => step.player ?? step.npc ?? step.text;
  /** Every step under `list` in reading order, through menus and conditions. */
  function flat(list, out = []) {
    for (const step of list ?? []) {
      out.push(step);
      flat(step.steps, out);
      for (const option of step.options ?? []) flat(option.steps, out);
    }
    return out;
  }
  const lastLine = (list) => words(flat(list).filter(isLine).pop());
  const lastNpcLine = (list) => words(flat(list).filter((step) => isLine(step) && typeof step.player !== "string").pop());
  const firstNpcLine = (list) => words(flat(list).find((step) => isLine(step) && typeof step.player !== "string"));
  const option = (list, match) => flat(list).filter((step) => step.type === "choice").flatMap((menu) => menu.options).find((entry) => match.test(entry.text));
  const condition = (list, match) => flat(list).find((step) => step.type === "condition" && match.test(step.text));
  const message = (list) => flat(list).find((step) => step.type === "message")?.text;

  // ---------------------------------------------------------------------------
  // Requirements
  // ---------------------------------------------------------------------------

  const meetsRequirements = (player) => REQUIRED_QUESTS.every(([key]) => common.questComplete(player, key))
    && REQUIRED_SKILLS.every(([skill, level]) => common.level(player, skill) >= level);

  function notifyRequirements(player) {
    for (const [key, name] of REQUIRED_QUESTS) {
      if (!common.questComplete(player, key)) player.sendMessage(`You must have completed ${name} to start this quest.`);
    }
    for (const [skill, level, label] of REQUIRED_SKILLS) {
      if (common.level(player, skill) < level) player.sendMessage(`You need a ${label} level of at least ${level} to start this quest.`);
    }
  }

  // ---------------------------------------------------------------------------
  // Variants
  // ---------------------------------------------------------------------------

  function avaVariant(player, stage) {
    if (stage >= STAGE.COMPLETE) return null; // the "Ava" page
    if (stage <= STAGE.NOT_STARTED) return V.AVA_START;
    if (stage < STAGE.CHICKENS) return V.AVA_AGAIN;
    if (stage <= STAGE.CHICKEN_ONE) {
      const chickens = player.getInventory().getAmount(ITEM.CHICKEN);
      if (stage === STAGE.CHICKEN_ONE) return chickens >= 1 ? V.AVA_SECOND_CHICKEN : V.AVA_NEED_ANOTHER;
      if (chickens >= 2) return V.AVA_CHICKENS;
      if (chickens === 1) return V.AVA_ONE_CHICKEN;
      return common.wieldingChicken(player) ? V.AVA_WIELDING : V.AVA_NO_CHICKENS;
    }
    switch (stage) {
      case STAGE.WITCH: return V.AVA_BEFORE_WITCH;
      case STAGE.WITCH_BARS: return V.AVA_BEFORE_BARS;
      case STAGE.MAGNET: return has(player, ITEM.MAGNET) ? V.AVA_GIVE_MAGNET : V.AVA_BEFORE_MAGNET;
      case STAGE.TREE: return V.AVA_BEFORE_CHOPPING;
      case STAGE.TURAEL: return V.AVA_AFTER_BOUNCE;
      case STAGE.TURAEL_AXE: return V.AVA_BEFORE_AXE;
      case STAGE.TWIGS: return has(player, ITEM.TWIGS) ? V.AVA_GIVE_TWIGS : V.AVA_AFTER_AXE;
      case STAGE.NOTES: return V.AVA_GIVE_NOTES;
      case STAGE.TRANSLATE: return has(player, ITEM.NOTES) ? V.AVA_HAS_NOTES : V.AVA_LOST_NOTES;
      case STAGE.GIVE_NOTES:
        if (has(player, ITEM.TRANSLATED)) return V.AVA_GIVE_TRANSLATED;
        return has(player, ITEM.NOTES) ? V.AVA_HAS_NOTES : V.AVA_LOST_NOTES;
      case STAGE.BUILD:
        if (has(player, ITEM.CONTAINER)) return V.AVA_GIVE_CONTAINER;
        return has(player, ITEM.PATTERN) ? V.AVA_HAS_PATTERN : V.AVA_LOST_PATTERN;
      case STAGE.CONTAINER:
        if (has(player, ITEM.CONTAINER)) return V.AVA_GIVE_CONTAINER;
        return has(player, ITEM.PATTERN) ? V.AVA_HAS_PATTERN : V.AVA_LOST_CONTAINER;
      default: return null;
    }
  }

  function aliceVariant(player, stage) {
    if (stage <= STAGE.NOT_STARTED) return null; // the "Alice" page
    if (stage >= STAGE.COMPLETE) return ALICE_DONE;
    if (stage >= STAGE.MALCOLM_AMULET) return V.ALICE_THANKS;
    switch (stage) {
      case STAGE.STARTED: return V.ALICE_FIRST;
      case STAGE.MALCOLM_LOVE: return V.ALICE_LOVE;
      case STAGE.ALICE_LOVE: return V.ALICE_LOVE_REPEAT;
      case STAGE.MALCOLM_SAVINGS: return V.ALICE_SAVINGS;
      case STAGE.ALICE_SAVINGS: return V.ALICE_SAVINGS_REPEAT;
      case STAGE.MALCOLM_BANK: return V.ALICE_BANK;
      case STAGE.AMULET: return V.ALICE_AMULET;
      default: return V.ALICE_BEFORE_AMULET; // 70 and 73
    }
  }

  function malcolmVariant(player, stage) {
    // A ghost is only understood with the amulet or the legs (Wiki, Ghostspeak amulet; Malcolm's page: "can now be
    // spoken to when wearing Morytania legs"): without them every talk is the first section's "Woo woo!" branch.
    // Before the quest too. Not recorded: the capture wore the amulet throughout.
    if (!common.hearsGhosts(player)) return V.MALCOLM_LOVE;
    if (stage <= STAGE.NOT_STARTED) return null; // the "Malcolm" page
    if (stage >= STAGE.CHICKENS) return MALCOLM_PAGE;
    if (stage >= STAGE.MALCOLM_AMULET) return V.MALCOLM_CATCH; // 80, and 90 after a scene that was cut short
    switch (stage) {
      case STAGE.STARTED: return V.MALCOLM_LOVE;
      case STAGE.MALCOLM_LOVE: return V.MALCOLM_LOVE_REPEAT;
      case STAGE.ALICE_LOVE: return V.MALCOLM_SAVINGS;
      case STAGE.MALCOLM_SAVINGS: return V.MALCOLM_SAVINGS_REPEAT;
      case STAGE.ALICE_SAVINGS: return V.MALCOLM_BANK;
      case STAGE.AMULET: return common.hasCroneAmulet(player) ? V.MALCOLM_GIVE_AMULET : V.MALCOLM_BANK_REPEAT;
      default: return V.MALCOLM_BANK_REPEAT; // 60, 70 and 73
    }
  }

  /** Outside these stages the crone is Ghosts Ahoy's, or nobody's. */
  function croneVariant(player, stage) {
    if (stage < STAGE.CRONE) return null;
    if (stage >= STAGE.MALCOLM_AMULET) return CRONE_PAGE;
    if (stage === STAGE.CRONE) return V.CRONE_FIRST;
    if (stage === STAGE.CRONE_HAIR) {
      if (!common.wearingGhostspeak(player)) return V.CRONE_NO_AMULET;
      return player.getInventory().isFull() ? V.CRONE_NO_SPACE : V.CRONE_AGAIN;
    }
    return common.hasCroneAmulet(player) ? V.CRONE_DELIVER : V.CRONE_LOST;
  }

  function witchVariant(player, stage) {
    if (stage < STAGE.WITCH) return null; // the "Witch" page
    if (stage >= STAGE.TREE) return WITCH_CURT;
    if (stage === STAGE.WITCH) return V.WITCH_FIRST;
    if (stage === STAGE.WITCH_BARS) {
      if (has(player, ITEM.IRON_BAR, 5)) return V.WITCH_GIVE_IRON;
      return has(player, ITEM.IRON_BAR) ? V.WITCH_SOME_IRON : V.WITCH_NO_IRON;
    }
    if (has(player, ITEM.MAGNET)) return V.WITCH_AFTER_MAGNET;
    return has(player, ITEM.SELECTED_IRON) ? V.WITCH_BEFORE_MAGNET : V.WITCH_LOST_IRON;
  }

  function selectVariant({ npcId, player }) {
    const stage = common.stage(player);
    if (npcId === NPC.AVA) return avaVariant(player, stage);
    if (ALICES.has(npcId)) return aliceVariant(player, stage);
    if (MALCOLMS.has(npcId)) return malcolmVariant(player, stage);
    if (npcId === NPC.CRONE) return croneVariant(player, stage);
    if (npcId === NPC.WITCH) return witchVariant(player, stage);
    // Turael's page opens with his first meeting; a player this far has 18 Slayer and gets his usual greeting, as
    // the capture's does (3152). His menu gains the quest's option in menu(). Aya keeps her own page.
    if (npcId === NPC.TURAEL && stage >= STAGE.TURAEL) return TURAEL_PAGE;
    return null;
  }

  // ---------------------------------------------------------------------------
  // Conditions
  // ---------------------------------------------------------------------------

  function answerCondition({ npcId, player, text }) {
    const prose = String(text ?? "");
    if (MALCOLMS.has(npcId)) {
      if (/^Without the Ghostspeak amulet/i.test(prose)) return !common.hearsGhosts(player);
      if (/^With the Ghostspeak amulet/i.test(prose)) return common.hearsGhosts(player);
      const tokens = /^If the player (has|does not have) (\d+) Ecto-tokens/i.exec(prose);
      if (tokens) {
        const enough = common.stage(player) >= STAGE.CHICKENS && has(player, ITEM.ECTO_TOKEN, Number(tokens[2]));
        return tokens[1].toLowerCase() === "has" ? enough : !enough;
      }
      return null;
    }
    if (npcId === NPC.CRONE) return /^If the player has completed Ghosts Ahoy/i.test(prose) ? common.questComplete(player, "ghosts_ahoy") : null;
    // Ava's own page after the quest: her quiver sub-menu is only for a player carrying one (Wiki, Transcript:Ava).
    if (npcId === NPC.AVA && /Dizana's quiver/i.test(prose)) {
      const quiver = QUIVERS.some((id) => has(player, id));
      return /^If the player does not have/i.test(prose) ? !quiver : quiver;
    }
    if (npcId === NPC.AVA) return /^If the player has level 50 Ranged/i.test(prose) ? common.level(player, Skill.RANGED) >= 50 : null;
    if (!MASTERS.has(npcId)) return null;
    const axe = has(player, ITEM.MITHRIL_AXE), symbol = has(player, ITEM.HOLY_SYMBOL);
    // His page offers the blessed axe option from the moment he has made one (the capture's menu at 3190, anma_main 180).
    if (/^If the player has completed Animal Magnetism/i.test(prose)) return common.stage(player) >= STAGE.TWIGS;
    if (/^If the player has both holy symbol and mithril axe/i.test(prose)) return axe && symbol;
    if (/^If the player only has a mithril axe/i.test(prose)) return axe && !symbol;
    if (/^If the player only has a holy symbol/i.test(prose)) return !axe && symbol;
    if (/^If the player has neither axe nor holy symbol/i.test(prose)) return !axe && !symbol;
    if (/^If the player doesn't have a blessed axe in their inventory/i.test(prose)) return !has(player, ITEM.BLESSED_AXE);
    if (/^If the player has a blessed axe in their inventory/i.test(prose)) return has(player, ITEM.BLESSED_AXE);
    if (/^If the player doesn't have either a mithril axe or a holy symbol in their inventory/i.test(prose)) return !(axe && symbol);
    if (/^If the player has a mithril axe and a holy symbol in their inventory/i.test(prose)) return axe && symbol;
    return null;
  }

  // ---------------------------------------------------------------------------
  // What the conversations do
  // ---------------------------------------------------------------------------

  const inventory = (player) => player.getInventory();
  const take = (player, itemId, amount = 1) => inventory(player).deleteNumber(itemId, amount);

  function blessAxe(player) {
    if (!has(player, ITEM.MITHRIL_AXE) || !has(player, ITEM.HOLY_SYMBOL)) return false;
    take(player, ITEM.MITHRIL_AXE);
    take(player, ITEM.HOLY_SYMBOL);
    giveReward(player, ITEM.BLESSED_AXE, 1);
    return true;
  }

  function buyChickens(player, count) {
    if (common.stage(player) < STAGE.CHICKENS || !has(player, ITEM.ECTO_TOKEN, count * 10)) return;
    take(player, ITEM.ECTO_TOKEN, count * 10);
    // The birds do not stack; one with no room lands at the player's feet, as every hand-over here (ours).
    for (let i = 0; i < count; i++) giveReward(player, ITEM.CHICKEN, 1);
  }

  function handChickens(player) {
    const stage = common.stage(player);
    const wanted = stage === STAGE.CHICKEN_ONE ? 1 : 2;
    if (stage < STAGE.CHICKENS || stage > STAGE.CHICKEN_ONE || !has(player, ITEM.CHICKEN, wanted)) return;
    take(player, ITEM.CHICKEN, wanted);
    common.advance(player, STAGE.WITCH);
  }

  function complete(player) {
    if (common.stage(player) !== STAGE.CONTAINER || !has(player, ITEM.CONTAINER)) return;
    take(player, ITEM.CONTAINER);
    common.quest().complete(player);
  }

  /** An effect runs only at its stage(s), so a line shared with a later conversation does nothing there. */
  const at = (stages, run) => (player) => { if ([].concat(stages).includes(common.stage(player))) run(player); };
  const moves = (from, to) => at(from, (player) => common.advance(player, to));
  const handsOut = (stages, itemId, lacking = itemId) => at(stages, (player) => { if (!has(player, lacking)) giveReward(player, itemId, 1); });

  /** `${who}|${text}` -> effects run when the line is continued (AFTER) or as it is shown (SHOWN). */
  let effects = null;
  function table() {
    if (effects) return effects;
    const AFTER = new Map(), SHOWN = new Map();
    const add = (map, who, text, run) => {
      if (typeof text !== "string" || !text) throw new Error(`${PAGE}: an effect has no line to hang on`);
      const key = `${who}|${text}`;
      map.set(key, [...(map.get(key) ?? []), run]);
    };
    const after = (who, variant, run, pick = lastLine) => add(AFTER, who, pick(steps(variant)), run);

    // Ava
    const yes = option(steps(V.AVA_START), /^Yes\.$/).steps;
    add(AFTER, "ava", lastNpcLine(yes), at(STAGE.NOT_STARTED, (player) => {
      if (!meetsRequirements(player)) return;
      common.advance(player, STAGE.STARTED);
      player.sendMessage(questStartMessage(player, PAGE)); // with the stage (121)
    }));
    after("ava", V.AVA_CHICKENS, handChickens);
    after("ava", V.AVA_ONE_CHICKEN, at(STAGE.CHICKENS, (player) => {
      if (!has(player, ITEM.CHICKEN)) return;
      take(player, ITEM.CHICKEN);
      common.advance(player, STAGE.CHICKEN_ONE);
    }));
    after("ava", V.AVA_GIVE_TWIGS, at(STAGE.TWIGS, (player) => {
      if (!has(player, ITEM.TWIGS)) return;
      take(player, ITEM.TWIGS);
      common.advance(player, STAGE.NOTES);
    }));
    after("ava", V.AVA_GIVE_NOTES, at(STAGE.NOTES, (player) => {
      if (!has(player, ITEM.NOTES)) giveReward(player, ITEM.NOTES, 1);
      common.advance(player, STAGE.TRANSLATE);
    }));
    after("ava", V.AVA_LOST_NOTES, handsOut([STAGE.TRANSLATE, STAGE.GIVE_NOTES], ITEM.NOTES));
    after("ava", V.AVA_GIVE_TRANSLATED, at(STAGE.GIVE_NOTES, (player) => {
      if (!has(player, ITEM.TRANSLATED)) return;
      take(player, ITEM.TRANSLATED);
      if (!has(player, ITEM.PATTERN)) giveReward(player, ITEM.PATTERN, 1);
      common.advance(player, STAGE.BUILD);
    }));
    after("ava", V.AVA_LOST_PATTERN, handsOut(STAGE.BUILD, ITEM.PATTERN));
    after("ava", V.AVA_LOST_CONTAINER, handsOut(STAGE.CONTAINER, ITEM.PATTERN));
    // The last line is the upgrade's at 50 Ranged (3582), else the one before it.
    const done = steps(V.AVA_GIVE_CONTAINER);
    add(AFTER, "ava", lastLine(done), complete);
    add(AFTER, "ava", firstNpcLine(done), (player) => { if (common.level(player, Skill.RANGED) < 50) complete(player); });

    // Alice
    after("alice", V.ALICE_LOVE, moves(STAGE.MALCOLM_LOVE, STAGE.ALICE_LOVE));
    after("alice", V.ALICE_SAVINGS, moves(STAGE.MALCOLM_SAVINGS, STAGE.ALICE_SAVINGS));
    after("alice", V.ALICE_BANK, moves(STAGE.MALCOLM_BANK, STAGE.CRONE));

    // Malcolm
    after("malcolm", V.MALCOLM_LOVE, at(STAGE.STARTED, (player) => { if (common.hearsGhosts(player)) common.advance(player, STAGE.MALCOLM_LOVE); }));
    after("malcolm", V.MALCOLM_SAVINGS, moves(STAGE.ALICE_LOVE, STAGE.MALCOLM_SAVINGS));
    after("malcolm", V.MALCOLM_BANK, moves(STAGE.ALICE_SAVINGS, STAGE.MALCOLM_BANK));
    add(AFTER, "malcolm", lastLine(option(steps(V.MALCOLM_GIVE_AMULET), /^Okay, you need it more/).steps), at(STAGE.AMULET, (player) => {
      if (!common.hasCroneAmulet(player)) return;
      common.takeCroneAmulet(player);
      common.advance(player, STAGE.MALCOLM_AMULET);
    }));
    after("malcolm", V.MALCOLM_CATCH, at([STAGE.MALCOLM_AMULET, STAGE.CUTSCENE], (player) => scene.play(player)));
    const shop = steps(MALCOLM_PAGE.variant, MALCOLM_PAGE.page);
    add(SHOWN, "malcolm", firstNpcLine(condition(shop, /^If the player has 10 Ecto-tokens/).steps), (player) => buyChickens(player, 1));
    add(SHOWN, "malcolm", firstNpcLine(condition(shop, /^If the player has 20 Ecto-tokens/).steps), (player) => buyChickens(player, 2));

    // The crone
    after("crone", V.CRONE_FIRST, moves(STAGE.CRONE, STAGE.CRONE_HAIR));
    after("crone", V.CRONE_AGAIN, at(STAGE.CRONE_HAIR, (player) => {
      if (!common.hasCroneAmulet(player)) giveReward(player, ITEM.CRONE_AMULET, 1);
      common.advance(player, STAGE.AMULET);
    }));
    after("crone", V.CRONE_LOST, at(STAGE.AMULET, (player) => { if (!common.hasCroneAmulet(player)) giveReward(player, ITEM.CRONE_AMULET, 1); }));

    // The Witch
    after("witch", V.WITCH_FIRST, moves(STAGE.WITCH, STAGE.WITCH_BARS));
    after("witch", V.WITCH_GIVE_IRON, at(STAGE.WITCH_BARS, (player) => {
      if (!has(player, ITEM.IRON_BAR, 5)) return;
      take(player, ITEM.IRON_BAR, 5);
      giveReward(player, ITEM.SELECTED_IRON, 1);
      common.advance(player, STAGE.MAGNET);
    }));
    after("witch", V.WITCH_LOST_IRON, at(STAGE.MAGNET, (player) => {
      if (!has(player, ITEM.SELECTED_IRON) && !has(player, ITEM.MAGNET)) giveReward(player, ITEM.SELECTED_IRON, 1);
    }));

    // Turael (and Aya, who says his lines)
    add(SHOWN, "master", lastNpcLine(option(steps(V.TURAEL_QUEST), /^I'm here about a quest/).steps), moves(STAGE.TURAEL, STAGE.TURAEL_AXE));
    add(SHOWN, "master", firstNpcLine(condition(steps(V.TURAEL_TREES), /^If the player has both holy symbol and mithril axe/).steps),
      at(STAGE.TURAEL_AXE, (player) => { if (blessAxe(player)) common.advance(player, STAGE.TWIGS); }));
    const again = option(steps(TURAEL_PAGE.variant, TURAEL_PAGE.page), /^I'm here about blessed axes again/).steps;
    add(SHOWN, "master", firstNpcLine(condition(again, /^If the player has a mithril axe and a holy symbol in their inventory/).steps),
      (player) => { if (common.stage(player) >= STAGE.TWIGS) blessAxe(player); });

    effects = { AFTER, SHOWN, magnet: message(steps(V.AVA_GIVE_MAGNET)), hair: message(steps(V.CRONE_FIRST)) };
    return effects;
  }

  function group(npcId) {
    if (npcId === NPC.AVA) return "ava";
    if (ALICES.has(npcId)) return "alice";
    if (MALCOLMS.has(npcId)) return "malcolm";
    if (npcId === NPC.CRONE) return "crone";
    if (npcId === NPC.WITCH) return "witch";
    return MASTERS.has(npcId) ? "master" : null;
  }
  /** The head live sends for an NPC is its spawn's (a multinpc), not the form it currently takes. */
  const HEADS = { ava: NPC.AVA_HEAD, witch: NPC.WITCH_HEAD, malcolm: NPC.MALCOLM_HEAD };

  function handleLine(request) {
    const { player, npcId } = request;
    const who = group(npcId);
    if (!who) return;
    const own = typeof request.step?.player === "string";
    if (who === "ava" && /\[(?:Turael\/Aya|he's\/she's|He's\/She's|his\/her|him\/her|he\/she)\]/.test(String(request.text))) {
      const aya = common.ayaIsMaster(player);
      request.text = request.text
        .replace(/\[Turael\/Aya\]/g, aya ? "Aya" : "Turael")
        .replace(/\[He's\/She's\]/g, aya ? "She's" : "He's")
        .replace(/\[he's\/she's\]/g, aya ? "she's" : "he's")
        .replace(/\[his\/her\]/g, aya ? "her" : "his")
        .replace(/\[him\/her\]/g, aya ? "her" : "him")
        .replace(/\[he\/she\]/g, aya ? "she" : "he");
    }
    // The shared "again" lines are typed "Turael/Aya": whichever master this player has says them.
    if (who === "master" && request.step?.type === "line" && !own) {
      request.speakerName = npcId === NPC.AYA ? "Aya" : "Turael";
      request.speakerId = npcId;
    }
    // The master's head is the spawn's (13651 in the capture), as for the quest's own NPCs below.
    if (who === "master" && !own && Number.isInteger(request.npc?.getId?.())) {
      request.speakerName ??= request.definition?.getName?.();
      request.speakerId = request.npc.getId();
    }
    const text = String(request.text ?? "");
    const name = own ? "player" : request.speakerName ?? request.step?.speaker ?? request.definition?.getName?.();
    const anim = LINES[`${name}|${text}`];
    if (Number.isInteger(anim)) request.expression = anim;
    // The NPC's own lines only: a line typed with another speaker keeps that speaker's head.
    const ownName = request.definition?.getName?.();
    if (!own && HEADS[who] && (request.step?.type !== "line" || request.step.speaker === ownName)) {
      request.speakerId = HEADS[who];
      request.speakerName ??= ownName; // the spawn's own name is "null"
    }

    const { AFTER, SHOWN } = table();
    const key = `${who}|${text}`;
    for (const [map, slot] of [[SHOWN, "before"], [AFTER, "after"]]) {
      const runs = map.get(key);
      if (!runs) continue;
      const earlier = request[slot];
      request[slot] = () => { earlier?.(); runs.forEach((run) => run(player)); };
    }
  }

  function handleAction(event) {
    const { player, npcId } = event;
    const who = group(npcId);
    if (!who) return;
    if (who === "ava" && String(event.target ?? "").startsWith(devices.DEVICES_INTERFACE_NAME)) {
      event.handled = true;
      event.end = true;
      // After the dialogue's own close, which takes every open interface with it.
      queueMicrotask(() => devices.openDevices(player));
      return;
    }
    if (who === "malcolm" && event.step?.action === "receive") {
      event.handled = true; // paid for as Malcolm thanks the player
      return;
    }
    if (who === "ava" && /^Continues with Ava's Amazing! Success! dialogue/.test(String(event.text ?? ""))) {
      // The second chicken's hand-in joins the two-chicken conversation after its own hand-over lines.
      event.handled = true;
      event.steps = steps(V.AVA_CHICKENS).slice(2);
      return;
    }
    if (event.kind !== "message") return;
    const { magnet, hair } = table();
    if (who === "crone" && event.text === hair) {
      event.box = { statement: true }; // a message box in the capture (1418)
      return;
    }
    if (who === "ava" && event.text === magnet && common.stage(player) === STAGE.MAGNET && has(player, ITEM.MAGNET)) {
      // The magnet, its XP and the stage all go with the message (2803).
      take(player, ITEM.MAGNET);
      player.getSkillManager().addExperiences(Skill.CRAFTING, 50);
      common.advance(player, STAGE.TREE);
    }
  }

  // ---------------------------------------------------------------------------
  // Menus
  // ---------------------------------------------------------------------------

  /** Turael's extra option, and the crone's farmers answer without her Ghosts Ahoy menu. */
  function menu(notice) {
    const { player, npcId } = notice;
    const options = Array.isArray(notice.options) ? notice.options : [];
    if (npcId === NPC.CRONE) {
      const own = steps(CRONE_PAGE.variant, CRONE_PAGE.page).find((step) => step.type === "choice")?.options ?? [];
      // Her two-quest menu is Ghosts Ahoy's to show; before that quest she has only the farmers to talk about.
      // Ghosts Ahoy in progress gives its own first option; hers as the dump has it means that quest is not in play.
      const untouched = options.length === 2 && own.length === 2 && JSON.stringify(options[0]) === JSON.stringify(own[0]);
      if (untouched && !common.questComplete(player, "ghosts_ahoy")) notice.select = options[1];
      return;
    }
    if (npcId === NPC.AVA) {
      // Two options of her page are other content's: the locator orbs are Dragon Slayer II's (its own talk hands
      // them out) and the cannonball schematic needs Pandemonium (Wiki, Transcript:Ava). Neither is offered here.
      const hidden = options.filter((entry) => /^Can I have more locator orbs/.test(entry.text)
        || (/^Do you know anything about saving cannonballs/.test(entry.text) && !common.questComplete(player, "pandemonium")));
      if (hidden.length) notice.options = options.filter((entry) => !hidden.includes(entry));
      return;
    }
    if (!MASTERS.has(npcId)) return;
    const stage = common.stage(player);
    if (stage !== STAGE.TURAEL && stage !== STAGE.TURAEL_AXE) return;
    if (!options.some((entry) => entry.text === "I need another assignment.") || options.some((entry) => /^(I'm here about a quest|Hello, I'm here about those trees)/.test(entry.text))) return;
    const extra = stage === STAGE.TURAEL
      ? option(steps(V.TURAEL_QUEST), /^I'm here about a quest/)
      : option(steps(V.TURAEL_TREES), /^Hello, I'm here about those trees/);
    // Fourth, after the assignment options: where the capture has it for Turael (3154) and where both pages
    // keep their blessed-axe option. Aya's longer menu is paged, so "before the last option" would hide it.
    const difficulty = options.findIndex((entry) => /^Let's talk about the difficulty/.test(entry.text));
    const index = difficulty >= 0 ? difficulty + 1 : options.length - 1;
    notice.options = [...options.slice(0, index), extra, ...options.slice(index)];
  }

  // ---------------------------------------------------------------------------
  // Clicks
  // ---------------------------------------------------------------------------

  /**
   * After Ghosts Ahoy the crone asks which matter it is before this quest's talks too: rsprox.com
   * 6a2e12566b9e46298af1fce846130f3c ticks 1033 (stage 70) and 1081 (73), and c8aad1271f484ae8b7d09803c79f8a0d 5745 and
   * 5798. Her "Old crone" page has the menu; the farmers' option leads into the stage's own talk. Stage 76 was not
   * recorded: it follows the two before it, and her page keeps the menu after the quest.
   */
  function croneMenu(event, stage) {
    const { player } = event;
    if (stage < STAGE.CRONE || stage > STAGE.AMULET || !common.questComplete(player, "ghosts_ahoy")) return;
    const menu = steps(CRONE_PAGE.variant, CRONE_PAGE.page).find((step) => step.type === "choice");
    const [necrovarus, farmers] = menu.options;
    event.handled = startTranscript(api, player, NPC.CRONE, PAGE, croneVariant(player, stage),
      (talk) => [{ ...menu, options: [necrovarus, { ...farmers, steps: talk }] }], event.npc);
  }

  function npcInteraction(event) {
    const { player, npcId, clickType } = event;
    if (npcId !== NPC.AVA && npcId !== NPC.CRONE) return;
    const action = event.definition?.getActions?.()[clickType - 1];
    const stage = common.stage(player);
    if (npcId === NPC.CRONE) {
      if (action === "Talk-to") croneMenu(event, stage);
      return;
    }
    if (action === "Devices" || action === "Trade") {
      if (stage >= STAGE.COMPLETE) {
        if (action !== "Devices") return; // her shop
        event.handled = true;
        devices.openDevices(player);
        return;
      }
      event.handled = true;
      startTranscript(api, player, NPC.AVA, PAGE, V.AVA_BUSY, undefined, event.npc);
      return;
    }
    if (action === "Talk-to" && stage === STAGE.NOT_STARTED && !meetsRequirements(player)) {
      event.handled = true;
      notifyRequirements(player);
      startTranscript(api, player, NPC.AVA, PAGE, V.AVA_BUSY, undefined, event.npc);
    }
  }

  /** Exotic items Ava has opinions about, until she has her chickens; Malcolm's two remarks (Wiki, Transcript:Malcolm). */
  function itemOnNpc(event) {
    const npcId = event.npcId ?? event.target?.getId?.();
    if (MALCOLMS.has(npcId)) {
      if (!common.hearsGhosts(event.player)) return;
      event.handled = true;
      startTranscript(api, event.player, npcId, "Malcolm", event.itemId === ITEM.CHICKEN ? MALCOLM_ITEM.CHICKEN : MALCOLM_ITEM.OTHER, undefined, event.target);
      return;
    }
    if (npcId !== NPC.AVA || common.stage(event.player) >= STAGE.WITCH) return;
    if (event.itemId === ITEM.CHICKEN) return; // the chickens she asked for are handed over by talking
    event.handled = true;
    const key = Object.keys(ITEM_VARIANTS).find((name) => ITEM[name] === event.itemId) ?? "OTHER";
    startTranscript(api, event.player, NPC.AVA, PAGE, ITEM_VARIANTS[key], undefined, event.target);
  }

  return {
    V, selectVariant, answerCondition, handleLine, handleAction, menu, npcInteraction, itemOnNpc,
    meetsRequirements,
  };
}

module.exports = { createTalk };
