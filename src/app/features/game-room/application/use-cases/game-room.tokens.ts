import { InjectionToken } from '@angular/core';
import { RealtimeRoomPort } from '../../domain/ports/realtime-room.port';

export const REALTIME_ROOM_PORT = new InjectionToken<RealtimeRoomPort>('REALTIME_ROOM_PORT');
