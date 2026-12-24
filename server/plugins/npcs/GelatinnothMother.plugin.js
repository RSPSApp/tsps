"use strict";

/**
 * The Gelatinnoth Mother: the fifth of the Culinaromancer's minions in Recipe for Disaster
 * (cache hundred_minion5_*) and her Nightmare Zone copies (nzone_hundred_minion5_*_normal/_hard).
 *
 * Wiki (Gelatinnoth Mother, Gelatinnoth Mother (Nightmare Zone), Recipe for Disaster/Defeating the
 * Culinaromancer):
 * - she cycles white, blue, orange, brown, red, green, every 18 seconds (30 ticks), and only the
 *   colour's weakness hurts her: air, water, earth or fire spells (Strike to Surge), melee or ranged;
 * - "she uses a ranged attack that rolls two hits per attack, one magic based and one ranged based",
 *   each up to 20 (normal and hard alike, "20x2 (ranged/magic)"), every 4 ticks;
 * - in the Nightmare Zone, "although she has a melee attack, she is unable to use it"; the quest
 *   pages describe only the ranged/magic attack, so no variant here melees.
 *
 * Cache: each form's name gives its element and its recolour gives the colour players see
 * (model colour 935 = HSL hue 0 sat 7, red): air 103 (grey-white), water 41932 (hue 40, blue),
 * melee 5056 (hue 4, orange), earth 6550 (hue 6 sat 3 lum 22, brown), fire unrecoloured (red),
 * ranged 18343 (hue 17, green). The attack plays horror_dagannoth_rangeattack (1343) with the
 * gelatinoth_ranged projectile (spotanim 599).
 *
 * Capture: the user's RFD-Finish (rev 243.1, 2026-12-17) records the quest's fight. Her colour first changes 30
 * ticks after she appears (spawn 1809, change 1839), then every 30, white, blue, orange, brown, red, green and
 * round again. At each change she turns to the new form and says its sound ("Krrrrrrk" as she turns blue),
 * and the player is told "The Gelatinnoth changes to blue...". Nightmare Zone forms were not recorded; they
 * say and tell the same.
 *
 * Hits that are not her weakness are zeroed as a player's hit is queued (onPlayerDealtDamage), before
 * CombatFactory.addPendingHit pays its XP, and again as any hit lands, at the "base" stage, before
 * ordinary hooks such as the Nightmare Zone's Recurrent damage read the damage. A hit queued in her
 * weakness that lands after she changes colour does nothing, but its XP was paid when it was queued.
 *
 * Not documented, so not modelled: the projectile's exact timing (the legacy magic shape here) and
 * the hard mode's early colour change after "high damage".
 */

const PHASE_TICKS = 30;
const MAX_HIT = 20;
const ANIMATION = 1343;
const PROJECTILE = { id: 599, delay: 0, speed: 20, startHeight: 43, endHeight: 31 };

/** The Wiki's cycle: colour and the weakness the cache names the form after. */
/** RFD-Finish ticks 1839-1989: what she says as she turns to each colour. */
const PHASES = [
  { colour: "white", weakness: "air", say: "Tktktktktktkt" },
  { colour: "blue", weakness: "water", say: "Krrrrrrk" },
  { colour: "orange", weakness: "melee", say: "Chkhkhkhkhk" },
  { colour: "brown", weakness: "earth", say: "Krrrrrrssssssss" },
  { colour: "red", weakness: "fire", say: "Sssssrrrkkkkkk" },
  { colour: "green", weakness: "ranged", say: "Krkrkrkrkrkrkrkr" },
];

/** Combat spell keys per element (CombatSpells), Strike to Surge. */
const ELEMENT_SPELLS = {
  air: ["WIND_STRIKE", "WIND_BOLT", "WIND_BLAST", "WIND_WAVE", "WIND_SURGE"],
  water: ["WATER_STRIKE", "WATER_BOLT", "WATER_BLAST", "WATER_WAVE", "WATER_SURGE"],
  earth: ["EARTH_STRIKE", "EARTH_BOLT", "EARTH_BLAST", "EARTH_WAVE", "EARTH_SURGE"],
  fire: ["FIRE_STRIKE", "FIRE_BOLT", "FIRE_BLAST", "FIRE_WAVE", "FIRE_SURGE"],
};

let api = null;
let MethodClass = null;
let spellElements = null;
/** Each mother's colour cycle: { task, ticks }. */
const cycles = new WeakMap();

/**
 * The three families of six forms, each in cache order (air, melee, water, fire, ranged, earth):
 * the quest's 4884-4889, Nightmare Zone normal 6373-6378 and hard 6312-6317.
 */
function families() {
  const ids = api.core.NpcIdentifiers;
  const family = (...forms) => ({ air: forms[0], melee: forms[1], water: forms[2], fire: forms[3], ranged: forms[4], earth: forms[5] });
  return [
    family(ids.GELATINNOTH_MOTHER, ids.GELATINNOTH_MOTHER_2, ids.GELATINNOTH_MOTHER_3,
      ids.GELATINNOTH_MOTHER_4, ids.GELATINNOTH_MOTHER_5, ids.GELATINNOTH_MOTHER_6),
    family(ids.GELATINNOTH_MOTHER_7, ids.GELATINNOTH_MOTHER_8, ids.GELATINNOTH_MOTHER_9,
      ids.GELATINNOTH_MOTHER_10, ids.GELATINNOTH_MOTHER_11, ids.GELATINNOTH_MOTHER_12),
    family(ids.GELATINNOTH_MOTHER_HARD_, ids.GELATINNOTH_MOTHER_HARD__2, ids.GELATINNOTH_MOTHER_HARD__3,
      ids.GELATINNOTH_MOTHER_HARD__4, ids.GELATINNOTH_MOTHER_HARD__5, ids.GELATINNOTH_MOTHER_HARD__6),
  ];
}

function allIds() {
  return families().flatMap((family) => Object.values(family));
}

/** The family an NPC was spawned as, whatever form it wears now. */
function familyOf(npc) {
  const ids = [npc?.getRealId?.(), npc?.getId?.()];
  return families().find((family) => Object.values(family).some((id) => ids.includes(id))) ?? null;
}

/** The phase the mother is showing: the form she wears now. */
function phaseOf(npc) {
  const family = familyOf(npc);
  if (!family) return -1;
  const id = npc.getId();
  return PHASES.findIndex(({ weakness }) => family[weakness] === id);
}

/** The weakness a hit would strike: melee, ranged, or the element of a Strike-to-Surge spell. */
function weaknessOf(hit) {
  const { CombatType, CombatSpells } = api.core;
  const type = hit?.getCombatType?.();
  if (type === CombatType.MELEE) return "melee";
  if (type === CombatType.RANGED) return "ranged";
  if (type !== CombatType.MAGIC) return null;
  spellElements ??= new Map(Object.entries(ELEMENT_SPELLS).flatMap(([element, keys]) =>
    keys.map((key) => [Number(CombatSpells[key]?.spellId?.()), element])));
  return spellElements.get(Number(hit.getSpell?.()?.spellId?.())) ?? null;
}

/**
 * Hits of any other style than her colour's weakness do no damage. It runs twice: as a player's hit
 * is queued (blockQueuedHit), before CombatFactory pays its XP, so a blocked hit gives none; and as
 * any hit lands, at the "base" stage, so a hit already on its way when she changes colour does
 * nothing either, and ordinary hooks such as the Nightmare Zone's Recurrent damage read the 0.
 */
function enforceWeakness({ npc, hit }) {
  const phase = phaseOf(npc);
  if (phase < 0 || !hit) return;
  startCycle(npc);
  if (weaknessOf(hit) === PHASES[phase].weakness) return;
  hit.setTotalDamage(0);
}

/** onPlayerDealtDamage: a player's hit on her, as it is queued. */
function blockQueuedHit({ target, hit }) {
  if (target?.isNpc?.()) enforceWeakness({ npc: target, hit });
}

/** Who hears of a colour change: her owner (the quest), else the player she is fighting. */
function watcherOf(npc) {
  const owner = npc.getOwner?.();
  if (owner?.isPlayer?.()) return owner;
  const target = npc.getCombat?.()?.getTarget?.();
  return target?.isPlayer?.() ? target : null;
}

function changeColour(npc) {
  const family = familyOf(npc);
  const next = PHASES[(Math.max(0, phaseOf(npc)) + 1) % PHASES.length];
  npc.setNpcTransformationId(family[next.weakness]);
  npc.forceChat?.(next.say);
  watcherOf(npc)?.sendMessage?.(`The Gelatinnoth changes to ${next.colour}...`);
}

/** Starts her 30-tick colour cycle (the quest starts it as she appears, else her first fight); it ends with her. */
function startCycle(npc) {
  if (cycles.has(npc) || !familyOf(npc)) return;
  const { Task, TaskManager } = api.core;
  const state = { ticks: 0, task: null };
  cycles.set(npc, state);
  class GelatinnothMotherCycle extends Task {
    constructor() {
      super(1, npc, false);
    }

    execute() {
      if (npc.isRegistered?.() === false || npc.getHitpoints?.() <= 0 || npc.isDyingFunction?.() === true) {
        this.stop();
        return;
      }
      state.ticks++;
      if (state.ticks < PHASE_TICKS) return;
      state.ticks = 0;
      changeColour(npc);
    }
  }
  state.task = new GelatinnothMotherCycle();
  TaskManager.submit(state.task);
}

function method() {
  if (MethodClass) return MethodClass;
  const { Animation, CombatFactory, CombatMethod, CombatType, PendingHit, Projectile } = api.core;
  MethodClass = class GelatinnothMotherCombat extends CombatMethod {
    constructor() {
      super();
      this.style = CombatType.RANGED;
    }

    type() {
      return this.style;
    }

    attackDistance(npc) {
      return npc?.getCurrentDefinition?.()?.getAttackRange?.(6) ?? 6;
    }

    start(npc, target) {
      startCycle(npc);
      npc.performAnimation(new Animation(ANIMATION));
      Projectile.createProjectile(npc, target, PROJECTILE.id, PROJECTILE.delay, PROJECTILE.speed,
        PROJECTILE.startHeight, PROJECTILE.endHeight).sendProjectile();
    }

    /** One ranged and one magic hit, both landing with the shot. */
    hits(npc, target) {
      const delay = Projectile.arrivalTicks(npc, target, Projectile.LEGACY_MAGIC_END_BASE);
      // A PendingHit takes its style from type() as it is built.
      const hits = [CombatType.RANGED, CombatType.MAGIC].map((style) => {
        this.style = style;
        const hit = new PendingHit(npc, target, this, delay);
        CombatFactory.applyStyleDamage(hit, MAX_HIT);
        return hit;
      });
      this.style = CombatType.RANGED;
      return hits;
    }
  };
  return MethodClass;
}

module.exports = {
  name: "GelatinnothMother",
  description: "The Gelatinnoth Mother (Recipe for Disaster, Nightmare Zone): her 18-second colour cycle, damage only from the colour's weakness, and her paired ranged and magic attack.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    pluginApi.registerNpcCombatMethodProvider(allIds(), method(), { singleton: false });
    pluginApi.onPlayerDealtDamage(blockQueuedHit);
    pluginApi.onNpcHitModify(enforceWeakness, { stage: "base" });
    // Recipe for Disaster's Culinaromancer starts her cycle as he summons her (RFD-Finish: spawn 1809, first change 1839).
    pluginApi.onCustomEvent("gelatinnoth-mother:start-cycle", ({ npc }) => { if (npc) startCycle(npc); });
  },
  startCycle,
  _test: { PHASES, families, phaseOf, weaknessOf, enforceWeakness, blockQueuedHit, changeColour, startCycle, cycles, method },
};
