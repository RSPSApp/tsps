// OSRS Wiki: Werewolf / Wolfbane. Cache gamevals pair each human with its werewolf form.

/**
 * Ticks from the change until the citizen stands at home again as a human. Recorded in rsprox 365 (rev 231, normal
 * world: t10605 to t11104, t12599 to t13098, t13971 to t14470), 1850 (rev 227, Leagues V: t4856 to t5355) and 91
 * (rev 227, Leagues V: t514 to t1013). Hits in between don't restart it, and the werewolf lets go of its target.
 */
const WEREWOLF_TICKS = 499;

let core;
const forms = new Map();
let transformAnimation;

function loadForms() {
  forms.clear();
  const cache = core.CacheDefinitions;
  for (const [sex, count] of [["man", 8], ["woman", 12]]) {
    for (let i = 1; i <= count; i++) {
      const human = cache.getNpcId(`canafis_${sex}${i}`);
      const wolf = cache.getNpcId(`canafis_werewolf_${sex}${i}`);
      if (human == null || wolf == null) throw new Error("Canifis citizen forms missing from cache");
      forms.set(human, wolf);
    }
  }
  transformAnimation = cache.getSeqId("werewolf_update_transform_werewolf");
  if (transformAnimation == null) throw new Error("Canifis transformation animation missing from cache");
}

function attacked({ attacker, target }) {
  if (!attacker?.isPlayer?.() || !target?.isNpc?.() || target.getHitpoints() <= 0) return;
  const wolf = forms.get(target.getId());
  if (wolf == null) return;
  const weapon = attacker.getEquipment().getItems()[core.Equipment.WEAPON_SLOT].getId();
  if (weapon === core.ItemIdentifiers.WOLFBANE || weapon === core.ItemIdentifiers.WOLFBANE_2) return;
  const missingHealth = target.getMaxHitpoints() - target.getHitpoints();
  target.setNpcTransformationId(wolf);
  target.setHitpoints(Math.max(1, target.getMaxHitpoints() - missingHealth));
  target.performAnimation(new core.Animation(transformAnimation));
  core.CombatFactory.clearHitRollCache(target);
  core.TaskManager.submit(new core.CountdownTask(target, WEREWOLF_TICKS, () => turnBack(target)));
}

/** The werewolf goes and the citizen is back at once, as after a death; a werewolf that is dying dies. */
function turnBack(npc) {
  if (!npc.isRegistered() || npc.getHitpoints() <= 0) return;
  core.World.getRemoveNPCQueue().push(npc);
  new core.NPCRespawnTask(npc, 1).execute();
}

module.exports = {
  name: "CanifisCitizens",
  description: "Turns Canifis citizens into werewolves when a player attacks them without a Wolfbane, keeping their remaining health, and back into humans after five minutes.",
  members: true,
  register(api) {
    core = api.core;
    api.onServerStartup(loadForms);
    api.onCombatHitPrepare(attacked);
  },
};
