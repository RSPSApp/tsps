# Weapon switching in combat

A Wield or Wear from the inventory ends the player's attack: the fight stops there, only a
shot already in flight still lands. A new Attack click can restart the fight.
Taking gear off never ends it — on any screen, whether the removal succeeds or is refused
for lack of space — and neither does a monster taking gear off. Auto-retaliate can still
swing back when a hit lands afterwards. The granite maul has a separate rule. Pressing
Quick Smash within five ticks of attacking can hit the same opponent if they are still
in melee reach, even after switching weapons. [OSRS Wiki, Granite maul mechanics](https://oldschool.runescape.wiki/w/Granite_maul#Mechanics)

## Live behaviour

- A live check (rev 243): attack a scorpion with a shortbow, then Wield a dagger two
  ticks later. The arrow fired before the switch lands, the shortbow's next attack tick
  passes with no swing, the dagger never swings, and the scorpion keeps attacking a
  player who only blocks (auto-retaliate off, no new click). The same shape against a
  Canifis citizen: no player swing after the Wield, in-flight arrow only.
- The public capture that #4112 was built from (rsprox.net archive, revision 231,
  [recording 00365](https://rsprox.net/download/365)) starts with auto-retaliate off
  (varp 172 = 1) and holds the same drop twice. At tick 8188 the player Wields a dagger into
  a fight with a ghoul: that tick clears the target facing (`face_pathingentity
  entity=null`), no swing follows, and they click the ghoul again at 8190, which re-sends
  facing and stabs; the stabs after that click (8190, 8194, 8198) send facing once and
  never again. In the fight the same capture is known for (12594-12652, a Canifis
  citizen), the dagger swings once with no click, at 12599, and never again: the next
  attack is a fresh click 53 ticks later. That one swing lands on the tick the
  citizen-to-werewolf transformation completes and points its re-sent facing at the
  pre-transform citizen (2622), never the werewolf (2602) — a transform quirk, not a kept
  fight. #4112's "the switch keeps the attack" generalized that single swing.
- Every public recording at the archive's newest revisions says the same: across the 225
  recordings of revisions 238 and 239 (500 gear clicks), no in-combat Wield or Wear is
  followed by a swing without a click — 179 were clicked again before the next swing and
  162 produced no swing at all — while a Remove is regularly followed by more swings with
  no click.
- With auto-retaliate on (varp 172 = 0), a player fighting an NPC equips a dragon
  defender at tick 14496. Facing clears that tick and returns to the same NPC on its
  hit at 14499, without another Attack click. This was PvM on a Grid Master world.
  [RSProx recording 3276](https://rsprox.net/download/3276)
- A refusal is not the rule by itself, and which side refused decides it (live checks,
  rev 243, four cases in one recording): a Wield or Wear refused for a missing level ends
  the attack, so the player clicks the target again to fight on, while a Remove refused
  for lack of inventory space leaves the fight running, with the swings either side of the
  click coming off the same cooldown.
- Taking armour off mid-fight never interrupts it: revision 235, recording 03368, fighting
  Venenatis with fists, removes seven worn slots between ticks 139 and 143 (each shown by
  the worn-container update) while the punches carry on at 139, 141, 143 and 145 with no
  click and no hit on the player. The attack lives through the gear coming off.

## The rule in this server

- Wield/Wear from the inventory calls `clearPendingAction()`, like every other inventory
  item action: the combat target ends with the rest of the interaction. Equip checks
  (requirements, teleport, death) run after the clear, so a refused Wield has already
  dropped the attack — which is what a level refusal does on live.
- Taking gear off never touches the combat interaction: the worn-item route and the
  equipment-stats screen both call `EquipPacketListener.unequip`, which is combat-free by
  design. That covers the equipment tab, the bank's worn view and the equip screen, a
  removal refused for lack of space, and a server-side strip (the Chaos Elemental's
  disarm).
- A worn item's other options (Check, Revert...) are not Remove and do not drop the attack
  either, even where a plugin's Revert takes the piece off (crystal armour).
- The attack timer is untouched: the next fight swings off whatever the running timer
  allows, as after any interruption.

## Code

- `server/src/main/typescript/elvarg/net/NetworkBuilder.ts`, `inventoryAction`: the
  Wield/Wear route calls `clearPendingAction()`.
- `server/src/main/typescript/elvarg/net/NetworkBuilder.ts`, the worn-item action route,
  and `plugins/interface/EquipmentStats.plugin.js`: a Remove calls
  `EquipPacketListener.unequip` and nothing else.
- `server/src/main/typescript/elvarg/game/entity/impl/player/Player.ts`,
  `clearPendingAction`: every caller drops the combat target (the
  `keepCombatTarget` escape hatch is gone).
- Tests: `server/tests/weapon-switch-combat.test.cjs`.
