# Guardians of the Rift Helper

TSPS port based on [Joe Rankin (DatBear)'s Guardians of the Rift Helper](https://github.com/DatBear/Guardians-of-the-Rift-Helper/tree/cdee9d0d5cf9aa7782bfe8f5c36c20a2b127d11c). Upstream license is included.

- Outlines and labels the active Portal Guardians and the open essence portal with their remaining time. Also outlines the Great Guardian when carrying stones, the uncharged-cell table when empty and both essence piles when you can make a guardian with an overcharged cell.
- Move the rift panel with Alt-drag. It shows the current altars, the countdown to the next game, attack or altar change, the direction and remaining time of a live portal, elapsed time since the last portal closed, and current-game elemental and catalytic energy.
- Last reported banked energy comes from the game's reward summary or the Rewards Guardian's Check dialogue. Check again after spending energy to refresh the display.
- Optional notifications cover the 30-second game-start warning, first altar rotation, a portal opening and a configurable guardian fragment threshold.

Active altars and timings are read from the game's own HUD update. Scene highlights apply only to loaded objects and NPCs. The countdown uses the HUD while it is open, which includes the interior lobby. The client receives portal direction and time remaining when a portal opens. It receives no scheduled time for the next portal before that point. Rune sprites, menu-entry hiding and the separate sidebar are outside this port.
