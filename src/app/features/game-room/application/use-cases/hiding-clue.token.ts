import { InjectionToken } from '@angular/core';
import { HidingCluePort } from '../../domain/ports/hiding-clue.port';

export const HIDING_CLUE_PORT = new InjectionToken<HidingCluePort>('HIDING_CLUE_PORT');
