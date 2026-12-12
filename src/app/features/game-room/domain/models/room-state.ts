import { GamePhase } from './game-phase';
import { GameSettings } from './game-settings';
import { GeoPosition } from './geo-position';
import { Player } from './player';
import { PlayerRole } from './player-role';
import { SearchZone } from './search-zone';
import { HighlightedSeekerPath } from './highlighted-seeker-path';
import { LastTurnSummary } from './last-turn-summary';
import { HidingClue } from './hiding-clue';

export interface RoomState {
  roomCode: string;
  phase: GamePhase;
  settings: GameSettings;
  players: Player[];
  turnQueue: string[];
  currentTurnIndex: number;
  activeSearchZone: SearchZone | null;
  activeHidingClue: HidingClue | null;
  hidingSpot: GeoPosition | null;
  hiderId: string | null;
  winnerId: string | null;
  winnerRole: PlayerRole | null;
  highlightedSeekerPath: HighlightedSeekerPath | null;
  lastTurnSummary: LastTurnSummary | null;
  phaseEndsAt: number | null;
  updatedAt: number;
}
