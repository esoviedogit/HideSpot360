import { Inject, Injectable } from '@angular/core';
import type { IViewer, KeyboardComponent, Viewer, ViewerOptions } from 'mapillary-js';
import { MAPILLARY_TOKEN } from '../../../../core/config/mapillary-token';
import { PlayerPosition } from '../../domain/models/player-position';
import { StreetViewerPort } from '../../domain/ports/street-viewer.port';

interface MapillaryImage {
  id: string;
  is_pano?: boolean;
}

@Injectable()
export class MapillaryStreetViewerAdapter implements StreetViewerPort {
  private viewer?: Viewer;
  private generation = 0;
  private isInitialized = false;
  private readonly defaultLocation = { lat: 7.8939, lng: -72.5078 };

  constructor(@Inject(MAPILLARY_TOKEN) private readonly accessToken: string) {}

  async open(
    container: HTMLElement,
    imageId: string | undefined,
    onPositionChanged: (position: PlayerPosition) => void,
    location = this.defaultLocation
  ): Promise<void> {
    if (this.isInitialized) {
      return;
    }

    this.ensureAccessToken();
    this.isInitialized = true;
    const generation = this.generation;
    let viewerCreationAttempted = false;

    try {
      const resolvedImageId =
        imageId || (await this.findRandomImageNear(location.lat, location.lng));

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
      this.deactivateOptionalComponent('point');
      const viewer = this.viewer;
      viewer.on('image', async (event) => {
        const bearing = await viewer.getBearing();
        const image = event.image;

        onPositionChanged({
          imageId: image.id,
          lat: image.lngLat.lat,
          lng: image.lngLat.lng,
          bearing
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

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      throw new Error('Mapillary search coordinates must be finite numbers.');
    }

    const radius = 0.01;
    const bbox = [lng - radius, lat - radius, lng + radius, lat + radius]
      .map((coordinate) => coordinate.toFixed(4))
      .join(',');
    const url = new URL('https://graph.mapillary.com/images');
    url.searchParams.set('access_token', this.accessToken);
    url.searchParams.set('fields', 'id,is_pano');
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

    const images = result.data.filter(
      (image): image is MapillaryImage =>
        typeof image === 'object' &&
        image !== null &&
        'id' in image &&
        typeof image.id === 'string'
    );
    const panoramas = images.filter((image) => image.is_pano === true);
    const candidates = panoramas.length > 0 ? panoramas : images;

    if (candidates.length === 0) {
      throw new Error('Mapillary found no images near the requested coordinates.');
    }

    return candidates[Math.floor(Math.random() * candidates.length)].id;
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
