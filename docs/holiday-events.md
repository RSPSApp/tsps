# Holiday events: what is here and what is left

Every past holiday event of live, what is left of it to build from, and what a player can get from it on this server.
It covers the holidays, birthdays and anniversaries of the Wiki's [Holiday events](https://oldschool.runescape.wiki/w/Holiday_events)
page before Halloween 2026, not one-off events such as the Goblin Invasions, Rare Drops or Big Cats & WWF. The calendar that
opens events is in [event-scheduler.md](event-scheduler.md), and Diango's item return in
[holiday-reward-retrieval.md](holiday-reward-retrieval.md).

## What a player can get today

Live does not run old events again. Their rewards come from later ones, and this server does the same. A player can
unlock every item in Diango's Holiday-items list (cache enum 708) but the last one here:

| Rewards | How |
|---|---|
| Christmas, Halloween, Easter items and their emotes | Finish (for Halloween, reach the costume step of) the holiday's event that the calendar runs; it unlocks every earlier year's |
| Birthdays 2014 to 2025 and the 20th Anniversary: 35 items | Finish the 25th Anniversary event, with its own 4 items; a save that already did gets them at its next login |
| Pride: rainbow cape, shirt, jumper, flower crown and scarf | Ask Gilbert, in the meadow south-east of Barbarian Village |
| Pride 2023: love crossbow, poet's jacket | Asking Gilbert for his rainbow items puts them in Diango's list |
| Banana hat | Talk to Diango |
| Runefest shield, Oculus orb; the Premier Shield emote | Nothing: every account has them |
| Midsummer 2014 to 2017 (Druidic wreath, Mask of Balance, Hornwood helm, Hand fan), WWF toys, Cabbage cape, Cruciferous codex | Diango's Toy Store; first use adds them to his list |
| Mystic cards | Diango's Redeem-code |
| Holiday tool | Nobody: on live only Jagex staff hand it out |

Holiday music unlocks with its holiday's event ([music.md](https://github.com/RSPSApp/tsps/blob/main/server/docs/music.md)).

**Room for an event's rewards** (`Room.SeasonalEvents.js`). An event gives all of its items or none. A noted reward that
stacks on what the player carries needs no free slot (the 2025 Christmas event asks for 12 in any case, as live did). With
too few free slots the player reads the line of the event's transcript, in a text box with the number in red. A stack so
full that it can't take two more is told by name instead: "You can't carry any more noted pumpkins. Put some away to receive
your Halloween event rewards." That line is ours. The Wiki has none for it, and more free slots wouldn't help. Fred, who
hands over Halloween 2025's noted rewards on a later talk, says it in the chat, as the transcript has no such talk.

**Known gaps.** Diango's Toy Store lacks the painted shortsword, kiteshield and shortbow that the Wiki lists
(`shops.json` is generated, so this needs a new osrsreboxed-db export). These item options do nothing yet, because no
source shows what the player does: the Easter basket's Fling, the prop sword's Slash, the love crossbow's Enamour, the dragon
candle dagger's Celebrate and the mystic cards on another player, and trick-or-treating another player with the treat
cauldron. The Oculus orb's Scry is recorded (rsprox 232/3204 ticks 2420-4357) but needs a free camera mode that the server
can't yet ask the client for. Whack with a rubber chicken works (`WhackWeapons.plugin.js`), without the fumble, whose chance
has no source. In Gilbert's meadow, lighting a fire,
planting and trapping are not refused as on live.

## The events

- **Transcript lines** counts the spoken lines of the event's Wiki transcript in `event-dialogues.json`.
- **Left in the cache** counts names that carry the event's own prefix (`hw24_`, `osb10_`) in the cache of
  9 December 2026, noted and placeholder items included. Early events have no prefix, so "–" says nothing about their
  items, which all still exist. Where no NPCs or objects are left, a rebuild needs them from an archived cache
  ([definition-archives.md](https://github.com/RSPSApp/tsps/blob/main/server/docs/definition-archives.md)).
- **Here** is whether the event itself can be played on this server.

### Christmas

| Year | Name | Transcript lines | Left in the cache | Here |
|---|---|---|---|---|
| [2013](https://oldschool.runescape.wiki/w/2013_Christmas_event) | – | 70 | – | no |
| [2014](https://oldschool.runescape.wiki/w/2014_Christmas_event) | – | 265 | – | no |
| [2015](https://oldschool.runescape.wiki/w/2015_Christmas_event) | – | 137 | 1 object, 8 items, 11 varbits | no |
| [2016](https://oldschool.runescape.wiki/w/2016_Christmas_event) | Carol's Christmas | 118 | 36 items, 3 varbits, 2 animations | no |
| [2017](https://oldschool.runescape.wiki/w/2017_Christmas_event) | – | 338 | 35 items, 14 varbits | no |
| [2018](https://oldschool.runescape.wiki/w/2018_Christmas_event) | – | 204 | 3 objects, 18 items, 8 varbits | no |
| [2019](https://oldschool.runescape.wiki/w/2019_Christmas_event) | – | 248 | 16 items, 6 varbits | no |
| [2020](https://oldschool.runescape.wiki/w/2020_Christmas_event) | – | 276 | 5 NPCs, 50 objects, 37 items, 16 varbits | [Sled Racing](sled-racing.md) stays playable |
| [2021](https://oldschool.runescape.wiki/w/2021_Christmas_event) | – | 687 | – | no |
| [2022](https://oldschool.runescape.wiki/w/2022_Christmas_event) | – | 671 | 1 NPC, 111 objects, 36 items, 12 varbits | no |
| [2023](https://oldschool.runescape.wiki/w/2023_Christmas_event) | Boredom with icing on top | 166 | 7 objects, 4 items, 18 varbits | no |
| [2024](https://oldschool.runescape.wiki/w/2024_Christmas_event) | A dog's not just for Christmas | 228 | 5 NPCs, 61 objects, 16 items, 12 varbits | no |
| [2025](https://oldschool.runescape.wiki/w/2025_Christmas_event) | Christmas Din-Dins at the Blue Moon Inn | 203 | 21 objects, 10 items, 13 varbits | yes, [source](https://github.com/RSPSApp/tsps/blob/main/server/docs/christmas-2025-source.md) |

### Halloween

| Year | Name | Transcript lines | Left in the cache | Here |
|---|---|---|---|---|
| [2013](https://oldschool.runescape.wiki/w/2013_Halloween_event) | – | 111 | – | no |
| [2014](https://oldschool.runescape.wiki/w/2014_Halloween_event) | Mansion of Death | 95 | – | no |
| [2015](https://oldschool.runescape.wiki/w/2015_Halloween_event) | – | 141 | 13 items, 17 varbits | no |
| [2016](https://oldschool.runescape.wiki/w/2016_Halloween_event) | – | 182 | 17 items, 20 varbits | no |
| [2017](https://oldschool.runescape.wiki/w/2017_Halloween_event) | – | 282 | 3 objects, 14 items, 28 varbits | no |
| [2018](https://oldschool.runescape.wiki/w/2018_Halloween_event) | The Chambers of Eric | 251 | 3 NPCs, 26 items, 16 varbits | no |
| [2019](https://oldschool.runescape.wiki/w/2019_Halloween_event) | – | 273 | 1 object, 32 items, 5 varbits, 3 animations | no |
| [2020](https://oldschool.runescape.wiki/w/2020_Halloween_event) | – | 425 | 2 NPCs, 3 objects, 28 items, 5 varbits, 1 animation | no |
| [2021](https://oldschool.runescape.wiki/w/2021_Halloween_event) | – | 706 | 1 NPC, 19 items, 13 varbits, 1 animation | no |
| [2022](https://oldschool.runescape.wiki/w/2022_Halloween_event) | – | 333 | 13 NPCs, 119 objects, 46 items, 16 varbits | no |
| [2023](https://oldschool.runescape.wiki/w/2023_Halloween_event) | Trick-or-treating Reloaded | 138 | 1 NPC, 13 items, 14 varbits, 1 animation | no |
| [2024](https://oldschool.runescape.wiki/w/2024_Halloween_event) | Pumpkin by numbers | 195 | 7 NPCs, 294 objects, 142 items, 24 varbits, 9 animations | yes, switched off, [source](https://github.com/RSPSApp/tsps/blob/main/server/docs/halloween-2024-source.md) |
| [2025](https://oldschool.runescape.wiki/w/2025_Halloween_event) | Spook-a-thon Decoration Contest | 131 | 1 NPC, 6 objects, 13 items, 12 varbits | yes, [source](https://github.com/RSPSApp/tsps/blob/main/server/docs/halloween-2025-source.md) |

### Easter

| Year | Name | Transcript lines | Left in the cache | Here |
|---|---|---|---|---|
| [2013](https://oldschool.runescape.wiki/w/2013_Easter_event) | – | 73 | – | no |
| [2014](https://oldschool.runescape.wiki/w/2014_Easter_event) | – | 98 | – | no |
| [2015](https://oldschool.runescape.wiki/w/2015_Easter_event) | Choc 'n' Load | 66 | 4 items, 2 varbits | no |
| [2016](https://oldschool.runescape.wiki/w/2016_Easter_event) | The Easter Bunny's Workshop | 27 | 8 items | no |
| [2017](https://oldschool.runescape.wiki/w/2017_Easter_event) | – | 115 | 39 items, 6 varbits | no |
| [2018](https://oldschool.runescape.wiki/w/2018_Easter_event) | – | 213 | 27 items | no |
| [2019](https://oldschool.runescape.wiki/w/2019_Easter_event) | – | 156 | 12 items, 16 varbits, 2 animations | no |
| [2020](https://oldschool.runescape.wiki/w/2020_Easter_event) | – | 364 | 16 items, 7 varbits | no |
| [2021](https://oldschool.runescape.wiki/w/2021_Easter_event) | – | 546 | 7 items, 7 varbits | no |
| [2022](https://oldschool.runescape.wiki/w/2022_Easter_event) | – | 790 | 1 NPC, 25 items, 10 varbits, 6 animations | no |
| [2023](https://oldschool.runescape.wiki/w/2023_Easter_event) | The Egg Mould Hunt | 263 | 11 objects, 23 items, 1 varbit | no |
| [2024](https://oldschool.runescape.wiki/w/2024_Easter_event) | Eggregious sin, shellfless redemption | 455 | 122 objects, 17 items, 18 varbits, 7 animations | no |
| [2025](https://oldschool.runescape.wiki/w/2025_Easter_event) | One glum bunny | 890 | 62 objects, 36 items, 24 varbits, 3 animations | no |
| [2026](https://oldschool.runescape.wiki/w/2026_Easter_event) | The brave chocolate egg | 98 | 3 objects, 19 items, 11 varbits | yes, [source](https://github.com/RSPSApp/tsps/blob/main/server/docs/easter-2026-event.md) |

### Birthdays and anniversaries

| Year | Name | Transcript lines | Left in the cache | Here |
|---|---|---|---|---|
| [2014](https://oldschool.runescape.wiki/w/2014_Birthday_event) | – | 77 | – | no |
| [2015](https://oldschool.runescape.wiki/w/2015_Birthday_event) | – | none | – | no |
| [2016](https://oldschool.runescape.wiki/w/2016_Birthday_event) | – | 41 | 1 item | no |
| [2017](https://oldschool.runescape.wiki/w/2017_Birthday_event) | Party Pete's Birthday Bash | 209 | 1 item, 19 varbits, 1 animation | no |
| [2018](https://oldschool.runescape.wiki/w/2018_Birthday_event) | – | 101 | 5 NPCs, 59 objects, 10 items, 4 varbits, 4 animations | no |
| [2019](https://oldschool.runescape.wiki/w/2019_Birthday_event) | – | 61 | 11 objects, 5 items, 2 varbits, 1 animation | no |
| [2020](https://oldschool.runescape.wiki/w/2020_Birthday_event) | – | 201 | 6 items | no |
| [2021, 20th](https://oldschool.runescape.wiki/w/20th_Anniversary_event) | – | 398 | 20 items, 2 varbits | no |
| [2021](https://oldschool.runescape.wiki/w/2021_Birthday_event) | – | 353 | 3 NPCs, 17 items, 10 varbits, 2 animations | no |
| [2022](https://oldschool.runescape.wiki/w/2022_Birthday_event) | – | 434 | 55 items, 8 varbits | no |
| [2023](https://oldschool.runescape.wiki/w/2023_Birthday_event) | The Great Gielinor Cake Off | 279 | 13 NPCs, 102 objects, 37 items, 12 varbits | no |
| [2024](https://oldschool.runescape.wiki/w/2024_Birthday_event) | – | 7 | 1 varbit | no |
| [2025](https://oldschool.runescape.wiki/w/2025_Birthday_event) | – | 34 | 4 items, 1 varbit | no |
| [2026, 25th](https://oldschool.runescape.wiki/w/25th_Anniversary_event) | 25 Years, 25 Mementos | 296 | 2 NPCs, 3 objects, 9 items, 28 varbits | yes, [source](https://github.com/RSPSApp/tsps/blob/main/server/docs/anniversary-2026-source.md) |

### Pride

| Year | Name | Transcript lines | Left in the cache | Here |
|---|---|---|---|---|
| [2017](https://oldschool.runescape.wiki/w/Gilbert%27s_Colours) | – | 56 | 8 items | no |
| [2022](https://oldschool.runescape.wiki/w/2022_Pride_event) | – | 405 | 1 NPC, 18 objects, 23 items, 3 varbits | no |
| [2023](https://oldschool.runescape.wiki/w/2023_Pride_event) | The Perplexed Poets | 281 | 11 objects, 30 items, 3 varbits | no |
| [2024](https://oldschool.runescape.wiki/w/2024_Pride_event) | The Adventures of Kit Breaker | 361 | 1 NPC, 28 items, 14 varbits | no |

### Midsummer

| Year | Name | Transcript lines | Left in the cache | Here |
|---|---|---|---|---|
| [2013](https://oldschool.runescape.wiki/w/2013_Midsummer_event) | – | 17 | – | no |
| [2014](https://oldschool.runescape.wiki/w/2014_Midsummer_event) | – | 66 | – | no |
| [2015](https://oldschool.runescape.wiki/w/2015_Midsummer_event) | – | 66 | 2 items | no |
| [2016](https://oldschool.runescape.wiki/w/2016_Midsummer_event) | – | 59 | 2 items | no |
| [2017](https://oldschool.runescape.wiki/w/2017_Midsummer_event) | – | 58 | 2 items | no |

### April Fools

| Year | Name | Transcript lines | Left in the cache | Here |
|---|---|---|---|---|
| [2013](https://oldschool.runescape.wiki/w/2013_April_Fools) | – | none | – | no |
| [2014](https://oldschool.runescape.wiki/w/2014_April_Fools) | – | 60 | – | no |
| [2015](https://oldschool.runescape.wiki/w/2015_April_Fools) | – | 64 | 3 items, 1 varbit | no |
| [2016](https://oldschool.runescape.wiki/w/2016_April_Fools) | Evolution of Cabbage | 50 | 15 items, 5 varbits, 1 animation | no |
| [2017](https://oldschool.runescape.wiki/w/2017_April_Fools) | – | none | – | no |
| [2018](https://oldschool.runescape.wiki/w/2018_April_Fools) | Advanced Warfare | none | – | no |
| [2020](https://oldschool.runescape.wiki/w/2020_April_Fools) | Pet Ranching | none | – | no |
| [2021](https://oldschool.runescape.wiki/w/Mod_Errol#2021_April_Fools) | – | none | – | no |

### Valentine's Day and Thanksgiving

| Year | Name | Transcript lines | Left in the cache | Here |
|---|---|---|---|---|
| [Valentine's 2014](https://oldschool.runescape.wiki/w/2014_Valentine%27s_Day_event) | – | 18 | – | no |
| [Thanksgiving 2013](https://oldschool.runescape.wiki/w/2013_Thanksgiving_event) | – | 27 | – | no |
| [Thanksgiving 2014](https://oldschool.runescape.wiki/w/2014_Thanksgiving_event) | – | none | 1 item | no |

## What is worth building

**First, live's next events.** One event per holiday is what live runs, its cache and transcript are fresh, recordings
appear while it runs, and it unlocks all the older rewards. Nothing below adds a reward a player cannot already get.

**Halloween 2024, Pumpkin by numbers, is built but switched off**, because live has run it only once. It was the only past
event with all three sources: a complete transcript, its people and scenery still in the running cache, and a public
recording of someone playing it. When it runs is the server owner's choice: enable `halloween-2024` in `events.json` with a
window of its own, or use `::forceevent halloween-2024 on`.

**Not without a recording:**

- Halloween 2022, Christmas 2022, Christmas 2024, Easter 2024, Easter 2025 and Birthday 2023 have full transcripts and most of
  their objects, but searching rsprox.net for up to 48 objects and 16 varbits of each found nobody playing them, and
  rsprox.com starts on 12 October 2026, after all of them. Tiles, timings and cutscenes would be guesses.
- Older events have also lost their NPCs and objects from the cache. Their rewards are all a player would miss, and those are
  obtainable.
- April Fools 2013, 2017, 2018, 2020 and 2021 were short jokes (fake rares, chat messages, XP drops, website posts, a video), not events to play.
