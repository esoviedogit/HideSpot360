import { CommonModule } from '@angular/common';
import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { PlatformService } from '../../../../../core/services/platform.service';
import { GameRoomFacade } from '../../../application/use-cases/game-room.facade';
import { GameSettings } from '../../../domain/models/game-settings';
import {
  AvatarStyle,
  buildAvatarUrl,
  DEFAULT_AVATAR_STYLE
} from '../../../../../shared/domain/avatar';

interface CityOption {
  name: string;
  centerLat: number;
  centerLng: number;
}

const CITIES: CityOption[] = [
  { name: 'Cúcuta', centerLat: 7.8939, centerLng: -72.5078 },
  { name: 'Bogotá', centerLat: 4.711, centerLng: -74.0721 },
  { name: 'Medellín', centerLat: 6.2442, centerLng: -75.5812 }
];

@Component({
  selector: 'app-lobby',
  imports: [CommonModule, FormsModule],
  templateUrl: './lobby.component.html',
  styleUrl: './lobby.component.scss'
})
export class LobbyComponent {
  readonly cities = CITIES;
  readonly avatarStyles = [
    { value: 'adventurer', label: 'Explorador' },
    { value: 'pixel-art', label: 'Pixel Art' },
    { value: 'bottts', label: 'Robot' },
    { value: 'fun-emoji', label: 'Emoji' }
  ] as const satisfies readonly { value: AvatarStyle; label: string }[];
  avatarStyle: AvatarStyle = DEFAULT_AVATAR_STYLE;
  nickname = '';
  roomCodeInput = '';
  selectedCity = CITIES[0];
  hideSeconds = 60;
  seekSeconds = 180;
  copied = false;
  copyError = '';
  private randomAvatarSeed: string | null = null;

  get avatarSeed(): string {
    return this.randomAvatarSeed ?? (this.nickname.trim() || 'HideSpot360');
  }

  get avatarPreviewUrl(): string {
    return buildAvatarUrl(this.avatarStyle, this.avatarSeed);
  }

  constructor(
    readonly gameRoom: GameRoomFacade,
    route: ActivatedRoute,
    private readonly platform: PlatformService
  ) {
    this.roomCodeInput = route.snapshot.queryParamMap.get('room')?.toUpperCase() ?? '';
  }

  createRoom(): void {
    void this.gameRoom.createRoom(
      this.nickname,
      this.settings(),
      this.avatarStyle,
      this.avatarSeed
    );
  }

  joinRoom(): void {
    void this.gameRoom.joinRoom(
      this.roomCodeInput,
      this.nickname,
      this.avatarStyle,
      this.avatarSeed
    );
  }

  selectAvatarStyle(style: AvatarStyle): void {
    this.avatarStyle = style;
  }

  regenerateAvatarSeed(): void {
    this.randomAvatarSeed =
      globalThis.crypto?.randomUUID?.() ??
      `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  }

  avatarUrl(style: AvatarStyle, seed: string): string {
    return buildAvatarUrl(style, seed);
  }

  onSettingsChanged(): void {
    if (this.gameRoom.isHost()) {
      this.gameRoom.updateSettings(this.settings());
    }
  }

  async copyInvitation(): Promise<void> {
    if (!this.platform.isBrowser() || !this.gameRoom.roomCode()) {
      return;
    }

    try {
      const inviteUrl = new URL(window.location.href);
      inviteUrl.searchParams.set('room', this.gameRoom.roomCode());
      await navigator.clipboard.writeText(inviteUrl.toString());
      this.copyError = '';
      this.copied = true;
      window.setTimeout(() => (this.copied = false), 1800);
    } catch {
      this.copyError = 'No se pudo copiar el enlace. Copia el código de sala manualmente.';
    }
  }

  private settings(): GameSettings {
    return {
      cityName: this.selectedCity.name,
      centerLat: this.selectedCity.centerLat,
      centerLng: this.selectedCity.centerLng,
      hideSeconds: Number(this.hideSeconds),
      seekSeconds: Number(this.seekSeconds)
    };
  }
}
