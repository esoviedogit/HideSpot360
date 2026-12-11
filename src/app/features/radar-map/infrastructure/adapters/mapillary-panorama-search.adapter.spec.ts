import { MapillaryPanoramaSearchAdapter } from './mapillary-panorama-search.adapter';

describe('MapillaryPanoramaSearchAdapter', () => {
  let adapter: MapillaryPanoramaSearchAdapter;

  beforeEach(() => {
    adapter = new MapillaryPanoramaSearchAdapter('test-token');
  });

  it('prefers the nearest panorama while considering closer normal images', async () => {
    spyOn(globalThis, 'fetch').and.resolveTo(
      response([
        image('normal-nearest', false, -72.5078, 7.8939),
        image('pano-nearest', true, -72.5077, 7.8939),
        image('pano-farther', true, -72.5075, 7.8939)
      ])
    );

    await expectAsync(
      adapter.findNearestPanorama(7.8939, -72.5078, 150)
    ).toBeResolvedTo({
      imageId: 'pano-nearest',
      lat: 7.8939,
      lng: -72.5077
    });

    const requestUrl = getRequestUrl(0);
    expect(requestUrl.searchParams.get('fields')).toBe('id,is_pano,geometry');
    expect(requestUrl.searchParams.get('limit')).toBe('25');
    expect(requestUrl.searchParams.get('access_token')).toBe('test-token');
    expect(requestUrl.searchParams.has('is_pano')).toBeFalse();
  });

  it('returns the closest normal street image when no panorama is available', async () => {
    spyOn(globalThis, 'fetch').and.resolveTo(
      response([
        image('normal-farther', false, -72.5075, 7.8939),
        image('normal-nearest', false, -72.5077, 7.8939)
      ])
    );

    await expectAsync(
      adapter.findNearestPanorama(7.8939, -72.5078, 150)
    ).toBeResolvedTo({
      imageId: 'normal-nearest',
      lat: 7.8939,
      lng: -72.5077
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('retries with a 450 metre search radius when no nearby images are found', async () => {
    spyOn(globalThis, 'fetch').and.returnValues(
      Promise.resolve(response([])),
      Promise.resolve(response([image('fallback-street', false, -72.5048, 7.8939)]))
    );

    await expectAsync(
      adapter.findNearestPanorama(7.8939, -72.5078, 150)
    ).toBeResolvedTo({
      imageId: 'fallback-street',
      lat: 7.8939,
      lng: -72.5048
    });

    expect(fetch).toHaveBeenCalledTimes(2);
    const firstBbox = getRequestUrl(0).searchParams.get('bbox')!.split(',').map(Number);
    const fallbackBbox = getRequestUrl(1).searchParams.get('bbox')!.split(',').map(Number);
    expect(fallbackBbox[2] - fallbackBbox[0]).toBeGreaterThan(firstBbox[2] - firstBbox[0]);
  });

  it('rejects after both search radii contain no usable images', async () => {
    spyOn(globalThis, 'fetch').and.returnValues(
      Promise.resolve(response([])),
      Promise.resolve(response([]))
    );

    await expectAsync(
      adapter.findNearestPanorama(7.8939, -72.5078, 150)
    ).toBeRejectedWithError('No se encontró una imagen de calle en un radio de 450 m.');
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

function image(id: string, isPano: boolean, lng: number, lat: number): object {
  return {
    id,
    is_pano: isPano,
    geometry: { type: 'Point', coordinates: [lng, lat] }
  };
}

function response(data: object[]): Response {
  return new Response(JSON.stringify({ data }), { status: 200 });
}

function getRequestUrl(call: number): URL {
  return new URL((fetch as jasmine.Spy).calls.argsFor(call)[0] as string);
}
