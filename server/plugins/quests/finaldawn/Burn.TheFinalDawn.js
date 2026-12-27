"use strict";

/**
 * The Final Dawn's "weak burn" (Wiki: both Ennius Tullus and Augur Metzli "inflict a weak burn"), shared by
 * Ennius.TheFinalDawn.js and Metzli.TheFinalDawn.js as RSProx recording 3128 (rev 232) sends it. It is not the
 * player-inflicted burn of plugins/combat/Burns.plugin.js: that one starts 4 ticks late, caps at 5 stacks and
 * sends no varbits.
 *
 * Captured:
 * - "<col=ff8e32>You have been set alight!", player_own_burn_damage_total (10964) 0 -> 10,
 *   player_own_burn_damage_hitsplat_size (10965) 0 -> 1 and a burn hitsplat (74) of 1, all on the tick it
 *   is set (Metzli 4103; Ennius 2637). Then 1 every 4 ticks as 10964 counts down to 0, a hit with every count,
 *   0 too: eleven in all (2637-2678). 10965 goes back to 0 a tick after the last.
 * - Set alight while burning (Metzli 4141-4144): no message and no splat then; 10964 goes up by 10 (1 -> 11) and
 *   10965 to 2. The next pulse is one splat of 2 (11 -> 9), and 10965 is back to 1 a tick after the older
 *   burn's last count. Here each burn is a stack, and a pulse deals one a stack.
 * - A death clears both varbits (rsprox 1002565, 1002569). Here the pulse ends a burn on a player at 0
 *   hitpoints, which their death animation always spans, and a dying player is not set alight.
 *
 * Wiki (Burn): "Up to 5 separate instances [...] After 5 burn stacks, any further burn instances will be
 * discarded", and "Burn damage can be cleared through use of an Ornate rejuvenation pool, or by entering or
 * leaving a player-owned house". So a 6th stack is dropped, and the clearers that end a player's burn in
 * plugins/combat/Burns.plugin.js end this one too: "combat:clear-burn" (the house, the combat rings, the
 * Escape Crystal) and "rejuvenation-pool:restored" at tier 4 or more (the ornate pool). No recording has
 * a quest burn meet any of them, or reach 3 stacks.
 *
 * Ours (estimate): Ennius's own stacking is not recorded: every burn of his in 3128 ran out before the
 * next; it follows Metzli's.
 */

const VARBIT_TOTAL = 10964; // player_own_burn_damage_total
const VARBIT_SPLAT = 10965; // player_own_burn_damage_hitsplat_size
const SPLAT = 74;
const EVERY = 4;
const COUNT = 10; // a burn's 10964 starts here, and a hit goes with every count, 0 too
const MAX_STACKS = 5; // Wiki (Burn)
const POOL_CLEARS_FROM_TIER = 4; // the ornate pool, as Burns.plugin.js reads it
const SET_ALIGHT = "<col=ff8e32>You have been set alight!";

const burns = new WeakMap(); // player -> { stacks: counts left, task }
let core = null;
let listening = false;

/** Takes the plugin API; both fights call it, and the clearers are registered once. */
function attach(api) {
  core = api.core;
  if (listening) return;
  listening = true;
  api.onCustomEvent("combat:clear-burn", ({ target }) => clear(target));
  api.onCustomEvent("rejuvenation-pool:restored", ({ player, tier }) => {
    if (tier >= POOL_CLEARS_FROM_TIER) clear(player);
  });
}

/** Ends a running burn on `player` (a clearer above): both varbits go to 0. */
function clear(player) {
  const burn = player && burns.get(player);
  if (burn?.task) end(player, burn, burn.task);
}

const total = (burn) => burn.stacks.reduce((sum, left) => sum + left, 0);
const dying = (player) => player.getHitpoints() <= 0 || player.isDyingFunction?.() === true;

/** Whether `player` is burning: a later burn stacks rather than starting a new one. */
function burning(player) {
  const burn = burns.get(player);
  return Boolean(burn?.task && burn.stacks.length);
}

/** Sets `player` alight from `source` (credited with the damage); stacks on a burn already running. */
function setAlight(source, player) {
  if (!player?.isRegistered?.() || dying(player)) return;
  const sender = player.getPacketSender();
  let burn = burns.get(player);
  if (burning(player)) {
    if (burn.stacks.length >= MAX_STACKS) return; // "any further burn instances will be discarded"
    burn.stacks.push(COUNT);
    sender.sendVarbit(VARBIT_TOTAL, total(burn));
    sender.sendVarbit(VARBIT_SPLAT, burn.stacks.length);
    return;
  }
  if (!burn) {
    burn = { stacks: [], task: null };
    burns.set(player, burn);
  }
  player.sendMessage(SET_ALIGHT);
  burn.stacks = [COUNT];
  sender.sendVarbit(VARBIT_TOTAL, total(burn));
  sender.sendVarbit(VARBIT_SPLAT, 1);
  hit(source, player, 1);
  burn.task = new (class extends core.Task {
    constructor() {
      super(EVERY, player, false);
    }

    execute() {
      if (!player.isRegistered?.() || dying(player) || !burn.stacks.length) {
        end(player, burn, this);
        return;
      }
      const damage = burn.stacks.length;
      burn.stacks = burn.stacks.map((left) => left - 1);
      sender.sendVarbit(VARBIT_TOTAL, total(burn));
      hit(source, player, damage);
      const before = burn.stacks.length;
      burn.stacks = burn.stacks.filter((left) => left > 0);
      if (burn.stacks.length === before) return;
      if (!burn.stacks.length) {
        burn.task = null;
        this.stop();
      }
      // The splat size follows a tick after a burn runs out (3128 4143 -> 4144; 2678 -> 2679).
      core.TaskManager.submit(new (class extends core.Task {
        constructor() {
          super(1, player, false);
        }

        execute() {
          this.stop();
          sender.sendVarbit(VARBIT_SPLAT, burn.task ? burn.stacks.length : 0);
        }
      })());
    }
  })();
  core.TaskManager.submit(burn.task);
}

/** A burn cut short (death, logout): both varbits go to 0, as live sends on a death. */
function end(player, burn, task) {
  burn.stacks = [];
  burn.task = null;
  task.stop();
  const sender = player.getPacketSender();
  sender.sendVarbit(VARBIT_TOTAL, 0);
  sender.sendVarbit(VARBIT_SPLAT, 0);
}

function hit(source, player, amount) {
  const damage = new core.HitDamage(amount, core.HitMask.RED).markMonsterHit().markStatusDamage();
  damage.setSplatTypes(SPLAT, SPLAT);
  player.getCombat().getHitQueue().addPendingDamage([damage]);
  player.getCombat().addDamage?.(source, amount);
}

module.exports = { attach, setAlight, burning, clear, burns, MAX_STACKS, SET_ALIGHT, VARBIT_TOTAL, VARBIT_SPLAT, SPLAT };
