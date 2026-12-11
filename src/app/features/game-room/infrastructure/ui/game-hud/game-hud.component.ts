import { CommonModule } from '@angular/common';
import { Component, computed, EventEmitter, Output, signal } from '@angular/core';
import { GeoPosition } from '../../../domain/models/geo-position';
import { RadarMapComponent } from '../../../../radar-map/infrastructure/ui/radar-map.component';
import { RadarPlayerMarker } from '../../../../radar-map/domain/models/radar-player-marker';
import { PanoramaLocation } from '../../../../radar-map/domain/models/panorama-location';
import { GameRoomFacade } from '../../../application/use-cases/game-room.facade';
import { Player } from '../../../domain/models/player';
import { buildAvatarUrl } from '../../../../../shared/domain/avatar';

@Component({
  selector: 'app-game-hud',
  imports: [CommonModule, RadarMapComponent],
  templateUrl: './game-hud.component.html',
  styleUrl: './game-hud.component.scss'
})
export class GameHudComponent {
  @Output() readonly mapLocationSelected = new EventEmitter<PanoramaLocation>();

  readonly isRankingExpanded = signal(true);
  readonly podiumPlayers = computed(() => this.gameRoom.rankedPlayers().slice(0, 3));
  readonly turnSummaryPlayers = computed(() =>
    [...this.gameRoom.players()].sort(
      (first, second) =>
        second.roundScore - first.roundScore ||
        second.totalScore - first.totalScore ||
        first.nickname.localeCompare(second.nickname)
    )
  );
  readonly currentHiderName = computed(() => {
    const hiderId = this.gameRoom.roomState()?.hiderId;
    return this.gameRoom.players().find((player) => player.id === hiderId)?.nickname ?? '—';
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

  readonly radarCenter = computed(() => {
    const zone = this.gameRoom.roomState()?.activeSearchZone;
    return zone
      ? { lat: zone.centerLat, lng: zone.centerLng }
      : { lat: 7.8939, lng: -72.5078 };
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

  readonly winnerMessage = computed(() => {
    const state = this.gameRoom.roomState();
    if (!state?.winnerRole) {
      return 'Turno completado.';
    }
    const winner = this.gameRoom.players().find((player) => player.id === state.winnerId);
    return state.winnerRole === 'SEEKER'
      ? `${winner?.nickname ?? 'El buscador'} encontró el escondite.`
      : `${winner?.nickname ?? 'El escondido'} logró permanecer oculto.`;
  });

  constructor(readonly gameRoom: GameRoomFacade) {}

  avatarUrl(player: Player): string {
    return buildAvatarUrl(player.avatarStyle, player.avatarSeed || player.nickname);
  }

  onMapLocationSelected(position: PanoramaLocation): void {
    this.mapLocationSelected.emit(position);
  }

  toggleRankingPanel(): void {
    this.isRankingExpanded.update((expanded) => !expanded);
  }

  formatTime(totalSeconds: number): string {
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
  }
}
