import { Player } from '../models/player';
import { RoomState } from '../models/room-state';
import { GeoPosition } from '../models/geo-position';

export interface RoomSnapshot {
  players: Player[];
  gameState?: RoomState;
}

export interface PlayerMove {
  playerId: string;
  position: GeoPosition;
  closestPosition: GeoPosition | null;
  closestDistanceMeters: number | null;
  distanceMeters?: number | null;
  proximity?: 'CONGELADO' | 'FRIO' | 'TIBIO' | 'CALIENTE' | 'AVISTADO' | null;
  spottedHiderPosition?: GeoPosition | null;
  authoritative?: boolean;
}

export type RoomEvent =
  | { type: 'presence'; players: Player[] }
  | { type: 'game-state'; state: RoomState }
  | { type: 'player-move'; move: PlayerMove }
  | { type: 'capture-attempt'; playerId: string; position: GeoPosition }
  | { type: 'error'; error: Error };

export interface RealtimeRoomPort {
  joinRoom(roomCode: string, player: Player): Promise<RoomSnapshot>;
  leaveRoom(): Promise<void>;
  broadcastGameState(state: RoomState): Promise<void>;
  broadcastPlayerMove(move: PlayerMove): void;
  broadcastCaptureAttempt(playerId: string, position: GeoPosition): Promise<void>;
  updatePlayerPresence(player: Player): Promise<void>;
  onRoomEvent(handler: (event: RoomEvent) => void): () => void;
}
