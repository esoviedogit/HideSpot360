import { DestroyRef, Inject, Injectable, computed, effect, signal } from '@angular/core';
import { GameSoundService } from '../../../../core/services/game-sound.service';
import {
  DEFAULT_GAME_SETTINGS,
  GameSettings,
  SEARCH_RADIUS_OPTIONS,
  START_LOCATION_COUNTRIES
} from '../../domain/models/game-settings';
import type { GamePhase } from '../../domain/models/game-phase';
import type { GeoPosition } from '../../domain/models/geo-position';
import type { GeoPoint } from '../../domain/models/geo-point';
import type { HighlightedSeekerPath } from '../../domain/models/highlighted-seeker-path';
import type {
  LastTurnSummary,
  TurnScoreSnapshot
} from '../../domain/models/last-turn-summary';
import type { Player } from '../../domain/models/player';
import type { HidingClue } from '../../domain/models/hiding-clue';
import type { HidingCluePort } from '../../domain/ports/hiding-clue.port';
import type {
  PlayerMove,
  RoomEvent,
  RealtimeRoomPort
} from '../../domain/ports/realtime-room.port';
import {
  HaversineDistanceService,
  ProximityLevel,
  SIGHTING_RADIUS_METERS,
  getProximityLevelBySearchRadius
} from '../../domain/services/haversine-distance.service';
import { ScoreCalculatorService } from '../../domain/services/score-calculator.service';
import { SearchZoneService } from '../../domain/services/search-zone.service';
import { REALTIME_ROOM_PORT } from './game-room.tokens';
import { HIDING_CLUE_PORT } from './hiding-clue.token';
import { RoomState } from '../../domain/models/room-state';
import {
  buildAvatarUrl,
  DEFAULT_AVATAR_STYLE,
  AvatarStyle
} from '../../../../shared/domain/avatar';

const ROOM_CODE_CHARACTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TURN_SUMMARY_DURATION_SECONDS = 5;
const MIN_PATH_POINT_DISTANCE_METERS = 5;
const MAX_PATH_POINTS_PER_TURN = 150;
const CAPTURE_CELEBRATION_DURATION_MS = 1500;

export interface CaptureCelebration {
  winnerNickname: string;
  winnerAvatarUrl: string;
  hiderNickname: string;
  pointsEarned: number;
  exactCornerBonus: boolean;
  isLocalWinner: boolean;
}

function mergePlayers(...sources: Player[][]): Player[] {
  const players = new Map<string, Player>();
  for (const source of sources) {
    for (const player of source) {
      players.set(player.id, { ...players.get(player.id), ...player });
    }
  }
  return [...players.values()];
}

function hasValidCoordinates(value: unknown): value is { lat: number; lng: number } {
  if (typeof value !== 'object' || value === null || !('lat' in value) || !('lng' in value)) {
    return false;
  }

  const { lat, lng } = value;
  return (
    typeof lat === 'number' &&
    Number.isFinite(lat) &&
    lat >= -90 &&
    lat <= 90 &&
    typeof lng === 'number' &&
    Number.isFinite(lng) &&
    lng >= -180 &&
    lng <= 180
  );
}

function isValidSearchLocation(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    'label' in value &&
    typeof value.label === 'string' &&
    value.label.trim().length > 0 &&
    hasValidCoordinates(value)
  );
}

@Injectable({ providedIn: 'root' })
export class GameRoomFacade {
  readonly roomState = signal<RoomState | null>(null);
  readonly players = signal<Player[]>([]);
  readonly localPlayer = signal<Player | null>(null);
  readonly roomCode = computed(() => this.roomState()?.roomCode ?? '');
  readonly rankedPlayers = computed(() =>
    [...this.players()].sort(
      (first, second) =>
        second.totalScore - first.totalScore ||
        second.roundScore - first.roundScore ||
        first.nickname.localeCompare(second.nickname)
    )
  );
  readonly phase = computed<GamePhase>(() => this.roomState()?.phase ?? 'LOBBY');
  readonly localRole = computed(() => this.localPlayer()?.role ?? null);
  readonly activeSeekerSearchZone = computed(() => {
    const state = this.roomState();
    return state?.phase === 'SEEKING' && this.localRole() === 'SEEKER'
      ? state.activeSearchZone
      : null;
  });
  readonly isHost = computed(() => this.localPlayer()?.isHost ?? false);
  readonly canConfirmHidingSpot = computed(
    () =>
      this.phase() === 'HIDING' &&
      this.localRole() === 'HIDER' &&
      this.currentPosition() !== null
  );
  readonly secondsRemaining = signal(0);
  readonly distanceMeters = signal<number | null>(null);
  readonly proximity = signal<ProximityLevel | null>(null);
  readonly spottedHiderPosition = signal<GeoPosition | null>(null);
  readonly captureCelebration = signal<CaptureCelebration | null>(null);
  readonly locationGuessFeedback = signal<{ distanceMeters: number; pointsEarned: number } | null>(null);
  readonly targetLocation = signal<GeoPosition | null>(null);
  readonly seekerHasConfirmedLocation = signal(false);
  readonly seekerHasActivelyMoved = signal(false);
  readonly canAttemptCapture = computed(() => {
    const distance = this.distanceMeters();
    return (
      this.phase() === 'SEEKING' &&
      this.localRole() === 'SEEKER' &&
      this.roomState()?.winnerId === null &&
      (this.seekerHasConfirmedLocation() || this.seekerHasActivelyMoved()) &&
      distance !== null &&
      distance <= SIGHTING_RADIUS_METERS &&
      this.spottedHiderPosition() !== null
    );
  });
  readonly error = signal<string | null>(null);
  readonly isBusy = signal(false);

  private readonly currentPosition = signal<GeoPosition | null>(null);
  private readonly unsubscribeRoomEvents: () => void;
  private readonly connectedPlayerIds = new Set<string>();
  private initialSeekerPosition: GeoPosition | null = null;
  private timer?: ReturnType<typeof setInterval>;
  private captureCelebrationTimer?: ReturnType<typeof setTimeout>;
  private lastCaptureCelebrationKey: string | null = null;
  private autoConfirmAttempted = false;
  private resolvingTargetImageId: string | null = null;

  constructor(
    @Inject(REALTIME_ROOM_PORT) private readonly realtimeRoom: RealtimeRoomPort,
    @Inject(HIDING_CLUE_PORT) private readonly hidingClueProvider: HidingCluePort,
    private readonly distanceService: HaversineDistanceService,
    private readonly scoreCalculator: ScoreCalculatorService,
    private readonly searchZoneService: SearchZoneService,
    private readonly gameSound: GameSoundService,
    destroyRef: DestroyRef
  ) {
    this.unsubscribeRoomEvents = realtimeRoom.onRoomEvent((event) => this.handleRoomEvent(event));
    let wasSpotted = false;
    let lastCountdownTick = 0;
    let lastCelebrationKey = '';
    effect(() => {
      const phase = this.phase();
      const role = this.localRole();
      const distance = this.distanceMeters();
      if (phase === 'SEEKING' && role === 'SEEKER' && distance !== null) {
        this.gameSound.playSonarPing(distance);
      } else {
        this.gameSound.stopSonar();
      }
    });
    effect(() => {
      const isSpotted = this.spottedHiderPosition() !== null;
      if (isSpotted && !wasSpotted) {
        this.gameSound.playSpottedAlert();
      }
      wasSpotted = isSpotted;
    });
    effect(() => {
      const phase = this.phase();
      const remaining = this.secondsRemaining();
      if (
        (phase === 'HIDING' || phase === 'SEEKING') &&
        remaining > 0 &&
        remaining <= 10 &&
        remaining !== lastCountdownTick
      ) {
        lastCountdownTick = remaining;
        this.gameSound.playCountdownTick();
      } else if (remaining > 10) {
        lastCountdownTick = 0;
      }
    });
    effect(() => {
      const celebration = this.captureCelebration();
      if (celebration) {
        const key = [
          celebration.winnerNickname,
          celebration.hiderNickname,
          celebration.pointsEarned
        ].join(':');
        if (key !== lastCelebrationKey) {
          lastCelebrationKey = key;
          this.gameSound.playCaptureFanfare();
        }
      }
    });
    destroyRef.onDestroy(() => {
      this.gameSound.stopSonar();
      this.unsubscribeRoomEvents();
      this.stopTimer();
      this.clearCaptureCelebration();
      void this.realtimeRoom.leaveRoom().catch((error: unknown) => {
        console.error('Error al cerrar la sala en tiempo real:', error);
      });
    });
  }

  async createRoom(
    nickname: string,
    settings: GameSettings = DEFAULT_GAME_SETTINGS,
    avatarStyle: AvatarStyle = DEFAULT_AVATAR_STYLE,
    avatarSeed = nickname
  ): Promise<void> {
    const cleanNickname = this.validateNickname(nickname);
    if (!cleanNickname) {
      return;
    }
    if (!this.isValidSettings(settings)) {
      this.error.set('Revisa el radio de búsqueda y la duración de las rondas.');
      return;
    }

    await this.runAction(
      async () => {
        const player = this.makePlayer(cleanNickname, true, avatarStyle, avatarSeed);
        this.localPlayer.set(player);

        for (let attempt = 0; attempt < 5; attempt += 1) {
          const roomCode = this.generateRoomCode();
          const snapshot = await this.realtimeRoom.joinRoom(roomCode, player);
          if (snapshot.players.some((roomPlayer) => roomPlayer.id !== player.id)) {
            await this.realtimeRoom.leaveRoom();
            continue;
          }

          this.connectedPlayerIds.clear();
          snapshot.players.forEach((roomPlayer) =>
            this.connectedPlayerIds.add(roomPlayer.id)
          );
          this.connectedPlayerIds.add(player.id);
          const roomPlayers = mergePlayers(snapshot.players, [player]);
          const state = this.createLobbyState(roomCode, settings, roomPlayers);
          this.applyState(state);
          await this.realtimeRoom.broadcastGameState(state);
          return;
        }

        throw new Error('No se pudo reservar un código de sala. Intenta de nuevo.');
      },
      true
    );
  }

  async joinRoom(
    roomCode: string,
    nickname: string,
    avatarStyle: AvatarStyle = DEFAULT_AVATAR_STYLE,
    avatarSeed = nickname
  ): Promise<void> {
    const cleanNickname = this.validateNickname(nickname);
    if (!cleanNickname) {
      return;
    }
    const cleanRoomCode = roomCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(cleanRoomCode)) {
      this.error.set('Ingresa un código de sala válido de seis caracteres.');
      return;
    }

    await this.runAction(
      async () => {
        const player = this.makePlayer(cleanNickname, false, avatarStyle, avatarSeed);
        this.localPlayer.set(player);
        const snapshot = await this.realtimeRoom.joinRoom(cleanRoomCode, player);
        this.connectedPlayerIds.clear();
        snapshot.players.forEach((roomPlayer) =>
          this.connectedPlayerIds.add(roomPlayer.id)
        );
        this.connectedPlayerIds.add(player.id);

        if (!snapshot.players.some((roomPlayer) => roomPlayer.isHost)) {
          throw new Error('No hay un anfitrión conectado en esa sala.');
        }

        if (snapshot.gameState && snapshot.gameState.phase !== 'LOBBY') {
          throw new Error('La partida ya comenzó y no acepta nuevos jugadores.');
        }

        const state = snapshot.gameState
          ? {
              ...snapshot.gameState,
              players: mergePlayers(snapshot.gameState.players, snapshot.players, [player])
            }
          : this.createLobbyState(
              cleanRoomCode,
              DEFAULT_GAME_SETTINGS,
              mergePlayers(snapshot.players, [player])
            );
        this.applyState(state);
      },
      true
    );
  }

  async leaveRoom(): Promise<void> {
    this.error.set(null);
    try {
      await this.realtimeRoom.leaveRoom();
    } catch (error) {
      this.error.set(this.errorMessage(error));
    } finally {
      this.clearRoomState();
    }
  }

  updateSettings(settings: GameSettings): void {
    const state = this.roomState();
    if (!state || state.phase !== 'LOBBY' || !this.isHost()) {
      return;
    }
    if (!this.isValidSettings(settings)) {
      this.error.set('Revisa el radio de búsqueda y la duración de las rondas.');
      return;
    }

    this.error.set(null);
    void this.publishState({
      ...state,
      settings,
      updatedAt: Date.now()
    });
  }

  startGame(): void {
    const state = this.roomState();
    const onlinePlayers = this.players().filter((player) =>
      this.connectedPlayerIds.has(player.id)
    );
    if (!state || !this.isHost() || state.phase !== 'LOBBY') {
      return;
    }
    if (onlinePlayers.length < 2) {
      this.error.set('Se necesitan al menos dos jugadores para iniciar.');
      return;
    }

    const turnQueue = onlinePlayers.map((player) => player.id);
    const hiderId = turnQueue[0];
    this.clearCaptureCelebration();
    this.autoConfirmAttempted = false;
    this.initialSeekerPosition = null;
    this.seekerHasConfirmedLocation.set(false);
    this.seekerHasActivelyMoved.set(false);
    this.currentPosition.set(null);
    this.distanceMeters.set(null);
    this.proximity.set(null);
    const players = onlinePlayers.map((player) => ({
      ...player,
      role: player.id === hiderId ? ('HIDER' as const) : ('SEEKER' as const),
      position: null,
      closestPosition: null,
      closestDistanceMeters: null,
      pathHistory: [],
      roundScore: 0
    }));
    this.error.set(null);
    void this.publishState({
      ...state,
      phase: 'HIDING',
      players,
      turnQueue,
      currentTurnIndex: 0,
      activeSearchZone: null,
      activeHidingClue: null,
      hidingSpot: null,
      hiderId,
      winnerId: null,
      winnerRole: null,
      highlightedSeekerPath: null,
      lastTurnSummary: null,
      phaseEndsAt: Date.now() + state.settings.hideSeconds * 1000,
      updatedAt: Date.now()
    }, true);
  }

  confirmHidingSpot(): void {
    const state = this.roomState();
    const player = this.localPlayer();
    const position = this.currentPosition();
    if (
      !state ||
      !player ||
      state.phase !== 'HIDING' ||
      player.role !== 'HIDER' ||
      state.hiderId !== player.id
    ) {
      return;
    }
    if (!position) {
      this.error.set('Muévete por el visor antes de fijar tu escondite.');
      return;
    }
    if (
      Number.isFinite(position.tilt) &&
      ((position.tilt ?? 0) < -25 || (position.tilt ?? 0) > 35)
    ) {
      this.error.set(
        'Apunta la cámara hacia la calle o el entorno (entre -25° y 35°) antes de confirmar.'
      );
      return;
    }

    this.error.set(null);
    this.autoConfirmAttempted = true;
    const activeSearchZone = this.searchZoneService.createZone(
      position,
      state.settings.searchRadiusMeters
    );
    this.targetLocation.set(position);
    const activeHidingClue: HidingClue | null = position.imageId
      ? {
          imageId: position.imageId,
          bearing: position.bearing ?? 0,
          imageUrl: null,
          neighborhoodHint: null
        }
      : null;
    const seekingState: RoomState = {
      ...state,
      phase: 'SEEKING',
      activeSearchZone,
      activeHidingClue,
      hidingSpot: position,
      lastTurnSummary: null,
      phaseEndsAt: Date.now() + state.settings.seekSeconds * 1000,
      players: state.players.map((roomPlayer) =>
        roomPlayer.id === player.id ? { ...roomPlayer, position } : roomPlayer
      ),
      updatedAt: Date.now()
    };
    void this.publishState(seekingState);
    if (position.imageId) {
      void this.loadHidingClue(seekingState, player.id, position);
    }
  }

  updateSeekerPosition(position: GeoPosition): void {
    const nextPosition: GeoPosition = {
      lat: position.lat,
      lng: position.lng,
      imageId: position.imageId,
      bearing: position.bearing
    };
    this.currentPosition.set(nextPosition);
    if (!this.initialSeekerPosition) {
      this.initialSeekerPosition = { ...nextPosition };
    } else if (
      this.distanceService.measure(this.initialSeekerPosition, nextPosition).distanceMeters >=
      20
    ) {
      this.seekerHasActivelyMoved.set(true);
    }

    const state = this.roomState();
    const player = this.localPlayer();
    if (!state || !player || player.role !== 'SEEKER' || state.phase !== 'SEEKING') {
      return;
    }

    this.spottedHiderPosition.set(null);
    let closestPosition = player.closestPosition;
    let closestDistanceMeters = player.closestDistanceMeters;
    const target = state.hidingSpot ?? this.targetLocation();
    if (target) {
      const result = this.distanceService.measure(nextPosition, target);
      this.distanceMeters.set(Math.round(result.distanceMeters));
      const captureEvaluationUnlocked =
        this.seekerHasConfirmedLocation() || this.seekerHasActivelyMoved();
      const level = captureEvaluationUnlocked
        ? result.level
        : getProximityLevelBySearchRadius(
            result.distanceMeters,
            state.settings.searchRadiusMeters
          );
      this.proximity.set(level);
      if (
        captureEvaluationUnlocked &&
        result.distanceMeters <= SIGHTING_RADIUS_METERS
      ) {
        this.spottedHiderPosition.set(target);
      }
      if (closestDistanceMeters === null || result.distanceMeters < closestDistanceMeters) {
        closestDistanceMeters = result.distanceMeters;
        closestPosition = nextPosition;
      }
    }

    const updatedPlayer: Player = {
      ...player,
      position: nextPosition,
      closestPosition,
      closestDistanceMeters,
      pathHistory: this.appendPathPoint(player.pathHistory, nextPosition)
    };
    const players = mergePlayers(state.players, [updatedPlayer]);
    this.localPlayer.set(updatedPlayer);
    const movedState = { ...state, players, updatedAt: Date.now() };
    this.roomState.set(movedState);
    this.players.set(players);

    this.realtimeRoom.broadcastPlayerMove({
      playerId: player.id,
      position: nextPosition,
      closestPosition,
      closestDistanceMeters
    });

  }

  async confirmSeekerLocation(position: GeoPosition): Promise<void> {
    const state = this.roomState();
    const player = this.localPlayer();
    if (
      !state ||
      !player ||
      player.role !== 'SEEKER' ||
      state.phase !== 'SEEKING'
    ) {
      return;
    }
    let target = state.hidingSpot ?? this.targetLocation();
    if (
      !target &&
      state.activeHidingClue?.imageId &&
      state.activeHidingClue.imageId !== this.resolvingTargetImageId
    ) {
      this.resolvingTargetImageId = state.activeHidingClue.imageId;
      target = await this.hidingClueProvider.getTargetPosition(
        state.activeHidingClue.imageId
      );
      if (target) {
        this.targetLocation.set(target);
        this.resolvingTargetImageId = null;
      }
    }
    if (!target) {
      return;
    }
    if (this.isSeekerOutsideZone(position, state.activeSearchZone)) {
      this.error.set('Busca dentro del perímetro marcado.');
      return;
    }

    this.seekerHasConfirmedLocation.set(true);
    this.updateSeekerPosition(position);
    const measurement = this.distanceService.measure(position, target);
    const level = getProximityLevelBySearchRadius(
      measurement.distanceMeters,
      state.settings.searchRadiusMeters
    );
    this.distanceMeters.set(Math.round(measurement.distanceMeters));
    this.proximity.set(level);
    const pointsEarned = Math.max(0, 1000 - Math.round(measurement.distanceMeters));
    this.locationGuessFeedback.set({
      distanceMeters: Math.round(measurement.distanceMeters),
      pointsEarned
    });

    const roundScore = player.roundScore + pointsEarned;
    const updatedPlayer = {
      ...this.localPlayer(),
      id: player.id,
      roundScore
    } as Player;
    const players = mergePlayers(this.players(), [updatedPlayer]);
    this.localPlayer.set(updatedPlayer);
    this.players.set(players);
    void this.publishState({
      ...this.roomState()!,
      players,
      updatedAt: Date.now()
    });
  }

  attemptCaptureHider(): void {
    const state = this.roomState();
    const player = this.localPlayer();
    const position = this.currentPosition();
    if (
      !state ||
      !player ||
      !position ||
      !this.canAttemptCapture() ||
      state.phase !== 'SEEKING' ||
      state.winnerId !== null
    ) {
      return;
    }

    this.error.set(null);
    void this.realtimeRoom
      .broadcastCaptureAttempt(player.id, position)
      .catch((error: unknown) => this.error.set(this.errorMessage(error)));
  }

  resetToLobby(resetScores = false): void {
    const state = this.roomState();
    if (!state || !this.isHost() || state.phase !== 'FINISHED') {
      return;
    }

    this.distanceMeters.set(null);
    this.proximity.set(null);
    this.currentPosition.set(null);
    this.clearCaptureCelebration();
    void this.publishState({
      ...state,
      phase: 'LOBBY',
      players: this.players().map((player) => ({
        ...player,
        role: null,
        position: null,
        closestPosition: null,
        closestDistanceMeters: null,
        pathHistory: [],
        roundScore: 0,
        totalScore: resetScores ? 0 : player.totalScore
      })),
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
    }, true);
  }

  startNextTurn(): void {
    const state = this.roomState();
    if (
      !state ||
      !this.isHost() ||
      state.phase !== 'TURN_SUMMARY'
    ) {
      return;
    }

    if (state.currentTurnIndex + 1 >= state.turnQueue.length) {
      this.finishRound(state);
      return;
    }

    this.advanceToNextHider(state, state.lastTurnSummary);
  }

  resetScores(): void {
    const state = this.roomState();
    if (!state || !this.isHost() || state.phase !== 'LOBBY') {
      return;
    }

    void this.publishState({
      ...state,
      players: state.players.map((player) => ({
        ...player,
        roundScore: 0,
        totalScore: 0
      })),
      updatedAt: Date.now()
    });
  }

  private async runAction(action: () => Promise<void>, cleanupOnError = false): Promise<void> {
    this.error.set(null);
    this.isBusy.set(true);
    try {
      await action();
    } catch (error) {
      this.error.set(this.errorMessage(error));
      if (cleanupOnError) {
        try {
          await this.realtimeRoom.leaveRoom();
        } catch (cleanupError) {
          this.error.set(
            `${this.errorMessage(error)} ${this.errorMessage(cleanupError)}`
          );
        }
        this.clearRoomState();
      }
    } finally {
      this.isBusy.set(false);
    }
  }

  private async publishState(state: RoomState, roleChanged = false): Promise<void> {
    this.applyState(state);
    const player = this.localPlayer();
    if (!player) {
      return;
    }

    try {
      if (roleChanged) {
        await this.realtimeRoom.updatePlayerPresence(player);
      }
      await this.realtimeRoom.broadcastGameState(state);
    } catch (error) {
      this.error.set(this.errorMessage(error));
    }
  }

  private handleRoomEvent(event: RoomEvent): void {
    if (event.type === 'error') {
      this.error.set(this.errorMessage(event.error));
      return;
    }

    if (event.type === 'presence') {
      const previousIds = [...this.connectedPlayerIds].sort().join(',');
      this.connectedPlayerIds.clear();
      event.players.forEach((player) => this.connectedPlayerIds.add(player.id));
      const currentState = this.roomState();
      const connectedIds = new Set(event.players.map((player) => player.id));
      const players =
        currentState?.phase === 'LOBBY'
          ? mergePlayers(
              event.players,
              currentState.players.filter((player) => connectedIds.has(player.id))
            )
          : currentState?.players ?? event.players;
      this.players.set(players);
      if (currentState) {
        const nextState = { ...currentState, players };
        this.roomState.set(nextState);
        const currentIds = event.players.map((player) => player.id).sort().join(',');
        if (this.isHost() && previousIds !== currentIds) {
          void this.publishState({ ...nextState, updatedAt: Date.now() });
        }
      }
      return;
    }

    if (event.type === 'player-move') {
      this.receivePlayerMove(event.move);
      return;
    }

    if (event.type === 'capture-attempt') {
      this.receiveCaptureAttempt(event.playerId, event.position);
      return;
    }

    this.receiveGameState(event.state);
  }

  private receiveGameState(state: RoomState): void {
    if (state.roomCode !== this.roomCode()) {
      return;
    }
    const localPlayer = this.localPlayer();
    if (
      localPlayer &&
      !localPlayer.isHost &&
      state.phase !== 'LOBBY' &&
      !state.players.some((player) => player.id === localPlayer.id)
    ) {
      const message = 'La partida ya comenzó y no acepta nuevos jugadores.';
      void this.leaveRoom().then(() => this.error.set(message));
      return;
    }

    const previousLocalRole = this.localRole();
    const currentState = this.roomState();
    const isLocalHider = this.localRole() === 'HIDER';
    const privateHidingSpot =
      isLocalHider && !state.hidingSpot ? currentState?.hidingSpot ?? null : null;
    const mergedIncomingState: RoomState = {
      ...state,
      hidingSpot: state.hidingSpot ?? privateHidingSpot
    };
    if (
      isLocalHider &&
      (state.phase === 'FINISHED' || state.phase === 'TURN_SUMMARY') &&
      !state.hidingSpot &&
      mergedIncomingState.hidingSpot
    ) {
      void this.realtimeRoom.broadcastGameState(mergedIncomingState).catch((error: unknown) => {
        this.error.set(this.errorMessage(error));
      });
    }

    const players = mergePlayers(this.players(), mergedIncomingState.players);
    const mergedState = { ...mergedIncomingState, players };
    this.roomState.set(mergedState);
    this.players.set(players);
    const updatedLocalPlayer = players.find((player) => player.id === this.localPlayer()?.id);
    if (updatedLocalPlayer) {
      this.localPlayer.set(updatedLocalPlayer);
      if (updatedLocalPlayer.role !== previousLocalRole) {
        void this.realtimeRoom.updatePlayerPresence(updatedLocalPlayer).catch((error: unknown) => {
          this.error.set(this.errorMessage(error));
        });
      }
    }
    if (state.phase !== 'SEEKING' || updatedLocalPlayer?.role !== 'SEEKER') {
      this.spottedHiderPosition.set(null);
    }
    if (state.phase === 'LOBBY') {
      this.clearCaptureCelebration();
    } else if (mergedState.lastTurnSummary?.turnWinner?.role === 'SEEKER') {
      this.activateCaptureCelebration(
        mergedState,
        mergedState.lastTurnSummary,
        mergedState.lastTurnSummary.pointsEarned,
        mergedState.lastTurnSummary.exactCornerBonus
      );
    }
    this.error.set(null);
    this.refreshTimer();
  }

  private receivePlayerMove(move: PlayerMove): void {
    const state = this.roomState();
    const movingPlayer = this.players().find((player) => player.id === move.playerId);
    if (!state || state.phase !== 'SEEKING' || movingPlayer?.role !== 'SEEKER') {
      return;
    }

    const existing = state.players.find((player) => player.id === move.playerId) ?? movingPlayer;
    const localHider = this.localRole() === 'HIDER' && state.hidingSpot !== null;
    const measurement =
      localHider && state.hidingSpot
        ? this.distanceService.measure(move.position, state.hidingSpot)
        : null;
    const closestDistance = measurement
      ? measurement.distanceMeters
      : move.closestDistanceMeters;
    const closestPosition = measurement ? move.position : move.closestPosition;
    const moveIsCloser =
      existing.closestDistanceMeters === null ||
      (closestDistance !== null && closestDistance < existing.closestDistanceMeters);
    const updatedPlayer: Player = {
      ...existing,
      position: move.position,
      pathHistory: this.appendPathPoint(existing.pathHistory, move.position),
      closestDistanceMeters: moveIsCloser
        ? closestDistance
        : existing.closestDistanceMeters,
      closestPosition: moveIsCloser ? closestPosition : existing.closestPosition
    };
    const players = mergePlayers(state.players, [updatedPlayer]);
    this.roomState.set({ ...state, players });
    this.players.set(mergePlayers(this.players(), [updatedPlayer]));

    if (localHider && measurement) {
      const authoritativeMove: PlayerMove = {
        playerId: move.playerId,
        position: move.position,
        closestPosition: updatedPlayer.closestPosition,
        closestDistanceMeters: updatedPlayer.closestDistanceMeters,
        distanceMeters: measurement.distanceMeters,
        proximity: measurement.level,
        spottedHiderPosition:
          measurement.distanceMeters <= SIGHTING_RADIUS_METERS
            ? state.hidingSpot
            : null,
        authoritative: true
      };
      this.realtimeRoom.broadcastPlayerMove(authoritativeMove);
      return;
    }

    if (move.authoritative && move.playerId === this.localPlayer()?.id) {
      const unlocked =
        this.seekerHasConfirmedLocation() || this.seekerHasActivelyMoved();
      this.distanceMeters.set(
        move.distanceMeters === null || move.distanceMeters === undefined
          ? null
          : Math.round(move.distanceMeters)
      );
      if (unlocked) {
        this.proximity.set(move.proximity ?? null);
      } else if (move.distanceMeters !== null && move.distanceMeters !== undefined) {
        this.proximity.set(
          getProximityLevelBySearchRadius(
            move.distanceMeters,
            state.settings.searchRadiusMeters
          )
        );
      } else {
        this.proximity.set(null);
      }
      const currentDistance = move.distanceMeters;
      this.spottedHiderPosition.set(
        unlocked &&
        currentDistance !== null &&
          currentDistance !== undefined &&
          currentDistance <= SIGHTING_RADIUS_METERS
          ? move.spottedHiderPosition ?? null
          : null
      );
    }
  }

  private receiveCaptureAttempt(playerId: string, position: GeoPosition): void {
    const state = this.roomState();
    const player = state?.players.find(
      (candidate) => candidate.id === playerId && candidate.role === 'SEEKER'
    );
    if (
      !state ||
      state.phase !== 'SEEKING' ||
      this.localRole() !== 'HIDER' ||
      !state.hidingSpot ||
      state.winnerId !== null ||
      !player
    ) {
      return;
    }

    const measurement = this.distanceService.measure(position, state.hidingSpot);
    if (measurement.distanceMeters > SIGHTING_RADIUS_METERS) {
      return;
    }

    const players = state.players.map((candidate) => {
      if (candidate.id !== playerId) {
        return candidate;
      }
      const isCloser =
        candidate.closestDistanceMeters === null ||
        measurement.distanceMeters < candidate.closestDistanceMeters;
      return {
        ...candidate,
        position,
        pathHistory: this.appendPathPoint(candidate.pathHistory, position),
        closestPosition: isCloser ? position : candidate.closestPosition,
        closestDistanceMeters: isCloser
          ? measurement.distanceMeters
          : candidate.closestDistanceMeters
      };
    });
    this.finishTurn({ ...state, players }, playerId, 'SEEKER');
  }

  private applyState(state: RoomState): void {
    this.roomState.set(state);
    this.players.set(state.players);
    const localPlayer = state.players.find((player) => player.id === this.localPlayer()?.id);
    if (localPlayer) {
      this.localPlayer.set(localPlayer);
    }
    if (state.phase === 'SEEKING' && state.hidingSpot) {
      this.targetLocation.set(state.hidingSpot);
    } else if (
      state.phase === 'SEEKING' &&
      this.localRole() === 'SEEKER' &&
      state.activeHidingClue?.imageId &&
      this.resolvingTargetImageId !== state.activeHidingClue.imageId
    ) {
      this.resolvingTargetImageId = state.activeHidingClue.imageId;
      void this.hidingClueProvider
        .getTargetPosition(state.activeHidingClue.imageId)
        .then((target) => {
          if (target) {
            this.targetLocation.set(target);
          }
        })
        .catch(() => {
          this.resolvingTargetImageId = null;
        });
    }
    if (state.phase !== 'SEEKING') {
      this.spottedHiderPosition.set(null);
    }
    this.refreshTimer();
  }

  private refreshTimer(): void {
    const state = this.roomState();
    if (!state?.phaseEndsAt || state.phase === 'FINISHED' || state.phase === 'LOBBY') {
      this.stopTimer();
      this.secondsRemaining.set(0);
      return;
    }

    this.updateCountdown();
    if (!this.timer) {
      this.timer = setInterval(() => this.updateCountdown(), 250);
    }
  }

  private updateCountdown(): void {
    const state = this.roomState();
    if (!state?.phaseEndsAt) {
      this.stopTimer();
      return;
    }

    const remaining = Math.max(0, Math.ceil((state.phaseEndsAt - Date.now()) / 1000));
    this.secondsRemaining.set(remaining);
    if (
      remaining === 0 &&
      state.phase === 'HIDING' &&
      state.hiderId === this.localPlayer()?.id &&
      !this.autoConfirmAttempted
    ) {
      this.autoConfirmAttempted = true;
      this.confirmHidingSpot();
      return;
    }
    if (remaining === 0 && this.isHost()) {
      this.advanceTimedPhase(state);
    }
  }

  private advanceTimedPhase(state: RoomState): void {
    if (state.phase === 'HIDING') {
      return;
    }

    if (state.phase === 'SEEKING') {
      this.finishTurn(state, state.hiderId, 'HIDER');
      return;
    }

    if (state.phase === 'TURN_SUMMARY') {
      this.startNextTurn();
    }
  }

  private finishTurn(
    state: RoomState,
    winnerId: string | null,
    winnerRole: Player['role']
  ): void {
    if (state.phase !== 'SEEKING' || this.phase() !== 'SEEKING') {
      return;
    }

    const roundScores = this.scoreCalculator.calculateRoundScores(
      state.players,
      winnerRole === 'SEEKER'
        ? {
            type: 'SEEKER_FOUND',
            winnerId: winnerId ?? '',
            remainingSeekSeconds: this.secondsRemaining(),
            totalSeekSeconds: state.settings.seekSeconds,
            hiderImageId: state.hidingSpot?.imageId ?? null,
            seekerImageId:
              state.players.find((player) => player.id === winnerId)?.position?.imageId ?? null
          }
        : { type: 'HIDER_SURVIVED' }
    );
    const hiderImageId = state.hidingSpot?.imageId ?? null;
    const seekerImageId =
      winnerRole === 'SEEKER'
        ? state.players.find((player) => player.id === winnerId)?.position?.imageId ?? null
        : null;
    const exactCornerBonus =
      winnerRole === 'SEEKER' &&
      hiderImageId !== null &&
      hiderImageId.length > 0 &&
      seekerImageId === hiderImageId;
    const highlightedSeekerPath = this.selectHighlightedSeekerPath(
      state.players,
      winnerId,
      winnerRole
    );
    const players = state.players.map((player) => {
      const roundScore = (player.roundScore ?? 0) + (roundScores.get(player.id) ?? 0);
      return {
        ...player,
        roundScore,
        totalScore: player.totalScore + roundScore
      };
    });
    const turnScores = players.map((player) => this.toTurnScoreSnapshot(player));
    const lastTurnSummary: LastTurnSummary = {
      turnNumber: state.currentTurnIndex + 1,
      pointsEarned: winnerId ? roundScores.get(winnerId) ?? 0 : 0,
      exactCornerBonus,
      previousHider:
        turnScores.find((player) => player.id === state.hiderId) ?? null,
      turnWinner: turnScores.find((player) => player.id === winnerId) ?? null,
      highlightedSeekerPath,
      turnScores,
      hiderPosition: state.hidingSpot
    };

    if (winnerRole === 'SEEKER' && winnerId) {
      this.activateCaptureCelebration(
        state,
        lastTurnSummary,
        lastTurnSummary.pointsEarned,
        lastTurnSummary.exactCornerBonus
      );
    }

    if (state.currentTurnIndex + 1 < state.turnQueue.length) {
      this.advanceToNextHider({ ...state, players }, lastTurnSummary);
      return;
    }

    const finishedAt = Date.now();

    void this.publishState({
      ...state,
      phase: 'TURN_SUMMARY',
      players,
      activeHidingClue: null,
      winnerId,
      winnerRole,
      highlightedSeekerPath,
      lastTurnSummary,
      phaseEndsAt: finishedAt + TURN_SUMMARY_DURATION_SECONDS * 1000,
      updatedAt: finishedAt
    });
  }

  private advanceToNextHider(state: RoomState, lastTurnSummary: LastTurnSummary | null): void {
    const currentTurnIndex = state.currentTurnIndex + 1;
    const hiderId = state.turnQueue[currentTurnIndex];
    if (!hiderId) {
      return;
    }

    this.autoConfirmAttempted = false;
    this.currentPosition.set(null);
    this.distanceMeters.set(null);
    this.proximity.set(null);
    this.spottedHiderPosition.set(null);
    this.locationGuessFeedback.set(null);
    this.targetLocation.set(null);
    this.resolvingTargetImageId = null;
    this.initialSeekerPosition = null;
    this.seekerHasConfirmedLocation.set(false);
    this.seekerHasActivelyMoved.set(false);
    void this.publishState({
      ...state,
      phase: 'HIDING',
      activeHidingClue: null,
      players: state.players.map((player) => ({
        ...player,
        role: player.id === hiderId ? 'HIDER' : 'SEEKER',
        position: null,
        closestPosition: null,
        closestDistanceMeters: null,
        pathHistory: [],
        roundScore: 0
      })),
      currentTurnIndex,
      activeSearchZone: null,
      hidingSpot: null,
      hiderId,
      winnerId: null,
      winnerRole: null,
      highlightedSeekerPath: null,
      lastTurnSummary,
      phaseEndsAt: Date.now() + state.settings.hideSeconds * 1000,
      updatedAt: Date.now()
    }, true);
  }

  private toTurnScoreSnapshot(player: Player): TurnScoreSnapshot {
    return {
      id: player.id,
      nickname: player.nickname,
      avatarStyle: player.avatarStyle,
      avatarSeed: player.avatarSeed,
      role: player.role,
      roundScore: player.roundScore,
      totalScore: player.totalScore,
      closestPosition: player.closestPosition,
      closestDistanceMeters: player.closestDistanceMeters
    };
  }

  private activateCaptureCelebration(
    state: RoomState,
    summary: LastTurnSummary,
    pointsEarned: number,
    exactCornerBonus: boolean
  ): void {
    const winner = summary.turnWinner;
    if (!winner || winner.role !== 'SEEKER') {
      return;
    }

    const celebrationKey = [
      state.roomCode,
      summary.turnNumber,
      summary.previousHider?.id ?? '',
      winner.id
    ].join(':');
    if (this.lastCaptureCelebrationKey === celebrationKey) {
      return;
    }

    this.lastCaptureCelebrationKey = celebrationKey;
    if (this.captureCelebrationTimer) {
      clearTimeout(this.captureCelebrationTimer);
    }
    this.captureCelebration.set({
      winnerNickname: winner.nickname,
      winnerAvatarUrl: buildAvatarUrl(
        winner.avatarStyle,
        winner.avatarSeed || winner.nickname
      ),
      hiderNickname: summary.previousHider?.nickname ?? 'el HIDER',
      pointsEarned,
      exactCornerBonus,
      isLocalWinner: winner.id === this.localPlayer()?.id
    });
    this.captureCelebrationTimer = setTimeout(() => {
      this.captureCelebration.set(null);
      this.captureCelebrationTimer = undefined;
    }, CAPTURE_CELEBRATION_DURATION_MS);
  }

  private async loadHidingClue(
    confirmedState: RoomState,
    hiderId: string,
    position: GeoPosition
  ): Promise<void> {
    const imageId = position.imageId;
    if (!imageId) {
      return;
    }

    try {
      const clue = await this.hidingClueProvider.getHidingClue(position);
      const state = this.roomState();
      if (
        !state ||
        state.phase !== 'SEEKING' ||
        state.roomCode !== confirmedState.roomCode ||
        state.currentTurnIndex !== confirmedState.currentTurnIndex ||
        state.hiderId !== hiderId ||
        state.hidingSpot?.imageId !== imageId
      ) {
        return;
      }

      const activeHidingClue: HidingClue = {
        imageId,
        bearing: position.bearing ?? 0,
        imageUrl: clue.imageUrl,
        neighborhoodHint: clue.neighborhoodHint
      };
      void this.publishState({
        ...state,
        activeHidingClue,
        updatedAt: Date.now()
      });
    } catch (error) {
      console.warn('No se pudo completar la pista del escondite.', error);
    }
  }

  private clearCaptureCelebration(): void {
    if (this.captureCelebrationTimer) {
      clearTimeout(this.captureCelebrationTimer);
      this.captureCelebrationTimer = undefined;
    }
    this.captureCelebration.set(null);
    this.lastCaptureCelebrationKey = null;
  }

  private finishRound(state: RoomState): void {
    if (state.phase !== 'TURN_SUMMARY' || this.phase() !== 'TURN_SUMMARY') {
      return;
    }
    void this.publishState({
      ...state,
      phase: 'FINISHED',
      phaseEndsAt: null,
      updatedAt: Date.now()
    });
  }

  private appendPathPoint(pathHistory: GeoPoint[], position: GeoPosition): GeoPoint[] {
    const point: GeoPoint = { lat: position.lat, lng: position.lng };
    const lastPoint = pathHistory[pathHistory.length - 1];
    if (
      lastPoint &&
      this.distanceService.measure(lastPoint, point).distanceMeters <
        MIN_PATH_POINT_DISTANCE_METERS
    ) {
      return pathHistory;
    }

    const updatedPath = [...pathHistory, point];
    if (updatedPath.length <= MAX_PATH_POINTS_PER_TURN) {
      return updatedPath;
    }

    return updatedPath.filter(
      (_, index) =>
        index === 0 ||
        index === updatedPath.length - 1 ||
        index % 2 === 0
    );
  }

  private selectHighlightedSeekerPath(
    players: Player[],
    winnerId: string | null,
    winnerRole: Player['role']
  ): HighlightedSeekerPath | null {
    const capturedSeeker =
      winnerRole === 'SEEKER'
        ? players.find((player) => player.id === winnerId && player.role === 'SEEKER')
        : undefined;
    const closestSeeker =
      capturedSeeker ??
      players
        .filter(
          (player) =>
            player.role === 'SEEKER' &&
            player.closestDistanceMeters !== null
        )
        .sort(
          (first, second) =>
            (first.closestDistanceMeters ?? Number.POSITIVE_INFINITY) -
            (second.closestDistanceMeters ?? Number.POSITIVE_INFINITY)
        )[0];

    if (!closestSeeker || closestSeeker.pathHistory.length === 0) {
      return null;
    }

    const points = closestSeeker.pathHistory.map(({ lat, lng }) => ({ lat, lng }));
    const finalPosition = capturedSeeker
      ? closestSeeker.position
      : closestSeeker.closestPosition;
    const lastPoint = points[points.length - 1];
    if (
      finalPosition &&
      (!lastPoint || lastPoint.lat !== finalPosition.lat || lastPoint.lng !== finalPosition.lng)
    ) {
      const finalPoint = { lat: finalPosition.lat, lng: finalPosition.lng };
      if (points.length === MAX_PATH_POINTS_PER_TURN) {
        points[points.length - 1] = finalPoint;
      } else {
        points.push(finalPoint);
      }
    }

    return {
      playerId: closestSeeker.id,
      nickname: closestSeeker.nickname,
      avatarStyle: closestSeeker.avatarStyle,
      avatarSeed: closestSeeker.avatarSeed,
      points,
      closestDistanceMeters: closestSeeker.closestDistanceMeters,
      reason: capturedSeeker ? 'CAPTURE' : 'CLOSEST_APPROACH'
    };
  }

  private createLobbyState(
    roomCode: string,
    settings: GameSettings,
    players: Player[]
  ): RoomState {
    return {
      roomCode,
      phase: 'LOBBY',
      settings,
      players,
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

  private makePlayer(
    nickname: string,
    isHost: boolean,
    avatarStyle: AvatarStyle,
    avatarSeed: string
  ): Player {
    return {
      id: this.createPlayerId(),
      nickname,
      avatarStyle,
      avatarSeed,
      isHost,
      role: null,
      position: null,
      closestPosition: null,
      closestDistanceMeters: null,
      pathHistory: [],
      roundScore: 0,
      totalScore: 0
    };
  }

  private createPlayerId(): string {
    return globalThis.crypto?.randomUUID?.() ??
      `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  }

  private generateRoomCode(): string {
    return Array.from({ length: 6 }, () =>
      ROOM_CODE_CHARACTERS[Math.floor(Math.random() * ROOM_CODE_CHARACTERS.length)]
    ).join('');
  }

  private validateNickname(nickname: string): string | null {
    const cleanNickname = nickname.trim();
    if (cleanNickname.length < 2 || cleanNickname.length > 20) {
      this.error.set('El apodo debe tener entre 2 y 20 caracteres.');
      return null;
    }
    return cleanNickname;
  }

  private isValidSettings(settings: GameSettings): boolean {
    const startLocation = settings.startLocation;
    const validStartLocation =
      typeof startLocation === 'object' &&
      startLocation !== null &&
      ((startLocation.mode === 'RANDOM_WORLD' &&
        startLocation.countryCode === null &&
        startLocation.searchLocation === null &&
        startLocation.hostLocation === null) ||
        (startLocation.mode === 'CURRENT_LOCATION' &&
          startLocation.countryCode === null &&
          startLocation.searchLocation === null &&
          (startLocation.hostLocation === null ||
            hasValidCoordinates(startLocation.hostLocation))) ||
        (startLocation.mode === 'COUNTRY' &&
          startLocation.hostLocation === null &&
          startLocation.searchLocation === null &&
          START_LOCATION_COUNTRIES.some(
            (country) => country.code === startLocation.countryCode
          )) ||
        (startLocation.mode === 'CUSTOM_SEARCH' &&
          startLocation.countryCode === null &&
          startLocation.hostLocation === null &&
          (startLocation.searchLocation === null ||
            isValidSearchLocation(startLocation.searchLocation)
          )));

    return (
      SEARCH_RADIUS_OPTIONS.some((radius) => radius === settings.searchRadiusMeters) &&
      Number.isInteger(settings.hideSeconds) &&
      settings.hideSeconds >= 10 &&
      settings.hideSeconds <= 600 &&
      Number.isInteger(settings.seekSeconds) &&
      settings.seekSeconds >= 10 &&
      settings.seekSeconds <= 1800 &&
      validStartLocation
    );
  }

  private clearRoomState(): void {
    this.stopTimer();
    this.initialSeekerPosition = null;
    this.seekerHasConfirmedLocation.set(false);
    this.seekerHasActivelyMoved.set(false);
    this.clearCaptureCelebration();
    this.connectedPlayerIds.clear();
    this.roomState.set(null);
    this.players.set([]);
    this.localPlayer.set(null);
    this.secondsRemaining.set(0);
    this.distanceMeters.set(null);
    this.proximity.set(null);
    this.spottedHiderPosition.set(null);
    this.currentPosition.set(null);
    this.currentPosition.set(null);
    this.locationGuessFeedback.set(null);
    this.targetLocation.set(null);
    this.resolvingTargetImageId = null;
  }

  private isSeekerOutsideZone(
    position: GeoPosition,
    zone: RoomState['activeSearchZone']
  ): boolean {
    if (!zone) {
      return false;
    }
    return this.distanceService.measure(position, {
      lat: zone.centerLat,
      lng: zone.centerLng
    }).distanceMeters > zone.radiusMeters;
  }

  private stopTimer(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : 'Ocurrió un error inesperado.';
  }
}
