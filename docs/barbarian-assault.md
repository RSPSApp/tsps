# Barbarian Assault

`server/plugins/minigames/BarbarianAssault.plugin.js` plus the units in
`server/plugins/minigames/barbarianassault/`.

## Sources

- Behaviour: [Barbarian Assault](https://oldschool.runescape.wiki/w/Barbarian_Assault),
  [Strategies](https://oldschool.runescape.wiki/w/Barbarian_Assault/Strategies) and
  [Gambles](https://oldschool.runescape.wiki/w/Barbarian_Assault/Gambles).
- Rewards: [Gambles, revision 15338353](https://oldschool.runescape.wiki/w/Barbarian_Assault/Gambles?oldid=15338353)
  (tiers, tables, rares, clue, pet, collection log),
  [Transcript:Commander Connad, revision 15123652](https://oldschool.runescape.wiki/w/Transcript:Commander_Connad?oldid=15123652)
  (the gamble conversation and the wave reset question),
  [Honour points, revision 15300924](https://oldschool.runescape.wiki/w/Honour_points?oldid=15300924)
  (wave 10 puts the player back on wave 1) and
  [Barbarian Assault, revision 15404822](https://oldschool.runescape.wiki/w/Barbarian_Assault?oldid=15404822)
  (the 11 September 2014 wave reset). The reward shop itself is cache 243's interface 491:
  scripts 1364-1374 and enums 1403-1408.
- Ids: the active cache (`server/target.txt`), read with `yarn dump:widget` and the
  generated `NpcIdentifiers` / `ItemIdentifiers` / `ObjectIdentifiers` files.
- RSProx: the archive was searched for `Barbarian Assault`, the Penance NPC names and
  the BA varbits. There is **no indexed gameplay recording**. Recordings 2908, 2520,
  1521 and 787 only mention BA in achievement-diary/journal text, and 3934 logs in
  with BA role levels and points already set. Timings and numbers therefore come from
  the Wiki; the arena layout and object ids come from the cache.

## Arena

The cache carries two copies of the arena:

| Copy | Bounds | Used by |
| --- | --- | --- |
| `x 1864-1910, y 5448-5490` | southern copy | waves 1-9 |
| `x 1864-1910, y 5384-5426` | northern copy | wave 10 (craters and mushrooms) |

Each match gets a `PrivateArea` covering both copies (Wiki, revision 15404822: "in an
instanced area"), so any number of games run at once. The map already places the
launchers, traps, spring, lure cave, machines and caves; the match swaps the two
runner traps for the 2/1/0-charge objects and rebuilds them between waves. All matches
stand on the same tiles and use the same NPC ids: a match touches only objects in its
own area, and sets a wave's hitpoints and levels on each Penance it spawns, never on
the NPC's shared definition.

Entry is object 20226 (Barbarian Outpost ladder). The lobby is the surface around
Commander Connad (`2534, 3572`; `LOBBY_BOUNDS`). It is no `Area`: the Outpost stays an
ordinary place for everything else that happens there. Each member of the team is checked
on every tick instead, and is off it as soon as they have left the bounds by any way (on
foot, a teleport, another activity), log out or lose their connection, also while a fight
still keeps them in the world. The game starts after that tick's logouts and drops
whoever is teleporting or dying as well. Leaving during the countdown stops it, and the
others are told. The start closes any open window. One team forms at a time; the next can
form as soon as it has gone in, whatever games are on. The Wiki doesn't say what live
does when somebody leaves before the start, so the messages are ours. The Commander's generated `Talk-to` transcript owns
that menu option, so the ladder opens the role prompt (the prompt is titled from
Commander Connad); his `Get-rewards` option opens the reward shop. This is the one
place where the generated dialogue constrains the intended flow.

## Roles and calls

| Role | Calls | Hears |
| --- | --- | --- |
| Attacker | red/green/blue egg | controlled/accurate/aggressive/defensive |
| Collector | attack style | egg colour |
| Defender | poison (tofu/worms/meat) | bait (tofu/crackers/worms) |
| Healer | bait (tofu/crackers/worms) | poison (tofu/worms/meat) |

Calls change every 50 ticks (30 seconds). A horn action sets the partner's heard
call; acting on the old call is a real mistake. Attack styles map as the Wiki says:

| Style | Arrow | Spell |
| --- | --- | --- |
| Controlled | Bullet | Wind |
| Accurate | Field | Water |
| Aggressive | Blunt | Earth |
| Defensive | Barbed | Fire |

Wrong style attacks are refused, deal 2 recoil, and count after the first free one.
Cannon hits are team assists and do not count for the attacker's role points.

## Waves and points

Wave spawns and HP are the Wiki's wave table (initial + reserves). Wave 10 keeps the
normal penance and adds the Queen after all of them die or four minutes pass.

Points for waves 1-9 (Wiki formulas):

- Attacker: `(rangers - 1) + (fighters - 1) - wrong styles` (one wrong hit free).
- Collector: `(eggs collected - exploded) / 4.35`, collected capped at 60.
- Defender: `1.8 * runners killed - 6 * runners escaped` (escapes capped at -10).
- Healer: `0.7 * healers killed + hp replenished / 18 - wrong poison / 4`
  (healing capped at 28, poison penalty at -10).
- Team penalty: -3 per escaped runner, -1 per wrong style (after the free hit), and
  -1 per four wrong poison packs, each capped at -10. A wave pays at least 0.
- Kandarin hard diary pays 10% more (checked from the claimed diary rewards).
- Wave 10 pays 80 in the player's role and 5 in each other role.

Honour points are stored per role (cap 5,000). The client reads each role's points as
`512 * extra + base` (scripts 1371-1374), so they are sent split: the remainder after 512 to
varbits 4759-4762 and the multiples of 512 to varbits 4763-4766. Role levels are
varbits 3251/3253/3254/3255. Queen kills are sent the way script 1370 adds them up:
sixteens to varbit 2460, pairs to varbit 4767 and the odd one to the reward shop's
varp 263. The high gamble count is varbit 4768.

### Reward shop (interface 491)

Commander Connad's `Get-rewards`, and "Can I trade some of my points?" when talking to
him, open the cache's reward shop, interface 491 (`Rewards.BarbarianAssault.js`). Its
sixteen rows come from the cache: role level-ups (rows 1-4), the penance items (5-12),
the granite body (13) and the low, medium and high gambles (14-16). `Select` on a row
keeps it only when the client would select it too (script 1368: affordable by script
1369's rules and, for rows 5-10, 13 and 16, a Queen kill by enum 1404). `Accept` takes
the kept row and checks it again:

- a level-up costs that role's points, as before;
- a penance item costs its price in every role and needs a free slot; rows 5-10 need
  a Queen kill. The stock and prices are `SHOP_STOCK`, and the item is credited to
  the collection log;
- the granite body costs 95,000 coins after a Queen kill and is credited to the
  collection log;
- a gamble asks which role pays (Gambles below).

The generic `shops` definition stays registered by `Shop.BarbarianAssault.js`, so the
generated `shops.json` row (its canonical empty stock and the Commander Connad binding)
cannot erase it, but Get-rewards now opens interface 491 first.

The shop reads the player's wave from varp 262, which the server keeps per player in
`barbarian-assault:wave`. This server starts every match at wave 1, so the saved wave
follows the match: it is the wave being played when a wave starts, goes up by one
when a wave is won, goes back to 1 after wave 10, and stays the same when a wave is
lost. Connad's "Could I have my current wave reset to one?" also puts it back to 1.

### Gambles

`Gambles.BarbarianAssault.js`, from the Wiki's Gambles page (revision 15338353):

| Gamble | Cost, from one role | Requirement |
| --- | --- | --- |
| Low | 200 | wave 3 or higher |
| Medium | 400 | wave 6 or higher |
| High | 500 | one Queen kill |

Each tier's table has 32 entries at 1/32, with the noted entries handed over noted.
The high gamble first rolls a dragon med helm and a dragon chainbody at 1/16,000
each; it also always rolls an elite clue at 1/15 (through Treasure Trails, as the
Barrows chest does; past the clue cap the elite clue scroll warning says so) and the Penance pet at 1/1000 (through the pet system). A granite
helm or dragon chainbody from a gamble is credited to the collection log; the pet
credits itself.

Accepting a gamble asks "Which points would you like to spend?" with the four roles,
as Commander Connad's transcript (revision 15123652) has it. The chosen role pays,
the prize goes into the inventory and the tier's count goes up. Then Connad's opening
line and one of the transcript's three reveals play, and the item box closes it with
"[Low/Medium/High] level gamble count: [X].". The counts are saved per tier
(`barbarian-assault:low-gambles`, `barbarian-assault:medium-gambles` and
`barbarian-assault:high-gambles`); the high count is also the varbit and the
collection log's Barbarian Assault count.

Gambles and role upgrades spend the same role balances as the reward shop.
Points cannot be combined across roles.
The old `barbarian-assault:honour` aggregate is no longer spendable or persisted:
it duplicated role earnings without recording shop purchases or role upgrades,
so converting it would restore points players have already spent. Existing
per-role balances are retained. Legacy honour events credit the last played role
(Attacker if none has been played), rather than a second wallet.

## Supplies

Everything the arena hands out carries the untradeable and `barbarian-assault:arena`
item meta. A match area refuses player trades (and a global trade guard covers a
member outside the area), arena drops are refused, and cleanup removes only the
arena-marked copies in the inventory *and* the equipment slots, so a player's own
runes, arrows or penance gear are never taken. Reconnect cleanup uses the same
marker, so it also removes arena runes that the old role-item id list missed and
supplies that were equipped before the disconnect.

The four attacker arrows are registered with the combat engine as ordinary bow
ammunition (`Items.rangedAmmoHandler`): a bow resolves them, `checkAmmo` accepts
them only for an attacker in a live match, and the shot consumes the worn stack.
The cache carries no launch spotanim for these items, so they fly with the ordinary
arrow graphic and projectile. Arena arrows are consumed, never dropped, because a
floor drop would leave an untracked copy behind.

## Mechanics

- Collector: each Penance Fighter, Ranger, Healer and Runner drops two red, two
  green and two blue eggs; the correct colour is the attacker's call.
  Wrong colour explodes (5 damage, counts as exploded). The bag holds 2/4/6/7/8 by
  level. Hoppers load five of each colour; both launchers share the pool.
- Defender: bait is dropped with the item's Drop option. Good bait is the healer's
  current call; a runner eating good bait within one tile of a trap dies and spends
  one charge. Broken traps need a hammer and logs to fix.
- Healer: poisoned food is used on a Penance Healer. The correct poison deals 4 and
  then five hits each of 4, 3, 2 and 1, one every five ticks (54 in all); wrong
  food is refused with the Wiki message. A green egg's poison runs beside it: five
  hits of 1, every 5 ticks, or every 30 on a Healer.
- Queen: the collector takes yellow eggs, hands them to the healer (item-on-player),
  the healer dunks them in a poison crater, the attacker adds spikes and hands the
  egg to the defender, the defender dunks it in a lava crater, and the collector
  loads the omega eggs. Each handoff moves cleanup ownership to the holder. Eight
  omega hits kill her.

## Deliberate simplifications

- Firing a launcher is one object click that shoots at the nearest sensible target.
  The cache's turret interface (`495`) is not opened, because the target/ammo
  selection is client-heavy and no recording shows the server side.
- Logs and the hammer for trap repairs are not respawned by this plugin; the
  defender brings them/the world spawn stays as the cache places it.
- Joining a game (role choice, the ladder) is not gated on Captain Cain yet, and
  the tutorial itself is not modelled; see Newcomer gate below.
- The reward shop's server side is ours. The capture that opens interface 491 was not
  read for it, so the events it gets (`op1` on the sixteen rows and on Accept) come
  from the interface's own options, and a click the client would refuse is ignored.
- A gamble's refusals are ours, because the Wiki gives no lines: a missing Queen kill,
  wave or role points, or a full inventory refuses it before any points are spent.
  A low or medium gamble needs one free slot; a high one needs two, because it can add
  a clue. A held stack that one of the tier's prizes could push past 2,147,483,647
  refuses it the same way, because `Inventory.adds` would cut that prize short. Every
  row is checked before the roll, so a refusal never depends on what would have been
  rolled and a full stack can't be used to skip a row for free. The role pays and the
  prize is handed over when the role is chosen, before the reveal plays, so closing the
  chat early loses nothing.
- The Wiki has no reply for resetting a wave above 1; ours is the game message "Your
  current wave has been reset to one."

## Newcomer gate (Captain Cain)

From rsprox captures (local recording 1001398, ticks 875-907, a player new to the minigame):

- Commander Connad's **Get-rewards** before the tutorial: messagebox "You can't claim any rewards
  until you have completed the tutorial.<br>Go and see Captain Cain."
- Captain Cain's **Tutorial** before speaking to him: "You'd best introduce yourself first!"
- **Talk-to** Captain Cain plays his introduction ("Hello. What's this place?" ...). Choosing
  "Let's skip the training, I'm an expert already." sets `barbassault_arenanewb` (varbit 3264)
  from 0 to 11 as his reply opens. Get-rewards then opens the reward shop (491), and later
  talks use his after-tutorial dialogue.

- Wiki (Transcript:Commander Connad, "Before speaking to Captain Cain"): Talk-to Connad before
  that plays "Hello?" / "Sorry soldier, you don't have permission to speak with me yet. Go and
  talk to the Captain." and no menu, so his reward shop can't be reached that way either.

`Tutorial.BarbarianAssault.js` keeps the state in the saved `barbarian-assault:tutorial`
attribute and sends the varbit on login. Ours: a save from before the gate with Honour Points,
a role above level 1 or a Queen kill counts as past the tutorial. The tutorial itself is not
modelled: "Sir, yes sir!" and Tutorial after the introduction keep their previous behaviour.
