import { GeoPosition } from '../../../game-room/domain/models/geo-position';
import { SearchZone } from '../../../game-room/domain/models/search-zone';
import { ClosestApproach } from '../models/closest-approach';
import { RadarPlayerMarker } from '../models/radar-player-marker';

export interface RadarMapPort {
  initialize(
    container: HTMLElement,
    center: GeoPosition,
    onLocationSelected: (position: GeoPosition) => void
  ): void;
  setPlayers(players: RadarPlayerMarker[]): void;
  setSearchZone(zone: SearchZone | null): void;
  setHidingSpot(position: GeoPosition | null, color: 'red' | 'green', avatarUrl?: string): void;
  setClosestApproaches(approaches: ClosestApproach[], hidingSpot: GeoPosition | null): void;
  setSelectedPanorama(position: GeoPosition | null): void;
  updateSize(): void;
  destroy(): void;
}
