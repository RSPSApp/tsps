/**
 * The trail to Evelot (capture 1694 ticks 6292-6531): the Khazard Barman's bribe, the six places
 * she passed (the cache's own sotn_hunting multi-locs), and the fight with her in the player's own
 * copy of the rowboat's shore. Her attacks, specials and prayer drain follow ticks 6445-6497.
 */
const { STAGE, TRAIL_ALL, ATTRIBUTE } = require("./Stages.SecretsOfTheNorth");

const BARMAN = 1214;
const EVELOT_TALK = 12046;
const EVELOT_FIGHT = 12047;
const COINS = 995;
/** The coin pile live shows on the bribe's box. */
const COINS_MODEL = 1001;
const BRIBE = 100;
const BEER = 1917;
const BEER_PRICE = 2;

const SCENE = "sotn-evelot";
const SOURCE_CHUNK = [323, 394];
const SCENE_BOUNDS = [[2612, 2670, 3174, 3232, 0]];
/** Walking up to the rowboat starts her fight (capture tick 6436: from 2641,3200). */
const ROWBOAT_ZONE = { minX: 2640, maxX: 2650, minY: 3196, maxY: 3206, levels: [0] };
const SCENE_ARRIVAL = [2637, 3202, 0];
const EVELOT_START = [2644, 3202, 0];
const AFTER_FIGHT = [2642, 3202, 0];

/** The six search points, in sotn_hunting_trail_1-6 order. The first must be found first. */
const TRAIL = [
  { tile: [2568, 3152, 0], message: "The barrels have been disturbed recently. Someone came this way." },
  { tile: [2573, 3180, 0], message: "The ground around the boulder has been disturbed recently. Someone came this way." },
  { tile: [2567, 3202, 0], message: "The bush has been disturbed recently. Someone came this way." },
  { tile: [2584, 3197, 0], message: "The tree stump has been disturbed recently. Someone came this way." },
  { tile: [2605, 3188, 0], message: "The ground around the boulder has been disturbed recently. Someone came this way." },
  { tile: [2621, 3193, 0], message: "The bush has been disturbed recently. Someone came this way." },
];
const TRAIL_LOC_IDS = new Set([46873, 46874, 46875, 46877, 46878, 46574, 46576, 46578, 46582, 46584]);
const SEARCH_ANIM = 5216;

/** Her melee (seq 395, every 4 ticks) and, every fifth attack, one of two specials in turn. */
const FIGHT = Object.freeze({
  speed: 4,
  attackAnim: 395,
  attackSound: 2498,
  maxHit: 34,
  specialEvery: 5,
  firstSpecial: 4,
  specialAnim: 1378,
  specialSounds: [[6645, 5], [2540, 10]],
  drain: { min: 10, max: 18 },
  blockSeconds: 5,
});
const SPECIALS = [
  { say: "This will put you in your place!", message: "<col=e00a19>Evelot's attack drains your prayer!</col>", block: false },
  { say: "Let's see how you deal with this!",
    message: "<col=e00a19>Evelot's attack disables your protection prayers and drains your prayer!</col>", block: true },
];

module.exports = function createTrail(ctx) {
  const { api, scenes } = ctx;
  const { CombatMethod, CombatType, CombatFactory, Location, PendingHit, PrayerHandler, Skill, World } = ctx.core;
  const fights = new WeakMap(); // player -> { npc, attacks }
  const stage = ctx.stage;

  // ------------------------------------------------------------------ the barman

  function talkBarman({ player, npcId }) {
    if (npcId !== BARMAN) return false;
    const at = stage(player);
    if (at < STAGE.BAR || at > STAGE.TRAIL_DONE) return false;
    let variant = "on-the-trail-talking-to-the-khazard-barman";
    if (at >= STAGE.TRAIL_FOUND) {
      variant = "on-the-trail-talking-to-the-khazard-barman-after-giving-him-100-coins-talking-to-the-khazard-barman-again-after-giving-him-100-coins";
    } else if (at >= STAGE.BRIBE_PAID) {
      variant = "on-the-trail-talking-to-the-khazard-barman-after-giving-him-100-coins";
    } else if (at >= STAGE.BRIBE_ASKED) {
      variant = "on-the-trail-talking-to-the-khazard-barman-after-he-offers-the-quid-pro-quo";
    }
    ctx.play(player, npcId, variant);
    return true;
  }

  /** "You give 100 coins to the barman." */
  function payBribe(event) {
    const { player } = event;
    const at = stage(player);
    if (at < STAGE.BAR || at >= STAGE.BRIBE_PAID || player.getInventory().getAmount(COINS) < BRIBE) {
      event.box = { items: [COINS_MODEL] };
      return;
    }
    ctx.take(player, COINS, BRIBE);
    ctx.advance(player, STAGE.BRIBE_PAID);
    event.box = { items: [COINS_MODEL] };
  }

  /** "The barman gives you a beer in exchange for two coins." */
  function sellBeer({ player }) {
    if (player.getInventory().getAmount(COINS) < BEER_PRICE) return;
    ctx.take(player, COINS, BEER_PRICE);
    player.getInventory().adds(BEER, 1);
  }

  /** The beer needs a slot, unless paying empties the coins' one. */
  function beerFits(player) {
    return player.getInventory().getFreeSlots() > 0 || player.getInventory().getAmount(COINS) === BEER_PRICE;
  }

  // ------------------------------------------------------------------ the trail

  function search(player, location) {
    const at = stage(player);
    const index = TRAIL.findIndex(({ tile }) => ctx.isAt(location, tile));
    if (index < 0 || at < STAGE.TRAIL || at >= STAGE.TRAIL_DONE) return false;
    const found = ctx.bits(player, ATTRIBUTE.TRAIL);
    if ((index > 0 && !(found & 1)) || found & (1 << index)) return false;
    ctx.anim(player, SEARCH_ANIM);
    ctx.later(player, 2, () => {
      if (stage(player) < STAGE.TRAIL || stage(player) >= STAGE.TRAIL_DONE) return;
      if (!ctx.addBits(player, ATTRIBUTE.TRAIL, 1 << index)) return;
      player.sendMessage(TRAIL[index].message);
      ctx.advance(player, STAGE.TRAIL_FOUND);
      if (ctx.bits(player, ATTRIBUTE.TRAIL) === TRAIL_ALL) ctx.advance(player, STAGE.TRAIL_DONE);
    });
    return true;
  }

  // ------------------------------------------------------------------ the fight

  /** Her copy of the shore: the player walks up as she turns to them (capture ticks 6438-6445). */
  function openFight(player) {
    if (ctx.sceneName(player)) return;
    scenes.fade(player, true);
    ctx.later(player, 2, () => {
      scenes.open(player, SCENE, SCENE_BOUNDS, { canTeleport: () => null },
        { instance: { sourceChunk: SOURCE_CHUNK }, at: SCENE_ARRIVAL, exit: AFTER_FIGHT });
      const scene = scenes.get(player);
      const evelot = scenes.actor(scene, EVELOT_FIGHT, EVELOT_START, [2647, 3202]);
      // "Ancient Magicks will not freeze her." (Wiki, Evelot)
      evelot?.setFlag?.("combat:unfreezable");
      // "she uses routefinding and therefore cannot be safespotted" (Wiki, Evelot;
      // Combat.SMART_PATHING_FLAG).
      evelot?.setFlag?.("combat:smart-pathing");
      fights.set(player, { npc: evelot, attacks: 0, engaged: false, won: false });
      scenes.controls(player, true, false);
      ctx.cutsceneWalk(player, [2640, 3202, 0]);
      ctx.later(player, 2, () => scenes.fade(player, false));
      ctx.later(player, 4, () => {
        scenes.controls(player, false);
        ctx.advance(player, STAGE.EVELOT_FIGHT);
        ctx.play(player, EVELOT_FIGHT, "on-the-trail-talking-to-evelot");
      });
    });
  }

  function engage(player) {
    const fight = fights.get(player);
    if (!fight?.npc?.isRegistered?.() || fight.engaged) return;
    fight.engaged = true;
    fight.npc.getCombat().attack(player);
  }

  function enterRowboat({ player }) {
    const at = stage(player);
    if (at !== STAGE.TRAIL_DONE && at !== STAGE.EVELOT_FIGHT) return;
    if (ctx.sceneName(player) || fights.has(player)) return;
    // Walking in off the rowboat, not just arriving (a finished fight puts the player back here).
    openFight(player);
  }

  /** Her attacks: crush through her combat method, a special in place of every fifth. */
  function attack(npc, target) {
    const player = target.getAsPlayer?.();
    const fight = player && fights.get(player);
    if (!fight || fight.npc !== npc || fight.won) return;
    fight.attacks++;
    const turn = fight.attacks - FIGHT.firstSpecial;
    const special = turn >= 0 && turn % FIGHT.specialEvery === 0
      ? SPECIALS[Math.floor(turn / FIGHT.specialEvery) % SPECIALS.length] : null;
    if (!special) {
      ctx.anim(npc, FIGHT.attackAnim);
      ctx.sound(player, FIGHT.attackSound);
      return;
    }
    ctx.anim(npc, FIGHT.specialAnim);
    npc.forceChat(special.say);
    for (const [id, delay] of FIGHT.specialSounds) ctx.sound(player, id, delay);
    player.sendMessage(special.message);
    if (special.block) {
      for (const prayer of PrayerHandler.PROTECTION_PRAYERS) PrayerHandler.deactivatePrayer(player, prayer);
      player.getCombat().getPrayerBlockTimer().start(FIGHT.blockSeconds);
    }
    const skills = player.getSkillManager();
    const drain = FIGHT.drain.min + Math.floor(Math.random() * (FIGHT.drain.max - FIGHT.drain.min + 1));
    skills.setCurrentLevel(Skill.PRAYER, Math.max(0, skills.getCurrentLevel(Skill.PRAYER) - drain), true);
  }

  class EvelotCombat extends CombatMethod {
    type() {
      return CombatType.MELEE;
    }

    attackSpeed() {
      return FIGHT.speed;
    }

    attackDistance() {
      return 1;
    }

    start(npc, target) {
      attack(npc, target);
    }

    hits(npc, target) {
      const hit = new PendingHit(npc, target, this, { delay: 0, rollAccuracy: true });
      CombatFactory.applyStyleDamage(hit, FIGHT.maxHit);
      return [hit];
    }
  }

  /** She yields on the blow that would kill her (capture tick 6497). */
  function yieldFight(event) {
    const player = event.npc?.__questSceneOwner;
    const fight = player && fights.get(player);
    if (!fight || fight.npc !== event.npc) return;
    event.preventDeath = true;
    event.npc.setHitpoints(1);
    if (fight.won) return;
    fight.won = true;
    event.npc.getCombat().reset();
    event.npc.setUntargetable(true);
    player.getCombat().reset();
    ctx.advance(player, STAGE.EVELOT_DEFEATED);
    scenes.fade(player, true);
    ctx.later(player, 2, () => {
      fights.delete(player);
      scenes.end(player, false);
      player.moveTo(new Location(...AFTER_FIGHT));
      ctx.later(player, 2, () => scenes.fade(player, false));
      ctx.later(player, 4, () => talkEvelot({ player, npcId: EVELOT_TALK }));
    });
  }

  /** Leaving her copy before she yields: the fight is over, to be had again. */
  function leftFight(player, scene, logout) {
    const fight = fights.get(player);
    fights.delete(player);
    if (!fight || fight.won || logout || player.getHitpoints?.() <= 0) return;
    ctx.play(player, EVELOT_FIGHT, "on-the-trail-running-away-from-evelot");
  }

  // ------------------------------------------------------------------ talking to her

  function talkEvelot({ player, npcId }) {
    if (npcId !== EVELOT_TALK && npcId !== EVELOT_FIGHT) return false;
    const at = stage(player);
    if (at >= STAGE.TRAIL_DONE && at < STAGE.EVELOT_DEFEATED) {
      // Fled or logged out mid-fight: talking to her on the shore starts it again.
      openFight(player);
      return true;
    }
    if (at === STAGE.EVELOT_DEFEATED) {
      ctx.play(player, EVELOT_TALK, "on-the-trail-talking-to-evelot-after-defeating-her");
      return true;
    }
    if (at >= STAGE.CULT && at < STAGE.INVESTIGATE) {
      ctx.play(player, EVELOT_TALK, "on-the-trail-talking-to-evelot-after-defeating-her-talking-to-evelot-again");
      return true;
    }
    return false;
  }

  const reach = (value, from) => (player) => {
    if (stage(player) >= from && stage(player) < value) ctx.setStage(player, value);
  };
  const lines = [
    ["Because you'd be absolutely right!", reach(STAGE.BRIBE_ASKED, STAGE.BAR)],
    ["No idea, but she left in quite the hurry", reach(STAGE.TRAIL, STAGE.BRIBE_PAID)],
    ["Well then I guess my best bet is to pay a visit", reach(STAGE.CULT, STAGE.EVELOT_DEFEATED)],
  ];

  function condition(text, player) {
    if (text.includes("does not have 100 coins")) return player.getInventory().getAmount(COINS) < BRIBE;
    if (text.includes("has 100 coins")) return player.getInventory().getAmount(COINS) >= BRIBE;
    const coins = () => player.getInventory().getAmount(COINS);
    if (text.includes("doesn't have 2 coins")) return coins() < BEER_PRICE;
    if (text.includes("has 2 coins")) return coins() >= BEER_PRICE && beerFits(player);
    if (text.includes("inventory is full")) return coins() >= BEER_PRICE && !beerFits(player);
    return null;
  }

  function object({ player }, id, location) {
    return TRAIL_LOC_IDS.has(id) && !ctx.sceneName(player) && search(player, location);
  }

  return {
    talk: { "Khazard Barman": talkBarman, Evelot: talkEvelot },
    actions: {
      WN9Bk8: payBribe,
      rrtfiM: sellBeer,
      ijqT1z: ({ player }) => engage(player),
      Lmr3tb: (event) => ctx.asBox(event),
    },
    lines,
    condition,
    object,
    attach() {
      ctx.sceneEnds.set(SCENE, leftFight);
      api.onZoneEnter(ROWBOAT_ZONE, enterRowboat);
      api.registerNpcCombatMethodProvider(EVELOT_FIGHT, EvelotCombat, { singleton: false });
      api.onNpcBeforeDeath(yieldFight);
    },
  };
};
