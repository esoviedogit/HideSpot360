import { buildAvatarUrl } from './avatar';

describe('buildAvatarUrl', () => {
  it('creates a public DiceBear SVG URL and safely encodes its seed', () => {
    expect(buildAvatarUrl('pixel-art', 'Ana María & Luis')).toBe(
      'https://api.dicebear.com/9.x/pixel-art/svg?seed=Ana%20Mar%C3%ADa%20%26%20Luis'
    );
  });
});
