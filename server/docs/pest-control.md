# Pest Control

## Activity counter

The activity bar uses `pest_activity_counter` (varbit 5662). In the revision 242 cache it is a
six-bit field in varp 243, so the packet value must stay within 0–63. Live RSProx captures show
the minigame counter starting at 25, rising as the player contributes, and reaching a cap of 50.
It first decreases at match tick 27, then decreases by one every three ticks. Reaching zero
forfeits commendations for that game, even if later actions raise the displayed counter again.

Repairs add 8 activity. Captures 4014, 4020, 4023 and 4025 show one log and one repair stage per
click. Captures 4033 (revision 237) and 105512 (revision 241) show the starting value and decay
cadence; 4033 also shows the counter reaching 50 during active play. These capture facts are
consistent with the [OSRS Wiki's activity guidance](https://oldschool.runescape.wiki/w/Pest_Control#Maintaining_Activity),
which lists attacking pests or portals and repairing barricades or gates as valid participation.
