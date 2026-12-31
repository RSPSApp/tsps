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

function stake(player) {
  const bag = player.getInventory();
  const coins = core.ItemIdentifiers.COINS;
  const slot = bag.getSlotForItemId(coins);
  if (!bag.isSlotOccupied(slot)) return null;
  const item = bag.get(slot);
  const amount = item.getAmount();
  if (!Number.isSafeInteger(amount) || amount > 0x7fffffff || amount < Common.MIN_BET ||
      bag.getAmount(coins) !== amount) return null;
  return { slot, item, amount };
}

function current(session) {
  return session.players.every(player => {
    const sender = player.getPacketSender();
    const held = session.stakes.get(player);
    const now = stake(player);
    const group = session.confirmOpen.has(player) ? ids.confirm : ids.betting;
    return session.checks.get(player)() && held && now && now.slot === held.slot && now.item === held.item &&
      now.amount === held.amount && !sender.getSubInterfaceAt(Common.CHAT) && player.getInterfaceId() === group &&
      sender.getSubInterfaceAt(Common.MAIN) === session.mounts.get(player) &&
      Common.followerCat(player)?.npc === session.cats.get(player)?.npc;
  });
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
    session.mounts.set(player, sender.getSubInterfaceAt(Common.MAIN));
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
  session.mounts = new Map();
  session.stakes = new Map(session.players.map(player => [player, stake(player)]));
  session.checks = new Map(session.players.map(player => [player, Common.checkpoint(player)]));
  session.phase = "betting";
  // The wager takes the place of equipment stats or All Settings, which would leave the player busy after it.
  for (const player of session.players) player.getPacketSender().setBusyModal(false);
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
    session.mounts.set(player, sender.getSubInterfaceAt(Common.MAIN));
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
      const mount = session.mounts.get(player);
      const sender = player.getPacketSender();
      if (mount && !sender.closeSubInterfaceMount(mount)) {
        // Something else took the window without replacing its id, which would refuse every later challenge.
        if (player.getInterfaceId() === mount.groupId &&
            sender.getSubInterfaceAt(Common.MAIN)?.groupId !== mount.groupId) player.setInterfaceId(-1);
        continue;
      }
      const open = player.getInterfaceId();
      if (open === ids.betting || open === ids.confirm) player.setInterfaceId(-1);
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
  if (!Number.isInteger(buttonId) || (event.action != null && event.action !== 1) || (event.groupId != null && event.groupId !== group) ||
      (event.childId != null && event.childId !== (buttonId & 0xffff) && (event.clickedMount !== undefined || event.childId !== buttonId)) ||
      (event.slot !== undefined && event.slot !== -1) || (event.opId != null && event.opId !== 1) ||
      (event.clickedMount !== undefined && event.clickedMount !== (session.mounts.get(player) ?? null))) return true;
  if (!current(session)) {
    cancelSession(session);
    return true;
  }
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
  if (session.escrowed || session.settled || session.phase !== "betting" || !current(session)) return false;
  const coins = core.ItemIdentifiers.COINS;
  const bet = session.bets.get(session.players[0]);
  if (!Number.isInteger(bet) || bet % Common.BET_STEP !== 0 || bet < Common.MIN_BET || bet > Common.MAX_BET) return false;
  for (const player of session.players) {
    if (session.bets.get(player) !== bet) return false;
    if ((player.getInventory?.().getAmount?.(coins) ?? 0) < bet) return false;
  }
  // Commit both changes before either refresh can run observers.
  for (const player of session.players) {
    const { slot, amount } = session.stakes.get(player);
    player.getInventory().set(slot, amount === bet ? new core.Item(-1, 0) : new core.Item(coins, amount - bet));
  }
  session.escrowed = true;
  session.stakes.clear();
  session.escrow = new Map(session.players.map((player) => [player, bet]));
  for (const player of session.players) {
    player.getInventory().refreshItems();
    persist(player);
  }
  return true;
}

/** "persistence:window-items": a save made before the match is settled has the player's own bet, as a refund would. */
function savedBet({ player, items }) {
  const amount = sessionFor?.(player)?.escrow?.get(player);
  if (amount > 0) items.push(new core.Item(core.ItemIdentifiers.COINS, amount));
}

/** A stop that is called off: what waited for the next login comes back on the first tick after it. */
function returnIfCalledOff(player) {
  const task = new core.Task(1, {}, false);
  task.execute = () => {
    task.stop();
    // A death under way returns it as it ends.
    if (player.isRegistered() && !player.isFinishingDeath()) api.emitCustomEvent("window-items:return", { player });
  };
  core.TaskManager.submit(task);
}

/**
 * Coins go to the inventory as far as they fit (stack included); the rest under the player, or kept for the next login as
 * they leave or the server stops (the floor is not saved).
 */
function payCoins(player, amount, stopping = false) {
  if (!Number.isSafeInteger(amount) || amount > 2 * Common.MAX_BET) return 0;
  const total = amount;
  if (!player || total <= 0) return 0;
  const coins = core.ItemIdentifiers.COINS;
  const inventory = player.getInventory?.();
  let fits = 0;
  if (inventory) {
    const requested = new core.Item(coins, total);
    const capacity = inventory.getAddableAmount(requested);
    if (Number.isSafeInteger(capacity) && capacity > 0) fits = Math.min(total, capacity);
    if (fits > 0) {
      const before = inventory.getAmount(coins);
      inventory.add(new core.Item(coins, fits), true);
      fits = Math.max(0, inventory.getAmount(coins) - before);
    }
  }
  const rest = total - fits;
  if (rest > 0 && (stopping || player.isLeavingWorld?.())) {
    player.keepForNextLogin([new core.Item(coins, rest)]);
    if (stopping) returnIfCalledOff(player);
  }
  else if (rest > 0) {
    const at = player.getLocation?.();
    if (at) core.ItemOnGroundManager.registerLocation(player, new core.Item(coins, rest), at.clone());
  }
  return fits + rest;
}

function refundStake(session, player, stopping = false) {
  const amount = session.escrow?.get(player);
  if (!amount) return 0;
  session.escrow.delete(player);
  // Always return the stake, even while logout/removal has already cleared
  // isRegistered(); the logout save runs after these hooks.
  if (player) payCoins(player, amount, stopping);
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
function refundAll(session, stopping = false) {
  if (session.settled) return session.settlement ?? null;
  session.settled = true;
  const payouts = new Map(session.players.map((player) => [player, 0]));
  if (session.escrowed) {
    for (const player of session.players) payouts.set(player, refundStake(session, player, stopping));
    session.escrow?.clear();
    for (const player of session.players) persist(player);
  }
  session.settlement = { winner: null, draw: true, reason: "cancelled", payouts };
  return session.settlement;
}

function redraw({ player }) {
  const session = sessionFor(player);
  if (session?.phase !== "betting" || !current(session)) return;
  if (session.confirmOpen.has(player)) renderConfirm(player, session);
  else renderBetting(player, session);
}

function attach(pluginApi, hooks = {}) {
  api = pluginApi;
  core = api.core;
  ids = Common.cacheIds();
  sessionFor = hooks.sessionFor;
  cancelSession = hooks.cancelSession;
  startFight = hooks.startFight;
  api.onInterfaceActionClick(handleClick);
  api.onCustomEvent("gameframe:ready", redraw);
  api.onCustomEvent("interface:closed", interfaceClosed);
  api.onCustomEvent("persistence:window-items", savedBet);
}

module.exports = {
  attach,
  openBetting,
  current,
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
