# Brimhaven Agility Arena

The minigame lives in `server/plugins/minigames/brimhavenagilityarena/`; what each unit takes from rsprox captures is in its header.

## Bots

The `brimhaven_agility_arena` script (plan `brimhaven_agility_arena_solo`) pays Cap'n Izzy, climbs down and follows the arrow: over the gaps its Agility
opens by the quickest way, tags the dispenser and waits for the next arrow in the middle. At 60 Agility it wins 96 tickets of 98 arrows. It takes the plank
lane without a broken board, goes between the saw blades just as they drop, and steps back off a trap that knocked it onto its first tile, since only
stepping onto a trap sets it off. What it knows is `Facts.BrimhavenAgilityArena.js`, read as `sdk.data.server.bossFight("Brimhaven Agility Arena")`.
