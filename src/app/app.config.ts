import { ApplicationConfig, provideZoneChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';

import { routes } from './app.routes';
import { provideClientHydration, withEventReplay } from '@angular/platform-browser';
import { REALTIME_ROOM_PORT } from './features/game-room/application/use-cases/game-room.tokens';
import { LazySupabaseRealtimeAdapter } from './features/game-room/infrastructure/adapters/lazy-supabase-realtime.adapter';
import { HIDING_CLUE_PORT } from './features/game-room/application/use-cases/hiding-clue.token';
import { MapillaryNominatimHidingClueAdapter } from './features/game-room/infrastructure/adapters/mapillary-nominatim-hiding-clue.adapter';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes),
    provideClientHydration(withEventReplay()),
    { provide: REALTIME_ROOM_PORT, useClass: LazySupabaseRealtimeAdapter },
    { provide: HIDING_CLUE_PORT, useClass: MapillaryNominatimHidingClueAdapter }
  ]
};
