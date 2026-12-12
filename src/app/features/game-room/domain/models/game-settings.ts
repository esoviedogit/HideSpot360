import { DEFAULT_START_LOCATION_SELECTION } from '../../../../shared/domain/start-location';
import type { StartLocationSelection } from '../../../../shared/domain/start-location';

export {
  START_LOCATION_COUNTRIES
} from '../../../../shared/domain/start-location';
export type {
  StartLocationMode,
  StartLocationSelection
} from '../../../../shared/domain/start-location';

export const SEARCH_RADIUS_OPTIONS = [300, 500, 1000, 2000] as const;

export interface GameSettings {
  searchRadiusMeters: (typeof SEARCH_RADIUS_OPTIONS)[number];
  hideSeconds: number;
  seekSeconds: number;
  startLocation: StartLocationSelection;
}

export const DEFAULT_GAME_SETTINGS: GameSettings = {
  searchRadiusMeters: 500,
  hideSeconds: 60,
  seekSeconds: 180,
  startLocation: DEFAULT_START_LOCATION_SELECTION
};
