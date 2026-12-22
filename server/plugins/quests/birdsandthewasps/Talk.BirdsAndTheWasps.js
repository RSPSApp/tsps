/**
 * The Birds and the Wasps: its conversations. The words are the dump's ("The Birds and the Wasps" for the quest,
 * "Farmer Bea" for her talk after it); this unit picks the variant, answers the prose conditions and runs what a
 * conversation does, when the user's capture TheBirdsAndTheWasps (local 1002658, rev 243) does it:
 *
 * - The quest starts as its Yes. branch opens (135) and moves to baw 10 when "I'm sure I can help with that!" is
 *   continued (141). The cider sets baw_had_cider (158) and fills the run energy (Wiki); the dealer's box comes
 *   with "The dealer shoves the box into your hands." (305, baw 15) and goes with Bea's "You hand over the box of
 *   disgruntled insects." (701, baw 20).
 * - Continuing a line moves the quest on: "Reckon the wasps ain't gonna be 'appy 'bout that." (1116, baw 30), "I've
 *   culled some birds and collected 50 of their feathers." (1508, baw 40), "It's certainly a unique farm we've
 *   created here." (1673, baw 50) and "Happy to be a part of it!" (1684, the quest complete). Bea's three cutscenes
 *   start from "I'd be delighted!", "We should probably go and find out what's going on..." and "Let's go get them
 *   set up then." (Scenes).
 * - The talk flags are set as their line is continued: baw_spoken_about_wasps on "Catch 50 o' the blighters..."
 *   (811), _birds on "Catch us five birds at least..." (1204), _darts on "Doesn't look like it..." (1610).
 * - Item boxes are the capture's: the cider, the bee box, the stings, the snares (two in one double box), the
 *   darts with Bea's supplies; "You glance around..." is a plain message box. Bea's head is her spawn's (3216), the
 *   dealer's his (3219), and each line has the chat animation live sent with it (data/lines.json).
 * - After the quest, Bea's looped menu (1705, 1735, 1810, 1836) leaves out the option just played and asks "Can I
 *   trade in my darts?"; her hunting tips' loop (1792, 1803) leaves out the tip just heard and ends with "Let's talk
 *   about something else.", which goes back to the main menu without the tips.
 *
 * Ours: talking to Bea between a scene's start and its end (a logout inside it) picks the conversation up at the
 * scene's first line, or at the line after it when the scene's stage was reached; a stage that only lasts one line
 * (5, 30, 40, 50) does the same. Swap-darts goes straight to her darts answer (never recorded), played from the quest
 * page's copy of her post-quest talk (her own page has no variants to start from), with her own page's animations. Take everything with
 * fewer than three free slots is refused with the full-inventory line.
 */
const LINES = require("./data/lines.json");

const V = {
  START: "starting-off",
  NO_CIDER: "starting-off-talking-to-bea-again-without-having-had-the-cider",
  AGAIN: "starting-off-talking-to-bea-again",
  DEALER: "getting-the-bees-talking-to-the-bee-dealer",
  DEALER_AGAIN: "getting-the-bees-talking-to-the-bee-dealer-again",
  DEALER_LOST: "getting-the-bees-talking-to-the-bee-dealer-again-after-losing-the-box",
  BEES: "getting-the-bees-returning-to-farmer-bea",
  BEFORE_SCENE: "getting-the-bees-talking-to-farmer-bea-before-watching-the-bees-move-in",
  WASPS_AGAIN: "getting-the-bees-talking-to-farmer-bea-again",
  CRATE: "gearing-up-searching-the-crate",
  CRATE_FULL: "gearing-up-searching-the-crate-with-a-full-inventory",
  WASPS_DONE: "hunting-the-wasps-returning-to-farmer-bea",
  BIRDS_AGAIN: "hunting-the-wasps-talking-to-farmer-bea-again",
  BIRDS_DONE: "hunting-the-birds-returning-to-farmer-bea",
  DARTS_AGAIN: "hunting-the-birds-speaking-to-farmer-bea-again",
  SOME_DARTS: "hunting-the-birds-after-crafting-some-wasp-darts-but-less-than-50",
  FIFTY_DARTS: "hunting-the-birds-after-crafting-50-wasp-darts",
  POST_QUEST: "post-quest-talking-to-bea",
};
const BEA_PAGE = { page: "Farmer Bea", variant: "standard-dialogue" };
/** Where an interrupted conversation picks up: [variant, its first line]. */
const RESUME = {
  STARTED: [V.START, "Of course! What do you need?"],
  AFTER_WASPS: [V.BEES, "Wot kind o' bees turn inta wasps on transit!"],
  HEARD: [V.WASPS_DONE, "... Did ye hear tha'?"],
  AFTER_BIRDS: [V.WASPS_DONE, "Birds really wasn't wot I was 'opin' to farm."],
  KILLERS: [V.BIRDS_DONE, "Let's go get them set up then."],
  AFTER_KILLERS: [V.BIRDS_DONE, "This bee dealer is leaving a lot to be desired."],
  FINISHING: [V.FIFTY_DARTS, "It's a shame I won't get me 'oney, but at least we ain't come away with nothin'. Yer help's been wonderful, it has!"],
};
const MAIN_FARM = "How's the farm going, Bea?";
const MAIN_DARTS = "Can I trade in some darts?";
const LOOP_DARTS = "Can I trade in my darts?";
const MAIN_TIPS = "Do you have any hunting tips for me?";
const TIPS_BACK = "Actually, let's talk about something else.";
const LOOP_TIPS_BACK = "Let's talk about something else.";

function createTalk(api, common, { scenes, items }) {
  const { loadTranscripts, giveReward, questStartMessage, startTranscript } = require("../QuestRuntime");
  const { PAGE, STAGE, NPC, ITEM, VARBITS, has } = common;
  const BEAS = new Set([NPC.BEA_SPAWN, NPC.BEA, NPC.BEA_DONE]);
  const DEALERS = new Set([NPC.DEALER_SPAWN, NPC.DEALER]);
  const lastTrade = new WeakMap();

  function steps(variant, page = PAGE) {
    const found = loadTranscripts(api)?.[page]?.variants?.[variant];
    if (!Array.isArray(found)) throw new Error(`${PAGE}: no "${variant}" transcript on ${page}`);
    return found;
  }
  const isLine = (step) => typeof step?.player === "string" || typeof step?.npc === "string" || step?.type === "line";
  const words = (step) => step.player ?? step.npc ?? step.text;
  function flat(list, out = []) {
    for (const step of list ?? []) {
      out.push(step);
      flat(step.steps, out);
      for (const option of step.options ?? []) flat(option.steps, out);
    }
    return out;
  }
  const inventory = (player) => player.getInventory();
  const free = (player) => inventory(player).getFreeSlots();
  const take = (player, itemId, amount = 1) => inventory(player).deleteNumber(itemId, amount);

  // ---------------------------------------------------------------------------
  // Variants
  // ---------------------------------------------------------------------------

  /** A variant from one of its lines on (top level, or inside the option that holds it). */
  function resume([variant, line]) {
    const list = steps(variant);
    const top = list.findIndex((step) => isLine(step) && words(step) === line);
    if (top >= 0) return { variant, select: (raw) => raw.slice(top) };
    for (const step of list) {
      for (const option of step.options ?? []) {
        const at = (option.steps ?? []).findIndex((entry) => isLine(entry) && words(entry) === line);
        if (at >= 0) return { variant, select: () => option.steps.slice(at) };
      }
    }
    throw new Error(`${PAGE}: "${line}" is not in "${variant}"`);
  }

  const darts = (player) => inventory(player).getAmount(ITEM.DART);
  const flag = (player, varbit) => common.getVar(player, varbit) > 0;

  /** The conversation Bea has at each stage: a variant name, or a resume point. */
  function beaTalk(player) {
    const stage = common.stage(player);
    if (stage >= STAGE.COMPLETE) return BEA_PAGE;
    if (stage <= STAGE.NOT_STARTED) return V.START;
    switch (stage) {
      case STAGE.STARTED: return resume(RESUME.STARTED);
      case STAGE.BEES:
      case STAGE.BOX:
        if (stage === STAGE.BOX && has(player, ITEM.BEE_BOX)) return V.BEES;
        return flag(player, VARBITS.HAD_CIDER) ? V.AGAIN : V.NO_CIDER;
      case STAGE.DELIVERED: return V.BEFORE_SCENE;
      case STAGE.WASPS:
        if (!flag(player, VARBITS.SPOKEN_WASPS)) return resume(RESUME.AFTER_WASPS);
        return has(player, ITEM.STING, 50) ? V.WASPS_DONE : V.WASPS_AGAIN;
      case STAGE.BIRDS_HEARD: return resume(RESUME.HEARD);
      case STAGE.BIRDS:
        if (!flag(player, VARBITS.SPOKEN_BIRDS)) return resume(RESUME.AFTER_BIRDS);
        return common.getVar(player, VARBITS.BIRDS_CAUGHT) >= 5 && has(player, ITEM.BROWN_FEATHER, 50) ? V.BIRDS_DONE : V.BIRDS_AGAIN;
      case STAGE.KILLERS_SEEN: return resume(RESUME.KILLERS);
      case STAGE.DARTS:
        if (!flag(player, VARBITS.SPOKEN_DARTS)) return resume(RESUME.AFTER_KILLERS);
        if (darts(player) >= 50) return V.FIFTY_DARTS;
        return darts(player) > 0 ? V.SOME_DARTS : V.DARTS_AGAIN;
      case STAGE.FINISHING: return resume(RESUME.FINISHING);
      default: return null;
    }
  }

  function dealerTalk(player) {
    const stage = common.stage(player);
    if (stage === STAGE.BEES) return V.DEALER;
    if (stage === STAGE.BOX) return has(player, ITEM.BEE_BOX) ? V.DEALER_AGAIN : V.DEALER_LOST;
    return null;
  }

  function selectVariant({ npcId, player }) {
    if (BEAS.has(npcId)) {
      const talk = beaTalk(player);
      return typeof talk === "object" && talk?.select ? talk.variant : talk;
    }
    if (DEALERS.has(npcId)) return dealerTalk(player);
    return null;
  }

  // ---------------------------------------------------------------------------
  // Conditions
  // ---------------------------------------------------------------------------

  /** Snares Bea hands over: two, less what the player carries. */
  const snaresWanted = (player) => Math.max(0, 2 - inventory(player).getAmount(ITEM.SNARE));

  function answerCondition({ npcId, player, text }) {
    const prose = String(text ?? "");
    if (DEALERS.has(npcId)) return /^If the player has a full inventory/i.test(prose) ? free(player) === 0 : null;
    if (!BEAS.has(npcId)) return null;
    if (/^If the player has no inventory space/i.test(prose)) return snaresWanted(player) > free(player);
    if (/^If the player has no bird snares/i.test(prose)) return snaresWanted(player) === 2;
    if (/^If the player has one bird snare/i.test(prose)) return snaresWanted(player) === 1;
    const wasp = darts(player) >= 35, killer = inventory(player).getAmount(ITEM.KILLER_DART) >= 20;
    if (/^If the player has fewer than 35 wasp darts and fewer than 20 killer wasp darts/i.test(prose)) return !wasp && !killer;
    if (/^If the player has at least 35 wasp darts/i.test(prose)) return wasp;
    // Both are enough: the wasp darts are asked for first (1830, a player with both).
    if (/^If the player has at least 20 killer wasp darts/i.test(prose)) return killer && !wasp;
    return null;
  }

  // ---------------------------------------------------------------------------
  // What the conversations do
  // ---------------------------------------------------------------------------

  const at = (stages, run) => (player, request) => { if ([].concat(stages).includes(common.stage(player))) run(player, request); };
  const moves = (from, to) => at(from, (player) => common.advance(player, to));
  const sets = (varbit) => (player) => common.setVar(player, varbit, 1);
  const heard = (player) => player.getPacketSender().sendSound(306, 1, 0).sendSound(819, 1, 1);

  let effects = null;
  function table() {
    if (effects) return effects;
    const AFTER = new Map(), SHOWN = new Map();
    const add = (map, who, text, run) => {
      const key = `${who}|${text}`;
      map.set(key, [...(map.get(key) ?? []), run]);
    };
    // Every line hung on must still be in the dump.
    const all = flat(Object.values(loadTranscripts(api)?.[PAGE]?.variants ?? {}).flat());
    const said = (text) => {
      if (!all.some((step) => isLine(step) && words(step) === text)) throw new Error(`${PAGE}: no line "${text}"`);
      return text;
    };

    add(SHOWN, "player", said("Of course! What do you need?"), at(STAGE.NOT_STARTED, (player) => {
      common.advance(player, STAGE.STARTED);
      player.sendMessage(questStartMessage(player, PAGE));
    }));
    add(AFTER, "player", said("I'm sure I can help with that!"), moves(STAGE.STARTED, STAGE.BEES));
    add(AFTER, "player", said("I'd be delighted!"), at(STAGE.DELIVERED, (player, request) => scenes.play(player, "wasps", request.npc)));
    add(AFTER, "bea", said("Catch 50 o' the blighters to thin 'em out, then bring me some proof ya done it, right?"),
      at(STAGE.WASPS, sets(VARBITS.SPOKEN_WASPS)));
    add(AFTER, "bea", said("Reckon the wasps ain't gonna be 'appy 'bout that. They're still all o'er the shop tho'."),
      moves(STAGE.WASPS, STAGE.BIRDS_HEARD));
    add(SHOWN, "bea", said("... Did ye hear tha'?"), heard);
    add(SHOWN, "player", said("We should probably go and find out what's going on..."), heard);
    add(AFTER, "player", said("We should probably go and find out what's going on..."),
      at(STAGE.BIRDS_HEARD, (player, request) => scenes.play(player, "birds", request.npc)));
    add(AFTER, "bea", said("Catch us five birds at least, and bring 50 o' their feathers to prove it."),
      at(STAGE.BIRDS, sets(VARBITS.SPOKEN_BIRDS)));
    add(AFTER, "player", said("I've culled some birds and collected 50 of their feathers."), moves(STAGE.BIRDS, STAGE.KILLERS_SEEN));
    add(AFTER, "player", said("Let's go get them set up then."),
      at(STAGE.KILLERS_SEEN, (player, request) => scenes.play(player, "killers", request.npc)));
    add(AFTER, "player", said("Doesn't look like it..."), at(STAGE.DARTS, sets(VARBITS.SPOKEN_DARTS)));
    add(AFTER, "player", said("It's certainly a unique farm we've created here."),
      at(STAGE.DARTS, (player) => { if (darts(player) >= 50) common.advance(player, STAGE.FINISHING); }));
    add(AFTER, "player", said("Happy to be a part of it!"), at(STAGE.FINISHING, (player) => common.quest().complete(player)));
    effects = { AFTER, SHOWN };
    return effects;
  }

  function group(npcId) {
    if (BEAS.has(npcId)) return "bea";
    return DEALERS.has(npcId) ? "dealer" : null;
  }
  /** The head live sends is the spawn's (a multinpc), not the form it takes. */
  const HEADS = { bea: NPC.BEA_SPAWN, dealer: NPC.DEALER_SPAWN };

  function handleLine(request) {
    const { player, npcId } = request;
    const who = group(npcId);
    if (!who) return;
    const own = typeof request.step?.player === "string";
    const text = String(request.text ?? "");
    // The page playing, not the first page listed for the NPC: "Sounds good to me." is chathap1 on the quest's
    // page (1666) and chatneu1 on Bea's own (1834).
    // startTranscript's playback names its one page and variant in `pages` instead of `playing`.
    const only = request.pages?.length === 1 && request.pages[0].variants?.length === 1
      ? { page: request.pages[0].page, variant: request.pages[0].variants[0] } : null;
    const playing = request.playing ?? only;
    const page = playing?.variant === V.POST_QUEST ? BEA_PAGE.page : playing?.page ?? PAGE;
    const anim = LINES.byPage[`${page}|${own ? "player" : "npc"}|${text}`] ?? LINES.lines[`${own ? "player" : "npc"}|${text}`];
    if (Number.isInteger(anim)) request.expression = anim;
    if (!own) {
      request.speakerName ??= request.definition?.getName?.();
      request.speakerId = HEADS[who];
    }
    const { AFTER, SHOWN } = table();
    const key = `${own ? "player" : who}|${text}`;
    for (const [map, slot] of [[SHOWN, "before"], [AFTER, "after"]]) {
      const runs = map.get(key);
      if (!runs) continue;
      const earlier = request[slot];
      request[slot] = () => { earlier?.(); runs.forEach((run) => run(player, request)); };
    }
  }

  /** The message steps that hand something over, with the box live shows for each. */
  function message(event) {
    const { player } = event;
    const text = String(event.text ?? "");
    const stage = common.stage(player);
    if (items.crateMessage(event)) return;
    switch (text) {
      case "Bea hands you a glass of cider. You drink it right away and find yourself feeling refreshed.":
        event.box = { items: [ITEM.CIDER] };
        player.getPacketSender().sendSound(2401, 1, 0);
        common.setVar(player, VARBITS.HAD_CIDER, 1);
        common.restoreRunEnergy(player);
        return;
      case "Out of nowhere, the dealer produces a rather insecure looking box.":
        event.box = { items: [ITEM.BEE_BOX] };
        return;
      case "The dealer shoves the box into your hands.":
      case "The dealer shoves a box into your hands.":
        event.box = { items: [ITEM.BEE_BOX] };
        if ((stage === STAGE.BEES || stage === STAGE.BOX) && !has(player, ITEM.BEE_BOX)) {
          giveReward(player, ITEM.BEE_BOX, 1);
          common.advance(player, STAGE.BOX);
          items.track(player);
        }
        return;
      case "You hand over the box of disgruntled insects.":
        event.box = { items: [ITEM.BEE_BOX] };
        if (stage === STAGE.BOX && has(player, ITEM.BEE_BOX)) {
          take(player, ITEM.BEE_BOX);
          common.advance(player, STAGE.DELIVERED);
        }
        return;
      case "You show the wasp stings to Bea.":
        event.box = { items: [ITEM.STING] };
        return;
      case "Bea hands you some bird snares.":
      case "Bea hands you a bird snare.": {
        const wanted = snaresWanted(player);
        event.box = { items: wanted === 2 ? [ITEM.SNARE, ITEM.SNARE] : [ITEM.SNARE] };
        for (let i = 0; i < wanted; i++) giveReward(player, ITEM.SNARE, 1);
        return;
      }
      case "You glance around at the mess of insects and birds on the plot of land.":
        event.box = { statement: true };
        return;
      case "Bea gives you 1 supply bag in return for your darts.": {
        const killer = /killer/.test(lastTrade.get(player) ?? "");
        const [dartId, amount] = killer ? [ITEM.KILLER_DART, 20] : [ITEM.DART, 35];
        event.box = { items: [dartId, ITEM.SUPPLIES] };
        if (!has(player, dartId, amount)) return;
        take(player, dartId, amount);
        giveReward(player, ITEM.SUPPLIES, 1);
        return;
      }
      default:
    }
  }

  function handleAction(event) {
    const who = group(event.npcId);
    if (!who) return;
    if (event.kind === "message") return message(event);
    // The completion is the last line's continue; the dump's "Quest complete!" follows it.
    if (/^Quest complete!$/.test(String(event.text ?? ""))) event.handled = true;
  }

  /** The darts prompt the player answered, so the hand-over knows which darts it takes. */
  function choice(event) {
    if (!group(event.npcId)) return;
    if (/^Trade in \d+/.test(String(event.prompt ?? ""))) lastTrade.set(event.player, event.prompt);
  }

  // ---------------------------------------------------------------------------
  // Bea's menus after the quest
  // ---------------------------------------------------------------------------

  const rename = (option, text) => ({ ...option, text });

  function menu(notice) {
    if (!BEAS.has(notice.npcId) || common.stage(notice.player) < STAGE.COMPLETE) return;
    const options = Array.isArray(notice.options) ? notice.options : [];
    const history = notice.history ?? [];
    const main = history.find((shown) => (shown.step?.options ?? []).some((entry) => entry.text === MAIN_FARM))?.step?.options;
    const isMain = options.some((entry) => entry.text === MAIN_FARM);
    const isTips = options.some((entry) => entry.text === TIPS_BACK);
    const isTrade = /^Trade in \d+/.test(String(notice.prompt ?? ""));
    const chosen = String(notice.chosen ?? "");
    const loopMain = (without) => {
      notice.prompt = "Select an option";
      notice.options = main.filter((entry) => entry.text !== without)
        .map((entry) => (entry.text === MAIN_DARTS ? rename(entry, LOOP_DARTS) : entry));
    };
    // The darts' own "shows other options" means the main menu again, not the Yes/No question. Swap-darts has no main
    // menu to go back to (it starts at her darts answer), so the talk ends there. Ours: Swap-darts was never recorded.
    if (isTrade && notice.via === "other" && main) return loopMain(MAIN_DARTS);
    if (isTrade && notice.via === "other") {
      notice.handled = true;
      const sender = notice.player.getPacketSender();
      const open = sender.getChatboxGroupId?.() ?? -1;
      if (open >= 0) sender.closeInterface(open);
      notice.player.getDialogueManager().reset();
      return;
    }
    if (isMain && notice.via === "other" && main) return loopMain(chosen === LOOP_DARTS ? MAIN_DARTS : chosen);
    if (isMain && (chosen === TIPS_BACK || chosen === LOOP_TIPS_BACK) && main) return loopMain(MAIN_TIPS);
    if (isTips && notice.via === "other") {
      notice.options = options.filter((entry) => entry.text !== chosen)
        .map((entry) => (entry.text === TIPS_BACK ? rename(entry, LOOP_TIPS_BACK) : entry));
    }
  }

  // ---------------------------------------------------------------------------
  // Clicks
  // ---------------------------------------------------------------------------

  /** A conversation started from a click: the resume points pick up mid-variant. */
  function talk(player, npc, npcId) {
    const chosen = beaTalk(player);
    if (!chosen) return false;
    if (typeof chosen === "string") return startTranscript(api, player, npcId, PAGE, chosen, undefined, npc);
    if (chosen.page) return startTranscript(api, player, npcId, chosen.page, chosen.variant, undefined, npc);
    return startTranscript(api, player, npcId, PAGE, chosen.variant, chosen.select, npc);
  }

  let shopId = null;
  function openShop(player) {
    if (shopId === null) {
      const fs = require("fs"), path = require("path");
      const shops = JSON.parse(fs.readFileSync(path.join(api.core.GameConstants.DEFINITIONS_DIRECTORY, "shops.json"), "utf8"));
      shopId = shops.find((shop) => shop.name === "Bea's Hunting Gear")?.id ?? null;
    }
    if (shopId !== null) api.core.ShopManager.open(player, shopId);
  }

  function npcInteraction(event) {
    const { player, npcId, clickType } = event;
    if (!BEAS.has(npcId) && !BEAS.has(event.npc?.getId?.())) return;
    const action = event.definition?.getActions?.()[clickType - 1];
    if (action === "Trade" && common.stage(player) >= STAGE.COMPLETE) {
      event.handled = true;
      openShop(player);
      return;
    }
    if (action === "Swap-darts" && common.stage(player) >= STAGE.COMPLETE) {
      event.handled = true;
      // Her answer to the option, without the player's question.
      startTranscript(api, player, NPC.BEA_DONE, PAGE, V.POST_QUEST, (raw) => raw.find((step) => step.type === "choice")
        ?.options.find((entry) => entry.text === MAIN_DARTS)?.steps.slice(1), event.npc);
      return;
    }
    if (action === "Talk-to") {
      const chosen = beaTalk(player);
      if (chosen && typeof chosen === "object" && chosen.select) {
        event.handled = true;
        talk(player, event.npc, npcId);
      }
    }
  }

  return { V, RESUME, selectVariant, answerCondition, handleLine, handleAction, choice, menu, npcInteraction, beaTalk, talk };
}

module.exports = { createTalk, V };
