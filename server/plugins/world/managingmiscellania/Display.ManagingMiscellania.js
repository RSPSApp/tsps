"use strict";

/**
 * The kingdom's client state outlives the Manage window. Throne and Royal Trouble share
 * its backing varps, so write individual fields and leave the quest flags alone.
 * Normal rev 243: d98bfe20 t975 (the handover), 7077741c and a1fdb92f t0 (login).
 */
const JOBS = ["wood", "fish", "herbs", "mine", "hardwood", "farm"];
const MAX_COFFER = (1 << 27) - 1;
const MAX_POINTS = require("./data/kingdom.json").resourcePointCap;

function write(sender, id, value) {
  if (sender.getVarbit(id) !== value) sender.sendVarbit(id, value);
}

function balances(sender, ids, kingdom) {
  write(sender, ids.coffers, Math.min(kingdom.coffer, MAX_COFFER));
  write(sender, ids.resourceTotal, Math.min(kingdom.points | 0, MAX_POINTS));
}

/** Both new and saved kingdoms. In particular, zero workers can be a player's own choice. */
function snapshot(player, ids, kingdom) {
  const sender = player.getPacketSender();
  for (const job of JOBS) write(sender, ids.workers[job], kingdom.workers?.[job] | 0);
  balances(sender, ids, kingdom);
  write(sender, ids.cooked, kingdom.cooked ? 1 : 0);
  write(sender, ids.hardwoodType, kingdom.hardwoodType | 0);
  write(sender, ids.herbsOrFlax, kingdom.flax ? 1 : 0);
}

/**
 * rsprox.com 7077741c t1890 and a1fdb92f t1551: first wages, then the work bought
 * at yesterday's approval, then today's approval. All days arrive in the same tick.
 * Approval itself belongs to Throne of Miscellania, including its diary notification.
 */
function settle(player, ids, before, result, setApproval) {
  const sender = player.getPacketSender();
  for (const day of result.steps) {
    balances(sender, ids, day);
    setApproval(day.favour);
  }

  // Hourly work can follow ordinary days when a relic is taken. Do not replay
  // hundreds of intermediate results for an offline player.
  const last = result.steps.at(-1) ?? before;
  if (last.coffer !== result.kingdom.coffer || last.points !== result.kingdom.points) {
    balances(sender, ids, result.kingdom);
  }
  if (last.favour !== result.favour) setApproval(result.favour);

  // The two captures add 4,114 and 2,778 respectively in a single write. Add to
  // the session's counter, never a player's inventory or their persisted kingdom.
  const spent = before.coffer - result.kingdom.coffer;
  if (spent > 0) {
    const current = sender.getVarp(ids.coinsLost);
    if (Number.isInteger(current)) sender.sendConfig(ids.coinsLost, (current + spent) | 0);
  }
}

module.exports = { JOBS, snapshot, settle };
