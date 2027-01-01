# Skulling

How a player gets a PK skull and how long it lasts. The attack rules are
`CombatFactory.handleSkull` (called when an attack against a player is queued), the countdown is
`Player.processSkullTimer`, and the item skulls are `plugins/items/CapeOfSkulls.plugin.js` and
`plugins/npcs/revenants/Avarice.Revenants.js`.

## Facts

From the Wiki: [Skull (status)](https://oldschool.runescape.wiki/w/Skull_(status)),
[Amulet of avarice](https://oldschool.runescape.wiki/w/Amulet_of_avarice) and
[Cape of skulls](https://oldschool.runescape.wiki/w/Cape_of_skulls).

- **Attacking a player** unprovoked in the Wilderness skulls the attacker for 30 minutes. The
  attacked player can fight back without being skulled. A hit that isn't queued as an attack but
  is its player's own asks `handleSkull` itself, as it is queued: the Flask of
  Fervour's explosion, the Thunder khopesh's lightning, Exploding Attacks and Superior Sorcerer's
  splash. The lightning asks for everybody but its target, whom the attack that called it asked about; for them the 60 seconds below count from that attack. **Ours:** that these count as attacks, a 0 from the lightning or a splash too.
- **A fight under way** gives no new skull to a player who goes on with it after theirs has run out: their
  own attack on the other was recorded (`handleSkull`) and nothing has ended it since. **Ours:** it is over
  60 seconds after this player's last attack on the other, or with either player's death, once that death is
  over. The 60 seconds count from the last attack, not from the last damage, so a hit still flying or a burn
  doesn't make them longer. While none of their hits has done damage it is over as soon as the other's PJ
  timer is. Damage alone doesn't start a fight. A player whom the other attacked or hurt in the last 60
  seconds hits back without a skull either way.
- **Already skulled:** attacking a player again restarts the 30 minutes ("If a player ...
  initiates combat with another player, the skull timer will reset"; since 9 December 2021 the
  skull "cannot disappear during PvP combat"). The skull keeps its colour. Only initiating does:
  hitting back at a player who attacked them leaves a skulled player's timer as it is (the hold in
  `Player.processSkullTimer` keeps it from running out mid-fight). **Ours:** a skull
  with longer left is never shortened by this, or by the items below.
- **Running out:** the skull icon goes from over the player's head on the tick the timer reaches
  zero.
- **Amulet of avarice:** worn, it keeps the player skulled; the skull lasts until 20 minutes
  after it comes off. Its effects apply whatever the skull's source. With the Forinthry surge the
  skull is the surge's own ([Revenants](revenants.md)); it counts as a white one.
- **Cape of skulls:** putting it on skulls the player for the next 20 minutes. The skull wears
  off after those 20 minutes even while the cape stays on; putting it on again, or hopping
  worlds with it on, skulls the player again. Putting it on asks first ("Attempting to equip
  the cape gives a warning"); the cape goes on and skulls only on "Yes", and "No" changes
  nothing.
- **Abyss:** a skull from entering the Abyss lasts 10 minutes after leaving it, and entering again
  restarts it. It comes on the landing, five ticks after the Mage's Teleport, with no chat line (rsprox
  1636, ticks 6877-6882). Inside, its timer stands at 10 minutes (`Runecrafting.plugin.js`, over
  `player:skull-hold`), through a logout as well, and runs from the tick the player is out by a rift, a
  teleport or the Nexus's way out. A death inside takes the skull. An abyssal
  bracelet worn on landing prevents the skull for a charge; already skulled, it leaves that skull
  running and uses none ([Abyssal bracelet](https://oldschool.runescape.wiki/w/Abyssal_bracelet)).
  **Ours:** the bracelet's charge goes on the landing, with the skull it prevents; a longer skull the
  player already had is not shortened, runs down to 10 minutes inside and keeps its colour; and the
  Abyssal Nexus counts as the Abyss for a player the Mage sent. By fairy ring DIP it gives no skull.
- **PK Skull Prevention:** the `settings_side:skull_prevention` toggle (setting 206, varbit
  `skull_prevent_enabled` 13131) blocks an attack that would skull the player with
  "You cannot attack this target as it would result in you getting skulled." (rsprox recording
  4171). It does not block attacking while already skulled, or retaliating against a player
  already in combat with them. [Retribution](retribution.md) goes by it too, and still hits a player
  whom its dying wearer was still fighting by this rule. On permanent Deadman the setting is locked and does nothing
  ([Perks](deadman-mode-preparation.md)).

## Not done

- **Equip warnings:** the Wiki says the amulet of avarice and the cape of skulls warn before they
  are put on, but not what the warning says. The cape's warning uses our own wording, and the
  amulet has none yet.
