import { Inject, Injectable } from '@angular/core';
import type { IViewer, KeyboardComponent, Viewer, ViewerOptions } from 'mapillary-js';
import { MAPILLARY_TOKEN } from '../../../../core/config/mapillary-token';
import { calculateDistanceMeters } from '../../../../shared/domain/services/geospatial-distance';
import { pointInSearchCircle } from '../../../../shared/domain/services/geospatial-distance';
import { PlayerPosition } from '../../domain/models/player-position';
import { StreetViewerPort } from '../../domain/ports/street-viewer.port';

interface MapillaryImage {
  id: string;
  is_pano?: unknown;
  geometry: {
    coordinates: [number, number];
  };
}

interface NearbyImage {
  position: PlayerPosition;
  distanceMeters: number;
  isPano: boolean;
}

const DEFAULT_IMAGE_SEARCH_RADIUS_METERS = 1200;

@Injectable()
export class MapillaryStreetViewerAdapter implements StreetViewerPort {
  private viewer?: Viewer;
  private generation = 0;
  private isInitialized = false;

  constructor(@Inject(MAPILLARY_TOKEN) private readonly accessToken: string) {}

  async open(
    container: HTMLElement,
    imageId: string | undefined,
    onPositionChanged: (position: PlayerPosition) => void,
    location?: Pick<PlayerPosition, 'lat' | 'lng'>
  ): Promise<void> {
    if (this.isInitialized) {
      return;
    }

    this.ensureAccessToken();
    this.isInitialized = true;
    const generation = this.generation;
    let viewerCreationAttempted = false;

    try {
      let resolvedImageId = imageId;
      if (!resolvedImageId) {
        if (!location) {
          throw new Error('Se requiere una ubicación inicial para abrir Mapillary.');
        }
        resolvedImageId = await this.findRandomImageNear(location.lat, location.lng);
      }

      if (generation !== this.generation) {
        return;
      }

      const { Viewer } = await import('mapillary-js');

      if (generation !== this.generation) {
        return;
      }

      container.style.width = '100vw';
      container.style.height = '100vh';
      container.style.display = 'block';
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

      if (generation !== this.generation) {
        return;
      }

      const options: ViewerOptions = {
        accessToken: this.accessToken,
        container,
        imageId: resolvedImageId,
        component: {
          cover: false,
          direction: true,
          keyboard: {
            keySequenceNavigation: false,
            keySpatialNavigation: false
          },
          spatial: false,
          zoom: true
        }
      };

      viewerCreationAttempted = true;
      this.viewer = new Viewer(options);
      this.deactivateOptionalComponent('spatial');
      const viewer = this.viewer;
      viewer.on('image', async (event) => {
        const bearing = await viewer.getBearing();
        let tilt: number | undefined;
        try {
          const pointOfView = await viewer.getPointOfView();
          tilt = Number.isFinite(pointOfView.tilt) ? pointOfView.tilt : undefined;
        } catch {
          tilt = undefined;
        }
        const image = event.image;
        if (
          !Number.isFinite(image.lngLat.lat) ||
          !Number.isFinite(image.lngLat.lng)
        ) {
          return;
        }

        onPositionChanged({
          imageId: image.id,
          lat: image.lngLat.lat,
          lng: image.lngLat.lng,
          bearing,
          tilt
        });
      });
    } catch (error) {
      if (generation === this.generation && !viewerCreationAttempted) {
        this.isInitialized = false;
      }
      throw error;
    }
  }

  async findRandomImageNear(lat: number, lng: number): Promise<string> {
    this.ensureAccessToken();
    const images = await this.searchImages(
      lat,
      lng,
      DEFAULT_IMAGE_SEARCH_RADIUS_METERS
    );
    if (images.length === 0) {
      throw new Error('Mapillary found no images near the requested coordinates.');
    }

    const panoramas = images.filter((image) => image.isPano);
    const candidates = panoramas.length > 0 ? panoramas : images;
    return candidates[Math.floor(Math.random() * candidates.length)].position.imageId;
  }

  async findNearestImageNear(
    lat: number,
    lng: number,
    radiusMeters: number
  ): Promise<PlayerPosition | null> {
    this.ensureAccessToken();
    const images = await this.searchImages(lat, lng, radiusMeters);
    const preferred = images.find((image) => image.isPano) ?? images[0];
    return preferred?.position ?? null;
  }

  private async searchImages(
    lat: number,
    lng: number,
    radiusMeters: number
  ): Promise<NearbyImage[]> {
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
      throw new Error('Mapillary search coordinates and radius must be valid.');
    }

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
    url.searchParams.set('limit', '15');

    const response = await fetch(url.toString());
    if (!response.ok) {
      throw new Error(`Mapillary image search failed with status ${response.status}.`);
    }

    const result: unknown = await response.json();
    if (
      typeof result !== 'object' ||
      result === null ||
      !('data' in result) ||
      !Array.isArray(result.data)
    ) {
      throw new Error('Mapillary returned an invalid image search response.');
    }

    return result.data
      .filter(isMapillaryImage)
      .map((image) => {
        const [imageLng, imageLat] = image.geometry.coordinates;
        const position: PlayerPosition = {
          imageId: image.id,
          lat: imageLat,
          lng: imageLng,
          bearing: 0
        };
        return {
          position,
          distanceMeters: calculateDistanceMeters({ lat, lng }, position),
          isPano: image.is_pano === true
        };
      })
      .filter((image) =>
        image.distanceMeters <= radiusMeters &&
        pointInSearchCircle(image.position, { lat, lng }, radiusMeters)
      )
      .sort((first, second) => first.distanceMeters - second.distanceMeters);
  }

  async moveToLocation(lat: number, lng: number): Promise<void> {
    if (!this.viewer) {
      throw new Error('El visor de Mapillary todavía no está inicializado.');
    }
    const imageId = await this.findRandomImageNear(lat, lng);
    await this.moveToImage(imageId);
  }

  async moveToImage(imageId: string): Promise<void> {
    if (!this.viewer) {
      throw new Error('El visor de Mapillary todavía no está inicializado.');
    }
    if (!imageId.trim()) {
      throw new Error('El identificador de imagen de Mapillary no es válido.');
    }

    await this.viewer.moveTo(imageId);
  }

  setNavigationLocked(locked: boolean): void {
    if (!this.viewer) {
      return;
    }

    const keyboard = this.viewer.getComponent<KeyboardComponent>('keyboard');
    if (locked) {
      this.viewer.deactivateComponent('sequence');
      keyboard.keySequenceNavigation.disable();
      return;
    }

    this.viewer.activateComponent('sequence');
    keyboard.keySequenceNavigation.enable();
  }

  close(): void {
    this.generation += 1;
    this.viewer?.remove();
    this.viewer = undefined;
    this.isInitialized = false;
  }

  private ensureAccessToken(): void {
    if (!this.accessToken || this.accessToken === 'YOUR_MAPILLARY_ACCESS_TOKEN') {
      throw new Error('Configure a valid Mapillary token in the active environment.');
    }
  }

  private deactivateOptionalComponent(name: string): void {
    if (!this.viewer) {
      return;
    }

    try {
      const viewerApi: IViewer = this.viewer;
      viewerApi.deactivateComponent(name);
    } catch (error: unknown) {
      console.warn(`No se pudo desactivar el componente Mapillary "${name}".`, error);
    }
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
