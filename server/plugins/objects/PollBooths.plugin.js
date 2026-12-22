"use strict";

/**
 * Poll booths: Use opens the poll window (ballot, 928) on its Poll History page, which has no
 * polls to list. Every colour of booth is a multiloc of "Poll booth" with Use. Evidence, and what
 * is not recorded: docs/poll-booths.md. Tutorial Island's booth answers in
 * plugins/areas/tutorialisland/, and the window's Close is in plugins/interface/CloseButtons.
 */

const FLOATER_UID = (161 << 16) | 18;
const OVERLAY = 1;
const INTERFACE_NAME = "ballot";
const ACCESS_LOCATION_VARBIT_NAME = "poll_access_location";
/** Where the window was opened from: 1 a booth (2 and 3 are the account tab's poll buttons). */
const FROM_BOOTH = 1;
/** Client script ballot_list_begin_loading: hides every page and titles the window "Loading...". */
const SCRIPT_LIST_LOADING = 8324;
/**
 * Client script ballot_list_build: year, a bit per year with polls (bit 0 is 2013), then the
 * polls' titles, dates, ids and filters. It titles the window "Poll History: <year>", and
 * without polls writes its own "No polls were found matching these filter settings." line.
 */
const SCRIPT_LIST_BUILD = 8325;
const NO_YEARS = 0;

let cache = null;

function use({ player }) {
  const sender = player.getPacketSender();
  sender.sendVarbit(cache.getVarbitId(ACCESS_LOCATION_VARBIT_NAME), FROM_BOOTH);
  sender.sendSubInterface(FLOATER_UID, cache.getInterfaceId(INTERFACE_NAME), OVERLAY);
  sender.sendClientScript(SCRIPT_LIST_LOADING);
  sender.sendClientScript(SCRIPT_LIST_BUILD, new Date().getUTCFullYear(), NO_YEARS, [], [], [], []);
  return true;
}

module.exports = {
  name: "PollBooths",
  description: "Using a poll booth opens the poll window on an empty Poll History, as this server has no polls.",
  register(api) {
    cache = api.core.CacheDefinitions;
    api.onObjectInteraction("Poll booth", { Use: use });
  },
};
