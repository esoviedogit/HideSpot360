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
  signal
} from '@angular/core';
import { PlatformService } from '../../../../core/services/platform.service';
import { GamePhase } from '../../../game-room/domain/models/game-phase';
import { GeoPosition } from '../../../game-room/domain/models/geo-position';
import { PlayerRole } from '../../../game-room/domain/models/player-role';
import { RadarMapFacade } from '../../application/radar-map.facade';
import { PANORAMA_SEARCH_PORT } from '../../application/radar-map.tokens';
import { ClosestApproach } from '../../domain/models/closest-approach';
import { PanoramaLocation } from '../../domain/models/panorama-location';
import { RadarPlayerMarker } from '../../domain/models/radar-player-marker';
import { RadarMapPort } from '../../domain/ports/radar-map.port';
import { MapillaryPanoramaSearchAdapter } from '../adapters/mapillary-panorama-search.adapter';
import { buildAvatarUrl } from '../../../../shared/domain/avatar';

const DEFAULT_CENTER: GeoPosition = { lat: 7.8939, lng: -72.5078 };
const SEARCH_AREA_RADIUS_METERS = 1500;

@Component({
  selector: 'app-radar-map',
  standalone: true,
  imports: [CommonModule],
  host: {
    ngSkipHydration: 'true',
    '[class.result-map]': "phase === 'FINISHED'"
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
    this.mapContainerElement = element;
    this.initializeMapIfReady();
  }

  @Input() phase: GamePhase = 'LOBBY';
  @Input() role: PlayerRole | null = null;
  @Input() center: GeoPosition = DEFAULT_CENTER;
  @Input() players: RadarPlayerMarker[] = [];
  @Input() hidingSpot: GeoPosition | null = null;
  @Input() winnerRole: PlayerRole | null = null;
  @Input() canNavigate = false;

  @Output() locationSelected = new EventEmitter<PanoramaLocation>();

  readonly expanded = signal(false);
  readonly isSearching = signal(false);
  readonly error = signal<string | null>(null);

  private map?: RadarMapPort;
  private mapContainerElement?: HTMLDivElement;
  private resizeObserver?: ResizeObserver;
  private selectedPanoramaTimer?: ReturnType<typeof setTimeout>;
  private viewReady = false;
  private isInitializing = false;
  private destroyed = false;

  constructor(
    private readonly radarMap: RadarMapFacade,
    private readonly platform: PlatformService,
    private readonly errorHandler: ErrorHandler
  ) {}

  get isExpanded(): boolean {
    return this.phase === 'FINISHED' || this.expanded();
  }

  ngAfterViewInit(): void {
    this.viewReady = true;
    this.initializeMapIfReady();
  }

  ngOnChanges(_changes: SimpleChanges): void {
    this.updateMap();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.resizeObserver?.disconnect();
    if (this.selectedPanoramaTimer) {
      clearTimeout(this.selectedPanoramaTimer);
    }
    this.map?.destroy();
    this.map = undefined;
  }

  toggleExpanded(): void {
    this.expanded.update((value) => !value);
    this.scheduleMapResize();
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
        this.center,
        (position) => void this.onLocationClicked(position)
      );
      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(() => this.map?.updateSize());
        this.resizeObserver.observe(container);
      }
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

    const finished = this.phase === 'FINISHED';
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
    this.map.setPlayers(finished ? [] : this.players);
    this.map.setSearchArea(
      this.phase === 'SEEKING' && this.role === 'SEEKER' ? this.center : null,
      SEARCH_AREA_RADIUS_METERS
    );
    const hider = finished ? this.players.find((player) => player.role === 'HIDER') : undefined;
    this.map.setHidingSpot(
      finished ? this.hidingSpot : null,
      this.winnerRole === 'HIDER' ? 'green' : 'red',
      hider ? buildAvatarUrl(hider.avatarStyle, hider.avatarSeed || hider.nickname) : undefined
    );
    this.map.setClosestApproaches(approaches, finished ? this.hidingSpot : null);
  }

  private async onLocationClicked(position: GeoPosition): Promise<void> {
    if (!this.canNavigate || this.isSearching()) {
      return;
    }

    this.error.set(null);
    if (this.selectedPanoramaTimer) {
      clearTimeout(this.selectedPanoramaTimer);
      this.selectedPanoramaTimer = undefined;
    }
    this.map?.setSelectedPanorama(null);
    this.isSearching.set(true);
    try {
      const panorama = await this.radarMap.findNearestPanorama(
        position.lat,
        position.lng,
        150
      );
      this.map?.setSelectedPanorama(panorama);
      this.selectedPanoramaTimer = setTimeout(() => {
        this.map?.setSelectedPanorama(null);
        this.selectedPanoramaTimer = undefined;
      }, 5000);
      this.locationSelected.emit(panorama);
    } catch (error: unknown) {
      this.error.set(error instanceof Error ? error.message : 'Falló la búsqueda de panoramas.');
    } finally {
      this.isSearching.set(false);
    }
  }
}
