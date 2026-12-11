import { PanoramaLocation } from '../models/panorama-location';

export interface PanoramaSearchPort {
  findNearestPanorama(
    lat: number,
    lng: number,
    radiusMeters: number
  ): Promise<PanoramaLocation>;
}
