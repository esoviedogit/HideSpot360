import { MapillaryStreetViewerAdapter } from './mapillary-street-viewer.adapter';

describe('MapillaryStreetViewerAdapter', () => {
  let adapter: MapillaryStreetViewerAdapter;

  beforeEach(() => {
    adapter = new MapillaryStreetViewerAdapter('test-token');
  });

  it('searches the requested area and prefers a panoramic image', async () => {
    spyOn(globalThis, 'fetch').and.resolveTo(
      new Response(
        JSON.stringify({
          data: [
            {
              id: 'flat-image',
              is_pano: false,
              geometry: { coordinates: [-72.5078, 7.8939] }
            },
            {
              id: 'panorama-image',
              is_pano: true,
              geometry: { coordinates: [-72.5077, 7.8939] }
            }
          ]
        }),
        { status: 200 }
      )
    );

    const imageId = await adapter.findRandomImageNear(7.8939, -72.5078);

    expect(imageId).toBe('panorama-image');
    const requestUrl = new URL((fetch as jasmine.Spy).calls.mostRecent().args[0] as string);
    expect(requestUrl.origin + requestUrl.pathname).toBe('https://graph.mapillary.com/images');
    expect(requestUrl.searchParams.get('access_token')).toBe('test-token');
    expect(requestUrl.searchParams.get('fields')).toBe('id,is_pano,geometry');
    const bbox = requestUrl.searchParams.get('bbox')!.split(',').map(Number);
    expect(bbox[0]).toBeLessThan(-72.5078);
    expect(bbox[1]).toBeLessThan(7.8939);
    expect(bbox[2]).toBeGreaterThan(-72.5078);
    expect(bbox[3]).toBeGreaterThan(7.8939);
    expect(requestUrl.searchParams.get('limit')).toBe('15');
  });

  it('falls back to a non-panoramic image when no panorama is available', async () => {
    spyOn(globalThis, 'fetch').and.resolveTo(
      new Response(
        JSON.stringify({
          data: [{
            id: 'regular-image',
            is_pano: false,
            geometry: { coordinates: [-72.5078, 7.8939] }
          }]
        }),
        { status: 200 }
      )
    );

    await expectAsync(adapter.findRandomImageNear(7.8939, -72.5078)).toBeResolvedTo('regular-image');
  });

  it('throws when no usable images are returned', async () => {
    spyOn(globalThis, 'fetch').and.resolveTo(
      new Response(JSON.stringify({ data: [] }), { status: 200 })
    );

    await expectAsync(adapter.findRandomImageNear(7.8939, -72.5078)).toBeRejectedWithError(
      'Mapillary found no images near the requested coordinates.'
    );
  });

  it('returns the nearest image coordinates within the requested radius', async () => {
    spyOn(globalThis, 'fetch').and.resolveTo(
      new Response(
        JSON.stringify({
          data: [
            {
              id: 'outside-radius',
              is_pano: true,
              geometry: { coordinates: [-72.49, 7.8939] }
            },
            {
              id: 'inside-radius',
              is_pano: false,
              geometry: { coordinates: [-72.5078, 7.8939] }
            }
          ]
        }),
        { status: 200 }
      )
    );

    await expectAsync(
      adapter.findNearestImageNear(7.8939, -72.5078, 300)
    ).toBeResolvedTo({
      imageId: 'inside-radius',
      lat: 7.8939,
      lng: -72.5078,
      bearing: 0
    });
  });
});
