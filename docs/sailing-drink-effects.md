# Sailing sealed-crate drink effects

Originally implemented on upstream 01db39d9cd; integrated with main c9da925b49 for the December 8 review fixes.
All 65 cache charting entries have a gameplay dispatcher.
This is a functional implementation, not a claim that every presentation matches a retail capture.
No generated item, NPC, dialogue or shop exports are edited.

## Evidence

- [Sealed crate](https://oldschool.runescape.wiki/w/Sealed_crate) and the individual bottle pages
  establish effects, prerequisites, damage fractions, cape/warm-clothing protection and cargo rules.
- [Exile's welcome](https://oldschool.runescape.wiki/w/Bottle_of_exile%27s_welcome) specifies the
  five equally likely destinations. Positions reuse canonical Lunar spell destinations.
- [Winter sun](https://oldschool.runescape.wiki/w/Bottle_of_winter_sun) destination map
  pins 3317,2982,0, matching recording948 tick16022. The nearby elite-clue
  dig tile is not the drink landing.
- [Banker's draught](https://oldschool.runescape.wiki/w/Bottle_of_banker%27s_draught) specifies bank
  deposit, ground fallback when full, tools compartment and the Ultimate Ironman alternative.
- [Robert's Port](https://oldschool.runescape.wiki/w/Bottle_of_Robert%27s_Port) specifies five
  hits, ordinary kebab/full protection, cooked fish/one-hit protection and disembark cancellation.
- [Alone at sea](https://oldschool.runescape.wiki/w/Bottle_of_alone_at_sea) specifies75seconds,
  continued world/boat activity and logout denial. It does not grant invulnerability.
- [Crocodile tears](https://oldschool.runescape.wiki/w/Transcript:Bottle_of_crocodile_tears)
  distinguishes three initial crying hits from the final water-protected dehydration hit.
- Existing DrinkEffects, Poteen, FishierStout, CorpseRevival and TrollCombat retain their
  captured NPC encounters and quiz mechanics. This batch does not revise their combat estimates.

## Ownership and safety

DrinkStats owns immediate effects; DrinkScenes owns temporary state/tasks and guarded cleanup;
DrinkTravel uses normal Sailing disembark and bank transfer paths. Status application delegates
stamina, potion restoration/immunity, venom and disease to their existing owners. New generic
`potions:apply-effect` applies an existing named potion effect without consuming/counting a dose.

The bottle must still be the clicked object when the warning resumes. Sampling requires a boat
and refuses a player personally navigating. Completion XP remains with Common.Charting; no new
XP is awarded by these helpers. Repeatable bottles do not repeat their charting XP.
The 19 recorded potent drinks always show their own Yes/No warning, even if the general
forgotten-drink warning is disabled. Their confirmation retains the same inventory/session guards.

Relocations remove only courier crates, emit sailing:cargo-lost so ledger/crew accounting can
recover them, preserve ordinary cargo, and never relocate a host's boat for a guest's drink.
Quest prerequisites and boat-specific safe-dock fallback are checked before relocation.
A refused relocation still blacks out and wakes at the original position at +6. Banker and
endless-night recollections reflect the account mode and Throne of Miscellania completion.
Those uncaptured alternatives use Wiki transcript wording; the UIM line starts "You have"
while the captured ordinary-account line starts "You get". No-house travel skips the tablet
handler and silently falls back to Rimmington.

The endless night also takes 24 off Miscellania's approval (of 127) with its wake-up lines at +3,
and the days still owed to the kingdom are paid after it, in the same tick (recording 948, rev 235,
ordinary world 367, tick 9690: 32 to 8, then 12, 17, 23, 30 and 32). A value below 24 becomes 32
(the Wiki, marked "citation needed"). Without Throne of Miscellania it takes nothing (the Wiki);
that an Ultimate Ironman, who gets the same line there, loses nothing either is ours. So is what a
scene cut short does: the night is taken then, once, without its line. A server stop saves the players
without a logout, so the night, and the heady beer's ensouled heads, are settled before that save
(`settleAtShutdown`, [player saves](player-saves.md)).

Bank transfers retain metadata; rejected items are registered on the ground before their exact
source slot is cleared. Ordinary charting tools reuse CargoHold's split-part/duplicate storage;
tagged tool copies stay eligible for normal bank/ground handling rather than lose metadata.
Ultimate Ironmen keep inventory/equipment and take the documented damage instead.

Timed callbacks check player/boat identity and teleport generation. Logout, death, disembark or
boat teleport cancels them. Movement holds and fade/chatbox cleanup are owner-scoped; old cleanup
cannot remove a newer hold/interface/transformation. Temporary flags contain only numeric tokens,
are cleared on login, and are not saved as references to player or session objects.

## Recorded timing corrections (December 8)

The [latest review of #7442](https://github.com/RSPSApp/tsps/pull/7442)
identified four remaining findings against head 1d74a39d716d70f60acd6a270938bef46a8b41c5.
The source recordings and Wiki transcripts back these corrections:

- [Endless night, recording948](https://rsprox.net/download/948), drink tick9687: 50-cycle
  fade-out at +0, quest-aware wake lines and fade-in at +3, overlay closes at +5.
- [Alco-sol, recording944](https://rsprox.net/download/944), drink tick4948: the eyes-burn box
  without Continue at +0; vision-returns box with Continue and fade-in at +21. The final box
  stays after cleanup; the overlay uses the same two-tick fade-in allowance. Both fades use white
  unless colourful fades are disabled (the recording has that setting enabled).
- [Robert's Port, recording3467](https://rsprox.net/download/3467), drink tick14317:
  hunger every20ticks, +20 through +100, with both fish-consumption lines.
  [Its transcript](https://oldschool.runescape.wiki/w/Transcript:Bottle_of_Robert%27s_Port)
  supplies the no-food and ordinary-kebab alternatives. Cooked fish are identified by the
  `fish` classification in canonical Cooking data, resolved by cache gameval, rather than
  a separate list of display names. The precise retail list is not captured; eligibility of
  eels, rainbow fish and other uncaptured fish follows the Wiki's broad “cooked fish” wording.
- [Mango gin, recording907](https://rsprox.net/download/907), drink tick5274: lines, “Whoa...”
  and forced steps every10ticks, +10 through +50. Taking the helm preserves the lines and
  avoids forcing deck steps while navigating.
- [Get to the point punch, recording3467](https://rsprox.net/download/3467), drink tick13713:
  cough/message/reward every5ticks, +5 through +25; each hit queues one tick later, including
  the last hit at +26. Disembarking cancels outstanding rewards and damage.
- [Toad cider, recording948](https://rsprox.net/download/948), drink tick7984: fifteen toads,
  with “You feel a toad in your throat.” and “Ribbit!” every5ticks from +5 through +75.
- [Fishtongue tonic, recording948](https://rsprox.net/download/948), drink tick6940: paired
  chat/overhead every10ticks and on denied crew commands. The recording has five periodic lines
  through +50 and none at +60; the [Wiki transcript](https://oldschool.runescape.wiki/w/Transcript:Bottle_of_fishtongue_tonic)
  says a minute. Following the Wiki, the restriction lasts100ticks with ten periodic lines;
  which of “Glub.”, “Gulp.” and “Blub.” appears is not claimed to follow a captured distribution.
- [Crocodile tears, recording938](https://rsprox.net/download/938), drink tick852: four cry
  lines/animations at +3/6/9/12, recovery/dehydration lines and all hits at +15. Water replaces
  the final dehydration hit and uses the Wiki's “You take a drink of water.” line.
- [Light in the dark, recording940](https://rsprox.net/download/940), drink tick446:
  damage and “Ow!” at +4 when its shake ends, rather than immediate damage.

- [Heady beer, recording948](https://rsprox.net/download/948), drink tick2802: the screen fades out at +0,
  the minimap turns off at +1, “You black out...” at +2, the heads arrive at +3 under the dark, and the wake-up line,
  fade-in and minimap come back at +6 (the overlay closes at +8, tick2810). A logout, death or boat teleport before +3
  still hands the heads over.

## Explicit source limitations

The following qualifications remain; measured timings above supersede the earlier generic pacing:

- Relocation drinks follow the recorded +3 move/+6 wake; KGP uses +6/+9. Their 50-cycle
  fade-in completes before the overlay closes two ticks later, including refused relocations.
  Remaining NPC approach offsets and unmapped animation/sound selections need additional captures.
- Sea spray lasts34game ticks (20.4seconds), the nearest complete server tick to the Wiki20seconds;
  recording948 instead ends its shake at +50. The Wiki duration is retained.
- Smuggled rum uses1+floor(level*5%), capped5; Dognose uses1+floor(level*3%), capped3. These fit
  published ranges/observations but the exact low-level formulas are not established.
- Spinner poison starts at4 using the engine's minimum severity16. Its native decay is about
 4.8minutes; the Wiki describes approximately4minutes, without an exact severity.
- Zogre poison uses minimum severity21 for its documented first5; initial disease severity50
  is provisional. Shared poison/venom/disease immunity and cure rules remain authoritative.
- Crocodile tears uses three1damage crying hits followed by a1-10dehydration roll, skipped by
  consuming a full waterskin. The Wiki's total4-13 range itself carries a citation-needed flag;
  exact damage distribution and the consumed water quantity remain qualified. Recording938
  establishes cries/messages at +3/6/9/12 and all damage at +15, not a hit with each cry.
- Random arrowtip, impling and ensouled-head choices use uniform distributions among listed
  eligible types. Published sources do not establish their exact relative weights.
- Relocation landings now follow recordings: elven wine2216,3158 (948), KGP2701,3806
  (948), portal perry3039,4829 (944), slug balm2697,3283 (3467), and winter sun3317,2982
  (948 and the Wiki destination map). Lunar destinations reuse canonical spell data; three
  of those shared spell coordinates differ by1-2tiles from the drink destination pins.
- Barracuda's raft-water case uses one backward tile,3ticks of stun and5%maxHP per3ticks of
  continued immersion. The Wiki confirms the possibility and lethality, not exact movement or
  damage/cadence. These are isolated approximations, not measured retail values.
- The soul drinks use recording3467's complete first conversation (also in both Wiki transcripts)
  and recording948's repeat conversation,
  including message boxes, animation8317 and graphic726 in slot1, preserving drink graphic2871
  in slot0. Repeat damage is on the drink tick. The first branch includes the extraction message box and all captured exchanges.
- Crystal vodka's damage is implemented; its ringing sound is not wired in this patch. Subsequent
  RSProx recording 944 research identifies synth 7524 (5 loops, delay 0) and synth 519
  (1 loop, delay 20) at the drink's tick 4816; both assets exist in revision 242. They still need
  audible in-client acceptance before being added.
- Alone at Sea's music is identified: recording940 sends track147 (silence) at +11, in Area mode, and
  no song again after the scene: none for the 1,241 ticks to the next jingle (t8602 to t9843). On Single and
  Shuffle the player's own song goes on. The implementation
  sends the full recorded message-box schedule at +0/13/26/41/58/77/98/121/146, fade-out
  at +11 and fade-in at +146 with50 client cycles, releasing scene controls after fade-in.
  The first eight boxes have no Continue control; the final box stays until the player continues.
  This follows the recorded scene timeline rather than the Wiki's approximate75seconds.
  No separate ambience sound file has been identified; do not confuse that remaining question
  with the now-implemented music packet. Other unmapped cosmetic sounds remain unclaimed.

## Recorded/Wiki conflicts

Slug balm and Sea Shandy's recorded lines say the boat is lost at sea and all cargo lost.
The implementation retains the Wiki table's safe docking and preserves ordinary cargo, losing
only courier crates through the ledger event. This difference is deliberate and is not proof
that the old recording text describes current retail behavior. The contradictory boat-loss messages are suppressed.
Alone at Sea's duration difference is documented above.

A world's unlimited-run policy can refill energy drained by Kharazi cooler. The content leaves
world policies and existing charting XP ownership intact; no XP multiplier is included.

## Verification

`server/tests/sailing-drink-events.test.cjs` dispatches all65 drink items through native item
handlers and tests status effects, lethal damage, protection, item conservation/metadata, quest
and boat gates, cargo accounting, visitors, travel, scene lifecycle and state restoration.
Existing charting/effects/crew/potion/poison/transformation checks provide neighboring coverage.
Tick-boundary regression checks cover all four review findings, including fade colours, owned
chatbox cleanup, every canonical cooked fish, non-fish/raw/burnt/noted rejection, navigation,
pending-damage cancellation and the one-minute crew restriction. No live characters are edited by these tests.
