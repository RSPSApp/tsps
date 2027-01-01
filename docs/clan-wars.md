# Clan Wars

Battles between two teams through the purple Challenge portal at Ferox Enclave. A team is
a chat-channel or a clan. Its captains agree the terms on the game's own setup screen. The
white free-for-all portal is separate and belongs to Ferox.

There are no rewards: no items, no currency, no points to spend. The Wiki lists none.

The code is `server/plugins/minigames/ClanWars.plugin.js` and its units in
`server/plugins/minigames/clanwars/`:

| Unit | What it holds |
| --- | --- |
| `Common` | Who is in which battle; a player's teams and whether they may lead one |
| `Rules` | The terms, their values and what they mean |
| `Negotiation` | Challenge, setup screen, confirmation |
| `Screens` | Which open window an offer was made on, and whether it still stands |
| `Match` | A battle from the last Accept to its result; the Challenge portal |
| `Layout` | The fourteen arenas |
| `Restrictions` | What the agreed terms forbid |
| `Keeping` | What leaving and dying take from a player, and what stays theirs |
| `Hill`, `Oddskull` | The two objectives |
| `Symbols`, `Ghasts` | What only Ethereal and Ghastly Swamp have |
| `Viewing` | The viewing orbs |

## Sources

- [Wiki, Clan Wars, revision 15379109](https://oldschool.runescape.wiki/w/Clan_Wars?oldid=15379109).
  "The Wiki" below is this page unless another is named.
- The target cache, `osrs-243_2026-12-09`, read as text in the
  [pinned dump](https://github.com/Joshua-F/osrs-dumps/tree/3744a6e25912a2802d3f98cbe1caecac66aa4687):
  interfaces `clanwars_setup`, `clanwars_confirm`, `clanwars_hud`, `clanwars_view` and
  `clanwars_gameover`; the `clanwars_*` varbits, locs and NPCs; the enums and scripts named below;
  the arena maps.
- [Update of 21 January 2026](https://oldschool.runescape.wiki/w/Update:Holy_Moleys_and_the_Hooded_Slayer_Helm_are_Here!?oldid=15111366),
  which describes the hill's markers.
- Recordings: none. On 23 December 2026 the public RSProx recordings held the free-for-all
  portal but no team battle. What only a recording could settle is listed under
  [TSPS choices](#tsps-choices).

## What live has, and what TSPS has

Compared on 23 December 2026.

### Built

| Live | Source | TSPS |
| --- | --- | --- |
| Fourteen arenas | Enums 929 and 930, the maps | All fourteen. [Ethereal](#ethereal) was the last |
| Last Team Standing, kill targets, time limits | Enums 374–376 and 1119 | All |
| King of the Hill, seven targets | Enum 377, HUD script 595, the Wiki | [All seven, on every arena](#king-of-the-hill) |
| Oddskull, three targets | Enum 1120, the Wiki | [All three, on every arena](#oddskull) |
| A combat term covers a kind of combat, not a list of weapons | Enums 913–926 and 932 | [By that rule](#combat-terms), so a new weapon or spell is covered at once |
| Ignore freezing, Single Spells, Powered Staves, Blighted VLS | Enums 931–934 | All. PJ timer can be ticked too, [but does nothing](#left-out) |
| Terms that make no battle are refused | Script 590 | The same terms, in the script's own words |
| Clans as well as chat-channels | [Wiki, Clan Settings](https://oldschool.runescape.wiki/w/Clan_Settings); varbit `clanwars_useclansystem` | [Both](#teams) |
| Watching a battle from the lobby | [Wiki, Challenge portal, revision 15368084](https://oldschool.runescape.wiki/w/Challenge_portal?oldid=15368084) | [Through the Challenge portal](#watching) |
| Stats restored on leaving | [Wiki, Exit portal, revision 14843334](https://oldschool.runescape.wiki/w/Exit_portal_(Clan_Wars)?oldid=14843334) | The free-for-all portal's restore, also after logging out or losing the connection |
| Four members' arenas | Enum 935 | Refused on a free world |
| Attack isn't the left click on a teammate, "as if you were all wearing the same team cape" | [Update of 24 July 2014](https://oldschool.runescape.wiki/w/Update:F2P_Trial_Expansion_%26_More?oldid=13217193); the cache's `clanwars_teamcape_*` | [The same capes](#teams) |
| No mithril seeds | [Update of 20 October 2016](https://oldschool.runescape.wiki/w/Update:Halloween_2016?oldid=11842712) | [Refused](https://github.com/RSPSApp/tsps/blob/main/server/docs/mithril-seeds.md#places-without-flowers), here and in the free-for-all |
| Leaving the chat-channel during a battle needs a right-click | Script 1658 | The client's own script, from `clanwars_myteam` |

### Left out

| Live | Why it isn't here |
| --- | --- |
| Exact chat messages, except those the cache holds | No recording. TSPS wording is used where the cache has no line |
| Ammunition, skull and charges after a battle | No source says any of it is given back, so none is |
| Where fighters land, the two jails and the preparation wall | Not marked in the maps or on the Wiki. The tiles are [TSPS choices](#arenas) |
| What the PJ timer does | It protects somebody fighting "in single-way combat areas" (enum 932 and the Wiki). Wasteland is all multi-way, by the [update of 26 June 2014](https://oldschool.runescape.wiki/w/Update:Midsummer_Event?oldid=14354395), and no source gives another arena single-way ground, so there is nowhere for it to act |
| Tournament areas | Not part of the Challenge portal |

## A battle from start to finish

1. In the Clan Wars building, two players who may lead different teams choose Challenge on each
   other. That opens the setup screen for both. Choosing it again changes nothing. Any other click
   on the world closes the screen, as it closes any other, and calls the challenge off for both.
2. Either may change a term. A change clears both Accepts, starts the screen's own five-second
   delay and is shown to both.
3. After both Accept, the confirmation lists every term. After both confirm, both teams are told
   and preparation starts: two minutes behind a wall (the Wiki).
4. Members enter by the Challenge portal, after a confirmation that lists the terms again. As at the
   other activities, joining and watching are refused during combat with another player, until 16
   ticks after their last attack (ours; live's answer isn't recorded).
5. The wall goes and the battle runs until its objective is met or a team has nobody left. The
   portal at either landing lets a fighter forfeit.
6. The result screen shows, and everybody is back in the lobby with their stats restored. Leaving a
   battle ends its fight, so the next activity is open at once.

Death is safe. Items stay with the player, exactly as they were; nothing is copied or rebuilt.
Food, runes, ammunition and charges that were used stay used. Arrows still on the ground vanish
with the arena. Presets can't be loaded during a battle. A player who logs out leaves the battle
and is in the lobby at the next login, also after a server restart. Experience follows the setting
that the white portal's Disable-XP option saves.

The defeated go to their team's jail, which has viewing orbs and a portal. The portal "returns you
to the lobby area" ([Wiki, revision 15201299](https://oldschool.runescape.wiki/w/Portal_(Clan_Wars)?oldid=15201299)).
Unless the battle is Last Team Standing, they can come back in from there.

### Teams

A chat-channel is led by its owner or anybody ranked captain or higher (the Wiki). A clan is led by
whoever its "Initiate Clan Wars" setting allows. A clan can fight a chat-channel. The client is told
which kind by `clanwars_useclansystem`. Guests in a clan channel are not on its team. If somebody
is in both a chat-channel and a clan, the chat-channel comes first. Captains who share a group
challenge for another one they lead.

Everybody in a battle wears a hidden Clan wars cape. The cache has two sets, one for each side: teams
100 and 101. A cape goes in the beard's place and is that beard, so nobody looks different. The plain
one is an empty model, for a face under a helm. The client compares the teams to order the menu
(`Capes.ClanWars.js`).

A side is at most 100 fighters, whatever the cap (the Wiki). The jailed, and those on their way
back, keep their place in it.

### Winning

| Mode | Values | Won by |
| --- | --- | --- |
| Last Team Standing | 0 | The other team having nobody left, or five or fewer with Ignore 5 |
| Kills | 1–8 | 25, 50, 100, 200, 500, 1,000, 5,000 or 10,000 kills |
| King of the Hill | 9–15 | 80, 250, 750, 1,500, 2,500, 4,000 or 6,000 points |
| Time | 16–20 | Most kills in 5, 10, 20, 60 or 120 minutes |
| Oddskull | 21–23 | 100, 300 or 500 points |

- Nobody can join Last Team Standing once it has begun. In the other modes fighters may come and go.
- Leaving the channel or clan during a battle counts as a kill for the other team, unless the terms
  say "No penalty".
- With the 60-second rejoining term, the wait starts when the death ends. Leaving, logging out or
  being refused doesn't shorten or restart it.
- A kill counts for the opponent who earned it. Deaths to anything else score nothing.

### King of the Hill

"King of the Hill points are earned when one team has more players within the highlighted King of
the Hill area" (the Wiki). The area is a square, outlined in the colour of whoever holds it (the
January 2026 update).

- The markers are the cache's `clanwars_hill_*`. White means nobody holds it. A team's colour has
  two strengths: one while the other team is in the square too, one when it's alone there.
- The HUD shows Hill points from `clanwars_points_1` and `clanwars_points_2`. Kills don't score.
- The dead and the jailed don't hold the hill.

### Oddskull

From the Wiki's [item](https://oldschool.runescape.wiki/w/Oddskull?oldid=15368088),
[NPC](https://oldschool.runescape.wiki/w/Oddskull_(NPC)?oldid=15368095) and
[release update](https://oldschool.runescape.wiki/w/Update:Clan_Wars_Game_Modes_%26_More?oldid=11842615):

- The skull appears in the middle as the battle begins. Taking it needs both hands free.
- The holder can't attack, ghasts and energy sprites included. Their team gets three points every
  four ticks.
- Death drops it. A skull nobody takes returns to the middle.

There is only ever one skull. Taking it off, swapping a weapon in, dying, leaving and logging out
all put it on the ground. It can't be traded, banked or saved.

### Watching

The Challenge portal "is also used to observe an ongoing battle" (its Wiki page). A member of
either team who can't join the fighting, because their side is full or it's Last Team Standing, is
offered to watch instead, once the battle has begun. Watchers go to their own team's jail, can't
fight or be attacked, and don't take a place in the team. Anybody else is told that their team has
no battle to join.

An orb's five buttons show the five places the arena's map marks with `clanwars_viewing_*`. The
viewer is hidden and can't act while looking. Closing the screen, leaving, dying and the end of the
battle all return them to normal.

## Combat terms

A term asks what is being used, not which weapon it is. The refusal is the setup screen's own
description of the term.

| Term | Effect |
| --- | --- |
| Melee: Disabled | No melee attacks, melee specials included |
| Ranging: Disabled | No ranged attacks from any weapon, ranged specials included |
| Magic: Standard spells | Only the standard spellbook |
| Magic: Classic F2P | Only its free spells, without Snare (enum 918 leaves it out by name) and Tele Block (once members-only) |
| Magic: Binding only | Only Bind, Snare and Entangle |
| Magic: Disabled | No magical combat. The standard book's utility spells still work |
| Food or Drinks: Disabled | Nothing to eat, or to drink. No Food also stops healing potions |
| Prayer: No overheads, or Disabled | Refused, and switched off on entry if already on |
| Special attacks: No Staff of the Dead | No Power of Death, from any of the four staves that have it |
| Special attacks: Disabled | None |
| Ignore freezing | Damage lands, but nothing freezes a fighter. A freeze from before stays |
| Single Spells | "Multi-target attacks (such as chinchompas) will hit only one target" (enum 932) |
| Powered Staves | Unticked, none can be used on players. Ticked, all but the Eye of Ayak, Bone staff and Dawnbringer can ([powered staves](powered-staves.md#on-other-players)). Tumeken's shadow then uses the worn Magic bonuses [without its multiplier](tumekens-shadow.md#against-players) |
| Blighted VLS | Unticked, Vesta's blighted longsword can't be used |

- Magic Disabled or Binding only also stops powered staves, magical specials and Power of Death
  ([Wiki, Staff of the Dead](https://oldschool.runescape.wiki/w/Staff_of_the_Dead?oldid=15361545)).
- The terms bind players. A ghast attacks whatever they say.
- A term is asked when an attack starts. A hit already in the air lands, unless one of the two has
  died, left or joined since ([TSPS choices](#tsps-choices)).
- On a PvP world the terms alone decide. The world's level range stays outside the battle.

Two core hooks serve this, and any area can use them: `canFreeze` and `canHitSecondary`
(`server/docs/agents/areas.md`).

## Arenas

Each arena is a private copy of its cache map, made for one battle. The map supplies the scenery,
both kinds of portal, the orbs and the orbs' views. TSPS picked the landings, the jails, the
preparation wall and the middle. Tests check them against the map: the wall keeps the landings
apart and they are joined without it, the jails are closed off, and removing the wall restores
every collision flag. Tiles are the cache map's.

| Value | Arena | Map corner | Landings | Jails | Wall | Middle |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | Wasteland | 3264,4992 | 3296,5010 · 3296,5100 | 3317,5053 · 3317,5058 | y 5055 | 3296,5055 |
| 1 | Plateau | 3264,4928 | 3293,4933 · 3293,4986 | 3323,4943 · 3323,4976 | y 4959 | 3293,4959 |
| 2 | Sylvan Glade | 3392,4992 | 3424,5000 · 3424,5048 | 3423,5020 · 3424,5027 | y 5023 | 3419,5023 |
| 3 | Forsaken Quarry | 3392,5056 | 3424,5066 · 3424,5109 | 3428,5085 · 3419,5090 | y 5087 | 3432,5087 |
| 4 | Turrets | 3136,4992 | 3160,5010 · 3160,5100 | 3167,5004 · 3168,5105 | y 5055 | 3167,5055 |
| 5 | Clan Cup Arena | 3136,4928 | 3150,4960 · 3185,4960 | 3141,4957 · 3194,4957 | x 3167 | 3167,4960 |
| 6 | Soggy Swamp | 3392,4928 | 3409,4934 · 3439,4985 | 3396,4932 · 3451,4987 | y 4959 | 3423,4959 |
| 7 | Ghastly Swamp | 3392,4928 | 3409,4934 · 3439,4985 | 3396,4932 · 3451,4987 | y 4959 | 3423,4959 |
| 8 | Northleach Quell | 3392,4864 | 3406,4880 · 3445,4915 | 3420,4899 · 3427,4899 | y 4895 | 3432,4888 |
| 9 | Gridlock | 3456,4800 | 3465,4829 · 3575,4899 | 3519,4861 · 3519,4865 | x 3519 | 3518,4868 |
| 10 | Ethereal | 3328,4992 | 3346,5001 · 3370,5051 | 3387,5022 · 3388,5030 | none | 3330,5032 |
| 11 | Classic | 3392,4672 | 3423,4690 · 3423,4787 | 3448,4727 · 3448,4744 | y 4735 | 3423,4737 |
| 12 | Lumbridge Castle | 3392,4800 | 3417,4810 · 3417,4843 | 3436,4822 · 3436,4831 | y 4826 | 3422,4826 |
| 13 | Falador Park | 3456,4736 | 3472,4759 · 3512,4759 | 3461,4760 · 3469,4745 | x 3496 | 3493,4755 |

The middle is where the Oddskull appears and the hill lies: the reachable tile nearest the centre
of the playing ground that is as far from one landing as from the other, within three steps, with
at least 20 open tiles in the 7x7 around it.

Notes on single arenas:

- **Wasteland.** The Wiki's table says single combat near the portals. Its changes list and the
  [update of 26 June 2014](https://oldschool.runescape.wiki/w/Update:Midsummer_Event?oldid=14354395)
  say the whole map is multi-way, so it is. Its trees have no options in the cache.
- **Lumbridge Castle, Falador Park, Northleach Quell.** The sink, range, fountains, doors and trees
  that have an option in the map work as they do elsewhere, on the arena's own copy.
- **Turrets.** The towers are walked up; the map has no ladders.

### Ethereal

Floating islands on the map's top level. The gaps keep the teams apart, so there is no wall.

- Sixteen mystic symbols are "used to teleport around the arena" and wake "once the fight begins"
  (the Wiki). They lie across the gaps in facing pairs, and each leads to the one it faces.
- Each is kept awake by an energy sprite (NPC 6624, 60 Hitpoints), which doesn't fight. Kill it and
  the symbol is inert until the sprite returns "in exactly one minute"
  ([Mystic symbol, revision 14836902](https://oldschool.runescape.wiki/w/Mystic_symbol?oldid=14836902);
  [Energy sprite, revision 15199689](https://oldschool.runescape.wiki/w/Energy_sprite?oldid=15199689)).

### Ghastly Swamp

Soggy Swamp's map with ghasts, which appear after the fighting begins (the Wiki). They are the
level 109 form, with no drops and no Prayer experience
([Ghast, revision 15368042](https://oldschool.runescape.wiki/w/Ghast?oldid=15368042)).

- Two ghasts start at 3410,4936 and 3438,4983. Killed ghasts don't return.
- A ghast's attack misses 7 times in 10, whatever the player wears. Otherwise it rots one piece of food, or does
  1 to 3 damage if there is none (Ghast page, which describes ghasts in general).
- Deaths to a ghast are safe and score nobody a kill.

## TSPS choices

No source settles these. A recording of a team battle would replace them.

| Choice | What TSPS does |
| --- | --- |
| First offer | Everything allowed, Last Team Standing on Plateau: what the unset varbits mean |
| What ends a Challenge nobody has answered | Either captain logging out or leaving the team they challenged for, the challenger teleporting or being moved by force, and a server stop. Walking about and looking at other windows don't |
| What ends setup and the confirmation, for both captains | Either of them leaving their tile, teleporting, being moved by force, dying, logging out, no longer leading their team, or having the screen closed or replaced. A chatbox or a prompt beside it doesn't. Both stop following and walking when setup opens, so a walk already under way ends nothing |
| What closes the portal's confirmation | The same, for that player alone, and leaving the side it was offered for. Somebody left without a side is told "You cannot enter this battle now." |
| Which clicks count | Only those on the screen that made the offer. The client's Play button shows the same offer again, and a click from before it does nothing |
| Landings, jails, walls and middles | The table above |
| Hill | One 7x7 square on the middle, one point a tick. Enum 375 speaks of "hills", so live may have several |
| Hill markers | On the square's open tiles only. Ethereal's middle island is narrow and shows seven |
| Skull timing | First points four ticks after taking it; 100 ticks on the ground before it returns |
| Symbols | One sprite each, beside it. The traveller lands next to the facing symbol |
| Ghasts | How many, where they start and that they don't return. They stay melee attackers, so Protect from Melee stops the rot and the damage |
| Watchers | Go to their own team's jail |
| Place in the team | Kept for 200 ticks after taking the jail's portal, so a 1v1 doesn't end while somebody walks back |
| Empty sides | A team with nobody left loses. If both are empty, or time ends level, nobody wins |
| Ignore 5 | Only with Last Team Standing. What it would mean where fighters return isn't recorded |
| When terms apply | From entering until leaving, the jail included |
| Chat-channel or clan | The chat-channel first, for somebody in both |
| Magic Disabled | Also shuts the other spellbooks' spells on oneself and friends, such as Vengeance and Heal Other |
| Spells from the jail | The jailed and the watching can cast the standard spellbook only, so nobody heals or empowers a fighter from outside the team |
| Hits in the air | Another player's hit on its way keeps somebody out until it has landed and the fight is over. Any others are dropped when somebody goes in, to fight or to watch. All are dropped when they die, leave or the battle ends, so none lands at Ferox. What they cost stays spent |
| Bleeds and burns | End there too: a Morrigan's javelin's bleed, burning claws' burn. A Blood Sacrifice ends by its own rule: it "will no longer be affected upon teleporting or leaving an instance" ([Wiki, Ancient godsword](https://oldschool.runescape.wiki/w/Ancient_godsword?oldid=15318997)). Ours is what counts as teleporting: every teleport cast, any other move of five tiles or more (a ladder or a cave entrance too) and a death's own move. A hop over the Wilderness Ditch, an Agility shortcut and the Chaos Elemental's or an Elder Chaos druid's teleport of under five tiles don't count: they go by the distance alone |
| Freezes and Tele Blocks | End on leaving, with the restore. Ferox doesn't protect a Tele Blocked player, so on a PvP world a battle's would leave its target open to attack there. There a Tele Block from before the battle runs on, through a death in it too, until its time is up or its target logs out, which ends any Tele Block. Elsewhere it ends on entering, as it does wherever one leaves the Wilderness (`server/plugins/combat/TeleBlock.plugin.js`) |
| A corruption spell | What is left of its Prayer drain (12 points at most) runs on after leaving. A death ends it, as anywhere |
| Skulls | A battle takes none away: one brought in stays, through a death too, as in the free-for-all arena. On a PvP world attacking in a battle gives one, and it stays as well |
| A ring of recoil | A death doesn't charge it again: what it has left stays as it was |
| Power of Death from before | Runs out by its own rules. Joining, dying and leaving don't end it |
| No Food | A phoenix necklace still heals: it is worn, not eaten |

## Tests

- `server/tests/clan-wars-rules.test.cjs`: the terms against the cache's enums.
- `server/tests/clan-wars-game.test.cjs`: battles through real clicks, arenas against their maps,
  every combat term, the objectives, deaths, watching and clans. The whole file takes several
  minutes; one part is
  `node --test --test-name-pattern="King of the Hill" tests/clan-wars-game.test.cjs`.
- `server/tests/special-attack-targeting.test.cjs`: `canHitSecondary`.
- `client/tests/clan-wars-team-cape.test.ts`: every beard's cape, the player's look and the menu.
