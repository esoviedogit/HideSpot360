import { GeoPosition } from '../../../game-room/domain/models/geo-position';
import { AvatarStyle } from '../../../../shared/domain/avatar';

export interface ClosestApproach {
  playerId: string;
  nickname: string;
  avatarStyle: AvatarStyle;
  avatarSeed: string;
  position: GeoPosition;
  distanceMeters: number;
}
