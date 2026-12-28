// The roll changes of a real hit (PendingHit.changeRolls and multiplyRolls) for a stand-in hit made
// of stand-in splats: nothing cut its rolls to the target's health, so each change is the damage's.
/** Adds changeRolls and multiplyRolls to `hit`, which has getHits() of { getDamage, setDamage }. */
function withRolls(hit) {
  hit.changeRolls = (change) => {
    for (const part of hit.getHits()) part.setDamage(Math.floor(change(part.getDamage())));
    hit.updateTotalDamage?.();
  };
  hit.multiplyRolls = (factor) => hit.changeRolls((rolled) => rolled * factor);
  return hit;
}

module.exports = { withRolls };
