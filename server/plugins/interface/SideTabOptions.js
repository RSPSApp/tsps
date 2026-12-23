/**
 * The right-click options on the side tabs' stones ("Ignore List" on the friends tab, "Audio" on the settings tab).
 * Each tab's own plugin answers its options and calls bringForward: live sends toplevel_sidebutton_switch (915) with
 * the tab and the interface click with every one of them (rsprox 241/911413 ticks 19, 128, 152, 157, 168 and 187;
 * 911410, 911411). A stone's first option sends neither: the client switches to the tab by itself.
 */
const { sideTabStoneUids } = require("../../src/main/typescript/elvarg/net/protocol/ClientProtocol");

const SIDE_BUTTON_SWITCH_SOUND = 2266;

/** A tab's stone in every layout. */
const stones = sideTabStoneUids;

/** Shows a side tab, with the sound its stone's options play. */
function bringForward(player, tab) {
  player.getPacketSender().sendTab(tab).sendSound(SIDE_BUTTON_SWITCH_SOUND, 0, 0);
}

module.exports = { stones, bringForward };
