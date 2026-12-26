# Varlamore's hidden tokens

`server/plugins/areas/VarlamoreTokens.plugin.js` and its units in `varlamoretokens/`. From the OSRS Wiki
([Token (Varlamore)](https://oldschool.runescape.wiki/w/Token_(Varlamore)) and its transcript,
[A nice key](https://oldschool.runescape.wiki/w/A_nice_key), [Cobado](https://oldschool.runescape.wiki/w/Cobado)) and the
cache. A text search of rsprox.net and rsprox.com found no recording of a token.

## The seven red tokens

One source a day has a token for a player, by the UTC weekday and the length of their name (as others see it, spaces
counted). A one-letter name has this order from Monday on, and each letter more has it a day later.

| | Source | Condition |
|---|---|---|
| 1 | Fortis Colosseum | wave 3's loot, wearing a partyhat (not the silver one) before the wave's menu |
| 2 | Buffalo | only the one that respawns at 1613,3091, in gloves that keep nettles off |
| 3 | Digging | 1500,3064 |
| 4 | Calcified rocks | while Scape Main plays |
| 5 | Pickpocketing a citizen | while she stands on 1691,3130, west of the food basket |
| 6 | Bream in the Streambound Cavern | with the Quest List sorted by Storyline |
| 7 | Breaking down blessed bat bones | anywhere |

The buffalo's row in the drop dump (any buffalo, an assumed 1/128) is taken out in `npc-drop-overrides.json`.

A source gives no second token while its first is in the inventory. One in the bank doesn't matter, and copies of one token never stack there: each carries metadata of its own
(`varlamore-tokens:copy`).

Other plugins report what happened through events: `drops:rolled` (now with the Colosseum's `wave`), `npc-drops:add`,
`mining:success`, `thieving:looted`, `river-fishing:caught` { player, spot } and `blessed-bones:broken` { player, itemId }.
`music:now-playing` { player, name } and `nettles:gloves-worn` { player, protects } are questions the Music and
Pickable plugins answer.

## The Collector, the key and the chest

A yawn in the Grand Museum, wearing one or two of an emerald necklace, a blue skirt and a turquoise robe top, calls the
Collector. He takes the seven tokens for a nice key. The key opens one of twelve chests in Civitas illa Fortis, is used up and
gives an uncut red topaz.

## Cobado

A player with an orange on their head who asks about his gets, once, 100,000 coins and a blueberry muffin for holding the seven
red tokens, four nasty ones and the purple one. With the purple one but not the rest he gives one coin, once. He keeps none.

## Ours

1. A source that has a token gives it for certain. The Wiki names conditions and no chance.
2. Which of the cache's twenty identical red tokens belongs to which source (29388 to 29394, in the table's order), and that
   any four different ones of the nine nasty tokens and any of the five purple ones count for Cobado.
3. With a full inventory a token lands at the player's feet, as do Cobado's rewards.
4. The Collector is seen only by the player who called him, stays up to a minute or until they leave the building, and goes
   two ticks after his wave. A second yawn calls nobody else.
5. Which chest opens is drawn for each player when they first try a key, and again for the next key. The Wiki says the
   condition is unknown. It stands open for five ticks.
6. A "Partyhat & specs" doesn't count as a partyhat.

## Not done

- Three of the four nasty tokens (net fishing at night, the fountain in Aldarin and a dig) and the purple token's picnic.
  Only the nest on the Aldarin windmill gives a nasty token, so Cobado's reward can't be earned in play yet.
