---
quest: Rune Mysteries
key: rune_mysteries
status: passed-with-issues
tested: 2026-12-01
tester: agent
model: claude-sonnet-5-5
commit: 64cf722e3651
cache: osrs-241_2026-10-20
start: fresh
travel: travel_to
---

# Rune Mysteries

The quest was compared with whole live runs and played from a fresh account to completion, the
essence-mine teleport, a relog and a repeat talk. Chat lines, varp 63 and the progress varbits on
varp 3404 (32799 after the package, 32831 after the notes, 32895 at completion, 33151 after the
tower story) matched the recordings. One dialogue branch waits for a dialogue re-import, and
nothing was checked on screen.

Evidence: RSProx recordings 105488 and 105577 (rev 241, whole runs), 105338 (rev 240, a whole run
through the "not interested" branch and the post-quest menus), 105335 (rev 240, the start), 105650
and 105652 (the teleport refused before the quest). These are not on rsprox.net.

## Findings

- **open** After "No, I don't think you are Sedridor." and the proof, "Okay, here you are." plays
  the "I don't seem to have it with me." scene to a player holding the talisman. The dialogue
  dumper links the Wiki's "above" to the wrong branch; fixed there, not yet imported. Talking to
  Sedridor again hands it over.
- **fixed** Wizard Distentor's Talk-to teleport did nothing; only the Teleport option worked.
- **fixed** Sedridor's teleport menu opened before the completion scroll. Live closes the chatbox
  for the scroll and opens the menu when the scroll is closed (105488 tick 825, 105577 tick 1119).
- **fixed** After completion Sedridor offered "I have news on Persten." and "How are things at the
  Temple of the Eye?" to everyone.
- **fixed** After completion Sedridor offered "I found this rather odd gem in my travels." to everyone. It
  needs an air diamond, water sapphire, fire ruby or earth emerald in the inventory
  (Transcript:Archmage Sedridor). Asking about one now shows it in an item box and plays the rest of his
  answer, which stopped at "please give it to me." because the import has no box there.
- **fixed** After the old Wizards' Tower story the menu offered the story again instead of live's
  teleport, who else knows it and "Thanks for the information." (105338 tick 3645).
- **fixed** A wizard's dialogue teleport chanted twice and took two ticks longer than live, and the
  refusal before the quest used other words.
- **fixed** Aubury listed the package below the shop; the tea did not restore run energy.
- **fixed** The quest-start chat line, the chat-head animations, the stage 1 journal, the progress
  varbits 13721-13735 and the scroll's item position were missing or different.
- **fixed** A first talk with Sedridor without the talisman opened with "Welcome back", and two
  lines the Wiki writes twice were said twice.
- **fixed** Handing Sedridor the research notes ended the dialogue on the congratulations step, so the chatbox closed before his follow-up menu. That step now stays open. The menu offers the essence-mine teleport, who else knows the teleport, the old Wizards' Tower, and "I'd better get going."
- **open** `travel_to` from Lumbridge Castle plane 1 to the Wizards' Tower basement, and from the castle ground floor toward the tower ladder at 3104, 3162, returned `no-route`. `plan_route` still found a walk, and hops of about 40 tiles worked. A region `travel_to` has not loaded yet is treated as blocked for the rest of that search.
- **open** `travel_to` Open on Door 12348 at 3207, 3217 did nothing (`blocked`). A retry of the same goal walked around the door.
- **open** `travel_to` back toward the tower used Stepping stone 62412 at 3193, 3344, landed at 3193, 3340, then returned `no-route`. `plan_route` still had a walk. The stone gave 5 Agility XP.
- **open** Wizards' Tower doors 23972 (north door at 3109, 3167 and the inner door at 3107, 3162) are not transports, so `travel_to` cannot reach ladder 2147 from outside. Opening both by hand, then Climb-down, reaches the basement. Basement door 1535 at 3108, 9570 did open once the account was already inside.

## Runs

### 2026-12-01 · agent · claude-sonnet-5-5

- **Start:** fresh account, placed at 3210, 3218, 1 with `::tele` (the only teleport command).
  Baseline: varp 63 = 0, quest points = 0, varp 3404 = 0, empty inventory, 0 Runecraft XP.
- **Route:** Duke Horacio; castle stairs by hand, then `travel_to` to the Wizards' Tower, its two
  doors and ladder by hand; Sedridor ("Okay, here you are.", "Go ahead.", "Yes, certainly.");
  `travel_to` to Aubury. The level 3 account ended up back at the server's spawn tile on that walk
  (not traced; Dark wizards are the likely cause), so `::infhp` was set and the walk redone from
  there. Tea, `travel_to` back, the notes, the scroll, the menu, the teleport, a relog, the mine
  portal and a repeat talk.
- **Result:** varp 63 = 6, quest points = 1, one air talisman, 500 Runecraft XP, varbits 13720-13726
  and 13735 set, 13728 after asking who else knows the teleport. The teleport said its chant once
  and landed at 2913, 4832, 0. The stage 1 journal, read on a second account set with
  `::quest rune_mysteries 1`, matched the recording line for line.
- **Not checked:** anything on screen (chat heads, the scroll, the overhead lines); the tea's run
  energy in game (it was full; covered by a test); lost items, the doubting and refusal branches in
  game (covered by `server/tests/rune-mysteries.test.cjs`); journal text after stage 1, which no
  recording shows.

### 2026-11-02 — agent — Claude Opus 5.5

- **Skipped:** No rsprox database capture covers the quest route. No recording changes varp
  63, and the research package, research notes and air talisman hand-over appear in none;
  Sedridor and Aubury hits are post-quest accounts (varp 63 = 6). Not replayed.

### 2026-10-30 · agent · grok-4.7

- **Start:** fresh account, placed at 3210, 3218, 1 with `::tele` (the only command teleport). Baseline: varp 63 = 0, quest points (varp 101) = 0, talisman varbit 13720 = 0, empty inventory and equipment, every skill 13,034,431 XP. Branched from `acf4a8659da5`. The menu replay is the quest code in `69bc52e8f3ea`. The user watched in their own client.
- **Route:** Duke Horacio, "Have you any quests for me?" then "Yes." (varp 63 = 1, varbit 13720 = 1, air talisman). Castle door 1543 and staircase 16672 down to the ground floor. The tower approach was a walk where `travel_to` returned `no-route`, including around Door 12348. Tower doors 23972, ladder 2147 down to 3104, 9576, basement door 1535, then Sedridor: "Okay, here you are.", "Go ahead.", "Yes, certainly." (research package, varp 63 = 3). `travel_to` in hops to Aubury. "I've been sent here with a package for you." then "I'd love a cup of tea." (research notes, varp 63 = 5). The return used the stepping stone, then a walk. The notes hand-in followed Sedridor's explanation. A later replay set the stage back to 5, used the essence-mine portal (34825) back to 3104, 9571, and handed the notes in again.
- **Result:** varp 63 = 6, varp 101 = 1, varbit 13720 = 1, one air talisman, no quest XP. Chat: "Congratulations, you've completed a quest: Rune Mysteries". The first hand-in did not open the follow-up menu. The replay did, and "I'd better get going." closed it without a second quest point or a second talisman. Repeat talk after the first completion teleported to the essence mine at 2913, 4832, 0 (music "Rune Essence") and gave nothing else. Relog kept the stage, the quest point, the talisman, and the Agility XP from the stepping stone (13,034,431 → 13,034,436).
- **Not checked:** a lost talisman, package or notes, a full inventory, the identity-doubt branch ("No, I'll only give it to Sedridor"), Aubury's tea energy restore and the "Aaah, nothing like a nice cuppa tea!" line, Duke Horacio after completion, the reward-scroll lines, the Quest Helper overlay, kudos at Historian Minas, and the drop trick for extra talismans. Journal text is already known not to match the live packets.

### 2026-10-25 · community (thehardcorenoobs1234) · model not recorded

- **Source:** community report ([#1257](https://github.com/RSPSApp/tsps/issues/1257)); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Not checked:** Single account/run report; no full Quest Helper, recovery, multiplayer, dialogue, event or cutscene parity claim.
