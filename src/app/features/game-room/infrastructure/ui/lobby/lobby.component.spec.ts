import { computed, signal, WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { PlatformService } from '../../../../../core/services/platform.service';
import { NominatimLocationSearchService } from '../../../../../core/services/nominatim-location-search.service';
import { GameRoomFacade } from '../../../application/use-cases/game-room.facade';
import { GamePhase } from '../../../domain/models/game-phase';
import { GameSettings } from '../../../domain/models/game-settings';
import { Player } from '../../../domain/models/player';
import { RoomState } from '../../../domain/models/room-state';
import type { WorldLocation } from '../../../../../shared/domain/start-location';
import { LobbyComponent } from './lobby.component';

describe('LobbyComponent', () => {
  let roomState: WritableSignal<RoomState | null>;
  let phase: WritableSignal<GamePhase>;
  let isHost: WritableSignal<boolean>;
  let players: WritableSignal<Player[]>;
  let queryParamMap: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let fixture: ComponentFixture<LobbyComponent> | undefined;
  let locationSearch: jasmine.SpyObj<NominatimLocationSearchService>;

  const settings: GameSettings = {
    searchRadiusMeters: 500,
    hideSeconds: 60,
    seekSeconds: 120,
    startLocation: {
      mode: 'RANDOM_WORLD',
      countryCode: null,
      searchLocation: null,
      hostLocation: null
    }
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
    locationSearch = jasmine.createSpyObj<NominatimLocationSearchService>(
      'NominatimLocationSearchService',
      ['search']
    );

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
        },
        { provide: NominatimLocationSearchService, useValue: locationSearch }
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

  it('defaults to the random world mode and saves a selected country', async () => {
    fixture = TestBed.createComponent(LobbyComponent);
    roomState.set(makeRoomState(true));
    players.set(roomState()!.players);
    isHost.set(true);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const locationSelect = fixture!.nativeElement.querySelector(
      '#startLocation'
    ) as HTMLSelectElement;
    expect(locationSelect.value).toBe('RANDOM_WORLD');

    fixture!.componentInstance.startLocationMode = 'COUNTRY';
    fixture!.componentInstance.selectedCountryCode = 'FR';
    fixture!.componentInstance.onSettingsChanged();

    expect(TestBed.inject(GameRoomFacade).updateSettings).toHaveBeenCalledWith(
      jasmine.objectContaining({
        startLocation: {
          mode: 'COUNTRY',
          countryCode: 'FR',
          searchLocation: null,
          hostLocation: null
        }
      })
    );
  });

  it('searches and saves a selected Nominatim location', async () => {
    const location: WorldLocation = {
      label: 'Madrid, Comunidad de Madrid, España',
      lat: 40.4168,
      lng: -3.7038
    };
    locationSearch.search.and.resolveTo([location]);
    fixture = TestBed.createComponent(LobbyComponent);
    roomState.set(makeRoomState(true));
    isHost.set(true);
    fixture.detectChanges();

    fixture.componentInstance.startLocationMode = 'CUSTOM_SEARCH';
    fixture.componentInstance.locationSearchQuery = 'Madrid';
    fixture.componentInstance.searchLocationsNow();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.componentInstance.locationSuggestions).toEqual([location]);

    fixture.componentInstance.selectSearchLocation(location);

    expect(TestBed.inject(GameRoomFacade).updateSettings).toHaveBeenCalledWith(
      jasmine.objectContaining({
        startLocation: {
          mode: 'CUSTOM_SEARCH',
          countryCode: null,
          searchLocation: location,
          hostLocation: null
        }
      })
    );
  });

  it('stores the host location when the current-location option is selected', () => {
    const currentPosition = {
      coords: {
        latitude: 40.4168,
        longitude: -3.7038,
        accuracy: 10,
        altitude: null,
        altitudeAccuracy: null,
        heading: null,
        speed: null,
        toJSON: () => ({})
      },
      timestamp: Date.now(),
      toJSON: () => ({})
    } satisfies GeolocationPosition;
    const getCurrentPosition = spyOn(
      navigator.geolocation,
      'getCurrentPosition'
    ).and.callFake((success) => success(currentPosition));
    fixture = TestBed.createComponent(LobbyComponent);
    roomState.set(makeRoomState(true));
    isHost.set(true);

    fixture.componentInstance.onStartLocationModeChanged('CURRENT_LOCATION');

    expect(TestBed.inject(GameRoomFacade).updateSettings).toHaveBeenCalledWith(
      jasmine.objectContaining({
        startLocation: {
          mode: 'CURRENT_LOCATION',
          countryCode: null,
          searchLocation: null,
          hostLocation: { lat: 40.4168, lng: -3.7038 }
        }
      })
    );
    expect(getCurrentPosition).toHaveBeenCalledWith(
      jasmine.any(Function),
      jasmine.any(Function),
      { timeout: 3500, maximumAge: 60000 }
    );
  });
});
