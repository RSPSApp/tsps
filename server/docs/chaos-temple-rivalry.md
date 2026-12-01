# Chaos Temple NPC rivalry

Chaos Temple zombie pirates (13489–13493) and Elder Chaos druids (6607)
are registered through `npc-rivalries:add`. Ordinary Chaos druids and the
other zombie pirate variants are not included.

Sources: [Elder Chaos druid](https://oldschool.runescape.wiki/w/Elder_Chaos_druid)
and [Chaos Temple](https://oldschool.runescape.wiki/w/Chaos_Temple_(Wilderness)).
The Wiki states that druids prioritize players over zombie pirates.

The druid combat plugin opts into the generic `combat:prefer-players` flag.
Aggression may replace an unowned NPC target with an eligible player;
normal aggression, range, tolerance and combat-permission checks still apply.
An existing player target or owned NPC fight is retained. Queued NPC
retaliation rechecks the current target so a delayed pirate hit cannot
undo the player selection.

`npc-rivalries.test.cjs` exercises real cached NPCs and combat ticks,
including damaging spells against pirates, mutual hits, player priority,
range, opt-in behavior, delayed retaliation, and owned-NPC protection.
This is headless simulation coverage, not a retail packet capture or a
visual in-game verification.
