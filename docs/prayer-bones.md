# Prayer: bones, restore and the bonecrusher

## Bones

`server/plugins/skills/data/bones.json` lists every bone Prayer handles, by obj gameval:

| Field | Meaning | Source |
| --- | --- | --- |
| `xp` | burying experience | each bone's OSRS Wiki page |
| `restore` | Prayer points given back in the Catacombs of Kourend or with a dragonbone necklace | Wiki, Dragonbone necklace; Catacombs of Kourend ("bones of any type": bones 1, big bones 2, dragon bones 4). Long bones' 2 is on their own page. Neither gives a number for curved bones, which began to restore in the same update: 2, as long bones, is ours. Nor for the bleached, burnt jogre, pasty and marinated bones, those of Ape Atoll's skeletons and the monkey bones (but for the plain and small ninja ones): 1, as ordinary bones, is ours, and so is the necklace giving it, since both read this field |
| `bonemeal` | the pot the Ectofuntus grinder fills; left out for the pasty and marinated jogre bones: the Bonemeal page lists none, though the Pasty jogre bones page shows an Ectofuntus row. The marinated ones get the line of their own page on the Loader | Wiki, Bonemeal |
| `crush: false` | the bonecrusher leaves it (tertiary drops: long and curved bones) | Wiki, Bonecrusher |
| `level` | Prayer needed to bury or worship with it (superior dragon bones, 70) | Wiki |
| `blessed`, `shards` | what the exposed altar at Ralos' Rise blesses it into, and the blessed bone shards a chisel breaks that into ([ralos-rise.md](ralos-rise.md)) | Wiki, Blessed bone shards |

The `bonemeal` list holds the worship experience per pot (four times the bones'). Burial and
bonecrusher rewards pass fractional XP to SkillManager, which stores tenths and sends whole totals
to the client. Bones give 4.5 XP when buried; hard-diary crushing gives 2.2 XP per bone, and big
bones give 7.5 XP. Elite-diary crushing gives the full burial reward.

Bull and giant bones can only be buried on the ground (**Bury**, after a question), and restore Prayer too. A yes to that
question, or to the one in the Chaos Temple's church, buries only while the player still stands, alive, where they were asked,
and the bones are still there.

The monkey bones' experience is their own pages' (small ninja 16, medium ninja 18, bearded gorilla 20, large
zombie 5), and their bonemeal's four times that, as each pot's page says. The Wiki's Bonemeal page still has the
older numbers (20, 18, 72 and 18 a pot).

The core's `ArceuusOfferings.BONE_XP` (Sinister Offering) is a separate list, for the spell's own table on
the Wiki and the bleached, burnt, pasty, marinated, monkey and Ape Atoll bones and Alan's, whose own pages list the
spell. Long and curved bones can't be offered; with nothing else to offer the spell says "You could find something
better to do with your special bone." (their pages). The altars at home read this file.

Bots and the agent MCP see this file through the player SDK's skill catalogue
(`sdk.data.server.skillMethods({ skill: "prayer" })`): a Bury row per bone, and from the same rows the Chaos
altar offerings ([bone-altars.md](bone-altars.md)) and the Ectofuntus bonemeal chain
([ectofuntus.md](ectofuntus.md)). A bone or bonemeal added here appears there unchanged.

Each worn piece of the Zealot's robes gives a 1.25% chance, 5% for all four, that a bone buried by hand stays in the
inventory. It still gives its experience and restore. The [Wiki](https://oldschool.runescape.wiki/w/Zealot%27s_robes)
counts "burying bones" among what they affect, and leaves out demonic ashes and the bonecrusher's bones. It names no
message for a saved bone, so none is sent, as at the altars ([bone-altars.md](bone-altars.md)). The list of bones it links
to also has the bull and giant bones, which can only be buried on the ground, and the five Hopespear's Will bones, which are
buried from the inventory in Yu'biusk. No source shows the robes saving one of those, and here they don't.

Burying inside the level-38 Wilderness Chaos Temple church asks first
([bone-altars.md](bone-altars.md)). A confirmed bury, and a bury anywhere else, sends
"You dig a hole in the ground..." and "You bury the bones." for every bone, never the
bone's name. Live OSRS answers the Bury click on its own tick with the dig message, the bone's
removal, the Prayer experience, the sequence (827, `human_pickupfloor`) and synth 2738, then sends
"You bury the bones." on the next tick (rsprox captures, for example recordings 901, 3455 and 3461,
revision 235; the transcripts hold no variant naming a bone). Both lines are spam messages (chat
type 105), as "You scatter the ashes." is. tsps does the same, so walking away
after the click does not give the bone back.

### Sequential burial (opt-in)

By default **Bury** buries one bone per click, as OSRS. A custom world can let one click continue
through the inventory with the `pluginConfig` key `Prayer:sequentialBurying`, in `world.json`
or layered over it from the gitignored `world.local.json`:

```json
{ "pluginConfig": { "Prayer:sequentialBurying": true } }
```

This option is also on the [world config page](world-configuration.md#world-config-page).

With it on, **Bury** starts with the clicked bone, then continues through eligible unnoted bones in
inventory slot order, including mixed types. Each bone resolves after two game ticks; consumption
and experience happen together. Nonbones, members-only bones on a free world, and bones above the
player's Prayer level are left alone. Movement, another item action, logout/death or an enabled
level-up popup stops the sequence without consuming its unresolved bone. The flag does not change
ash scattering, bonecrusher rewards or altar offerings. Anything but the boolean `true` leaves the
default.

## Demonic ashes

`server/plugins/skills/data/ashes.json` lists the ashes that demons drop instead of bones, by obj gameval.
Their inventory option is **Scatter** (the item's first option in the cache), handled by the same
Prayer plugin. Unlike burying, a scatter resolves on the tick it is clicked: the ash is consumed, the
experience given, "You scatter the ashes." sent, and the player plays seq 2295
(`farming_ingredient_sprinkle`) with synth 2444 (`farming_sprinkle`), all at once and with no
spotanim. Ashes restore no Prayer, cannot be offered at altars, and the members-only ones are refused
on free worlds by `FreeToPlay` through the item's members flag, so the data holds only the experience.

| Ashes | `xp` (scattering) | Members | Source (Wiki, Remains) |
| --- | --- | --- | --- |
| Fiendish ashes | 10 | no | imps, fiends |
| Vile ashes | 25 | no | hellhounds and others |
| Malicious ashes | 65 | yes | black demons and others |
| Abyssal ashes | 85 | yes | abyssal demons, Abyssal Sire |
| Infernal ashes | 110 | yes | Cerberus, K'ril Tsutsaroth, Skotizo, Tormented Demons, Zalcano |

Captured from live OSRS (rsprox.net recordings 2123, revision 227, and 3013, revision 231): each
Scatter click on an ash (`IF_BUTTON2`/`IF_BUTTONX` on the inventory) is answered on the next server
tick, in one batch, by the spam message "You scatter the ashes." (chat type 105), the slot emptied,
the Prayer experience (Vile ashes +25 on a normal world), the sequence (delay 0, no spotanim flag) and
the synth (one loop, no delay). Of the 11 recordings rsprox holds with that message, 10 contain seq
2295. A scatter can lack it when another animation replaces it in the same tick: one of 2123's three
scatters came on the tick the player ate a karambwan. The two-tick click delay between scatters is
burying's; the captures only show scatters three or more ticks apart.

Not covered: Demonic Offering (three times the experience), the Ash sanctifier and the sacred bone
burner.

## Events

`server/plugins/skills/Prayer.plugin.js`:

- **`prayer:bury`** `{ player, itemId, scale, crushed }`: buries a bone without the spade. It sets
  `handled`, gives the experience times `scale` and the restore. With `crushed` it skips
  `crush: false` bones.
- **`prayer:bone`** `{ itemId, bone }`: sets `bone` to the bone's row (`xp`, `level`, ...) when
  `itemId` is a bone, for content that gives its own experience without a burial, so no restore
  (the Chaos Temple altar, `BoneAltars.plugin.js`; docs/bone-altars.md).
- **`prayer:bone-restore`** `{ player, itemId, points, restore }`: asked after every burial.
  Listeners set `restore` to `points`, and Prayer gives it back once, up to the Prayer level. So the
  Catacombs (`CatacombsOfKourend.plugin.js`) and a dragonbone necklace
  (`DragonboneNecklace.plugin.js`) never stack, as the Wiki says.

## Dragonbone necklace

Worn, burying or crushing bones gives back their `restore`. It works straight away: the Wiki says
the nine-second wait was removed in April 2021. It is Vorkath's drop, already in `npc-drops.json`.
No capture shows the effect, so it follows the Wiki.

## Bonecrusher

`server/plugins/items/Bonecrusher.plugin.js` attaches the charge and crushing units in
`server/plugins/items/bonecrusher/`. The ghost disciples hand it over after the hard
Morytania diary ([ectofuntus.md](ectofuntus.md)). In the inventory, with charges and active, it
crushes the bones a kill drops on `npc-drops:generated`, one charge each, for half their burying
experience. With the elite Morytania diary it gives all of it.

From rsprox captures (recording 1857, Leagues V, rev 227):

| Action | Captured |
| --- | --- |
| Ecto-token on it | every token is used, 25 charges each; synth 1413; "The bonecrusher has 2,125 charges. It is active and ready to crush bones." |
| Check | "The bonecrusher has no charges. It can be charged with ectotokens." or the line above |
| Activity | "The bonecrusher has been deactivated, and will not crush bones now." with synth 974, or "The bonecrusher is active and ready to crush bones." with synth 975 |
| A kill | the bones never land; every hundredth charge, "Your bonecrusher has 5,700 charges left." on the tick the loot appears. The charge count isn't sent to the client |

Not captured, so ours:

- **Check while deactivated:** "The bonecrusher has N charges. It has been deactivated, and will
  not crush bones now." (Activity's line with the count).
- **Uncharge:** returns one ectotoken per 25 charges and keeps the rest (Wiki), then answers with
  Check's line.

Charges are saved in `bonecrusher:charges`, up to 2,147,483,647 (the cache's
`charges_bonecrusher_quantity` holds 31 bits). Deactivating is saved in `bonecrusher:inactive`.

### Bonecrusher necklace

It shares the bonecrusher's charges and its off switch, and names itself in the lines. From rsprox
captures (normal worlds unless noted):

| Action | Captured |
| --- | --- |
| Check/Uncharge, inventory | "The bonecrusher necklace has 373 charges. It is active and ready to crush bones." as a game message and as a message box, a line per sentence. Continue asks "Would you like to uncharge it?" Yes / No (703 ticks 121-123; 1002448, an LMS world, ticks 4616-4626) |
| Yes | one ectotoken per 25 charges, synth 1413 and a box with the necklace and an ectotoken: "The bonecrusher necklace has 23 charges left." (703 tick 125) |
| Check/Uncharge with no charges | only the game message "The bonecrusher necklace has no charges. It can be charged with ectotokens." (1000480 tick 3730, Leagues V) |
| Check, worn | only the game message (1002616 tick 83) |
| Ecto-token on it | Check's line with synth 1413 (703 tick 128) |
| Activity | "The bonecrusher necklace has been deactivated, and will not crush bones now." with synth 974 (1000480 tick 3740, Leagues V) |
| A kill | every hundredth charge keeps the bonecrusher's name: "Your bonecrusher has 6,200 charges left." (1002616 tick 1111) |

Not captured, so ours: No on the question just closes it; the line when it is switched back on (the bonecrusher's, with the
necklace's name); no uncharge question under 25 charges, which the Wiki says stay on it; "You don't
have enough inventory space." when the tokens don't fit; and the worn Uncharge option, which gives
the tokens straight away with the same box.

## Ectoplasmator

`server/plugins/items/Ectoplasmator.plugin.js`, from the
[Ectoplasmator](https://oldschool.runescape.wiki/w/Ectoplasmator) Wiki page (no recording has it
in use; the rsprox.net index only lists it in a bank):

- Carried in the inventory, killing a monster with the dumped `spectral` attribute gives Prayer XP
  equal to 20% of its max health, rounded down (Aberrant spectre 90 HP: 18; Phantom Muspah 850 HP:
  170). It needs no charges and has no options besides Drop.
- The Corporeal Beast and the Blood, Blue and Eclipse Moons give nothing; the dump leaves the
  attribute off them, as the Wiki's list does.
- It stacks with the bonecrusher on kills that drop bones (Ankou), and restores no prayer points
  in the Catacombs of Kourend.
- Ours: the XP goes to the player the kill is credited to (`onNpcDeath`'s killer, who gets the
  loot), when the NPC finishes dying. The Wiki gives no message, sound or timing.
- Not built: "This item cannot be taken into Soul Wars." The lobby only refuses food, potions,
  capes and followers, not non-combat items in general.

## Not built

- Bones placed in the inventory by Hunter creatures (the Wiki says the bonecrusher takes them).
- The message for burying superior dragon bones below 70 Prayer is ours: "You need a Prayer level
  of 70 to bury these bones."

## Charge lifecycle and fractional XP parity

Checked against [Bonecrusher](https://oldschool.runescape.wiki/w/Bonecrusher),
[Configure-Charges](https://oldschool.runescape.wiki/w/Configure-Charges),
[Remains](https://oldschool.runescape.wiki/w/Remains) and
[Burnt bones](https://oldschool.runescape.wiki/w/Burnt_bones) on 27 October 2026.

- Confirmed destruction drops one ecto-token per 25 stored charges under the player and
  clears all charges, including a remainder under 25. Cancelling the confirmation preserves
  the item and its charges. Previously destruction had no charge cleanup or refund handler,
  so a replacement inherited the old charges.
- Manual charging now permits the last token to reach the 2,147,483,647-charge cap. Previously
  the whole-token capacity calculation stopped at 2,147,483,625. The last token adds only the
  remaining room; charging an already-full crusher spends nothing.
- The bank's existing Configure-Charges option now records a withdrawal target. It does not
  withdraw or charge the item immediately. Withdrawal adds charges using banked ecto-tokens,
  bounded by available supplies and the cap; zero disables the setting. Tokens add 25 charges
  each, so a target between token boundaries rounds up to the next token. Pending prompts
  reject moved items and closed banks. The bonecrusher necklace has the option too, and both use live's
  shared prompt and shortfall line ([bank-configure-charges.md](bank-configure-charges.md)).
- The shared bone-award function no longer rounds rewards up to whole XP. SkillManager has
  retained tenths since the fractional-XP change, while this plugin still used its older whole-XP
  assumption. This corrects crushing and ordinary burial through the same award path, without
  changing burial timing, Prayer restoration or diary scaling.

Recording 1857 (Leagues V, revision 227) was rechecked for charging and Activity. Charging
consumes all supplied tokens and sends sound 1413 and the charge-status message on the action
tick; Activity sends the existing on/off messages with sounds 975/974. These responses are
preserved. No captured Destroy, Uncharge or Configure-Charges action was available in the
indexed bonecrusher actions; the changes to those branches follow the Wiki.

Regressions exercise real inventory/bank containers and the real fractional-XP storage, plus
existing burial and bone-drop hooks. They cover refunds/remainders, unrelated destruction,
charge cap, bank top-up supplies/disable, stale prompts, fractional rewards, diary scaling,
excluded bones, restoration and burial cancellation.

In-game checks used supplied ordinary items and combat levels. Destroying 75 charges dropped
three tokens; a replacement was empty. Charging reached 2,147,483,625 then the exact cap with
one final token. Configuring a banked crusher to 50 spent no tokens until withdrawal, which
used two of four banked tokens and reported 50 charges. An ordinary cow kill consumed one
charge, removed its bone drop and advanced displayed Prayer XP from 0 to 2; two subsequent
burials advanced it to 6 then 11. Cancelling destruction preserved 49 charges; confirming it
then dropped one token, discarded the remainder and left a replacement empty. After logout/login,
the saved 50-charge withdrawal setting still used the remaining two banked tokens; Uncharge
returned two tokens and left zero charges, and Activity retained both captured toggle messages.

Hunter bone integration is deferred because the relevant Hunter modules are changed by open
PRs #1362 and #1373. Necklace assembly is a separate item-combination mechanic. Ectofuntus
worship's independent rounding is outside this charge/burial path.
