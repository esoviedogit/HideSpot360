import { Inject, Injectable } from '@angular/core';
import { MAPILLARY_TOKEN } from '../../../../core/config/mapillary-token';
import { calculateDistanceMeters } from '../../../../shared/domain/services/geospatial-distance';
import { PanoramaLocation } from '../../domain/models/panorama-location';
import { PanoramaSearchPort } from '../../domain/ports/panorama-search.port';

interface MapillaryImage {
  id: string;
  is_pano?: unknown;
  geometry: {
    coordinates: [number, number];
  };
}

interface NearbyImage {
  position: PanoramaLocation;
  distanceMeters: number;
  isPano: boolean;
}

const FALLBACK_RADIUS_METERS = 450;

@Injectable()
export class MapillaryPanoramaSearchAdapter implements PanoramaSearchPort {
  constructor(@Inject(MAPILLARY_TOKEN) private readonly accessToken: string) {}

  async findNearestPanorama(
    lat: number,
    lng: number,
    radiusMeters: number
  ): Promise<PanoramaLocation> {
    if (
      !Number.isFinite(lat) ||
      lat < -90 ||
      lat > 90 ||
      !Number.isFinite(lng) ||
      lng < -180 ||
      lng > 180 ||
      !Number.isFinite(radiusMeters) ||
      radiusMeters <= 0
    ) {
      throw new Error('Las coordenadas o el radio de búsqueda no son válidos.');
    }
    if (!this.accessToken || this.accessToken === 'YOUR_MAPILLARY_ACCESS_TOKEN') {
      throw new Error('Configure un token válido de Mapillary en el entorno activo.');
    }

    const searchRadii =
      radiusMeters < FALLBACK_RADIUS_METERS
        ? [radiusMeters, FALLBACK_RADIUS_METERS]
        : [radiusMeters];
    for (const searchRadius of searchRadii) {
      const images = await this.searchImages(lat, lng, searchRadius);
      const nearbyImages = this.getNearbyImages(images, lat, lng, searchRadius);
      const selectedImage = this.selectNearestImage(nearbyImages);
      if (selectedImage) {
        return selectedImage.position;
      }
    }

    throw new Error(
      `No se encontró una imagen de calle en un radio de ${Math.max(...searchRadii)} m.`
    );
  }

  private async searchImages(lat: number, lng: number, radiusMeters: number): Promise<unknown[]> {
    const latitudeDelta = radiusMeters / 111_320;
    const longitudeScale = Math.max(Math.cos((lat * Math.PI) / 180), 0.01);
    const longitudeDelta = radiusMeters / (111_320 * longitudeScale);
    const bbox = [
      Math.max(-180, lng - longitudeDelta),
      Math.max(-90, lat - latitudeDelta),
      Math.min(180, lng + longitudeDelta),
      Math.min(90, lat + latitudeDelta)
    ]
      .map((coordinate) => coordinate.toFixed(6))
      .join(',');
    const url = new URL('https://graph.mapillary.com/images');
    url.searchParams.set('access_token', this.accessToken);
    url.searchParams.set('fields', 'id,is_pano,geometry');
    url.searchParams.set('bbox', bbox);
    url.searchParams.set('limit', '25');

    const response = await fetch(url.toString());
    if (!response.ok) {
      throw new Error(`Mapillary image search failed with status ${response.status}.`);
    }

    const result: unknown = await response.json();
    if (!isRecord(result) || !Array.isArray(result['data'])) {
      throw new Error('Mapillary returned an invalid image search response.');
    }
    return result['data'];
  }

  private getNearbyImages(
    images: unknown[],
    lat: number,
    lng: number,
    radiusMeters: number
  ): NearbyImage[] {
    return images
      .filter(isMapillaryImage)
      .map((image) => {
        const [imageLng, imageLat] = image.geometry.coordinates;
        const position: PanoramaLocation = {
          lat: imageLat,
          lng: imageLng,
          imageId: image.id
        };
        return {
          position,
          distanceMeters: calculateDistanceMeters({ lat, lng }, position),
          isPano: image.is_pano === true
        };
      })
      .filter((image) => image.distanceMeters <= radiusMeters)
      .sort((first, second) => first.distanceMeters - second.distanceMeters);
  }

  private selectNearestImage(images: NearbyImage[]): NearbyImage | undefined {
    return images.find((image) => image.isPano) ?? images[0];
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isMapillaryImage(value: unknown): value is MapillaryImage {
  if (!isRecord(value) || typeof value['id'] !== 'string') {
    return false;
  }

  const geometry = value['geometry'];
  if (!isRecord(geometry) || !Array.isArray(geometry['coordinates'])) {
    return false;
  }
  const [lng, lat] = geometry['coordinates'];
  return (
    typeof lng === 'number' &&
    Number.isFinite(lng) &&
    lng >= -180 &&
    lng <= 180 &&
    typeof lat === 'number' &&
    Number.isFinite(lat) &&
    lat >= -90 &&
    lat <= 90
  );
}
