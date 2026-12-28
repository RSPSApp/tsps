# Sleeping Giants and A Porcine of Interest

Behaviour is compared with the complete quest sections of RSProx recordings [96](https://rsprox.net/download/96) and [1693](https://rsprox.net/download/1693). Source recordings and transcriptions remain local because they contain account details. Cache ids and morphs were checked against this checkout's active cache.

## A Porcine of Interest

Recording 1693 contains the complete quest at ticks 109–725. Native stage values are 5 (notice), 10 (Sarah), 15 (rope), 20 (rescued), 25 (goggles), 30 (dead sourhog, with the foot tracked by sibling bit 10583), 35 (bounty), and 40 (complete). Saved story stages 1–9 remain compatible and are mapped onto those values; changing the whole parent varp would overwrite the foot and investigation flags.

The map already contains the native morphing hole (40341), produce and damaged-tree/cart morphs (40342–40346), skeleton (40350), and rope pile (40352). The old plugin placed their concrete visible variants globally. Removing those replacements lets the native quest varbit control visibility and remove the trail after completion.

The skeleton now opens native note interface 222 with the captured eleven lines. Closing it starts the private scene. All 21 recorded camera movement/look commands and final reset are represented, including their position, height, ordered rate pairs, and the server-controlled gaps:

| Capture ticks | Camera phase |
| --- | --- |
| 300 | Skeleton reveal: position (3168,9672), height 500, rates 10/10; look (3165,9676), height 50, 232/232 |
| 306–311 | Pig reveal: snap then lift at (3162,9676), followed by the slow look toward (3167,9676) |
| 320 | Acid attack view from (3166,9681) toward (3166,9676) |
| 341 | Unconscious player view at (3162,9698), followed by the vertical drift from 300 to 700 |
| 351 | Pig sniffing view from (3158,9705) toward (3166,9700) |
| 373 | Departing pig: snap and rise from height 375 to 900, lowering the look target from 200 to 1 |
| 381–386 | Spria enters and climbs over the blockage, with both recorded camera cuts |
| 397 | Look follows Spria approaching the player at (3162,9699), rates 2/1 |
| 410 | Camera reset and wake-up at (3095,3267) |

The scene uses real private Pig Thing and Spria actors, acid animation 8770/projectile 1817/impact 1818, collapse, fades, walking, and rescue. Dialogue boundaries remain player-controlled; waiting longer before Continue does not skip scene stages. Fixed scene portions retain the captured tick offsets.

The quest sourhog appears at the captured accessible tile (3162,9699), instead of the old guessed southern chamber tile. Its corpse is private and uses morph 40349. The quest combat provider uses five-tick crush/ranged attacks, melee animation 8769, spit animation 8770, projectile 1817 with heights 43/45, angle 16 and progress 128, and impact graphic 1818. The recorded near and four-tile flights last 58 and 86 cycles respectively. Standard hit rolls and protection prayers still determine damage; the existing canonical monster data supplies 40 Hitpoints and max hit 6. Its location persists so logging out after the kill and before cutting the foot reconstructs it. Cutting sets the foot bit without moving the main stage past 30. Bounty exchange requires the foot and pays 5,000 coins once. Banked replacement goggles are checked across the player's bank containers.

## Sleeping Giants

Recording 96 contains the complete quest at ticks 10034–10856, followed by ordinary foundry play. It is a Leagues V capture, revision 227: account XP modifiers and unrelated League announcements are not copied into the main-game quest.

Five later main-game captures (revisions 241-242) correct and extend it: 105403 holds the whole quest, 105410 it from the repairs on, and 105407, 106220 and 106222 the start and repairs. 105405 and 105406 add foundry use outside the quest. They are local recordings; RSProx has no public link for them.

Public rsprox.com recordings on normal worlds show the same quest: [abe1d53a](https://rsprox.com/recordings/abe1d53a86db4e51a35670b2036b509b/) (revision 241), [5fbe0e58](https://rsprox.com/recordings/5fbe0e5802594c26bc370ccee2875537/) and [e2b1ce33](https://rsprox.com/recordings/e2b1ce33d10a46608d2da41bf4d7620c/) (revision 243) hold it whole; [a8ee79f5](https://rsprox.com/recordings/a8ee79f581054a2ea9b9326e10e70dcf/) (revision 241) has Kovac's talks after it, with his Hand-in and Commission options; [dae86150](https://rsprox.com/recordings/dae8615054c64a9598c9a2cf6f075aa2/) (revision 241) has Commission alone. Every chatbox and chat head in `server/tests/fixtures/sleeping-giants-recorded-talks.json` is from them.

What they settle:

- **Start:** below 15 Smithing, two message boxes ("The giant doesn't take any interest in you.", then the requirements line). The giant is the cache multi 11494, walking a small patch (x 3360-3366, y 3146-3148); once the player agrees it reads "Kovac" with Talk-to, and it waits until they follow him in.
- **Introduction:** a held empty chatbox and fade, the cutscene two ticks later with the cutscene locs, cutscene_status, hidden menus and closed side tabs; the same fade back to the workshop after "We fix tools...".
- **Workshop:** inspect-only lava pool, waterfall, crucible, mould jig, storage and crate; tool multilocs whose repaired forms offer "Inspect" ("What did this thing do again?"). Dropping an item warns that it will vanish.
- **Repairs:** varbits 13904-13906 turn 1 when Kovac has talked the player through a tool, and a later click goes straight to the offer. The polishing wheel plays 1249 then 7197, the grindstone synth 2739, and without a chisel an item box asks for one. "What's left to fix, Kovac?" names only the unrepaired tools.
- **Leaving for the foundry:** the screen fades as "then we can start." shows and the player stays on their tile.
- **Talks resumed mid-way:** "Okay little one... ready to make sword now?", "What was I suppose to be doing again?", "What do I need to do again?", and the sword hand-in resumes after the sword has been passed over.
- **Preform:** Kovac's talk shows each tool's icon box; the preform uses stance sequences 7518/7520/7519.
- **Cave and exit:** with the last step on tick S, the fade out is on S+2, the move on S+4 and the fade back in on S+5 (105403 and 105406); leaving lands at (3361, 3148).
- **Chatboxes and heads:** Kovac's bits of speech build up in one chatbox over blank rows, as do the message boxes that end in "..."; each line has its recorded head.
- **Journal and scroll:** the journal text, the preform model at zoom 400, the two reward lines and jingle 154.

The lines the Wiki transcript lacks come from the dumper's reviewed correction for "Sleeping Giants". Until its export is imported into `npc-dialogues.json`, those talks fall back to the fuller transcript variants.

Not reproduced: Kovac sometimes walks after the player in the workshop (no rule fits every capture; only the scripted walk to the trip hammer is played), and two invisible blocking locs (7526, 13506) are left out.

The introduction and repairs use a private workshop at the captured cache coordinates, not an instance. The existing foundry plugin supplies its ambient animation through a custom event from the private area. At captured stage 25, the player leaves that workshop for the public foundry, standing where they were, and canonical Kovac 11560 supplies the sword tutorial. Preform work, passive cooling and storage continue through the existing public foundry area.

The opening uses all twelve recorded camera movement/look commands plus reset: initial view at tick 10060, pans at offsets 1, 6, 14, and 22, then the fixed conversation view at (3371,11493), height 700, looking at (3368,11486), height 400. Exact recorded rate pairs are sent, including the differing 3/3 and 2/2 look rates. The quest distinguishes accepted stage 5, arrival 10, repair briefing 15, repaired briefing 20, and sword tutorial 25 while retaining the existing saved story stage model.

Native repair morphs 44773–44775 show broken tools privately. Repair varbits 13904–13906 show 1 during the work and 2 only when repair finishes. Repair animation/timing follows the captured Yes-to-finish intervals: trip hammer five ticks, polishing wheel eight, grindstone twelve. Logs, nails, and wool are consumed on completion; the chisel and hammer remain tools. A logout, teleport or death cancels pending work without consuming its resources. The tutorial commission is Flat Broad, words 3/4, and tutorial substeps now move with the corresponding briefing lines. The existing minigame's wrong-tool and wrong-temperature damage emits a custom event so Kovac can stop the player and explain the mistake; ordinary post-quest damage remains unchanged. The tutorial pours at the captured fixed alloy difficulty 5, yielding quality 41 with mould parts 8/8/6 and seeds 1/2 for its three stages. Mould setup and its Set button require Kovac's mould briefing first. At hand-in substep 55 the preform, completion, difficulty, and commission clear, while quality remains for the dialogue condition; substep 60 then clears quality, and 65 completes the quest. Tutorial preforms can continue at zero quality, as required by the recorded quest's quality-dependent hand-in branches.

## Verification and remaining work

`server/tests/p2p-skilling-parity.test.cjs` exercises native stage values, note text, camera rates, timed actors/attack/rescue, private corpse recovery, one-time bounty exchange, workshop isolation, chisel retention, repair timing, and cancellation. It passes with the existing quest plugin, quest dialogue, and Giants' Foundry tests (590 total at the final pair integration check).

The integrated native client opened Porcine's native222 note and verified its close starts the skeleton camera with the player and skeleton correctly framed. It also entered the private foundry through the real Hill Giant start action and played its opening camera sequence and Kovac briefing. Complete native playthroughs and a side-by-side OSRS comparison of both quests remain outstanding. The recording does not establish every alternate dialogue, failed interaction, random combat choice, or interruption path. The private areas reuse the source coordinates instead of allocating OSRS's dynamic instance coordinates; private actors and objects are isolated, and the camera uses the recorded source-coordinate view.

The four captured combat attacks do not prove the sourhog's random style weights; the provider currently chooses equally at melee range and uses ranged when farther away. Intermediate projectile distances interpolate the observed near/four-tile flights. These unrecorded distributions need additional evidence before being described as exact.
