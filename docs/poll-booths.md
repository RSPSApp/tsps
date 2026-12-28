# Poll booths

`server/plugins/objects/PollBooths.plugin.js` handles `Use` on every poll booth. It opens the poll
window (`ballot`, interface 928) on its Poll History page. This server has no polls, so the page
lists none. The account tab's three poll buttons (109:60, 109:61 and 109:67) open the same window.
Its Close button (928:4) is in `interface/CloseButtons.plugin.js`.

The coloured booths on the map (`pollbooth_*`, locs 8720 and 26813-26818) are multilocs on varbit
4337 `poll_playershouldvote`; both forms are named "Poll booth" and offer `Use`. Tutorial Island's
booth (26815 at 3119,3121) shows its own three boxes first and opens the window as the last one is
continued, see [tutorial-island.md](tutorial-island.md). Before its step it does nothing.

## Capture facts (rsprox captures)

- **Booth, before the poll window changed** (2287 tick 43, 2987 tick 1212): on arrival varbit 10066
  `poll_access_location` goes to 1. 2287 then opens a running poll (interface 345), and 2987 the
  poll history (310), both as the main modal. In the current cache 345 is a Sailing hint panel.
- **Booth, current window** (rsprox 242/930063 ticks 413-416, 242/930031 ticks 1595-1597; with a
  running poll 241/900071 ticks 1606-1615 and 241/911423 ticks 13351-13357): on arrival varbit 10066
  goes to 1, `ballot` opens in the floater as an overlay and script 8324 `ballot_list_begin_loading`
  runs; script 8325 `ballot_list_build` follows a tick later.
- **Tutorial Island's booth** (241/900087 tick 599, 242/900231 tick 943, 241/911401 tick 855): as the
  third box is continued the step goes from 520 to 525 and the window opens, on the same tick. A second
  Use shows the boxes and the window again (241/911401 ticks 868-873).
- **From the account tab** (3904 and 3909, rev 235; 4043, rev 237): its poll buttons set varbit 10066 to 2 or 3 on the click. `ballot` opens in the floater as an
  overlay, then script 8324 `ballot_list_begin_loading` runs. The Poll History button (109:67) lists the
  polls on that same tick (3909 tick 9925). A click with the window open answers "The Poll menu is
  already open." (3909 tick 9920).
- **Its Poll History** (3909 tick 9925): script 8325 `ballot_list_build` follows with the year, a
  bit per year that had polls (bit 0 is 2013), and the polls' titles, dates, ids and filters.
- **Close** (3909 tick 9922, 4043 tick 1249): a click on `ballot:close` gets a plain `if_closesub`.

## Ours

- No recording shows a history without polls. Ours runs `ballot_list_build` with the current year,
  no years and no polls. The cache's own script (8328) then writes "No polls were found matching
  these filter settings. Please adjust your filters or select another year.", so no line is ours.

## Not covered

- Running polls and voting.
