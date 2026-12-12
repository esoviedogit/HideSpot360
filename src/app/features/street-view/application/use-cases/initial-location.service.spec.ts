import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { StreetViewerFacade } from './street-viewer.facade';
import { InitialLocationService } from './initial-location.service';
import { PlayerPosition } from '../../domain/models/player-position';

describe('InitialLocationService', () => {
  let service: InitialLocationService;
  let streetViewer: jasmine.SpyObj<StreetViewerFacade>;
  let geolocation: jasmine.Spy;

  beforeEach(() => {
    streetViewer = jasmine.createSpyObj<StreetViewerFacade>('StreetViewerFacade', [
      'findNearestImageNear'
    ]);

    TestBed.configureTestingModule({
      providers: [
        InitialLocationService,
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: StreetViewerFacade, useValue: streetViewer }
      ]
    });

    service = TestBed.inject(InitialLocationService);
    const browserGeolocation = navigator.geolocation;
    geolocation = spyOn(browserGeolocation, 'getCurrentPosition');
  });

  it('searches near the browser location at 400m then 1200m', async () => {
    const position: PlayerPosition = {
      imageId: 'nearby-panorama',
      lat: 4.711,
      lng: -74.0721,
      bearing: 0
    };
    geolocation.and.callFake((success: PositionCallback) => {
      success({
        coords: {
          latitude: 4.71,
          longitude: -74.07,
          accuracy: 10,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
          toJSON: () => ({})
        },
        timestamp: Date.now(),
        toJSON: () => ({})
      });
    });
    streetViewer.findNearestImageNear.and.returnValues(
      Promise.resolve(null),
      Promise.resolve(position)
    );

    await expectAsync(service.resolveInitialLocation()).toBeResolvedTo(position);

    expect(geolocation).toHaveBeenCalledWith(
      jasmine.any(Function),
      jasmine.any(Function),
      { timeout: 3500, maximumAge: 60000 }
    );
    expect(streetViewer.findNearestImageNear.calls.allArgs()).toEqual([
      [4.71, -74.07, 400],
      [4.71, -74.07, 1200]
    ]);
  });

  it('falls back to a randomized world city when geolocation is denied', async () => {
    const position: PlayerPosition = {
      imageId: 'paris-panorama',
      lat: 48.8566,
      lng: 2.3522,
      bearing: 0
    };
    geolocation.and.callFake(
      (_success: PositionCallback, error: PositionErrorCallback) =>
        error({ code: 1, message: 'denied' } as GeolocationPositionError)
    );
    spyOn(Math, 'random').and.returnValues(0, 0, 0);
    streetViewer.findNearestImageNear.and.resolveTo(position);

    await expectAsync(service.resolveInitialLocation()).toBeResolvedTo(position);

    expect(streetViewer.findNearestImageNear).toHaveBeenCalledWith(
      4.703,
      -74.0801,
      1200
    );
  });

  it('uses the host location selected in the room settings without requesting another location', async () => {
    const position: PlayerPosition = {
      imageId: 'host-nearby-panorama',
      lat: 48.8566,
      lng: 2.3522,
      bearing: 0
    };
    streetViewer.findNearestImageNear.and.resolveTo(position);

    await expectAsync(
      service.resolveStartLocation({
        mode: 'CURRENT_LOCATION',
        countryCode: null,
        searchLocation: null,
        hostLocation: { lat: 48.8566, lng: 2.3522 }
      })
    ).toBeResolvedTo(position);

    expect(geolocation).not.toHaveBeenCalled();
    expect(streetViewer.findNearestImageNear).toHaveBeenCalledWith(
      48.8566,
      2.3522,
      400
    );
  });
});
