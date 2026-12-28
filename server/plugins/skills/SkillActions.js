/** Holds a skill's existing session through a level-up dialogue, without restarting its work. */
function pauseForLevelUp(event, sessions, stop, onResume) {
  const { player } = event;
  const session = sessions.get(player);
  if (!session) return;
  if (!event.pause) return stop(player);
  session.levelUpPaused = true;
  event.pause(session, () => {
    if (sessions.get(player) !== session) return;
    session.levelUpPaused = false;
    onResume?.(session);
  }, () => {
    if (sessions.get(player) === session) stop(player);
  });
}

/**
 * A gathering session skips this tick, keeping its state, while a level-up dialogue holds it
 * (pauseForLevelUp) or a busy main modal is open (the diary journal, the CA overview).
 */
function isPaused(session, player) {
  return session.levelUpPaused === true || player?.inBusyModal?.() === true;
}

/**
 * What a gathering session does this tick around a busy modal: "paused" while one is open (or a
 * level-up holds it), "restart" on the first tick after it closed, and "run" otherwise. Live
 * starts the action over after the close, without a re-click: its start message and animation,
 * then a full interval to the first roll (rsprox 227/00555 t24917-24920, karambwan:
 * "You lower the Karambwan vessel." on the busy-0 tick; 227/00562 t176-182, mining: a fresh
 * swing two ticks after the close). docs/busy-modals.md.
 */
function modalPause(session, player) {
  if (isPaused(session, player)) {
    if (player?.inBusyModal?.() === true) session.modalPaused = true;
    return "paused";
  }
  if (session.modalPaused) {
    session.modalPaused = false;
    return "restart";
  }
  return "run";
}

function tickRateConfig(actions) {
  return {
    type: "number", label: "Action speed", default: 1, min: 0.1,
    help: `Speed multiplier for ${actions}. 1 is normal. 2 halves the wait, rounded to the nearest whole tick (minimum 1).`,
  };
}

// Use the skill's key even when another plugin (a minigame, for example) schedules the action.
const rates = {
  Mining: api => api.getPluginConfig?.("Mining:tickRateMultiplier", 1),
  Woodcutting: api => api.getPluginConfig?.("Woodcutting:tickRateMultiplier", 1),
  Fishing: api => api.getPluginConfig?.("Fishing:tickRateMultiplier", 1),
  Hunter: api => api.getPluginConfig?.("Hunter:tickRateMultiplier", 1),
  Farming: api => api.getPluginConfig?.("Farming:tickRateMultiplier", 1),
  Sailing: api => api.getPluginConfig?.("Sailing:tickRateMultiplier", 1),
  Cooking: api => api.getPluginConfig?.("Cooking:tickRateMultiplier", 1),
  Crafting: api => api.getPluginConfig?.("Crafting:tickRateMultiplier", 1),
  Firemaking: api => api.getPluginConfig?.("Firemaking:tickRateMultiplier", 1),
  Fletching: api => api.getPluginConfig?.("Fletching:tickRateMultiplier", 1),
  Herblore: api => api.getPluginConfig?.("Herblore:tickRateMultiplier", 1),
  Prayer: api => api.getPluginConfig?.("Prayer:tickRateMultiplier", 1),
  Smithing: api => api.getPluginConfig?.("Smithing:tickRateMultiplier", 1),
  Thieving: api => api.getPluginConfig?.("Thieving:tickRateMultiplier", 1),
};

function scaledTicks(api, name, ticks) {
  const value = api && rates[name]?.(api);
  const rate = typeof value === "string" ? Number(value) : value;
  return Math.max(1, Number.isFinite(rate) && rate >= 0.1 ? Math.round(ticks / rate) : ticks);
}

/**
 * Ticks to a skill's next repeated action (a roll, a made item, an offering, a cast):
 * `ticks` unless content lowers it ("skills:action-interval" { player, skill, kind, ticks },
 * a league relic's 2-tick pace). `emitter` is the plugin api (or anything with emitCustomEvent);
 * `kind` names the loop. `saving` is a tool's ticks off the pace (a fletching knife's one), taken
 * after content's answer. Apply the world speed last, with a minimum of one tick.
 */
function actionInterval(emitter, player, skill, kind, ticks, saving = 0) {
  const request = { player, skill, kind, ticks };
  emitter?.emitCustomEvent("skills:action-interval", request);
  return scheduledTicks(emitter, player, skill, (request.ticks | 0) - saving);
}

// Observers need the final wait after all interval modifiers have run.
function scheduledTicks(api, player, skill, ticks) {
  const wait = scaledTicks(api, skill?.getName?.(), ticks);
  api?.emitCustomEvent("skills:action-scheduled", { player, skill, ticks: wait });
  return wait;
}

/**
 * An action that delays the shared skilling timer (Wiki Tick_manipulation, "The skilling timer": a knife on teak or
 * mahogany logs, 3 ticks): asks each gathering skill ("skills:delay" { player, ticks }) to set it to `ticks` from now.
 * Starting it clears the timer a different action left running; one the delay set itself is not extended (the Wiki:
 * set to three "if it is not already positive"). A gathering action started meanwhile rolls when it runs out.
 */
function delaySkilling(emitter, player, ticks) {
  emitter?.emitCustomEvent("skills:delay", { player, ticks });
}

/** Cache facts shared by catalogue providers and the output substitution path. */
function recipeItemFacts(api, itemId) {
  if (!Number.isSafeInteger(itemId) || itemId <= 0) return null;
  const item = api.core.ItemDefinition.forId(itemId);
  if (item.getId() !== itemId) return null;
  const cached = api.core.CacheDefinitions.getItem(itemId);
  if (!cached?.name || cached.name === "null" || cached.placeholderTemplate >= 0) return null;
  return {
    members: cached.isMembers === true,
    form: item.isNoted() ? "note" : item.isStackable() ? "stack" : "single",
    tradeable: cached.isTradable === true,
  };
}

/** Resolves a recipe's item before capacity checks or granting its output. */
function recipeOutput(api, player, recipeKey, itemId, amount, bonus = false) {
  const request = { player, recipeKey, itemId, amount, bonus };
  api?.emitCustomEvent?.("skilling:recipe-output", request);
  if (request.itemId === itemId) return itemId;
  const original = recipeItemFacts(api, itemId);
  const output = recipeItemFacts(api, request.itemId);
  if (!original || !output || original.form !== output.form ||
      (output.members && !api.core.WorldDefinition.isMembersWorld())) return itemId;
  const tutorial = { player, active: false };
  api.emitCustomEvent("tutorial:is-active", tutorial);
  return tutorial.active ? itemId : request.itemId;
}

/** Reports a changed output only once it has been granted. */
function recipeGranted(api, player, recipeKey, originalItemId, itemId, amount, bonus = false) {
  if (itemId !== originalItemId && amount > 0) {
    api.emitCustomEvent("skilling:recipe-granted", { player, recipeKey, originalItemId, itemId, amount, bonus });
  }
}

/** Gives only the portion of the bonus that fits after the native output. */
function giveRecipeBonus(api, player, recipeKey, itemId, amount) {
  if (amount <= 0) return 0;
  const bonus = recipeOutput(api, player, recipeKey, itemId, amount, true);
  if (bonus === itemId) return 0;
  const inventory = player.getInventory();
  const item = new api.core.Item(bonus, amount);
  const granted = Math.min(amount, inventory.getAddableAmount(item));
  if (granted <= 0) return 0;
  item.setAmount(granted);
  inventory.addItem(item);
  recipeGranted(api, player, recipeKey, itemId, bonus, granted, true);
  api.emitCustomEvent("items:obtained", { player, itemId: bonus, amount: granted, source: "skilling-recipe-bonus" });
  return granted;
}

/** Experience for a completed action, before the skill manager applies world rates. */
function actionExperience(api, player, skill, itemId, xp) {
  const request = { player, skill, itemId, xp, multiplier: 1 };
  api?.emitCustomEvent?.("skills:action-experience", request);
  return Number.isFinite(request.multiplier) && request.multiplier >= 0 ? xp * request.multiplier : xp;
}

/** Rolls for one extra backpack item after the normal output has been awarded. */
function giveBonusItem(api, player, skill, itemId) {
  const request = { player, skill, itemId, chance: 0 };
  api?.emitCustomEvent?.("skills:bonus-item", request);
  if (!Number.isFinite(request.chance) || request.chance <= 0) return false;
  const inventory = player.getInventory();
  const item = new api.core.Item(itemId, 1);
  if (inventory.getAddableAmount(item) < 1 || Math.random() >= request.chance) return false;
  inventory.addItem(item);
  return true;
}

module.exports = { tickRateConfig, scaledTicks, scheduledTicks, pauseForLevelUp, modalPause, actionInterval, delaySkilling, actionExperience, giveBonusItem, recipeItemFacts, recipeOutput, recipeGranted, giveRecipeBonus };
