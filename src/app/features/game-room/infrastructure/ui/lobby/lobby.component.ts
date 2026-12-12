import { CommonModule } from '@angular/common';
import { AfterViewInit, Component, DestroyRef, ElementRef, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { PlatformService } from '../../../../../core/services/platform.service';
import { NominatimLocationSearchService } from '../../../../../core/services/nominatim-location-search.service';
import { GameSoundService } from '../../../../../core/services/game-sound.service';
import { GameRoomFacade } from '../../../application/use-cases/game-room.facade';
import {
  GameSettings,
  SEARCH_RADIUS_OPTIONS,
  START_LOCATION_COUNTRIES,
  StartLocationMode
} from '../../../domain/models/game-settings';
import type { WorldLocation } from '../../../../../shared/domain/start-location';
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
  readonly startLocationCountries = START_LOCATION_COUNTRIES;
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
  startLocationMode: StartLocationMode = 'RANDOM_WORLD';
  selectedCountryCode = START_LOCATION_COUNTRIES[0].code;
  searchLocation: WorldLocation | null = null;
  locationSearchQuery = '';
  locationSuggestions: WorldLocation[] = [];
  isSearchingLocations = false;
  locationSearchError = '';
  hostLocation: GameSettings['startLocation']['hostLocation'] = null;
  locationPermissionError = '';
  hideSeconds = 60;
  seekSeconds = 180;
  copied = false;
  copyError = '';
  private randomAvatarSeed: string | null = null;
  private viewInitialized = false;
  private shouldFocusNickname = false;
  private locationRequestId = 0;
  private locationSearchRequestId = 0;
  private locationSearchTimer?: ReturnType<typeof setTimeout>;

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
    private readonly locationSearch: NominatimLocationSearchService,
    readonly gameSound: GameSoundService,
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
    destroyRef.onDestroy(() => {
      if (this.locationSearchTimer) {
        clearTimeout(this.locationSearchTimer);
      }
      this.locationSearchRequestId += 1;
      this.locationRequestId += 1;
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

  onCountryChanged(countryCode: string): void {
    this.selectedCountryCode = countryCode;
    this.onSettingsChanged();
  }

  onLocationSearchChanged(query: string): void {
    this.locationSearchQuery = query;
    this.locationSearchError = '';
    if (this.searchLocation) {
      this.searchLocation = null;
      this.onSettingsChanged();
    }

    this.cancelLocationSearch();
    const requestId = ++this.locationSearchRequestId;
    if (query.trim().length < 3) {
      this.locationSuggestions = [];
      this.isSearchingLocations = false;
      return;
    }
    if (!this.platform.isBrowser()) {
      return;
    }

    this.locationSearchTimer = setTimeout(
      () => void this.searchLocations(query, requestId),
      1000
    );
  }

  searchLocationsNow(): void {
    if (this.locationSearchTimer) {
      clearTimeout(this.locationSearchTimer);
      this.locationSearchTimer = undefined;
    }
    const query = this.locationSearchQuery.trim();
    if (query.length >= 3 && this.platform.isBrowser()) {
      const requestId = ++this.locationSearchRequestId;
      void this.searchLocations(query, requestId);
    }
  }

  selectSearchLocation(location: WorldLocation): void {
    this.cancelLocationSearch();
    this.searchLocation = location;
    this.locationSearchQuery = location.label;
    this.locationSuggestions = [];
    this.locationSearchError = '';
    this.onSettingsChanged();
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

  onStartLocationModeChanged(mode: StartLocationMode): void {
    this.startLocationMode = mode;
    this.locationPermissionError = '';
    const requestId = ++this.locationRequestId;
    this.cancelLocationSearch();
    if (mode !== 'CURRENT_LOCATION') {
      this.hostLocation = null;
      if (mode !== 'COUNTRY') {
        this.selectedCountryCode = START_LOCATION_COUNTRIES[0].code;
      }
      if (mode !== 'CUSTOM_SEARCH') {
        this.searchLocation = null;
        this.locationSearchQuery = '';
        this.locationSuggestions = [];
        this.locationSearchError = '';
      }
      this.onSettingsChanged();
      return;
    }

    if (!this.platform.isBrowser() || !navigator.geolocation) {
      this.hostLocation = null;
      this.locationPermissionError =
        'No se obtuvo la ubicación del anfitrión; se elegirá una ciudad aleatoria.';
      this.onSettingsChanged();
      return;
    }

    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (
          requestId !== this.locationRequestId ||
          this.startLocationMode !== 'CURRENT_LOCATION'
        ) {
          return;
        }
        this.hostLocation = { lat: coords.latitude, lng: coords.longitude };
        this.onSettingsChanged();
      },
      () => {
        if (
          requestId !== this.locationRequestId ||
          this.startLocationMode !== 'CURRENT_LOCATION'
        ) {
          return;
        }
        this.hostLocation = null;
        this.locationPermissionError =
          'No se obtuvo la ubicación del anfitrión; se elegirá una ciudad aleatoria.';
        this.onSettingsChanged();
      },
      { timeout: 3500, maximumAge: 60000 }
    );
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
      seekSeconds: Number(this.seekSeconds),
      startLocation: {
        mode: this.startLocationMode,
        countryCode:
          this.startLocationMode === 'COUNTRY' ? this.selectedCountryCode : null,
        searchLocation:
          this.startLocationMode === 'CUSTOM_SEARCH' ? this.searchLocation : null,
        hostLocation:
          this.startLocationMode === 'CURRENT_LOCATION' ? this.hostLocation : null
      }
    };
  }

  private async searchLocations(query: string, requestId: number): Promise<void> {
    this.isSearchingLocations = true;
    this.locationSearchError = '';
    try {
      const results = await this.locationSearch.search(query);
      if (
        requestId === this.locationSearchRequestId &&
        this.startLocationMode === 'CUSTOM_SEARCH'
      ) {
        this.locationSuggestions = results;
      }
    } catch (error: unknown) {
      if (requestId === this.locationSearchRequestId) {
        this.locationSearchError =
          error instanceof Error ? error.message : 'No se pudo buscar ese lugar.';
      }
    } finally {
      if (requestId === this.locationSearchRequestId) {
        this.isSearchingLocations = false;
      }
    }
  }

  private cancelLocationSearch(): void {
    this.locationSearchRequestId += 1;
    if (this.locationSearchTimer) {
      clearTimeout(this.locationSearchTimer);
      this.locationSearchTimer = undefined;
    }
    this.isSearchingLocations = false;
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
