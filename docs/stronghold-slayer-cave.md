# Stronghold Slayer Cave

`server/plugins/areas/StrongholdSlayerCave.plugin.js` makes the cave under the Tree Gnome Stronghold task-only. Anyone may enter, but its Aberrant spectres, Ankou, Bloodvelds, Fire giants and Hellhounds (and the superiors their tasks bring) can only be attacked on a Slayer task for them.

**Sources:**
- **rsprox.com recordings**, among them 77f662f5d2184458a612fee6c13539fb (tick 1377), 448f01bb2f69486983833ff8468230cb (25039 and 25195) and 4f650f4a (518, four ticks after a fire giant task ended);
- **the OSRS Wiki:** [Stronghold Slayer Cave](https://oldschool.runescape.wiki/w/Stronghold_Slayer_Cave) (who may attack what, the dwarf multicannon, Steve after Monkey Madness II).

## The refusal (recorded)
A monster hits a player without the task. A tick later, when the player would hit back:
- the game message `Nieve wants you to stick to your Slayer assignments.`;
- Nieve's chat head (`slayer_master_nieve`, animation `chatang2`) with `That's not your assigned Slayer target. In my cave, I expect people to focus on their Slayer training.`;
- the player drops the target, with no attack, animation or hit of theirs.

**Said once, then quiet:** the later hits still make the player turn and stop, but bring no more words. The longest quiet run is nine attempts over 35 ticks; the shortest gap between two refusals is 156 ticks. We use 100, which is our number between the two.

## Ours
- **A click on Attack:** no recording has a player click a monster here without the task. It is refused aloud, then in silence for the same 100 ticks, as other guards are recorded doing ([Task-only rooms](task-only-slayer-rooms.md)).
- **Steve:** after Monkey Madness II he stands in for Nieve (Wiki). No recording has him refuse anyone here, so he says her words.
- **Silent probes:** the dwarf multicannon, a league's minions and the agent's `can_attack` are refused without a word. The multicannon can be used in the cave, but hits only the task's monsters.

**Where:** x 2380–2495, y 9760–9807 and x 2420–2495, y 9808–9840, plane 0. That covers all 58 spawns and leaves out Brimstail's cave (2409, 9812 and north). The cave stays single-way.
