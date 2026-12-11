import { DEFAULT_GAME_SETTINGS } from '../../domain/models/game-settings';
import { RoomState } from '../../domain/models/room-state';
import { sanitizeRoomStateForBroadcast } from './supabase-realtime.adapter';

describe('sanitizeRoomStateForBroadcast', () => {
  const hiddenPosition = {
    imageId: 'secret-image',
    lat: 7.8939,
    lng: -72.5078,
    bearing: 0
  };
  const state: RoomState = {
    roomCode: 'ABC234',
    phase: 'SEEKING',
    settings: DEFAULT_GAME_SETTINGS,
    players: [
      {
        id: 'hider',
        nickname: 'Hidden',
        avatarStyle: 'pixel-art',
        avatarSeed: 'Hidden',
        isHost: false,
        role: 'HIDER',
        position: hiddenPosition,
        closestPosition: hiddenPosition,
        closestDistanceMeters: 0
      },
      {
        id: 'seeker',
        nickname: 'Searching',
        avatarStyle: 'bottts',
        avatarSeed: 'Searching',
        isHost: true,
        role: 'SEEKER',
        position: null,
        closestPosition: null,
        closestDistanceMeters: null
      }
    ],
    hidingSpot: hiddenPosition,
    hiderId: 'hider',
    winnerId: null,
    winnerRole: null,
    phaseEndsAt: Date.now() + 60_000,
    updatedAt: Date.now()
  };

  it('removes exact hider coordinates from active game broadcasts', () => {
    const sharedState = sanitizeRoomStateForBroadcast(state);

    expect(sharedState.hidingSpot).toBeNull();
    expect(sharedState.players[0].position).toBeNull();
    expect(sharedState.players[0].closestPosition).toBeNull();
    expect(sharedState.players[0].closestDistanceMeters).toBeNull();
  });

  it('reveals the exact spot only when the game is finished', () => {
    const finalState = {
      ...state,
      phase: 'FINISHED' as const,
      winnerId: 'hider',
      winnerRole: 'HIDER' as const
    };

    expect(sanitizeRoomStateForBroadcast(finalState).hidingSpot).toEqual(hiddenPosition);
  });
});
