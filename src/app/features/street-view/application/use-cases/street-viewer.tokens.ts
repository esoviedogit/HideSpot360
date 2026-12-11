import { InjectionToken } from '@angular/core';
import { StreetViewerPort } from '../../domain/ports/street-viewer.port';

export const STREET_VIEWER_PORT = new InjectionToken<StreetViewerPort>('STREET_VIEWER_PORT');
