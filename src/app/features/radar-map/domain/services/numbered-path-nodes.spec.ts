import { selectNumberedPathNodes } from './numbered-path-nodes';

describe('selectNumberedPathNodes', () => {
  it('labels the start, spaced intermediate points, and the final point in order', () => {
    const points = [
      { lat: 0, lng: 0 },
      { lat: 0.0001, lng: 0 },
      { lat: 0.0003, lng: 0 },
      { lat: 0.0004, lng: 0 },
      { lat: 0.0006, lng: 0 },
      { lat: 0.0008, lng: 0 },
      { lat: 0.00081, lng: 0 }
    ];

    const nodes = selectNumberedPathNodes(points);

    expect(nodes.map((node) => [node.pathIndex, node.number, node.kind])).toEqual([
      [0, 1, 'start'],
      [3, 2, 'intermediate'],
      [5, 3, 'intermediate'],
      [6, 4, 'end']
    ]);
  });

  it('keeps the final point even when it is closer than 35 meters to the previous label', () => {
    const nodes = selectNumberedPathNodes([
      { lat: 0, lng: 0 },
      { lat: 0.00001, lng: 0 }
    ]);

    expect(nodes.map((node) => node.number)).toEqual([1, 2]);
    expect(nodes[1].kind).toBe('end');
  });
});
