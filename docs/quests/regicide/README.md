---
quest: Regicide
key: regicide
status: passed-with-issues
tested: 2026-12-08
tester: agent
model: claude-opus-5-5
commit: e840d12a9a
cache: osrs-243
start: fresh
travel: travel_to
---

# Regicide

Rebuilt from the user's whole-quest capture "Regicide" (rev 243.1, one run, ticks 150-4835).
Where the capture is silent, the OSRS Wiki fills in (the quest page and quick guide, Transcript:Regicide,
Transcript:King Lathas, and the pages of the traps, items and furnaces). Anything with neither source is
marked **Ours** below. Dialogue comes from the "Regicide" page of npc-dialogues.json, aligned with the capture
by osrsreboxed-db#198.

## Dialogue and handovers

The opening uses heads 589, 590 and 567 (8085242c t1162–1173 and fd12032a t726–736).
The nine named lines have separate speaker and text checks. Iorwerth's book question uses 589
(8085242c t3271 and bc569379 t5237), superseding the older 588. Koftik's temple greeting belongs
to his own page (2968 t3988). Clicking Arianwyn with the letter open continues the conversation
(8085242c t6124–6125 and bc569379 t8438–8439).

The cave exit message waits for Continue before Idris speaks (8085242c t2140-2143,
bc569379 t4013-4018, f62310d8 t2188-2191). The approach delay runs separately.

**Ours (no public recording of these interruptions).** Arianwyn rechecks the road and the message
until she can speak. Removing her or the King's Messenger ends the interrupted conversation.
A nearby teleport ends the ambush and allows a new challenge inside the exit area.
A stop called off during the crawl leaves the arrival message usable and clears the fade. Local Escape allows another Talk-to.
Closing the still preserves covering menus and prompts. Handovers check the original item and
slot. Moving that item out and back cancels the offer, including the king's message before payment.
Rearranging bank items or sending a rejected drag leaves an untouched offer valid.

The return journeys, expanded ambush, trap and ingredient changes remain outside this pass.
The still heat model is unchanged. The tent move, map-ready and projectile ticks are 5786/5787/5788
in 8085242c, 8087/8093/8094 in bc569379 and 2461/2462/2463 in f62310d8. The server uses a fixed
delay. It does not follow map readiness.

## State

- **Stage:** varp 328 (`regicide_quest`), 0 to 15, in the order the capture moves it:
  - 1: the King's messenger.
  - 2: "Yes." to Lathas (t211).
  - 3: the scouts (t1112).
  - 4: Iorwerth (t1286).
  - 5 to 8: the tracker, the pendant, the footprints and the tracker again (t1385-t1660).
  - 9: the forest guard dies (t1795).
  - 10: into Tyras Camp (t1877).
  - 11: the book (t2235).
  - 12: the catapult shot (t4464).
  - 13: Iorwerth's scroll (t4622).
  - 14: Arianwyn (t4770).
  - 15: Lathas (t4835).
- **Flags:** varp 329, saved as `quest.regicide.varp329`. It holds Koftik's food, down the well, seen guard,
  rabbit given, read book, Chemist chat and the five ingredient chats, had tar, and the spring and bow counts.
  Older saves keep their stage; the old plugin's `bribed` attribute is carried over.
- **The still:** varps 330/331. These are progress and the one-hot pressure, heat, valve and tar fields. They are
  per session, and only "had tar" survives a logout.

## Sources by section

- **Start and end:** capture t150-t211 and t4814-t4835: the start, the hand-in and the completion scroll.
  - Rewards and requirements follow the Wiki.
  - After the quest, Lathas plays the Wiki's after-Regicide variants, with a mourner-gear check.
- **Iban's temple to Isafdar:**
  - The temple doors lead to the Well of Voyage copy (t974-t979).
  - Koftik's food (t984-t1019).
  - The well (t1029-t1031) and the cave exit (t1048-t1089).
  - Idris, Morvran and Essyllt's ambush (t1089-t1112).
- **Isafdar:**
  - The dense forest crossings (t1676-t1692, t1835-t1877).
  - The forest guard (t1696-t1795).
  - The leaves (t1152-t1157, t1501-t1525), the sticks (t1178-t1184, t4272-t4275) and the tripwire
    (t1813-t1822, t4331).
  - The trees: Chop down answers nothing (t1136-t1143).
  - Trap success rates are the Wiki's charts. Walking onto the leaves falls into the pit (Wiki: Regicide).
- **The bomb:**
  - Tar and sulphur (t2086-t2102).
  - The furnace (t2408-t2412). Any furnace works, including Tyras Camp's small furnace (Wiki: Furnace); gloves
    follow the Wiki's list.
  - Grinding (t2455-t2468), the Chemist (t2562-t2599) and the still (t2611-t2831).
  - Mixing and the fuse (t2818-t3217).
- **The catapult:**
  - The bribe (t4374-t4409).
  - The shot, the tent scene and the return (t4418-t4464). The tent's loc changes are in `regicide/data/tent.json`.
- **The ending:**
  - Iorwerth's scroll (t4622).
  - Arianwyn on the road. She holds the player (t4684-t4690), and her letter is interface 463 (t4719-t4781).
  - The letters' Read (Wiki: King's message).

## Ours

- The still's heat and pressure rates. Only its layout and steps are captured.
- The message for the catapult without a tinderbox.
- Koftik's "No thanks." ending with no reply.
- The temple-door exit from the Well of Voyage copy, mirrored from the entry.
- The catapult guard's camp talk before stage 11, and the rabbit taken only at stage 11.
- The quest journal shows only its start and completion pages, as Underground Pass does.
- Talk-to on the ambush's elves at stage 2, after a closed chat: their part of the scene plays again.
- A logout while the bribed guard is away gives the rabbit back; he is at his post on login.
- Where the King's Messenger won't come: instances, the Wilderness and combat. The Wiki's Changes (8 December
  2016) say some places were excluded without naming them. He comes again 50 ticks after his chat is closed early.
- A shot cut short by death or a teleport: once fired it counts (stage 12), before that a loaded bomb is returned, also to a player who carries another. A save made meanwhile has the bomb until stage 12. One made in the tent, which has no way out on foot, has the player by the catapult.
- The king's last line closed by walking off or a logout still completes the quest.
- A teleport, a death or a forced move takes the player out of any talk, and so does another chatbox, a window, a make
  menu or a prompt over it: what was still open leads to nothing. On the king's last line the letter is gone by then
  (t4830); Lord Iorwerth has another. With only a window or another's box over that line, the quest completes once it is
  closed. Each talk and box closes itself alone.
- Iorwerth gives another pendant, book or scroll only when the player has none left anywhere: carried, worn, banked,
  on the ground, in a grave or at Death's Office.
- An item goes from the slot it was used from. Moved or dropped before the step that takes it, no other copy goes and
  nothing comes of it: no quicklime, no guard led away, no shot.
- The forest guard's idle time before he leaves (two 50-tick checks out of combat).
- The naphtha takes the barrel's slot when the pack is full.
- Arianwyn's chat closed early: she stays for Talk-to, and leaving the road ends the scene so coming back restarts it.
- A death or teleport while Idris's challenge, the scouts' part or Arianwyn's line is pending (including nearby teleports): the scene is dropped and starts again on coming back to the cave exit or the road. Ours: no recording or Wiki page covers it.
- After Song of the Elves, the tent guard and the tent door keep their post-Regicide lines: rsprox.net 2972's are not
  in the dialogue data yet.
- Which way through each uncaptured thicket is "in": counted from the cave exit over the map's walkable tiles.
  It agrees with every captured crossing.

## Findings

- **fixed** The Iban's temple doors led to the old temple after Underground Pass, so the Well of Voyage was
  unreachable.
- **fixed** Iorwerth kept the player's crystal pendant. Live takes it at t2198.
- **open** A relog with Arianwyn's letter open replays her talk. The stage stays 13 until her talk ends.
- **fixed** (self-review) At stage 2 the ambush's elves fell through to later quests' pages: Essyllt's moved the
  player to Lletya.
- **fixed** (self-review) Lathas finished the quest at stage 13. The Wiki (Trivia) has him too busy before Arianwyn.
- **fixed** (self-review) 56 Agility was required to start, and to leave through the dense forest. The Wiki needs it
  for neither.
- **fixed** (self-review) The temple door shows its open loc and sound (t976-t977).
- **fixed** (review) The naphtha goes to the first free slot, then the barrel goes (t2804, t2895). A bar that has
  just filled pays out when closed.
- **fixed** (review) The forest's Agility check follows each thicket's inbound direction (t1835 north, t2038 south
  back); the stage-0 start (Underground Pass's Lathas lines) no longer asks for 56 Agility.
- **fixed** (review) The guard by Tyras Camp's entrance counts; roast rabbit bribes; the pendant is taken from the
  bank too and at the hand-in; the northern leaf pit (y 3261-3263) drops the player.
- **fixed** (review 3) Arianwyn comes only to a player carrying the message (Wiki, Trivia), and her chat resumes after
  an early close; the (2302,3214) thicket is crossed in one click from the cave exit; Hining, the camp guards and the
  catapult guard use their own pages after Song of the Elves (rsprox.net 2972); Iorwerth takes the pendant on every
  talk after stage 10 (Wiki).
- **fixed** (review 4) Iorwerth takes the pendant only during the quest, and a worn one as well (Wiki, Crystal
  pendant); a pendant kept past the quest stays.
- **fixed** (review) The messenger comes 4-12 minutes after login (Wiki, Mod Ash); Arianwyn leaves after her last line
  is continued (t4772-t4773); the finished-scene hook no longer catches later quests' elves (Song of the Elves 9014).

## Runs

### 2026-12-08 · agent · claude-opus-5-5

- **Start:** a fresh account with the requirements set once (skills; Plague City, Biohazard and Underground Pass
  completed by command), at King Lathas.
- **Route:** the whole quest, walked from stage 0 to 15.
  - The temple door was broken then, so the run used `::tele` to the Well of Voyage copy twice.
    That door is now fixed and tested, but not replayed in game.
- **Result:**
  - Stage 15, 3 QP, 13,750 Agility XP and 15,000 coins, each paid once.
  - These survived a relog and the offline save.
  - The Arandar gate opens afterwards.
- **Not checked:**
  - Failing the still on purpose.
  - The King's messenger, because Underground Pass was completed by command.
  - Post-quest talk with Iorwerth, Arianwyn and the elves.
  - Short effects such as the portal and the projectiles, because the clips ran at 1-3 fps.
