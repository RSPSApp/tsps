# Tanning

`server/plugins/npcs/Tanning.plugin.js` drives the native tanner interface (group 324,
`tanner`) for every tanner: Ellis (Al Kharid), the Crafting Guild's Tanner, Sbott (Canifis),
Chouani (Auburnvale), the Leatherworker (Ranging Guild), Eodan, and Mary after Getting Ahead
(through the `tanning:open` event). Rows, products and prices are in
`server/plugins/npcs/data/tanning.json`. Chouani charges Sbott's prices
([Chouani](https://oldschool.runescape.wiki/w/Chouani): "as expensive as Sbott"). Eodan charges 10 times the normal price,
falling to 8, 6, 4 and 2 times with each Kourend & Kebos Diary tier
([Eodan](https://oldschool.runescape.wiki/w/Eodan)).

## Ways in

- **Trade** (Ellis, Tanner, Sbott, Chouani) and Eodan's **Tan-hides** open it directly.
- **Talk-to** plays the NPC's transcript, and its "(Tanning interface opens.)" step opens it:
  Ellis's and the Tanner's "Yes please." once the player carries hides, Sbott's "Yes please.",
  Chouani's "Yes please.", Eodan's "Can you tan some hides for me?" and the Leatherworker's
  "I'd like you to tan something for me." (he has no Trade option). The plugin picks the
  transcripts' with-hides variants (Ellis, Tanner, Sbott) and answers their hide conditions
  ("If one hide in the inventory:", "If player has hides:", the Leatherworker's option
  condition) from the raw hides in `tanning.json` the player carries.
- Chouani requires completion of Children of the Sun for both Trade and Talk-to tanning.
- **Using items on Ellis** (Transcript:Ellis): a raw hide opens the interface, leather gets
  "Er... I have no use for that, I make the stuff!" and anything else "Er... Thanks, but no thanks!".

## Free-to-play

Ellis and the Crafting Guild tanner are free-to-play; the Leatherworker, Sbott, Eodan, Mary and
Chouani are members-only ([Tanning](https://oldschool.runescape.wiki/w/Tanning),
[Ellis](https://oldschool.runescape.wiki/w/Ellis)). The plugin is therefore not marked
`members`: on a free world the members tanners are out of reach because they stand in members
areas, or need a members quest.

## After a tan

The active revision-242 IF1 cache marks component 324:90 as the close button
(`buttonType=3`); 324:91 is its hover layer. Closing clears the pending tanning context,
so a queued Tan or entered amount cannot consume hides after the window closes.
`server/tests/alkharid-services-native.test.cjs` finds the close button from the cache
and drives its native widget packet after Ellis's Trade interaction.

From rsprox captures 90, 91, 1104, 1846, 1857, 1858, 1862, 3276 and 3333. All of them are Leagues
or event worlds, the only ones that recorded the tanner, and none shows a coins change in the
inventory, so prices come from the Wiki:

- A button that tans anything closes the interface and sends one message, both on the tick the
  hides change (the click tick or the next):
  `The tanner tans your cowhide.` for a single hide, `The tanner tans # cowhides for you.` for
  more (`# green dragonhides`, `# blue dragonhides`, `# red dragonhides`, `# black dragonhides`
  likewise). Soft and hard leather both name the cowhide.
- No capture tans snake hide, so the snakeskin rows send no message yet.

## Not covered

- Coin shortfalls (partial tans, the "not enough coins" text) have no main-game capture.
- Whether a free world refuses members hides at Ellis is not documented; dragonhides and snake
  hides are tanned as on a members world.
- Sbott's price list line comes from the generated transcript without its line breaks
  ("2 gp per hideHard leather"); that is an osrsreboxed export issue, not fixed here.
