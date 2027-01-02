import { GameState } from "../GameState";

export class GameStateChanged {
    constructor(private gameState: GameState = GameState.UNKNOWN) {}

    getGameState(): GameState {
        return this.gameState;
    }

    /** For an event a plugin makes itself. */
    setGameState(gameState: GameState): void {
        this.gameState = gameState;
    }
}
