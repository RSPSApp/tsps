# The Gnome Restaurant bot

`gnome_restaurant` (plan `gnome_restaurant_solo`) delivers for Gianne jnr.: it takes a spread of the dishes out of the Grand Tree's bank, asks for an easy or a hard job (`orders`), reads the order off the Aluft Aloft box and brings it to the customer, using the teleports, ships, carts and gliders it can pay for. It turns down an order for a dish it does not carry or a customer it has no way to; an easy delivery in between lifts the wait for the next hard one.

The dishes are cooked ahead: it does not cook them itself, and it does not do Aluft Gianne snr.'s and Blurberry's training (it stops and says so). Who hands out jobs, what can be ordered and where each customer stands is `sdk.data.server.bossFight("Gnome Restaurant")`, from the plugin's own tables and the NPC spawns (`Facts.GnomeRestaurant.js`).

Known gap in the game: Garkor on Ape Atoll cannot be reached by a walk, as Daero offers no "Travel" there. The bot loses the first such order to the clock and turns down the next ones.

Test: `server/tests/gnome-restaurant-bot.test.cjs`, with the order's clock moved on with every tick.
