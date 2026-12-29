/**
 * Lubufu, as RSProx captures local 1001562 (revision 241, ticks 5616-5993 and 6472-6557) and 75 (revision
 * 227, ticks 3251-3388) play him, with locals 1000187 and 1000406 for the bait offer:
 * - The bait offer ("I could help collect the bait.") shows in the menu after "What do you do?" once he has
 *   said what he does with his Karambwan; every recording asks "What do you do?" twice for it.
 * - "Talk about Karambwan..." is on his menu only once he has named the Karambwan to the player (8c29c761 t16976
 *   without, fbeb42e0 t5658 with).
 * - After the 20 Karambwanji each question ends with its answer. Two answers heard to the end, whatever was asked, and
 *   "What do you use to catch Karambwan?" goes on (8c29c761 t17120-17172: three different questions; ec55f06b
 *   t1014-1017: an answer walked away from doesn't count; that it must be this question is inferred: in all
 *   six recordings the offer follows it): "My, you're keen aren't you?", "Lubufu appears to think for a
 *   moment." with his think emote as it is continued, and 3 ticks later his apprentice offer.
 * - "Lubufu teaches you a new fishing technique." is an item box of raw Karambwanji; "Lubufu hands you a
 *   Karambwan vessel." an item box of the vessel, with the vessel and the 1,500 Fishing XP as it shows.
 *   A lost vessel's replacement comes with its box too, whatever became of the old one (tick 5978, after the shark).
 * On no recording, so as the Wiki has them: "Yes!" after turning the apprenticeship down, and his own fishing spot.
 */
module.exports = function attachLubufu(api, t) {
  const { NPC, ITEM, KEY, LUBUFU } = t;
  const { Skill, ItemIdentifiers: I } = api.core;
  const { startTranscript } = require("../QuestRuntime");
  const { ownsAnywhere } = require("../OwnedItems.Quests");

  const BAIT_OFFER = "3QGeFs"; // "If the player has asked Lubufu what he does with his Karambwan:"
  const FEWER_THAN_THREE = "NHjou8";
  const ALL_TWENTY = "DlHvAx";
  const SOME = "LtKqTg";
  const NONE = "JEJREj";
  const THE_REST = "uQS5kE";
  const HANDED_TWENTY = "eRXQyV";
  const HANDED_SOME = new Set(["AiuAjU", "JFyxPu"]);
  const THINK_MESSAGE = "5v1T3t";
  const TEACHES = "L44AG6";
  const VESSEL_BOX = "MHOQ_w";
  const VESSEL_REWARD = "SwVHKY";
  const LOST_VESSEL = "Actually, I've lost my Karambwan vessel.";
  const REPLACEMENT_BOX = "_L3Q5c";
  const REPLACEMENT = "Pl7-5H";
  const FLOATED_AWAY = "... it floated away!";
  const OTHER_EXCUSES = new Set(["... a shark ate it!", "... a Karambwan stole it!"]);
  const THINK_EMOTE = 857; // emote_think
  const WANTED = 20;
  const VESSELS = [ITEM.VESSEL, ITEM.LOADED_VESSEL, I.KARAMBWAN_VESSEL_2, I.KARAMBWAN_VESSEL_4]; // 3157, 3159 and their notes
  /** Transcript:Lubufu, the page he has outside the quest. */
  const KEEP_OFF = ["Lubufu", "standard-dialogue-before-tai-bwo-wannai-trio-interacting-with-his-fishing-spot"];
  const SPOT_CLOSED = "Lubufu won't let you fish here any more."; // ours
  const TALK_ABOUT_KARAMBWAN = "Talk about Karambwan...";
  /** His own lines that name it: who he is, what he does, and the secret he leaves nobody. */
  const NAMES_KARAMBWAN = /^I am Lubufu - .* the secret of the Karambwan!$|^Nowadays I mostly fish for Karambwan |the secret of the Karambwan has to die with me/;
  /** What he does with it: his bait offer shows from then on. */
  const HIS_KARAMBWAN = "I eat what I need and sell the rest to the Shrimp and Parrot restaurant.";
  const SHORT_ANSWERS = new Set(["What is a Karambwan?", "What do you do with your Karambwan?", "What does Karambwan taste like?"]);
  /** After the bait: each question's last words, which count it as answered once continued. */
  const LAST_WORDS = {
    IS: "You should really ought to know that by now.",
    DO: "Before you ask, the Shrimp and Parrot is just north of here, in Brimhaven.",
    CATCH: "Well ... since you ask, a specially constructed octopus pot. But don't tell anybody - that's part of the secret!",
    TASTE: "Novicely cooked Karambwan is often poisonous to large mammals such as humans. If you buy some and cook it, be careful.",
  };
  const ANSWERS = new Set(Object.values(LAST_WORDS));

  const VARIANT = {
    FIRST: "talking-to-lubufu",
    AGAIN: "talking-to-lubufu-talking-to-lubufu-again",
    DELIVER: "talking-to-lubufu-delivering-raw-karambwanji-to-lubufu",
    DELIVERED: "talking-to-lubufu-talking-to-lubufu-after-delivering-raw-karambwanji",
    REFUSED: "talking-to-lubufu-talking-to-lubufu-after-refusing-to-be-his-apprentice",
    APPRENTICE: "talking-to-lubufu-subsequent-dialogue-with-lubufu",
  };

  const progress = (player) => t.state(player, KEY.LUBUFU);
  /** Players on whom Lubufu's last answer made it three. */
  const keen = new WeakSet();
  const asking = (player) => progress(player) >= LUBUFU.GIVEN && progress(player) <= LUBUFU.ASKED_TWICE;
  const delivered = (player) => t.state(player, KEY.LUBUFU_COUNT);

  function variant({ player, npcId }) {
    if (npcId !== NPC.LUBUFU) return null;
    const value = progress(player);
    // Finished the quest without becoming his apprentice: his own page's angry line, not the re-offer or a first talk.
    if (value < LUBUFU.APPRENTICE && t.quest?.isComplete(player)) return { page: "Lubufu", variant: "standard-dialogue-after-tai-bwo-wannai-trio" };
    if (value >= LUBUFU.APPRENTICE) return VARIANT.APPRENTICE;
    if (value === LUBUFU.REFUSED) return VARIANT.REFUSED;
    if (value >= LUBUFU.GIVEN) return VARIANT.DELIVERED;
    if (value >= LUBUFU.FETCH) return VARIANT.DELIVER;
    if (value <= 0) {
      t.setState(player, KEY.LUBUFU, LUBUFU.MET);
      return VARIANT.FIRST;
    }
    return VARIANT.AGAIN;
  }

  function condition({ player, stepId }) {
    if (stepId === BAIT_OFFER) return progress(player) >= LUBUFU.HEARD_KARAMBWAN;
    if (stepId === FEWER_THAN_THREE) return !keen.has(player);
    const has = player.getInventory().getAmount(ITEM.RAW_KARAMBWANJI);
    const given = delivered(player);
    if (stepId === ALL_TWENTY) return given === 0 && has >= WANTED;
    if (stepId === SOME) return has > 0 && has < WANTED - given;
    if (stepId === NONE) return has === 0;
    if (stepId === THE_REST) return given > 0 && has >= WANTED - given;
    return null;
  }

  /** One answer heard to its end; the third is the one that makes him think. */
  function answered(player) {
    if (progress(player) < LUBUFU.ASKED_TWICE) t.setState(player, KEY.LUBUFU, progress(player) + 1);
    else keen.add(player);
  }

  function onceShown(event, then) {
    const { before } = event;
    event.before = () => {
      before?.();
      then();
    };
  }

  /** "I still need [#] more.": what is left of the 20. */
  function line(event) {
    const { player } = event;
    if (event.npcId !== NPC.LUBUFU || !t.isPage(event)) return;
    // Line events come as the talk is queued, a few lines early: what a line tells counts once it shows.
    if (NAMES_KARAMBWAN.test(String(event.text))) onceShown(event, () => t.setState(player, KEY.KARAMBWAN_NAMED, 1));
    if (event.text === HIS_KARAMBWAN) onceShown(event, () => t.raise(player, KEY.LUBUFU, LUBUFU.HEARD_KARAMBWAN));
    if (asking(player) && ANSWERS.has(event.text)) {
      keen.delete(player);
      event.after = () => answered(player);
      return;
    }
    if (!String(event.text).includes("[#]")) return;
    event.text = String(event.text).replace("[#]", String(Math.max(0, WANTED - delivered(event.player))));
  }

  /** The Wiki writes what follows every excuse once, under the last; the other two carry on into it ({{tact|continue}}). */
  function replaced(excuse) {
    const steps = (text) => t.findStep((step) => step?.text === text && Array.isArray(step.steps))?.steps ?? [];
    const own = steps(excuse).filter((step) => step?.type !== "jump");
    return [...own, ...steps(FLOATED_AWAY).slice(own.length)];
  }

  /** His offer's "Yes!": the lesson, up to the vessel. */
  const acceptedOffer = () => t.findStep((step) => step?.text === "Yes!" && step.steps?.some(({ id }) => id === VESSEL_BOX)).steps;

  /**
   * The questions after the bait end with their answer, where the Wiki sends them back to the menu; what he does with his
   * Karambwan is answered in other words by then (8c29c761 t17142-17154). The taste's end is taken to be like the others'.
   */
  function shortAnswer(text) {
    const own = (match) => (t.findStep(match)?.steps ?? []).filter((step) => step?.type !== "jump");
    const saying = (words) => (step) => step?.text === text && step.steps?.some((inner) => inner?.text === words);
    if (text === "What is a Karambwan?") return own(saying(LAST_WORDS.IS));
    if (text === "What does Karambwan taste like?") return own(saying(LAST_WORDS.TASTE));
    const [question, answer] = own((step) => step?.text === text && Array.isArray(step.steps) && typeof step.steps[0]?.player === "string");
    return [question, answer, { ...answer, text: LAST_WORDS.DO }];
  }

  /**
   * Whether the player has a vessel to fish with, empty or baited, noted too. One on the ground doesn't count: every
   * recorded replacement is asked for with the old one just dropped (fbeb42e0 t5949, ec55f06b t1144, 8c29c761 t17270).
   */
  const hasVessel = (player) => VESSELS.some((id) => ownsAnywhere(api, player, id, { ground: false }));
  const namedKarambwan = (player) => t.state(player, KEY.KARAMBWAN_NAMED) || progress(player) >= LUBUFU.HEARD_KARAMBWAN;

  /** What the player can't ask yet, or has no need to (no public recording talks to him with the vessel in the pack). */
  function menu(event) {
    const { player, npcId, options } = event;
    if (npcId !== NPC.LUBUFU) return;
    const leftOut = (text) => (text === TALK_ABOUT_KARAMBWAN && !namedKarambwan(player)) || (text === LOST_VESSEL && hasVessel(player));
    if (options.some((option) => leftOut(option?.text))) event.options = options.filter((option) => !leftOut(option?.text));
  }

  function choice(event) {
    const { player, npcId, option } = event;
    if (npcId !== NPC.LUBUFU) return;
    const text = String(option);
    if (asking(player) && SHORT_ANSWERS.has(text)) event.steps = shortAnswer(text);
    if (OTHER_EXCUSES.has(text)) event.steps = replaced(text);
    // Asked again after a refusal, the Wiki's "Yes!" is only "same as above", which finds Timfraku's "Yes." first.
    if (text === "Yes!" && progress(player) === LUBUFU.REFUSED) event.steps = acceptedOffer();
    if (text === "You sound like you could do with the help.") t.raise(player, KEY.LUBUFU, LUBUFU.FETCH);
    else if (text === "No." && progress(player) >= LUBUFU.GIVEN && progress(player) < LUBUFU.APPRENTICE) {
      t.setState(player, KEY.LUBUFU, LUBUFU.REFUSED);
    }
  }

  function handOver(player, amount) {
    t.take(player, ITEM.RAW_KARAMBWANJI, amount);
    const total = delivered(player) + amount;
    t.setState(player, KEY.LUBUFU_COUNT, total);
    t.setState(player, KEY.LUBUFU, total >= WANTED ? LUBUFU.GIVEN : LUBUFU.FETCH + total);
  }

  function action(event) {
    const { player, stepId } = event;
    if (!player || !stepId) return;
    if (stepId === HANDED_TWENTY) {
      if (!t.handsIn(event, ITEM.RAW_KARAMBWANJI, WANTED)) return;
      handOver(player, WANTED);
      event.box = { items: [ITEM.RAW_KARAMBWANJI] };
      return;
    }
    if (HANDED_SOME.has(stepId)) {
      const amount = Math.min(player.getInventory().getAmount(ITEM.RAW_KARAMBWANJI), WANTED - delivered(player));
      if (!t.handsIn(event, ITEM.RAW_KARAMBWANJI, Math.max(1, amount))) return;
      handOver(player, amount);
      event.text = String(event.text).replace("[#]", String(amount));
      event.box = { items: [ITEM.RAW_KARAMBWANJI] };
      return;
    }
    if (stepId === THINK_MESSAGE) {
      event.handled = true; // sent by the pause after "My, you're keen aren't you?"
      return;
    }
    if (stepId === TEACHES) {
      event.box = { items: [ITEM.RAW_KARAMBWANJI] };
      return;
    }
    if (stepId === VESSEL_BOX) {
      if (progress(player) < LUBUFU.APPRENTICE) {
        t.give(player, ITEM.VESSEL);
        t.addXp(player, Skill.FISHING, 1500);
        t.setState(player, KEY.LUBUFU, LUBUFU.APPRENTICE);
      }
      event.box = { items: [ITEM.VESSEL] };
      return;
    }
    if (stepId === REPLACEMENT_BOX) {
      if (hasVessel(player)) {
        event.handled = event.end = true;
        return;
      }
      t.give(player, ITEM.VESSEL);
      event.box = { items: [ITEM.VESSEL] };
      return;
    }
    if (stepId === VESSEL_REWARD || stepId === REPLACEMENT) {
      event.handled = true; // handed over with the box
    }
  }

  /** "Have you retrieved the Karambwanji yet?" also answers a Karambwanji used on him. */
  function useOn(event) {
    const { player, itemId } = event;
    const npcId = event.npcId ?? event.target?.getId?.();
    if (npcId !== NPC.LUBUFU || itemId !== ITEM.RAW_KARAMBWANJI) return;
    const value = progress(player);
    if (value < LUBUFU.FETCH || value >= LUBUFU.GIVEN) return;
    t.play(player, npcId, VARIANT.DELIVER, undefined, event.npc ?? event.target ?? null);
    event.handled = true;
  }

  /**
   * His own spot, for those he hasn't taught: "Keep off my fishing spot, whippersnapper!" (Wiki, Transcript:Lubufu rev
   * 15137146, "Interacting with his fishing spot", before the quest; that it stays so until his lesson is ours). "After
   * finishing the quest, the spot beside him becomes inaccessible" (Wiki, Karambwan vessel rev 15361867).
   */
  function ownSpot(event) {
    const { player, npcId } = event;
    if (event.handled || npcId !== NPC.LUBUFU_SPOT) return;
    if (t.quest.isComplete(player)) player.sendMessage(SPOT_CLOSED);
    else if (progress(player) >= LUBUFU.APPRENTICE || !startTranscript(api, player, NPC.LUBUFU, ...KEEP_OFF)) return;
    event.handled = true;
  }

  t.pauseAfter("Lubufu", "My, you're keen aren't you?", 3, ({ player, npc }) => {
    player.sendMessage("Lubufu appears to think for a moment.");
    t.npcAnimation(npc, THINK_EMOTE);
  });

  api.onNpcInteraction("Lubufu", {
    "Talk-to": (event) => {
      const { player, npc, npcId } = event;
      const picked = variant({ player, npc, npcId });
      if (!picked) return false;
      if (typeof picked === "object") {
        startTranscript(api, player, npcId, picked.page, picked.variant, undefined, npc, { scoped: true });
        return true;
      }
      return t.play(player, npcId, picked, undefined, npc);
    },
  });
  api.onNpcDialogueVariant(variant);
  api.onNpcDialogueCondition(condition);
  t.onTalk("npc-dialogue:choice", choice);
  t.onTalk("npc-dialogue:line", line);
  t.onTalk("npc-dialogue:menu", menu);
  t.onTalk("npc-dialogue:action", action);
  api.onItemOnNpc(useOn);
  api.onBeforeNpcInteraction(ownSpot);
  return { VARIANT };
};
