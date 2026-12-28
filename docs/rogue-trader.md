# Rogue Trader

Ali Morrisane's three errands after The Feud (Wiki: Rogue Trader). Code: `server/plugins/npcs/RogueTrader.plugin.js`, with
`rogue-trader/Runedoku.RogueTrader.js` (the sudoku), `rogue-trader/Scenes.RogueTrader.js` (the timed scenes at the blackjack stall) and
`rogue-trader/Shops.RogueTrader.js` (the per-player rune, blackjack and clothes shops). Recorded head animations: `server/plugins/quests/data/chathead-animations.json`. Wording: `server/plugins/npcs/data/rogue-trader.json`.

## State

One saved attribute, `rogue-trader:state`, resent as the captured varbits at login:

| Varbit | Name | Values |
|---|---|---|
| 911 | `roguetrader_blackjacks` | 1 asked, 2 told the seller, 4 defensive blackjacks, 3 offensive |
| 912 | `roguetrader_clothes` | 1 asked, 2 Siamun asked, 3 Menaphite (dyes), 4 desert (pelts) |
| 913 | `roguetrader_runes` | 1 asked, 2 Aubury agreed, 3 small casket open, 5 large casket open |
| 914 | `roguetrader_cheapflights` | 1 the carpet discount |
| 915, 916, 917, 919, 920 | `justchanged_garments`, `justchanged_weapons`, `justobt_runes`, `bj_urchingloat`, `bjtold_ali` | what Ali has already been told |
| 918 | `roguetrader_bj_outforthecount` | 1 for the three ticks a blow has the player out (not saved) |
| 1353 | `desert_alkharid_alis_visible` | 1 from the first talk with Ali after all three errands |
| 1345, 1347-1350 | `ali_knowledge`, `smith_`, `farmer_`, `tailor_`, `guard_threaten` | what the Al Kharid merchants have said about Ali and his men; 1345 opens Ali's "expand your business" option |
| 922 | `roguetrader_stallvar` | the stock last viewed: 1 runes, 2 blackjacks, 3 desert outfits, 5 Menaphite clothes |

## Evidence

1003246 is a local revision 243 recording of the whole errand by the defensive route, with both outfits, all the caskets and Ellis; where it
and an older recording differ, it wins. The rest is from rsprox 3169 and 1756 (the start), 3170 (runes, blackjacks, clothes, the stocks) and 549 (Aubury, Siamun, the
finish), found by searching the decodes for varbits 911-922 and NPC 3533. The tests replay them through real packets
(`server/tests/rogue-trader-*.test.cjs`, fixtures in `server/tests/fixtures/rogue-trader/` made from the decodes).
The generated `npc-dialogues.json` has Ali Morrisane's variant `standard-dialogue-after-completing-rogue-trader` (the blackjack, clothes and
runes/casket menus and the expand-your-business answers), which Ali's later visits use, cut to what the player has unlocked and with the
reports, the thanks and a reminder option added; the Captain Dalbur options are hidden because nothing tracks that question. It has no
page for the miniquest's own conversations (Ali's introduction, reminders, reports and thanks, Aubury's proposal, Siamun, the blackjack
seller, the street urchin), and it is generated, so that wording is held in `rogue-trader.json` (`scenes` from the captures, `wikiScenes`
from Transcript:Rogue Trader where no capture has the branch, `oursScenes` for what neither has).

### The caskets

- The small casket's runedoku (interface 292) is 4x4 with the four elemental runes (puzzle 5, difficulty 0; 1003246 t866), the large one's 9x9 with nine
  (puzzles 6 and 8, difficulty 1). The board is 4 bits a cell in the varps 2980-2990 (LSB first, row-major, 0 empty).
- 292:9 selects a rune (0 rubs out), 292:14 places it, and the changed varp comes back. A given rune does not change.
- `roguetrader_sudokutranspose` moves every rune on by that many: puzzle 6 at transpose 8 (3170 t344) and at 2 (1003246 t1149) are the same
  board that way, cell for cell. So each recorded puzzle gives a board for every transpose.
- Open (292:10) on an unsolved board: synth 2402. Solved: the message, synth 1227 and jingle 25, and three ticks later the offer.
- Picking takes four ticks (animation 2094, synth 1228), then synth 2402 if it fails.
- "Your arms tire..." and "...your fingers get numb..." come only when a level was drained: seven recorded failures, five with the drain and the box, two
  with neither.

### The blackjack stall

- After the cunning plan the nearest urchin calls overhead and the camera turns to them for five ticks (1003246 t1780, 3170 t687, 549 t3577).
- Paying the urchin starts the theft by itself. All three recordings have the same clock from "Hi, I'm back.": +6, +11 "Yoink!", +16 the swing, +17, +22 the box.
- A blow that holds is a 0 hit and the stun graphic; one that does not has the player down for three ticks, then 3 damage and nothing said (1003246 t1730-1734).
- Trade sells a plain willow blackjack for 600 coins (1003246 t1569) once The Feud is done (Wiki: Blackjacks).

Selling: Ali pays half an item's value for runes in his casket, elemental and other-runes shops (`shop:sell-price`; Wiki `buymultiplier=500`),
so the "Buy all" offer cannot be sold back for a profit.
Looking at a casket's runes first costs part of its discount: "you lose a small portion of your discount (about a 6-10% cost difference)" (Wiki,
Rogue Trader, Runes; its quick guide says the same without a number). Here each rune costs 8% more in the casket's own shop than in the "Buy all" offer, to the
nearest whole coin and never less than the offer. An elemental rune is only 5 coins in his stock, so there it is 4 or 5, and the difference is 0% to 25%.
In four of the five recorded caskets the player looked (3170 t285 and t485, 1003246 t1091 and t1231) and closed the shop without asking a price. A casket's own shop holds its runes as surplus: they fall back instead of restocking. His blackjack and clothes shops keep the repo's default sell price.

The generated post-errand remarks at Dommik, Ellis, Karim, Zeke, and the Al Kharid shop keeper and assistant require all three
errands and Prince Ali Rescue (Wiki, Post-errand task). The existing errand-completion state supplies the three-errand check.

## Not captured (ours or the Wiki's, labelled where sent)

915 going back to 0 when Siamun switches from the desert outfits to the Menaphite clothing: 3170 has only the Menaphite-to-desert switch (915 1 -> 0 at t1367); the reset on the way back is symmetrical, not captured.
What a later visit says when it gives an errand the introduction would have given (catch-up for a player who left a menu or finished Icthlarin's Little Helper later): the introduction's wording, ours.

Small-casket Pick success; which puzzle and transpose come up, and the small board at any transpose but 0; the spread of the casket contents and of the
"Buy all" discount (five recorded offers, 74% to 87% of the shop prices); which of the two cries a blow gets; the urchin's 300 gold after an
unpaid Feud debt; the threats Dommik, Zeke, Karim and the general store report (only Ellis is recorded; the others follow their own lines); walking away
from a lock or a scene; the refusals for too few coins or a full pack.

## Not done

- The title "What would you like to say?" on Ellis's menu (1003246 t4062) belongs to his own page.
- The Captain Dalbur options of "I hear you're planning to expand your business here..." are hidden.
- Aubury's ordinary menu (order, "Rune Essence Mine", "No thank you."; 1003246 t448, t516) is the generated dialogue's and is fixed in its dumper, not here.
- The per-player shops start over at logout.
