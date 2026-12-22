# Poll booths

`server/plugins/objects/PollBooths.plugin.js` handles `Use` on every poll booth. It opens the poll
window (`ballot`, interface 928) on its Poll History page. This server has no polls, so the page
lists none. The window's Close button (928:4) is in `interface/CloseButtons.plugin.js`.

The coloured booths on the map (`pollbooth_*`, locs 8720 and 26813-26818) are multilocs on varbit
4337 `poll_playershouldvote`; both forms are named "Poll booth" and offer `Use`. Tutorial Island's
booth (26815 at 3119,3121) keeps its own three boxes, see [tutorial-island.md](tutorial-island.md).

## Capture facts (rsprox captures)

- **Booth, before the poll window changed** (2287 tick 43, 2987 tick 1212): on arrival varbit 10066
  `poll_access_location` goes to 1. 2287 then opens a running poll (interface 345), and 2987 the
  poll history (310), both as the main modal. In the current cache 345 is a Sailing hint panel.
- **The current window** (3904 and 3909, rev 235; 4043, rev 237): opened from the account tab's
  poll buttons, which set varbit 10066 to 2 or 3 on the click. `ballot` opens in the floater as an
  overlay, then script 8324 `ballot_list_begin_loading` runs.
- **Its Poll History** (3909 tick 9925): script 8325 `ballot_list_build` follows with the year, a
  bit per year that had polls (bit 0 is 2013), and the polls' titles, dates, ids and filters.
- **Close** (3909 tick 9922, 4043 tick 1249): a click on `ballot:close` gets a plain `if_closesub`.

## Ours

- No recording shows a booth opening the current window. Ours opens it the way the account tab's
  buttons do, with the booth's own `poll_access_location` value.
- No recording shows a history without polls. Ours runs `ballot_list_build` with the current year,
  no years and no polls. The cache's own script (8328) then writes "No polls were found matching
  these filter settings. Please adjust your filters or select another year.", so no line is ours.

## Not covered

- The account tab's poll buttons (109:60, 109:61 and 109:67) still do nothing.
- Running polls and voting.
