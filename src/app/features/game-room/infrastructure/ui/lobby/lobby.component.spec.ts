import { computed, signal, WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { PlatformService } from '../../../../../core/services/platform.service';
import { GameRoomFacade } from '../../../application/use-cases/game-room.facade';
import { GamePhase } from '../../../domain/models/game-phase';
import { GameSettings } from '../../../domain/models/game-settings';
import { Player } from '../../../domain/models/player';
import { RoomState } from '../../../domain/models/room-state';
import { LobbyComponent } from './lobby.component';

describe('LobbyComponent', () => {
  let roomState: WritableSignal<RoomState | null>;
  let phase: WritableSignal<GamePhase>;
  let isHost: WritableSignal<boolean>;
  let players: WritableSignal<Player[]>;
  let queryParamMap: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let fixture: ComponentFixture<LobbyComponent> | undefined;

  const settings: GameSettings = {
    searchRadiusMeters: 500,
    hideSeconds: 60,
    seekSeconds: 120
  };

  function makePlayer(host: boolean): Player {
    return {
      id: host ? 'host-player' : 'guest-player',
      nickname: host ? 'Host' : 'Guest',
      avatarStyle: 'adventurer',
      avatarSeed: host ? 'Host' : 'Guest',
      isHost: host,
      role: null,
      position: null,
      closestPosition: null,
      closestDistanceMeters: null,
      pathHistory: [],
      roundScore: 0,
      totalScore: 0
    };
  }

  function makeRoomState(host: boolean): RoomState {
    const roomPlayers = [makePlayer(true), ...(host ? [] : [makePlayer(false)])];
    return {
      roomCode: 'Q8PP87',
      phase: 'LOBBY',
      settings,
      players: roomPlayers,
      turnQueue: [],
      currentTurnIndex: 0,
      activeSearchZone: null,
      activeHidingClue: null,
      hidingSpot: null,
      hiderId: null,
      winnerId: null,
      winnerRole: null,
      highlightedSeekerPath: null,
      lastTurnSummary: null,
      phaseEndsAt: null,
      updatedAt: Date.now()
    };
  }

  beforeEach(async () => {
    roomState = signal<RoomState | null>(null);
    phase = signal<GamePhase>('LOBBY');
    isHost = signal(false);
    players = signal<Player[]>([]);
    queryParamMap = new BehaviorSubject(convertToParamMap({}));

    await TestBed.configureTestingModule({
      imports: [LobbyComponent],
      providers: [
        {
          provide: GameRoomFacade,
          useValue: {
            roomState,
            phase,
            isHost,
            isBusy: signal(false),
            error: signal<string | null>(null),
            roomCode: computed(() => roomState()?.roomCode ?? ''),
            players,
            rankedPlayers: computed(() => players()),
            createRoom: jasmine.createSpy('createRoom'),
            joinRoom: jasmine.createSpy('joinRoom'),
            leaveRoom: jasmine.createSpy('leaveRoom'),
            startGame: jasmine.createSpy('startGame'),
            resetScores: jasmine.createSpy('resetScores'),
            updateSettings: jasmine.createSpy('updateSettings')
          }
        },
        {
          provide: ActivatedRoute,
          useValue: { queryParamMap: queryParamMap.asObservable() }
        },
        {
          provide: PlatformService,
          useValue: { isBrowser: () => true }
        }
      ]
    }).compileComponents();
  });

  afterEach(() => {
    fixture?.destroy();
  });

  it('prefills the invite code and focuses the nickname field', () => {
    queryParamMap.next(convertToParamMap({ room: ' q8 pp87 ' }));
    let focusFrame: FrameRequestCallback | undefined;
    spyOn(window, 'requestAnimationFrame').and.callFake((callback) => {
      focusFrame = callback;
      return 1;
    });
    fixture = TestBed.createComponent(LobbyComponent);
    fixture.detectChanges();
    const nicknameInput = fixture.nativeElement.querySelector('#nickname') as HTMLInputElement;
    const focus = spyOn(nicknameInput, 'focus');

    focusFrame?.(0);

    expect(fixture.componentInstance.roomCodeInput).toBe('Q8PP87');
    expect(focus).toHaveBeenCalled();
  });

  it('hides room settings before a room is active', () => {
    fixture = TestBed.createComponent(LobbyComponent);

    fixture.detectChanges();

    expect(fixture!.nativeElement.querySelector('.settings-section')).toBeNull();
    expect(fixture!.nativeElement.querySelector('.guest-settings-summary')).toBeNull();
  });

  it('shows editable settings only to the host and a rules summary to guests', () => {
    fixture = TestBed.createComponent(LobbyComponent);
    roomState.set(makeRoomState(true));
    players.set(roomState()!.players);
    isHost.set(true);
    fixture.detectChanges();

    expect(
      fixture!.nativeElement.querySelector('section.settings-section:not(.guest-settings-summary)')
    ).toBeTruthy();
    expect(fixture!.nativeElement.querySelector('.guest-settings-summary')).toBeNull();

    isHost.set(false);
    roomState.set(makeRoomState(false));
    players.set(roomState()!.players);
    fixture.detectChanges();

    expect(
      fixture!.nativeElement.querySelector('section.settings-section:not(.guest-settings-summary)')
    ).toBeNull();
    expect(fixture!.nativeElement.querySelector('.guest-settings-summary')?.textContent)
      .toContain('Radio: 500 m • Esconderse: 60s • Buscar: 120s');
  });
});
