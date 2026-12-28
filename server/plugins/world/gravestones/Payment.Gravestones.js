"use strict";

/**
 * How live splits a death fee in coins, for graves, Death's Office and the item retrieval services (docs/gravestones.md,
 * "Paying"). Pure sums and lines: the callers move the coins.
 */
const COINS = 995;

const text = (amount) => Math.trunc(amount).toLocaleString("en-US");
/** "1,000 x Coins" at a grave and a service, "1,000 coins" at Death's Office. */
const coins = (amount, office) => (office ? `${text(amount)} coins` : `${text(amount)} x Coins`);

/**
 * What Death's Coffer, the coins carried, the bank and the coins among the held items (`stored`) each pay, or null when
 * they can't. The Coffer and then the coins carried pay what they can. Then the stored coins pay the rest if they cover
 * it, else the bank does. At Death's Office the bank comes first, and the stored coins pay what it can't.
 */
function split(fee, funds, office = false) {
  const coffer = Math.min(funds.coffer, fee);
  const inventory = Math.min(funds.inventory, fee - coffer);
  const due = fee - coffer - inventory;
  let bank = Math.min(funds.bank, due);
  if (!office) bank = funds.stored >= due ? 0 : due;
  return bank <= funds.bank && due - bank <= funds.stored ? { coffer, inventory, bank, stored: due - bank } : null;
}

const storedCoins = (entries) => entries.reduce((sum, entry) => sum + (entry?.id === COINS ? entry.amount : 0), 0);

/** Takes `amount` coins out of these { id, amount } entries; a stack used up leaves null. */
function takeStored(entries, amount) {
  let due = amount;
  return entries.map((entry) => {
    if (entry?.id !== COINS || due <= 0) return entry;
    const taken = Math.min(entry.amount, due);
    due -= taken;
    entry.amount -= taken;
    return entry.amount > 0 ? entry : null;
  });
}

const bankLine = (amount, office = false) => `Payment has been taken from your bank: ${coins(amount, office)}`;

/** The line once anything but the bank paid any of it: the whole fee, and what the Coffer has left if it paid. */
function chargeLine(fee, parts, cofferLeft, office = false) {
  if (parts.bank >= fee) return null;
  const line = `Death charges you ${coins(fee, office)}.`;
  if (!(parts.coffer > 0)) return line;
  return `${line} You have ${cofferLeft > 0 ? `${coins(cofferLeft, office)} left` : "nothing left"} in Death's Coffer.`;
}

module.exports = { split, storedCoins, takeStored, bankLine, chargeLine };
