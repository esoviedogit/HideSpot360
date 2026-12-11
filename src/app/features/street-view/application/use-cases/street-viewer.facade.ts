import { Inject, Injectable } from '@angular/core';
import { PlayerPosition } from '../../domain/models/player-position';
import { StreetViewerPort } from '../../domain/ports/street-viewer.port';
import { STREET_VIEWER_PORT } from './street-viewer.tokens';

@Injectable()
export class StreetViewerFacade {
  constructor(@Inject(STREET_VIEWER_PORT) private readonly viewer: StreetViewerPort) {}

  open(
    container: HTMLElement,
    imageId: string | undefined,
    onPositionChanged: (position: PlayerPosition) => void,
    location?: Pick<PlayerPosition, 'lat' | 'lng'>
  ): Promise<void> {
    return this.viewer.open(container, imageId, onPositionChanged, location);
  }

  moveToLocation(lat: number, lng: number): Promise<void> {
    return this.viewer.moveToLocation(lat, lng);
  }

  moveToImage(imageId: string): Promise<void> {
    return this.viewer.moveToImage(imageId);
  }

  findNearestImageNear(
    lat: number,
    lng: number,
    radiusMeters: number
  ): Promise<PlayerPosition | null> {
    return this.viewer.findNearestImageNear(lat, lng, radiusMeters);
  }

  setNavigationLocked(locked: boolean): void {
    this.viewer.setNavigationLocked(locked);
  }

  close(): void {
    this.viewer.close();
  }
}
