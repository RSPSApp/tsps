const { server } = require("./Game.BotScripts");

function resolveBotNodeContext(context, botStatesByName, options = {}) {
  const {
    requiredMode = null,
    requireRegistered = true,
    requireNotBusy = true,
    requireNoTraversalTransition = true,
    requireNotInCombat = true,
  } = options;

  const player = context?.player;
  if (!player) {
    return null;
  }
  let cached = context?.__resolvedBotNodeContext;
  if (!cached || cached.player !== player) {
    const S = server();
    const username = S.client.read.name(player);
    const state = username ? botStatesByName.get(username) : null;
    cached = {
      player,
      username,
      state,
      isRegistered: S.client.read.online(player),
      isBusy: S.client.read.busy(player),
      inCombat: !!(S.client.read.target(player) || S.client.read.attacker(player)),
      hasTraversalTransition: !!state?.awaitingDitchTransition,
      nowMs: Number.isFinite(context?.nowMs) ? context.nowMs : Date.now(),
    };
    context.__resolvedBotNodeContext = cached;
  }

  if (requireRegistered && !cached.isRegistered) {
    return null;
  }
  if (!cached.username || !cached.state) {
    return null;
  }
  if (requireNotBusy && cached.isBusy) {
    return null;
  }
  if (requireNotInCombat && cached.inCombat) {
    return null;
  }
  if (requireNoTraversalTransition && cached.hasTraversalTransition) {
    return null;
  }
  if (requiredMode && cached.state.mode !== requiredMode) {
    return null;
  }

  return {
    player,
    state: cached.state,
    username: cached.username,
    nowMs: cached.nowMs,
  };
}

module.exports = {
  resolveBotNodeContext,
};
