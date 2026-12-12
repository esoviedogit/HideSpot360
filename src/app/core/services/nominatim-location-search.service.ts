import { isPlatformBrowser } from '@angular/common';
import { Inject, Injectable, PLATFORM_ID } from '@angular/core';
import type { WorldLocation } from '../../shared/domain/start-location';

@Injectable({ providedIn: 'root' })
export class NominatimLocationSearchService {
  private readonly browser: boolean;

  constructor(@Inject(PLATFORM_ID) platformId: object) {
    this.browser = isPlatformBrowser(platformId);
  }

  async search(query: string): Promise<WorldLocation[]> {
    if (!this.browser) {
      throw new Error('La búsqueda de lugares solo está disponible en el navegador.');
    }

    const normalizedQuery = query.trim();
    if (normalizedQuery.length < 3) {
      return [];
    }

    const url =
      'https://nominatim.openstreetmap.org/search?format=jsonv2' +
      `&q=${encodeURIComponent(normalizedQuery)}&limit=5`;
    const response = await fetch(url, {
      headers: { 'Accept-Language': 'es' }
    });
    if (!response.ok) {
      throw new Error(`La búsqueda de lugares falló (${response.status}).`);
    }

    const results: unknown = await response.json();
    if (!Array.isArray(results)) {
      throw new Error('La respuesta de Nominatim no tiene un formato válido.');
    }

    return results
      .filter(isLocationResult)
      .slice(0, 5)
      .map((result) => ({
        label: result.display_name,
        lat: Number(result.lat),
        lng: Number(result.lon)
      }));
  }
}

function isLocationResult(value: unknown): value is {
  display_name: string;
  lat: string;
  lon: string;
} {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  if (
    !('display_name' in value) ||
    !('lat' in value) ||
    !('lon' in value)
  ) {
    return false;
  }
  const displayName = value.display_name;
  const latitude = value.lat;
  const longitude = value.lon;
  return (
    typeof displayName === 'string' &&
    displayName.trim().length > 0 &&
    typeof latitude === 'string' &&
    Number.isFinite(Number(latitude)) &&
    typeof longitude === 'string' &&
    Number.isFinite(Number(longitude)) &&
    Number(latitude) >= -90 &&
    Number(latitude) <= 90 &&
    Number(longitude) >= -180 &&
    Number(longitude) <= 180
  );
}
