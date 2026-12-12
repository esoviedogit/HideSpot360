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
