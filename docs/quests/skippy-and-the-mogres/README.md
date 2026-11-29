---
quest: Skippy and the Mogres
key: skippy_and_the_mogres
status: passed-with-issues
tested: 2026-11-29
tester: agent
model: claude-sonnet-5-5
commit: 0595cbef093d
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Skippy and the Mogres

Compared with RSProx captures 3299, 101150 and 105705 (the whole miniquest) and 468 (after it);
see [skippy.md](../../skippy.md). The run played the miniquest, the post-quest talk, the forlorn
boot and a lured Mogre. The tea and cure were spawned, not made. Quest Helper was not run this time.

## Findings

- **open** The client draws spot animations two-sided, so the two downward ground faces of the
  water splash (spotanim 456, model 2223) show as a black square under Skippy for about a second.
  Live culls them. Other graphics with the same kind of face are likely affected.
- **open** The wiki transcript has no Sober-Up wording for the damp or hungover forms, so
  the option is swallowed there rather than guessed. Live OSRS behaviour is unrecorded.
- **fixed** The water was taken before "Hey, Skippy!" with no animation, splash or sound; it now
  lands on continuing "What?". Hand-overs by Talk-to and by using the item match the captures,
  and completion shows nothing but the varbit (no start message, jingle or scroll).
- **fixed** "Moving too fast" was a chat line with a typo and no real reach check.
- **fixed** Skippy stood still, turned to talkers and threw no bottles; he now patrols as live does.
- **fixed** The forlorn boot did nothing.
- **fixed** The Mogre surfaced without its shout, away from the captured tile, and the thrown vial
  flew four times too high.

## Runs

### 2026-11-29 agent claude-sonnet-5-5

- **Start:** fresh account, placed at Skippy with `::tele 2980 3199 0` before the quest began (the
  only teleport on the quest account). Baseline: varbit 1344 0, miniquests 0, quest points 0,
  empty inventory.
- **Route:** `::item` bucket of water, nettle tea and hangover cure. Sober-Up refused with him 7
  or more tiles off, then took the water (0→1, NPC 2587→2588, bucket back). Talk-to without and
  with the tea (1→2, 2589), the recipe and its repeat, Talk-to with the cure (2→3, 2590).
- **Result:** varbit 1344 3, miniquests 1, quest points 0, no message or scroll. Post-quest
  Talk-to and Sober-Up played their variants. Stage 2 persisted over a relog. `travel_to`
  Mudskipper Point (boot picked up, `::master` for combat), a fishing explosive lured a Mogre that
  shouted and attacked; `travel_to` back, the boot was taken with its reply and he stood 8 ticks.
- **Client:** the patrol (positions matched the captured loop, throws 31 ticks apart), the bottle
  flying to the sea, the water toss and the Mogre's shout were checked on the headless client.
- **Not checked:** making the tea or cure, using an item on him for the hand-overs (covered by
  tests), the Plague City recipe branch, the quest journal, sounds, and the Mogres Slayer task.

### 2026-10-31 agent deepseek-v4.1-flash

- **Start:** fresh account, placed at Skippy with `::tele 2983 3196 0` (the only teleport).
- **Route:** `::item` bucket of water; Sober-Up → "Throw the water!" (varbit 0→1, NPC
  2587→2588); `::item` nettle tea and use on Skippy (1→2, 2588→2589); `::item` hangover
  cure and use on Skippy (2→3, 2589→2590). Quest Helper named each guide step in turn and
  reported `helperStatus: complete`; `contract.agrees` was true at stages 0, 1, 2 and 3.
- **Dialogue:** fresh Talk-to plays the `before-skippy-and-the-mogres` variant and leaves
  the stage at 0; after completion Talk-to plays `after-skippy-and-the-mogres` and Sober-Up
  plays its right-click variant. The stage-1 and stage-2 Talk-to branches and both
  hangover-cure-recipe options matched the transcript.
- **Relog:** stage 3 persisted and the post-quest dialogue still played after logging out
  and back in.
- **Not checked:** making the nettle tea or cure in-game, the moving-Skippy refusal, the
  quest journal and completion scroll on a real client, travel to the NPC, and the Mogres
  Slayer task being offered once the quest is complete.
