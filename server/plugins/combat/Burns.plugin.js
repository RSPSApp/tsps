// Shared player-inflicted burns (Wiki: Burn). Boss mechanics described as "burns" are separate.
const INTERVAL = 4;
const MAX_STACKS = 5;
const BURN_HITSPLAT = 74;
const STRONG_IMMUNE = new Set(["tzkal-zuk", "slug prince", "gemstone crab", "mad angel", "eclipse moon", "blue moon", "blood moon"]);
const activeBurns = new WeakMap();
let core;
let pluginApi;
let burnMethod;

/** The monsters no one else answers for. */
function burnImmune(query) {
  const npc = query.target;
  const name = String(npc.getCurrentDefinition().getName()).toLowerCase();
  if (STRONG_IMMUNE.has(name)) query.immune = true;
  else if (query.severity === "normal" && (name === "cerberus" || npc.getId() === core.NpcIdentifiers.ALCHEMICAL_HYDRA_6)) query.immune = true; // Red Alchemical Hydra.
}

/**
 * "combat:burn-immune" { target, severity, immune }: whether a burn takes no hold of this NPC. Asked here, and by anything
 * that burns on its own (the Demonic Pacts' fire spells); answered above and by the monster's own plugin (the Moons, sea creatures).
 */
function immune(target, severity) {
  if (!target.isNpc() || severity === "incendiary") return false;
  const query = { target: target.getAsNpc(), severity, immune: false };
  pluginApi.emitCustomEvent("combat:burn-immune", query);
  return query.immune === true;
}

function clear(target) {
  const state = activeBurns.get(target);
  activeBurns.delete(target);
  state?.task.stop();
}

function dead(target) {
  return target.getHitpoints() <= 0 || target.isDyingReturn?.() === true || target.isDyingFunction?.() === true;
}

/** `attacker` is who gets the credit; a burn from the surroundings (the scalding seas) has none. */
function applyBurn(event) {
  const { attacker, target, severity = "normal", damage = 10 } = event;
  if (!target || !target.isRegistered() || dead(target) || immune(target, severity)) return;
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
          const hit = credit && new core.PendingHit(credit, target, burnMethod, {
            damage: state.stacks.length, delay: 0, rollAccuracy: false, experience: false,
            statusDamage: true, handleAfterHitEffects: false,
          });
          // Keep NPC style reductions, without treating the burn as a fresh attack (Smite,
          // poison, recoil, retaliation, skulling, ammunition and XP must not trigger again).
          const resolved = hit && target.isNpc() ? target.manipulateHit(hit) : hit;
          for (const damage of resolved ? resolved.getHits() : [new core.HitDamage(state.stacks.length, core.HitMask.RED)]) {
            if (damage.getDamage() <= 0) continue;
            damage.setSplatTypes(BURN_HITSPLAT, BURN_HITSPLAT);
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
  clear(target);
}

function playerDefeated({ victim }) {
  clear(victim);
}

function playerLogout({ player }) {
  clear(player);
}

function npcDeath({ npc }) {
  clear(npc);
}

function poolRestored({ player, tier }) {
  if (tier >= 4) clear(player);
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
  description: "Player-inflicted burns on monsters: a 4-tick damage hitsplat that stacks up to five times, with boss immunities.",
  members: true,
  register(api) {
    initializeBurnTracker(api);
    api.onCustomEvent("combat:burn-immune", burnImmune);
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
