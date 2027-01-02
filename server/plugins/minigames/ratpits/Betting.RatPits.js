/**
 * Rat Pits betting interfaces 279 (ratcatcher_cat_betting) and 280
 * (ratcatcher_cat_betting_confirm), coin escrow and payouts.
 *
 * Evidence: cache 279/280 component names and texts; Wiki "Rat Pits" (100 minimum,
 * 20,000 maximum, matching bets); archived 2007 Knowledge Base "Rat Pits" (+/- wager,
 * confirmation screen, winner takes both wagers, draw returns both); 2007 RuneScape
 * Help guide (each plus/minus press changes the wager by 100). The exact initial
 * wager and waiting-state wording are implementation choices.
 */
const Common = require("./Common.RatPits");

let api;
let core;
let ids;
let sessionFor;
let cancelSession;
let startFight;

function other(session, player) {
  return session.players.find((candidate) => candidate !== player) ?? null;
}

function maxBetFor(player, session) {
  const coins = player.getInventory?.()?.getAmount?.(core.ItemIdentifiers.COINS) ?? 0;
  const stepped = Math.floor(Math.max(0, coins) / Common.BET_STEP) * Common.BET_STEP;
  return Math.max(Common.MIN_BET, Math.min(Common.MAX_BET, stepped));
}

function renderBetting(player, session) {
  if (!player?.isRegistered?.()) return;
  const opponent = other(session, player);
  const sender = player.getPacketSender();
  const betting = ids.betting;
  const comp = ids.bettingComponents;
  session.changing = true;
  try {
    sender.sendInterface(betting);
    sender.sendString(Common.catDisplayName(player), Common.uid(betting, comp.p1Name));
    sender.sendString(Common.catDisplayName(opponent), Common.uid(betting, comp.p2Name));
    sender.sendString(String(session.bets.get(player)), Common.uid(betting, comp.p1Bet));
    sender.sendString(String(session.bets.get(opponent)), Common.uid(betting, comp.p2Bet));
    for (const child of [comp.accept, comp.decline, comp.betDec, comp.betInc]) {
      sender.sendInterfaceFlags(Common.uid(betting, child), 1 << 1);
    }
  } finally {
    session.changing = false;
  }
  session.confirmOpen.delete(player);
}

function openBetting(session) {
  session.phase = "betting";
  for (const player of session.players) renderBetting(player, session);
}

function renderConfirm(player, session) {
  if (!player?.isRegistered?.()) return;
  const sender = player.getPacketSender();
  const confirm = ids.confirm;
  const comp = ids.confirmComponents;
  session.changing = true;
  try {
    sender.sendInterface(confirm);
    sender.sendString(`Do you really want to bet ${session.bets.get(player)}!`, Common.uid(confirm, comp.amount));
    sender.sendInterfaceFlags(Common.uid(confirm, comp.yes), 1 << 1);
    sender.sendInterfaceFlags(Common.uid(confirm, comp.no), 1 << 1);
  } finally {
    session.changing = false;
  }
  session.confirmOpen.add(player);
}

function closeBoth(session) {
  session.changing = true;
  try {
    for (const player of session.players) {
      if (player?.isRegistered?.() !== false) {
        const open = player.getInterfaceId?.();
        if (open === ids.betting || open === ids.confirm) player.getPacketSender().sendInterfaceRemoval();
      }
    }
  } finally {
    session.changing = false;
  }
}

function adjustBet(player, session, delta) {
  if (session.phase !== "betting") return false;
  if (player.getInterfaceId?.() !== ids.betting) return false;
  const current = session.bets.get(player);
  const maximum = maxBetFor(player, session);
  const next = Math.max(Common.MIN_BET, Math.min(maximum, current + delta * Common.BET_STEP));
  if (next === current) return false;
  session.bets.set(player, next);
  session.confirmed.clear();
  for (const target of session.players) renderBetting(target, session);
  return true;
}

function acceptClick(player, session) {
  if (session.phase !== "betting") return false;
  if (player.getInterfaceId?.() !== ids.betting) return false;
  if (session.confirmed.has(player)) return false;
  const opponent = other(session, player);
  const bet = session.bets.get(player);
  if (bet !== session.bets.get(opponent)) {
    player.sendMessage(Common.MESSAGES.betsMustMatch);
    return false;
  }
  if ((player.getInventory?.().getAmount?.(core.ItemIdentifiers.COINS) ?? 0) < bet) {
    player.sendMessage(Common.MESSAGES.notEnoughCoinsToBet(bet));
    return false;
  }
  renderConfirm(player, session);
  return true;
}

function declineClick(player, session) {
  if (session.phase !== "betting") return false;
  cancelSession(session, player);
  return true;
}

function confirmYes(player, session) {
  if (session.phase !== "betting") return false;
  if (player.getInterfaceId?.() !== ids.confirm) return false;
  const opponent = other(session, player);
  const bet = session.bets.get(player);
  if (bet !== session.bets.get(opponent)) {
    player.sendMessage(Common.MESSAGES.betsMustMatch);
    return false;
  }
  if ((player.getInventory?.().getAmount?.(core.ItemIdentifiers.COINS) ?? 0) < bet
      || (opponent?.getInventory?.().getAmount?.(core.ItemIdentifiers.COINS) ?? 0) < bet) {
    player.sendMessage(Common.MESSAGES.notEnoughCoinsToBet(bet));
    return false;
  }
  session.confirmOpen.delete(player);
  session.confirmed.add(player);
  // Return the confirmed player to the wager screen while waiting; when both are
  // confirmed, startFight takes over the interfaces.
  renderBetting(player, session);
  if (session.confirmed.size === session.players.length) {
    startFight(session);
  }
  return true;
}

function confirmNo(player, session) {
  if (session.phase !== "betting") return false;
  if (player.getInterfaceId?.() !== ids.confirm) return false;
  session.confirmed.delete(player);
  renderBetting(player, session);
  return true;
}

/** Called by interface:closed for the main modal; a player dismissing the screen cancels. */
function interfaceClosed({ player, interfaceId }) {
  if (interfaceId !== ids.betting && interfaceId !== ids.confirm) return;
  const session = sessionFor?.(player);
  if (!session || session.phase !== "betting" || session.changing) return;
  cancelSession(session, player);
}

function handleClick(event) {
  const { player, buttonId } = event;
  if (!player) return false;
  const group = buttonId >>> 16;
  if (group !== ids.betting && group !== ids.confirm) return false;
  const session = sessionFor?.(player);
  if (!session) {
    event.handled = true;
    return true;
  }
  event.handled = true;
  if (session.phase !== "betting") return true;
  if (group === ids.betting) {
    if (player.getInterfaceId?.() !== ids.betting) return true;
    const comp = ids.bettingComponents;
    // cacheIds exposes packed component ids ((group << 16) | child).
    if (buttonId === comp.accept) return acceptClick(player, session) !== false || true;
    if (buttonId === comp.decline) return declineClick(player, session) !== false || true;
    if (buttonId === comp.betDec) { adjustBet(player, session, -1); return true; }
    if (buttonId === comp.betInc) { adjustBet(player, session, 1); return true; }
    return true;
  }
  if (player.getInterfaceId?.() !== ids.confirm) return true;
  const comp = ids.confirmComponents;
  if (buttonId === comp.yes) { confirmYes(player, session); return true; }
  if (buttonId === comp.no) { confirmNo(player, session); return true; }
  return true;
}

/** Takes both matching wagers once. Returns false without taking anything if either cannot pay. */
function persist(player) {
  if (!player) return;
  api?.emitCustomEvent?.("persistence:save", { player, reason: "rat-pits-settlement" });
}

function escrow(session) {
  if (session.escrowed) return false;
  const coins = core.ItemIdentifiers.COINS;
  const bet = session.bets.get(session.players[0]);
  if (!Number.isInteger(bet) || bet < Common.MIN_BET || bet > Common.MAX_BET) return false;
  for (const player of session.players) {
    if (session.bets.get(player) !== bet) return false;
    if ((player.getInventory?.().getAmount?.(coins) ?? 0) < bet) return false;
  }
  const debited = [];
  for (const player of session.players) {
    const before = player.getInventory().getAmount(coins);
    player.getInventory().deleteNumber(coins, bet);
    if (player.getInventory().getAmount(coins) !== before - bet) {
      // Defensive: a partial/failed debit never leaves a one-sided stake behind.
      for (const refunded of debited) refunded.getInventory().adds(coins, bet);
      return false;
    }
    debited.push(player);
  }
  session.escrowed = true;
  session.escrow = new Map(session.players.map((player) => [player, bet]));
  for (const player of session.players) persist(player);
  return true;
}

/**
 * "persistence:window-items": a save made before the match is settled has the player's own bet, as a refund would. So does
 * a server stop's, with what doesn't fit kept for the next login; the match itself goes on if the stop is called off.
 */
function savedBet({ player, items }) {
  const amount = sessionFor?.(player)?.escrow?.get(player);
  if (amount > 0) items.push(new core.Item(core.ItemIdentifiers.COINS, amount));
}

/** The stop was called off: what was kept for the next login comes back now. Until then, or if the stop completes, it is in the save. */
function returnAfterStop(player) {
  core.TaskManager.submit(new core.CountdownTask(player, 1, () => {
    if (!player.isRegistered()) return;
    if (core.Server?.isShuttingDown()) returnAfterStop(player);
    else api.emitCustomEvent("window-items:return", { player });
  }));
}

/**
 * Coins go to the inventory as far as they fit (stack included); the rest under the player. It is kept for the next login as
 * they leave, and while the server is stopping (a death under way then ends the match): the floor is not saved.
 */
function payCoins(player, amount) {
  const total = Math.max(0, Math.trunc(Number(amount) || 0));
  if (!player || total <= 0) return 0;
  const coins = core.ItemIdentifiers.COINS;
  const inventory = player.getInventory?.();
  let fits = 0;
  if (inventory) {
    const requested = new core.Item(coins, total);
    fits = Math.max(0, Math.min(total, Number(inventory.getAddableAmount?.(requested)) || 0));
    if (fits > 0) {
      const before = inventory.getAmount(coins);
      inventory.add(new core.Item(coins, fits), true);
      fits = Math.max(0, inventory.getAmount(coins) - before);
    }
  }
  const rest = total - fits;
  const leaving = player.isLeavingWorld?.() === true;
  if (rest > 0 && (leaving || core.Server?.isShuttingDown())) {
    player.keepForNextLogin([new core.Item(coins, rest)]);
    if (!leaving) returnAfterStop(player);
  } else if (rest > 0) {
    const at = player.getLocation?.();
    if (at) core.ItemOnGroundManager.registerLocation(player, new core.Item(coins, rest), at.clone());
  }
  return fits + rest;
}

function refundStake(session, player) {
  const amount = session.escrow?.get(player);
  if (!amount) return 0;
  session.escrow.delete(player);
  // Always return the stake, even while logout/removal has already cleared
  // isRegistered(); the logout save runs after these hooks.
  if (player) payCoins(player, amount);
  return amount;
}

/** As a trade: when one of the players can't be saved, no bet changes hands and the match is a draw. */
function canSettle(session) {
  if (!session.escrowed) return true;
  const check = { players: session.players, allowed: true };
  api?.emitCustomEvent?.("persistence:can-save", check);
  return check.allowed;
}

/**
 * Settles a finished match exactly once. Winner gets both matching wagers; a draw
 * returns each player's own wager. Returns {winner, draw, payouts}.
 */
function settle(session, result) {
  if (session.settled) return session.settlement ?? null;
  session.settled = true;
  const payouts = new Map(session.players.map((player) => [player, 0]));
  if (!session.escrowed) {
    session.settlement = { winner: result?.winner ?? null, draw: result?.draw === true, payouts };
    return session.settlement;
  }
  if (result?.draw) {
    for (const player of session.players) payouts.set(player, refundStake(session, player));
  } else if (result?.winner === 0 || result?.winner === 1) {
    const winner = session.players[result.winner];
    const pot = [...session.escrow.values()].reduce((sum, amount) => sum + amount, 0);
    session.escrow.clear();
    if (winner) payCoins(winner, pot);
    payouts.set(winner, pot);
  } else {
    for (const player of session.players) payouts.set(player, refundStake(session, player));
  }
  session.settlement = { winner: result?.winner ?? null, draw: result?.draw === true, payouts };
  // Without a winner each has only their own bet back.
  if (payouts.get(session.players[result?.winner]) > 0 && !result.draw) {
    api?.emitCustomEvent?.("persistence:save", { players: session.players, reason: "rat-pits-settlement" });
  } else for (const player of session.players) persist(player);
  return session.settlement;
}

/** Refund anything still held when a session is cancelled before settlement. */
function refundAll(session) {
  if (session.settled) return session.settlement ?? null;
  session.settled = true;
  const payouts = new Map(session.players.map((player) => [player, 0]));
  if (session.escrowed) {
    for (const player of session.players) payouts.set(player, refundStake(session, player));
    session.escrow?.clear();
    for (const player of session.players) persist(player);
  }
  session.settlement = { winner: null, draw: true, reason: "cancelled", payouts };
  return session.settlement;
}

function attach(pluginApi, hooks = {}) {
  api = pluginApi;
  core = api.core;
  ids = Common.cacheIds();
  sessionFor = hooks.sessionFor;
  cancelSession = hooks.cancelSession;
  startFight = hooks.startFight;
  api.onInterfaceActionClick(handleClick);
  api.onCustomEvent("interface:closed", interfaceClosed);
  api.onCustomEvent("persistence:window-items", savedBet);
}

module.exports = {
  attach,
  openBetting,
  renderBetting,
  renderConfirm,
  closeBoth,
  adjustBet,
  acceptClick,
  declineClick,
  confirmYes,
  confirmNo,
  interfaceClosed,
  handleClick,
  escrow,
  canSettle,
  settle,
  refundAll,
  refundStake,
  maxBetFor,
  _test: { other },
};
