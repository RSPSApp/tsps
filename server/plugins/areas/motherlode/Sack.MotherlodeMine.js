/** The sack gives the nuggets first, then repeated draws in tier order (Wiki, Sack, revision 15329730).
 * The inventory can show gold, coal, then gold again. The tracker gets one total per item instead
 * (rsprox.com d6cfc3ea t3913 and 2f3fc822 t8656). Neither shows the odds of each draw.
 */
const Mine = require("./State.MotherlodeMine");
const { gone } = require("../../world/ScopedTalks");

const FULL_SACK_LOC = 26678; // the non-empty variant, not the parent multiloc used by Search
const MINING_CATEGORY = 8;
const TIERS = Mine.ORES.filter((ore) => ore.item !== Mine.GOLDEN_NUGGET);
const TRACK_ORDER = [Mine.GOLDEN_NUGGET, ...TIERS.map((ore) => ore.item).reverse()];
const collecting = new WeakSet();

// A plugin answering minigame:points may interrupt the click, even if the interruption ends
// before it returns. Play redrawing the gameframe must not start a new attempt.
function startSearch(player, state) {
  const inventory = player.getInventory();
  const sack = state.sack;
  const teleports = player.getTeleportSerial?.();
  const force = player.getForceMovementGeneration?.();
  const starts = player.getTeleportStarts();
  const block = player.getMovementQueue().getBlockMovementGeneration();
  return () => player.getInventory() === inventory && Mine.stateOf(player) === state && state.sack === sack
    && player.getTeleportSerial?.() === teleports && player.getForceMovementGeneration?.() === force
    && player.getTeleportStarts() === starts
    && player.getMovementQueue().getBlockMovementGeneration() === block;
}

function unavailable(api, player) {
  return gone(player) || player.isLeavingWorld?.() || api.core.Server?.isShuttingDown?.()
    || player.busy?.() || player.getMovementQueue().isMovementBlocked?.();
}

/** The points listener can increase the stack. Even an unmodified reward can hit the stack limit.
 * Keep the entire award in the sack if it can't fit, so a retry never multiplies a partial award.
 */
function giveNuggets(api, player, state, received, current) {
  const stored = Mine.sackCount(state, "nugget");
  if (!stored) return;
  const inventory = player.getInventory();
  const reward = new api.core.Item(Mine.GOLDEN_NUGGET, stored);
  if (inventory.getAddableAmount(reward) < stored) return;

  const award = { player, minigame: "motherlode-mine", points: stored };
  api.emitCustomEvent("minigame:points", award);
  if (!Number.isSafeInteger(award.points) || award.points <= 0) return;
  reward.setAmount(award.points);
  if (unavailable(api, player) || !current()
      || Mine.sackCount(state, "nugget") !== stored || inventory.getAddableAmount(reward) < award.points) return;

  // Inventory.add notifies acquisition listeners synchronously. Debit before they observe the award.
  state.sack.nugget = 0;
  inventory.add(reward, false);
  received.set(Mine.GOLDEN_NUGGET, award.points);
  syncCount(player, state);
}

// Varp 375 changes after the nuggets and again after each pass, not after each item.
// In 2f3fc822 t8656 the counts are 83 -> 82 -> 60 -> 56 (one nugget, 7 gold + 15 coal, 4 gold).
function syncCount(player, state) {
  player.getPacketSender().sendVarbit(Mine.VARBIT_SACK, Mine.sackTotal(state));
}

function giveOres(api, player, state, received, current) {
  const inventory = player.getInventory();
  // Every successful pass uses at least one free slot. Bound the search even if an acquisition
  // listener makes space while it runs. The machine's next batch stays independent of this search.
  let room = inventory.getFreeSlots();
  while (room > 0) {
    const before = room;
    for (const { key, item } of TIERS) {
      const stored = Mine.sackCount(state, key);
      if (!stored) continue;
      if (unavailable(api, player) || !current()) return;
      // Ours: a uniform positive draw, capped by space. A lone tier always fills the pack.
      const draw = 1 + Math.floor(Math.random() * stored);
      const ore = new api.core.Item(item, Math.min(draw, room));
      const take = inventory.getAddableAmount(ore);
      if (!take) continue;
      ore.setAmount(take);
      state.sack[key] = stored - take;
      inventory.add(ore, false);
      received.set(item, (received.get(item) ?? 0) + take);
      room -= take;
      if (!room) break;
    }
    if (room === before) break;
    syncCount(player, state);
  }
}

function announce(api, player, received) {
  const nuggets = received.get(Mine.GOLDEN_NUGGET);
  if (nuggets) api.emitCustomEvent("motherlode:nuggets", { player, amount: nuggets });
  const items = TRACK_ORDER.filter((item) => received.has(item)).map((item) => [item, received.get(item)]);
  api.emitCustomEvent("loot-tracker:add-loc", { player, locId: FULL_SACK_LOC, category: MINING_CATEGORY, items });
}

/** No delayed reward or Continue action. The box just reports what this click took. */
function collect(api, player, state) {
  if (collecting.has(player) || unavailable(api, player)) return;
  collecting.add(player);
  try {
    const received = new Map();
    const current = startSearch(player, state);
    syncCount(player, state);
    giveNuggets(api, player, state, received, current);
    giveOres(api, player, state, received, current);
    if (received.size) {
      if (Mine.stateOf(player) === state) Mine.save(player, state);
      player.getInventory().refreshItems();
      announce(api, player, received);
    }
    if (unavailable(api, player) || !current()) return;
    return received.size > 0;
  } finally {
    collecting.delete(player);
  }
}

const CHATBOX = (162 << 16) | 568;
const OBJECT_BOX = 193;
const MESSAGE_BOX = 229;
const CONTINUE_CHILD = { [OBJECT_BOX]: 0, [MESSAGE_BOX]: 4 };
const CONTINUE_INDEXES = [undefined, null, -1, 0, 0xffff]; // 193 sends 0, 229 sends no index (65535)
const owners = new WeakSet();
const mounts = new WeakSet();

function rememberBox({ player }) {
  const sender = player.getPacketSender();
  if (!owners.has(sender.getChatboxOwner?.())) return;
  const mount = sender.getSubInterfaceAt(CHATBOX);
  if (mount) mounts.add(mount);
}

function report(player, chain) {
  const owner = {};
  owners.add(owner);
  player.getDialogueManager().startDialogues(chain, owner);
  rememberBox({ player });
}

function isContinue(packet, group) {
  const child = CONTINUE_CHILD[group];
  const widgetId = (group << 16) | child;
  if (packet.type === "dialogue_continue") return packet.widgetId === widgetId && CONTINUE_INDEXES.includes(packet.childIndex);
  return packet.childId === child && (packet.widgetId == null || packet.widgetId === widgetId)
    && packet.buttonNum === 1 && CONTINUE_INDEXES.includes(packet.slot);
}

// A queued Continue from an earlier search must not close a later box, including another
// feature's box in the same group. Play also gives the current dialogue a new mount.
// A valid one closes only its own box: core's Continue would also close a bank opened since.
function guardReply(input) {
  const { player, packet, clickedMount } = input;
  if (packet.type !== "dialogue_continue" && packet.type !== "widget_action") return;
  const group = packet.type === "widget_action" ? packet.groupId : packet.widgetId >>> 16;
  if (group !== OBJECT_BOX && group !== MESSAGE_BOX) return;
  const sender = player.getPacketSender();
  const current = sender.getSubInterfaceAt(CHATBOX);
  if (!mounts.has(clickedMount) && !(current?.groupId === group && mounts.has(current))) return;
  input.handled = true;
  if (clickedMount !== undefined && clickedMount !== current) return;
  if (isContinue(packet, group)) sender.closeChatboxFor(sender.getChatboxOwner());
}

module.exports = { collect, report, rememberBox, guardReply };
