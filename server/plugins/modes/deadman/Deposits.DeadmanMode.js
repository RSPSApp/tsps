"use strict";

/**
 * Iteration: permanent Deadman (world 345) only. Wiki: Deadman Mode#Changes (2 September 2026): "Players who have
 * recently been in combat can no longer deposit items worth 20,000 GP or more for 24 seconds, except when using a bank
 * in a safe zone." Combat is hitting or being hit; worth is high alchemy value, as for risk (coins and tokens at face value); the refusal line is ours.
 */
const Safezones = require("./Safezones.DeadmanMode");

const PROFILE = "deadman";
const CONFIG = "DeadmanMode:enabled";
const BLOCK_TICKS = 40; // 24 seconds
const VALUE = 20_000;
/** Coins and platinum tokens have no alchemy value; they are worth their face. */
const FACE_VALUE = new Map([[995, 1], [13204, 1000]]);
const REFUSAL = "You can't deposit something that valuable so soon after combat.";

module.exports = function attach(api) {
  if (api.getPluginConfig(CONFIG, false) !== true) return;
  const said = new WeakMap();
  const tooValuable = (item) => (FACE_VALUE.get(item.getId()) ?? item.getDefinition().getHighAlchValue()) * item.getAmount() >= VALUE;
  // ponytail: a stack is judged whole, however much of it is being deposited.
  api.onCanBankItem((event) => {
    const { player, item } = event;
    if (player?.getProfile?.() !== PROFILE || Safezones.zoneAt(player.getLocation())) return;
    const combat = player.getCombat();
    if (Math.min(combat.ticksSinceAttacked(), combat.ticksSinceSwing()) >= BLOCK_TICKS) return;
    if (!tooValuable(item)) return;
    event.allow = false;
    // One line a tick, so one click says it once however many slots or container items it asks about.
    const tick = api.core.World.getProcessCycle();
    if (event.quiet || said.get(player) === tick) return;
    said.set(player, tick);
    player.sendMessage(REFUSAL);
  });
};
