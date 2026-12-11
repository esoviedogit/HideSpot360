import { GeoPosition } from '../../../game-room/domain/models/geo-position';
import { PlayerRole } from '../../../game-room/domain/models/player-role';
import { AvatarStyle } from '../../../../shared/domain/avatar';

export interface RadarPlayerMarker {
  id: string;
  nickname: string;
  avatarStyle: AvatarStyle;
  avatarSeed: string;
  role: PlayerRole;
  position: GeoPosition;
  closestPosition: GeoPosition | null;
  closestDistanceMeters: number | null;
}
