import { InjectionToken } from '@angular/core';
import { PanoramaSearchPort } from '../domain/ports/panorama-search.port';

export const PANORAMA_SEARCH_PORT = new InjectionToken<PanoramaSearchPort>(
  'PANORAMA_SEARCH_PORT'
);
