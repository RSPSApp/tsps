# Impetuous Impulses (Puro-Puro)

Code: `server/plugins/minigames/ImpetuousImpulses.plugin.js` and its units in
`server/plugins/minigames/impetuousimpulses/`. Catching implings belongs to the Hunter plugin
(`skills/hunter/Catching.Hunter.js`).

## Entering from Zanaris

`Entry.ImpetuousImpulses.js`: Enter on the Zanaris crop circle (loc 24991 at 2427,4446), Hunter 17.
All eight crop-circle uses in the rsprox database (92, 95, 163, 543, 1104, 1749, 1850, 1858) match:
the player arrives beside the circle and faces it; the next tick they walk onto its centre tile; two
ticks after that, seq `ii_human_teleport` (6601), spotanim `ii_portal_spotanim` (1118) and area
sound 3727 at the circle (range 10); eleven ticks after the step they are in Puro-Puro (2591, 4319). On arrival the server hides the minimap (state 2) if no other writer has taken over.
Leaving restores state 0 only while this trip owns the write.

## The roaming gate and the Wandering impling

`Gate.ImpetuousImpulses.js`. The roaming crop circle is a 3x3 laid over the wheat of one of the
Wiki's 21 rotating fields (Crop circle, "Rotating crop circle"). Centre 24988 is entered as above,
and the other eight tiles are 24984-24987. rsprox.net 67 (Draynor), 129 and 484 (Mos Le'Harmless)
and 1871 (south of Varrock) all lay it out identically. How long it stays is not recorded. Each half
hour of real time takes it to the next field in the Wiki's order. It is up for the first 15 minutes
(the Wiki's "appearing for around 15 minutes and then disappearing") and asleep for the rest, which is
the transcript's "no crop circle" branch. The wheat comes back when it leaves. Wheat that respawns on
one of its tiles (picked just before it came) is laid over again within 5 ticks.

The Wandering impling's (5737) Check-gates, and Talk-to's "Let me show you.", play his glimpse of
the gate. Taken from rsprox.net 67 (rev 227), counting ticks from the click, with C the circle's
centre:

| tick | what happens |
| --- | --- |
| +1 | fade out |
| +2 | busy on |
| +4 | cutscene state on, minimap hidden, player moved out to the circle |
| +5 | camera from C-4,-4 (height 80) looking at C-1,-1, fade in |
| +5, +12, +17 | pans to C-11,-11, C-1,-13 and C+9,-11 at height 2000 (rate 5) |
| +22 | fade out |
| +24 | player back on the tile they clicked from |
| +26 | cutscene state off, camera reset, fade in |
| +27 | busy off |

129, 484 and 1871 match this relative to C. The player stands off to the side and can't be
attacked: on the recorded tile where there is one (67 C-8,+10, 484 C-4,-8, 1871 C-9,-4), otherwise on
the nearest open tile to C-8,+10. The return tile is saved while the glimpse plays, so a logout, or an
online save followed by a crash, comes back in Zanaris. A player moved meanwhile (by a death) isn't
pulled back.

While the gate is asleep, Talk-to plays the transcript's "no crop circle available" branch. Check-gates
has the impling say its last line ("Oh she's asleep at the moment…"); there's no recording of this.
On a league world, a gate in a locked area refuses Check-gates with "Your teleport is blocked as you
haven't unlocked access to the <area> area." (121, 483), and Talk-to plays the transcript's "I
cannot show you this gate's sister on this world."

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

Login sends the wheat Strength XP opt-out in varbit 11766 (1 for off). Elnock's Yes answer
updates that flag too. The login value is recorded, while the update timing is inferred.

## Elnock's conversation and free equipment

`Elnock.ImpetuousImpulses.js`: Talk-to plays his Wiki transcript (`Transcript:Elnock Inquisitor`,
revision 15420201, imported from osrsreboxed-db#221 and #225). No normal-world recording has him talk
(the ones that do are Leagues), so the Wiki decides. "Can I catch these implings then?" returns to
his first menu (the Wiki's "other options"); his first conversation has no wheat question or jar sale.
From the next Talk-to he plays the "after learning" transcript: "Ah, good day, it's you again. Would
you like to trade, or get an impling collector's scroll? Or can I help you some other way?", then
his menu (seven options, the last three behind "More...").

Its "Do you have some spare equipment I can use?" (under "Can you remind me how to catch implings
again?") hands over the butterfly net, seven impling jars and an impling scroll once per account,
after "There you go." as the transcript orders it. The scroll is from the Elnock Inquisitor and
Impetuous Impulses Wiki pages, which list it in the kit; the transcript's action line names only the
net and jars. Right after the hand-over he does not also say "I have already given you some
equipment."; that answer is for later conversations. The transcript has no full-inventory line: with
under nine free slots he still says "There you go.", but nothing is given or claimed, and the game
message "You don't have enough inventory space." says why (ours). The menu's own "Do you have some
spare equipment I can use?" says "I have already given you some equipment." as the Wiki writes it,
whether or not the kit was claimed.

"Can I have an impling collector's scroll, please?" gives a scroll (the transcript's item box) when
none is in the inventory, kit claimed or not, so a lost scroll can be replaced; carrying one, he says
"You've already got one with you - carrying more won't help! …". A scroll in the bank does not count:
the transcript's conditions name the inventory. Either way his menu follows. With no free slot
nothing is given, the box is left out and "You don't have enough inventory space." is sent (ours).
The 2023 transcript's scroll offer at every Talk-to is gone from the Wiki (Varlamore: Part One,
20 March 2024, streamlined it away).

The scroll's Toggle-view shows how many of each impling the player carries, in Puro-Puro only (Wiki). The
cache's interface 157 counts the jars itself; `Area.ImpetuousImpulses.js` opens it, and closes it on the next
click or on leaving. Two Leagues V recordings (local 1000175 tick 139, local 1000195 tick 9041)
give the slot, `overlay_hud`, and `ii_overlay_toggle` at 1 while it is open. Ours: closing on a second click and the
line outside the maze, which neither shows.

"Can I trade some jarred implings please?" closes the chat and opens Elnock's Exchange (interface
540) a tick later, as his Trade option does (the transcript's open_interface step `5EprBl`).

"Could you store some equipment for me?" plays its two lines, then closes the chat and opens his
equipment storage (interface 661) a tick later through his Exchange option's path, so the Bank PIN
still guards it (step `Kzan6f`).

"Can you tell me about the wheat?" asks to turn the Strength XP for pushing wheat off when it is on,
and on when it is off. The transcript's Yes and No both end the talk; the plugin sets the toggle on
Yes (attribute `impetuous-impulses:wheat-xp`, unchanged).

## Buying impling jars

`JarSales.ImpetuousImpulses.js`: "Can I buy a few impling jars?" is on his later menu. Jars are 2,000 coins each, up to ten a day (Wiki); the day is the UTC date.
With under 2,000 coins in the inventory the player says "I haven't got enough coins to buy any at the
moment." and the talk ends before the count prompt (Wiki).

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

Login sends the saved quantity selection. Exchange restores it again if another panel has
changed varbit 11795. The recorded login value of 2 (All) does not establish a new-account default.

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

## Imp defenders

`Defenders.ImpetuousImpulses.js`: the imp defenders (npc 5738) free jarred implings.

From rsprox database 100688 (rev 227, Leagues V, ticks 1649-1654), the one theft in the recordings:

| tick | what happens |
| --- | --- |
| 1651 | "The imp tried to steal one of your implings, but you stopped him!"; the defender faces the player, seq 6629, area sound 3724 (range 10) |
| 1652 | "The imp steals one of your imps and sets it free!"; it lets go of the player, seq 6630, spotanim 1136, "Be free!", projectile 1146 to the landing tile, sound 3725, the jar leaves the inventory |
| 1653 | the freed impling (the overworld npc, here 1637) appears on the defender's tile with seq 6617; map anim 1126, sound 3722 (range 8) and an empty impling jar (despawn 99, public) on the landing tile |
| 1654 | the defender walks on |

The player stood one tile away, had 62 Thieving and no repellent, and held three gourmet jars; the
first went. Elnock's warning is already in his transcript (rsprox database 1104, 101492).

From the Wiki (Imp defender, Imp repellent): they try whenever the player is near; the lowest tier
jarred impling goes first, never a crystal one; Thieving and carried imp repellent lower the chance;
the freed impling can't be caught by another player; the jar is knocked a few steps away.

The Wiki's Bug note says a defender that has freed one impling never tries again until the server
restarts, even if it respawns. That is how the live game plays, so it is copied: each of the map's
defenders gets one theft per server run. Failed tries don't use it up.

Guessed (no capture or Wiki figure; constants at the top of the file):

- A defender works from one tile away.
- An idle one in range starts trying with 1 in 50 a tick. 100688 and 101492 have one start in 117
  ticks with a defender beside a player holding jars.
- It tries at most twice, one tick apart, and then waits 10 ticks before it can start again.
- The chance a try works runs from 75% at 1 Thieving to 25% at 99 (current level), halved by a
  carried repellent. The repellent isn't used up.
- The jar lands one or two clear steps away in a straight line.
- A freed impling stays for 100 ticks and isn't replaced.
- Another player trying to catch it reads "You can't catch that impling."


## The bot

The `impetuous_impulses` script (plan `impetuous_impulses_solo`) goes in from Zanaris and hunts the implings its level allows, the dearer the farther it will go. It plans its way over the maze's own collision and pushes through the wheat where that is shorter. Out of jars, it trades with Elnock: a tool of his it lacks when it can pay, else its commonest impling for three jars. When its pack is full it banks the catch in Zanaris and goes in again. The maze, levels and offers are `sdk.data.server.bossFight("Impetuous Impulses")` (`Facts.ImpetuousImpulses.js`).
