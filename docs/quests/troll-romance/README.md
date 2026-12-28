---
quest: Troll Romance
key: troll_romance
status: passed-with-issues
tested: 2026-11-30
tester: agent
model: claude-sonnet-5-5
commit: c0b8fc599
cache: osrs-242_2026-11-03
start: checkpoint
travel: travel_to
---

# Troll Romance

Compared with a full live playthrough captured with RSProx (revision 242) and played to completion on this server.
Stages, dialogue, hand-ins, the wax, both sled slides, the arena fight, the reward scroll and the post-quest talk
match. The run died twice to the ice trolls and used `::tele` once to recover, so it is not an unbroken fresh run.

## Findings

- **fixed** Completion gave a second, unwaxed sled and listed it on the scroll. Live gives only the experience and
  gems, and the scroll reads "7 Uncut Gems" with the Trollweiss as its picture.
- **fixed** The waxed sled could not be worn. It is now put on with "Ride" as a two-handed item, with its sitting
  stance, and goes back to the pack (or is lost with no room) on leaving the mountain.
- **fixed** The slide jumped between three tiles with crash lines. Both captured slides now run tile by tile with their
  camera shots, lines, sounds and 25 Agility XP each; teleporting is refused on the way down.
- **fixed** The crevasse came out two tiles from the first slope; live comes out further north. The cave entrance
  tile was off, and the tunnel at 2771,10161 did nothing.
- **fixed** Arrg only meleed and appeared at the wrong tiles. He now stands where captured, with a hint arrow, mixes
  swings with thrown rocks, and goes if the challenger leaves, dies or logs out.
- **fixed** Stage changes and hand-ins happened when an option was picked or a conversation opened; they now happen on
  the line the capture sends them with (Aga, Tenzing, Dunstan, Ug).
- **fixed** The wax kept the cake tin out of the recipe; the tin now goes in and comes back when the sled is waxed.
- **fixed** Dunstan's wax questions did not drop the one just asked, "Talk about something else." did nothing during
  the quest, and after it he offered the quest's material hand-in instead of his own menu.
- **fixed** The start sent no "You've started a new quest" message and lines had no captured chatheads.
- **fixed** The spare sled on the first slide down (2804,3785) was the unwaxed one, which can't be ridden. It is the waxed
  one in all five public recordings (rsprox.com 6a2e12566b9e46298af1fce846130f3c, 8fa6a7185b82467daaa48024ce01b99b,
  0fa27169aa2042b38b4e7adc9fb0ff7b, b42dff9d4d424090bf7645134461ba64, 78796958eaa94c7f876c99f2734fd7cf) and on the Wiki.
- **open** "I need a sled!!" is in Dunstan's opening menu instead of the menu after "Talk about a quest.". The Wiki
  page is mis-indented; the fix is a captured correction in osrsreboxed-db, to be imported once it merges.
- **open** The slide that ends in the rocks is not done: the Wiki gives no chance for it and no capture shows it.
- **open** Arrg's occasional hits through protection prayers are not done (no odds known).

## Runs

### 2026-11-30 · agent · claude-sonnet-5-5

- **Source:** the code committed as `c0b8fc599`, run before committing on a working tree over `88fa75d76`, with the
  corrected Dunstan menu swapped into the dialogue data for the run.
  Capture: local rsprox recording of a full playthrough on revision 242, 2026-11-08.
- **Setup:** Death Plateau and Troll Stronghold completed with `::quest`, `::master`, ordinary supplies spawned
  (climbing boots, weapon, food, games necklace, logs, iron bar, rope, bucket of wax, swamp tar, cake tin); one `::tele`
  to Ug before the baseline (varp 385 = 0, 2 quest points).
- **Route:** Ug → Aga → Ug → games necklace → Tenzing → Dunstan (agree, hand in) → wax → climbing rocks, secret door,
  stronghold exit → ice troll cave → crevasse → first slope → flower → second slope → both tunnels → Ug → Arrg → arena
  → Ug.
- **Deviations:** two deaths in the ice troll cave (the sled was replaced by Dunstan both times); one `::tele` out of
  Death's Office to Burthorpe; `::infhp` for the later cave crossings and the fight.
- **Result:** varp 385 0→5→10→15→20→22→25→30→35→40→45; quest points 2→4; Agility +25 +25 +8,000; Strength +4,000;
  1 uncut diamond, 2 uncut rubies, 4 uncut emeralds; no extra sled. Post-quest Ug, Aga, Arrg and Dunstan (new sled,
  wax questions) and a relog checked. A second account state: teleport refused mid-slide, logout mid-slide landing at
  the bottom with the XP, and the sled leaving the weapon slot off the mountain. The sitting stance, camera shots and
  lines were seen in the headless client.
- **Not checked:** a start refused for Agility or Troll Stronghold, the full-inventory flower message, "That's probably
  not a good idea..." on Aga, the sounds, and the elite clue step on the mountain.
