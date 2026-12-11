import { GeoPoint } from '../../../game-room/domain/models/geo-point';
import { calculateDistanceMeters } from '../../../../shared/domain/services/geospatial-distance';

const MIN_LABEL_DISTANCE_METERS = 35;

export interface NumberedPathNode {
  point: GeoPoint;
  pathIndex: number;
  number: number;
  kind: 'start' | 'intermediate' | 'end';
}

export function selectNumberedPathNodes(points: GeoPoint[]): NumberedPathNode[] {
  if (points.length < 2) {
    return [];
  }

  const firstPoint = points[0];
  const nodes: NumberedPathNode[] = [
    { point: firstPoint, pathIndex: 0, number: 1, kind: 'start' }
  ];
  let lastLabeledPoint = firstPoint;

  for (let pathIndex = 1; pathIndex < points.length - 1; pathIndex += 1) {
    const point = points[pathIndex];
    if (calculateDistanceMeters(lastLabeledPoint, point) < MIN_LABEL_DISTANCE_METERS) {
      continue;
    }

    nodes.push({
      point,
      pathIndex,
      number: nodes.length + 1,
      kind: 'intermediate'
    });
    lastLabeledPoint = point;
  }

  const finalIndex = points.length - 1;
  nodes.push({
    point: points[finalIndex],
    pathIndex: finalIndex,
    number: nodes.length + 1,
    kind: 'end'
  });
  return nodes;
}
