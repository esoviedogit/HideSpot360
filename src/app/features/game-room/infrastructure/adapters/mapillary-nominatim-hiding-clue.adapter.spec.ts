import { TestBed } from '@angular/core/testing';
import { PLATFORM_ID } from '@angular/core';
import { MAPILLARY_TOKEN } from '../../../../core/config/mapillary-token';
import { PlatformService } from '../../../../core/services/platform.service';
import { GeoPosition } from '../../domain/models/geo-position';
import { MapillaryNominatimHidingClueAdapter } from './mapillary-nominatim-hiding-clue.adapter';

describe('MapillaryNominatimHidingClueAdapter', () => {
  let adapter: MapillaryNominatimHidingClueAdapter;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: MAPILLARY_TOKEN, useValue: 'test-mapillary-token' },
        PlatformService,
        MapillaryNominatimHidingClueAdapter
      ]
    });
    adapter = TestBed.inject(MapillaryNominatimHidingClueAdapter);
  });

  it('loads the Mapillary photo and Nominatim neighborhood concurrently', async () => {
    const position: GeoPosition = {
      imageId: 'street-image',
      lat: 4.711,
      lng: -74.0721,
      bearing: 215
    };
    const fetchSpy = spyOn(window, 'fetch').and.callFake(async (input) => {
      const url = new URL(String(input));
      if (url.hostname === 'graph.mapillary.com') {
        return new Response(
          JSON.stringify({ thumb_1024_url: 'https://images.example/hide.jpg' }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({ address: { neighbourhood: 'La Candelaria' } }),
        { status: 200 }
      );
    });

    const clue = await adapter.getHidingClue(position);

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(clue).toEqual({
      imageId: 'street-image',
      bearing: 215,
      imageUrl: 'https://images.example/hide.jpg',
      neighborhoodHint: 'La Candelaria'
    });
    const requestedUrls = fetchSpy.calls.allArgs().map(([input]) => new URL(String(input)));
    const mapillaryUrl = requestedUrls.find((url) => url.hostname === 'graph.mapillary.com')!;
    const nominatimUrl = requestedUrls.find((url) => url.hostname === 'nominatim.openstreetmap.org')!;
    expect(mapillaryUrl.searchParams.get('fields')).toBe('thumb_1024_url,thumb_2048_url');
    expect(mapillaryUrl.searchParams.get('access_token')).toBe('test-mapillary-token');
    expect(nominatimUrl.searchParams.get('lat')).toBe(String(position.lat));
    expect(nominatimUrl.searchParams.get('lon')).toBe(String(position.lng));
    expect(nominatimUrl.searchParams.get('zoom')).toBe('16');
  });

  it('keeps the clue usable if one lookup fails', async () => {
    spyOn(window, 'fetch').and.callFake(async (input) => {
      const url = new URL(String(input));
      if (url.hostname === 'graph.mapillary.com') {
        return new Response('unavailable', { status: 503 });
      }
      return new Response(JSON.stringify({ address: { suburb: 'Chapinero' } }), {
        status: 200
      });
    });
    spyOn(console, 'warn');

    const clue = await adapter.getHidingClue({
      imageId: 'street-image',
      lat: 4.65,
      lng: -74.06,
      bearing: 90
    });

    expect(clue.imageUrl).toBeNull();
    expect(clue.neighborhoodHint).toBe('Chapinero');
  });

  it('does not make network requests during server rendering', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: MAPILLARY_TOKEN, useValue: 'test-mapillary-token' },
        PlatformService,
        MapillaryNominatimHidingClueAdapter
      ]
    });
    adapter = TestBed.inject(MapillaryNominatimHidingClueAdapter);
    const fetchSpy = spyOn(window, 'fetch');

    const clue = await adapter.getHidingClue({
      imageId: 'street-image',
      lat: 7.8939,
      lng: -72.5078,
      bearing: 0
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(clue.imageUrl).toBeNull();
    expect(clue.neighborhoodHint).toBeNull();
  });
});
