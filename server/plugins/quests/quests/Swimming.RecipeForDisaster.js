/**
 * Recipe for Disaster, Freeing Pirate Pete: how a player moves in the sea off Port Khazard.
 *
 * From the user's rsprox recording RFD-PiratePete (rev 243.1, a normal world; ticks below are its own).
 * - Swimming (from the dive, 588, and a tick after each kick-off, 1049 and 1301): the swimming stance, every step a walk
 *   whatever the run orb says (all 191 of the recording's steps), and no inventory, worn items, prayer, spellbook or
 *   emotes tab, so nothing can be worn, taken off or dropped. The combat and stats tabs go too at a kick-off, not at the
 *   dive. The friends tab comes forward.
 * - On the sea bed (the mudskipper cave and the crab pen): the ordinary stance and running again as the player lands (917,
 *   1174, 1578), and the tabs four ticks later (921, 1178, 1582) with the inventory in front.
 * - Out of the sea (the boat, 1345, or a teleport, 1590): all of it goes back at once.
 *
 * None of it is saved: the quest's login handler puts the player back in the state they left in.
 */
const { SIDE_TABS, hideSideTabs, restoreSideTabs } = require("../QuestScenes");

const WALK_ONLY_SOURCE = "recipe-for-disaster:swimming";
// Ready, turn, walk, walk back, left, right (human_real_swimming_ready, human_real_swimming), and no run, as recorded.
const SWIM_STANCE = [3418, 3415, 3415, 3415, 3415, 3415, -1];
const SWIM_TABS = [SIDE_TABS.inventory, SIDE_TABS.worn, SIDE_TABS.prayer, SIDE_TABS.magic, SIDE_TABS.emotes];
const FRIENDS_TAB = 9;
const INVENTORY_TAB = 3;

module.exports = function createSwimming(api) {
  /** player -> the side tabs the sea has closed (none on the sea bed). */
  const divers = new WeakMap();

  function setStance(player, swimming) {
    player.setRenderAnimations(swimming ? SWIM_STANCE : null);
    player.setWalkOnly(WALK_ONLY_SOURCE, swimming);
    player.getUpdateFlag().flag(api.core.Flag.APPEARANCE);
  }

  /** `kickOff`: from the sea bed, which closes the combat and stats tabs as well. */
  function swim(player, { kickOff }) {
    const tabs = kickOff ? [SIDE_TABS.combat, SIDE_TABS.stats, ...SWIM_TABS] : SWIM_TABS;
    divers.set(player, tabs);
    setStance(player, true);
    hideSideTabs(player, tabs);
    player.getPacketSender().sendTab(FRIENDS_TAB);
  }

  function land(player) {
    if (!divers.has(player)) divers.set(player, []);
    setStance(player, false);
  }

  function openTabs(player) {
    const tabs = divers.get(player);
    if (!tabs?.length) return;
    divers.set(player, []);
    restoreSideTabs(player, tabs);
    player.getPacketSender().sendTab(INVENTORY_TAB);
  }

  function leave(player) {
    if (!divers.has(player)) return;
    openTabs(player);
    divers.delete(player);
    setStance(player, false);
  }

  return { swim, land, openTabs, leave, active: (player) => divers.has(player), swimming: (player) => divers.get(player)?.length > 0 };
};
