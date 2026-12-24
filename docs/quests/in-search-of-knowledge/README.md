---
quest: In Search of Knowledge
key: in_search_of_knowledge
status: passed-with-issues
tested: 2026-11-29
tester: agent
model: claude-sonnet-5-5
commit: 4bfff9c63
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to (one Arceuus library teleport tablet to leave the dungeon)
---

# In Search of Knowledge

Compared with RSProx recording [1702](https://rsprox.net/database) (revision 226, a whole run of the
miniquest) and the Wiki. The run covered the whole route to the lamp, the post-quest options and a
relog. Eleven of the twelve pages were supplied as setup; real page drops were checked separately.

## Findings

Newest first.

- **open** `travel_to` could not walk out of the dungeon from Brother Aimeri or the temple library (blocked at the west temple door 1802,9957 and at 1820,9945), so the run used a teleport tablet. The temple key is not implemented; whether live offers another walking route is not established.
- **fixed** The tomes had no Read. All three now open the two-page book with live's lines; the temple tome's last spread, never turned to in the recording, is the Wiki's.
- **fixed** Each kill rolled the three tattered pages separately, about three times the published chance of "any page". They are one roll in the drop dump.
- **fixed** A tie for the fewest pages always gave a sun page. It is a random pick among those tied.
- **fixed** A stack of pages went in one at a time. It goes in at once, as far as the tome is short.
- **fixed** The fifth feed showed one line and closed. It now opens the healed conversation and its options.
- **fixed** The miniquest started when "Who are you?" was chosen. It starts as "I'll keep my eyes open." opens.
- **fixed** "The greater good." closed the chat. Live returns to the options.
- **fixed** The used tome left the inventory one Continue early, and stage 2 could be set with a tome still missing.
- **fixed** Completion sent "Congratulations, you've completed a quest". Live sends no chat line.
- **fixed** The bookshelves gave tomes before the miniquest started.
- **fixed** Aimeri answered "I don't know anything about that item" to the egg sac, grubby key, jar of eyes, cudgel, Sraracha, temple coin and temple key.
- **fixed** Logosia's stop and start messages were chat lines, not the box with a moon and a sun page. "Something else." closed the chat instead of going on to her library talk.
- **fixed** Brother Aimeri wandered. Recordings keep him on 1840,9926, facing north in revisions 226-236 and east in revision 243 (923551), which the spawn follows.

Not built, outside the miniquest: Aimeri's temple key, spider silk exchange and cursed altar answers.
No recording shows, so the wording is ours: reading a tome with pages missing (it says what Check
says), adding part of a stack, searching a shelf before starting, and the refusal and sale messages.

## Runs

### 2026-11-29 · agent · claude-sonnet-5-5

- **Start:** fresh account placed beside Brother Aimeri with `::tele` (the only command teleport).
  Declared setup: `::master`, `::infhp`, five manta rays, a knife and a whip.
- **Route:** injured talk; five feeds; "Who are you?"; walked to the temple library; searched the
  empty shelf and the three tome shelves; showed finds to Aimeri; added pages singly and in stacks;
  teleport tablet to the Arceuus Library; used the moon tome on Logosia.
- **Drops:** 79 undead druid kills (hitpoints lowered once each fight began) dropped two pages.
- **Result:** 8393 = 5; 8403 = 1 on "I'll keep my eyes open."; used tome returned as the player's
  line opens, then both others and 8403 = 2 together, then 8403 = 3, the lamp and miniquests
  completed 1, with no completion chat line and no quest points.
- **After:** lamp gave 10,000 Strength experience (Construction asks for a house); stop and start
  set 10245 to 1 and 0; spare pages sold for 1,000 coins each; stage, pages and returned tomes held
  across a relog. All four spreads of the temple tome were paged through in the web client.
- **Not checked:** a death mid-quest, reclaiming a lost tome, the sun and moon tomes on screen
  (their text is the recording's), and a Construction award with a house.
