export const SEARCH_RADIUS_OPTIONS = [300, 500, 1000, 2000] as const;

export interface GameSettings {
  searchRadiusMeters: (typeof SEARCH_RADIUS_OPTIONS)[number];
  hideSeconds: number;
  seekSeconds: number;
}

export const DEFAULT_GAME_SETTINGS: GameSettings = {
  searchRadiusMeters: 500,
  hideSeconds: 60,
  seekSeconds: 180
};
