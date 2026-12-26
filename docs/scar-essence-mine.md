# Scar essence mine

`server/plugins/areas/ScarEssenceMine.plugin.js` with its units in `areas/scaressencemine/` and its numbers in
`areas/data/scar-essence-mine.json`. The altars' side of the runic extracts is `Extracts.Runecrafting.js`.

## Sources

- OSRS Wiki: Scar essence mine, Amalgamation, Tainted essence chunk, Ventriculus opening, Extract orifice, Essence
  orifice, Coffer (Scar essence mine), Hagus and its transcript, the four extracts, Mining enhancers.
- Cache: the locs, enums 5179 (costs), 5180 (extracts) and 5182 (extra runes), varbit 15318
  (`scar_essencemine_chunks_deposited`) and varp 4002 (the coffer).
- No RSProx recording of the mine, Hagus, an amalgamation or an extract was found.

## Getting in

The third stepping stone (2041,6427) and the passage south of it appear once `dt2_scar` (15128) reaches 38, when the
three passages have been disturbed, and stay after Desert Treasure II. During the quest the Scar is the player's own
copy: the passage leaves it for the mine, and the mine's exit (1952,6348) builds it again.

Any interaction with the mine is refused with the transcript's lines until Hagus has been talked through as far as the
coffer ("But for extracts, you've got to pay up..."). The Wiki says players with 64 Mining can get his permission; the
transcript has no line for a lower level, so his talk is open to all and the rocks need the level.

## Mining

64 Mining, 6 XP, and every attempt succeeds for 1-3 tainted essence chunks, never more than the free slots.

| Amalgamation | Ticks between attempts | Respawn |
| --- | --- | --- |
| Small | the pickaxe's | 25 ticks |
| Medium | 2 and 3, alternating | 59 ticks |
| Large | 2 | 70 ticks |

The mining cape, a charged celestial ring and Varrock armour 3 or 4 can add a chunk. The ring's invisible levels do not
change the amount.

## Ventriculus and the coffer

- An opening takes every chunk held, five tainted essence each, up to 500,000; Inspect says how much is in.
- The essence orifice gives one noted pure essence for two tainted essence, free.
- The extract orifice gives an extract for one tainted essence and its price out of the coffer.
- The coffer holds up to 2,000,000,000 coins and is behind the Bank PIN, and so is withdrawing
  extracts, which are paid for out of it.

| Extract | Price | Refund | Extra runes | For |
| --- | --- | --- | --- | --- |
| Warped | 1,250 | 1,125 | 250 | air, mind, water, earth, fire, body |
| Twisted | 6,000 | 5,400 | 60 | cosmic, chaos, combination and sunfire runes |
| Mangled | 12,000 | 10,800 | 60 | nature, law, astral, death |
| Scarred | 24,000 | 21,600 | 60 | blood, soul, wrath, aether |

Hagus buys extracts used on him back at 90%, and takes up to 1,000 wrath runes, one at a time, with the transcript's
line for how many he has had.

One extract is spent for each essence bound at a matching altar. Its runes are added to the base craft: they give no XP
and no level, Raiments of the Eye or blood essence bonus applies to them. Combination runes spend one only for a rune
that binds. Sunfire runes spend one for each rune their level makes, so up to three an essence, and an aether rune's 60
need a catalyst each ([runecrafting.md](runecrafting.md)). The Ourania Altar and the Guardians of the Rift take none.

## Ours, with no source

- How many chunks each level gives (1-2 from 64, 1-3 from 80). The Wiki says only that the most depends on the level,
  and Mod Ash that it "depends very heavily" on it.
- How many successes an amalgamation lasts: 5-10 small, 15-25 medium, 25-35 large.
- The chat for depositing, withdrawing, the amount prompts, the extract menu and the refusals; what Hagus says when an
  opening is inspected; which of the transcript's narration lines are boxes.
- The hops over the stone are the Scar's other stones' (rsprox 1703), and the passages are plain moves.
- That no extract works in the Guardians of the Rift: the Wiki says so of the scarred one only.

## Not done

- The Scar is closed between placing the Leviathan's medallion and finishing the quest, and the mine with it.
