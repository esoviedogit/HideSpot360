import {
  calculateDistanceMeters,
  getProximityLevel
} from './haversine-distance.service';

describe('HaversineDistanceService', () => {
  it('calculates zero distance for matching coordinates and meters between locations', () => {
    expect(calculateDistanceMeters({ lat: 0, lng: 0 }, { lat: 0, lng: 0 })).toBe(0);
    expect(calculateDistanceMeters({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeCloseTo(
      111_195,
      -1
    );
  });

  it('maps distance thresholds to the game proximity levels', () => {
    expect(getProximityLevel(10)).toBe('ENCONTRADO');
    expect(getProximityLevel(11)).toBe('CALIENTE');
    expect(getProximityLevel(51)).toBe('TIBIO');
    expect(getProximityLevel(151)).toBe('FRIO');
    expect(getProximityLevel(501)).toBe('CONGELADO');
  });
});
