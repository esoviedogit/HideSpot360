import { SearchZoneService } from './search-zone.service';
import { calculateDistanceMeters } from '../../../../shared/domain/services/geospatial-distance';

describe('SearchZoneService', () => {
  const service = new SearchZoneService();

  it('keeps the hider inside the search zone across distant world locations', () => {
    const positions = [
      { lat: 7.8939, lng: -72.5078 },
      { lat: 4.711, lng: -74.0721 },
      { lat: 0, lng: 179.999 },
      { lat: 89.9, lng: 45 },
      { lat: -89.9, lng: -120 }
    ];

    for (const position of positions) {
      for (const randomValue of [0, 0.5, 0.999999]) {
        const zone = service.createZone(
          position,
          2000,
          () => randomValue
        );
        const distance = calculateDistanceMeters(position, {
          lat: zone.centerLat,
          lng: zone.centerLng
        });

        expect(distance).toBeLessThanOrEqual(zone.radiusMeters);
        expect(distance).toBeGreaterThanOrEqual(zone.radiusMeters * 0.19);
        expect(distance).toBeLessThanOrEqual(zone.radiusMeters * 0.61);
      }
    }
  });

  it('rejects invalid coordinates and radii', () => {
    expect(() => service.createZone({ lat: 91, lng: 0 }, 500)).toThrowError();
    expect(() => service.createZone({ lat: 0, lng: 181 }, 500)).toThrowError();
    expect(() => service.createZone({ lat: 0, lng: 0 }, 0)).toThrowError();
  });
});
