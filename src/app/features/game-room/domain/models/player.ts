import { GeoPosition } from './geo-position';
import { GeoPoint } from './geo-point';
import { PlayerRole } from './player-role';
import type { AvatarStyle } from '../../../../shared/domain/avatar';

export interface Player {
  id: string;
  nickname: string;
  avatarStyle: AvatarStyle;
  avatarSeed: string;
  isHost: boolean;
  role: PlayerRole | null;
  position: GeoPosition | null;
  closestPosition: GeoPosition | null;
  closestDistanceMeters: number | null;
  pathHistory: GeoPoint[];
  roundScore: number;
  totalScore: number;
}
