import { CommonModule } from '@angular/common';
import { AfterViewInit, Component, DestroyRef, ElementRef, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { PlatformService } from '../../../../../core/services/platform.service';
import { GameRoomFacade } from '../../../application/use-cases/game-room.facade';
import {
  GameSettings,
  SEARCH_RADIUS_OPTIONS
} from '../../../domain/models/game-settings';
import {
  AvatarStyle,
  buildAvatarUrl,
  DEFAULT_AVATAR_STYLE
} from '../../../../../shared/domain/avatar';

@Component({
  selector: 'app-lobby',
  imports: [CommonModule, FormsModule],
  templateUrl: './lobby.component.html',
  styleUrl: './lobby.component.scss'
})
export class LobbyComponent implements AfterViewInit {
  @ViewChild('nicknameInput') private nicknameInput?: ElementRef<HTMLInputElement>;

  readonly searchRadiusOptions = SEARCH_RADIUS_OPTIONS;
  readonly avatarStyles = [
    { value: 'adventurer', label: 'Explorador' },
    { value: 'pixel-art', label: 'Pixel Art' },
    { value: 'bottts', label: 'Robot' },
    { value: 'fun-emoji', label: 'Emoji' }
  ] as const satisfies readonly { value: AvatarStyle; label: string }[];
  avatarStyle: AvatarStyle = DEFAULT_AVATAR_STYLE;
  nickname = '';
  roomCodeInput = '';
  searchRadiusMeters: GameSettings['searchRadiusMeters'] = 500;
  hideSeconds = 60;
  seekSeconds = 180;
  copied = false;
  copyError = '';
  private randomAvatarSeed: string | null = null;
  private viewInitialized = false;
  private shouldFocusNickname = false;

  get avatarSeed(): string {
    return this.randomAvatarSeed ?? (this.nickname.trim() || 'HideSpot360');
  }

  get avatarPreviewUrl(): string {
    return buildAvatarUrl(this.avatarStyle, this.avatarSeed);
  }

  constructor(
    readonly gameRoom: GameRoomFacade,
    route: ActivatedRoute,
    private readonly platform: PlatformService,
    destroyRef: DestroyRef
  ) {
    route.queryParamMap.pipe(takeUntilDestroyed(destroyRef)).subscribe((params) => {
      const code = params.get('room');
      if (code === null) {
        return;
      }

      this.roomCodeInput = this.normalizeRoomCode(code);
      this.shouldFocusNickname = this.roomCodeInput.length > 0;
      this.focusNicknameIfReady();
    });
  }

  ngAfterViewInit(): void {
    this.viewInitialized = true;
    this.focusNicknameIfReady();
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

  onRoomCodeInputChange(code: string): void {
    this.roomCodeInput = this.normalizeRoomCode(code);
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
      searchRadiusMeters: this.searchRadiusMeters,
      hideSeconds: Number(this.hideSeconds),
      seekSeconds: Number(this.seekSeconds)
    };
  }

  private normalizeRoomCode(code: string): string {
    return code.trim().replace(/\s+/g, '').toUpperCase();
  }

  private focusNicknameIfReady(): void {
    if (
      !this.shouldFocusNickname ||
      !this.viewInitialized ||
      !this.platform.isBrowser()
    ) {
      return;
    }

    this.shouldFocusNickname = false;
    requestAnimationFrame(() => this.nicknameInput?.nativeElement.focus());
  }
}
