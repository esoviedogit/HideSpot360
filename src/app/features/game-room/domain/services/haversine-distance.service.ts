import { Injectable } from '@angular/core';
import { GeoPosition } from '../models/geo-position';
import { calculateDistanceMeters } from '../../../../shared/domain/services/geospatial-distance';

export type ProximityLevel =
  | 'CONGELADO'
  | 'FRIO'
  | 'TIBIO'
  | 'CALIENTE'
  | 'AVISTADO';

export const SIGHTING_RADIUS_METERS = 100;

export function getMinimumSeekerSpawnDistance(searchRadiusMeters: number): number {
  if (!Number.isFinite(searchRadiusMeters) || searchRadiusMeters <= 0) {
    return 180;
  }
  return Math.max(180, searchRadiusMeters * 0.45);
}

export interface ProximityResult {
  distanceMeters: number;
  level: ProximityLevel;
}

export { calculateDistanceMeters };

export function getProximityLevel(distanceMeters: number): ProximityLevel {
  if (distanceMeters <= SIGHTING_RADIUS_METERS) {
    return 'AVISTADO';
  }
  if (distanceMeters <= 50) {
    return 'CALIENTE';
  }
  if (distanceMeters <= 150) {
    return 'TIBIO';
  }
  if (distanceMeters <= 500) {
    return 'FRIO';
  }
  return 'CONGELADO';
}

export function getProximityLevelBySearchRadius(
  distanceMeters: number,
  searchRadiusMeters: number
): ProximityLevel {
  if (
    !Number.isFinite(distanceMeters) ||
    !Number.isFinite(searchRadiusMeters) ||
    searchRadiusMeters <= 0
  ) {
    return 'CONGELADO';
  }

  const ratio = distanceMeters / searchRadiusMeters;
  if (ratio > 0.55) {
    return 'CONGELADO';
  }
  if (ratio >= 0.30) {
    return 'FRIO';
  }
  if (ratio >= 0.12) {
    return 'TIBIO';
  }
  return 'CALIENTE';
}

@Injectable({ providedIn: 'root' })
export class HaversineDistanceService {
  measure(first: GeoPosition, second: GeoPosition): ProximityResult {
    const distanceMeters = calculateDistanceMeters(first, second);
    return {
      distanceMeters,
      level: getProximityLevel(distanceMeters)
    };
  }
}
