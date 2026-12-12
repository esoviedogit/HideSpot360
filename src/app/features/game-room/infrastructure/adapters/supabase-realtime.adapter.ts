import { Inject, Injectable } from '@angular/core';
import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_CONFIG, SupabaseConfig } from '../../../../core/config/supabase-config';
import { GamePhase } from '../../domain/models/game-phase';
import {
  GameSettings,
  SEARCH_RADIUS_OPTIONS,
  START_LOCATION_COUNTRIES
} from '../../domain/models/game-settings';
import { GeoPoint } from '../../domain/models/geo-point';
import { GeoPosition } from '../../domain/models/geo-position';
import { HighlightedSeekerPath } from '../../domain/models/highlighted-seeker-path';
import { LastTurnSummary, TurnScoreSnapshot } from '../../domain/models/last-turn-summary';
import { HidingClue } from '../../domain/models/hiding-clue';
import { Player } from '../../domain/models/player';
import { PlayerRole } from '../../domain/models/player-role';
import {
  PlayerMove,
  RealtimeRoomPort,
  RoomEvent,
  RoomSnapshot
} from '../../domain/ports/realtime-room.port';
import { RoomState } from '../../domain/models/room-state';
import { SearchZone } from '../../domain/models/search-zone';
import { AVATAR_STYLES, AvatarStyle } from '../../../../shared/domain/avatar';

interface RoomPresencePayload {
  [key: string]: unknown;
  player?: unknown;
}

const GAME_PHASES: GamePhase[] = ['LOBBY', 'HIDING', 'SEEKING', 'TURN_SUMMARY', 'FINISHED'];
const PLAYER_ROLES: PlayerRole[] = ['HIDER', 'SEEKER'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isPlayer(value: unknown): value is Player {
  if (!isRecord(value)) {
    return false;
  }

  const role = value['role'];
  return (
    typeof value['id'] === 'string' &&
    typeof value['nickname'] === 'string' &&
    isAvatarStyle(value['avatarStyle']) &&
    typeof value['avatarSeed'] === 'string' &&
    typeof value['isHost'] === 'boolean' &&
    (role === null || PLAYER_ROLES.some((candidate) => candidate === role)) &&
    (value['position'] === null || isGeoPosition(value['position'])) &&
    (value['closestPosition'] === null || isGeoPosition(value['closestPosition'])) &&
    Array.isArray(value['pathHistory']) &&
    value['pathHistory'].length <= 150 &&
    value['pathHistory'].every(isGeoPoint) &&
    (value['closestDistanceMeters'] === null ||
      typeof value['closestDistanceMeters'] === 'number') &&
    typeof value['roundScore'] === 'number' &&
    Number.isFinite(value['roundScore']) &&
    value['roundScore'] >= 0 &&
    typeof value['totalScore'] === 'number' &&
    Number.isFinite(value['totalScore']) &&
    value['totalScore'] >= 0
  );
}

function isAvatarStyle(value: unknown): value is AvatarStyle {
  return AVATAR_STYLES.some((style) => style === value);
}

function isGeoPosition(value: unknown): value is GeoPosition {
  return (
    isRecord(value) &&
    typeof value['lat'] === 'number' &&
    typeof value['lng'] === 'number'
  );
}

function isGeoPoint(value: unknown): value is GeoPoint {
  return (
    isRecord(value) &&
    typeof value['lat'] === 'number' &&
    Number.isFinite(value['lat']) &&
    value['lat'] >= -90 &&
    value['lat'] <= 90 &&
    typeof value['lng'] === 'number' &&
    Number.isFinite(value['lng']) &&
    value['lng'] >= -180 &&
    value['lng'] <= 180
  );
}

function isHighlightedSeekerPath(value: unknown): value is HighlightedSeekerPath {
  return (
    isRecord(value) &&
    typeof value['playerId'] === 'string' &&
    typeof value['nickname'] === 'string' &&
    isAvatarStyle(value['avatarStyle']) &&
    typeof value['avatarSeed'] === 'string' &&
    Array.isArray(value['points']) &&
    value['points'].length <= 150 &&
    value['points'].every(isGeoPoint) &&
    (value['closestDistanceMeters'] === null ||
      (typeof value['closestDistanceMeters'] === 'number' &&
        Number.isFinite(value['closestDistanceMeters']) &&
        value['closestDistanceMeters'] >= 0)) &&
    (value['reason'] === 'CAPTURE' || value['reason'] === 'CLOSEST_APPROACH')
  );
}

function isTurnScoreSnapshot(value: unknown): value is TurnScoreSnapshot {
  return (
    isRecord(value) &&
    typeof value['id'] === 'string' &&
    typeof value['nickname'] === 'string' &&
    isAvatarStyle(value['avatarStyle']) &&
    typeof value['avatarSeed'] === 'string' &&
    (value['role'] === null ||
      PLAYER_ROLES.some((role) => role === value['role'])) &&
    typeof value['roundScore'] === 'number' &&
    Number.isFinite(value['roundScore']) &&
    value['roundScore'] >= 0 &&
    typeof value['totalScore'] === 'number' &&
    Number.isFinite(value['totalScore']) &&
    value['totalScore'] >= 0 &&
    (value['closestPosition'] === null || isGeoPosition(value['closestPosition'])) &&
    (value['closestDistanceMeters'] === null ||
      (typeof value['closestDistanceMeters'] === 'number' &&
        Number.isFinite(value['closestDistanceMeters']) &&
        value['closestDistanceMeters'] >= 0))
  );
}

function isHidingClue(value: unknown): value is HidingClue {
  return (
    isRecord(value) &&
    typeof value['imageId'] === 'string' &&
    typeof value['bearing'] === 'number' &&
    Number.isFinite(value['bearing']) &&
    (value['imageUrl'] === null || typeof value['imageUrl'] === 'string') &&
    (value['neighborhoodHint'] === null ||
      typeof value['neighborhoodHint'] === 'string')
  );
}

function isLastTurnSummary(value: unknown): value is LastTurnSummary {
  return (
    isRecord(value) &&
    Number.isInteger(value['turnNumber']) &&
    Number(value['turnNumber']) > 0 &&
    typeof value['pointsEarned'] === 'number' &&
    Number.isFinite(value['pointsEarned']) &&
    value['pointsEarned'] >= 0 &&
    typeof value['exactCornerBonus'] === 'boolean' &&
    (value['previousHider'] === null || isTurnScoreSnapshot(value['previousHider'])) &&
    (value['turnWinner'] === null || isTurnScoreSnapshot(value['turnWinner'])) &&
    (value['highlightedSeekerPath'] === null ||
      isHighlightedSeekerPath(value['highlightedSeekerPath'])) &&
    Array.isArray(value['turnScores']) &&
    value['turnScores'].every(isTurnScoreSnapshot) &&
    (value['hiderPosition'] === null || isGeoPosition(value['hiderPosition']))
  );
}

function isGameSettings(value: unknown): value is GameSettings {
  const startLocation = value && isRecord(value) ? value['startLocation'] : null;
  const searchLocation =
    isRecord(startLocation) ? startLocation['searchLocation'] : null;
  const hostLocation = isRecord(startLocation)
    ? startLocation['hostLocation']
    : null;
  return (
    isRecord(value) &&
    SEARCH_RADIUS_OPTIONS.some((radius) => radius === value['searchRadiusMeters']) &&
    typeof value['hideSeconds'] === 'number' &&
    typeof value['seekSeconds'] === 'number' &&
    isRecord(startLocation) &&
    ((startLocation['mode'] === 'RANDOM_WORLD' &&
      startLocation['countryCode'] === null &&
      searchLocation === null &&
      hostLocation === null) ||
      (startLocation['mode'] === 'CURRENT_LOCATION' &&
        startLocation['countryCode'] === null &&
        searchLocation === null &&
        (hostLocation === null || isGeoPoint(hostLocation))) ||
      (startLocation['mode'] === 'COUNTRY' &&
        startLocation['hostLocation'] === null &&
        searchLocation === null &&
        START_LOCATION_COUNTRIES.some(
          (country) => country.code === startLocation['countryCode']
        )) ||
      (startLocation['mode'] === 'CUSTOM_SEARCH' &&
        startLocation['countryCode'] === null &&
        hostLocation === null &&
        (searchLocation === null ||
          (isRecord(searchLocation) &&
            typeof searchLocation['label'] === 'string' &&
            searchLocation['label'].trim().length > 0 &&
            isGeoPoint(searchLocation)))))
  );
}

function isSearchZone(value: unknown): value is SearchZone {
  return (
    isRecord(value) &&
    typeof value['centerLat'] === 'number' &&
    Number.isFinite(value['centerLat']) &&
    value['centerLat'] >= -90 &&
    value['centerLat'] <= 90 &&
    typeof value['centerLng'] === 'number' &&
    Number.isFinite(value['centerLng']) &&
    value['centerLng'] >= -180 &&
    value['centerLng'] <= 180 &&
    typeof value['radiusMeters'] === 'number' &&
    Number.isFinite(value['radiusMeters']) &&
    value['radiusMeters'] > 0
  );
}

function isRoomState(value: unknown): value is RoomState {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value['roomCode'] === 'string' &&
    typeof value['phase'] === 'string' &&
    GAME_PHASES.some((phase) => phase === value['phase']) &&
    isGameSettings(value['settings']) &&
    Array.isArray(value['players']) &&
    value['players'].every(isPlayer) &&
    Array.isArray(value['turnQueue']) &&
    value['turnQueue'].every((playerId) => typeof playerId === 'string') &&
    Number.isInteger(value['currentTurnIndex']) &&
    Number(value['currentTurnIndex']) >= 0 &&
    (value['activeSearchZone'] === null || isSearchZone(value['activeSearchZone'])) &&
    (value['activeHidingClue'] === null || isHidingClue(value['activeHidingClue'])) &&
    (value['hidingSpot'] === null || isGeoPosition(value['hidingSpot'])) &&
    (value['hiderId'] === null || typeof value['hiderId'] === 'string') &&
    (value['winnerId'] === null || typeof value['winnerId'] === 'string') &&
    (value['winnerRole'] === null ||
      PLAYER_ROLES.some((role) => role === value['winnerRole'])) &&
    (value['highlightedSeekerPath'] === null ||
      isHighlightedSeekerPath(value['highlightedSeekerPath'])) &&
    (value['lastTurnSummary'] === null || isLastTurnSummary(value['lastTurnSummary'])) &&
    (value['phaseEndsAt'] === null || typeof value['phaseEndsAt'] === 'number') &&
    typeof value['updatedAt'] === 'number'
  );
}

function isPlayerMove(value: unknown): value is PlayerMove {
  return (
    isRecord(value) &&
    typeof value['playerId'] === 'string' &&
    isGeoPosition(value['position']) &&
    (value['closestPosition'] === null || isGeoPosition(value['closestPosition'])) &&
    (value['closestDistanceMeters'] === null ||
      typeof value['closestDistanceMeters'] === 'number') &&
    (value['spottedHiderPosition'] === undefined ||
      value['spottedHiderPosition'] === null ||
      isGeoPosition(value['spottedHiderPosition'])) &&
    (value['distanceMeters'] === undefined ||
      value['distanceMeters'] === null ||
      typeof value['distanceMeters'] === 'number') &&
    (value['proximity'] === undefined ||
      value['proximity'] === null ||
      ['CONGELADO', 'FRIO', 'TIBIO', 'CALIENTE', 'AVISTADO'].includes(
        String(value['proximity'])
      )) &&
    (value['authoritative'] === undefined || typeof value['authoritative'] === 'boolean')
  );
}

function isCaptureAttempt(value: unknown): value is { playerId: string; position: GeoPosition } {
  return (
    isRecord(value) &&
    typeof value['playerId'] === 'string' &&
    isGeoPosition(value['position'])
  );
}

export function sanitizeRoomStateForBroadcast(state: RoomState): RoomState {
  const isActiveGame = state.phase === 'HIDING' || state.phase === 'SEEKING';
  return {
    ...state,
    hidingSpot: isActiveGame ? null : state.hidingSpot,
    activeHidingClue:
      state.phase === 'SEEKING' && state.activeHidingClue
        ? {
            imageId: state.activeHidingClue.imageId,
            bearing: state.activeHidingClue.bearing,
            imageUrl: state.activeHidingClue.imageUrl,
            neighborhoodHint: state.activeHidingClue.neighborhoodHint
          }
        : null,
    players:
      isActiveGame
        ? state.players.map((player) =>
            player.role === 'HIDER'
              ? {
                  ...player,
                  position: null,
                  closestPosition: null,
                  closestDistanceMeters: null
                }
              : player
          )
        : state.players
  };
}

@Injectable()
export class SupabaseRealtimeAdapter implements RealtimeRoomPort {
  private client?: SupabaseClient;
  private channel?: RealtimeChannel;
  private roomCode?: string;
  private localPlayer?: Player;
  private presenceTracked = false;
  private lastMoveSentAt = 0;
  private pendingMove?: PlayerMove;
  private moveTimer?: ReturnType<typeof setTimeout>;
  private readonly eventHandlers = new Set<(event: RoomEvent) => void>();

  constructor(@Inject(SUPABASE_CONFIG) private readonly config: SupabaseConfig) {}

  async joinRoom(roomCode: string, player: Player): Promise<RoomSnapshot> {
    await this.leaveRoom();
    const normalizedRoomCode = roomCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(normalizedRoomCode)) {
      throw new Error('El código de sala debe tener seis letras o números.');
    }

    const client = this.getClient();
    const channel = client.channel(`hidespot:${normalizedRoomCode}`, {
      config: {
        presence: { key: player.id, enabled: true },
        broadcast: { self: false }
      }
    });
    this.channel = channel;
    this.roomCode = normalizedRoomCode;

    let resolvePresenceSync!: (snapshot: RoomSnapshot) => void;
    let resolveInitialState!: (state: RoomState) => void;
    let hasReceivedPresenceSync = false;
    let hasReceivedInitialState = false;
    const presenceSync = new Promise<RoomSnapshot>((resolve) => {
      resolvePresenceSync = resolve;
    });
    const initialState = new Promise<RoomState>((resolve) => {
      resolveInitialState = resolve;
    });

    channel.on('presence', { event: 'sync' }, () => {
      const snapshot = this.readSnapshot(channel);
      this.emit({ type: 'presence', ...snapshot });
      if (!hasReceivedPresenceSync) {
        hasReceivedPresenceSync = true;
        resolvePresenceSync(snapshot);
      }
    });

    channel.on('broadcast', { event: 'room-state' }, ({ payload }) => {
      if (!isRecord(payload) || !isRoomState(payload['state'])) {
        return;
      }

      const state = payload['state'];
      if (state.roomCode !== this.roomCode) {
        return;
      }

      if (!hasReceivedInitialState) {
        hasReceivedInitialState = true;
        resolveInitialState(state);
      }
      this.emit({ type: 'game-state', state });
    });

    channel.on('broadcast', { event: 'player_move' }, ({ payload }) => {
      if (isPlayerMove(payload)) {
        this.localPlayer = this.localPlayer?.id === payload.playerId
          ? {
              ...this.localPlayer,
              position: payload.position,
              closestPosition: payload.closestPosition,
              closestDistanceMeters: payload.closestDistanceMeters
            }
          : this.localPlayer;
        this.emit({ type: 'player-move', move: payload });
      }
    });

    channel.on('broadcast', { event: 'capture_attempt' }, ({ payload }) => {
      if (isCaptureAttempt(payload)) {
        this.emit({
          type: 'capture-attempt',
          playerId: payload.playerId,
          position: payload.position
        });
      }
    });

    const subscribed = new Promise<void>((resolve, reject) => {
      channel.subscribe((status, error) => {
        if (status === 'SUBSCRIBED') {
          resolve();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          reject(error ?? new Error(`No se pudo conectar a la sala (${status}).`));
        }
      });
    });

    await Promise.all([subscribed, presenceSync]);
    this.localPlayer = player;
    await this.updatePlayerPresence(player);
    const snapshot = this.readSnapshot(channel);
    if (player.isHost || !snapshot.players.some((roomPlayer) => roomPlayer.isHost)) {
      return snapshot;
    }

    if (hasReceivedInitialState) {
      return { ...snapshot, gameState: await initialState };
    }

    let timeout: ReturnType<typeof setTimeout> | undefined;
    const response = await Promise.race([
      initialState,
      new Promise<undefined>((resolve) => {
        timeout = setTimeout(() => resolve(undefined), 5000);
      })
    ]);
    if (timeout) {
      clearTimeout(timeout);
    }
    if (!response) {
      throw new Error('El anfitrión no respondió con el estado de la sala.');
    }

    return { ...this.readSnapshot(channel), gameState: response };
  }

  async leaveRoom(): Promise<void> {
    const channel = this.channel;
    this.channel = undefined;
    this.roomCode = undefined;
    this.localPlayer = undefined;
    this.presenceTracked = false;
    this.pendingMove = undefined;
    if (this.moveTimer) {
      clearTimeout(this.moveTimer);
      this.moveTimer = undefined;
    }

    if (!channel || !this.client) {
      return;
    }

    const result = await this.client.removeChannel(channel);
    if (result !== 'ok') {
      throw new Error(`No se pudo salir de la sala en tiempo real (${result}).`);
    }
  }

  async broadcastGameState(state: RoomState): Promise<void> {
    const channel = this.requireChannel();
    const sharedState = sanitizeRoomStateForBroadcast(state);
    const result = await channel.send({
      type: 'broadcast',
      event: 'room-state',
      payload: { state: sharedState }
    });

    if (result !== 'ok') {
      throw new Error(`No se pudo sincronizar el estado de la partida (${result}).`);
    }
  }

  broadcastPlayerMove(move: PlayerMove): void {
    this.pendingMove = move;
    if (this.moveTimer) {
      return;
    }

    const delay = Math.max(0, 300 - (Date.now() - this.lastMoveSentAt));
    this.moveTimer = setTimeout(() => {
      this.moveTimer = undefined;
      void this.flushPlayerMove();
    }, delay);
  }

  async broadcastCaptureAttempt(playerId: string, position: GeoPosition): Promise<void> {
    const result = await this.requireChannel().send({
      type: 'broadcast',
      event: 'capture_attempt',
      payload: { playerId, position }
    });
    if (result !== 'ok') {
      throw new Error(`No se pudo enviar el intento de captura (${result}).`);
    }
  }

  async updatePlayerPresence(player: Player): Promise<void> {
    const channel = this.requireChannel();
    const roleChanged = this.localPlayer?.role !== player.role;
    this.localPlayer = player;
    if (this.presenceTracked && !roleChanged) {
      return;
    }

    const result = await channel.track({
      player
    });

    if (result !== 'ok') {
      throw new Error(`No se pudo actualizar la presencia del jugador (${result}).`);
    }
    this.presenceTracked = true;
  }

  onRoomEvent(handler: (event: RoomEvent) => void): () => void {
    this.eventHandlers.add(handler);
    return () => this.eventHandlers.delete(handler);
  }

  private getClient(): SupabaseClient {
    if (!this.config.url || !this.config.key || this.config.key === 'TU_PUBLISHABLE_KEY') {
      throw new Error('Configura la URL y la Publishable key de Supabase en el entorno activo.');
    }

    if (!this.client) {
      this.client = createClient(this.config.url, this.config.key);
    }

    return this.client;
  }

  private requireChannel(): RealtimeChannel {
    if (!this.channel) {
      throw new Error('Primero debes unirte a una sala.');
    }
    return this.channel;
  }

  private readSnapshot(channel: RealtimeChannel): RoomSnapshot {
    const presenceEntries = Object.values(
      channel.presenceState<RoomPresencePayload>()
    ).flat();
    const players = new Map<string, Player>();

    for (const entry of presenceEntries) {
      if (isPlayer(entry.player)) {
        players.set(entry.player.id, entry.player);
      }
    }

    return { players: [...players.values()] };
  }

  private async flushPlayerMove(): Promise<void> {
    const channel = this.channel;
    const move = this.pendingMove;
    this.pendingMove = undefined;
    if (!channel || !move) {
      return;
    }

    this.lastMoveSentAt = Date.now();
    try {
      const result = await channel.send({
        type: 'broadcast',
        event: 'player_move',
        payload: move
      });

      if (result !== 'ok') {
        this.emit({
          type: 'error',
          error: new Error(`No se pudo sincronizar el movimiento (${result}).`)
        });
      }
    } catch (error) {
      this.emit({ type: 'error', error: this.toError(error) });
    }
  }

  private emit(event: RoomEvent): void {
    for (const handler of this.eventHandlers) {
      handler(event);
    }
  }

  private toError(error: unknown): Error {
    return error instanceof Error ? error : new Error(String(error));
  }
}
