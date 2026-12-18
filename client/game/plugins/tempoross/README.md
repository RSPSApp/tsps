# Tempoross

TSPS port based on [nmlynch94's Tempoross plugin](https://github.com/nmlynch94/runelite-external-plugins/tree/96ddee1178127c982fd94d59fbc6fdc56ab6a308). Upstream license is included.

- Move the encounter panel with Alt-drag. It shows energy, essence, storm intensity, points, phase, carried harpoonfish and their potential cannon damage. It counts rounds when it has seen the encounter's introduction.
- Highlights double fishing spots, clouds, fires, and intact, tethered or damaged masts and totem poles. The wave and fire warnings use the game's announcement and HUD. Reward permits appear at the Ruins of Unkah.
- Choose seconds or game ticks for timers. Optional notifications cover a double spot coming into view, incoming waves, lightning clouds, high storm intensity and the start of the vulnerable phase.

The double-spot and first fire-spread timers are estimates from when the client first saw each hazard. Timing can differ after a scene reload, and a fire may be extinguished or lack room to spread. Later spread attempts and destinations depend on the fight and are unscheduled in the client. Countdown pies and the separate RuneLite infoboxes are outside this port.
