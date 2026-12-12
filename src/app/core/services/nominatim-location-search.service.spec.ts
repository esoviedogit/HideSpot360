import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NominatimLocationSearchService } from './nominatim-location-search.service';

describe('NominatimLocationSearchService', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('searches Nominatim in the browser and returns valid locations', async () => {
    TestBed.configureTestingModule({
      providers: [
        NominatimLocationSearchService,
        { provide: PLATFORM_ID, useValue: 'browser' }
      ]
    });
    const service = TestBed.inject(NominatimLocationSearchService);
    const fetchSpy = spyOn(globalThis, 'fetch').and.resolveTo(
      new Response(
        JSON.stringify([
          {
            display_name: 'París, Île-de-France, France',
            lat: '48.8566',
            lon: '2.3522'
          },
          { display_name: 'invalid coordinates', lat: '999', lon: '2' }
        ]),
        { status: 200 }
      )
    );

    await expectAsync(service.search('  París, Francia  ')).toBeResolvedTo([
      {
        label: 'París, Île-de-France, France',
        lat: 48.8566,
        lng: 2.3522
      }
    ]);

    const [url, options] = fetchSpy.calls.mostRecent().args;
    expect(url).toBe(
      'https://nominatim.openstreetmap.org/search?format=jsonv2&q=Par%C3%ADs%2C%20Francia&limit=5'
    );
    expect(options?.headers).toEqual({ 'Accept-Language': 'es' });
  });

  it('does not send requests during SSR', async () => {
    TestBed.configureTestingModule({
      providers: [
        NominatimLocationSearchService,
        { provide: PLATFORM_ID, useValue: 'server' }
      ]
    });
    const service = TestBed.inject(NominatimLocationSearchService);
    const fetchSpy = spyOn(globalThis, 'fetch');

    await expectAsync(service.search('Londres')).toBeRejectedWithError(
      'La búsqueda de lugares solo está disponible en el navegador.'
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
