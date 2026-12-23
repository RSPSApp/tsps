---
quest: Death on the Isle
key: death_on_the_isle
status: passed-with-issues
tested: 2026-12-08
tester: agent
model: claude-opus-5-5
commit: 6f4fba8fae
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Death on the Isle

A fresh account played the whole quest headless, from Patzi to the stage and the wrap-up, with the
rewards, repeat talks and a relog checked. The behaviour follows two local RSProx recordings of full
runs (1106, revision 237, and 1695, revision 226) and the
[Wiki](https://oldschool.runescape.wiki/w/Death_on_the_Isle). The recordings play every scene in an
instance; here the same world tiles are used.

## Findings

- **fixed** Before the quest Adala points the player at Patzi, as [her page](https://oldschool.runescape.wiki/w/Transcript:Adala)
  has it. Constantinius, Cozyac, Xocotla and Pavo have no line there in the Wiki or the recordings and stay silent.
- **open** Pickpocketing never fails. The Wiki has the failure lines, but neither recording fails, so
  there is no rate to copy.
- **open** The window squeeze gives no Agility XP. The recording shows a small amount on each squeeze,
  but the league multiplier makes the base amount unclear.
- **open** When the guests call out during Adala's fight is a guess (60% of hits, any watcher). The eight
  lines are from the recording.
- **open** The player "loses" Adala's fight at 10 HP or less. Neither recording loses it.
- **open** The theatre stairs land on 1478,2926. Both recordings land on 1478,2928, which is blocked in
  our collision map, so the next tile on the recorded path is used.
- **open** The "A Matter of Intrigue" music unlock, the cupboard line and repeat accusation menus are
  not done.
- **fixed** Scene changes use the recorded fade timing: a fade started from dialogue moves three ticks
  after the fade out and fades in a tick later; a fade started by clicking a loc moves two ticks
  after it (1106: arrest 6237 → 6240/6241, cellar stairs 6381 → 6383/6384). They land on the recorded tiles: cellar 1446,9338, cellar stairs 1450,2938, backstage
  1468,9328, and the stage 1472,2929. The case-file step fades without a move, as recorded. Afterwards
  the arrest-room door lets the player walk out (before, the player was stuck in the room).
- **fixed** The arrest takes the tray out of the player's hands (1106 tick 6240).
- **fixed** The window squeeze plays its animation (828) and sound, then moves a tick later. The wine
  scene plays the player, loc and map animations and the sound, and the broken-glass box opens three
  ticks later. Pickpocketing plays the animation (881) and sound and gives 10 Thieving XP.
- **fixed** The loose rocks are agility moves with the recorded animation (4435) and sound. The first
  pair sets stage 36.
- **fixed** The body inspection and the bookshelf are message boxes. The evidence, the crate (poison
  273) and the costume rack (stained costume 29916) are item boxes. Before, all were chat messages.
- **fixed** Adala's masked actor gives way to the boss on her tile, and she yields at 1 HP, as both
  recordings show. The guests watch in their spectator forms (13844-13850), call out, and change back
  after the fight.
- **fixed** On stage the prop sword is wielded. The swings, blocks (425), hits, sounds and Naiatli's
  fall (9101) follow 1106 ticks 6889-6955.
- **fixed** On exit the held gear comes back as it was, the stolen uniform included, and quest-only
  items stay behind (1695 tick 7019).
- **fixed** The Costumer asks about a clue only once it has been found (1695 tick 6843). A repeat talk
  opens with "Yes?", the menu leaves out the question just asked, and its exit reads "I'm going to keep
  looking around." (1106 ticks 6807-6842).
- **fixed** The crate holds poison once the Costumer has been met. Both recordings search it first and
  find the poison; before, it needed the bookshelf and rack.
- **fixed** The refusals match the Wiki: the cellar stairs before and after the wine, the guest and
  theatre entryways, and "Shouldn't you be on stage?".
- **fixed** The quest NPCs stand on the recorded tiles. The second Head Butler (14087) is removed: in
  OSRS it is in the instance, and here it stood beside the first.
- **fixed** `doti_final_fight` (varbit 11258) is re-sent on login (2026-11-03 audit; 1695 leaves it
  at 6 after completion).

## Runs

### 2026-12-08 · agent · claude-opus-5-5

- **Start:** fresh account with all skills 99, Children of the Sun complete, invulnerable, a bronze
  shortsword and iron platebody worn and 500 coins held. It was placed by Patzi at 1414,2936 with
  `::tele`; every later move was `travel_to` or a click.
- **Recordings:** local RSProx 1106 (revision 237, ticks 5949-6964) and 1695 (revision 226, ticks
  5884-7030), both full runs. Instance tiles were mapped to world tiles by matching locs in the
  cache map.
- **Route:** Patzi (2, 4), the window and wardrobe (6), Patzi and Adala (8, 10), the Head Butler (12,
  14), the guests and Patzi (16), the cellar wine (18, 19) and the body (20, 21, 22), the clues, the
  guests and Hutza (24, 26), the four pickpockets, the evidence and Stradius (27, 28), the
  accusations and Adala's fight (30, 32), the departure (33, 34), the rocks (36), backstage (38, 40),
  Naiatli named (42), the stage fight (45, 49) and the wrap-up (50).
- **Found and fixed in the run:** the arrest-room door kept the player in the room; the duplicate Head
  Butler at the staff entrance; the evidence, body and backstage boxes shown as chat messages; the
  Costumer offering clue questions before the clues were found; the spectators not calling out or
  changing back (a transformed NPC reports its form's id).
- **Checked:** every fade landing, the tray removed at the arrest, the case file with no move, no
  duplicate actors upstairs or at the theatre, Adala yielding at 1 HP, the prop sword on stage, the
  exit at 1444,2934 with the gear back (shortsword and uniform worn, platebody and coins held).
  Thieving +40 from the pickpockets. Rewards: +10,000 Thieving, +7,500 Agility, +5,000 Crafting.
- **After:** Patzi's post-quest talk, the Head Butler's equipment menu (bird mask given), and a relog
  at stage 50 with the items kept.
- **Tests:** `server/tests/qh728-q016.test.cjs` (10/10) and
  `server/tests/p2p-varlamore-group-2-parity.test.cjs` (79/79).
- **Not checked:** visuals, audio and camera in a real client.

### 2026-11-03 — capture/source audit

- **Capture:** [RSProx 1695](https://rsprox.net/download/1695), revision 226.1, world 367,
  `rsprox-1695.bin` size 2,503,774, SHA-256
  `12A97E68C11480256C828A63B780A04CCDD676066D11F901046D8DD1192DFA80`.
  Start `RunClientScript` at tick 5882, line 95871; stage first set at tick 5884, line 95896.
  Completion message at tick 7030, line 124690. Relied on lines ~95870-124730.
- **Wire:** varbit 11210 `doti` in varp 4401 bits 0-6. Captured stages:
  `2, 4, 6, 8, 10, 12, 14, 15, 16, 18, 19, 20, 21, 22, 24, 26, 27, 28, 30, 32, 33, 34, 36, 38,
  40, 42, 45, 49, 50`.
- **Auxiliary bits at completion (capture):** met/pickpocket/investigated/questioned/clue flags
  all `1`, `adala_fight_outcome=1`, mask assignment `1`, final fight **6**, backstage clues and
  chats `1`, final-accusation intro `1`, accusations `0`.
- **Rewards observed by the fixture:** 2 quest points, 10,000 Thieving, 7,500 Agility and 5,000
  Crafting XP, no duplicate on repeat completion. The fixture's final-fight bit stayed 0 because
  the command path did not play the staged finale; the unit test covers the natural attribute=6
  login.
- **Not checked:** a full native playthrough, the villa/theatre scenes, Adala's real fight, the
  backstage clue chain, the staged finale, held-gear return, visuals and audio/jingle parity.
  The earlier live 0→50 run recorded in `docs/p2p-varlamore-group-2-parity.md` is not revalidated
  here.
- **Quest Helper:** bridge unavailable; pinned source
  `06da90f982518a093f2fe1c9cfac5547fa7053d3` uses `DOTI_FINAL_FIGHT >= 6` for the downed state.


## Owned bookshelf input follow-up · 2026-12-09

Issue #7571: the backstage shelves were already replaced for the player during stages 36–39,
with Search supplied by their active cache form. The browser correctly sends the placed
multiloc ID (`54734`), but owner-only object lookup accepted only the resolved form
(`54726` or `54727`). The click therefore stopped before routing or the quest handler.
Owner-only lookup now accepts either the visible placed object or its active form; a hidden
form, another player's object and a stale former form remain unavailable.

The two shelf placements, access masks, collision and quest Search handler are unchanged.
This repairs the bookshelf input boundary; it does not claim that all observations in #6291
have been reproduced or resolved. Cache revision 242 supplies the IDs and Search forms;
the expected packet ID is also the current browser scene/menu contract, rather than a new
quest-specific interaction rule.
