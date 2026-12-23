---
quest: King's Ransom
key: kings_ransom
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# King's Ransom

No native playthrough recorded; natural completion pending.

## Findings

- **The jail's ladder leads to the keep.** Climb-up on `kr_underground_jail_ladder` (25663 at 1887,4269,0) left the
  player on plane 1 over the jail, with no way out but a teleport: the cache places the same ladder there too, so Ladders took it for
  the other end. It now lands beside `kr_underground_jail_laddertop` (25662 at 1696,4262,0) on the keep's ground floor
  (`loc-teleports.json`). Found by a player on a live TSPS world.
  The pairing comes from the cache and [Quest Helper](https://github.com/Zoinkwiz/quest-helper/blob/master/src/main/java/com/questhelper/helpers/quests/kingsransom/KingsRansom.java);
  no RSProx capture of either ladder was found (rsprox.net, 2026-12-22), so the exact landing tile and the timing are
  inferred. Test: `server/tests/loc-teleports.test.cjs`.
- **The keep's ladder does not lead back to the jail.** Climb-down on 25662 answers "Why would you want to go back to
  jail?" ([Wiki transcript](https://oldschool.runescape.wiki/w/Transcript:King%27s_Ransom), "Attempting to go down the
  ladder"). For a short while it led down (#9601), and before that it did nothing. A player who has to return to the cell
  does so by the Camelot gates. The Wiki gives the line no condition, so it is the same at every stage. Test:
  `server/tests/kings-ransom-cell-door.test.cjs`.

- **Partial fix for [#8835](https://github.com/RSPSApp/tsps/issues/8835).**
  The [reporter's walkthrough](https://youtu.be/CjuSY543Scc?t=144) shows entry through the
  east window. Cache revision 243 places the wall between (2748,3577) and (2747,3577).
  The [transcript](https://oldschool.runescape.wiki/w/Transcript:King%27s_Ransom?oldid=15389571)
  supplies the locked-door message, Pierre's lost-thread branch and Donovan's testimony.
  The plugin keeps the front doors locked from quest start through completion. The precise
  unlock stage has not been confirmed by a packet capture.
  The [trial footage](https://youtu.be/CjuSY543Scc?t=285) shows the judge returning to witness
  selection. The [quick guide](https://oldschool.runescape.wiki/w/King%27s_Ransom/Quick_guide?oldid=15173607)
  allows any witness to rebut the thread. Two recordings show Mary's answer
  ([6:28](https://youtu.be/USeqrx3FaB0?t=388), [7:34](https://youtu.be/UJz9ZfF3uCY?t=454)).
  The other four witnesses use a shortened defence argument until their replies are known.
  Physical witness staging and other missing testimony remain incomplete.
  The window and trial tests use server packets with quest state supplied. Neither covers
  a full playthrough or visual verification on the web client or RuneLite.

- **The trial is staged (follow-up to [#8835](https://github.com/RSPSApp/tsps/issues/8835)), played on a local server.**
  No rsprox recording of the trial was found (rsprox.net, 2026-12-21: the prosecution's three game messages,
  "Are you sure you are prepared for court", NPC 4333 and loc 26123 all return nothing), so it follows cache
  revision 243 and the [reporter's video](https://youtu.be/CjuSY543Scc?t=285):
  - **Where the player stands.** `kr_court_invis_loc` (25829) stands on every tile round (1821,4271), and the
    defence's desk (26044) is north of it, so that is the one tile the cache leaves for the player. The video
    shows the player there for the whole hearing. Nothing in court is walked to: the judge, the witness, the
    Prosecutor, Anna and the gate's Exit are all used from that tile.
  - **The cast.** Anna (4220) on the next tile east, the Prosecutor (4337, no spawn before this) at the other
    desk, and the witness stand `kr_court_witness` (4338) in the box east of the judge, each shown to the one
    player. Those three tiles are read off the video, not captured. The stand is a multinpc on varbit 3907:
    0 is nobody, 1-6 are Donovan, Pierre, Hobbes, Louisa, Mary and Stanford.
  - **Calling a witness.** The judge's menu now plays only "The defence calls...". The servant then takes the
    stand with `kr_smoke_puff_player` (spot animation 1180, the quest's one smoke puff; the id is matched to the
    video by its cache name) and says nothing until spoken to: "Talk-to Pierre" then "What's your name and
    occupation?" ([4:59](https://youtu.be/CjuSY543Scc?t=299)). Calling another servant replaces the first, and
    the stand is empty after the verdict ([5:47](https://youtu.be/CjuSY543Scc?t=347)).
  - **The room's reaction.** Each credited rebuttal has the jury say "Why, that's a very good argument."
    overhead ([5:04](https://youtu.be/CjuSY543Scc?t=304), [5:41](https://youtu.be/CjuSY543Scc?t=341)) and each
    jury loc play its own `kr_jury_nodding_group` (6904-6907); the judge's "Order! ORDER!" plays
    `kr_judge_hammering_order` (6899). The remark holds two ticks before the judge speaks, which is this
    server's choice. The `Jury` dummy (4334) no longer wanders ([npc-spawns.md](../../npc-spawns.md), "The King's Ransom jury").
  - **Checked on a local server and the web client (2026-12-21):** a full hearing through the verdict, the
    Prosecutor and Anna afterwards, and the gate, by client packets; the cast, the witness in the box with the
    puff, the remark over the jury and the judge's gavel were seen in the client.
  - **Still open.** The camera's cuts to the witness and the jury, the blacked-out minimap and hidden side
    tabs, the fade into court and the verdict's balloons are not played. The cook and the gardener still offer
    only the thread question, the four servants' thread replies are still the shortened argument, and options
    the Wiki transcript has no lines for close the chatbox. The window's timing and the front doors' unlock
    stage are as before.

- **fixed (source and test level, not played in game)** The grail riddle's box selection. The table
  used to play the riddle lines and a "Box 1..9" chatbox prompt; it now opens the cache's interface 390
  (`kr_jewellery_boxes`). CS2 171 draws "Show riddle" / "Hide riddle" and the riddle text; components 9-17
  are the nine boxes (their x positions rise from 23 to 433, so component 8 + n is the nth from the left);
  only the eighth (component 16) has a click script (CS2 67), which is the Wiki's "second last box counting
  from left to right". A wrong box still plays the trap line and teleports to the cave north of Ardougne
  Monastery. Test: `server/tests/kings-ransom-grail-boxes.test.cjs`. No rsprox capture of the interface
  was found (searches for the interface's text returned nothing on 2026-11-11), so that the server runs
  script 171 when Show riddle is clicked, and which side the client starts on, are inference.
- **fixed (issue #6003)** The Camelot castle grounds gate (`kr_camelot_metalgateclosedl/r` 26081/26082
  at 2757-2758,3482) is a pass-through gate, from capture242/911979 ticks
  16536-16541, 17415-17419 and 17539-17543. Open puts inviswall
  38848 (rotation 1) on both gate tiles and the nameless open leaves on the tiles north (26083 rotation 0 at
  2757,3483, 26084 rotation 2 at 2758,3483) with sound 69 (`grate_open`), the player steps across that
  tick, and the closed leaves are back two ticks later, from either side. It used to open like a plain
  double gate and stay open on those nameless leaves, which a client shows no menu for ("Close null" with
  debug ids on). Morgan's hold still sends a held player back to the cell first (`door:toggle`). Test:
  `server/tests/camelot-gate.test.cjs`.
  The timing follow-up opts only Camelot Open into a generic pre-movement object-operation phase:
  after reaching the gate, its opening and one ordinary walking step now share the next world cycle,
  without reprocessing movement or adding a delayed opening. The route remains subject to actual
  busy/death/placement state, teleport identity, target and private-area validity. Item/spell routes,
  explicit destination/approach overrides and other gates retain their existing timing. Queued native
  input through real World turns verifies both directions, restoration, energy, cancellation and
  temporary clipping ownership; this does not claim that other pass-through gates match every capture.
  The gate also retains the Wiki recovery after a trapped grail box: Camelot and Sinclair gate
  dispatch return the player to the cell through the grail/recovery stages. Arthur must receive his
  disguise before Camelot entry becomes ordinary again; completed quests remain ordinary. Real
  queued World tests cover stage65/70 recovery, inventory retention and the return/completion
  boundaries. Native Search on the actual Keep table at (1694,4259,2), then a wrong box and
  Camelot Open, also verifies recovery with controlled travel between locations. The successful
  trap transcript owns its single 5-damage impact and cave teleport; the fallback runs only when
  that transcript is unavailable. Real HitQueue checks cover 99→94, 6→1 and 5→0 hitpoints on both
  paths. These checks are not a full quest playthrough.
- **fixed (source and test level, not played in game)** Picking the cell door's lock takes the player through it. The
  door (25876 at 1904,4273) closes the south edge of its own tile, so a click from inside the cell brings the player onto
  that tile; the crossing then moved them one tile west, still in the cell, and the door had to be opened again. It now
  goes to 1904,4272 from inside and to 1904,4273 from outside. No recording shows this door; a picked cell door in the
  H.A.M. hideout moves the player the same one tile through (rsprox 1723, ticks 8776-8777). Test:
  `server/tests/kings-ransom-cell-door.test.cjs`.
- **open** The lock-picking interface 588 is still not driven: the cell door plays the success message
  directly. Its feedback widgets have no cache script and no capture was found.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q064); PRs: [#1136](https://github.com/RSPSApp/tsps/pull/1136).
