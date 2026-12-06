# Sailing sealed-crate drink effects

Originally implemented on upstream 01db39d9cd; rebased and retested on 6c073d0099.
All 65 cache charting entries have a gameplay dispatcher.
This is a functional implementation, not a claim that every presentation matches a retail capture.
No generated item, NPC, dialogue or shop exports are edited.

## Evidence

- [Sealed crate](https://oldschool.runescape.wiki/w/Sealed_crate) and the individual bottle pages
  establish effects, prerequisites, damage fractions, cape/warm-clothing protection and cargo rules.
- [Exile's welcome](https://oldschool.runescape.wiki/w/Bottle_of_exile%27s_welcome) specifies the
  five equally likely destinations. Positions reuse canonical Lunar spell destinations.
- [Winter sun](https://oldschool.runescape.wiki/w/Bottle_of_winter_sun) identifies the elite
  coordinate-clue position; installed cache cluehelper_coordinate_elite_6 resolves3302,2988,0.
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

Relocations remove only courier crates, emit sailing:cargo-lost so ledger/crew accounting can
recover them, preserve ordinary cargo, and never relocate a host's boat for a guest's drink.
Quest prerequisites and boat-specific safe-dock fallback are checked before relocation.

Bank transfers retain metadata; rejected items are registered on the ground before their exact
source slot is cleared. Ordinary charting tools reuse CargoHold's split-part/duplicate storage;
tagged tool copies stay eligible for normal bank/ground handling rather than lose metadata.
Ultimate Ironmen keep inventory/equipment and take the documented damage instead.

Timed callbacks check player/boat identity and teleport generation. Logout, death, disembark or
boat teleport cancels them. Movement holds and fade/chatbox cleanup are owner-scoped; old cleanup
cannot remove a newer hold/interface/transformation. Temporary flags contain only numeric tokens,
are cleared on login, and are not saved as references to player or session objects.

## Explicit source limitations

These are implemented functional approximations, not verified capture-derived constants:

- Most repeated actions use3tick spacing; short blackouts use8ticks. Exact timings, NPC approach
  offsets and several animation/sound selections need additional first-person captures.
- Sea spray lasts34game ticks (20.4seconds), the nearest complete server tick to the Wiki20seconds.
- Smuggled rum uses1+floor(level*5%), capped5; Dognose uses1+floor(level*3%), capped3. These fit
  published ranges/observations but the exact low-level formulas are not established.
- Spinner poison starts at4 using the engine's minimum severity16. Its native decay is about
 4.8minutes; the Wiki describes approximately4minutes, without an exact severity.
- Zogre poison uses minimum severity21 for its documented first5; initial disease severity50
  is provisional. Shared poison/venom/disease immunity and cure rules remain authoritative.
- Crocodile tears uses three1damage crying hits followed by a1-10dehydration roll, skipped by
  consuming a full waterskin. The Wiki's total4-13 range itself carries a citation-needed flag;
  exact distribution/cadence and the consumed water quantity need a capture.
- Random arrowtip, impling and ensouled-head choices use uniform distributions among listed
  eligible types. Published sources do not establish their exact relative weights.
- Isafdar arrival2192,3152 is a provisional walkable point northeast of Tyras Camp; KGP arrival
 2723,3849 is provisional within the Rellekka Hunter area; Abyss arrival3039,4835 uses the existing
  central destination. Exact drink landing tiles require captures. Winter sun and Lunar
  destinations are cache/canonical spell data, not guesses.
- Barracuda's raft-water case uses one backward tile,3ticks of stun and5%maxHP per3ticks of
  continued immersion. The Wiki confirms the possibility and lethality, not exact movement or
  damage/cadence. These are isolated approximations, not measured retail values.
- Death's two-branch conversation is shortened/paraphrased. Its first/second-drink state,
 90%damage and Vengeance presentation are implemented; full dialogue/presentation needs a capture.
- Crystal vodka's damage is implemented; its ringing sound is not wired in this patch. Subsequent
  RSProx recording 944 research identifies synth 7524 (5 loops, delay 0) and synth 519
  (1 loop, delay 20) at the drink's tick 4816; both assets exist in revision 242. They still need
  audible in-client acceptance before being added.
- **The sound file for Alone at Sea has not been identified.** Its blackout/story/control hold
  is implemented. Recording 940 has a music transition 11 ticks after drinking, but this does
  not identify the ambience or prove that it is a standalone sound effect. Exact line timing
  and other unmapped cosmetic sounds remain unclaimed.

A world's unlimited-run policy can refill energy drained by Kharazi cooler. The content leaves
world policies and existing charting XP ownership intact; no XP multiplier is included.

## Verification

`server/tests/sailing-drink-events.test.cjs` dispatches all65 drink items through native item
handlers and tests status effects, lethal damage, protection, item conservation/metadata, quest
and boat gates, cargo accounting, visitors, travel, scene lifecycle and state restoration.
Existing charting/effects/crew/potion/poison/transformation checks provide neighboring coverage.
No live characters are edited by these tests.
