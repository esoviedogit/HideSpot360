import { Inject, Injectable } from '@angular/core';
import { PanoramaLocation } from '../domain/models/panorama-location';
import { PanoramaSearchPort } from '../domain/ports/panorama-search.port';
import { PANORAMA_SEARCH_PORT } from './radar-map.tokens';

@Injectable()
export class RadarMapFacade {
  constructor(
    @Inject(PANORAMA_SEARCH_PORT) private readonly panoramaSearch: PanoramaSearchPort
  ) {}

  findNearestPanorama(
    lat: number,
    lng: number,
    radiusMeters = 150
  ): Promise<PanoramaLocation> {
    return this.panoramaSearch.findNearestPanorama(lat, lng, radiusMeters);
  }
}
