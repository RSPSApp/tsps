# Combat XP bonus

Some monsters give more combat XP per damage than others. `NPC.getCombatXpMultiplier()` gives the
multiplier for one NPC, and `CombatFactory.rewardExp` puts it on every per-damage XP award of a
player's hit on that NPC.

## The formula

From the [Combat](https://oldschool.runescape.wiki/w/Combat) page (revision 15419318, "PvM bonus
experience"): "The normal amount of experience is multiplied by a constant based on the stats of the
monster itself." The formula is Mod Ash's (Discord, 19 April 2025: "Where the formula divides by 5120,
I believe it should multiply by 39, then divide by 200,000."):

```
multiplier      = 1 + floor(39 * averageLevel * (averageDefence + strengthBonus + attackBonus) / 200000) / 40
averageLevel    = floor((Attack + Strength + Defence + min(Hitpoints, 2000)) / 4)
averageDefence  = floor((stab defence + slash defence + crush defence) / 3)
```

- `attackBonus` and `strengthBonus` are the melee attack and melee strength bonuses (the infobox's
  `attbns` and `strbns`). `NpcDefinitionLoader` reads the strength bonus from `monsters-complete.json`
  into stats slot 6 for it. `NPC.getCurrentMaxHit` already read that slot for a drained or boosted
  Strength level (the Wiki's monster max hit formula), so such an NPC's melee max hit now uses the real
  bonus there too, still capped at its definition's max hit.
- The stats are those of the NPC's current form: its definition after a transform, or the stats of its
  combat override where a plugin set one (`NPC.setCombatOverride`). Ours: drained levels, a boss's
  raised levels (`setMaxLevelBoost`) and per-fight defence changes (`setDefenceBonusOverrides`) do not
  count, because the formula is given for the monster's listed stats and no recording shows a drain
  changing the bonus.
- Hitpoints are the instance's maximum (`NPC.getMaxHitpoints`), so a raid that scales hitpoints
  raises the bonus, up to 2,000 hitpoints. The 2,000 cap is from
  [Update:Bounty Hunter is Back!](https://oldschool.runescape.wiki/w/Update:Bounty_Hunter_is_Back!)
  (revision 14413029): "XP Modifiers for NPCs stops scaling with HP after 2,000 HP".
- Ours: hitpoints that a plugin changes as a phase of the fight, not as the monster's own pool, do not
  move the bonus, because the formula is given for the monster's listed stats and no source shows a
  phase changing the bonus. The Whisperer's enrage restores 140 of her 900 hitpoints and leaves the
  maximum alone, so her bonus stays 82.5%, where a maximum of 140 would give 45%. A form the Wiki lists
  with its own hitpoints is its own pool, as Kephri's shielded form, the Wardens' Active form and the
  Archive Guardian in flight are; only the Whisperer's enrage is a phase. For the same reason a fight
  mechanic that changes a boss's levels during the fight keeps the bonus of its listed stats:
  Vardorvis' Strength rises and his Defence falls with his hitpoints, so his plugin sets the bonus of
  his listed levels as his own value as each fight starts, the Wiki's 55% post-quest and 95%
  awakened, where the levels from half his hitpoints down would give 57.5% and 97.5%. Xarpus'
  absorbing raises its levels too, but its fought forms have no melee attack, strength or defence
  bonuses, so the formula gives the Wiki's 0% at any level.
- The Ancient Guardian in Desert Treasure II pays x1.00 combat and Hitpoints XP in both its shield
  (12337, 100 hitpoints) and body (12336, 200) forms (rsprox 1703, revision 226, ticks 1035-1203),
  where the formula on the body's 200 hitpoints would give 2.5%, so its plugin sets 1 as its own value
  for its whole fight.
- A result below 1 becomes 1. The Wiki does not say so, but its infoboxes give 0% to the 140 weak
  monsters whose result is negative, and Cow (Nightmare Zone) Hard Mode, where truncating would give
  -2.5%, says 0% as well.
- Checked against the Wiki's `infobox_monster` Bucket: 2,183 of the 2,454 rows that have a value and
  complete stats match. Recordings confirm it where the infobox is blank: Lowerniel Drakan x1.575 and
  the Wyrd x1.25 (rsprox 4288, revision 239), Akkha x1.20 and Ba-Ba x1.15 (rsprox 14, revision 223).

## Hand-set values

The Combat page: "Some monsters have manually defined experience bonuses that ignore the formula. For
example, Great Olm gives no bonus experience despite its high stats." The Wiki's infobox `xpbonus` is
taken as such a value wherever the formula does not give it.

- `server/data/definitions/npc-combat-xp-bonuses.json` holds them by NPC id, with the infobox name and
  version so each row can be checked: 479 ids, about two fifths of them quest, minigame and random event
  monsters below 0% (Count Draynor and the Restless Ghost's skeleton -97.5%, the Penance fighters and
  rangers -100%), hand-set zeros (Vorkath, the Nightmare, Phosani's Nightmare) and values above the
  formula (Nex and Brutus +100%, Bork +75%).
  It sits with the other NPC data in `data/definitions/` (server/AGENTS.md rule 15), and
  `NpcDefinitionLoader.applyCombatXpBonus` puts each value on its definition, name-guarded like the
  status rules. A transform or a respawn therefore keeps it. Five nameless multi-NPC parents fail the
  guard, and `getCombatXpMultiplier(player)` resolves a parent to the form its attacker sees: the
  Paterdomus Monks of Zamorak (3484-3486) to 16271-16273, which carry the value, and Verzik Vitur's
  first phase (8369 and 10847) to her Talk-to forms, which have none.
- The file is the unedited output of osrsreboxed-db's `scripts/monsters/combat_xp_bonuses.py`
  (RSPSApp/osrsreboxed-db#276, commit `92ab427c3fb`), never edited by hand (server rule 16): sha256
  `61a80a487ad747e074bae5721ee7fe43f42d721f10bcf9b5906888fbea6fd32a`, the same for two regenerations
  from the same inputs. The export reads every Infobox Monster version from that repository's cached
  Wiki page text, as the Wiki's `infobox_monster` Bucket does, and picks its rows with the formula
  above, so a change to `NPC.getCombatXpMultiplier` needs the same change there. Each row names the
  id's first version, by page title and then by its order on the page.
  - A row is hand-set where its value differs from the formula on the row's own stats, or where its
    stats are incomplete (Gemstone Crab, Vardorvis).
  - An id whose infobox versions all give one value gets it when any of them is hand-set: the Doom of
    Mokhaiotl has 62.5% on every delve, where the formula on each delve's hitpoints gives up to 70%.
  - An id whose versions give different values is left to the formula, which follows each version's
    own stats: the Chambers of Xeric monsters' Normal and Challenge Mode versions, the Leviathan, Duke
    Sucellus defeated (12196) and Vardorvis (12223, 12426). TSPS fights one Vanguard id per form in
    both modes, and the formula on the infobox's stats misses three of the Wiki's values there
    (Vanguard, revision 15402259): melee (7527) +7.5% in Normal and +12.5% in Challenge Mode, where it
    gives 12.5% and 20%, and magic (7529) +27.5% in Normal, where it gives 25%.
    `Vanguards.ChambersOfXeric.js` sets those three on its Vanguards as they rise; the ranged form and
    magic's Challenge Mode 40% are the formula's. The Wiki's values are for a solo raider with maxed
    combat stats (its stats "are scaled for a player with maxed combat stats"), and the plugin's three
    hold at every party size, while the forms left to the formula grow with the party: in a Normal raid
    scaled to five the melee Vanguard gives 7.5% where the formula would give 22.5%.
  - An id the generated monster data has no stats for gets its Wiki value too, since the formula would
    give 0% there: 78 ids. Among them are Ocellus' second phase (16675: +12.5%; The Blade, 16676, has
    stats, and `Ocellus.FracturedArchive.js` sets the same on it, as the formula would give 25% on the
    100,000 hitpoints the room gives it), which is fought, and the waiting, transition and death
    forms of the Theatre of Blood bosses (see
    the raids below) and the Corrupted Hunllef (9038), which no XP-paying hit reaches. The Chambers of
    Xeric table gives its monsters their stats, so they keep the formula; the export keeps a list of
    that table's ids (`TSPS_STATTED_IDS`). `CACHE_NAMES` gives the loader the cache's names for 16675
    and 16676, which the infobox calls Ocellus.
  - The cached pages do not hold Rag and Bone Man III's and The Graveyard's NPCs yet, so they are not
    in the file until the next full refresh: Lost Soul (16903), Archmage Sedridor (16905), Raeun (16944,
    +52.5%), the Skeleton captains (16933-16937, -75%) and the Skeleton Fremennik (16971-16973 and
    16975). TSPS has no stats and no content for them, so they give no bonus.
- Values from other sources (the export's `EXCEPTIONS`):
  - Zebak: the Wiki's infobox gives +62.5%, the formula +55%. rsprox 14 (revision 223, Tombs of Amascut
    Entry Mode) shows x1.55 on 450 damage at ticks 355-542, so Zebak uses the formula.
  - The Great Olm's head and claws (7550-7555): their infoboxes are blank, and the Combat page above
    says it "gives no bonus experience", so 0% however the raid scales them.
  - The Ice demon: the Wiki gives Normal mode (7584) +2.5% and Challenge Mode (7585) +7.5% (Ice demon,
    revision 15362927), but TSPS fights 7585 in both modes. It keeps the formula, which gives Normal's
    2.5% for a solo raider, and `IceDemon.ChambersOfXeric.js` sets Challenge Mode's 7.5% on its demon.
    Like the Vanguard's values, that 7.5% holds at every party size, while Normal's formula grows with
    the party (5% in a raid scaled to five).
- The Wardens' core phase pays XP for hits on the Core (11771), which has no value and no bonus. In
  rsprox 14 every hit of that phase targets the Core, and ticks 4004-4005 pay 192 Attack XP for a 48 on
  the Core while the Warden loses 240; TSPS pays the same. The Warden's ejected form (11755) keeps the
  Wiki's 5%, which no XP-paying hit reaches.
- No recording covers the other values, so the Wiki stands even where it looks doubtful:
  - Duke Sucellus has +52.5% in every version, though the formula gives 67.5% post-quest and 145%
    awakened, and the awakened fight uses the same ids.
  - Mad Angel's quest version (16309 and 16311) has the post-quest version's +42.5%, though its own
    stats give 17.5%.
  - In the Fractured Archive, Dreadnoth the Jellied (16665) has +77.5%, the formula without the 2,000
    hitpoints cap (75% with it); Xarth (16684) has +172.5%, where the formula gives 77.5%; the grounded
    Archive Guardian (16660) has the flying form's +12.5%, though its own stats give 15%.
  - The Slagilith has +3% and Damien Leucurte -17%, off the 2.5% steps.

## Raids and other scaled NPCs

The Wiki gives one NPC id different values where its stats scale (the large Muttadile, 7561: 20% in
Normal and 32.5% in Challenge Mode), and Jagex's Bounty Hunter update above says NPC XP modifiers scale
with hitpoints (naming Zebak). The formula on the instance's own stats follows that:

- The Chambers of Xeric table (`Monsters.ChambersOfXeric.js`) now holds each monster's melee strength
  bonus in slot 6, from the same source as its other bonuses (osrs-dps-calc `cdn/json/monsters.json`,
  `offensive.str`). A solo raider on 99 Hitpoints and 126 combat scales Tekton to the Wiki's stats for
  each version, and the formula gives the Wiki's four values.
- The Theatre of Blood, the Tombs of Amascut and the Fractured Archive scale hitpoints only
  (`setMaxHitpoints`), which the formula reads. rsprox 14 shows the Baboon Brawler's two versions at
  their own stats (11709 x1.125, ticks 2701-2771; 11712 x1.175, ticks 2928-2979); no recording shows
  scaled hitpoints moving the bonus.
- The Theatre of Blood bosses' and Ocellus' fought forms have stats and follow the formula on their
  scaled hitpoints. The Theatre of Blood bosses' infobox values match the formula at a team of five's
  hitpoints, so a smaller team gets less: Normal Nylocas Vasilias gives 17.5% for teams of one to
  three, where the Wiki gives 20%. The hand-set file's rows for these bosses sit on waiting, transition
  and death forms that no XP-paying hit reaches, apart from Ocellus' second phase (16675).
- Plugins that give a boss other levels keep its bonuses from the definition: Leviathan, Vardorvis,
  Yama's contracts (Yama keeps the Wiki's 82.5% from the hand-set file), Xarpus, TzHaar-Ket-Rak's
  challenges and the Echo bosses (whose Wiki profiles carry the same melee strength bonus as the
  normal boss). Vardorvis and Xarpus also change their levels during the fight (see above).
- The awakened Whisperer's override held only her levels, which left her bonuses at 0 for the formula
  and in combat. It now keeps her own bonuses, which the Wiki's Awakened infobox (The Whisperer,
  revision 15432211) gives unchanged, so the formula gives 150% (82.5% post-quest; the Wiki leaves both
  blank). Her awakened enrage keeps it, like the post-quest one above, where its 250 hitpoints would
  give 62.5%.
- Duke Sucellus' fight sets only his levels too, so he fights without his bonuses; his XP comes from the
  hand-set 52.5% above and does not depend on them.

## Which XP

- Every per-damage award of `rewardExp`: melee, Ranged and Magic damage XP in every style (controlled,
  longrange and defensive autocast included) and Hitpoints XP. Recordings show it on Strength and
  Hitpoints (Araxxor x1.675, rsprox 1087, revision 237, ticks 1098-2096), on Attack (Ba-Ba x1.15,
  rsprox 14, revision 223, ticks 3227-3255), on Ranged (Zebak x1.55, rsprox 14, ticks 355-542) and on a
  powered staff's Magic (Brutus x2, rsprox 4153, revision 238, ticks 545-605).
- Not a spell's base XP: the Combat page says "For magic, only the experience gained from damage dealt
  is multiplied, the base experience gained from casting remains the unchanged."
  `MagicCombatMethod.payBaseExperience` pays it without the bonus.
- Not Slayer XP. The Combat and [Slayer](https://oldschool.runescape.wiki/w/Slayer) (revision 15423886)
  pages say Slayer XP is multiplied too, but in rsprox 1087 (revision 237, normal world) every
  Mirrorback and Acidic Araxyte kill at ticks 1135-1996 gave 58 Slayer XP, their hitpoints, while their
  combat XP showed x1.075. The recording wins; Slayer XP stays the NPC's own value.
- The multiplier is applied before `SkillManager` floors each award to tenths, as recordings 4288, 1087
  and 14 show hit by hit (10 damage on Araxxor pays 67 to a melee style and 22.3 to Hitpoints).
- A plugin's own value (`NPC.setCombatXpMultiplier`) replaces the default for that NPC; it never
  multiplies it. A respawn starts from the default again.

## Against players

From the same Combat page ("PvP bonus experience", from Mod Ash on 30 August 2018: "in PvP it's based
off 4.0 for a low-level opponent scaling up to 4.5 for a high-level one"): against a player the
multiplier is `min(1 + floor(combatLevel / 20) / 40, 1.125)`, from the opponent's combat level, so +0%
under level 20 and +12.5% from level 100. `CombatFactory.combatXpMultiplier` applies it wherever
`rewardExp` pays XP for hitting a player; whether a mode pays combat XP for that at all (Ironman
does not) is still decided elsewhere. No recording shows it.

## Not covered or not verified

- XP that does not go through `rewardExp` keeps its own rate: the dwarf multicannon, the Saradomin
  sword's lightning, the dragonfire shield's blast and the sea combat cannon. No source says whether
  live applies the bonus there.
- Shared XP, longrange and defensive Defence XP and the unmultiplied spell base XP follow the Wiki; no
  recording shows them.
- Raid scaling (raid levels, party sizes and Theatre of Blood team sizes), Colosseum modifiers and the
  awakened Duke follow the formula or the infobox without a recording. The values the Chambers of Xeric
  plugins set (the Vanguard's melee form and Normal magic form, the Challenge Mode Ice demon) are the
  Wiki's for a solo raider with maxed combat stats and hold at every party size, while the formula's
  grow with it: scaled to five, a Normal raid's melee Vanguard gives 7.5% where the formula would give
  22.5%, and the Normal Ice demon gives 5%. No source says what a larger party gets there.
- An Echo boss is its normal boss with the Echo's stats, so the normal boss's hand-set value applies:
  the Echo Kalphite Queen's airborne form gets the normal form's 5%, where its own blank infobox means
  the formula's 7.5%.
- Thralls, recoil, vengeance and other hits that pay no XP still pay none.
