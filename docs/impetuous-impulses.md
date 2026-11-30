# Impetuous Impulses (Puro-Puro)

Code: `server/plugins/minigames/ImpetuousImpulses.plugin.js` and its units in
`server/plugins/minigames/impetuousimpulses/`. Catching implings belongs to the Hunter plugin
(`skills/hunter/Catching.Hunter.js`).

## Entering from Zanaris

`Entry.ImpetuousImpulses.js`: Enter on the Zanaris crop circle (loc 24991 at 2427,4446), Hunter 17.
All eight crop-circle uses in the rsprox database (92, 95, 163, 543, 1104, 1749, 1850, 1858) match:
the player arrives beside the circle and faces it; the next tick they walk onto its centre tile; two
ticks after that, seq `ii_human_teleport` (6601), spotanim `ii_portal_spotanim` (1118) and area
sound 3727 at the circle (range 10); eleven ticks after the step they are in Puro-Puro (2591, 4319). Live also hides the minimap inside
Puro-Puro (minimap state 2), which tsps does not do yet.

## Magical wheat

`Wheat.ImpetuousImpulses.js`. From rsprox database 1104 and 25 other recordings: on the tick after
reaching the wheat the player is already two tiles on, with an exact move from where they stood and
the push's seq, cleared when the move ends.

| push | seq | exact move | XP (toggle on) |
| --- | --- | --- | --- |
| fast | `ii_human_walk_thru_wheat_fast` (6593) | 150 cycles | 4 |
| medium | `ii_human_walk_thru_wheat_mid_speed` (6594) | 210 cycles | 2 |
| slow | `ii_human_walk_thru_wheat_slowly` (6595) | 270 cycles | 0 |

Counting the tick on reaching the wheat, those are the Wiki's 6, 8 and 10 ticks. The captured XP
arrives with the push, not at its end. The `..._affinity` seqs (637, 8891, 8892: 60, 120 and 180
cycles) are the faster pushes after a temporary crop circle (Farmer's Affinity), which is not
implemented.

## Elnock's conversation and free equipment

`Elnock.ImpetuousImpulses.js`: Talk-to plays his transcript. The butterfly net, seven impling jars
and impling scroll come from its "Do you have some spare equipment I can use?" option, once per
account; with under nine free slots he says to clear some space. His later talk offers a lost scroll
only once the kit has been claimed (rsprox database 1104 goes straight to the menu without either).
The menus after "Can I catch these
implings then?" are a dumper correction (osrsreboxed-db) from rsprox database 67 and 1104.
What follows the jars and thieving-imps answers in the first conversation is not captured; it ends
there, as the Wiki's later menu does.

## Buying impling jars

`JarSales.ImpetuousImpulses.js`: "Can I buy a few impling jars?" is on both follow-up menus and his
later one. Jars are 2,000 coins each, up to ten a day (Wiki); the day is the UTC date.

The conversation is the transcript's. The plugin answers its number prompt and conditions, fills in
its blanks and makes the sale on "Yes", on the tick the next line shows. Asking for more than is left
plays "That's too many" and asks again.

From rsprox database 1104 (rev 237, ticks 685-699): the count prompt "How many jars would you like to
purchase? (1 - 10)", the menu title "Purchase 10 impling jars for 20,000 coins?", and with too little
room the message "You don't have enough inventory space to do that." and no more chat.

As in that capture, the count prompt, the total line and the menu each come a tick after the click or
number before them. One difference: live leaves the old box up for the tick before the prompt and
before the menu, while the dialogue runner closes the chatbox for it.

No capture in the RSProx database shows a sale going through, so what he says then, and the lines for
0, too many, too few coins and a used-up day, are the Wiki's unverified. So are the singular "jar" in
the total and the menu title, and any sound a sale makes.

## Equipment storage

`Storage.ImpetuousImpulses.js`: Elnock Inquisitor's Exchange option (op 4) and Quick-withdraw (op 5).

Holds one insect net (butterfly net or magic butterfly net), one imp repellent and up to 1,000
impling jars (Wiki, Elnock Inquisitor; cache enum 2850 has the same caps). The cache scripts draw
both panels, so the server only stores the counts and sends them in four varbits:

| varbit | value |
| --- | --- |
| 11767 `ii_stored_net` | 0 none, 1 butterfly net, 2 magic butterfly net (script 2259) |
| 11768 `ii_stored_repellent` | 0-1 |
| 11770 `ii_stored_jars` | 0-1000 |
| 11795 `ii_elnock_storage_selectedquantity` | 0 = 1, 1 = 5, 2 = All, 3 = X; picks each item's first op (scripts 2146/2148). The tackle box uses it too. |

The side panel (681) counts the inventory, its banknotes and the worn items (script 2149), and shows a
magic net first when both kinds are held (script 2260). The net and the repellent have one op
(Remove / Store); jars have four (Remove-/Store- 1, 5, X, All) and a Banknotes op.

From rsprox capture 20261111T231757 (rev 242, ticks 104-136; also rsprox.net recordings 95 and
1104 for the open):

- Exchange runs script 917 (-1, -1), opens 661 (main modal) and 681 (side modal), sets OP1 on
  661:8-11 (the quantity buttons) and sets `busy` (12393) to 1. Closing sets it back to 0.
- Storing the wielded net (681:1): the weapon slot empties, synth sound 2238 plays, the combat tab
  shows Unarmed and `ii_stored_net` goes to 1. No message.
- Remove on the net (661:3): `ii_stored_net` 0 and the net goes into the inventory.
- Store-all (681:4) moves the inventory net in, with no message.
- With nothing stored: "You haven't got any nets stored in here.", "You haven't got any repellent
  stored in here.", "You haven't got any impling jars stored in here.", and Withdraw-all (661:6)
  says "You have no items that can be withdrawn."
- The quantity buttons set varbit 11795 without a message.

Ours (not captured): storing with none held, or with the slot full, does nothing and says nothing;
a withdrawal with a full inventory says "You don't have enough inventory space."; Store-X and
Remove-X ask "Enter amount:", and the amount only counts while that opening of the storage is still
shown (not under a modal that replaced it, nor after a close and reopen); Quick-withdraw runs
Withdraw-all. Preset items are not stored. The jars' Banknotes op (9, which script 2146 adds because
jars have a banknote) takes every stored jar out as one stack of noted jars; nothing records its
amount.

The Bank PIN guards Exchange and Quick-withdraw (the Wiki files Elnock Inquisitor under "Bank PIN
protection"; feature `elnock-storage`, the bank's keypad title). A locked PIN asks first; the right
PIN reruns the option only if the player is still within 2 tiles of him.

## Elnock's Exchange

`Elnock.ImpetuousImpulses.js`: Trade (op 3) opens Elnock's Exchange (540).

From rsprox captures (rev 227/237: 95, 1104, local 1000175, 1000195, 1000332, 1000410), on one
tick and in this order: `ii_elnex` (3729) 0, script 2524 `toplevel_mainmodal_open` (-1, -1),
`if_opensub` 540, then OP1 on shop_frame slots 0, 3, 6 and 9 and on confirm slot 9.

The script has to come first (issue 6268): opening the modal runs `toplevel_subchange` ->
`toplevel_resize` at once, which sizes the main modal from the background varcs the script sets.
Without it the Exchange took the previous modal's size, e.g. (-1, -3) from a shop or the Forestry
kit, and opened stretched or cut off.

## Anchovy oil and imp repellent

From rsprox captures, recording 468 (rev 233), and the Wiki ("Anchovy oil", "Anchovy paste").
Code: `server/plugins/minigames/impetuousimpulses/Supplies.ImpetuousImpulses.js` and the
`ii_anchovy_paste` / `ii_imp_repellent` rows of `server/plugins/skills/data/herblore.json`.

- Pestle and mortar on anchovies (ticks 4470-4485): "You grind the anchovies into a fishy, sticky
  paste.", seq `human_herbing_grind`, synth sound 2608; the paste stacks.
- Anchovy paste on the sieve, with 10 paste and an empty vial carried (tick 4567): 8 paste and the
  vial go, `ii_anchovy_oil` goes into the first free slot (not the vial's), the same tick, with no
  message, animation or sound.
- Sieve on 2 anchovy paste (tick 4686): "You need 8 lots of anchovy paste to make anchovy oil."
- Orange flowers on anchovy oil (tick 4774): the next tick, "You mix the flower petals with the
  anchovy oil to make a very strange-smelling concoction." (spam), the oil becomes
  `ii_imp_repellent` in its slot, 5 Herblore XP.
- Paste on paste does nothing.

The Wiki has paste on an empty vial with a sieve carried as the one working order; the capture
shows paste on the sieve works too, so both do. Vial on paste does nothing.

Ours (not captured): sieve on eight or more paste makes the oil like paste on the sieve; paste on the
vial gives the oil the same way (first free slot); the too-few line is shared by every order; a
missing sieve says "You need a sieve to make anchovy oil." and a missing vial "You need an empty vial
to make anchovy oil."; the repellent is made the same tick as the click, not the next.
