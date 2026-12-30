# The Gnome Ball bot

`gnome_ball` (plan `gnome_ball_solo`) walks to the pitch in the Tree Gnome Stronghold, takes a ball from the referee and shoots at once, before the ballers reach it, until five goals win the game; then it begins the next. Beyond eleven tiles distance costs a shot nothing more, so it shoots from beside the referee instead of running past ten ballers. When a baller takes the ball it asks for a new one, and with three hitpoints or fewer it rests before it does.

On a player's first way into the Stronghold Femi asks for a hand at the gate; the bot helps her and walks on.

Where the pitch is, who has the ball and what the score says is `sdk.data.server.bossFight("Gnome Ball")` (`Facts.GnomeBall.js`).

Test: `server/tests/gnome-ball-bot.test.cjs`, against the real ballers, from outside the gate.
