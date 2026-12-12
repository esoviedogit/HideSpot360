import type { AvatarStyle } from '../../../../shared/domain/avatar';
import { GeoPosition } from './geo-position';
import { HighlightedSeekerPath } from './highlighted-seeker-path';
import { PlayerRole } from './player-role';

export interface TurnScoreSnapshot {
  id: string;
  nickname: string;
  avatarStyle: AvatarStyle;
  avatarSeed: string;
  role: PlayerRole | null;
  roundScore: number;
  totalScore: number;
  closestPosition: GeoPosition | null;
  closestDistanceMeters: number | null;
}

export interface LastTurnSummary {
  turnNumber: number;
  pointsEarned: number;
  exactCornerBonus: boolean;
  previousHider: TurnScoreSnapshot | null;
  turnWinner: TurnScoreSnapshot | null;
  highlightedSeekerPath: HighlightedSeekerPath | null;
  turnScores: TurnScoreSnapshot[];
  hiderPosition: GeoPosition | null;
}
