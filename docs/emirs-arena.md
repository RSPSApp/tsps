# Emir's Arena: Legacy Duels

How a Legacy Duel is asked for, set up, fought and ended. The code is
`server/plugins/minigames/DuelArena.plugin.js` (the challenge, both screens, the end) with
`LegacyRules.DuelArena.js` (what the options allow) and `LegacyFight.DuelArena.js` (the fight) in
`server/plugins/minigames/duelarena/`. Every line of text is in
`server/plugins/minigames/data/pvp-arena.json`. Ranked and unranked duels share the arena copy
(`Battle.DuelArena.js`) but not these rules, and have no page yet.

**Sources:** rsprox.net recordings 1591 to 1596, 1599, 1600, 1603 and 1604 (rev 225, October 2024,
a Legacy Duels world): sixteen duels, most of them recorded from both sides. For the rest, the OSRS
Wiki pages "Emir's Arena" and "Duel Arena", and the cache's own scripts for the two screens.

## Challenge

- "Challenging X..." for the one who asks; the other gets a clickable "X is inviting you to a
  duel." Asking again, or asking somebody else, first cancels: "Cancelling previous challenge.
  Challenging X...".
- On a world without the `pvpArenaWorld` setting Challenge first asks which one: "Unranked Duel" or
  "Legacy Duel".
- Somebody who is in a duel or on a duel's screen can't be challenged, for either kind: "That player is
  currently busy." The same when their fight began while the question which duel was open.
- Somebody who is trading or sharing load-outs can be invited to an unranked duel, but an unranked
  challenge can't be answered while either of the two is doing so: it stands, and can be answered later.
- An old load-out offer answered while either of the two trades or has a duel's screen up becomes an
  offer back, and ends neither the trade nor the screen. Load-outs on somebody who shares theirs with
  another player: "That player is currently busy." (All of this is inferred.)
- Challenge back opens the options screen (interface 755) for both, with their inventories beside
  it. It shows the opponent's name, combat level and seven levels, current over base: green below
  your own, red above it, white when they are the same.

## Options screen

- **Opening:** "As this is an unofficial duel, you will not receive rank or reward points for
  participating.", in a red that goes by the chatbox's background: `e00a19` on an opaque one, `ff3045`
  on a transparent one.
- **A change:** the other player reads "Duel Option change - No Prayer ON!" and, in red on the
  screen, "An option has changed - check before accepting!". The changed option flashes for them.
  Whoever pressed it hears nothing. Only when a hand is disabled both read "Beware: You won't be
  able to use two-handed weapons such as bows.", before that line.
- **Accepting** is refused until 3 ticks after the last change. Any change takes back both accepts.
- **Refused as they are pressed:** all three combat styles off, and No Weapon Switching together
  with a style turned off or with Fun Weapons.
- **Refused once both have accepted:** No Forfeit with Fun Weapons or No Melee; Fun Weapons with
  the right hand disabled, or when one of them has none besides what they stake; and no room in the
  inventory for what the options take off. The reason is on the screen and both accept again.
- **Presets:** one saved set, the last duel's options, "Whip" and "Boxing", each marked while the
  options match it. The saved set and the last duel's are kept with the player.

## Confirm screen

Interface 756: the opponent's levels, what happens before the duel and what is off during it. The
opponent's inventory and worn items are shown only with Show Inventories, and can then be examined.
It can be accepted 4 ticks after it opened.

**Cancelling:** Decline, closing either screen, walking off or a lost connection ends it for both:
"Cancelling challenge." for whoever did it and "X has cancelled the challenge." for the other.

## The fight

- **The arena:** a copy of its own for each duel. Who gets which side is random. When the server has
  no room for another copy, both are back on the options screen.
- **No Movement:** both stand side by side in the middle. A click to walk does nothing and says
  nothing, and the gateway answers from where they stand, also for the winner afterwards.
- **Their own things:** nothing is lent or put aside, and hits give experience. What the options
  disable goes into the inventory. No Drinks restores boosted stats and No Prayer stops prayers;
  other duels keep both.
- **The count** before the fight is the unranked duels'. An attack before it is over: "The fight has
  not yet begun."
- **Weapons:** with No Weapon Switching a weapon can be taken off, but none put on. Fun Weapons
  keeps nothing off: with anything else in hand, or nothing, the player walks up and each swing is
  refused, and magic is off.
- **Turned off for this duel:** food, potions, special attacks and each combat style have their own
  line.
- **Mithril seeds** can be planted, but the menu is "Appreciate the flowers." instead of "Pick the
  flowers." and nobody gets any. With No Movement: "You can't plant your flowers here.".
- **Logging out** is refused until you are out through a gateway, also after the end.

## The end

- A death decides the duel at once. A tick later both read "X has won!" and the time left goes to 0,
  and one more tick later each has their record ("Legacy Duel wins: N Legacy Duel losses: M") and
  the winner the jingle. The loser keeps everything and comes back in the arena. Both leave through a
  gateway, and are reminded every 17 ticks that they may.
- Quitting through a gateway loses the duel and puts that player out at once. No Forfeit shuts the
  gateways until the end.
- Hits on their way, poison, venom, a bleed, a burn and a freeze end with the fight, in the ranked
  and unranked duels too.
- What a player still has on the arena's ground, such as arrows they shot, comes along as they leave:
  into the inventory, or on the ground outside when it is full. An arrow still in the air is lost.
- Everybody comes back within two tiles of where they stood when the duel began, restored.

## Stakes

OSRS has had no stakes since 2022. Install Duel Staking from the Plugin Hub to enable item
offers on a world running DuelArena. Its window replaces the options screen, so the opponent's levels, the flash and the presets
are not on it, and what the options screen would say is in the chat instead. Beside it is the
inventory with Stake-1, Stake-5, Stake-10, Stake-All and Stake-X. Turn the plugin off for the screen
as in OSRS. Stakes leave both inventories as the fight starts and go to the winner; what doesn't fit
waits beside the inventory until there is room or they leave the arena, and then goes on the ground.
A bond won in a duel becomes untradeable, as in a trade.

## Not recorded, or different

These are ours, or the nearest recorded case:

| What | Here |
| --- | --- |
| The world | Any. In OSRS only the Legacy Duels worlds have them (Wiki, "Emir's Arena") |
| Player option 4 in the Arena | "Load-outs", and "Trade with" is option 2, as everywhere on this server. On normal worlds live sends "Trade with" as option 4 ([82ff82a5](https://rsprox.com/recordings/82ff82a5edc74a4eadcdd4629179d92a/) t2317, [b5d86f7d](https://rsprox.com/recordings/b5d86f7de4cb48b5b2da602037b4677b/) t5352) |
| Arrows left on the ground | Back to their owner, as the Wiki's "Duel Arena" has it for the old arena |
| Starting below full Hitpoints or Prayer | Restored, as after the duel |
| The time running out | Nobody wins and both are put out |
| Somebody leaving before the count is done | They lose, and the count stops there: the winner hears no more of it and no "Combat has begun!" |
| A lost connection in the fight | It loses the duel. Somebody being hit is held in the fight until the blows stop, at most a minute, as everywhere |
| The server stopping | Nobody wins; each has their own stake back |
| "Melee" and "Ranged has been turned off for this duel." | Worded as the recorded Magic one |
| What the other player hears of a pressed preset | The red warning, without an option's name |
| Casting a spell in a Fun Weapons duel | Refused, as the recorded powered staff was |
| A dwarf cannon | Refused, as in every instance. In 1604 one is set up (t279) and picked up (t286) during the count, and the No Movement duel refuses it (t345): "There isn't enough space to set up here." |
