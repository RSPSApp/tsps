// Shared player-inflicted burns (Wiki: Burn). Boss mechanics described as "burns" are separate.
// An incendiary cannonball's burn (Wiki: Cannonball, Incendiary) has no stacks: `damage` is what each of six hits
// deals over 30 ticks, and another one starts the six again at the higher damage of the two.
const INTERVAL = 4;
const MAX_STACKS = 5;
const BURN_HITSPLAT = 74;
const STRONG_IMMUNE = new Set(["tzkal-zuk", "slug prince", "gemstone crab", "mad angel", "eclipse moon", "blue moon", "blood moon"]);
const INCENDIARY_INTERVAL = 5;
const INCENDIARY_HITS = 6;
const activeBurns = new WeakMap();
/** target -> its incendiary burn: `{ damage, left, attacker, task }`. */
const incendiaryBurns = new WeakMap();
let core;
let pluginApi;
let burnMethod;

function immune(target, severity) {
  if (!target.isNpc() || severity === "incendiary") return false;
  const npc = target.getAsNpc();
  const name = String(npc.getCurrentDefinition().getName()).toLowerCase();
  if (STRONG_IMMUNE.has(name)) return true;
  if (severity === "normal" && (name === "cerberus" || npc.getId() === core.NpcIdentifiers.ALCHEMICAL_HYDRA_6)) return true; // Red Alchemical Hydra.
  const query = { target: npc, severity, immune: false };
  pluginApi.emitCustomEvent("combat:burn-immune", query);
  return query.immune === true;
}

function clear(target) {
  const state = activeBurns.get(target);
  activeBurns.delete(target);
  state?.task.stop();
}

function clearIncendiary(target) {
  const burn = incendiaryBurns.get(target);
  incendiaryBurns.delete(target);
  burn?.task.stop();
}

function clearAll(target) {
  clear(target);
  clearIncendiary(target);
}

function dead(target) {
  return target.getHitpoints() <= 0 || target.isDyingReturn?.() === true || target.isDyingFunction?.() === true;
}

/** The hitsplats of a burn of `amount` credited to `credit` (none for the surroundings'). */
function burnHits(target, amount, credit) {
  const hit = credit && new core.PendingHit(credit, target, burnMethod, {
    damage: amount, delay: 0, rollAccuracy: false, experience: false,
    statusDamage: true, handleAfterHitEffects: false,
  });
  // Keep NPC style reductions, without treating the burn as a fresh attack (Smite,
  // poison, recoil, retaliation, skulling, ammunition and XP must not trigger again).
  const resolved = hit && target.isNpc() ? target.manipulateHit(hit) : hit;
  const hits = (resolved ? resolved.getHits() : [new core.HitDamage(amount, core.HitMask.RED)]).filter((damage) => damage.getDamage() > 0);
  for (const damage of hits) damage.markStatusDamage().setSplatTypes(BURN_HITSPLAT, BURN_HITSPLAT);
  return hits;
}

/**
 * Sets `target` alight for `damage` a hit. The burn is whoever's is the higher; a weaker one only starts the six hits
 * again. When whoever's it is has left the game, it's the one's who keeps it going.
 */
function ignite(event) {
  const { attacker, target } = event;
  const damage = Math.floor(event.damage);
  if (!(damage >= 1)) return;
  let burn = incendiaryBurns.get(target);
  if (!burn) {
    burn = { damage: 0, left: 0, attacker, task: null };
    incendiaryBurns.set(target, burn);
    burn.task = new (class extends core.Task {
      constructor() {
        super(INCENDIARY_INTERVAL);
      }

      execute() {
        if (!target.isRegistered() || dead(target)) {
          clearIncendiary(target);
          return;
        }
        for (const hit of burnHits(target, burn.damage, burn.attacker)) {
          if (burn.attacker) {
            pluginApi.emitCustomEvent("combat:burn-hit", { attacker: burn.attacker, target, hit });
            target.getCombat().addDamage(burn.attacker, hit.getDamage());
          }
          target.getCombat().getHitQueue().addPendingDamage([hit]);
        }
        burn.left -= 1;
        if (burn.left <= 0) clearIncendiary(target);
      }
    })();
    core.TaskManager.submit(burn.task);
  }
  if (damage > burn.damage || !burn.attacker?.isRegistered()) Object.assign(burn, { damage: Math.max(damage, burn.damage), attacker });
  burn.left = INCENDIARY_HITS;
  event.applied = true;
}

/** `attacker` is who gets the credit; a burn from the surroundings (the scalding seas) has none. */
function applyBurn(event) {
  const { attacker, target, severity = "normal", damage = 10 } = event;
  if (!target || !target.isRegistered() || dead(target) || immune(target, severity)) return;
  if (severity === "incendiary") {
    ignite(event);
    return;
  }
  const now = core.World.getProcessCycle();
  let state = activeBurns.get(target);
  if (state) {
    state.stacks = state.stacks.filter((stack) => stack.expiresAt >= now);
    if (!state.stacks.length) {
      clear(target);
      state = null;
    }
  }
  if (!state) {
    state = { stacks: [], nextDamageCycle: now + INTERVAL, task: null };
    activeBurns.set(target, state);
    state.task = new (class extends core.Task {
      constructor() {
        super(INTERVAL);
      }

      execute() {
        if (activeBurns.get(target) !== state) {
          this.stop();
          return;
        }
        if (!target.isRegistered() || dead(target)) {
          clear(target);
          this.stop();
          return;
        }
        const cycle = core.World.getProcessCycle();
        state.stacks = state.stacks.filter((stack) => stack.expiresAt >= cycle);
        if (state.stacks.length) {
          const credit = state.stacks.find((stack) => stack.attacker)?.attacker;
          for (const damage of burnHits(target, state.stacks.length, credit)) {
            let credited = 0;
            for (const stack of state.stacks) {
              if (credited++ >= damage.getDamage()) break;
              if (stack.attacker) target.getCombat().addDamage(stack.attacker, 1);
            }
            target.getCombat().getHitQueue().addPendingDamage([damage]);
          }
        }
        state.nextDamageCycle = cycle + INTERVAL;
        state.stacks = state.stacks.filter((stack) => stack.expiresAt > cycle);
        if (!state.stacks.length) clear(target);
      }
    })();
    core.TaskManager.submit(state.task);
  }
  if (state.stacks.length >= MAX_STACKS) return;
  state.stacks.push({ attacker, expiresAt: now + Math.max(1, Math.floor(damage)) * INTERVAL });
  event.applied = true;
}

function remainingBurn(event) {
  const state = activeBurns.get(event.target);
  // Expired entries can remain until the next pulse. Observe native inclusive
  // expiry without mutating its stack array, task or remaining-damage clock.
  const now = core.World.getProcessCycle();
  event.stacks = state ? state.stacks.filter(stack => stack.expiresAt >= now).length : 0;
  event.remaining = state ? state.stacks.reduce((total, stack) =>
    total + Math.max(0, Math.floor((stack.expiresAt - state.nextDamageCycle) / INTERVAL) + 1), 0) : 0;
}

function consumeBurn(event) {
  remainingBurn(event);
  clear(event.target);
}

function clearEvent({ target }) {
  clearAll(target);
}

function playerDefeated({ victim }) {
  clearAll(victim);
}

function playerLogout({ player }) {
  clearAll(player);
}

function npcDeath({ npc }) {
  clearAll(npc);
}

function poolRestored({ player, tier }) {
  if (tier >= 4) clearAll(player);
}

function initializeBurnTracker(api) {
  core = api.core;
  pluginApi = api;
  burnMethod = new (class BurnCombatMethod extends core.CombatMethod {
    type() { return core.CombatType.RANGED; }
    hits() { return []; }
  })();
}

module.exports = {
  name: "Burns",
  description: "Player-inflicted burns on monsters: a 4-tick damage hitsplat that stacks up to five times, with boss immunities, and the incendiary cannonball's, which doesn't stack.",
  members: true,
  register(api) {
    initializeBurnTracker(api);
    api.onCustomEvent("combat:burn", applyBurn);
    api.onCustomEvent("combat:burn-remaining", remainingBurn);
    api.onCustomEvent("combat:consume-burn", consumeBurn);
    api.onCustomEvent("combat:clear-burn", clearEvent);
    api.onCustomEvent("rejuvenation-pool:restored", poolRestored);
    api.onPlayerDefeated(playerDefeated);
    api.onPlayerLogout(playerLogout);
    api.onNpcDeath(npcDeath);
  },
};
