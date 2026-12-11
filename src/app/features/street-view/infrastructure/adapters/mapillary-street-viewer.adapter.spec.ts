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
            { id: 'flat-image', is_pano: false },
            { id: 'panorama-image', is_pano: true }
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
    expect(requestUrl.searchParams.get('fields')).toBe('id,is_pano');
    expect(requestUrl.searchParams.get('bbox')).toBe('-72.5178,7.8839,-72.4978,7.9039');
    expect(requestUrl.searchParams.get('limit')).toBe('15');
  });

  it('falls back to a non-panoramic image when no panorama is available', async () => {
    spyOn(globalThis, 'fetch').and.resolveTo(
      new Response(JSON.stringify({ data: [{ id: 'regular-image', is_pano: false }] }), {
        status: 200
      })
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
});
