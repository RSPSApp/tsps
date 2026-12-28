/**
 * The patch by Elena's pond in Lletya (multiloc 37270 on varbit 9016), where the player plants a cadantine seed.
 *
 * Recorded once (rsprox 236/911323, world 514, ticks 4405-4420):
 * - on the tick after the walk up, farming_seed_dibbing with its sound, and the seed leaves the pack; busy a tick later;
 * - three ticks after the seed, "You plant the cadantine seed in the farming patch." (spam), varbit 9016 = 78, which draws
 *   the herb, and the talk with Elena. busy goes off as that talk closes.
 *
 * Wiki (Song of the Elves, Trivia): a player who finished Otto's planting lesson needs no dibber, and is still shown using one.
 *
 * Ours: the two refusals, and a player who dies or is moved in those three ticks has planted the seed but gets no talk.
 */
const SEED_DIBBING = 2291; // farming_seed_dibbing
const DIBBING_SOUND = 2432;
const PLANT_TICKS = 3;
const BUSY_VARBIT = 12393;
const PATCH_TILE = { x: 2321, y: 3151, z: 0 };
const READY = 76, PLANTED = 78; // varbit 9016
const TALK = "preparing-to-enter-prifddinas-talking-to-elena-planting-the-cadantine-seed";
/** The talk's chathead animations: chathap1, chathap3, chatneu1. */
const HEADS = {
  "That's the seed planted.": 567,
  "Great. I'll keep an eye on the patch while it grows. You should check in with Arianwyn and Baxtorian in the meantime.": 569,
  "Okay, see you later.": 588,
};

/**
 * `inChapter(player)`: whether the quest is at the potion; `progress(player)`: its 9016 value; `record(player, value)` saves
 * that value and `show(player)` sends it; `talk(player, variant)` plays one of the quest's transcripts.
 */
module.exports = function createHerbPatch(api, { inChapter, progress, record, show, talk }) {
  const { Animation, ChatType, ItemIdentifiers, Task, TaskManager } = api.core;
  const planting = new WeakSet();
  const talking = new WeakSet();

  const sendBusy = (player, value) => player.getPacketSender().sendVarbit(BUSY_VARBIT, value);

  function useSeed(event) {
    const { player, location } = event;
    if (!inChapter(player) || event.itemId !== ItemIdentifiers.CADANTINE_SEED ||
      location.x !== PATCH_TILE.x || location.y !== PATCH_TILE.y || location.z !== PATCH_TILE.z) return false;
    event.handled = true;
    if (planting.has(player)) return true;
    if (progress(player) !== READY) {
      player.sendMessage("Ask Elena to prepare the patch before planting the seed.");
      return true;
    }
    const { requireTool } = require("../../skills/farming/Patches.Farming.js"); // at use: it loads core classes
    if (requireTool(player, "Seed dibber")) plant(player);
    return true;
  }

  function plant(player) {
    const movement = player.getMovementQueue().reset().setBlockMovement(true);
    const generation = movement.getBlockMovementGeneration();
    const start = player.getLocation().clone();
    planting.add(player);
    player.getInventory().deleteNumber(ItemIdentifiers.CADANTINE_SEED, 1);
    // Saved with the seed, so a logout or a stop in the next ticks loses neither; the client is told as it takes root.
    record(player, PLANTED);
    player.performAnimation(new Animation(SEED_DIBBING));
    player.getPacketSender().sendSound(DIBBING_SOUND, 1, 0);
    // Not keyed by the player: whatever cancels a player's tasks would leave them held.
    let ticks = 0;
    TaskManager.submit(new (class extends Task {
      execute() {
        if (++ticks === 1) sendBusy(player, 1);
        if (ticks < PLANT_TICKS) return;
        this.stop();
        planting.delete(player);
        if (movement.getBlockMovementGeneration() === generation) movement.setBlockMovement(false);
        if (!player.isRegistered()) return;
        show(player);
        if (player.isDyingReturn() || player.getHitpoints() <= 0 || !player.getLocation().equals(start)) {
          sendBusy(player, 0);
          return;
        }
        player.getPacketSender().sendTypedMessage(ChatType.SPAM, "You plant the cadantine seed in the farming patch.");
        talking.add(player);
        if (!talk(player, TALK)) stopTalking(player);
      }
    })(1));
  }

  function stopTalking(player) {
    if (talking.delete(player)) sendBusy(player, 0);
  }

  /** "interface:closed": one line making way for the next leaves a chatbox open. */
  function chatClosed({ player }) {
    if (talking.has(player) && player.getPacketSender().getChatboxGroupId() < 0) stopTalking(player);
  }

  /** "npc-dialogue:line" */
  function setHead(event) {
    if (event.playing?.variant === TALK) event.expression = HEADS[event.step.player ?? event.step.text] ?? event.expression;
  }

  return { useSeed, chatClosed, setHead };
};
