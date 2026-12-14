import { GeoPosition } from '../models/geo-position';
import { HidingClue } from '../models/hiding-clue';

export interface HidingCluePort {
  getHidingClue(position: GeoPosition): Promise<HidingClue>;
  getTargetPosition(imageId: string): Promise<GeoPosition | null>;
}
