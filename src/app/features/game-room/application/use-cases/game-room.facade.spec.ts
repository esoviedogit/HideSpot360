import { fakeAsync, flushMicrotasks, TestBed, tick } from '@angular/core/testing';
import { GameRoomFacade } from './game-room.facade';
import { REALTIME_ROOM_PORT } from './game-room.tokens';
import { Player } from '../../domain/models/player';
import { RealtimeRoomPort, RoomEvent } from '../../domain/ports/realtime-room.port';
import { HidingCluePort } from '../../domain/ports/hiding-clue.port';
import { HIDING_CLUE_PORT } from './hiding-clue.token';

const latitudeOffsetForMeters = (meters: number): number =>
  (meters / 6_371_000) * (180 / Math.PI);

describe('GameRoomFacade', () => {
  let facade: GameRoomFacade;
  let realtimePort: jasmine.SpyObj<RealtimeRoomPort>;
  let hidingCluePort: jasmine.SpyObj<HidingCluePort>;
  let publishRoomEvent: (event: RoomEvent) => void = () => {};

  beforeEach(() => {
    realtimePort = jasmine.createSpyObj<RealtimeRoomPort>('RealtimeRoomPort', [
      'joinRoom',
      'leaveRoom',
      'broadcastGameState',
      'broadcastPlayerMove',
      'broadcastCaptureAttempt',
      'updatePlayerPresence',
      'onRoomEvent'
    ]);
    hidingCluePort = jasmine.createSpyObj<HidingCluePort>('HidingCluePort', [
      'getHidingClue',
      'getTargetPosition'
    ]);
    realtimePort.joinRoom.and.callFake(async (_roomCode: string, player: Player) => ({
      players: [player]
    }));
    realtimePort.leaveRoom.and.resolveTo();
    realtimePort.broadcastGameState.and.resolveTo();
    realtimePort.broadcastCaptureAttempt.and.resolveTo();
    realtimePort.updatePlayerPresence.and.resolveTo();
    hidingCluePort.getHidingClue.and.callFake(async (position) => ({
      imageId: position.imageId ?? '',
      bearing: position.bearing ?? 0,
      imageUrl: 'https://images.example/hiding-clue.jpg',
      neighborhoodHint: 'Centro'
    }));
    hidingCluePort.getTargetPosition.and.resolveTo(null);
    realtimePort.onRoomEvent.and.callFake((handler) => {
      publishRoomEvent = handler;
      return () => {};
    });

    TestBed.configureTestingModule({
      providers: [
        { provide: REALTIME_ROOM_PORT, useValue: realtimePort },
        { provide: HIDING_CLUE_PORT, useValue: hidingCluePort }
      ]
    });
    facade = TestBed.inject(GameRoomFacade);
  });

  it('creates a room, assigns roles, and confirms the hider spot', async () => {
    await facade.createRoom('Host');
    const host = facade.localPlayer();
    expect(host).toBeTruthy();
    expect(facade.roomCode()).toMatch(/^[A-Z0-9]{6}$/);

    const guest: Player = {
      id: 'guest-player',
      nickname: 'Guest',
      avatarStyle: 'adventurer',
      avatarSeed: 'Guest',
      isHost: false,
      role: null,
      position: null,
      closestPosition: null,
      closestDistanceMeters: null,
      pathHistory: [],
      roundScore: 0,
      totalScore: 0
    };
    publishRoomEvent({ type: 'presence', players: [host!, guest] });

    spyOn(Math, 'random').and.returnValue(0);
    facade.startGame();

    expect(facade.phase()).toBe('HIDING');
    expect(facade.roomState()?.players.filter((player) => player.role === 'HIDER').length).toBe(1);
    expect(facade.localRole()).toBe('HIDER');

    facade.updateSeekerPosition({
      imageId: 'street-image',
      lat: 7.894,
      lng: -72.5077,
      bearing: 0
    });
    facade.confirmHidingSpot();

    expect(facade.roomState()?.hidingSpot).toEqual({
      imageId: 'street-image',
      lat: 7.894,
      lng: -72.5077,
      bearing: 0
    });
    expect(facade.roomState()?.activeSearchZone?.radiusMeters).toBe(500);
    expect(facade.roomState()?.activeSearchZone?.centerLat).toBeDefined();
    expect(facade.roomState()?.activeSearchZone?.centerLng).toBeDefined();
    expect(realtimePort.updatePlayerPresence).toHaveBeenCalled();
    expect(facade.phase()).toBe('SEEKING');
  });

  it('requires another connected player before the host can start', async () => {
    await facade.createRoom('Host');

    facade.startGame();

    expect(facade.phase()).toBe('LOBBY');
    expect(facade.error()).toContain('al menos dos jugadores');
  });

  it('stores the chosen avatar style and regenerated seed on the player', async () => {
    await facade.createRoom('Host', undefined, 'pixel-art', 'custom seed');

    expect(facade.localPlayer()?.avatarStyle).toBe('pixel-art');
    expect(facade.localPlayer()?.avatarSeed).toBe('custom seed');
  });

  it('requires a manual capture after a seeker reaches the hiding spot', async () => {
    await facade.createRoom('Host');
    const host = facade.localPlayer()!;
    const hider: Player = {
      id: 'hider-player',
      nickname: 'Hider',
      avatarStyle: 'adventurer',
      avatarSeed: 'Hider',
      isHost: false,
      role: 'HIDER',
      position: null,
      closestPosition: null,
      closestDistanceMeters: null,
      pathHistory: [],
      roundScore: 0,
      totalScore: 0
    };
    const hidingSpot = { lat: 7.8939, lng: -72.5078 };
    const activeSearchZone = {
      centerLat: 7.894,
      centerLng: -72.5078,
      radiusMeters: 500
    };
    publishRoomEvent({
      type: 'presence',
      players: [{ ...host, role: 'SEEKER' }, hider]
    });

    const state = facade.roomState()!;
    publishRoomEvent({
      type: 'game-state',
      state: {
        ...state,
        phase: 'SEEKING',
        turnQueue: [host.id, hider.id],
        currentTurnIndex: 1,
        activeSearchZone,
        players: [{ ...host, role: 'SEEKER' }, hider],
        hidingSpot,
        hiderId: hider.id,
        phaseEndsAt: Date.now() + 30_000
      }
    });
    expect(facade.activeSeekerSearchZone()).toEqual(activeSearchZone);

    const seekerPosition = {
      imageId: 'nearby-image',
      lat: hidingSpot.lat + latitudeOffsetForMeters(99),
      lng: hidingSpot.lng,
      bearing: 0
    };
    facade.updateSeekerPosition(seekerPosition);

    expect(facade.phase()).toBe('SEEKING');
    expect(facade.localRole()).toBe('SEEKER');
    expect(facade.proximity()).not.toBe('AVISTADO');
    expect(facade.spottedHiderPosition()).toBeNull();
    expect(facade.canAttemptCapture()).toBeFalse();
    expect(facade.roomState()?.winnerRole).toBeNull();
    expect(facade.roomState()?.currentTurnIndex).toBe(1);
    expect(
      facade.roomState()?.players.find((player) => player.id === host.id)?.position
    ).toEqual(seekerPosition);
    expect(
      facade.roomState()?.players.find((player) => player.id === host.id)?.closestDistanceMeters
    ).toBeLessThan(100);
    expect(
      facade.roomState()?.players.find((player) => player.id === host.id)?.pathHistory
    ).toEqual([{ lat: seekerPosition.lat, lng: seekerPosition.lng }]);
    expect(realtimePort.broadcastPlayerMove).toHaveBeenCalled();

    void facade.confirmSeekerLocation(seekerPosition);
    expect(facade.seekerHasConfirmedLocation()).toBeTrue();
    expect(facade.proximity()).toBe('AVISTADO');
    expect(facade.spottedHiderPosition()).toEqual(hidingSpot);
    expect(facade.canAttemptCapture()).toBeTrue();

    facade.attemptCaptureHider();
    expect(realtimePort.broadcastCaptureAttempt).toHaveBeenCalledWith(
      host.id,
      seekerPosition
    );

    facade.updateSeekerPosition({
      ...seekerPosition,
      lat: hidingSpot.lat + latitudeOffsetForMeters(100.5)
    });
    expect(
      facade.roomState()?.players.find((player) => player.id === host.id)?.pathHistory.length
    ).toBe(1);

    facade.updateSeekerPosition({
      ...seekerPosition,
      lat: hidingSpot.lat + 0.001
    });
    expect(facade.spottedHiderPosition()).toBeNull();
    expect(facade.canAttemptCapture()).toBeFalse();
    expect(
      facade.roomState()?.players.find((player) => player.id === host.id)?.pathHistory.length
    ).toBe(2);
  });

  it('loads the visual and neighborhood clues after entering seeking', async () => {
    await facade.createRoom('Host');
    const host = facade.localPlayer()!;
    const guest: Player = {
      id: 'guest-player',
      nickname: 'Guest',
      avatarStyle: 'adventurer',
      avatarSeed: 'Guest',
      isHost: false,
      role: null,
      position: null,
      closestPosition: null,
      closestDistanceMeters: null,
      pathHistory: [],
      roundScore: 0,
      totalScore: 0
    };
    publishRoomEvent({ type: 'presence', players: [host, guest] });
    facade.startGame();
    const hidingPosition = {
      imageId: 'confirmed-mapillary-image',
      lat: 7.8939,
      lng: -72.5078,
      bearing: 127
    };
    facade.updateSeekerPosition(hidingPosition);
    facade.confirmHidingSpot();

    expect(facade.phase()).toBe('SEEKING');
    expect(facade.roomState()?.activeHidingClue).toEqual({
      imageId: hidingPosition.imageId,
      bearing: hidingPosition.bearing,
      imageUrl: null,
      neighborhoodHint: null
    });
    expect(realtimePort.broadcastGameState).toHaveBeenCalledWith(
      jasmine.objectContaining({
        phase: 'SEEKING',
        activeHidingClue: jasmine.objectContaining({
          imageId: hidingPosition.imageId,
          bearing: hidingPosition.bearing,
          imageUrl: null,
          neighborhoodHint: null
        })
      })
    );
    await Promise.resolve();

    expect(hidingCluePort.getHidingClue).toHaveBeenCalledWith(hidingPosition);
    expect(facade.roomState()?.activeHidingClue).toEqual({
      imageId: hidingPosition.imageId,
      bearing: hidingPosition.bearing,
      imageUrl: 'https://images.example/hiding-clue.jpg',
      neighborhoodHint: 'Centro'
    });
    expect(realtimePort.broadcastGameState).toHaveBeenCalledWith(
      jasmine.objectContaining({
        phase: 'SEEKING',
        activeHidingClue: jasmine.objectContaining({
          imageId: hidingPosition.imageId,
          bearing: hidingPosition.bearing,
          imageUrl: 'https://images.example/hiding-clue.jpg',
          neighborhoodHint: 'Centro'
        })
      })
    );
  });

  it('awards the exact-corner bonus when the captured seeker is on the hider image', async () => {
    await facade.createRoom('Hider');
    const hider = facade.localPlayer()!;
    const seeker: Player = {
      id: 'seeker-player',
      nickname: 'Seeker',
      avatarStyle: 'adventurer',
      avatarSeed: 'Seeker',
      isHost: false,
      role: null,
      position: null,
      closestPosition: null,
      closestDistanceMeters: null,
      pathHistory: [],
      roundScore: 0,
      totalScore: 0
    };
    publishRoomEvent({ type: 'presence', players: [hider, seeker] });
    facade.startGame();
    const hidingPosition = {
      imageId: 'same-corner-image',
      lat: 7.8939,
      lng: -72.5078,
      bearing: 75
    };
    facade.updateSeekerPosition(hidingPosition);
    facade.confirmHidingSpot();
    publishRoomEvent({
      type: 'capture-attempt',
      playerId: seeker.id,
      position: { ...hidingPosition, bearing: 120 }
    });

    const summary = facade.roomState()?.lastTurnSummary;
    expect(summary?.exactCornerBonus).toBeTrue();
    expect(summary?.pointsEarned).toBeGreaterThanOrEqual(1300);
    expect(facade.captureCelebration()?.exactCornerBonus).toBeTrue();
    expect(facade.captureCelebration()?.pointsEarned).toBe(summary?.pointsEarned);
  });

  it('shows a capture celebration for 1500ms without delaying the next turn', fakeAsync(() => {
    facade.createRoom('Hider');
    flushMicrotasks();
    const hiderPosition = {
      imageId: 'capture-celebration-image',
      lat: 7.8939,
      lng: -72.5078,
      bearing: 0
    };
    const seeker: Player = {
      id: 'seeker-player',
      nickname: 'Seeker',
      avatarStyle: 'adventurer',
      avatarSeed: 'Seeker',
      isHost: false,
      role: null,
      position: null,
      closestPosition: null,
      closestDistanceMeters: null,
      pathHistory: [],
      roundScore: 0,
      totalScore: 0
    };
    publishRoomEvent({ type: 'presence', players: [facade.localPlayer()!, seeker] });
    facade.startGame();
    facade.updateSeekerPosition(hiderPosition);
    facade.confirmHidingSpot();

    publishRoomEvent({
      type: 'capture-attempt',
      playerId: seeker.id,
      position: hiderPosition
    });

    expect(facade.phase()).toBe('HIDING');
    expect(facade.roomState()?.currentTurnIndex).toBe(1);
    expect(facade.captureCelebration()).toEqual(
      jasmine.objectContaining({
        winnerNickname: seeker.nickname,
        hiderNickname: 'Hider',
        pointsEarned: jasmine.any(Number),
        isLocalWinner: false
      })
    );
    expect(facade.captureCelebration()?.winnerAvatarUrl).toContain('adventurer');

    tick(1499);
    expect(facade.captureCelebration()).not.toBeNull();
    tick(1);
    expect(facade.captureCelebration()).toBeNull();

    facade.leaveRoom();
    flushMicrotasks();
  }));

  it('allows only the first in-range seeker capture attempt to win', async () => {
    await facade.createRoom('Host');
    const host = facade.localPlayer()!;
    const firstSeeker: Player = {
      id: 'first-seeker',
      nickname: 'First',
      avatarStyle: 'adventurer',
      avatarSeed: 'First',
      isHost: false,
      role: null,
      position: null,
      closestPosition: null,
      closestDistanceMeters: null,
      pathHistory: [],
      roundScore: 0,
      totalScore: 0
    };
    const secondSeeker: Player = {
      ...firstSeeker,
      id: 'second-seeker',
      nickname: 'Second',
      avatarSeed: 'Second'
    };
    publishRoomEvent({ type: 'presence', players: [host, firstSeeker, secondSeeker] });
    facade.startGame();
    facade.updateSeekerPosition({
      imageId: 'hider-position',
      lat: 7.8939,
      lng: -72.5078,
      bearing: 0
    });
    facade.confirmHidingSpot();

    const hidingSpot = facade.roomState()!.hidingSpot!;
    const winnerRoute = [
      { lat: hidingSpot.lat + 0.0003, lng: hidingSpot.lng },
      { lat: hidingSpot.lat + 0.0002, lng: hidingSpot.lng }
    ];
    for (const position of winnerRoute) {
      publishRoomEvent({
        type: 'player-move',
        move: {
          playerId: firstSeeker.id,
          position,
          closestPosition: null,
          closestDistanceMeters: null
        }
      });
    }

    const outsidePosition = { lat: hidingSpot.lat + 0.001, lng: hidingSpot.lng };
    publishRoomEvent({
      type: 'capture-attempt',
      playerId: secondSeeker.id,
      position: outsidePosition
    });
    expect(facade.phase()).toBe('SEEKING');

    const firstPosition = {
      lat: hidingSpot.lat + latitudeOffsetForMeters(99.5),
      lng: hidingSpot.lng
    };
    publishRoomEvent({
      type: 'capture-attempt',
      playerId: firstSeeker.id,
      position: firstPosition
    });
    await Promise.resolve();
    expect(facade.phase()).toBe('HIDING');
    expect(facade.roomState()?.currentTurnIndex).toBe(1);
    expect(facade.roomState()?.lastTurnSummary?.turnWinner?.id).toBe(firstSeeker.id);
    expect(facade.roomState()?.lastTurnSummary?.highlightedSeekerPath).toEqual(
      jasmine.objectContaining({
        playerId: firstSeeker.id,
        nickname: firstSeeker.nickname,
        reason: 'CAPTURE',
        points: [
          ...winnerRoute.map(({ lat, lng }) => ({ lat, lng })),
          firstPosition
        ]
      })
    );
    expect(realtimePort.broadcastGameState).toHaveBeenCalledWith(
      jasmine.objectContaining({
        phase: 'HIDING',
        lastTurnSummary: jasmine.objectContaining({
          turnWinner: jasmine.objectContaining({
            id: firstSeeker.id,
            nickname: firstSeeker.nickname
          }),
          highlightedSeekerPath: jasmine.objectContaining({
            playerId: firstSeeker.id,
            nickname: firstSeeker.nickname,
            avatarStyle: firstSeeker.avatarStyle,
            avatarSeed: firstSeeker.avatarSeed
          })
        })
      })
    );

    publishRoomEvent({
      type: 'capture-attempt',
      playerId: secondSeeker.id,
      position: { lat: hidingSpot.lat + 0.00001, lng: hidingSpot.lng }
    });
    expect(facade.roomState()?.lastTurnSummary?.turnWinner?.id).toBe(firstSeeker.id);
  });

  it('highlights the closest seeker path when the hiding time expires', async () => {
    await facade.createRoom('Host');
    const host = facade.localPlayer()!;
    const seekerOne: Player = {
      id: 'seeker-one',
      nickname: 'One',
      avatarStyle: 'adventurer',
      avatarSeed: 'One',
      isHost: false,
      role: null,
      position: null,
      closestPosition: null,
      closestDistanceMeters: null,
      pathHistory: [],
      roundScore: 0,
      totalScore: 0
    };
    const seekerTwo: Player = {
      ...seekerOne,
      id: 'seeker-two',
      nickname: 'Two',
      avatarSeed: 'Two'
    };
    publishRoomEvent({ type: 'presence', players: [host, seekerOne, seekerTwo] });
    facade.startGame();
    facade.updateSeekerPosition({
      imageId: 'hiding-point',
      lat: 7.8939,
      lng: -72.5078,
      bearing: 0
    });
    facade.confirmHidingSpot();
    const hidingSpot = facade.roomState()!.hidingSpot!;
    const sendMove = (playerId: string, offset: number): void => {
      publishRoomEvent({
        type: 'player-move',
        move: {
          playerId,
          position: { lat: hidingSpot.lat + offset, lng: hidingSpot.lng },
          closestPosition: null,
          closestDistanceMeters: null
        }
      });
    };

    sendMove(seekerOne.id, 0.001);
    sendMove(seekerOne.id, 0.0009);
    sendMove(seekerTwo.id, 0.0003);
    sendMove(seekerTwo.id, 0.0002);

    publishRoomEvent({
      type: 'game-state',
      state: {
        ...facade.roomState()!,
        phaseEndsAt: Date.now() - 1
      }
    });

    const highlightedPath = facade.roomState()?.lastTurnSummary?.highlightedSeekerPath;
    expect(facade.phase()).toBe('HIDING');
    expect(facade.roomState()?.lastTurnSummary?.hiderPosition).toEqual(hidingSpot);
    expect(highlightedPath?.playerId).toBe(seekerTwo.id);
    expect(highlightedPath?.nickname).toBe(seekerTwo.nickname);
    expect(highlightedPath?.reason).toBe('CLOSEST_APPROACH');
    expect(highlightedPath?.points.length).toBe(2);
    expect(highlightedPath?.closestDistanceMeters).toBeLessThan(30);
  });

  it('lets the host reset accumulated scores only in the lobby', async () => {
    await facade.createRoom('Host');
    const host = facade.localPlayer()!;
    const guest: Player = {
      id: 'guest-player',
      nickname: 'Guest',
      avatarStyle: 'adventurer',
      avatarSeed: 'Guest',
      isHost: false,
      role: null,
      position: null,
      closestPosition: null,
      closestDistanceMeters: null,
      pathHistory: [],
      roundScore: 125,
      totalScore: 900
    };
    publishRoomEvent({ type: 'presence', players: [host, guest] });

    facade.resetScores();

    expect(facade.roomState()?.players.every(
      (player) => player.roundScore === 0 && player.totalScore === 0
    )).toBeTrue();
    expect(realtimePort.broadcastGameState).toHaveBeenCalled();
  });

  it('automatically confirms the hider location when the hiding timer expires', async () => {
    await facade.createRoom('Host');
    const host = facade.localPlayer()!;
    const guest: Player = {
      id: 'guest-player',
      nickname: 'Guest',
      avatarStyle: 'adventurer',
      avatarSeed: 'Guest',
      isHost: false,
      role: null,
      position: null,
      closestPosition: null,
      closestDistanceMeters: null,
      pathHistory: [],
      roundScore: 0,
      totalScore: 0
    };
    publishRoomEvent({ type: 'presence', players: [host, guest] });
    facade.startGame();
    const exactPosition = {
      imageId: 'auto-confirm-image',
      lat: 7.8939,
      lng: -72.5078,
      bearing: 45
    };
    facade.updateSeekerPosition(exactPosition);

    publishRoomEvent({
      type: 'game-state',
      state: {
        ...facade.roomState()!,
        phaseEndsAt: Date.now() - 1
      }
    });

    expect(facade.phase()).toBe('SEEKING');
    expect(facade.roomState()?.hidingSpot).toEqual(exactPosition);
  });

  it('immediately rotates to the next hider and keeps the previous turn summary', async () => {
    await facade.createRoom('Host');
    const host = facade.localPlayer()!;
    const guest: Player = {
      id: 'guest-player',
      nickname: 'Guest',
      avatarStyle: 'adventurer',
      avatarSeed: 'Guest',
      isHost: false,
      role: null,
      position: null,
      closestPosition: null,
      closestDistanceMeters: null,
      pathHistory: [],
      roundScore: 0,
      totalScore: 0
    };
    publishRoomEvent({ type: 'presence', players: [host, guest] });
    facade.startGame();
    expect(facade.roomState()?.turnQueue).toEqual([host.id, guest.id]);
    expect(facade.localRole()).toBe('HIDER');

    facade.updateSeekerPosition({
      imageId: 'first-turn-image',
      lat: 7.8939,
      lng: -72.5078,
      bearing: 0
    });
    facade.confirmHidingSpot();
    publishRoomEvent({
      type: 'game-state',
      state: {
        ...facade.roomState()!,
        phaseEndsAt: Date.now() - 1
      }
    });
    expect(facade.phase()).toBe('HIDING');
    expect(facade.roomState()?.lastTurnSummary?.previousHider?.id).toBe(host.id);
    expect(facade.roomState()?.lastTurnSummary?.hiderPosition).toEqual({
      imageId: 'first-turn-image',
      lat: 7.8939,
      lng: -72.5078,
      bearing: 0
    });
    expect(facade.roomState()?.players.find((player) => player.id === host.id)?.totalScore)
      .toBeGreaterThan(0);

    expect(facade.roomState()?.currentTurnIndex).toBe(1);
    expect(facade.localRole()).toBe('SEEKER');
    expect(facade.roomState()?.players.find((player) => player.id === guest.id)?.role)
      .toBe('HIDER');
    expect(facade.roomState()?.players.find((player) => player.id === host.id)?.totalScore)
      .toBeGreaterThan(0);

    const secondTurn = facade.roomState()!;
    publishRoomEvent({
      type: 'game-state',
      state: {
        ...secondTurn,
        phase: 'SEEKING',
        hiderId: guest.id,
        hidingSpot: { lat: 7.894, lng: -72.5078 },
        phaseEndsAt: Date.now() - 1
      }
    });

    expect(facade.phase()).toBe('TURN_SUMMARY');
    expect(facade.roomState()?.currentTurnIndex).toBe(1);
    expect(facade.roomState()?.turnQueue).toEqual([host.id, guest.id]);
    expect(facade.roomState()?.lastTurnSummary?.previousHider?.id).toBe(guest.id);
    facade.startNextTurn();
    expect(facade.phase()).toBe('FINISHED');
    expect(
      facade.roomState()?.players.find((player) => player.id === host.id)?.totalScore
    ).toBeGreaterThan(0);
    expect(
      facade.roomState()?.players.find((player) => player.id === guest.id)?.totalScore
    ).toBeGreaterThan(0);
  });

  it('starts the next hider immediately and finishes five seconds after the final summary', fakeAsync(() => {
    facade.createRoom('Host');
    flushMicrotasks();
    const host = facade.localPlayer()!;
    const guest: Player = {
      id: 'guest-player',
      nickname: 'Guest',
      avatarStyle: 'adventurer',
      avatarSeed: 'Guest',
      isHost: false,
      role: null,
      position: null,
      closestPosition: null,
      closestDistanceMeters: null,
      pathHistory: [],
      roundScore: 0,
      totalScore: 0
    };
    publishRoomEvent({ type: 'presence', players: [host, guest] });
    facade.startGame();
    facade.updateSeekerPosition({
      imageId: 'summary-hiding-image',
      lat: 7.8939,
      lng: -72.5078,
      bearing: 0
    });
    facade.confirmHidingSpot();

    publishRoomEvent({
      type: 'game-state',
      state: {
        ...facade.roomState()!,
        phaseEndsAt: Date.now() - 1
      }
    });
    expect(facade.phase()).toBe('HIDING');
    expect(facade.roomState()?.currentTurnIndex).toBe(1);
    expect(facade.roomState()?.hiderId).toBe(guest.id);
    expect(facade.roomState()?.lastTurnSummary?.previousHider?.id).toBe(host.id);

    const secondTurn = facade.roomState()!;
    publishRoomEvent({
      type: 'game-state',
      state: {
        ...secondTurn,
        phase: 'SEEKING',
        hidingSpot: { lat: 7.894, lng: -72.5078 },
        phaseEndsAt: Date.now() - 1
      }
    });
    expect(facade.phase()).toBe('TURN_SUMMARY');
    expect(facade.secondsRemaining()).toBe(5);
    tick(5000);
    expect(facade.phase()).toBe('FINISHED');
    facade.leaveRoom();
    flushMicrotasks();
  }));

  it('lets the hider calculate seeker distance without broadcasting the hiding coordinate', async () => {
    await facade.createRoom('Host');
    const host = facade.localPlayer()!;
    const guest: Player = {
      id: 'guest-player',
      nickname: 'Guest',
      avatarStyle: 'adventurer',
      avatarSeed: 'Guest',
      isHost: false,
      role: null,
      position: null,
      closestPosition: null,
      closestDistanceMeters: null,
      pathHistory: [],
      roundScore: 0,
      totalScore: 0
    };
    publishRoomEvent({ type: 'presence', players: [host, guest] });
    spyOn(Math, 'random').and.returnValue(0);
    facade.startGame();
    facade.updateSeekerPosition({
      imageId: 'hiding-image',
      lat: 7.8939,
      lng: -72.5078,
      bearing: 0
    });
    facade.confirmHidingSpot();

    publishRoomEvent({
      type: 'player-move',
      move: {
        playerId: guest.id,
        position: { imageId: 'seeker-image', lat: 7.894, lng: -72.5078, bearing: 0 },
        closestPosition: null,
        closestDistanceMeters: null
      }
    });

    expect(realtimePort.broadcastPlayerMove).toHaveBeenCalledWith(
      jasmine.objectContaining({
        playerId: guest.id,
        authoritative: true,
        proximity: 'AVISTADO',
        spottedHiderPosition: jasmine.objectContaining({
          lat: 7.8939,
          lng: -72.5078
        })
      })
    );
    expect(facade.roomState()?.hidingSpot).toEqual({
      imageId: 'hiding-image',
      lat: 7.8939,
      lng: -72.5078,
      bearing: 0
    });
  });
});
