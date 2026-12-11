import { PlayerPosition } from '../models/player-position';

export interface StreetViewerPort {
  open(
    container: HTMLElement,
    imageId: string | undefined,
    onPositionChanged: (position: PlayerPosition) => void,
    location?: Pick<PlayerPosition, 'lat' | 'lng'>
  ): Promise<void>;
  moveToLocation(lat: number, lng: number): Promise<void>;
  moveToImage(imageId: string): Promise<void>;
  setNavigationLocked(locked: boolean): void;
  findRandomImageNear(lat: number, lng: number): Promise<string>;
  findNearestImageNear(
    lat: number,
    lng: number,
    radiusMeters: number
  ): Promise<PlayerPosition | null>;
  close(): void;
}
