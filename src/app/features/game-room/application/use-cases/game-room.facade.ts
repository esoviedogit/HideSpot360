import { DestroyRef, Inject, Injectable, computed, signal } from '@angular/core';
import {
  DEFAULT_GAME_SETTINGS,
  GameSettings,
  SEARCH_RADIUS_OPTIONS
} from '../../domain/models/game-settings';
import type { GamePhase } from '../../domain/models/game-phase';
import type { GeoPosition } from '../../domain/models/geo-position';
import type { Player } from '../../domain/models/player';
import type {
  PlayerMove,
  RoomEvent,
  RealtimeRoomPort
} from '../../domain/ports/realtime-room.port';
import {
  HaversineDistanceService,
  ProximityLevel
} from '../../domain/services/haversine-distance.service';
import { ScoreCalculatorService } from '../../domain/services/score-calculator.service';
import { SearchZoneService } from '../../domain/services/search-zone.service';
import { REALTIME_ROOM_PORT } from './game-room.tokens';
import { RoomState } from '../../domain/models/room-state';
import { DEFAULT_AVATAR_STYLE, AvatarStyle } from '../../../../shared/domain/avatar';

const ROOM_CODE_CHARACTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TURN_SUMMARY_DURATION_SECONDS = 6;

function mergePlayers(...sources: Player[][]): Player[] {
  const players = new Map<string, Player>();
  for (const source of sources) {
    for (const player of source) {
      players.set(player.id, { ...players.get(player.id), ...player });
    }
  }
  return [...players.values()];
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
  readonly error = signal<string | null>(null);
  readonly isBusy = signal(false);

  private readonly currentPosition = signal<GeoPosition | null>(null);
  private readonly unsubscribeRoomEvents: () => void;
  private readonly connectedPlayerIds = new Set<string>();
  private timer?: ReturnType<typeof setInterval>;
  private autoConfirmAttempted = false;

  constructor(
    @Inject(REALTIME_ROOM_PORT) private readonly realtimeRoom: RealtimeRoomPort,
    private readonly distanceService: HaversineDistanceService,
    private readonly scoreCalculator: ScoreCalculatorService,
    private readonly searchZoneService: SearchZoneService,
    destroyRef: DestroyRef
  ) {
    this.unsubscribeRoomEvents = realtimeRoom.onRoomEvent((event) => this.handleRoomEvent(event));
    destroyRef.onDestroy(() => {
      this.unsubscribeRoomEvents();
      this.stopTimer();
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
    this.autoConfirmAttempted = false;
    this.currentPosition.set(null);
    this.distanceMeters.set(null);
    this.proximity.set(null);
    const players = onlinePlayers.map((player) => ({
      ...player,
      role: player.id === hiderId ? ('HIDER' as const) : ('SEEKER' as const),
      position: null,
      closestPosition: null,
      closestDistanceMeters: null,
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
      hidingSpot: null,
      hiderId,
      winnerId: null,
      winnerRole: null,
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

    this.error.set(null);
    this.autoConfirmAttempted = true;
    const activeSearchZone = this.searchZoneService.createZone(
      position,
      state.settings.searchRadiusMeters
    );
    void this.publishState({
      ...state,
      phase: 'SEEKING',
      activeSearchZone,
      hidingSpot: position,
      phaseEndsAt: Date.now() + state.settings.seekSeconds * 1000,
      players: state.players.map((roomPlayer) =>
        roomPlayer.id === player.id ? { ...roomPlayer, position } : roomPlayer
      ),
      updatedAt: Date.now()
    });
  }

  updateSeekerPosition(position: GeoPosition): void {
    const nextPosition: GeoPosition = {
      lat: position.lat,
      lng: position.lng,
      imageId: position.imageId,
      bearing: position.bearing
    };
    this.currentPosition.set(nextPosition);

    const state = this.roomState();
    const player = this.localPlayer();
    if (!state || !player || player.role !== 'SEEKER' || state.phase !== 'SEEKING') {
      return;
    }

    let closestPosition = player.closestPosition;
    let closestDistanceMeters = player.closestDistanceMeters;
    if (state.hidingSpot) {
      const result = this.distanceService.measure(nextPosition, state.hidingSpot);
      this.distanceMeters.set(Math.round(result.distanceMeters));
      this.proximity.set(result.level);
      if (closestDistanceMeters === null || result.distanceMeters < closestDistanceMeters) {
        closestDistanceMeters = result.distanceMeters;
        closestPosition = nextPosition;
      }
    }

    const updatedPlayer: Player = {
      ...player,
      position: nextPosition,
      closestPosition,
      closestDistanceMeters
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

    if (this.proximity() === 'ENCONTRADO') {
      this.finishTurn(movedState, player.id, 'SEEKER');
    }
  }

  resetToLobby(resetScores = false): void {
    const state = this.roomState();
    if (!state || !this.isHost() || state.phase !== 'FINISHED') {
      return;
    }

    this.distanceMeters.set(null);
    this.proximity.set(null);
    this.currentPosition.set(null);
    void this.publishState({
      ...state,
      phase: 'LOBBY',
      players: this.players().map((player) => ({
        ...player,
        role: null,
        position: null,
        closestPosition: null,
        closestDistanceMeters: null,
        roundScore: 0,
        totalScore: resetScores ? 0 : player.totalScore
      })),
      turnQueue: [],
      currentTurnIndex: 0,
      activeSearchZone: null,
      hidingSpot: null,
      hiderId: null,
      winnerId: null,
      winnerRole: null,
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

    const currentTurnIndex = state.currentTurnIndex + 1;
    const hiderId = state.turnQueue[currentTurnIndex];
    this.autoConfirmAttempted = false;
    this.currentPosition.set(null);
    this.distanceMeters.set(null);
    this.proximity.set(null);
    void this.publishState({
      ...state,
      phase: 'HIDING',
      players: state.players.map((player) => ({
        ...player,
        role: player.id === hiderId ? 'HIDER' : 'SEEKER',
        position: null,
        closestPosition: null,
        closestDistanceMeters: null,
        roundScore: 0
      })),
      currentTurnIndex,
      activeSearchZone: null,
      hidingSpot: null,
      hiderId,
      winnerId: null,
      winnerRole: null,
      phaseEndsAt: Date.now() + state.settings.hideSeconds * 1000,
      updatedAt: Date.now()
    }, true);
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
        authoritative: true
      };
      this.realtimeRoom.broadcastPlayerMove(authoritativeMove);
      if (measurement.level === 'ENCONTRADO') {
        this.finishTurn({ ...state, players }, move.playerId, 'SEEKER');
      }
      return;
    }

    if (move.authoritative && move.playerId === this.localPlayer()?.id) {
      this.distanceMeters.set(
        move.distanceMeters === null || move.distanceMeters === undefined
          ? null
          : Math.round(move.distanceMeters)
      );
      this.proximity.set(move.proximity ?? null);
    }
  }

  private applyState(state: RoomState): void {
    this.roomState.set(state);
    this.players.set(state.players);
    const localPlayer = state.players.find((player) => player.id === this.localPlayer()?.id);
    if (localPlayer) {
      this.localPlayer.set(localPlayer);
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
            totalSeekSeconds: state.settings.seekSeconds
          }
        : { type: 'HIDER_SURVIVED' }
    );
    const players = state.players.map((player) => {
      const roundScore = (player.roundScore ?? 0) + (roundScores.get(player.id) ?? 0);
      return {
        ...player,
        roundScore,
        totalScore: player.totalScore + roundScore
      };
    });
    const finishedAt = Date.now();

    void this.publishState({
      ...state,
      phase: 'TURN_SUMMARY',
      players,
      winnerId,
      winnerRole,
      phaseEndsAt: finishedAt + TURN_SUMMARY_DURATION_SECONDS * 1000,
      updatedAt: finishedAt
    });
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
      hidingSpot: null,
      hiderId: null,
      winnerId: null,
      winnerRole: null,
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
    return (
      SEARCH_RADIUS_OPTIONS.some((radius) => radius === settings.searchRadiusMeters) &&
      Number.isInteger(settings.hideSeconds) &&
      settings.hideSeconds >= 10 &&
      settings.hideSeconds <= 600 &&
      Number.isInteger(settings.seekSeconds) &&
      settings.seekSeconds >= 10 &&
      settings.seekSeconds <= 1800
    );
  }

  private clearRoomState(): void {
    this.stopTimer();
    this.connectedPlayerIds.clear();
    this.roomState.set(null);
    this.players.set([]);
    this.localPlayer.set(null);
    this.secondsRemaining.set(0);
    this.distanceMeters.set(null);
    this.proximity.set(null);
    this.currentPosition.set(null);
    this.currentPosition.set(null);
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
