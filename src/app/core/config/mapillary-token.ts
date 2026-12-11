import { InjectionToken } from '@angular/core';
import { environment } from '../../../environments/environment';

export const MAPILLARY_TOKEN = new InjectionToken<string>('MAPILLARY_TOKEN', {
  providedIn: 'root',
  factory: () => environment.mapillaryToken
});
