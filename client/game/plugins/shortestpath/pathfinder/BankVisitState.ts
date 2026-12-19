/**
 * Whether a path has visited a bank yet — the traversal-state dimension the
 * search tracks alongside position. `CARRIED` is the initial state (only
 * carried items are usable); `BANKED` is the state after visiting a bank
 * (banked items have joined the usable item pool).
 */
export enum BankVisitState {
    CARRIED = 0,
    BANKED = 1,
}
