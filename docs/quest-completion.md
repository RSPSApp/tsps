# Quest completion

What happens on the tick a quest ends and its scroll opens, for every quest: `announceCompletion` in
`server/plugins/quests/QuestRuntime.js`, with `Completion.QuestRuntime.js` for the player and the music and
`Rating.QuestRuntime.js` for the rating box. Tests: `server/tests/quest-completion.test.cjs` and
`quest-completion-endings.test.cjs`.

**Sources:** the 77 recordings of revision 243 on rsprox.com whose player gets a quest scroll, read on the scroll's
tick: 73 of a finished quest, 56 quests and miniquests in all, 3 of a Recipe for Disaster rescue and 1 of Hazeel
Cult's "You have... kind of... completed" scroll. Recordings below are rsprox.com's, by the start of their id.

## The scroll's tick, in order

1. **Disease** ends: varp 456 goes to -50 and back to 0 (all 77), as a cure does.
2. **Bleeding** ends: client script 5931 `[4499, 0]` stops the "Bleeding." bar (all 77).
3. **Run energy** fills to 100%. 55 of the 77 send it; the other players were full.
4. **The music** stops for the completion jingle: song 147 (silence) with no fades (76; Monkey Madness I, c083e0bc, has no
   song or jingle).
5. The completion jingle, then the scroll.
6. **The rating box** opens in the chatbox (73; not for a rescue or Hazeel Cult's "kind of" scroll).

Hitpoints, prayer and stats are left alone. A quest that ends without a scroll does none of this.

## The music

The song comes back, with no fades, as the completion jingle ends, wherever the player is: in 113 of the 143 recorded
endings with the music and master volume both sent above 0 and long enough to show it (rsprox 226/1692 tick 770: a
9,955 ms jingle, the song at 787). In 21 it is back with the scroll instead, on the tick that closes, and in the others at
another moment; none stays silent. Here the client brings the song back itself as the jingle ends
([music](https://github.com/RSPSApp/tsps/blob/main/server/docs/music.md)), so a closed scroll doesn't cut the jingle short.

With the volume at 0 the client plays no jingle, and live then mostly sends no song until the player enters another music
area or map square. That is what the quest recordings of revision 243 with no volume sent show (32902c15, ticks 33468 to
33488), and says nothing about a player who can hear it.

A new area's song waits while the scroll or a talk after it is open. a3ea7b13 is moved to another square at tick 2725 with
the scroll up and has its song at 2739, on the tick the scroll closes. bddf4815 (Horror from the Deep) is moved at 2552,
goes from the scroll into a talk at 2614, teleports out of that at 2618 and has the square's song at 2621
(`PlayerSession.holdAreaMusicForWindow`). Only the music waits: an area entered meanwhile unlocks its tracks at once.

## The rating box

Interface 983 (`quest_rating`): the quest's name (983:2), "How would you rate this quest from 0 to 5, with 5 being the
highest?", the numbers (983:5 to 10), "Don't ask me this again" (983:11) and Close (983:14). Varp 6239 names the quest by its row in the
cache's quest table (580bbfa5 tick 17271: 13, Client of Kourend).

- **Closing** the box closes the scroll and the other way round (ec0ac4a8 tick 5024), and walking away closes both.
  A number closes them too (client script 3738). The official client sends IF_CLOSE first and the button second: the button
  counts within a tick of it, once, and closes no other window. With a scroll that has no box it does nothing.
- **A quest that goes on** once its scroll is closed goes on after either button. A new one uses
  `afterCompletionScroll(player, run)` (`QuestRuntime.js`), or it takes the chatbox from the box.
- **"Don't ask me this again"** is All Settings' "Show quest rating prompts" ([settings](settings.md)). The box stays
  open, and the next quests don't bring one until it is turned back on.

## Ours

No source shows these:

- The number a player picks is not kept. In the 40 ticks after the first box of each of the 110 recordings with one, no
  number is clicked.
- Poison and venom stay. No recorded player had either.
- A player who walks off from the scroll of Horror from the Deep misses the talk after it. The Fremennik Isles' choice of
  combat skills waits with Mawnis Burowgar then. (Live asks for those skills during the last talk, before the scroll:
  41540016 ticks 8056 to 8070.)

## Not sent

The recently started and completed quests (varps 6230 to 6234, 6237 and 6238), which sort the quest list by "recent",
client script 4871 `[0]` (`quest_highlight_setup`) and varbit 12393 (`busy`).
