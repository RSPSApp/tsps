# Revenant weapons

`server/plugins/items/RevenantWeapons.plugin.js` covers Viggora's chainmace, the Ursine chainmace and Craw's bow. The Webweaver bow is `WebweaverBow.plugin.js` and the accursed and Thammaron's sceptres are `AccursedSceptre.plugin.js` ([Powered staves](powered-staves.md)).

**Sources:** the OSRS Wiki pages "Viggora's chainmace", "Ursine chainmace", "Craw's bow" and "Thammaron's sceptre". Two rsprox recordings show the Ursine chainmace: 4096, which makes it (tick 108) and fights with it, and 4095, the client of the player it hits. The other messages follow the captured Webweaver bow and accursed sceptre ones ("Your bow has N charges left powering it.", "Your sceptre has N charges left powering it.") with the weapon's own word (chainmace, bow, sceptre). That wording is an assumption.

## Ether
- Activated with 1,000 revenant ether (use the ether on the weapon). That is not a charge: up to 16,000 more are, so 17,000 in all.
- The ether prompt, the busy varbit and the activation and top-up messages are the Webweaver bow's:
  - "You use 1,000 ether to activate the weapon."
  - "You add a further N revenant ether to your weapon, giving it a total of N charges."
- Check: "Your chainmace has N charges left powering it." (bow: "Your bow …").
- **Uncharge** returns every ether, the activation ether included. A weapon that did not have its activation ether paid through the weapon (a shop or spawn) refunds and drops only its charges. The weapons are not sold in any shop, since an unpaid one would Uncharge and Dismantle into free ether.
- **Dismantle** on an uncharged weapon gives 7,500 revenant ether. The Ursine chainmace (u) instead splits back into Viggora's chainmace (u) and the Claws of Callisto, and the Webweaver bow (u) into Craw's bow (u) and the Fangs of Venenatis.
- Both ask on the destroy prompt first, as live does: Uncharge with "Are you sure you want to uncharge it?" / "If you uncharge this weapon, all the revenant ether will be returned to your inventory.", Dismantle with "Are you sure you want to dismantle this weapon?" and either "Your weapon will be broken down for 7500 Revenant ether." (after an objectbox naming the weapon) or "You will receive its components back.". Yes sends no chat message; a confirmed Uncharge plays the destroy sound. The Webweaver bow and the Accursed sceptre's prompts are recorded, the others follow them.

## Making the Ursine chainmace
- The Claws of Callisto on an uncharged Viggora's chainmace, or the other way round, make the Ursine chainmace (u) at 85 Smithing, boosts counted, for no XP. It undoes Dismantle.
- It takes the chainmace's slot and shows its objectbox: "You combine the Viggora's chainmace and the Claws of Callisto together to form the Ursine chainmace." (recording 4096, tick 108).
- An unpaid chainmace stays unpaid. A preset chainmace or claws are refused with the usual line.
- "You need a Smithing level of 85 to make that." is ours: no source quotes the refusal.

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
- Andros Mai, who makes the Ursine chainmace for 500,000 coins (Wiki: Ursine chainmace).
- Deaths to monsters in the Wilderness: the existing Webweaver bow rule (killed by a player) is followed.
