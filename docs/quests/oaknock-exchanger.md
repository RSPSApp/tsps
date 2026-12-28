# Oaknock's exchanger and replacement discs

The Eyes of Glouphrie's exchanger opens the cache's native interface 111 with
side inventory 185. Select a disc in the side inventory and press **Insert coin**;
up to three tokens totalling at most 35 points can be reserved. **Exchange** offers
up to four discs of equal total value and can be pressed again to reroll.
**Accept exchange** commits the trade and closes the machine. **Cancel exchange** clears the preview.

The [Wiki quest guide](https://oldschool.runescape.wiki/w/The_Eyes_of_Glouphrie)
describes equal-value exchanges and the 35-point limit. It also establishes that
Brimstail's random discs are neither circles nor red shapes, and that yellow circles
cannot be obtained. His two initial fixed discs are unchanged; the later three-disc
bundle and replacement bundles now draw from the 18 eligible shapes. He finds another
bundle each time he is asked ([the panels](eyes-of-glouphrie-panel.md)).
Players need three free slots; existing discs need not be dropped or banked.

## Native interface

The active revision-242 cache supplies these bindings:

| Purpose | Cache binding |
| --- | --- |
| Exchanger | Interface 111 |
| Insert / Exchange / Cancel / Accept / Close | Children 14 / 13 / 15 / 17 / 20 |
| Three input previews | Inventory 438, children 4–6, script 3797 |
| Four output previews | Inventory 439, children 8–11, script 3798 |
| Carried disc selection | Interface 185, inventory 440, script 149 |
| Selected disc in the hand | Varp 856, script 3795 |

The previews reserve inventory slots and individual units, including repeated tokens
from a stack. Nothing leaves the inventory before acceptance. A changed or reduced
input stack invalidates payment. The complete result is planned in a separate inventory
before being committed, so insufficient space and overflowing stacks cannot lose inputs
or drop outputs. Closing or logging out discards the preview and leaves the inputs held.

Each Exchange press draws a new offer, as in rev 243 recordings 923400, 922103, 921319
and 923583 (180 presses, each matching). While more than 4 points remain, the machine
draws one of the values a disc has between half the remaining points plus one (rounded
up) and all of them, then one of that value's discs (red to violet, never the yellow
circle). The last 1-4 points are always the same disc: red circle, orange circle, red
triangle, green circle. So 9 points come back as a yellow triangle, orange square and red
circle, violet circle and orange circle, or a 6 (indigo circle or orange triangle) and red
triangle, and a violet pentagon can come back unchanged. The varps sent with each press
(`eyeglo_temp1` holding the remaining points, `eyeglo_maxloops2` counting draws) trace
these steps; the script itself is inferred from them, not read.

## Verification and remaining scope

`server/tests/remaining-goblin-glouphrie-parity.test.cjs` sends native IF_BUTTON1 bytes
through ClientConnection and the turn queue to the production quest plugin. It checks
preview/reroll/cancel, stacked reservations, the value cap, stale inputs, atomic payment,
full inventories, repeat acceptance and lifecycle cleanup. Brimstail's existing real
dialogue route also exercises replacement awards with controlled random draws.

`client/tests/native-quest-state-a.test.ts` runs the server's actual inventory and script
arguments through the real cache CS2 VM, checking the native selected disc and input/output
widgets. No game client or rendered scene was opened for this change.

The lock's and the panel's numbers, the unlocking disc and the panels' sounds are in
[Oaknock's panels](eyes-of-glouphrie-panel.md). The quest's cutscenes have their own pages,
`eyes-of-glouphrie-*.md`; this page does not assert full quest parity.
