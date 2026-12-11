import { GamePhase } from './game-phase';
import { GameSettings } from './game-settings';
import { GeoPosition } from './geo-position';
import { Player } from './player';
import { PlayerRole } from './player-role';
import { SearchZone } from './search-zone';

export interface RoomState {
  roomCode: string;
  phase: GamePhase;
  settings: GameSettings;
  players: Player[];
  turnQueue: string[];
  currentTurnIndex: number;
  activeSearchZone: SearchZone | null;
  hidingSpot: GeoPosition | null;
  hiderId: string | null;
  winnerId: string | null;
  winnerRole: PlayerRole | null;
  phaseEndsAt: number | null;
  updatedAt: number;
}
