import type { AvatarStyle } from '../../../../shared/domain/avatar';
import { GeoPoint } from './geo-point';

export interface HighlightedSeekerPath {
  playerId: string;
  nickname: string;
  avatarStyle: AvatarStyle;
  avatarSeed: string;
  points: GeoPoint[];
  closestDistanceMeters: number | null;
  reason: 'CAPTURE' | 'CLOSEST_APPROACH';
}
