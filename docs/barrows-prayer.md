# Barrows Prayer drain

The underground Prayer drain occurs every 30 ticks, starting afresh on entering a crypt
or entering the tunnels from outside, and removes eight points plus one per defeated
brother. Ghommal's hilt 2–6 or the corresponding Avernic defenders prevent it when worn,
while the Medium tier of Combat Achievements is held: its rewards claimed and the points
still reaching it (the Medium tier's reward; tiers whose points fall short lose their
rewards). See the [Barrows strategy guide](https://oldschool.runescape.wiki/w/Barrows/Strategies)
and [Combat Achievements](https://oldschool.runescape.wiki/w/Combat_Achievements).

Normal-world rsprox capture 1694 (revision 226) shows the crypt drain at ticks 8831,
8898, 8946, 8996 and 9076, 30 ticks after entry. There is no face on the first drain
with no defeated brothers; subsequent drains invoke clientscript 894 with a defeated
brother's component and a face model. The Barrows overlay opens on the atmosphere slot.
The alternate Guthan and Dharok models appear at ticks 9153 and 9183. Normal-world
`rsprox.com` captures [`ebbf322b`](https://rsprox.com/recordings/ebbf322b7f144439b1a7068ad81c0c4a/)
(rev 242, World 495, `2026-11-11`, chest loot t2944, post-loot drain t2955) and
[`617bcca1`](https://rsprox.com/recordings/617bcca175814499a883d0959ff2959c/) (rev 243, World 622,
`2026-12-14`, pre-loot drain + script 894 t1340, chest loot t1357, post-loot drains without faces
at t1370/t1400/t1430/t1460/t1490/t1520/t1550) confirm both the post-24 September 2025 chat
message (`@mes_hl_red@Your prayers have been drained!</col>`) and post-loot face suppression on
normal worlds, matching Leagues capture 4057 (revision 237).

The active cache's clientscript 894 sets the face model and sequence 2085, then hides
it after 120 client cycles. Its script 168 sizes the face using the overlay's full height.
Ours: the alternate face's one-in-four selection approximates capture 4057's observed
frequency; its exact live odds are unknown.
