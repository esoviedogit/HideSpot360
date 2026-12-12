import { CommonModule } from '@angular/common';
import {
  AfterViewInit,
  Component,
  ElementRef,
  ErrorHandler,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  ViewChild,
  effect,
  signal
} from '@angular/core';
import { PlatformService } from '../../../../core/services/platform.service';
import { GamePhase } from '../../../game-room/domain/models/game-phase';
import { GeoPosition } from '../../../game-room/domain/models/geo-position';
import { PlayerRole } from '../../../game-room/domain/models/player-role';
import { SearchZone } from '../../../game-room/domain/models/search-zone';
import { calculateDistanceMeters } from '../../../../shared/domain/services/geospatial-distance';
import { RadarMapFacade } from '../../application/radar-map.facade';
import { PANORAMA_SEARCH_PORT } from '../../application/radar-map.tokens';
import { ClosestApproach } from '../../domain/models/closest-approach';
import { HighlightedSeekerPath } from '../../../game-room/domain/models/highlighted-seeker-path';
import { PanoramaLocation } from '../../domain/models/panorama-location';
import { RadarPlayerMarker } from '../../domain/models/radar-player-marker';
import { RadarMapPort } from '../../domain/ports/radar-map.port';
import { MapillaryPanoramaSearchAdapter } from '../adapters/mapillary-panorama-search.adapter';
import { buildAvatarUrl } from '../../../../shared/domain/avatar';

@Component({
  selector: 'app-radar-map',
  standalone: true,
  imports: [CommonModule],
  host: {
    ngSkipHydration: 'true',
    '[class.result-map]': "phase === 'FINISHED' || phase === 'TURN_SUMMARY'"
  },
  templateUrl: './radar-map.component.html',
  styleUrl: './radar-map.component.scss',
  providers: [
    RadarMapFacade,
    { provide: PANORAMA_SEARCH_PORT, useClass: MapillaryPanoramaSearchAdapter }
  ]
})
export class RadarMapComponent implements AfterViewInit, OnChanges, OnDestroy {
  @ViewChild('mapContainer', { static: false })
  set mapContainer(ref: ElementRef<HTMLDivElement> | undefined) {
    const element = ref?.nativeElement;
    if (element === this.mapContainerElement) {
      return;
    }

    this.resizeObserver?.disconnect();
    this.resizeObserver = undefined;
    this.map?.destroy();
    this.map = undefined;
    this.mapReady.set(false);
    this.mapContainerElement = element;
    this.initializeMapIfReady();
  }

  @Input() phase: GamePhase = 'LOBBY';
  @Input() role: PlayerRole | null = null;
  @Input() initialCenter: GeoPosition | null = null;
  @Input() activeSearchZone: SearchZone | null = null;
  @Input() players: RadarPlayerMarker[] = [];
  @Input() localPlayerId: string | null = null;
  @Input() hidingSpot: GeoPosition | null = null;
  @Input() winnerRole: PlayerRole | null = null;
  @Input() canNavigate = false;
  @Input() spottedHiderPosition: GeoPosition | null = null;
  @Input() hiderAvatarUrl?: string;
  @Input() highlightedSeekerPath: HighlightedSeekerPath | null = null;

  @Output() locationSelected = new EventEmitter<PanoramaLocation>();
  @Output() captureRequested = new EventEmitter<void>();

  readonly expanded = signal(false);
  readonly isSearching = signal(false);
  readonly error = signal<string | null>(null);

  private map?: RadarMapPort;
  private mapContainerElement?: HTMLDivElement;
  private resizeObserver?: ResizeObserver;
  private selectedClickTimer?: ReturnType<typeof setTimeout>;
  private selectedPanoramaTimer?: ReturnType<typeof setTimeout>;
  private selectedPlayerDisplayPosition: GeoPosition | null = null;
  private viewReady = false;
  private isInitializing = false;
  private destroyed = false;
  private readonly mapReady = signal(false);
  private readonly phaseState = signal<GamePhase>('LOBBY');
  private readonly searchZoneState = signal<SearchZone | null>(null);

  constructor(
    private readonly radarMap: RadarMapFacade,
    private readonly platform: PlatformService,
    private readonly errorHandler: ErrorHandler
  ) {
    effect(() => {
      const phase = this.phaseState();
      const zone = this.searchZoneState();
      if (this.mapReady()) {
        this.map?.setSearchZone(phase === 'SEEKING' ? zone : null);
      }
    });
  }

  get isExpanded(): boolean {
    return this.phase === 'FINISHED' || this.phase === 'TURN_SUMMARY' || this.expanded();
  }

  ngAfterViewInit(): void {
    this.viewReady = true;
    this.initializeMapIfReady();
  }

  ngOnChanges(_changes: SimpleChanges): void {
    this.phaseState.set(this.phase);
    this.searchZoneState.set(this.activeSearchZone);
    if (
      _changes['initialCenter'] &&
      this.initialCenter &&
      Number.isFinite(this.initialCenter.lat) &&
      Number.isFinite(this.initialCenter.lng) &&
      this.map
    ) {
      this.map.setCenter(this.initialCenter);
    }
    this.initializeMapIfReady();
    if (
      (this.phase !== 'SEEKING' || this.role !== 'SEEKER') &&
      this.selectedPlayerDisplayPosition
    ) {
      this.clearSelectedPanorama();
    }
    this.updateMap();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.mapReady.set(false);
    this.resizeObserver?.disconnect();
    if (this.selectedPanoramaTimer) {
      clearTimeout(this.selectedPanoramaTimer);
    }
    if (this.selectedClickTimer) {
      clearTimeout(this.selectedClickTimer);
    }
    this.map?.destroy();
    this.map = undefined;
  }

  toggleExpanded(): void {
    this.map?.updateSize();
    this.expanded.update((value) => !value);
    this.scheduleMapResize();
  }

  recenterView(): void {
    const localPlayer = this.players.find((player) => player.id === this.localPlayerId);
    const playerPosition =
      localPlayer?.position ??
      (this.initialCenter &&
      Number.isFinite(this.initialCenter.lat) &&
      Number.isFinite(this.initialCenter.lng)
        ? this.initialCenter
        : null);
    this.map?.updateSize();
    this.map?.focusView(this.activeSearchZone, playerPosition);
  }

  private initializeMapIfReady(): void {
    const container = this.mapContainerElement;
    if (
      !this.viewReady ||
      !this.platform.isBrowser() ||
      !container ||
      this.destroyed ||
      this.map ||
      this.isInitializing
    ) {
      return;
    }

    this.isInitializing = true;
    void this.initializeMap(container).finally(() => {
      this.isInitializing = false;
      if (this.mapContainerElement !== container) {
        this.initializeMapIfReady();
      }
    });
  }

  private async initializeMap(container: HTMLDivElement): Promise<void> {
    try {
      const { OpenLayersMapAdapter } = await import('../adapters/openlayers-map.adapter');
      if (
        this.destroyed ||
        this.mapContainerElement !== container ||
        !container.isConnected
      ) {
        return;
      }

      this.map = new OpenLayersMapAdapter();
      this.map.initialize(
        container,
        this.initialCenter,
        (position) => void this.onLocationClicked(position),
        () => this.captureRequested.emit()
      );
      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(() => this.map?.updateSize());
        this.resizeObserver.observe(container);
      }
      this.mapReady.set(true);
      this.updateMap();
      this.scheduleMapResize();
    } catch (error: unknown) {
      console.error('Error real al inicializar el mapa OpenLayers:', error);
      this.error.set('No se pudo cargar el mapa.');
      this.errorHandler.handleError(error);
      this.resizeObserver?.disconnect();
      this.resizeObserver = undefined;
      this.map?.destroy();
      this.map = undefined;
    }
  }

  private scheduleMapResize(): void {
    requestAnimationFrame(() => {
      this.map?.updateSize();
      requestAnimationFrame(() => this.map?.updateSize());
    });
  }

  private updateMap(): void {
    if (!this.map) {
      return;
    }

    const finished = this.phase === 'FINISHED' || this.phase === 'TURN_SUMMARY';
    const approaches: ClosestApproach[] = finished
      ? this.players.flatMap((player) => {
          if (
            player.role !== 'SEEKER' ||
            player.closestPosition === null ||
            player.closestDistanceMeters === null
          ) {
            return [];
          }
          return [{
            playerId: player.id,
            nickname: player.nickname,
            avatarStyle: player.avatarStyle,
            avatarSeed: player.avatarSeed,
            position: player.closestPosition,
            distanceMeters: player.closestDistanceMeters
          }];
        })
      : [];
    const hider = finished ? this.players.find((player) => player.role === 'HIDER') : undefined;
    const showHidingSpot =
      finished ||
      (this.phase === 'SEEKING' && this.role === 'HIDER' && this.hidingSpot !== null);
    this.map.setSpottedHider(
      this.phase === 'SEEKING' && this.role === 'SEEKER'
        ? this.spottedHiderPosition
        : null,
      this.hiderAvatarUrl
    );
    this.map.setHidingSpot(
      showHidingSpot ? this.hidingSpot : null,
      this.winnerRole === 'HIDER' || (this.phase === 'SEEKING' && this.role === 'HIDER')
        ? 'green'
        : 'red',
      hider
        ? buildAvatarUrl(hider.avatarStyle, hider.avatarSeed || hider.nickname)
        : this.hiderAvatarUrl
    );
    const mapPlayers = finished
      ? []
      : this.players.map((player) =>
          player.id === this.localPlayerId && this.selectedPlayerDisplayPosition
            ? {
                ...player,
                position: {
                  ...player.position,
                  lat: this.selectedPlayerDisplayPosition.lat,
                  lng: this.selectedPlayerDisplayPosition.lng
                }
              }
            : player
        );
    const localPlayer = mapPlayers.find((player) => player.id === this.localPlayerId);
    this.map.setPlayers(
      localPlayer
        ? [localPlayer, ...mapPlayers.filter((player) => player.id !== localPlayer.id)]
        : mapPlayers
    );
    this.map.setClosestApproaches(approaches, finished ? this.hidingSpot : null);
    this.map.setHighlightedSeekerPath(
      finished ? this.highlightedSeekerPath : null,
      finished ? this.hidingSpot : null
    );
  }

  private async onLocationClicked(position: GeoPosition): Promise<void> {
    if (!this.canNavigate || this.isSearching()) {
      return;
    }

    if (this.isSeekerOutsideSearchZone(position)) {
      this.error.set('Busca dentro del perímetro marcado');
      return;
    }

    this.error.set(null);
    if (this.selectedPanoramaTimer) {
      clearTimeout(this.selectedPanoramaTimer);
      this.selectedPanoramaTimer = undefined;
    }
    if (this.selectedClickTimer) {
      clearTimeout(this.selectedClickTimer);
      this.selectedClickTimer = undefined;
    }
    this.selectedPlayerDisplayPosition = null;
    this.updateMap();
    this.map?.setSelectedPanorama(null);
    this.isSearching.set(true);
    try {
      const panorama = await this.radarMap.findNearestPanorama(
        position.lat,
        position.lng,
        150
      );
      if (this.isSeekerOutsideSearchZone(panorama)) {
        this.error.set('No se encontró una imagen dentro del perímetro marcado.');
        return;
      }
      this.selectedPlayerDisplayPosition = position;
      this.updateMap();
      this.map?.setSelectedPanorama(panorama, position);
      this.selectedClickTimer = setTimeout(() => {
        this.map?.setSelectedPanorama(position);
        this.selectedClickTimer = undefined;
      }, 1500);
      this.selectedPanoramaTimer = setTimeout(() => {
        this.map?.setSelectedPanorama(null);
        this.selectedPlayerDisplayPosition = null;
        this.selectedPanoramaTimer = undefined;
        this.updateMap();
      }, 5000);
      this.locationSelected.emit(panorama);
    } catch (error: unknown) {
      this.error.set(error instanceof Error ? error.message : 'Falló la búsqueda de panoramas.');
    } finally {
      this.isSearching.set(false);
    }
  }

  private clearSelectedPanorama(): void {
    if (this.selectedPanoramaTimer) {
      clearTimeout(this.selectedPanoramaTimer);
      this.selectedPanoramaTimer = undefined;
    }
    if (this.selectedClickTimer) {
      clearTimeout(this.selectedClickTimer);
      this.selectedClickTimer = undefined;
    }
    this.selectedPlayerDisplayPosition = null;
    this.map?.setSelectedPanorama(null);
  }

  private isSeekerOutsideSearchZone(position: GeoPosition): boolean {
    if (
      this.phase !== 'SEEKING' ||
      this.role !== 'SEEKER' ||
      !this.activeSearchZone
    ) {
      return false;
    }
    const zone = this.activeSearchZone;
    return (
      calculateDistanceMeters(position, {
        lat: zone.centerLat,
        lng: zone.centerLng
      }) > zone.radiusMeters
    );
  }

}
