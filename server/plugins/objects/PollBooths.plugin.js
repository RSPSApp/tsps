"use strict";

/**
 * Poll booths: Use opens the poll window (ballot, 928) on its Poll History page, which has no
 * polls to list. The account tab's three poll buttons open the same window. Every colour of booth is a multiloc of "Poll booth" with Use. Evidence, and what
 * is not recorded: docs/poll-booths.md. Tutorial Island's booth shows its boxes first
 * (plugins/areas/tutorialisland/) and then calls openPollWindow; the window's Close is in
 * plugins/interface/CloseButtons.
 */

const FLOATER_UID = (161 << 16) | 18;
const OVERLAY = 1;
const INTERFACE_NAME = "ballot";
const ACCESS_LOCATION_VARBIT_NAME = "poll_access_location";
/** Where the window was opened from: a booth, the account tab's own poll buttons, or the one on its Community page. */
const FROM_BOOTH = 1;
const FROM_ACCOUNT_TAB = 2;
const FROM_COMMUNITY = 3;
/** The account tab's buttons (rsprox 235/3909 ticks 9907-9925, 235/3904 tick 28). */
const ACCOUNT_BUTTONS = [
  { component: "account:poll_button", from: FROM_ACCOUNT_TAB },
  { component: "account:poll_button_broadcasts", from: FROM_COMMUNITY },
  // The history comes with the window, not a tick after it.
  { component: "account:poll_archive_button", from: FROM_ACCOUNT_TAB, atOnce: true },
];
/** Client script ballot_list_begin_loading: hides every page and titles the window "Loading...". */
const SCRIPT_LIST_LOADING = 8324;
/**
 * Client script ballot_list_build: year, a bit per year with polls (bit 0 is 2013), then the
 * polls' titles, dates, ids and filters. It titles the window "Poll History: <year>", and
 * without polls writes its own "No polls were found matching these filter settings." line.
 */
const SCRIPT_LIST_BUILD = 8325;
const NO_YEARS = 0;

/** The window on this tick, its history on the next (`atOnce`: with it), as recorded. */
function openPollWindow(core, player, { from = FROM_BOOTH, atOnce = false } = {}) {
  const { CacheDefinitions: cache, CountdownTask, TaskManager } = core;
  const ballot = cache.getInterfaceId(INTERFACE_NAME);
  const sender = player.getPacketSender();
  sender.sendVarbit(cache.getVarbitId(ACCESS_LOCATION_VARBIT_NAME), from);
  sender.sendSubInterface(FLOATER_UID, ballot, OVERLAY);
  sender.sendClientScript(SCRIPT_LIST_LOADING);
  const listPolls = () => {
    if (!player.isRegistered() || !sender.isSubInterfaceOpen(ballot)) return;
    sender.sendClientScript(SCRIPT_LIST_BUILD, new Date().getUTCFullYear(), NO_YEARS, [], [], [], []);
  };
  if (atOnce) listPolls();
  else TaskManager.submit(new CountdownTask(player, 1, listPolls));
}

const accountButton = (core, button) => ({ player }) => {
  const sender = player.getPacketSender();
  if (sender.isSubInterfaceOpen(core.CacheDefinitions.getInterfaceId(INTERFACE_NAME))) {
    sender.sendMessage("The Poll menu is already open.");
    return;
  }
  openPollWindow(core, player, button);
};

const use = (core) => ({ player }) => {
  openPollWindow(core, player);
  return true;
};

module.exports = {
  name: "PollBooths",
  description: "Using a poll booth, or a poll button on the account tab, opens the poll window on an empty Poll History, as this server has no polls.",
  openPollWindow,
  register(api) {
    api.onObjectInteraction("Poll booth", { Use: use(api.core) });
    for (const button of ACCOUNT_BUTTONS) {
      api.onInterfaceActionButton(api.core.CacheDefinitions.getComponentId(button.component), accountButton(api.core, button));
    }
  },
};
