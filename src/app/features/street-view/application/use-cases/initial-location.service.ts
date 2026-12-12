import { isPlatformBrowser } from '@angular/common';
import { Inject, Injectable, PLATFORM_ID } from '@angular/core';
import {
  RANDOM_WORLD_LOCATIONS,
  START_LOCATION_COUNTRIES
} from '../../../../shared/domain/start-location';
import type { StartLocationSelection } from '../../../../shared/domain/start-location';
import type { PlayerPosition } from '../../domain/models/player-position';
import { StreetViewerFacade } from './street-viewer.facade';

const INITIAL_SEARCH_RADII_METERS = [400, 1200] as const;
const RANDOM_CITY_SEARCH_RADIUS_METERS = 1200;
const MAX_CITY_OFFSET_DEGREES = 0.008;
const MAX_RANDOM_CITY_ATTEMPTS = 12;

interface SearchResult {
  position: PlayerPosition | null;
  error: unknown | null;
}

@Injectable()
export class InitialLocationService {
  private readonly browser: boolean;

  constructor(
    @Inject(PLATFORM_ID) platformId: object,
    private readonly streetViewer: StreetViewerFacade
  ) {
    this.browser = isPlatformBrowser(platformId);
  }

  async resolveInitialLocation(): Promise<PlayerPosition> {
    this.ensureBrowser();
    const currentLocation = await this.getBrowserLocation();
    if (currentLocation) {
      const nearby = await this.findNearbyImage(currentLocation, INITIAL_SEARCH_RADII_METERS);
      if (nearby.position) {
        return nearby.position;
      }
      if (nearby.error) {
        return this.resolveRandomWorldLocation(nearby.error);
      }
    }

    return this.resolveRandomWorldLocation();
  }

  async resolveStartLocation(
    selection: StartLocationSelection
  ): Promise<PlayerPosition> {
    this.ensureBrowser();

    if (selection.mode === 'RANDOM_WORLD') {
      return this.resolveRandomWorldLocation();
    }

    if (selection.mode === 'COUNTRY') {
      return this.resolveCountryLocation(selection.countryCode);
    }

    const requestedLocation = selection.mode === 'CURRENT_LOCATION'
      ? selection.hostLocation
      : selection.searchLocation;
    if (requestedLocation) {
      const nearby = await this.findNearbyImage(
        requestedLocation,
        INITIAL_SEARCH_RADII_METERS
      );
      if (nearby.position) {
        return nearby.position;
      }
      if (nearby.error) {
        return this.resolveRandomWorldLocation(nearby.error);
      }
    }

    return this.resolveRandomWorldLocation();
  }

  async resolveNearLocation(
    location: Pick<PlayerPosition, 'lat' | 'lng'>
  ): Promise<PlayerPosition> {
    this.ensureBrowser();
    const nearby = await this.findNearbyImage(location, INITIAL_SEARCH_RADII_METERS);
    if (nearby.position) {
      return nearby.position;
    }
    if (nearby.error) {
      return this.resolveRandomWorldLocation(nearby.error);
    }
    return this.resolveRandomWorldLocation();
  }

  private async findNearbyImage(
    location: Pick<PlayerPosition, 'lat' | 'lng'>,
    radii: readonly number[]
  ): Promise<SearchResult> {
    for (const radiusMeters of radii) {
      try {
        const position = await this.streetViewer.findNearestImageNear(
          location.lat,
          location.lng,
          radiusMeters
        );
        if (position) {
          return { position, error: null };
        }
      } catch (error: unknown) {
        return { position: null, error };
      }
    }
    return { position: null, error: null };
  }

  private async resolveRandomWorldLocation(
    previousError?: unknown
  ): Promise<PlayerPosition> {
    const firstLocationIndex = Math.floor(
      Math.random() * RANDOM_WORLD_LOCATIONS.length
    );
    let searchError = previousError;

    for (
      let offset = 0;
      offset < Math.min(MAX_RANDOM_CITY_ATTEMPTS, RANDOM_WORLD_LOCATIONS.length);
      offset += 1
    ) {
      const city =
        RANDOM_WORLD_LOCATIONS[
          (firstLocationIndex + offset) % RANDOM_WORLD_LOCATIONS.length
        ];
      const location = {
        lat: city.lat + this.randomCityOffset(),
        lng: city.lng + this.randomCityOffset()
      };
      const result = await this.findNearbyImage(location, [
        RANDOM_CITY_SEARCH_RADIUS_METERS
      ]);
      if (result.position) {
        return result.position;
      }
      if (result.error) {
        searchError = result.error;
        break;
      }
    }

    if (searchError) {
      throw new Error('No se pudo buscar una ubicación inicial en Mapillary.');
    }
    throw new Error('No se encontraron imágenes de Mapillary en las ciudades disponibles.');
  }

  private async resolveCountryLocation(
    countryCode: string | null
  ): Promise<PlayerPosition> {
    const country = START_LOCATION_COUNTRIES.find(
      (candidate) => candidate.code === countryCode
    );
    if (!country) {
      return this.resolveRandomWorldLocation();
    }

    const firstCityIndex = Math.floor(Math.random() * country.cities.length);
    let searchError: unknown;
    for (let offset = 0; offset < country.cities.length; offset += 1) {
      const city = country.cities[(firstCityIndex + offset) % country.cities.length];
      const result = await this.findNearbyImage(
        {
          lat: city.lat + this.randomCityOffset(),
          lng: city.lng + this.randomCityOffset()
        },
        INITIAL_SEARCH_RADII_METERS
      );
      if (result.position) {
        return result.position;
      }
      if (result.error) {
        searchError = result.error;
        break;
      }
    }

    return this.resolveRandomWorldLocation(searchError);
  }

  private randomCityOffset(): number {
    return (Math.random() * 2 - 1) * MAX_CITY_OFFSET_DEGREES;
  }

  private getBrowserLocation(): Promise<Pick<PlayerPosition, 'lat' | 'lng'> | null> {
    if (!this.browser || !navigator.geolocation) {
      return Promise.resolve(null);
    }

    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => resolve({ lat: coords.latitude, lng: coords.longitude }),
        () => resolve(null),
        { timeout: 3500, maximumAge: 60000 }
      );
    });
  }

  private ensureBrowser(): void {
    if (!this.browser) {
      throw new Error('La ubicación inicial solo puede resolverse en el navegador.');
    }
  }
}
