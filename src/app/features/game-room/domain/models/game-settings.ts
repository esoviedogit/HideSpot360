export interface GameSettings {
  cityName: string;
  centerLat: number;
  centerLng: number;
  hideSeconds: number;
  seekSeconds: number;
}

export const DEFAULT_GAME_SETTINGS: GameSettings = {
  cityName: 'Cúcuta',
  centerLat: 7.8939,
  centerLng: -72.5078,
  hideSeconds: 60,
  seekSeconds: 180
};
