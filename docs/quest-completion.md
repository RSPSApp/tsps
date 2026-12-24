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
4. **The music** stops: song 147 (silence) with no fades (76; Monkey Madness I, c083e0bc, has no song or jingle).
5. The completion jingle, then the scroll.
6. **The rating box** opens in the chatbox (73; not for a rescue or Hazeel Cult's "kind of" scroll).

Hitpoints, prayer and stats are left alone. A quest that ends without a scroll does none of this.

## The music

It stays off where the quest ended and comes back, with no fades, as the player enters another music area or another
map square, the same area's song too: 24 recordings go on long enough to show it. 32902c15 ends in Al Kharid at tick 33468
and has the area's song again at 33488, a tick into the square to the south; 22ca1fc5 stands still for 101 ticks without
music and gets some on teleporting away.

A song that is due waits while a window or a talk is open. a3ea7b13 is moved to another square at tick 2725 with the
scroll up and has its song at 2739, on the tick the scroll closes. bddf4815 (Horror from the Deep) is moved at 2552, goes
from the scroll into a talk at 2614, teleports out of that at 2618 and has the square's song at 2621.
`PlayerSession.silenceMusic` is for any scene that ends this way. A song a plugin starts in the silence plays on. Only the
music waits: an area entered meanwhile unlocks its tracks at once.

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
- A player whose Music tab is on Single keeps the song they chose. The recordings don't show the mode.
- Poison and venom stay. No recorded player had either.
- A player who walks off from the scroll of Horror from the Deep misses the talk after it. The Fremennik Isles' choice of
  combat skills waits with Mawnis Burowgar then. (Live asks for those skills during the last talk, before the scroll:
  41540016 ticks 8056 to 8070.)

## Not sent

The recently started and completed quests (varps 6230 to 6234, 6237 and 6238), which sort the quest list by "recent",
client script 4871 `[0]` (`quest_highlight_setup`) and varbit 12393 (`busy`).
