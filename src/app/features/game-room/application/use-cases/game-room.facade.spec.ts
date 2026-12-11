import { fakeAsync, flushMicrotasks, TestBed, tick } from '@angular/core/testing';
import { GameRoomFacade } from './game-room.facade';
import { REALTIME_ROOM_PORT } from './game-room.tokens';
import { Player } from '../../domain/models/player';
import { RealtimeRoomPort, RoomEvent } from '../../domain/ports/realtime-room.port';

describe('GameRoomFacade', () => {
  let facade: GameRoomFacade;
  let realtimePort: jasmine.SpyObj<RealtimeRoomPort>;
  let publishRoomEvent: (event: RoomEvent) => void = () => {};

  beforeEach(() => {
    realtimePort = jasmine.createSpyObj<RealtimeRoomPort>('RealtimeRoomPort', [
      'joinRoom',
      'leaveRoom',
      'broadcastGameState',
      'broadcastPlayerMove',
      'updatePlayerPresence',
      'onRoomEvent'
    ]);
    realtimePort.joinRoom.and.callFake(async (_roomCode: string, player: Player) => ({
      players: [player]
    }));
    realtimePort.leaveRoom.and.resolveTo();
    realtimePort.broadcastGameState.and.resolveTo();
    realtimePort.updatePlayerPresence.and.resolveTo();
    realtimePort.onRoomEvent.and.callFake((handler) => {
      publishRoomEvent = handler;
      return () => {};
    });

    TestBed.configureTestingModule({
      providers: [{ provide: REALTIME_ROOM_PORT, useValue: realtimePort }]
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

  it('scores a turn when a seeker reaches the hiding spot', async () => {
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
      lat: hidingSpot.lat + 0.00001,
      lng: hidingSpot.lng,
      bearing: 0
    };
    facade.updateSeekerPosition(seekerPosition);

    expect(facade.phase()).toBe('TURN_SUMMARY');
    expect(facade.localRole()).toBe('SEEKER');
    expect(facade.proximity()).toBe('ENCONTRADO');
    expect(facade.roomState()?.winnerRole).toBe('SEEKER');
    expect(facade.roomState()?.currentTurnIndex).toBe(1);
    expect(
      facade.roomState()?.players.find((player) => player.id === host.id)?.position
    ).toEqual(seekerPosition);
    expect(
      facade.roomState()?.players.find((player) => player.id === host.id)?.closestDistanceMeters
    ).toBeLessThan(2);
    expect(
      facade.roomState()?.players.find((player) => player.id === host.id)?.roundScore
    ).toBeGreaterThan(1000);
    expect(realtimePort.broadcastPlayerMove).toHaveBeenCalled();

    facade.startNextTurn();
    expect(facade.phase()).toBe('FINISHED');
    const winnerTotalScore = facade.roomState()?.players.find(
      (player) => player.id === host.id
    )?.totalScore;
    facade.resetToLobby();
    expect(facade.phase()).toBe('LOBBY');
    expect(
      facade.roomState()?.players.find((player) => player.id === host.id)?.totalScore
    ).toBe(winnerTotalScore);

    facade.startGame();
    expect(
      facade.roomState()?.players.find((player) => player.id === host.id)?.roundScore
    ).toBe(0);
    expect(
      facade.roomState()?.players.find((player) => player.id === host.id)?.totalScore
    ).toBe(winnerTotalScore);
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

  it('rotates through every queued hider before finishing the round', async () => {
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
    expect(facade.phase()).toBe('TURN_SUMMARY');
    expect(facade.roomState()?.players.find((player) => player.id === host.id)?.totalScore)
      .toBeGreaterThan(0);

    facade.startNextTurn();
    expect(facade.phase()).toBe('HIDING');
    expect(facade.roomState()?.currentTurnIndex).toBe(1);
    expect(facade.localRole()).toBe('SEEKER');
    expect(facade.roomState()?.players.find((player) => player.id === guest.id)?.role)
      .toBe('HIDER');
    expect(facade.roomState()?.players.find((player) => player.id === host.id)?.totalScore)
      .toBeGreaterThan(0);

    const finalHidingSpot = { lat: 7.894, lng: -72.5078 };
    const secondTurn = facade.roomState()!;
    publishRoomEvent({
      type: 'game-state',
      state: {
        ...secondTurn,
        phase: 'SEEKING',
        hiderId: guest.id,
        hidingSpot: finalHidingSpot,
        players: secondTurn.players.map((player) =>
          player.id === guest.id ? { ...player, position: finalHidingSpot } : player
        ),
        phaseEndsAt: Date.now() + 60_000
      }
    });
    facade.updateSeekerPosition({
      imageId: 'final-turn-image',
      lat: finalHidingSpot.lat + 0.00001,
      lng: finalHidingSpot.lng,
      bearing: 0
    });

    expect(facade.phase()).toBe('TURN_SUMMARY');
    expect(facade.roomState()?.currentTurnIndex).toBe(1);
    expect(facade.roomState()?.turnQueue).toEqual([host.id, guest.id]);
    facade.startNextTurn();
    expect(facade.phase()).toBe('FINISHED');
    expect(
      facade.roomState()?.players.find((player) => player.id === host.id)?.totalScore
    ).toBeGreaterThan(1250);
  });

  it('automatically starts the next turn after the six-second summary', fakeAsync(() => {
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
    expect(facade.phase()).toBe('TURN_SUMMARY');
    expect(facade.secondsRemaining()).toBe(6);

    const startNextTurn = spyOn(facade, 'startNextTurn').and.callThrough();
    tick(6000);
    expect(startNextTurn).toHaveBeenCalled();

    expect(facade.phase()).toBe('HIDING');
    expect(facade.roomState()?.currentTurnIndex).toBe(1);
    expect(facade.roomState()?.hiderId).toBe(guest.id);

    const finalHidingSpot = { lat: 7.894, lng: -72.5078 };
    const secondTurn = facade.roomState()!;
    publishRoomEvent({
      type: 'game-state',
      state: {
        ...secondTurn,
        phase: 'SEEKING',
        hidingSpot: finalHidingSpot,
        phaseEndsAt: Date.now() + 60_000
      }
    });
    facade.updateSeekerPosition({
      imageId: 'auto-final-turn-image',
      lat: finalHidingSpot.lat + 0.00001,
      lng: finalHidingSpot.lng,
      bearing: 0
    });
    expect(facade.phase()).toBe('TURN_SUMMARY');
    tick(6000);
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
        proximity: 'ENCONTRADO'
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
