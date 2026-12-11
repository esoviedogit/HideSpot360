import { Component, computed, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { StreetViewerComponent } from './features/street-view/infrastructure/ui/street-viewer.component';
import { PlayerPosition } from './features/street-view/domain/models/player-position';
import { GameRoomFacade } from './features/game-room/application/use-cases/game-room.facade';
import { DEFAULT_GAME_SETTINGS } from './features/game-room/domain/models/game-settings';
import { LobbyComponent } from './features/game-room/infrastructure/ui/lobby/lobby.component';
import { GameHudComponent } from './features/game-room/infrastructure/ui/game-hud/game-hud.component';
import { PanoramaLocation } from './features/radar-map/domain/models/panorama-location';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, StreetViewerComponent, LobbyComponent, GameHudComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss'
})
export class AppComponent {
  title = 'hidespot-360';
  readonly mapLocation = computed(() => {
    const settings = this.gameRoom.roomState()?.settings ?? DEFAULT_GAME_SETTINGS;
    return { lat: settings.centerLat, lng: settings.centerLng };
  });
  readonly targetPosition = signal<PlayerPosition | null>(null);
  readonly navigationLocked = computed(
    () =>
      this.gameRoom.localRole() === 'HIDER' &&
      this.gameRoom.phase() !== 'HIDING' &&
      this.gameRoom.roomState() !== null
  );

  constructor(readonly gameRoom: GameRoomFacade) {}

  onPlayerMove(position: PlayerPosition): void {
    this.gameRoom.updateSeekerPosition(position);
  }

  onMapLocationSelected(position: PanoramaLocation): void {
    const target: PlayerPosition = { ...position, bearing: position.bearing ?? 0 };
    this.targetPosition.set(target);
    this.gameRoom.updateSeekerPosition(position);
  }
}
