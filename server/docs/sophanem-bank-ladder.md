# Sophanem bank ladder: the Contact Dungeon Ladder warning

`plugins/areas/SophanemBankLadder.plugin.js` handles the Ladder in Sophanem's bank basement
(`contact_bank_fixed_ladder_top`, loc 20278 at 2800,5159) down to the Sophanem Dungeon. Before it,
`plugins/world/data/loc-teleports.json` moved the player straight down and the Doomsayer's
"Contact Dungeon Ladder" warning (`cws_warning_2`, interface 562) never opened.

## What live sends (rsprox captures)

Recordings: rsprox.net 3015 (rev 231), 1757 (rev 227, Leagues V) and 331 (rev 230).

| Step | Live |
| --- | --- |
| Click | The player faces the ladder; the warning opens (`toplevel_mainmodal_open` 2524 then 562) and the showing is counted in varbit `cws_warning_2` (3015 t510, 1757 t19860). |
| Light source and tinderbox | Nothing rewritten: the cache's "This area is very dark.<br>Do not extinguish your light source!", Proceed / Stay out (3015 t510, 1757 t19886). |
| Light, no tinderbox | 562:14 "If your light source goes out down there, you'll be in trouble. Are you sure you want to go in without a tinderbox?", 17 "Yes. I'll be fine without a tinderbox.", 18 "No. I'll come back with a tinderbox." (1757 t19860). |
| No light source | 562:14 "The dungeon below is very dark and you don't have a light source. Are you sure you want to go down there?", 17 "Yes. I'm not scared of the dark.", 18 "No. I'm scared of the dark." (3015 t860). |
| Yes | Same tick: the screen closes and the Bank Guard (chat head 3881, `chatscared1`) says "Be careful down there!". On its continue: `human_pickupfloor` (827); the next tick the player lands at 2166,4409,2 (3015 t557-560, t1077-1080, t1219-1223). |
| Yes, then walking off | No climb (1757 t19862-19866: the guard's line was aborted by a bank booth click). |
| No | The player says "I'll come back when I'm better prepared." (`chatneu1`) and stays (3015 t523). |
| Close (562:12) | The screen closes; nothing else (1757 t19890, t19895). |

Counting, the "Don't ask me this again" checkbox at 6 and the Doomsayer's toggle are WarningScreens'
(`plugins/world/warningscreens/`). With the warning off, the guard's line and the climb follow the
click at once.

## Recorded difference

rsprox.net 331 (rev 230) ticks 16071 and 16349: `cws_warning_2` counted 3 -> 4 and 4 -> 5 but no
562 opened; the guard's line came at once. The other recordings, before (rev 227) and after (rev
231), open the screen, so the screen is shown.
