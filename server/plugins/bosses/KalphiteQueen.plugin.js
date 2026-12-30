module.exports = {
  name: "KalphiteQueen",
  description: "The Kalphite Queen fight, run entirely from its encounter unit.",
  members: true,
  bossFight: require("./kalphitequeen/Facts.KalphiteQueen").bossFight,
  register(api) {
    require("./kalphitequeen/Encounter.KalphiteQueen")(api);
    require("./kalphitequeen/Ironman.KalphiteQueen")(api);
    require("./kalphitequeen/Echo.KalphiteQueen")(api);
    require("./kalphitequeen/Commands.KalphiteQueen")(api);
  },
};
