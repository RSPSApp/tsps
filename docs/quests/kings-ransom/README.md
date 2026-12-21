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
- **open** The lock-picking interface 588 is still not driven: the cell door plays the success message
  directly. Its feedback widgets have no cache script and no capture was found.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q064); PRs: [#1136](https://github.com/RSPSApp/tsps/pull/1136).
