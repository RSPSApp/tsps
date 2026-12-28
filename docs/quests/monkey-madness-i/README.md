---
quest: Monkey Madness I
key: monkey_madness_i
status: passed-with-issues
tested: 2026-12-17
tester: agent
model: claude-opus-5-5
commit: 4e7bda0ac
cache: osrs-243
start: fresh
travel: travel_to
---

# Monkey Madness I

The quest is played to the end across two watched runs: chapter 1 in the first, then chapters 2 to 4,
the rewards, Daero's training, the repeat talk and a relog in the second. The second run fixed eight
quest bugs, including two soft-locks (the zoo pen and the demon arena) and the mm_main wire values
Quest Helper keys on. A later focused check covered the jail on every approach, the human
exit from Marim and the hangar exit. Open findings are the pronoun placeholders and a core varp
overwrite (#1647). The hangar sliding puzzle was added after those runs (see Findings); it has not
been played in a client.

## Journal

`server/plugins/quests/monkeymadnessi/Journal.MonkeyMadnessI.js` lays the journal out by chapter, as live does.

- **Recorded** (rev 243, one page, opened on landing on Ape Atoll): chapter 1 struck out, and chapter 2 with nothing under it.
- **Quest Helper's texts** (MonkeyMadnessI.java), letter for letter: the five " - ..." items Zooknock asks for, struck out once he
  has them, and "appear to have earnt Awowogei's favour.".
- **RuneScape 3's words** (RuneScape Wiki, "Transcript:Monkey Madness/Journal", which tells chapter 1 in the recorded words): the
  struck stories of chapters 2 and 3, the report to the King and the training. They count as ours until a recording shows them.
- **Ours:** every other line that is still to do.

## Findings

### 2026-12-23 · dead ends and talks

- **fixed** A player who left the zoo's pen without the Monkey minder (a teleport, a death) could never be caught again, so
  could not fetch another monkey. The Wiki says a teleport loses the monkey and sends the player back to the zoo for it.
- **fixed** The rope at the foot of the hole under the crate (4728) lifted the player onto an empty upper floor. It now
  leads up into the eastern building. **Second source only:** LostCity's rebuild of the 2004 quest (quest_mm.rs2).
- **fixed** The rope in the mould's room (4889) led up into the eastern building too. The cache names it
  mm_climbing_rope_bottom_western_warehouse, and LostCity's rebuild lands in the western building, beside its trapdoor
  (2749,2768). No recording has the climb: both whole-quest recordings teleport out. That building's Bamboo Door
  now says "The door is locked." and the trapdoor beside either rope "The trapdoor seems locked from the inside."
  (LostCity); the way out is its ladders, the roof bridges and the temple's ladders.
- **fixed** The arena's four trapdoors, the cracks below them and Bonzara's room went nowhere. The Wiki (Bonzara, Banana
  plantation) says what they lead to and that the gnomes are gone once the player goes down; the landing tiles, the
  messages and the 500 ticks an opened trapdoor stays open are LostCity's (mm_demon.rs2). **Ours:** a player who goes
  back up before the demon is dead finds the squad and a fresh demon, as after a relog there.
- **fixed** Glough only sold the way round the hangar's panel to a player inside the hangar, where he never is.
- **fixed** The Jungle Demon did nothing until the player moved. The Wiki: it "will not move until you do, although it will
  still attack you with Magic".
- **fixed** Lumo's second talk opened as his third, and Garkor offered "I've lost the sigil." to a player holding it.
- **open** Eight of Daero's lines are missing. They are missing from the generated `npc-dialogues.json`, so that is the importer's.

### 2026-12-22 · checked against a second whole-quest recording (rsprox.com, rev 243)

Two normal-world recordings play the whole quest: 317dacf489ae4a2db13f59e894d3a491 (called A here) and
c083e0bca0444119b7e065a14d8b64d3 (B). A starts on the same tick as local 1003132, so it is probably the
recording the quest was aligned with; B is independent. What changed:

- Zooknock falls silent for four ticks before each spell, then the light on him (spotanim 160), the sound and the
  item box come together (A 3186-3190 and 6557-6561, B 3393-3397, 6948-6952, 7129-7133 and 7201-7205). Clicks on him
  inside the pause do nothing in both recordings (Talk-to at A 6558 and B 6949, a talisman used on him at B 7132 and
  7204), so the player is held for it. No public recording has a walk or a teleport there: that they are dropped too is
  ours. The spell doesn't depend on the talk: it is also cast when something else takes the chatbox. A player who left
  with everything handed over but before the spell gets it at the next talk (ours).
- The amulet's items come with their box (A 3190, B 3397), or at once at a logout before it (ours). A greegree is only
  shown by its box. The first enters the pack on the landing after the cutscene (A 6673, B 7065), a later one as
  Zooknock's last line closes (B 7149 and 7223); his three lines after the box now follow a later one too (B 7137-7149).
  Ours, as no public recording has it: a player who leaves between the box and the end of the talk, in whatever way, or
  whose pack is full at its end, is owed the greegree. It is saved, the next talk picks up at the box, and it comes at
  the end of that one. After Monkey Madness II, Zooknock hands over one he still owes at the Stronghold.
- The tunnel's hits play the player's own hurt voice, 518 to 521, not always 521 (A 2600-2838, B 2841-2943).
  In monkey form it is still always 521, as before: neither recording has a tunnel hit in that form.
- The mould crate sounds as the dentures' does (dentures A 2130, mould A 2182 and B 2294).
- All five banana trees in Marim empty. Three gave bananas without end: 2742,2797 (B 5139-5154), and 2741,2795 and
  2744,2792, which follow it and the Wiki (Banana tree: five bananas); no public recording read picks from those two.
- The Jungle Demon's waves fly 206 client ticks from eight tiles away (B, all 40 casts, 9260-9494) and 186 from seven
  (A, all 56 casts, 8782-9112), both landing after six ticks. Every other distance keeps 186: none is recorded.
- The completion scroll shows the monkey and live's five reward lines (A 9350, B 9760).

"You pick a banana." is a game message without a sound on these trees (B 4861-4877); on Karamja's it is spam.

Open: an emptied tree was full again after 499 ticks (B 4877 to 5376), ours takes 500; B has two roof shakes 14 ticks
apart (2884 and 2898), ours come 20 to 30 apart; the demon and the squad arrive on other tiles in B than in A, ours
always use A's; the final battle's curtain rises 10 ticks after the landing in B and 6 in A.

### 2026-12-17 · aligned with a whole-quest capture (rsprox local 1003132, rev 243)

One recording covers the quest from the King to the reward. The quest was aligned with it and then
played from a fresh account to the end by an agent that used only client actions (Quest Helper's
route, no stage setting or teleports), with relog and offline save checks. What changed:

- Chapter 1: the King's, Caranock's and Daero's recorded wording (osrsreboxed-db capture source), the
  quest start message with mm_main 1 (tick 319), the shipyard gate walking the player through on the
  tick the step is taken, and a lost seal handed out again with the start page's box.
- Gliders and Karamja: the recorded cutscenes, the gliders unfolding after the puzzle.
- Ape Atoll: the jail guards patrol on the recorded path and catch a human; the posted Monkey
  Archers shoot from their posts and never follow (0 walk updates for them in the recording);
  the bamboo ladders send "You climb up/down the ladder." (ticks 2586-8048);
- Zooknock takes each amulet part and each talisman or remains as it is handed over (ticks 6525 and
  6541), and the second item has its own hand-over box before his praise.
- The Monkey minder introduces himself once and then opens his menu (with the quest's two extra
  options while it runs); Muruwoi's line follows the delivery; Bunkwicket and Waymottin are busy
  during the quest (Wiki; not recorded).
- Chapter 4: sigil, shake, statue pan, the squad, the fight and Garkor's line; a relog mid-battle
  resumes it, a death goes to Death's Office.

Open: Zooknock's praise varies live ("Nicely done.", "Excellent.", "Good work.", "Well done, human.")
where the Wiki gives one; the King's words for a lost seal are missing on the Wiki; the Monkey
Archer's damage (shared monster data) is high for a low-level human.

### 2026-12-12 · partial #6614 teleport correction

Any teleport that lands ("teleport:landed") now removes the zoo monkey from the inventory: the
[Wiki's Monkey page](https://oldschool.runescape.wiki/w/Monkey_(Monkey_Madness_I)) says "Using any
form of teleportation will cause the monkey to vanish". A zoo monkey hands out another while the
quest still needs one. No message is sent: none is recorded. Refs #6614 (item 9).

### 2026-12-09 · partial #6614 banking correction

The zoo monkey (4033) cannot be newly deposited through the bank or deposit box, as the
[Wiki's Monkey page, revision 15381016](https://oldschool.runescape.wiki/w/Monkey_(Monkey_Madness_I)?oldid=15381016) states.
The existing quest-owned item-deposit policy refuses it without changing generated item data.
Ordinary deposits still work, and legacy banked monkeys can be withdrawn; no saved bank history is deleted.
Focused checks use the real Bank and registered deposit-box handlers, including mixed bulk deposits, drag,
legacy tab/search withdrawal and repeated deposit refusal. The generic refusal text is the repository's
unbankable-item message, not a recorded Monkey-specific line.

Refs #6614 only: this is the banking boundary for item 9. Teleport loss was added later (below).
The chapter plaques, gorilla patrol, Monkey's Aunt and other reported scenes/map/dialogue gaps remain outside
this repair. The RFD/Awowogei blocker was addressed separately by [#7122](https://github.com/RSPSApp/tsps/pull/7122).


Newest first. Nothing is filed as an issue yet; the fixes are in this branch's PR and #1645.

- **fixed** The hangar Teleportation Device (4868-4870, Operate) did nothing. It is the hangar's
  exit (wiki): it now lands the player south of the Gnome Ball field at 2393,3466.
- **fixed** A human could not leave Marim except by the gate or a teleport: the south-east Bamboo
  Ladder (4743/4744) climbs from plane 0 straight to plane 2, so the Ladders plugin found nothing
  above it, and End of bridge (4745, Jump off) had no handler. The quest now owns both ends of the
  ladder and the jump, with the landing tiles from Shortest Path's transport rows.
- **fixed** The jail happened only once, and the Bamboo Gate let a human through. During the quest
  a human is now knocked out and jailed on every approach up the valley or click on the gate (the
  wiki's guide: "placed in the jail cell again"); only monkey form passes. Each catch is counted
  for Lumo's sent-back lines, his 10/15/20/50/100-times lines and the one-time stuffed monkey
  (3169). As exported those count lines sit after a random block that ends every option, so the
  plugin plays the matching count's condition, or the random block, on its own.

- **fixed** King Narnode's repeat talk after the quest played The Grand Tree's generic line. The
  plugin handed Narnode to Monkey Madness II whenever The Grand Tree was complete, which is always
  true here, so the "after Monkey Madness I" talk was unreachable. It now yields only once Monkey
  Madness II has started.
- **fixed** The Jungle Demon arena had no way out. In live the whole 10th squad is summoned and
  Zooknock teleports the player out. Only the demon was spawned, so after the kill the player was
  stuck. Garkor (1434) and Zooknock (1442), the final-battle NPCs, are now summoned with it and play
  the battle and after-battle talks. A login back in the arena summons them again.
- **fixed** Zooknock's and Bonzara's teleport out of the plantation landed at 2805,2786, on the
  atoll's east side. The Wiki (Bonzara) puts it in the north-western jungle, near snakes and
  spiders; it now lands at 2712,2777 among those spawns. No recording has this teleport, so the
  exact tile is ours.
- **fixed** The first sigil teleport played "the final battle begins... again!". The shake message
  set the used flag before the transcript's first-time check.
- **fixed** A player caged in the Ardougne Zoo monkey pen could not leave. The minders walk outside
  the fence, the pen has no gate, and talking to one said "I can't reach that!". A caged player now
  reaches a minder across the fence.
- **fixed** The Bamboo Gate (4787/4788 at 2719-2722, 2766) moved the player along the gate row and
  could wall them in at 2718,2766. It now crosses at x 2720, between 2720,2765 and 2720,2767, as the
  live transport data does.
- **fixed** The temple trapdoor (4879 at 2807,2785): the shared Doors plugin took its Open and
  swapped in the open trapdoor (4880) a tile east, where Climb-down was out of reach. The quest now
  claims the Open through `door:toggle` and drops the player into the temple dungeon.
- **fixed** The denture building's south doorway (4710 at 2764,2764) did nothing. Its open leaf
  (4711) has no name, so Doors can't pair it. The quest now passes the player through, both ways.
- **fixed** mm_zooknock (varbit 127) never reached 5. The plugin matched only half of Zooknock's
  "Garkor had long decided..." line. The route test fed it the same half line, so it passed.
- **fixed** varp 365 (mm_main) carried the plugin's own stage numbers. Quest Helper keys on the live
  values (3 chapter 2, 4 the zoo, 5 the sigil, 6 back to Narnode, 9 complete), so its step was wrong
  from chapter 2 on ("Return to King Narnode" while on Ape Atoll). Saved stages are unchanged; a
  `varpValue` mapping sends the live value. Where live moves 1 to 2 inside chapter 1 is not recorded
  (saved stages 3 to 6 send 2).
- **fixed** Daero's Travel option in the Grand Tree always played the in-hangar "How do I leave?"
  line, so it never took the player back to the hangar. Outside the hangar it now plays his
  "return to the hangar?" talk.
- **open** Core: mounting the magic tab sends `SPELL_UNLOCK_VARPS`, which writes varp 365 =
  0x7fffffff (for the Ape Atoll Dungeon Teleport). Unwielding the greegree did that mid-quest, so
  the client saw the quest as complete until the next login. Not quest code (`PacketSender`); #1647.
- **open** Transcript pronoun placeholders show literally: "[He is/She is/They are]" in Daero's
  hangar briefing, "[him/her/them]" in Waydar's Lumdo menu and in Caranock's line in the chapter 4
  cutscene. Shared dialogue runtime or dumper.
- **fixed (source and test level, not played in game)** The hangar sliding puzzle. Operating the
  Reinitialisation Panel after Waydar's task opens the 5x5 puzzle on `trail_slidepuzzle` (cache
  interface 306, whose CS2 688 calls 690, which picks the inventory by varp `if1` (261): 7 draws
  inventory 221 `reinitialisation_inv`, and the panel sets `if1` to 7; pieces are the
  objs `reinitialisation_01`-`24`, which cache enum 1872 lists in piece order and enum 1873 inverts;
  inventory 221 is the one RuneLite's Puzzle Solver reads); stage 5 comes when
  the last piece slides home. Evidence: Wiki "Monkey Madness I" ("similar to the puzzle boxes"),
  the cache, and since 2026-12-22 recording A (opened at tick 1049, closed by the last slide at 1275).
  The scramble (a puzzle box's 101 random slides) is inference. Test: `server/tests/monkey-madness-hangar-puzzle.test.cjs`.
- **open** Zooknock's first talk repeats its opening three lines. The Wiki transcript has the same
  repeat, so the export is faithful to it.
- **open** `travel_to`: the Grand
  Tree's Tree Doors (1967/1968) and the Stronghold gate (190) came back `blocked` even though the
  doors were already open and walkable. It has no route out of the mould cavern or from the dungeon
  to Marim, since ropes and dungeon ladders aren't in its data. Its legs name the Grand Tree ladders
  by their live ids, which differ from the data ids (matched by name).
- **open** `travel_to` returns `no-route` for the Tree Gnome Stronghold, since it needs a spirit
  tree, glider or teleport (from the first run).

## Runs

### 2026-10-31 · agent · claude-opus-5-5 (focused)

- **Start:** a fresh headless account set to stage 7 with the quest command and placed on Ape Atoll
  with `::tele` (diagnostic positioning, not a playthrough), on the branch stacked on #1645.
- **Checked:** the first valley approach jails with the newcomer line; after picking the lock, the
  south-east ladder climbs to 2803,2733 (plane 2) and the bridge jump lands on 2806,2724. A second
  approach jails again with a random sent-back line, and so does a human opening the gate from
  inside Marim. Wielding the greegree, the gate opens to 2720,2765. In the hangar the Teleportation
  Device lands on 2393,3466. The count lines and the stuffed monkey are covered by the route test.
- **Not checked:** the denture house's light floor (in live it sends the player back to jail), the
  guard patrol and the Monkey's Aunt, a jailing after the quest, and a watched client.

### 2026-10-31 · agent · claude-opus-5-5

- **Start:** checkpoint from the first run: Tester at the Lumdo landing on Ape Atoll, varp 365 =
  7 (saved stage 7), 7 quest points, all skills 99, inventory Gnome amulet and Gnome royal seal.
  Declared setup: a gold bar, a ball of wool, 5 bananas, 10 sharks, Varrock teleport runes, one
  Monkey bones (the ordinary Karamja monkey drop; the Monkey Archers here drop ninja bones), and
  `::infhp` as a combat aid. No `::tele`.
- **Route:** valley to the knock-out and jail, Lumo's talk, pick-lock out, Garkor (mm_garkor 2). The
  denture crate, the hole crate down to the mould cavern, the mould crate, the rope up. Varrock
  teleport, the Grand Exchange spirit tree to the Stronghold, Daero's Travel to the hangar, Waydar
  to Crash Island, Lumdo to Ape Atoll, the dungeon ladder down to Zooknock. Dentures, mould and gold
  bar handed over, the enchanted bar returned. Through the Bamboo Gate, the temple trapdoor, the bar
  on the wall of flame, the amulet strung and worn. The monkey child (uncle, bananas, toy) gave the
  talisman. Back out through the gate to Zooknock: talisman and bones gave the Karamjan greegree and
  the Caranock/Waydar cutscene (varp 365 = 4). Varrock teleport, spirit tree to the Battlefield of
  Khazard, walked to the Ardougne Zoo: caught by the minder as a monkey, the zoo monkey into the
  pack, the greegree off, out through a minder. Walked back to the Stronghold and flew Daero,
  Waydar and Lumdo to Ape Atoll. Garkor disguised (mm_garkor 3), the Elder Guard, the west
  watchtower and bridge to Kruk, Kruk to the throne room, Awowogei twice (varp 365 = 5). Garkor's
  chapter 4 cutscene, the sigil (mm_garkor 6), the sigil worn to the arena. The Jungle Demon took
  ordinary hits, then `set_npc_hitpoints` lowered it to 5 and combat finished it (varp 365 = 6).
  Garkor, then Zooknock's teleport out. Varrock teleport, spirit tree to the Stronghold, Narnode.
- **Result:** completion on Narnode's report: varp 365 = 9, quest points 7 to 10, 10,000 coins and 3
  Diamonds, no XP. Quest Helper reports FINISHED and agrees with the cache's completion value 9.
  Repeat talk to Narnode: no second reward. With the fix it plays the "after Monkey Madness I" talk
  and the "requirements to start Monkey Madness II" message. Daero's training (strength and
  stamina) gave +35,000 Strength and Hitpoints and +20,000 Attack and Defence, set varp 365 = 10,
  and refused a second claim. Relog by the user: stage 10, quest points 10, XP and inventory
  unchanged, and the offline save (written on logout) holds them. Quest Helper's step was right
  from the first fix onwards.
- **Fixes re-tested in game:** Daero's Travel, the temple trapdoor, the Bamboo Gate, the minder
  across the fence, the arena squad (restored by the login after the restart) and Zooknock's way
  out, the Narnode repeat talk. The Zooknock varbit and the sigil first-time line are covered by the
  route test only. This account had passed both points before those fixes loaded.
- **Not checked:** the hangar sliding puzzle in a client (added later, source and test level only), Glough's 200,000-coin skip, the
  monkey's aunt and the lost-toy talks, the attack-and-defence training choice, Bonzara, a lost
  sigil from Waymottin in game (the route test covers it), teleporting with the monkey, and the
  Quest Helper overlay in a client.

### 2026-10-31 · agent · claude-haiku-5-5

- **Start:** the Tester account was at a plain spot with all skills at 99 and melee max gear from setup commands. The prerequisites The Grand Tree and Tree Gnome Village were not finished, and Narnode refuses to start the quest without them. They were set complete with the quest command as declared setup. Then the account was placed at Narnode's tile with `::tele` before the quest's first step. Quest points went from 0 to 7 from the prerequisites.
- **Route:** from Narnode, up the Grand Tree ladders (objects 4458, 56233 and 56232), a glider from Captain Errdo to Gandius, the shipyard gate, G.L.O. Caranock. Back to Ta Quir Priw by glider, down to Narnode. Up to Daero, the blindfold to the hangar, the Panel, the hangar glider with Waydar to Crash Island. Lumdo, Waydar's convincing menu, then Lumdo's boat to Ape Atoll.
- **Result:** the quest varp 365 (`mm_main`) reached stage 7. Stage 1 gave the Gnome royal seal (item 4004). Stage 3 gave Narnode's orders (item 4005), which Daero took at stage 4. Stage 5, the panel, and stage 6, the Crash Island landing, were both recorded. Quest points stayed at 7 because the quest is not complete. The Gnome amulet (item 589) was in the inventory after the prerequisite quests were completed, probably their reward.
- **Not checked:** chapters 2 to 4, quest rewards, the repeat talk to King Narnode after completion, and a logout and login persistence check. The server was restarted once, so Tester went through a relog, but no explicit logout check was run.
