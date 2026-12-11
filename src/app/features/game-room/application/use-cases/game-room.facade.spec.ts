import { TestBed } from '@angular/core/testing';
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
      closestDistanceMeters: null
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

  it('finishes the game when a seeker reaches the hiding spot', async () => {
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
      closestDistanceMeters: null
    };
    const hidingSpot = { lat: 7.8939, lng: -72.5078 };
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
        players: [{ ...host, role: 'SEEKER' }, hider],
        hidingSpot,
        hiderId: hider.id,
        phaseEndsAt: Date.now() + 30_000
      }
    });

    facade.updateSeekerPosition({
      imageId: 'nearby-image',
      lat: hidingSpot.lat + 0.00001,
      lng: hidingSpot.lng,
      bearing: 0
    });

    expect(facade.phase()).toBe('FINISHED');
    expect(facade.localRole()).toBe('SEEKER');
    expect(facade.proximity()).toBe('ENCONTRADO');
    expect(facade.roomState()?.winnerRole).toBe('SEEKER');
    expect(
      facade.roomState()?.players.find((player) => player.id === host.id)?.closestDistanceMeters
    ).toBeLessThan(2);
    expect(realtimePort.broadcastPlayerMove).toHaveBeenCalled();
  });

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
      closestDistanceMeters: null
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
        proximity: 'CALIENTE'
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
