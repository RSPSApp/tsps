# Dorgesh-Kaan market trading

`server/plugins/npcs/DorgeshKaanMarket.plugin.js` implements the Dorgesh-Kaan market
activity for the four Gourmets (NPCs 2304-2307) and Lurgon (2314), using the prices
and item tables in `server/plugins/npcs/data/dorgesh-market.json`.

## Permission

- The current world councillor is chosen once when the plugin starts. The player's
  `dorgesh_food_market_councillor_to_ask` varbit (3456, varp 987 bits 27-29) shows its
  value until the player asks them; `dorgesh_food_market_last_world` (3455, bits 17-26)
  records the world (`1`) on which permission was granted. Both are sent at login and
  whenever permission is granted.
- Lurgon's transcript answers its Before/After permission conditions and fills
  `[councillor]` with the current councillor's name. Ur-tag's conditional permission
  option and Ur-zek's permission variant use their existing transcripts; the other
  councillors receive the same "May I have permission to sell food in the market?"
  option in their menu (Ur-lun, Ur-meg, Ur-pel) or after their transcript lines
  (Ur-taal, Ur-vass). Choosing it requires Death to the Dorgeshuun and grants
  permission on this world (`WORLD_ID = 1`).
- Permission is saved in the player attribute `dorgesh-market:last-world`. Varbit
  value 1 was recorded as Ur-tag and value 3 as Ur-vass (rsprox 1885 and 3192); the
  remaining values are assigned consistently in the plugin table.

## Selling food to a Gourmet

Using sellable food on a Gourmet runs the recorded sequence: the reaction line,
"You show the food to the gourmet.", the novelty line, "How much do want for each
one?", the `Enter amount:` price prompt, the player's "<price> coins." line, the
offer response, a partial-stock exchange if needed, and the
`Sell food to the gourmet?` choice (`Sell one for ...`, `Sell N for ...`,
`Don't sell`).

- Reactions are randomly chosen: Yuck (1x), Eww (1.5x), So what's that then? (2x),
  That smells nice (2.5x), Mmm, that smells good (3x).
- An item's effective value is `price * reaction * (100 - min(50, soldCount)) / 100`.
  An offer at or below 10% is refused as too cheap; up to 25/35/40/45/50/60% buys
  5/4/3/2/1/1; up to 100% is "That's a bit much for me."; above value is "Don't be
  absurd"; above 5,000 coins is "Goodness! We don't deal in sums of money that big
  in the marketplace." None of the refusals buys anything.
- Sold amounts are tracked per canonical item world-wide. The count drops by one each
  minute (100 game ticks) and the discount caps at 50%. The novelty lines follow the
  count bands 0 / 1-10 / 11-20 / 21-40 / 41+.
- A first-time food (count 0) has a 1% chance to become a craze for 20 minutes
  (2,000 ticks), valuing it at 3x. Its active-food wording is from the Dorgesh-Kaan
  dialogue data; this branch was not caught in the two recordings.
- After a completed sale the same Gourmet refuses a second trade in a row until
  another Gourmet has bought food. The successful Gourmet state is kept per player
  and NPC instance.
- A completed sale has a 6/20 chance to reward one of six Dorgeshuun foods: grubs a
  la mode, roast frog, mushrooms, fillets, loach or eel sushi. The recorded reward
  lines and item IDs are in the data file. If the inventory has no room after the
  coins take the freed slot, the reward is skipped: no item, reward line or
  collection-log credit is given. This full-inventory case is unrecorded.
- A food used on Lurgon gets his price estimate; fish use his fish line, other food
  his other-food line. Disgusting, Dorgeshuun and non-food items get his three
  refusals, and the Gourmets get their own three refusal lines. All of these are the
  generated `npc-dialogue` variants `using-items-on-lurgon-*` and
  `using-items-on-them-*`, played through `npc-dialogue:start`; `[X]` in the fish
  and other-food lines is filled with the food's price. Only the sale chain, which
  the Wiki marks missing, stays in the plugin.

## Evidence and limits

- rsprox 1885 (revision 227, Leagues V) provided the full serving sequence, all five
  reactions, every price band, partial-stock choice, repeated-Gourmet refusal, six
  reward lines, the 1-minute overselling discount and two sale transactions per
  reaction band. rsprox 3192 (revision 232) showed Lurgon naming Ur-vass.
- The price table is the OSRS Wiki's `Dorgesh-Kaan market trading` table (228 rows;
  the five cooked giant crab meat portions map to their five item IDs) plus two
  aliases for item pairs sharing a name. Disgusting, Dorgeshuun and non-food names
  come from the same page and cover all item versions by display name.
- Unseen wording (price-too-high refusal, Goodness, loach reward, craze discovery)
  is taken from the OSRS/RS3 dialogue pages, not an rsprox capture. The councillor
  value mapping beyond the two observed values is an implementation choice.
- Verification: `server/tests/dorgesh-kaan-market.test.cjs` (17/17 tests, including
  price bands, overselling decay, craze expiry, reward roll and full-inventory skip,
  Lurgon conditions, generated item-use variants, permission options and the full sale flow).
