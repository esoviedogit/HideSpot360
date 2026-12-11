import { GeoPosition } from '../../../game-room/domain/models/geo-position';

export interface PanoramaLocation extends GeoPosition {
  imageId: string;
}
