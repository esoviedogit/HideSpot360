import { CommonModule } from '@angular/common';
import {
  Component,
  computed,
  effect,
  EventEmitter,
  Output,
  signal
} from '@angular/core';
import { GeoPosition } from '../../../domain/models/geo-position';
import { RadarMapComponent } from '../../../../radar-map/infrastructure/ui/radar-map.component';
import { RadarPlayerMarker } from '../../../../radar-map/domain/models/radar-player-marker';
import { PanoramaLocation } from '../../../../radar-map/domain/models/panorama-location';
import { GameRoomFacade } from '../../../application/use-cases/game-room.facade';
import { Player } from '../../../domain/models/player';
import { buildAvatarUrl } from '../../../../../shared/domain/avatar';
import { GamePhase } from '../../../domain/models/game-phase';
import { TurnScoreSnapshot } from '../../../domain/models/last-turn-summary';
import { GameSoundService } from '../../../../../core/services/game-sound.service';

const DEFAULT_RADAR_CENTER: GeoPosition = { lat: 7.1193, lng: -73.1227 };

@Component({
  selector: 'app-game-hud',
  imports: [CommonModule, RadarMapComponent],
  host: { ngSkipHydration: 'true' },
  templateUrl: './game-hud.component.html',
  styleUrl: './game-hud.component.scss'
})
export class GameHudComponent {
  @Output() readonly mapLocationSelected = new EventEmitter<PanoramaLocation>();

  readonly isHidingSpotVisible = signal(false);
  readonly isRankingExpanded = signal(true);
  readonly isHidingClueExpanded = signal(false);
  readonly isHidingClueMinimized = signal(false);
  readonly isHidingClueLightboxOpen = signal(false);
  readonly visibleHidingSpot = computed(() => {
    if (
      this.gameRoom.phase() !== 'SEEKING' ||
      this.gameRoom.localRole() !== 'HIDER' ||
      !this.isHidingSpotVisible()
    ) {
      return null;
    }
    return this.gameRoom.roomState()?.hidingSpot ??
      this.gameRoom.targetLocation();
  });
  readonly podiumPlayers = computed(() => this.gameRoom.rankedPlayers().slice(0, 3));
  readonly turnSummaryPlayers = computed(() =>
    [...this.gameRoom.players()].sort(
      (first, second) =>
        second.roundScore - first.roundScore ||
        second.totalScore - first.totalScore ||
        first.nickname.localeCompare(second.nickname)
    )
  );
  readonly showTurnResults = computed(() => {
    const phase = this.gameRoom.phase();
    const hasPreviousSummary =
      this.gameRoom.roomState()?.lastTurnSummary !== null &&
      this.gameRoom.roomState()?.lastTurnSummary !== undefined;
    return (
      phase === 'TURN_SUMMARY' ||
      phase === 'FINISHED' ||
      (phase === 'HIDING' &&
        this.gameRoom.localRole() === 'SEEKER' &&
        hasPreviousSummary)
    );
  });
  readonly isWaitingForNextHider = computed(() => {
    const summary = this.gameRoom.roomState()?.lastTurnSummary;
    return (
      this.gameRoom.phase() === 'HIDING' &&
      this.gameRoom.localRole() === 'SEEKER' &&
      summary !== null &&
      summary !== undefined
    );
  });
  readonly summaryMapPhase = computed<GamePhase>(() =>
    this.isWaitingForNextHider() ? 'TURN_SUMMARY' : this.gameRoom.phase()
  );
  readonly summaryTurnScores = computed(() => {
    const scores = this.gameRoom.roomState()?.lastTurnSummary?.turnScores ?? [];
    return [...scores].sort(
      (first, second) =>
        second.roundScore - first.roundScore ||
        second.totalScore - first.totalScore ||
        first.nickname.localeCompare(second.nickname)
    );
  });
  readonly summaryRadarPlayers = computed<RadarPlayerMarker[]>(() => {
    const summary = this.gameRoom.roomState()?.lastTurnSummary;
    if (!summary) {
      return [];
    }

    const hiderPosition = summary.hiderPosition ?? this.radarCenter();
    return summary.turnScores.flatMap<RadarPlayerMarker>((player) => {
      if (!player.role) {
        return [];
      }
      if (player.role === 'HIDER') {
        if (!hiderPosition) {
          return [];
        }
        return [{
          id: player.id,
          nickname: player.nickname,
          avatarStyle: player.avatarStyle,
          avatarSeed: player.avatarSeed,
          role: player.role,
          position: hiderPosition,
          closestPosition: player.closestPosition,
          closestDistanceMeters: player.closestDistanceMeters
        }];
      }
      if (!player.closestPosition) {
        return [];
      }
      return [{
        id: player.id,
        nickname: player.nickname,
        avatarStyle: player.avatarStyle,
        avatarSeed: player.avatarSeed,
        role: player.role,
        position: player.closestPosition,
        closestPosition: player.closestPosition,
        closestDistanceMeters: player.closestDistanceMeters
      }];
    });
  });
  readonly summaryHiderPosition = computed(() => {
    const state = this.gameRoom.roomState();
    return state?.lastTurnSummary?.hiderPosition ?? state?.hidingSpot ?? null;
  });
  readonly summaryMapCenter = computed(() => {
    const position = this.summaryHiderPosition();
    return position
      ? { lat: position.lat, lng: position.lng }
      : this.radarCenter();
  });
  readonly summaryWinnerRole = computed(
    () =>
      this.gameRoom.roomState()?.lastTurnSummary?.turnWinner?.role ??
      this.gameRoom.roomState()?.winnerRole ??
      null
  );
  readonly summaryHighlightedPath = computed(
    () =>
      this.gameRoom.roomState()?.lastTurnSummary?.highlightedSeekerPath ??
      this.gameRoom.roomState()?.highlightedSeekerPath ??
      null
  );
  readonly summaryWinnerMessage = computed(() => {
    const winner = this.gameRoom.roomState()?.lastTurnSummary?.turnWinner;
    if (!winner) {
      return 'Turno completado.';
    }
    return winner.role === 'SEEKER'
      ? `${winner.nickname} encontró el escondite.`
      : `${winner.nickname} logró permanecer oculto.`;
  });
  readonly currentHiderName = computed(() => {
    const hiderId = this.gameRoom.roomState()?.hiderId;
    return this.gameRoom.players().find((player) => player.id === hiderId)?.nickname ?? '—';
  });
  readonly currentHiderAvatarUrl = computed(() => {
    const hiderId = this.gameRoom.roomState()?.hiderId;
    const hider = this.gameRoom.players().find((player) => player.id === hiderId);
    return hider ? this.avatarUrl(hider) : undefined;
  });
  readonly highlightedPathLabel = computed(() => {
    const path = this.summaryHighlightedPath();
    if (!path) {
      return null;
    }
    return path.reason === 'CAPTURE'
      ? `Ruta de captura de ${path.nickname}`
      : `Mejor aproximación: ${path.nickname} (a ${Math.round(path.closestDistanceMeters ?? 0)} m)`;
  });
  readonly turnProgress = computed(() => {
    const state = this.gameRoom.roomState();
    if (!state || (state.phase !== 'HIDING' && state.phase !== 'SEEKING')) {
      return '';
    }
    return `Turno ${state.currentTurnIndex + 1} de ${state.turnQueue.length} • Se esconde: ${this.currentHiderName()}`;
  });
  readonly hidingBanner = computed(() =>
    this.gameRoom.localRole() === 'HIDER'
      ? '¡ES TU TURNO DE ESCONDERTE!'
      : `Esperando a que ${this.currentHiderName()} se esconda...`
  );

  readonly radarCenter = computed<GeoPosition | null>(() => {
    const zone = this.gameRoom.roomState()?.activeSearchZone;
    if (zone) {
      return { lat: zone.centerLat, lng: zone.centerLng };
    }

    const hiderPosition =
      this.gameRoom.phase() === 'HIDING' && this.gameRoom.localRole() === 'HIDER'
        ? this.gameRoom.localPlayer()?.position
        : null;
    return hiderPosition
      ? { lat: hiderPosition.lat, lng: hiderPosition.lng }
      : DEFAULT_RADAR_CENTER;
  });
  readonly radarPlayers = computed<RadarPlayerMarker[]>(() => {
    const phase = this.gameRoom.phase();
    return this.gameRoom.players().flatMap((player) => {
      if (!player.role || !player.position) {
        return [];
      }
      if (
        (phase === 'HIDING' &&
          (player.id !== this.gameRoom.localPlayer()?.id || player.role !== 'HIDER')) ||
        (phase === 'SEEKING' && player.role !== 'SEEKER')
      ) {
        return [];
      }
      return [{
        id: player.id,
        nickname: player.nickname,
        avatarStyle: player.avatarStyle,
        avatarSeed: player.avatarSeed,
        role: player.role,
        position: player.position,
        closestPosition: player.closestPosition,
        closestDistanceMeters: player.closestDistanceMeters
      }];
    });
  });
  readonly canNavigateMap = computed(
    () =>
      (this.gameRoom.phase() === 'HIDING' && this.gameRoom.localRole() === 'HIDER') ||
      (this.gameRoom.phase() === 'SEEKING' && this.gameRoom.localRole() === 'SEEKER')
  );

  readonly phaseLabel = computed(() => {
    switch (this.gameRoom.phase()) {
      case 'HIDING':
        return 'Tiempo para esconderse';
      case 'SEEKING':
        return '¡A buscar!';
      case 'TURN_SUMMARY':
        return 'Resumen del turno';
      case 'FINISHED':
        return 'Ronda completa';
      default:
        return '';
    }
  });

  constructor(
    readonly gameRoom: GameRoomFacade,
    readonly gameSound: GameSoundService
  ) {
    effect(() => {
      if (
        this.gameRoom.phase() !== 'SEEKING' ||
        this.gameRoom.localRole() !== 'HIDER'
      ) {
        this.isHidingSpotVisible.set(false);
      } else {
      }
    });
    effect(() => {
      if (
        this.gameRoom.phase() !== 'SEEKING' ||
        this.gameRoom.localRole() !== 'SEEKER' ||
        !this.gameRoom.roomState()?.activeHidingClue
      ) {
        this.isHidingClueExpanded.set(false);
        this.isHidingClueMinimized.set(false);
      }
    });
  }

  avatarUrl(
    player: Pick<Player, 'avatarStyle' | 'avatarSeed' | 'nickname'> | TurnScoreSnapshot
  ): string {
    return buildAvatarUrl(player.avatarStyle, player.avatarSeed || player.nickname);
  }

  onMapLocationSelected(position: PanoramaLocation): void {
    this.mapLocationSelected.emit(position);
  }

  onLocationConfirmed(position: GeoPosition): void {
    void this.gameRoom.confirmSeekerLocation(position);
  }

  onCaptureRequested(): void {
    this.gameRoom.attemptCaptureHider();
  }

  toggleRankingPanel(): void {
    this.isRankingExpanded.update((expanded) => !expanded);
  }

  toggleMyHidingSpot(): void {
    const visible = !this.isHidingSpotVisible();
    this.isHidingSpotVisible.set(visible);
  }

  toggleHidingClueExpanded(): void {
    this.isHidingClueExpanded.update((expanded) => !expanded);
  }

  toggleHidingClueMinimized(): void {
    this.isHidingClueMinimized.update((minimized) => !minimized);
  }

  openHidingClueLightbox(): void {
    this.isHidingClueLightboxOpen.set(true);
  }

  closeHidingClueLightbox(): void {
    this.isHidingClueLightboxOpen.set(false);
  }

  formatTime(totalSeconds: number): string {
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
  }
}
