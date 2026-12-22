/**
 * Custodian stalkers' spore stomp (Wiki: Elder custodian stalker 15353320, Mature 15341242, Juvenile
 * 15340737, Shadows of Custodia 15391626): they fight with melee, and "once they reach 20% health, they can
 * perform a special attack where they stomp the ground and douse the player in spores. The attack can miss or
 * be blocked by Protect from Magic, but if it hits, it will cause the player to bleed for 9 total damage",
 * the shared bleed (Bleed.plugin.js, docs/bleed.md) at 3 a hit.
 *
 * Each size has its own stomp and spore graphic in the cache; Shadows of Custodia's strange creature
 * (`soc_quest_juvenile`, 14706) shares the juvenile's stomp and spore graphic. Recording 4190 (revision 238,
 * Leagues VI, the elder), as read in the review of #8746, and live recording
 * 55eb951085de40f1bdfe8a34ded7649e@7854-7856 (revision 242, normal world 543, `soc_quest_juvenile`): the
 * stomp and the graphic share a tick, and it lands a tick later, as a hit of 5 (the infobox's "5 (special
 * attack)") with the bleed, or as a 0 with none.
 *
 * Ours: the stomp is the first attack at or below 20% of its hitpoints, once a life; it rolls magic accuracy
 * (the infobox lists the attack as Magic), and the graphic also plays when it misses. Recording 4190 has no
 * life with two stomps, but some with none after an attack at low health, so the live chance is unknown. The
 * juvenile, mature and quest strange creatures' hit of 5 is the elder's. No source gives the stomp a sound.
 */
const STOMP_AT_PERCENT = 20;
const STOMP_DAMAGE = 5;
const BLEED_DAMAGE = 3;
/** Spores on the player, then the hit and the bleed a tick later (4190 t1532-1533). */
const LANDS_AFTER_TICKS = 1;
/** Cache names: npc, stomp animation, graphic on the player. */
const STALKERS = [
  ["juvenile_custodian_stalker", "npc_custodian_stalker02_stomp01", "spotanim_player_custodian_stalker_juvenile_special"],
  ["mature_custodian_stalker", "npc_custodian_stalker03_stomp01", "spotanim_player_custodian_stalker_mature_special"],
  ["elder_custodian_stalker", "npc_custodian_stalker04_stomp01", "spotanim_player_custodian_stalker_elder_special"],
  ["soc_quest_juvenile", "npc_custodian_stalker02_stomp01", "spotanim_player_custodian_stalker_juvenile_special"],
];

let api = null;
let core = null;
/** npc id -> { stomp, spores }. */
const stalkers = new Map();
/** Stalkers that have stomped this life. */
const stomped = new WeakSet();

function wantsToStomp(npc, target) {
  return target.isPlayer?.() === true && !stomped.has(npc) &&
    npc.getHitpoints() * 100 <= npc.getMaxHitpoints() * STOMP_AT_PERCENT;
}

function methodClass() {
  const { Animation, CombatType, Graphic, MeleeCombatMethod, PendingHit, PrayerHandler } = core;
  return class CustodianStalkerCombatMethod extends MeleeCombatMethod {
    constructor() {
      super();
      this.stomp = false;
      this.blocked = false;
    }

    type() {
      return this.stomp ? CombatType.MAGIC : CombatType.MELEE;
    }

    start(npc, target) {
      this.stomp = wantsToStomp(npc, target);
      if (!this.stomp) {
        super.start(npc, target);
        return;
      }
      stomped.add(npc);
      const { stomp, spores } = stalkers.get(npc.getRealId());
      this.blocked = PrayerHandler.isActivated(target, PrayerHandler.PROTECT_FROM_MAGIC);
      npc.performAnimation(new Animation(stomp));
      // Delay 60 on every recorded sighting (rsprox 242/912056).
      target.performGraphic(new Graphic(spores, 60));
    }

    hits(npc, target) {
      if (!this.stomp) return super.hits(npc, target);
      // A miss, or Protect from Magic, leaves a 0.
      return [new PendingHit(npc, target, this, { delay: LANDS_AFTER_TICKS, damage: STOMP_DAMAGE })];
    }

    handleAfterHitEffects(hit) {
      if (!this.stomp) {
        super.handleAfterHitEffects(hit);
        return;
      }
      if (hit.isAccurate() && !this.blocked) api.emitCustomEvent("combat:bleed", { target: hit.getTarget(), damage: BLEED_DAMAGE });
    }
  };
}

module.exports = {
  name: "CustodianStalkers",
  description: "Custodian stalkers stomp spores at 20% health: a magic attack that hits for 5 and makes the player bleed.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    core = api.core;
    const { CacheDefinitions } = core;
    for (const [npc, stomp, spores] of STALKERS) {
      stalkers.set(CacheDefinitions.getNpcId(npc), {
        stomp: CacheDefinitions.getSeqId(stomp),
        spores: CacheDefinitions.getSpotanimId(spores),
      });
    }
    api.registerNpcCombatMethodProvider([...stalkers.keys()], methodClass(), { singleton: false });
    api.onNpcDeath(({ npc }) => stomped.delete(npc));
  },
};
