# Weapon switching in combat

Changing gear mid-fight — Wield/Wear from the inventory, or Remove on a worn item — drops
the player's attack. The fight ends there, like any other inventory item action; only
what was already in flight (a ranged weapon's arrow) still lands. The player must click
the target again to fight on. Only the player's own clicks do this: a monster taking
gear off (the Chaos Elemental's disarm) leaves the attack running.

## Live behaviour

- A live check (rev 243): attack a scorpion with a shortbow, then Wield a dagger two
  ticks later. The arrow fired before the switch lands, the shortbow's next attack tick
  passes with no swing, the dagger never swings, and the scorpion keeps attacking a
  player who only blocks (auto-retaliate off, no new click). The same shape against a
  Canifis citizen: no player swing after the Wield, in-flight arrow only.
- The same public capture holds a plain mid-fight switch against an ordinary NPC: at
  tick 8188 the player Wields the dagger into a fight with a ghoul, which clears the
  target facing (`face_pathingentity entity=null`) and is followed by no swing; they
  click the ghoul again at 8190, which re-sends facing and stabs. The stabs after that
  click (8190, 8194, 8198) send facing once, at the click, and never again.
- A refusal is not the rule by itself, and which side refused decides it (live checks,
  rev 243, four cases in one recording): a Wield or Wear refused for a missing level ends
  the attack, so the player clicks the target again to fight on, while a Remove refused
  for lack of inventory space leaves the fight running, with the swings either side of the
  click coming off the same cooldown.
- The one public capture that seems to continue the attack (rsprox.net archive,
  revision 231, recording 00365, ticks 12594-12599) is a Canifis citizen transform
  anomaly, not the rule: the swing at 12599 fires from the new weapon at the old
  weapon's next-attack tick, with no click, exactly when the citizen-to-werewolf
  transformation completes and the NPC steps into melee range — and even there the fight
  does not continue: no second swing, and the next attack takes a fresh click 53 ticks
  later. A citizen wielded into mid-fight without that transform moment produces no
  swing at all. The earlier reading of that capture (issue #4112, "the switch keeps the
  attack") generalized this anomaly; the normal-NPC behaviour is the drop. The facing
  packets in the same capture show the drop itself: the Wield tick (12596) clears the
  target facing (`face_pathingentity entity=null`), the quirk swing re-sends facing like
  a fresh engage but pointed at the pre-transform citizen, and the ghoul switch above
  shows what a continuing fight's facing looks like.
- The Wield click is still a hard interruption for everything else: walk-to tasks,
  following, repeated skilling (`player:interaction-cleared`). Only a ranged shot
  already in the air lands afterwards.

## The rule in this server

- Wield/Wear from the inventory calls `clearPendingAction()`, like every other inventory
  item action: the combat target ends with the rest of the interaction. Equip checks
  (requirements, teleport, death) run after the clear, so a refused Wield has already
  dropped the attack — which is what a level refusal does on live.
- A Remove on worn equipment — op 1, the player's own click, from the equipment tab, the
  bank's worn view or the equipment-stats screen — goes through
  `EquipPacketListener.unequipByPlayer`: it clears the combat interaction once the item
  has actually come off, so a Remove refused for lack of space leaves the fight alone.
  `unequip` itself stays combat-free, so a server-side unequip — a monster stripping
  gear, as the Chaos Elemental's disarm does — never ends the player's attack. A worn
  item's other options (Check, Revert...) are not Remove and do not drop the attack, even
  where a plugin's Revert takes the piece off (crystal armour).
- The attack timer is untouched: the next fight swings off whatever the running timer
  allows, as after any interruption.

## Code

- `server/src/main/typescript/elvarg/net/NetworkBuilder.ts`, `inventoryAction`: the
  Wield/Wear route calls `clearPendingAction()`.
- `server/src/main/typescript/elvarg/net/packet/impl/EquipPacketListener.ts`,
  `unequipByPlayer`: the player's own Remove clears the combat interaction once
  `unequip` reports the item came off. Both worn-item routes use it: the packet route in
  `NetworkBuilder.ts` and the equipment-stats screen's handler in
  `plugins/interface/EquipmentStats.plugin.js`.
- `server/src/main/typescript/elvarg/game/entity/impl/player/Player.ts`,
  `clearPendingAction`: every caller drops the combat target (the
  `keepCombatTarget` escape hatch is gone).
- Tests: `server/tests/weapon-switch-combat.test.cjs`.
