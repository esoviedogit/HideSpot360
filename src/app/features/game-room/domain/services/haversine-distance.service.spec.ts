import {
  calculateDistanceMeters,
  getProximityLevel,
  getProximityLevelBySearchRadius,
  getMinimumSeekerSpawnDistance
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
    expect(getProximityLevel(100)).toBe('AVISTADO');
    expect(getProximityLevel(100.1)).toBe('TIBIO');
    expect(getProximityLevel(151)).toBe('FRIO');
    expect(getProximityLevel(501)).toBe('CONGELADO');
  });

  it('classifies proximity by search radius percentages', () => {
    expect(getProximityLevelBySearchRadius(1200, 2000)).toBe('CONGELADO');
    expect(getProximityLevelBySearchRadius(900, 2000)).toBe('FRIO');
    expect(getProximityLevelBySearchRadius(400, 2000)).toBe('TIBIO');
    expect(getProximityLevelBySearchRadius(240, 2000)).toBe('TIBIO');
    expect(getProximityLevelBySearchRadius(200, 2000)).toBe('CALIENTE');
  });

  it('uses a safe minimum seeker spawn distance', () => {
    expect(getMinimumSeekerSpawnDistance(500)).toBe(225);
    expect(getMinimumSeekerSpawnDistance(200)).toBe(180);
  });
});
