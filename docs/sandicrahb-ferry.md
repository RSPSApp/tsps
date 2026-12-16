# Sandicrahb's boat (Hosidius beach - Crabclaw Isle)

`server/plugins/world/ferries/Sandicrahb.Ferries.js` (a unit of the Ferries plugin), routes `crabclaw-isle` and
`crabclaw-isle-back` in `server/plugins/world/data/ferries.json`, tests in
`server/tests/sandicrahb-ferry.test.cjs`.

| What | Cache | Where |
|---|---|---|
| Sandicrahb (beach) | npc 7483 `tribes_boatman`, Talk-to / Travel | 1782,3458 |
| Sandicrahb (Crabclaw Isle) | npc 7484 `tribes_boatman_island`, Talk-to / Travel | 1779,3418 |

## What live sends (rsprox 3028, revision 231, normal world)

- **Talk-to on the beach** (ticks 227, 641, 836 and 926): "Good day to you bwana." and the menu "Can you ferry me to
  that island?|Who are you?|Good day to you too.|That's a nice boat!". After "That's a nice boat!" (tick 452) and "Who
  are you?" (tick 657) the menu comes back without that option.
- **The free trip out** (ticks 935-940, all Kourend & Kebos tiers complete): on the continue of "Sure." fade_overlay
  (174) with script 948 `[0, 255, 0, 0, 50]`, and a message box without its continue: "Sandicrahb transports you to
  Crabclaw Isle for free thanks to your completion of the Kourend & Kebos Medium diary.". Three ticks later the player
  is at 1778,3417 and 948 `[0, 0, 0, 255, 50]` fades back in on the same tick. The box and the overlay close two ticks
  after that.
- **The way back** (ticks 1291-1298): "Shall I return you to the beach?", then on the continue of "Yes please, I'm done
  here." the fade out, with no box. Two ticks later the player is at 1784,3458 with the fade back in, and the overlay
  closes two ticks after that.
- Neither trip has a player animation, a sound, a jingle or a change of the minimap.

## From the Wiki only

- The fare is 10,000 coins, 5,000 with the easy Kourend & Kebos Diary complete and nothing with the medium one
  (Sandicrahb, 15286727).
- The words of the paid talk and of the refusal (Transcript:Sandicrahb, 14887550).

## Ours

- "You pay Sandicrahb 10,000 coins and depart for Crabclaw Isle." is the Wiki's line for 5,000 coins with the other
  fare, as the Wiki marks this one missing.
- A paid trip shows its line in the box of the free trip and takes as long, as the free one is the only trip recorded.
- The menu after "Why so much?" at 10,000 coins is the one at 5,000, as the Wiki marks it missing.
- Travel sails at once for the fare, or has him refuse a player who cannot pay. The Wiki has it so for Andras and his
  10,000 coins ([andras-boat.md](andras-boat.md)), and no recording shows a click on Sandicrahb's.
- Coins dropped between the question and the answer get the same refusal.

The chathead animations of his talk are recorded too, and not played.
