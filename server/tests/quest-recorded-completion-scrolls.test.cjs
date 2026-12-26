// Normal worlds, rev 243 unless noted. Exercise each quest's real completion, with every plugin loaded.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

before(() => h.setup([[3222, 3218]]));
after(() => h.teardown());

for (const [key, model, amount, cue, duration, rewards, at = [78, 128], title] of [
  // Rev 241 29dea3267cbf4eecba1aada91edf2acd t1020
  ["monks_friend", 90, 0, 152, 6325, ["1 Quest Point", "2,000 Woodcutting XP", "8 Law Runes"], [78, 128], "You have completed Monk's Friend!"],
  // Rev 243 fa746e61c0834004a78ca44d04ed3a17 t12468
  ["grim_tales", 11199, 0, 152, 6325, ["1 Quest Point", "60,000 Woodcutting XP", "25,000 Agility & Thieving XP", "15,000 Herblore XP", "10,000 Farming XP", "5,000 Hitpoints XP", "A Dwarven Helmet"], [78, 128], "You have completed Grim Tales!"],
  // Rev 241 835c79e45b2b4b4780a9079678645039 t5895
  ["dwarf_cannon", 1, 0, 152, 6325, ["1 Quest Point", "750 Crafting XP", "Ability to use a", "Dwarf Multicannon"], [78, 128], "You have completed Dwarf Cannon!"],
  // Rev 243 30e858e738e7480295c2732a4b990e60 t4197
  ["the_lost_tribe", 5008, 0, 154, 5869, ["1 Quest Point", "3,000 Mining XP", "A Ring of Life", "Dorgeshuun Mine Access"], [78, 128], "You have completed The Lost Tribe!"],
  // Rev 241 68af9cfd89fc42c7ba5ec91a8eedd215 t8065
  ["the_garden_of_death", 27519, 0, 153, 9955, ["1 Quest Point", "10,000 Farming XP"], [78, 128], "You have completed The Garden of Death!"],
  // Rev 243 41b45f22d0cc4629a80c3d544dcaea0c t1928
  ["heroes_quest", 1377, 0, 153, 9955, ["1 Quest Point", "Access to the Heroes' Guild", " A total of 29,232 XP spread", "over twelve skills"], [78, 128], "You have completed the Heroes' Quest!"],
  // Rev 242 c6dc7c4057794d92ab69992469c1d5e4 t2222
  ["elemental_workshop_i", 2890, 0, 152, 6325, ["1 Quest Point", "5,000 Crafting XP", "5,000 Smithing XP", "Ability to make Elemental", "Shields"], [78, 128], "You have completed Elemental Workshop I!"],
  // Rev 241 f31903ebe79747f59829d457af41bf24 t1028: 65535 clears the model.
  ["learning_the_ropes", -1, 0, 153, 9955, ["1 Quest Point", "Access to the Mainland!"], [78, 128], "You have completed Learning the Ropes!"],
  // c06a1a71b8794d08818bb20dab9f65d9 t15256
  ["scrambled", 30972, 0, 154, 5869, ["1 Quest Point", "5,000 Construction XP", "5,000 Cooking XP", "5,000 Smithing XP", "Your very own egg"], [78, 128], "You have completed Scrambled!"],
  // e20a6aa58be74c75b22794ea12089252 t6629
  ["in_aid_of_the_myreque", 7639, 0, 154, 5869, ["2 Quest Points", "Access to Burgh de Rott", "Access to Temple Trekking", "2,000 XP each in Attack,", "Defence, Strength & Crafting"], [78, 128], "You have completed In Aid of the Myreque!"],
  // dbfdf3f7b6c545cfbf2f8e1bf9eb547a t1474
  ["daddys_home", 8794, 0, 154, 5869, ["1 Quest Point", "A house in Rimmington", "400 Construction XP", "A crate of supplies"], [78, 128], "You have completed Daddy's Home!"],
  // Rev 243 caac6192b53a40d294328f77b8ba6343 t26766
  ["ethically_acquired_antiquities", 29907, 0, 154, 5869, ["1 Quest Point", "6,000 Thieving XP", "5,000 Coins"], [79, 127], "You have completed Ethically Acquired Antiquities!"],
  // Rev 242 d53c688b24434f6e8f477502f0e8de91 t2645
  ["meat_and_greet", 29898, 0, 152, 6325, ["1 Quest Point", "8,000 Cooking XP", "Access to Emelio's Kebab", "Shop"], [78, 127], "You have completed Meat and Greet!"],
  // Rev 243 669f0e7b69064cc08e0d278cd38744bd t3479
  ["a_ruff_situation", 34602, 0, 154, 5869, ["1 Quest Point", "1,000 Crafting XP", "Access to puppies"], [78, 128], "You have completed A Ruff Situation!"],
  // Rev 241 1d928f8fcd02478bb3efd7a8b37f3b51 t1392
  ["the_ides_of_milk", 33130, 0, 154, 5869, ["1 Quest Point", "Access to Brutus' Field", "Gillie's Cowbell Supply"], [78, 128], "You have completed The Ides of Milk!"],
  // Rev 242 55eb951085de40f1bdfe8a34ded7649e t8078
  ["shadows_of_custodia", 31081, 0, 153, 9955, ["2 Quest Points", "Stalker Den Access", "10,000 Slayer XP", "4,000 Hunter XP", "3,000 Fishing XP", "3,000 Construction XP"], [78, 128], "You have completed Shadows of Custodia!"],
  // Rev 243 f56c6e47712843e9a9e87cd26aec2db0 t2667
  ["death_on_the_isle", 29929, 0, 154, 5869, ["2 Quest Points", "10,000 Thieving XP", "7,500 Agility XP", "5,000 Crafting XP", "Ability to use a Costume", "Needle"], [78, 128], "You have completed Death on the Isle!"],
  // Rev 242 7539c31931d0430dbba4779a72d1d18c t2946
  ["contact", 10581, 0, 154, 5869, ["1 Quest Point", "7,000 Thieving XP", "A Keris", "A Combat Lamp", "Sophanem Bank Access"], [78, 128], "You have completed Contact!"],
  // Rev 243 462c4b27737d454a9931ec754ad71435 t2221
  ["prying_times", 31807, 0, 152, 6325, ["1 Quest Point", "800 Sailing XP", "1,000 Smithing XP", "Access to charting forgotten", "drinks", "25 Sawmill coupons (oak)"], [78, 128], "You have completed Prying Times!"],
  // Rev 243 a1f3b1aef1b04ca39ea2dc302b13ceec t2106
  ["current_affairs", 31331, 0, 154, 5869, ["1 Quest Point", "1,400 Sailing XP", "1,000 Fishing XP", "Access to charting currents", "The current duck", "The Mayor of Catherby", "25 Sawmill coupons (oak)"], [78, 128], "You have completed Current Affairs!"],
  // f3fc927e934042eeafca730c6555ffa7 t568
  ["shield_of_arrav", 11165, 0, 154, 5869, ["1 Quest Point", "An Antique Lamp", "600 Coins"], [78, 124], "You have completed Shield of Arrav!"],
  // 41540016e140460593ad99f3313e1091 t8144
  ["the_fremennik_isles", 10828, 1, 152, 6325, ["1 Quest Point", "10,000 Woodcutting XP", "5,000 Crafting XP", "5,000 Construction XP", "The Helm of Neitiznot", "2 lots of 10,000 Combat XP"], [78, 125], "You have completed The Fremennik Isles!"],
  // 2325d95e5ef64b31aebeca3c6ba4ca78 t6603
  ["the_path_of_glouphrie", 28577, 0, 152, 6325, ["2 Quest Points", "Poison Waste Dungeon", "Access", "30,000 Strength XP Lamp", "20,000 Slayer XP Lamp", "5,000 Thieving XP Lamp", "5,000 Magic XP Lamp"], [78, 128], "You have completed The Path of Glouphrie!"],
  // Rev 241 c221acf6f68b47eb96e6a98193df3e39 t1524
  ["cooks_assistant", 1891, 0, 152, 6325, ["1 Quest Point", "300 Cooking XP"], [78, 128], "You have completed Cook's Assistant!"],
  // Rev 241 d197c6b7bed8405f839e1481e466a95e t1799
  ["goblin_diplomacy", 288, 0, 153, 9955, ["5 Quest Points", "200 Crafting XP", "A Gold Bar"], [78, 128], "You have completed Goblin Diplomacy!"],
  // Rev 241 b63de824bdba4e69aa92d65753388aa8 t2657
  ["the_restless_ghost", 553, 0, 152, 6325, ["1 Quest Point", "1,125 Prayer XP", "A Ghostspeak Amulet"], [78, 128], "You have completed The Restless Ghost!"],
  // Rev 241 d0d49b036f294dd896da637d77e4861c t1259
  ["witchs_potion", 221, 0, 154, 5869, ["1 Quest Point", "325 Magic XP"], [78, 128], "You have completed Witch's Potion!"],
  // Rev 241 68af9cfd89fc42c7ba5ec91a8eedd215 t3717
  ["x_marks_the_spot", 23071, 0, 154, 5869, ["1 Quest Point", "An Antique Lamp", "200 Coins", "Ability to receive Clue Scroll", "Boxes", "A Beginner Clue Scroll Box"], [78, 128], "You have completed X Marks the Spot!"],
  // 76ed4c1bc7d24db79b4ea413ff6be017 t5116
  ["desert_treasure_i", 4675, 0, 153, 9955, ["3 Quest Points", "20,000 Magic XP", "Ability to use", "Ancient Magicks"], [78, 125], "You have completed Desert Treasure I!"],
  // c0a13f5c367f463f9e9a3d554be12b4a t18821
  ["eagles_peak", 10092, 0, 152, 6325, ["2 Quest Points", "2,500 Hunter XP", "Eagle Transport Access", "Ability to use Box Traps"], [76, 128], "You have completed Eagles' Peak!"],
  // 5ec3ef854ec5496cb5149b778364657c t4469
  ["dream_mentor", 11154, 0, 152, 6325, ["2 Quest Points", "New Lunar Spells", "15,000 Hitpoints XP", "10,000 Magic XP", "A Dreamy Lamp"], [77, 128], "You have completed Dream Mentor!"],
  // bd5a527fbe1c408c8bb1e6e1f34b54b9 t9183
  ["fairytale_ii_cure_a_queen", 9021, 0, 154, 5869, ["2 Quest Points", "3,500 Herblore XP", "2,500 Thieving XP", "Fairy Ring Access", "An Antique Lamp"], [78, 128], "You have completed Fairytale II - Cure a Queen!"],
  // 8034ff95a06a4edab1d5749a82a9639f t3852
  ["underground_pass", 1492, 0, 152, 6325, ["5 Quest Points", "3,000 Agility XP", "3,000 Attack XP", "Use of the Iban Blast spell", "Iban's Staff"], [78, 128], "You have completed Underground Pass!"],
  // 179baf6748454011ad1770edf5cf495f t11830
  ["forgettable_tale", 6113, 0, 152, 6325, ["2 Quest Points", "5,000 Farming XP", "5,000 Cooking XP", "2 Mature Dwarven Stouts"], [74, 128], "You have completed Forgettable Tale..."],
  // e56637e7af85445dae01523129a7e314 t2110
  ["zogre_flesh_eaters", 4818, 0, 154, 5869, ["1 Quest Point", "2,000 Ranged XP", "2,000 Fletching XP", "2,000 Herblore XP", "Ability to make Relicym's Balm", "Ability to make Brutal Arrows"], [73, 127], "You have completed Zogre Flesh Eaters!"],
  // 0aa6caa37b274465b89edc1f63b2a2e1 t4152
  ["between_a_rock", 4567, 0, 152, 6325, ["2 Quest Points", "5,000 Defence XP", "5,000 Mining XP", "5,000 Smithing XP", "A Rune Pickaxe"], [78, 128], "You have been Between a Rock!"],
  // e8f98858bda646abb57ad2bc9351e800 t3164
  ["garden_of_tranquillity", 6470, 1, 152, 6325, ["2 Quest Points", "5,000 Farming XP", "An Activated Ring of Charos", "A Supercompost Potion", "Some Seeds"], [77, 128], "You have completed Garden of Tranquillity!"],
  // 70d75f90624e4db28046ffbd5c264556 t2104
  ["another_slice_of_ham", 11061, 0, 153, 9955, ["1 Quest Point", "3,000 Mining XP", "3,000 Prayer XP", "An Ancient Mace", "Dorgeshuun Train Access"], [78, 128], "You have completed Another Slice of H.A.M."],
  // 91ccd60ef3f64047adcb3029131b470a t763
  ["a_tail_of_two_cats", 6542, 1, 152, 6325, ["2 Quest Points", "A Mysterious Present"], [78, 128], "You have completed A Tail of Two Cats!"],
  // 8f6aed1f6b034e76b626a22a85691089 t1714
  ["wanted", 6636, 0, 152, 6325, ["1 Quest Point", "5,000 Slayer XP", "Access to the", "White Knight Armoury"], [76, 128], "You have completed Wanted!!"],
  // 9405d6837b8244138374f753124a1f84 t16080
  ["a_kingdom_divided", 25821, 0, 153, 9955, ["2 Quest Points", "The Book of the Dead", "2 Antique Lamps", "Kourend Castle Respawn Point", "Additional Arceuus Spells"], [78, 128], "You have completed A Kingdom Divided!"],
  // 98a0c03b270e49ae9ebe7c38440a82ff t6852
  ["darkness_of_hallowvale", 9661, 0, 154, 5869, ["2 Quest Points", "7,000 Agility XP", "6,000 Thieving XP", "2,000 Construction XP", "A Tome of Experience"], [78, 117], "You have completed Darkness of Hallowvale!"],
  // 3b14d17c959d451686c0a768c7e28eab t9780
  ["black_knights_fortress", 9591, 0, 152, 6325, ["3 Quest Points", "2 Antique Lamps", "2,500 Coins"], [78, 128]],
  // 6b362d4666b3425d8978126d75a5a5d9 t573
  ["demon_slayer", 2402, 0, 152, 6325, ["3 Quest Points", "Silverlight"], [78, 128]],
  // f2d78b6760e1404bb83717557c94b738 t6561
  ["imp_catcher", 1478, 1, 153, 9955, ["1 Quest Point", "875 Magic XP", "An Amulet of Accuracy"], [78, 123]],
  // f5089c306358431e8e95309f6a9e9f20 t3651
  ["prince_ali_rescue", 2424, 0, 153, 9955, ["3 Quest Points", "500 Smithing XP", "500 Crafting XP", "700 Coins", "Free use of the", "Al Kharid Toll Gate"], [75, 128]],
  // 7443788f6bfd49d587a31f7638016966 t1222
  ["pirates_treasure", 7956, 1, 153, 9955, ["2 Quest Points", "800 Cooking XP", "One-Eyed Hector's Treasure"], [77, 126]],
  // 59a6ff70e49b49f29d121f34b536292e t5978
  ["shilo_village", 616, 0, 154, 5869, ["2 Quest Points", "Access to Shilo Village", "3,875 Crafting XP"]],
  // 7077741c4fef4651b3aa9f4692a20b6e t4752
  ["royal_trouble", 7959, 0, 152, 6325, ["1 Quest Point", "5,000 Agility XP", "5,000 Slayer XP", "5,000 Hitpoints XP", "20,000 Coins", "Increased Miscellania", "Resources"]],
  // 3dd07e20f24e4a20a3072093368e7bac t679
  ["druidic_ritual", 251, 0, 152, 6325, ["4 Quest Points", "Access to the Herblore Skill", "250 Herblore XP"]],
  // e044cb3f3e144241b5dc8ff3fa9357ec t801
  ["murder_mystery", 1813, 0, 153, 9955, ["3 Quest Points", "1,406 Crafting XP", "2,000 Coins"]],
  // 765b4881d8e34aedad9f98dd647ead40 t1959
  ["the_queen_of_thieves", 21774, 0, 152, 6325, ["1 Quest Point", "2,000 Coins", "2,000 Thieving XP", "A Memoir Page"]],
  // 693c29ddd846488aa901f313b183bc74 t18516
  ["in_search_of_the_myreque", 1281, 0, 154, 5869, ["2 Quest Points", "Access to the Hollows", "600 XP each in Attack,", "Defence, Strength, Hitpoints", "& Crafting"]],
  // f62310d81d9a4cc683d168777d967000 t3109
  ["regicide", 3237, 0, 154, 5869, ["3 Quest Points", "Access to Tirannwn", "13,750 Agility XP", "15,000 Coins"], [79, 127]],
  // 6b87f4f9a07440109b34a2a519bc0eb6 t777
  ["watchtower", 2372, 0, 154, 5869, ["4 Quest Points", "15,250 Magic XP", "5,000 Coins", "The Watchtower Teleport Spell"], [77, 127]],
  // 7746f46d78154600ae6a04453de1c1a0 t915
  ["dragon_slayer_i", 11279, 0, 152, 6325, ["2 Quest Points", "18,650 Strength XP", "18,650 Defence XP", "Ability to equip Rune and", "Dragon Platebodies"], [75, 125]],
  // cdf581c9ff7e4d6c9784e8fa5ba8e80b t7042
  ["lunar_diplomacy", 9084, 0, 152, 6325, ["2 Quest Points", "5,000 Magic XP", "5,000 Runecraft XP", "Ability to use Lunar Spells", "50 Astral Runes"], [77, 128]],
  // 669f0e7b69064cc08e0d278cd38744bd t1465
  ["fight_arena", 75, 0, 152, 6325, ["2 Quest Points", "12,175 Attack XP", "2,175 Thieving XP", "1,000 Coins"], [78, 128]],
  // 0fbd6c2925f642fab47e62900ccd9fae t1334
  ["holy_grail", 19, 0, 153, 9955, ["2 Quest Points", "11,000 Prayer XP", "15,300 Defence XP"], [77, 128]],
  // 1fa1d651aa3b43d8af911c5aaafdb3c0 t2496
  ["rum_deal", 6714, 0, 152, 6325, ["2 Quest Points", "7,000 Prayer XP", "7,000 Fishing XP", "7,000 Farming XP", "A Holy Wrench"], [76, 128]],
  // 97b00d434af94c929067bd53a73e0584 t1393
  ["cabin_fever", 7144, 1, 152, 6325, ["2 Quest Points", "7,000 Smithing XP", "7,000 Crafting XP", "7,000 Agility XP", "The Little Book o' Piracy"], [77, 128]],
  // 73c0ea1a269647479dd50a5ad3b60340 t2008
  ["haunted_mine", 4081, 0, 152, 6325, ["2 Quest Points", "22,000 Strength XP", "Access to Tarn's Lair"], [78, 128]],
  // 11abcd97b9aa4af7a5b56587e1d78942 t7583
  ["temple_of_the_eye", 26903, 0, 153, 9955, ["1 Quest Point", "Temple of the Eye Access", "5,000 Runecraft XP", "A Medium Pouch"], [78, 126]],
  // 1b129b1ce3e843878fbbef7a854ec8f8 t7945
  ["death_to_the_dorgeshuun", 8870, 0, 153, 9955, ["1 Quest Point", "Access to Dorgesh-Kaan", "2,000 Thieving XP", "2,000 Ranged XP"], [78, 128]],
  // 300c2e36841f43ea9c1ae44288bc0a0e t4174: the unwound suit is only a scroll model.
  ["cold_war", 10595, 0, 152, 6325, ["1 Quest Point", "Access to the Iceberg", "5,000 Agility XP", "2,000 Crafting XP", "1,500 Construction XP"]],
  // c68244c56afa409ab981e8f49c64a2d3 t714 and 7f7b9c0157d144349b9f966b3d23d567 t512.
  ["ghosts_ahoy", 4251, 1, 152, 6325, ["2 Quest Points", "2,400 Prayer XP", "An Ectophial", "Free Port Phasmatys Entry"]],
  // 379eaee5872d459a8e5ddf70bf32336e t2245 and dfc94ffa405245d99ed33c1057fb3c4b t825.
  ["dorics_quest", 1269, 0, 154, 5869, ["1 Quest Point", "1,300 Mining XP", "400 Coins", "Use of Doric's Anvils"]],
  ["the_knights_sword", 667, 0, 153, 9955, ["1 Quest Point", "12,725 Smithing XP"]],
  // 47c392abf2b04b3282b51bbc63abc81e t2293
  ["below_ice_mountain", 25631, 0, 152, 6325, ["1 Quest Point", "1,200 Mining XP", "2,000 Coins", "Access to the Ruins of", "Camdozaal"]],
  // 2576473a863e4e7bbdff61089e510c96 t1023
  ["ernest_the_chicken", 314, 0, 153, 9955, ["4 Quest Points", "An Antique Lamp", "500 Coins"]],
  // 43df5a0b411c4901ab06ff923e7afeb3 t4152
  ["misthalin_mystery", 21059, 0, 153, 9955, ["1 Quest Point", "600 Crafting XP", "An Uncut Ruby", "An Uncut Emerald", "An Uncut Sapphire"]],
  // 8cba3165d6734bbf9e73618d277d208e t18913
  ["the_corsair_curse", 273, 0, 154, 5869, ["2 Quest Points", "1,200 Firemaking XP", "Corsair Cove Bank Access"]],
  // 330b02ca0a9646df8d0e97fc3a0cac20 t7925
  ["vampyre_slayer", 1549, 0, 154, 5869, ["3 Quest Points", "4,825 Attack XP"]],
  // Rev 241 e5579b81dc9c42dcace916ba2d46b71b t2188
  ["waterfall_quest", 296, 0, 154, 5869, ["1 Quest Point", "13,750 Strength XP", "13,750 Attack XP", "2 Diamonds", "2 Gold Bars", "40 Mithril Seeds"], [78, 128], "You have completed the Waterfall Quest!"],
  // Rev 243 3c2b27edff574d7d80fbd9f9d85d1f32 t5335
  ["fishing_contest", 26, 0, 152, 6325, ["1 Quest Point", "2,437 Fishing XP", "Access to the White Wolf", "Mountain Tunnel"], [78, 128], "You have completed Fishing Contest!"],
  // Rev 242 c5ebcfaaf93d46f9bb935590bfaf8742 t16652
  ["tribal_totem", 1857, 0, 154, 5869, ["1 Quest Point", "1,775 Thieving XP", "5 Swordfish"], [78, 128], "You have completed Tribal Totem!"],
  // Rev 243 e3c9417b978a45c0ba8c3d662e8fe1f9 t3004
  ["legends_quest", 750, 0, 153, 9955, ["4 Quest Points", "Access to the Legends' Guild", "Four lots of 30,000 XP in any", "skill"], [74, 128], "You have completed the Legends' Quest!"],
  // Rev 241 d9f9946d29f5480cb840e58bbc5e2c43 t1754
  ["rag_and_bone_man_i", 7813, 0, 152, 6325, ["1 Quest Point", "500 Cooking XP", "500 Prayer XP"], [78, 128], "You have completed Rag and Bone Man I!"],
  // Rev 243 d84ce3d49fd646b3863963e1fb568f2a t11466
  ["rag_and_bone_man_ii", 7917, 1, 152, 6325, ["1 Quest Point", "5,000 Prayer XP", "A Ram Skull Helm", "A Bonesack"], [78, 128], "You have completed Rag and Bone Man II!"],
  // Rev 243 9834b296c050474f88565f5f718f2e42 t916
  ["olafs_quest", 11039, 0, 152, 6325, ["1 Quest Point", "12,000 Defence XP", "20,000 Coins", "4 Rubies", "Brine Rat Cavern Access"], [78, 128], "You have completed Olaf's Quest!"],
  // Rev 241 8178bcaa8c4b4d9f9894032732487ada t3509
  ["fremennik_trials", 3748, 0, 153, 9955, ["3 Quest Points", "2,800 XP each in Strength,", "Defence, Attack, Hitpoints,", "Fishing, Thieving, Agility,", "Crafting, Fletching &", "Woodcutting"], [74, 128], "You have completed The Fremennik Trials!"],
  // Rev 242 53fafec2fb674c3eb73e5a90199f92af t24421
  ["mountain_daughter", 4502, 0, 166, 12350, ["2 Quest Points", "2,000 Prayer XP", "1,000 Attack XP", "A Bearhead"], [78, 128], "You have completed Mountain Daughter!"],
  // Rev 243 00053d5da5cb4fbdbfb6a77609269945 t3379
  ["a_souls_bane", 7806, 0, 152, 6325, ["1 Quest Point", "Access to Tolna's Rift", "500 Defence XP", "500 Hitpoints XP", "500 Coins"], [78, 128], "You have completed A Soul's Bane!"],
  // Rev 243 98d1c65b50e24623ad49bce42a1a5eff t3090
  ["kings_ransom", 19, 0, 153, 9955, ["1 Quest Point", "33,000 Defence XP", "5,000 Magic XP", "An Antique Lamp", "Knight Waves Training", "Ground Access"], [77, 128], "You have completed King's Ransom!"],
  // Rev 241 fbeb42e043424fc28341e0daa0598370 t8101
  ["tai_bwo_wannai_trio", 3142, 0, 153, 9955, ["2 Quest Points", "5,000 Fishing XP", "5,000 Cooking XP", "2,500 Attack XP", "2,500 Strength XP"], [78, 128], "You have completed Tai Bwo Wannai Trio!"],
  // Rev 241 835c79e45b2b4b4780a9079678645039 t3910
  ["enakhras_lament", 6707, 1, 152, 6325, ["2 Quest Points", "7,000 Crafting XP", "7,000 Magic XP", "7,000 Mining XP", "7,000 Firemaking XP", "A Camulet"], [77, 128], "You have completed Enakhra's Lament!"],
]) {
  test(`${key} shows the recorded model and reward lines once`, t => {
    h.key = key;
    const tutorial = key === "learning_the_ropes";
    const f = h.actor(t, { at: tutorial ? [3141, 3088, 0] : [3222, 3218, 0], done: [] });
    const sender = f.player.getPacketSender();
    const jingles = [], positions = [];
    const jingle = sender.sendJingle.bind(sender);
    sender.sendJingle = (id, length) => {
      jingles.push([id, length]);
      return jingle(id, length);
    };
    const position = sender.sendInterfacePosition.bind(sender);
    sender.sendInterfacePosition = (uid, x, y) => {
      if (uid === ((153 << 16) | 5)) positions.push([x, y]);
      return position(uid, x, y);
    };
    if (tutorial) {
      const { setProgress } = require("../plugins/areas/tutorialisland/Common.TutorialIsland");
      setProgress(f.player, 670);
      assert.equal(h.quest().isComplete(f.player), false);
      setProgress(f.player, 671);
      assert.equal(h.quest().isComplete(f.player), true);
      setProgress(f.player, 671);
      assert.equal(f.player.getAttribute("quest.points"), 1);
    } else {
      assert.equal(h.quest().complete(f.player), true);
      assert.equal(h.quest().complete(f.player), false);
    }
    if (model !== -1) assert.equal(f.player.getInventory().getAmount(model), amount);
    if (key === "forgettable_tale") assert.equal(f.player.getInventory().getAmount(5747), 2);
    if (key === "contact") assert.equal(f.player.getInventory().getAmount(10586), 1);
    if (key === "current_affairs" || key === "prying_times") assert.equal(f.player.getInventory().getAmount(32085), 25);
    if (key === "ethically_acquired_antiquities") assert.equal(f.player.getInventory().getAmount(995), 5000);
    if (key === "daddys_home") assert.equal(f.player.getInventory().getAmount(995), 0);
    if (key === "lunar_diplomacy") assert.equal(f.player.getInventory().getAmount(9075), 50);
    if (key === "prince_ali_rescue") assert.equal(f.player.getInventory().getAmount(995), 700);
    if (title) assert.deepEqual(f.calls.filter(c => c.name === "sendString" && c.args[1] === ((153 << 16) | 4)).map(c => c.args[0]), [title]);
    const models = f.calls.filter(c => c.name === "sendItemOnInterfaces" && c.args[0] === ((153 << 16) | 5));
    const lines = f.calls.filter(c => c.name === "sendString" && (c.args[1] >>> 16) === 153 &&
      (c.args[1] & 65535) >= 9 && (c.args[1] & 65535) <= 15 && c.args[0]);
    assert.deepEqual({ jingles, positions, models: models.map(c => c.args.slice(1)), lines: lines.map(c => c.args[0]) },
      { jingles: [[cue, duration]], positions: [at], models: [[model, 400]], lines: rewards });
  });
}
