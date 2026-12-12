# Demon Slayer

Behavior sources: [OSRS Wiki](https://oldschool.runescape.wiki/w/Demon_Slayer), [Wally's transcript](https://oldschool.runescape.wiki/w/Transcript:Wally), and rsprox captures [1723](https://rsprox.net/download/1723) and [1843](https://rsprox.net/download/1843). Capture 1723 is linked from [issue 600](https://github.com/RSPSApp/tsps/issues/600); searching the same quest identified its continuation, 1843. Both are revision 227.1 Leagues recordings. Full runs in local captures 105346 (rev 240), 105628, 105683 (rev 241) and 105929 (rev 242), with partial runs in 1704, 100663, 100664 and 101177 (rev 227), confirm and extend them; these are local imports, not on rsprox.net. Only sanitized gameplay facts are retained here; raw recordings and player information are excluded.

## Captured facts

- Under combat level 15, Aris's first line is followed by a `Before starting this quest...` box, then the `Start the Demon Slayer quest?` Yes/No. The coin leaves when the player continues past `Okay, here you go.`, not on Yes. `demonslayer_main` advances 0→1 as the vision ends, in the tick Aris says `Delrith will come forth...`. It advances 1→2 after Prysin's `I gave the other to the wizard Traiborn.`, stays 2 through keys and battle, and completes at 3.
- Wally and Aris repeat the same five-word order, sent as varbits on the incantation line. The Wiki establishes that the order is random for each player.
- Wally's vision: Continue on `So how did Wally kill Delrith?` fades to black (interface 174, script 948); 5 ticks later the player is at (3225,3371) as Wally with music 196, the cameras and a fade in. His charge begins at (3225,3363), runs to (3227,3367), then animation 4603. Continue on the incantation fades to black; 4 ticks later the overlay closes on the sword pose (4604, graphic 778, jingle 152). Continue on Aris's `By reciting...` fades out; 4 ticks later the player is back, and a tick later the quest starts, the fade lifts and the area's music returns.
- Aris's menus (all seven captures of the reading): the first `What would you like to say?` offers three options, holding back `So how did Wally kill Delrith?`; each later draw offers all four but the one just picked. After the vision the menu keeps that title, opens with `How am I meant...`, `Okay, where is he?...`, `What is the magical incantation?` and `Where can I find Silverlight?`, then offers those, Wally's name and `Okay, thanks...` less the one picked. The Wiki transcript lists every option every time.
- After the quest Aris's menu (`How do you know I killed it?`, `Thanks.`, `Stop calling me that!`) and its `Stop calling me that!` follow-up are titled `What would you like to say?` too (capture 3219, rev 232).
- Captain Rovin opens with three options (`I am one of the palace guards.`, `What about the King?`, `Yes I know, but this is important.`); `Erm I forgot.` and the ale delivery come next, beside the demon. His last menu reads `Fortune-teller Aris said I was destined to kill the demon.` The Wiki transcript's first variant places these differently; its own repeat variant matches live.
- The vision and the summoning close the side tabs (toplevel 161: 76-82, 87, 88) as they start and reopen them all as they end (105929: 21838 and 21891; 23120 and 23179).
- Pouring water into the palace drain plays animation 827 and sounds 2982/2983, returns an empty bucket, sends `You pour the liquid down the drain.`, advances `delrith_drain_key` 0→1, and opens the player's sewer-key line. The key is then taken from the mud, loc 17431 (`qip_ds_sewer_key`) at (3225,9897), by its first option: the item box `You pick up an old rusty key.` with sound 2582, no animation, and `delrith_drain_key` 1→2 (1704, 100664, 105346, 105628, 105683, 105929).
- Traiborn's ritual: on `Wings of dark...` he plays 4602 with graphic 777 facing (3111,3163,1), where wardrobe 17434 appears. After Continue: 536 at +2, loc animation 4600 and the key at +4, wardrobe gone at +14. Keys and Silverlight use item boxes; bones use a message box.
- Prysin's case, from Continue on `Excellent!`: he walks to (3204,3470) and is at the case (3204,3469) at +2 with the player at (3204,3470); 4597 (delay 19) at +4; loc 4596 at +9; `delrith_silverlight_case` 0→1, form 5084 and 4598 at +12; 4606 at +15; 4607 at +16; form back, 4608, the player's 4604 with graphic 778, and the sword at +17. Silverlight enters the inventory.
- The summoning runs in an instance. Four chanting actors, stone table 17436 with 4622 at +1, 17437 at +6, 17438 at +11, all four saying `Arise, Delrith!`, Delrith at (3227,3369) with 4623 at +6. They face him on `Ha ha ha!`; the wizards face the player on `Who's that?`; Denath walks east to (3239,3368) on his last line and stays. `delrith_seen_summoning_cutscene` becomes 1 on Continue, and the first wizard attacks. Each wizard killed counts in `delrith_dark_wizards_killed`.
- The summoners' lines use `qip_ds_young_dark_wizard2` (5087) with `chathap1` for `Dark wizards` and `qip_ds_young_dark_wizard1` (5086) with `chatshock1` for `Who's that?`. Delrith walks off the altar to (3227,3367) before that line; Delrith waits until attacked.
- Attacking without Silverlight wielded sends `I'd better wield Silverlight first.` to chat only. At 0 Hitpoints the same actor becomes weakened Delrith and the player says `Now what was that incantation again?`. A tick after each word is picked, the player says it overhead and in a line with no Continue; the next menu, or the vortex after the last word, follows 3 ticks later. Correct answers: 4624 with a no-Continue box, 16 ticks later Delrith is gone, the summoning flag resets and `...back into the dark dimension...` waits for Continue. Continue on that box closes the chat and fades out (script 948, 15 cycles); on that same tick the player is moved out of the circle to (3212,3373) and `demonslayer_main` goes 2→3. Two ticks later `You scurry away from the enraged dark wizards having defeated the demon.` and the fade lifts; a tick later the quest points, the completion line, the glint (2990), jingle 152 and the scroll (105929, 23264-23267; the same tile and tick in 105346, 105628 and 105683). We send the quest points on Continue with the stage, three ticks early, so a logout during the scurry keeps them.
- Delrith goes down after 7 damage in every recorded fight (1843, 105346, 105628, 105683, 105929), as the cache's 7 Hitpoints give.

## Cache checks and implementation

Revision 241 gamevals confirm shared varp 222: stage varbit 2561 occupies bits 0–4; incantation varbits 2562–2566 occupy bits 5–19; case 2567, drain 2568, summoning 2569 and wizards-killed 2572 share the rest. Stage updates preserve the sibling fields. The persisted random incantation is rendered in both characters' dialogue and synchronized on login. Existing internal saved stages are preserved while client state uses captured values 0, 1, 2 and 3.

The vision and final battle use private Areas over the real map, with local actors, scenery and controls. Scene intervals follow scene actions; player reading time is not replayed. Leaving or logging out clears scenes and restores the player's model and camera. Rovin and Traiborn recognize banked keys. Partial bone deliveries update dialogue counts, and bones can be used directly on Traiborn. Searching the drain plays the Wiki's lines only while the key is there; a pour flushes it only at stage 2.

## Verification and remaining limits

Run from `server/` after building:

```sh
node --test tests/demon-shield-parity.test.cjs
node --test tests/qh-f2p-varrock-parity.test.cjs
QUEST_FILTER=DemonSlayer,ShieldOfArrav node --test tests/quest-dialogue.test.cjs
```

Not captured, from the Wiki or unverified: searching the drain, partial bones, lost-key and lost-sword recovery, a wrong incantation, and the journal. The 100-tick weakened timeout is not established by either recording (41 ticks passed without expiry). `There is no reason to pour water there.` after Silverlight has no source.

Known differences: live runs the vision and battle in instances (toplevel slot 161:9 also closes there; it is left open), and doubles damage to Delrith with Silverlight wielded (Wiki); the last stone-table state 17454 is not placed because the player leaves 2 ticks later. The 100-tick weakened timeout is kept; neither recording establishes it. Following the Wiki, a weakened Delrith left that long is gone until the player leaves the stone circle and comes back, and the weakened form can neither attack nor be attacked, so a hit already on its way leaves him at 1 Hitpoint.

## Aris's post-quest lamps — issue #5610 (partial)

The [current Aris transcript](https://oldschool.runescape.wiki/w/Transcript:Aris#Claiming_the_lamps_after_completion_of_Demon_Slayer)
contains her gift line, a receive action for two lamps, and the player's reply. The
[lamp page](https://oldschool.runescape.wiki/w/Antique_lamp_(Demon_Slayer)) establishes two lamps,
1,000 base XP each in Attack, Strength, Defence, Ranged, Magic, Hitpoints or Prayer. Unused lamps
can be destroyed and reclaimed from Aris; they cannot be banked. The ordinary world/profile XP
multipliers still apply, as they do to other quest rewards.

Canonical source [osrsreboxed-db #199](https://github.com/RSPSApp/osrsreboxed-db/pull/199), merged as
`1589aedb12c0f95d18ca27cdb79b52a01a31343c`, refreshes the original cached Wiki page from revision
15279936 to 15414699 through the existing downloader. The parser already supports the section.
Two complete offline generations agree across all 3,387 output/derived-data hashes. The five
consumed exports are imported as whole Git blobs: only Aris and her three NPC index entries change.
No generated dialogue is patched in TSPS. The canonical receive action is `T1i72z`.

The quest selects that conversation for an eligible completed player missing an unspent lamp.
Items arrive on the receive action after the gift line, with the actual Aris/page/variant,
registration, life, proximity and quest eligibility checked again. The complete missing quantity
must fit before the inventory changes; refusal preserves the entitlement and creates no floor
copies. The full-inventory refusal wording is authored, not a captured retail message.

A persisted `demon-slayer:lamps-used` count allows at most two managed successful lamp uses.
Destroying an unused lamp does not spend it. Current inventory and legacy bank-held copies reduce
replacements, and a recovered extra physical copy cannot pay after two uses. A blocked XP gain
keeps its lamp and remaining use. The existing persisted `quest.experience-withheld` state excludes
quests completed without XP, including their later lamp claims.

Old ordinary completed accounts are eligible without replaying the quest. Before this feature,
there was no gameplay grant of lamp 34749, but debug/imported lamps could already have been used
without a counter. Their historical use cannot be reconstructed from current XP or inventory;
this count governs managed uses from this feature onward and does not claim a universal historical
2,000-XP cap for those saves. No retail paid-state varbit is invented.

The focused regression exercises real NPC/continuation, Rub, seven XP choices, Destroy/Yes and
bank producers through decoded client inputs, plus full inventory, relocation, cancelled dialogue,
XP refusal and real PlayerSave application. This is a bounded post-quest reward check, not another
full quest playthrough. Perdu/Lumbridge Guide retroactive claims and the other quests in #5610 remain
outside this partial repair; the issue stays open.

## Sir Prysin's replacement sword (#7649)

After Shadow of the Storm is complete, Sir Prysin's existing lost/borrow/pay conversation returns Darklight for 1,000 coins. Before that quest is complete it still returns Silverlight for 500 coins. The [Darklight](https://oldschool.runescape.wiki/w/Darklight), [Silverlight](https://oldschool.runescape.wiki/w/Silverlight) and [Sir Prysin](https://oldschool.runescape.wiki/w/Sir_Prysin) articles establish the item and fee. His spoken name “Silverlight” is intentional. The canonical transcript's inconsistent 500-coin markers are interpreted by the existing authored condition and receive handlers; generated dialogue remains unchanged.

Inventory, worn and banked sword-family ownership includes Arclight (active or inactive) and Emberlight. The STASH owner answers a separate read-only item-ownership question, so a stored upgrade also prevents another sword. Built-empty units and a mounted sword are not stored outfit ownership; legitimate loss can still be reclaimed without a permanent entitlement flag. Payment rechecks funds, free space, quest completion and the current living, nearby Prysin context. A full bag refuses the purchase and preserves coins for retry.

Verification uses the real canonical menu through ClientConnection, live item containers, and the accepted master STASH outfit deposit/withdraw producer. It covers both quest states, insufficient funds, capacity/retry, family ownership, stale receipt conditions and repeat/lost replacement. Native checks use supplied quest completion, placement and coins, then the natural Sir Prysin's ordinary Talk-to choices; this is a reclaim checkpoint, not a whole quest playthrough.
