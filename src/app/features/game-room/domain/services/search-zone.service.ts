import { Injectable } from '@angular/core';
import { GeoPosition } from '../models/geo-position';
import { SearchZone } from '../models/search-zone';

const EARTH_RADIUS_METERS = 6_371_000;

@Injectable({ providedIn: 'root' })
export class SearchZoneService {
  createZone(
    hiderPosition: Pick<GeoPosition, 'lat' | 'lng'>,
    radiusMeters: number,
    random: () => number = Math.random
  ): SearchZone {
    if (
      !Number.isFinite(hiderPosition.lat) ||
      hiderPosition.lat < -90 ||
      hiderPosition.lat > 90 ||
      !Number.isFinite(hiderPosition.lng) ||
      hiderPosition.lng < -180 ||
      hiderPosition.lng > 180 ||
      !Number.isFinite(radiusMeters) ||
      radiusMeters <= 0
    ) {
      throw new Error('Las coordenadas o el radio de búsqueda no son válidos.');
    }

    const distanceMeters = radiusMeters * (0.2 + random() * 0.4);
    const bearing = random() * 2 * Math.PI;
    const angularDistance = distanceMeters / EARTH_RADIUS_METERS;
    const latitude = (hiderPosition.lat * Math.PI) / 180;
    const longitude = (hiderPosition.lng * Math.PI) / 180;

    const centerLatitude = Math.asin(
      Math.sin(latitude) * Math.cos(angularDistance) +
        Math.cos(latitude) * Math.sin(angularDistance) * Math.cos(bearing)
    );
    const centerLongitude =
      longitude +
      Math.atan2(
        Math.sin(bearing) * Math.sin(angularDistance) * Math.cos(latitude),
        Math.cos(angularDistance) - Math.sin(latitude) * Math.sin(centerLatitude)
      );
    const centerLng =
      ((((centerLongitude * 180) / Math.PI) + 540) % 360) - 180;

    return {
      centerLat: (centerLatitude * 180) / Math.PI,
      centerLng,
      radiusMeters
    };
  }
}
