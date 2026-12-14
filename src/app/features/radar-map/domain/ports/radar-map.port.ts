import { GeoPosition } from '../../../game-room/domain/models/geo-position';
import { SearchZone } from '../../../game-room/domain/models/search-zone';
import { ClosestApproach } from '../models/closest-approach';
import { HighlightedSeekerPath } from '../../../game-room/domain/models/highlighted-seeker-path';
import { RadarPlayerMarker } from '../models/radar-player-marker';

export interface RadarMapPort {
  initialize(
    container: HTMLElement,
    center: GeoPosition | null,
    onLocationSelected: (position: GeoPosition) => void,
    onCaptureRequested: () => void
  ): void;
  setCenter(center: GeoPosition): void;
  setPlayers(players: RadarPlayerMarker[]): void;
  setSearchZone(zone: SearchZone | null): void;
  focusView(zone: SearchZone | null, playerPosition: GeoPosition | null): void;
  setHidingSpot(position: GeoPosition | null, color: 'red' | 'green', avatarUrl?: string): void;
  setSpottedHider(position: GeoPosition | null, avatarUrl?: string): void;
  setHighlightedSeekerPath(
    path: HighlightedSeekerPath | null,
    hidingSpot: GeoPosition | null
  ): void;
  setClosestApproaches(approaches: ClosestApproach[], hidingSpot: GeoPosition | null): void;
  setSelectedPanorama(position: GeoPosition | null, clickedPosition?: GeoPosition): void;
  zoomIn(): void;
  zoomOut(): void;
  updateSize(): void;
  destroy(): void;
}
