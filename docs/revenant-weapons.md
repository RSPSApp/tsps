# Revenant weapons

`server/plugins/items/RevenantWeapons.plugin.js` covers Viggora's chainmace, the Ursine chainmace and Craw's bow. The Webweaver bow is `WebweaverBow.plugin.js` and the accursed and Thammaron's sceptres are `AccursedSceptre.plugin.js` ([Powered staves](powered-staves.md)).

**Sources:** the OSRS Wiki pages "Viggora's chainmace", "Ursine chainmace", "Craw's bow" and "Thammaron's sceptre". Two rsprox recordings show the Ursine chainmace: 4096, which makes it (tick 108) and fights with it, and 4095, the client of the player it hits. The other messages follow the captured Webweaver bow and accursed sceptre ones ("Your bow has N charges left powering it.", "Your sceptre has N charges left powering it.") with the weapon's own word (chainmace, bow, sceptre). That wording is an assumption.

## Ether
- Activated with 1,000 revenant ether (use the ether on the weapon). That is not a charge: up to 16,000 more are, so 17,000 in all.
- The ether prompt, the busy varbit and the activation and top-up messages are the Webweaver bow's:
  - "You use 1,000 ether to activate the weapon."
  - "You add a further N revenant ether to your weapon, giving it a total of N charges."
- Check: "Your chainmace has N charges left powering it." (bow: "Your bow …").
- **Uncharge** returns every ether, the activation ether included. A weapon that did not have its activation ether paid through the weapon (a spawn or an older save) refunds and drops only its charges. The weapons are not sold in any shop.
- **Staying unpaid.** An emptied weapon whose activation ether was never paid carries a mark, and so does a charged one that has ether put into it, because Uncharge gives that ether back. Dismantle gives a marked weapon no ether. The mark is part of the item's own data: it stays through trades, the bank and banknotes (a bank's, an exchange merchant's and the Banker's Note relic's). `server/plugins/items/UnpaidWeapons.js` covers the rest: combining it with its boss's drop by hand hands the mark on to the new weapon (`item:remade`, sent by Fletching and by Crafting's item-on-item recipes), and shops (`shop:can-sell`) and the Grand Exchange (`grand-exchange:can-sell`) don't buy one. The Exchange's answer, "Your weapon was never activated with ether, so it cannot be sold.", is ours. Tests: `server/tests/unpaid-revenant-weapons.test.cjs`.
- **Dismantle** on an uncharged weapon gives 7,500 revenant ether. The Ursine chainmace (u) instead splits back into Viggora's chainmace (u) and the Claws of Callisto, and the Webweaver bow (u) into Craw's bow (u) and the Fangs of Venenatis.
- Both ask on the destroy prompt first, as live does: Uncharge with "Are you sure you want to uncharge it?" / "If you uncharge this weapon, all the revenant ether will be returned to your inventory.", Dismantle with "Are you sure you want to dismantle this weapon?" and either "Your weapon will be broken down for 7500 Revenant ether." (after an objectbox naming the weapon) or "You will receive its components back.". Yes sends no chat message; a confirmed Uncharge plays the destroy sound. The Webweaver bow and the Accursed sceptre's prompts are recorded, the others follow them.

## Making the Ursine chainmace
- The Claws of Callisto on an uncharged Viggora's chainmace, or the other way round, make the Ursine chainmace (u) at 85 Smithing, boosts counted, for no XP. It undoes Dismantle.
- It takes the chainmace's slot and shows its objectbox: "You combine the Viggora's chainmace and the Claws of Callisto together to form the Ursine chainmace." (recording 4096, tick 108).
- An unpaid chainmace stays unpaid, and so do Craw's bow and Thammaron's sceptre when combined by hand. A preset chainmace or claws are refused with the usual line.
- "You need a Smithing level of 85 to make that." is ours: no source quotes the refusal.

## Paying for it
Three adventurers in The Old Nite, Ferox Enclave's pub, do the same for 500,000 coins without the level (`server/plugins/npcs/FeroxWeaponUpgraders.plugin.js`):

| Who | Weapon, uncharged | Boss's drop | Makes |
| --- | --- | --- | --- |
| Andros Mai | Viggora's chainmace | Claws of Callisto | Ursine chainmace |
| Derse Venator | Craw's bow | Fangs of Venenatis | Webweaver bow |
| Phabelle Bile | Thammaron's sceptre | Skull of Vet'ion | Accursed sceptre |

- **Sources:** what they say is the Wiki's transcript. rsprox 427 shows Andros Mai's menu, his offer refused (tick 1891), too few coins (2493), and the claws, the fangs and the skull used on him (2924, 3281, 3508). I found no recording on rsprox.net or rsprox.com of the exchange itself, or of the other two.
- **Ask about rare item.** is there with the weapon or the drop in the pack. Without either, the talk starts at once, with no menu (tick 580). What they say of the boss depends on its kill count (Vet'ion for Andros Mai, Callisto for Derse Venator, Venenatis for Phabelle Bile), kills of its singles boss included.
- **Using an item on them:** their own weapon or drop opens the talk about it, and of two copies the one used is taken. Another boss's drop or a Voidwaker piece gets the line that names who wants it.
- The new weapon takes the old one's slot, uncharged, and an unpaid one stays unpaid.
- **Ours:**
  - A charged weapon doesn't count, as when a player combines them by hand. Neither does a preset copy.
  - "You no longer have everything needed for that.", and the talk ends, if the items or the coins are gone when the exchange comes.
  - Kills of the singles boss count for what they say of the big one.
  - Phabelle Bile keeps the sceptre's form: (u) makes (u) and (au) makes (au). The transcript names one of them.
  - With both items in the pack, either one used on Derse Venator or Phabelle Bile opens the same talk. Andros Mai's starts from the item used, as recorded.

## Attacks
- Each attack spends one ether, hit or miss, in or out of the Wilderness. The chainmaces spend it as the swing starts; Craw's bow as the shot is paid.
- Emptied, a weapon stays activated. A chainmace then swings as an ordinary mace. Craw's bow needs no arrows but cannot fire without ether: "There is not enough revenant ether left powering your bow."
- **Passive:** charged, +50% accuracy and +50% damage against NPCs in the Wilderness. It does not apply to players. The last ether still gives the attack it paid for the passive.
- The passive multiplies the applicable Salve bonus. A Salve bonus and Slayer helmet bonus do not combine. For Craw's bow with an imbued Slayer helmet on task, damage adds the 50% weapon boost to the 15% task boost (33/20 total); accuracy still multiplies them. This ordering follows the [Wiki DPS calculator](https://github.com/weirdgloop/osrs-dps-calc/blob/701b2dac5264756a31b08bb3ef8e41907b3925de/src/lib/PlayerVsNPCCalc.ts). Plain/enchanted Salves affect melee; only their imbued variants also affect Ranged and Magic.

## Bear Down
The Ursine chainmace's special attack (`server/plugins/combat/specials/UrsineChainmace.SpecialAttack.js`). Tests: `server/tests/ursine-chainmace-special.test.cjs`.

From the Wiki (Ursine chainmace): 50% energy, only while the mace holds ether, doubled accuracy, the selected style rolled against the target's slash defence, and on a successful hit 20 damage over time, 20 Agility levels and no running.

From the recordings (4095 ticks 41 and 486, 4096 ticks 1786, 2231, 4607 and 4620), counted from the swing:

| Tick | What happens |
| --- | --- |
| 0 | animation 9963, graphic 2342 at height 98, the godswords' area sound 3869 (radius 5); the target blocks 30 client cycles late; the energy and one ether go |
| 1 | a player's run setting goes off |
| 2 | the blow lands, a tick later than an ordinary swing; a player loses 20 Agility levels |
| 3, 5, 7, 9, 11 | a player takes 4, and both fighters hear their hurt voice; sound 2708 plays to both the tick before each |
| 2, 4, 6, 8, 10 | a monster takes 4, with its own hurt sound and sound 2708 on the same tick |

- Until tick 11 the run orb answers "Your bleeding prevents you from running!" and goes back off; from tick 12 it works again. The Wiki gives 6 ticks for this; 4095 (revision 237.1, normal members world 367) shows it for as long as the bleed lasts: after the special at tick 486 a press at 497 is still refused, and the one at 498 turns running on.
- A blow that is dropped before it lands (the end of a duel or match) or that Spear Wall blocks leaves running alone.
- The bleed's hitsplats on a player are another's to the attacker (17, not 16); on a monster they are the attacker's own (16). They count as the attacker's damage for the kill, and pay no experience.
- A blow that kills starts no bleed (4096 tick 4609). Death ends one.

Ours, as no source shows them:
- Without ether the special attack button answers with Craw's bow's line, in the mace's word: "There is not enough revenant ether left powering your chainmace."
- An attacker who dies gets no credit for what the bleed still deals.
- A second special during a bleed starts its own beside the first, so each deals its 20.
- What cures a bleed (`combat:clear-bleed`, [Bleed](bleed.md#cures)) ends this one, and so does whatever drops the hits still on their way to a player: the end of a duel or match, or a phoenix necklace.

## Death
Dying to a player in the Wilderness, on a PvP world or in Bounty Hunter's arena ([PvP deaths](items-kept-on-death.md#which-deaths-are-pvp-deaths)) drops all the ether to the killer even when the weapon is protected, and the weapon comes back uncharged.

The bank's Configure-Charges option is in [bank-configure-charges.md](bank-configure-charges.md).

## Not covered
- Deaths to monsters in the Wilderness: the existing Webweaver bow rule (killed by a player) is followed.
