/**
 * The Hazeel Cult hideout and Weiss (capture 1694 ticks 6578-7071). Live's NPCs are the world's
 * varbit multis, which the cache shows by quest progress: Hazeel, Clivet and Khazard in the
 * sewer, and Big Fish and Dead Wolf (Hazeel and Khazard as trolls) outside Weiss.
 */
const { STAGE, QUESTION, ATTRIBUTE } = require("./Stages.SecretsOfTheNorth");
const { convertAllToNoted } = require("../QuestRuntime");

const DUSTY_SCROLL = 27595;
const BASALT = 22603;
const HAZEEL_IDS = new Set([1205, 12050]);
const KHAZARD_IDS = new Set([12054]);
const CLIVET_IDS = new Set([1206, 12049, 12095]);
const ALOMONE_IDS = new Set([12092, 12093, 12094]);
const BIG_FISH = 12053;
const DEAD_WOLF = 12060;
const SNOWFLAKE_IDS = new Set([8431, 8432, 8433]);
const MY_ARM_IDS = new Set([741, 742, 750, 751, 752, 8411, 8412, 8413, 8414, 8415, 8416, 8417]);
/** The multi parents the hideout's two are spawned as (npc-spawns.json). */
const HAZEEL_MULTI = 1222;
const KHAZARD_MULTI = 11963;

/** Khazard's arrival and the two Mahjarrat leaving (capture ticks 6607 and 6917). */
const SUMMON = Object.freeze({ anim: 9880, spot: 2386, sound: 6767 });
const LEAVE = Object.freeze({
  hazeel: { anim: 9872, spot: 2385 },
  khazard: { anim: 9881, spot: 2386, delay: 2 },
  appear: { anim: 9871, spot: 2385 },
  sound: 6833,
});

module.exports = function createHideout(ctx) {
  const { api } = ctx;
  const { Animation } = ctx.core;
  const stage = ctx.stage;

  const worldNpc = (id) => api.getWorld?.()?.getNpcs?.().search((npc) => npc?.getId?.() === id) ?? null;

  /** An animation and spotanim on a world NPC that only this player sees. */
  function perform(player, id, { anim, spot, delay = 0 }) {
    const npc = worldNpc(id);
    if (!npc) return;
    const packet = player.getPacketSender();
    packet.sendNpcAnimationSpecific(npc, new Animation(anim, delay));
    packet.sendNpcSpotAnimationSpecific(npc, ctx.graphic(spot, 0, delay));
  }

  // ------------------------------------------------------------------ the cult

  function hazeelVariant(player) {
    const at = stage(player);
    if (at === STAGE.CULT) return "on-the-trail-talking-to-hazeel-alomone";
    if (at === STAGE.KHAZARD_SUMMONED) return "on-the-trail-talking-to-hazeel-or-general-khazard-after-khazard-is-summoned";
    if (at >= STAGE.INVESTIGATE && at < STAGE.SCROLL) {
      return "on-the-trail-talking-to-hazeel-after-he-asks-you-to-investigate-the-carnillean-mansion";
    }
    if (at === STAGE.SCROLL_READ) return "the-mysterious-benefactor-talking-to-hazeel-or-general-khazard-after-reading-the-dusty-scroll";
    if (at === STAGE.GO_NORTH) return "the-mysterious-benefactor-talking-to-hazeel-or-general-khazard-after-they-say-your-work-is-done";
    return null;
  }

  function talkHazeel({ player, npcId }) {
    if (!HAZEEL_IDS.has(npcId)) return false;
    const at = stage(player);
    if (at === STAGE.SCROLL) {
      player.sendMessage("You should read the dusty scroll before returning it.");
      return true;
    }
    if (at === STAGE.SCROLL_READ && !ctx.has(player, DUSTY_SCROLL)) {
      player.sendMessage("You should bring the dusty scroll to Hazeel.");
      return true;
    }
    const variant = hazeelVariant(player);
    if (!variant) return false;
    ctx.play(player, npcId, variant);
    return true;
  }

  function talkKhazard({ player, npcId }) {
    if (!KHAZARD_IDS.has(npcId)) return false;
    const at = stage(player);
    if (at >= STAGE.INVESTIGATE && at < STAGE.SCROLL) {
      ctx.play(player, npcId, "on-the-trail-talking-to-general-khazard");
      return true;
    }
    if (at === STAGE.SCROLL) return false;
    const variant = hazeelVariant(player);
    if (!variant) return false;
    ctx.play(player, npcId, variant);
    return true;
  }

  /** Clivet and Alomone, whose page variants share their branches. */
  function talkCultist({ player, npcId }) {
    if (!CLIVET_IDS.has(npcId) && !ALOMONE_IDS.has(npcId)) return false;
    const at = stage(player);
    let variant = null;
    if (at === STAGE.CULT) variant = "on-the-trail-talking-to-hazeel-alomone";
    else if (at > STAGE.CULT && at < STAGE.SCROLL) variant = "on-the-trail-talking-to-clivet-alomone";
    else if (at >= STAGE.SCROLL && at < STAGE.WEISS) {
      variant = "the-mysterious-benefactor-talking-to-clivet-alomone-after-obtaining-the-dusty-scroll";
    } else if (at >= STAGE.WEISS && at < STAGE.COMPLETE) {
      variant = "the-mysterious-benefactor-talking-to-clivet-alomone-after-hazeel-and-khazard-leave";
    }
    if (!variant) return false;
    ctx.play(player, npcId, variant);
    return true;
  }

  function khazardArrives({ player }) {
    if (stage(player) > STAGE.KHAZARD_SUMMONED) return;
    ctx.advance(player, STAGE.KHAZARD_SUMMONED);
    // The world's Khazard appears with the varbit; his arrival plays a tick later, once the client has him.
    ctx.later(player, 1, () => perform(player, KHAZARD_MULTI, SUMMON));
    ctx.sound(player, SUMMON.sound);
  }

  function hazeelAppears({ player }) {
    perform(player, HAZEEL_MULTI, LEAVE.appear);
  }

  /** "Hazeel and Khazard teleport away." */
  function mahjarratLeave({ player }) {
    ctx.take(player, DUSTY_SCROLL, 1);
    if (stage(player) !== STAGE.GO_NORTH) return;
    perform(player, HAZEEL_MULTI, LEAVE.hazeel);
    perform(player, KHAZARD_MULTI, LEAVE.khazard);
    ctx.sound(player, LEAVE.sound);
    ctx.later(player, 2, () => ctx.advance(player, STAGE.WEISS));
  }

  // ------------------------------------------------------------------ Weiss

  function talkTrollMahjarrat({ player, npcId }) {
    if (npcId !== BIG_FISH && npcId !== DEAD_WOLF) return false;
    const variant = {
      [STAGE.WEISS]: "in-the-north-talking-to-big-fish-or-dead-wolf",
      [STAGE.ASK_TROLLS]: "in-the-north-talking-to-big-fish-or-dead-wolf-talking-big-fish-or-dead-wolf-again",
      [STAGE.HEARD]: "in-the-north-talking-to-big-fish-or-dead-wolf-after-hearing-about-the-weirdness-in-the-mine",
      [STAGE.QUESTIONS]: "in-the-north-talking-to-big-fish-or-dead-wolf-after-they-offer-to-answer-questions",
    }[stage(player)];
    if (!variant) return false;
    ctx.play(player, npcId, variant);
    return true;
  }

  /** Snowflake and My Arm share the conversation. */
  function talkTrollLeader({ player, npcId }) {
    if (!SNOWFLAKE_IDS.has(npcId) && !MY_ARM_IDS.has(npcId)) return false;
    const at = stage(player);
    if (at < STAGE.GO_NORTH || at > STAGE.QUESTIONS) return false;
    const variant = at <= STAGE.WEISS
      ? "in-the-north-talking-to-my-arm-or-snowflake-before-contacting-the-mahjarrat"
      : at === STAGE.ASK_TROLLS
        ? "in-the-north-talking-to-my-arm-or-snowflake"
        : "in-the-north-talking-to-my-arm-or-snowflake-talking-to-my-arm-or-snowflake-again";
    ctx.play(player, npcId, variant);
    return true;
  }

  /** "Hazeel and Khazard depart.": behind a fade (capture ticks 7067-7071). */
  function trollsDepart(event) {
    const { player } = event;
    event.box = { statement: true, holdTicks: 4 };
    if (stage(player) !== STAGE.QUESTIONS) return;
    ctx.scenes.fade(player, true);
    ctx.later(player, 3, () => ctx.advance(player, STAGE.MEET_MINE));
    ctx.later(player, 4, () => ctx.scenes.fade(player, false));
  }

  /** "Snowflake converts your [item/items] to [a banknote/banknotes].": the mined basalt, noted. */
  function noteBasalt(event) {
    const amount = convertAllToNoted(api, event.player, BASALT);
    if (amount <= 0) {
      // Nothing converted (a full pack): say so instead of the conversion line.
      // The statement box is what makes the runner display the rewritten text;
      // without it the step falls back to the transcript's original words.
      if (event.player.getInventory().getAmount(BASALT) > 0) {
        event.text = "Not enough space in your inventory.";
        event.box = { statement: true };
      }
      return;
    }
    event.text = amount === 1
      ? "Snowflake converts your item to a banknote."
      : "Snowflake converts your items to banknotes.";
    event.box = { statement: true };
  }

  const reach = (value, from) => (player) => {
    if (stage(player) >= from && stage(player) < value) ctx.setStage(player, value);
  };
  const asked = (flag) => (player) => {
    if (stage(player) === STAGE.QUESTIONS) ctx.addBits(player, ATTRIBUTE.QUESTIONS, flag);
  };
  const lines = [
    ["This is not up for debate.", reach(STAGE.INVESTIGATE, STAGE.KHAZARD_SUMMONED)],
    ["We should not waste any time. However, we must first deal", (player) => {
      if (stage(player) !== STAGE.SCROLL_READ) return;
      ctx.take(player, DUSTY_SCROLL, 1);
      ctx.setStage(player, STAGE.GO_NORTH);
    }],
    ["Our first step here is to gather information.", reach(STAGE.ASK_TROLLS, STAGE.WEISS)],
    ["There was the cave-in recently down there as well.", reach(STAGE.HEARD, STAGE.ASK_TROLLS)],
    ["You waste time we may not have", reach(STAGE.QUESTIONS, STAGE.HEARD)],
    ["You've been told enough, human.", asked(QUESTION.KILLER)],
    ["That's enough! You've already shared too much.", asked(QUESTION.RITUAL)],
  ];

  function condition(text, player) {
    if (text.includes("is not carrying basalt")) return player.getInventory().getAmount(BASALT) <= 0;
    if (text.includes("is carrying basalt")) return player.getInventory().getAmount(BASALT) > 0;
    if (text.includes("asked both questions")) {
      return (ctx.bits(player, ATTRIBUTE.QUESTIONS) & QUESTION.ALL) === QUESTION.ALL;
    }
    return null;
  }

  return {
    talk: {
      Hazeel: talkHazeel,
      "General Khazard": talkKhazard,
      Clivet: talkCultist,
      Alomone: talkCultist,
      "Big Fish": talkTrollMahjarrat,
      "Dead Wolf": talkTrollMahjarrat,
      Snowflake: talkTrollLeader,
      "My Arm": talkTrollLeader,
    },
    actions: {
      tdT_B_: mahjarratLeave,
      t1w8IH: trollsDepart,
      WlHv57: noteBasalt,
    },
    sceneActions: {
      "Khazard appears before Hazeel, Clivet, and the player.": khazardArrives,
      "Khazard appears before Hazeel, Alomone, and the player.": khazardArrives,
      "Hazeel appears.": hazeelAppears,
    },
    lines,
    condition,
  };
};
