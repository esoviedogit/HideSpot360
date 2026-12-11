import { CommonModule } from '@angular/common';
import { Component, computed, EventEmitter, Output } from '@angular/core';
import { GeoPosition } from '../../../domain/models/geo-position';
import { RadarMapComponent } from '../../../../radar-map/infrastructure/ui/radar-map.component';
import { RadarPlayerMarker } from '../../../../radar-map/domain/models/radar-player-marker';
import { PanoramaLocation } from '../../../../radar-map/domain/models/panorama-location';
import { GameRoomFacade } from '../../../application/use-cases/game-room.facade';

@Component({
  selector: 'app-game-hud',
  imports: [CommonModule, RadarMapComponent],
  templateUrl: './game-hud.component.html',
  styleUrl: './game-hud.component.scss'
})
export class GameHudComponent {
  @Output() readonly mapLocationSelected = new EventEmitter<PanoramaLocation>();

  readonly radarCenter = computed(() => {
    const settings = this.gameRoom.roomState()?.settings;
    return settings
      ? { lat: settings.centerLat, lng: settings.centerLng }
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
      case 'FINISHED':
        return 'Partida finalizada';
      default:
        return '';
    }
  });

  readonly winnerMessage = computed(() => {
    const state = this.gameRoom.roomState();
    if (!state?.winnerRole) {
      return 'La partida terminó.';
    }
    const winner = this.gameRoom.players().find((player) => player.id === state.winnerId);
    return state.winnerRole === 'SEEKER'
      ? `${winner?.nickname ?? 'El buscador'} encontró el escondite.`
      : `${winner?.nickname ?? 'El escondido'} logró permanecer oculto.`;
  });

  constructor(readonly gameRoom: GameRoomFacade) {}

  onMapLocationSelected(position: PanoramaLocation): void {
    this.mapLocationSelected.emit(position);
  }

  formatTime(totalSeconds: number): string {
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
  }
}
