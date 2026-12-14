import { Inject, Injectable } from '@angular/core';
import { MAPILLARY_TOKEN } from '../../../../core/config/mapillary-token';
import { PlatformService } from '../../../../core/services/platform.service';
import { GeoPosition } from '../../domain/models/geo-position';
import { HidingClue } from '../../domain/models/hiding-clue';
import { HidingCluePort } from '../../domain/ports/hiding-clue.port';

@Injectable()
export class MapillaryNominatimHidingClueAdapter implements HidingCluePort {
  constructor(
    @Inject(MAPILLARY_TOKEN) private readonly mapillaryToken: string,
    private readonly platform: PlatformService
  ) {}

  async getHidingClue(position: GeoPosition): Promise<HidingClue> {
    const clue: HidingClue = {
      imageId: position.imageId ?? '',
      bearing: position.bearing ?? 0,
      imageUrl: null,
      neighborhoodHint: null
    };

    const imageId = position.imageId;
    if (!this.platform.isBrowser() || !imageId) {
      return clue;
    }

    const [imageUrl, neighborhoodHint] = await Promise.all([
      this.withFallback('Mapillary', () => this.fetchImageUrl(imageId)),
      this.withFallback('Nominatim', () => this.fetchNeighborhoodHint(position))
    ]);

    return { ...clue, imageUrl, neighborhoodHint };
  }

  async getTargetPosition(imageId: string): Promise<GeoPosition | null> {
    if (
      !this.platform.isBrowser() ||
      !imageId ||
      !this.mapillaryToken ||
      this.mapillaryToken === 'YOUR_MAPILLARY_ACCESS_TOKEN'
    ) {
      return null;
    }
    try {
      const url = new URL(`https://graph.mapillary.com/${encodeURIComponent(imageId)}`);
      url.searchParams.set('fields', 'geometry');
      url.searchParams.set('access_token', this.mapillaryToken);
      const response = await fetch(url.toString());
      if (!response.ok) {
        return null;
      }
      const result: unknown = await response.json();
      if (!isRecord(result) || !isRecord(result['geometry'])) {
        return null;
      }
      const coordinates = result['geometry']['coordinates'];
      if (!Array.isArray(coordinates) || coordinates.length < 2) {
        return null;
      }
      const lng = coordinates[0];
      const lat = coordinates[1];
      if (
        typeof lat !== 'number' ||
        typeof lng !== 'number' ||
        !Number.isFinite(lat) ||
        !Number.isFinite(lng)
      ) {
        return null;
      }
      return { lat, lng, imageId };
    } catch {
      return null;
    }
  }

  private async fetchImageUrl(imageId: string): Promise<string | null> {
    if (!this.mapillaryToken || this.mapillaryToken === 'YOUR_MAPILLARY_ACCESS_TOKEN') {
      throw new Error('Configure a valid Mapillary token to load the hiding clue.');
    }

    const url = new URL(`https://graph.mapillary.com/${encodeURIComponent(imageId)}`);
    url.searchParams.set('fields', 'thumb_1024_url,thumb_2048_url');
    url.searchParams.set('access_token', this.mapillaryToken);
    const response = await fetch(url.toString());
    if (!response.ok) {
      throw new Error(`Mapillary image lookup failed with status ${response.status}.`);
    }

    const result: unknown = await response.json();
    if (!isRecord(result)) {
      throw new Error('Mapillary returned an invalid hiding clue response.');
    }

    return toHttpUrl(result['thumb_1024_url']) ?? toHttpUrl(result['thumb_2048_url']);
  }

  private async fetchNeighborhoodHint(position: GeoPosition): Promise<string | null> {
    const url = new URL('https://nominatim.openstreetmap.org/reverse');
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('lat', String(position.lat));
    url.searchParams.set('lon', String(position.lng));
    url.searchParams.set('zoom', '16');
    const response = await fetch(url.toString(), {
      headers: { 'Accept-Language': 'es' }
    });
    if (!response.ok) {
      throw new Error(`Nominatim reverse lookup failed with status ${response.status}.`);
    }

    const result: unknown = await response.json();
    if (!isRecord(result) || !isRecord(result['address'])) {
      return null;
    }

    const address = result['address'];
    const neighborhood = [
      address['neighbourhood'],
      address['suburb'],
      address['quarter'],
      address['city_district'],
      address['residential'],
      address['village'],
      address['town'],
      address['city']
    ].find((value): value is string => typeof value === 'string' && value.trim().length > 0);
    return neighborhood?.trim() ?? null;
  }

  private async withFallback(
    source: string,
    load: () => Promise<string | null>
  ): Promise<string | null> {
    try {
      return await load();
    } catch (error) {
      console.warn(`No se pudo cargar la pista de ubicación desde ${source}.`, error);
      return null;
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function toHttpUrl(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}
