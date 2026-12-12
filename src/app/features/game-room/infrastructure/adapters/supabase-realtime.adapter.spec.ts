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
    turnQueue: ['hider', 'seeker'],
    currentTurnIndex: 0,
    activeSearchZone: {
      centerLat: 7.894,
      centerLng: -72.5077,
      radiusMeters: 500
    },
    activeHidingClue: null,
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
        closestDistanceMeters: 0,
        pathHistory: [],
        roundScore: 0,
        totalScore: 0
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
        closestDistanceMeters: null,
        pathHistory: [],
        roundScore: 0,
        totalScore: 0
      }
    ],
    hidingSpot: hiddenPosition,
    hiderId: 'hider',
    winnerId: null,
    winnerRole: null,
    highlightedSeekerPath: null,
    lastTurnSummary: null,
    phaseEndsAt: Date.now() + 60_000,
    updatedAt: Date.now()
  };

  it('removes exact hider coordinates from active game broadcasts', () => {
    const sharedState = sanitizeRoomStateForBroadcast(state);

    expect(sharedState.hidingSpot).toBeNull();
    expect(sharedState.players[0].position).toBeNull();
    expect(sharedState.players[0].closestPosition).toBeNull();
    expect(sharedState.players[0].closestDistanceMeters).toBeNull();
    expect(sharedState.activeSearchZone).toEqual(state.activeSearchZone);
  });

  it('broadcasts only the non-coordinate clue fields during seeking', () => {
    const clueWithUnexpectedCoordinates = {
      imageId: 'secret-image',
      bearing: 128,
      imageUrl: 'https://images.example/secret.jpg',
      neighborhoodHint: 'La Candelaria',
      lat: hiddenPosition.lat,
      lng: hiddenPosition.lng
    };
    const stateWithClue = {
      ...state,
      activeHidingClue: clueWithUnexpectedCoordinates
    };

    const sharedState = sanitizeRoomStateForBroadcast(stateWithClue);

    expect(sharedState.activeHidingClue).toEqual({
      imageId: 'secret-image',
      bearing: 128,
      imageUrl: 'https://images.example/secret.jpg',
      neighborhoodHint: 'La Candelaria'
    });
    expect('lat' in sharedState.activeHidingClue!).toBeFalse();
    expect('lng' in sharedState.activeHidingClue!).toBeFalse();
  });

  it('does not broadcast a hiding clue before seekers begin searching', () => {
    const stateWithClue = {
      ...state,
      phase: 'HIDING' as const,
      activeHidingClue: {
        imageId: 'secret-image',
        bearing: 128,
        imageUrl: 'https://images.example/secret.jpg',
        neighborhoodHint: 'La Candelaria'
      }
    };

    expect(sanitizeRoomStateForBroadcast(stateWithClue).activeHidingClue).toBeNull();
  });

  it('reveals the exact spot when the game is finished', () => {
    const finalState = {
      ...state,
      phase: 'FINISHED' as const,
      winnerId: 'hider',
      winnerRole: 'HIDER' as const
    };

    expect(sanitizeRoomStateForBroadcast(finalState).hidingSpot).toEqual(hiddenPosition);
  });

  it('reveals the hider location for a turn summary before the next turn', () => {
    const highlightedSeekerPath = {
      playerId: 'seeker',
      nickname: 'Searching',
      avatarStyle: 'bottts' as const,
      avatarSeed: 'Searching',
      points: [{ lat: 7.894, lng: -72.5077 }, { lat: 7.8941, lng: -72.5076 }],
      closestDistanceMeters: 12,
      reason: 'CAPTURE' as const
    };
    const summaryState = {
      ...state,
      phase: 'TURN_SUMMARY' as const,
      highlightedSeekerPath
    };

    const sharedState = sanitizeRoomStateForBroadcast(summaryState);
    expect(sharedState.hidingSpot).toEqual(hiddenPosition);
    expect(sharedState.players[0].position).toEqual(hiddenPosition);
    expect(sharedState.highlightedSeekerPath).toEqual(highlightedSeekerPath);
  });
});
