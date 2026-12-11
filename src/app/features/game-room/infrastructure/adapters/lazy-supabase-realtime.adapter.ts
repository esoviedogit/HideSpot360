import { Inject, Injectable } from '@angular/core';
import { SUPABASE_CONFIG, SupabaseConfig } from '../../../../core/config/supabase-config';
import {
  RealtimeRoomPort,
  PlayerMove,
  RoomEvent,
  RoomSnapshot
} from '../../domain/ports/realtime-room.port';
import { Player } from '../../domain/models/player';
import { RoomState } from '../../domain/models/room-state';

@Injectable()
export class LazySupabaseRealtimeAdapter implements RealtimeRoomPort {
  private adapterPromise?: Promise<RealtimeRoomPort>;
  private readonly eventHandlers = new Set<(event: RoomEvent) => void>();

  constructor(@Inject(SUPABASE_CONFIG) private readonly config: SupabaseConfig) {}

  async joinRoom(roomCode: string, player: Player): Promise<RoomSnapshot> {
    return (await this.getAdapter()).joinRoom(roomCode, player);
  }

  async leaveRoom(): Promise<void> {
    if (this.adapterPromise) {
      await (await this.adapterPromise).leaveRoom();
    }
  }

  async broadcastGameState(state: RoomState): Promise<void> {
    await (await this.getAdapter()).broadcastGameState(state);
  }

  broadcastPlayerMove(move: PlayerMove): void {
    if (!this.adapterPromise) {
      this.emitError(new Error('Primero debes unirte a una sala.'));
      return;
    }

    void this.adapterPromise.then(
      (adapter) => adapter.broadcastPlayerMove(move),
      (error: unknown) => this.emitError(this.toError(error))
    );
  }

  async broadcastCaptureAttempt(
    playerId: string,
    position: PlayerMove['position']
  ): Promise<void> {
    await (await this.getAdapter()).broadcastCaptureAttempt(playerId, position);
  }

  async updatePlayerPresence(player: Player): Promise<void> {
    await (await this.getAdapter()).updatePlayerPresence(player);
  }

  onRoomEvent(handler: (event: RoomEvent) => void): () => void {
    this.eventHandlers.add(handler);
    return () => this.eventHandlers.delete(handler);
  }

  private getAdapter(): Promise<RealtimeRoomPort> {
    if (!this.adapterPromise) {
      this.adapterPromise = import('./supabase-realtime.adapter')
        .then(({ SupabaseRealtimeAdapter }) => {
          const adapter = new SupabaseRealtimeAdapter(this.config);
          adapter.onRoomEvent((event) => {
            for (const handler of this.eventHandlers) {
              handler(event);
            }
          });
          return adapter;
        })
        .catch((error: unknown) => {
          this.adapterPromise = undefined;
          throw error;
        });
    }
    return this.adapterPromise;
  }

  private emitError(error: Error): void {
    for (const handler of this.eventHandlers) {
      handler({ type: 'error', error });
    }
  }

  private toError(error: unknown): Error {
    return error instanceof Error ? error : new Error(String(error));
  }
}
