import { AfterViewInit, Component, ElementRef, ErrorHandler, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges, ViewChild } from '@angular/core';
import { PlatformService } from '../../../../core/services/platform.service';
import { StreetViewerFacade } from '../../application/use-cases/street-viewer.facade';
import { STREET_VIEWER_PORT } from '../../application/use-cases/street-viewer.tokens';
import { PlayerPosition } from '../../domain/models/player-position';
import { SearchZone } from '../../../game-room/domain/models/search-zone';
import { MapillaryStreetViewerAdapter } from '../adapters/mapillary-street-viewer.adapter';

const DEFAULT_LOCATION = { lat: 7.1259, lng: -73.11895 };

@Component({
  selector: 'app-street-viewer',
  imports: [],
  host: { ngSkipHydration: 'true' },
  templateUrl: './street-viewer.component.html',
  styleUrl: './street-viewer.component.scss',
  providers: [
    StreetViewerFacade,
    { provide: STREET_VIEWER_PORT, useClass: MapillaryStreetViewerAdapter }
  ]
})
export class StreetViewerComponent implements AfterViewInit, OnChanges, OnDestroy {
  @ViewChild('mlyContainer', { static: true }) container!: ElementRef<HTMLDivElement>;

  @Input() initialImageId?: string;
  @Input() initialLocation: Pick<PlayerPosition, 'lat' | 'lng'> = DEFAULT_LOCATION;
  @Input() targetPosition: PlayerPosition | null = null;
  @Input() seekerSearchZone: SearchZone | null = null;
  @Input() seekerTurnIndex = 0;
  @Input() navigationLocked = false;

  @Output() positionChanged = new EventEmitter<PlayerPosition>();
  private viewReady = false;
  private viewerInitialized = false;
  private viewerLocation = DEFAULT_LOCATION;
  private locationUpdates = Promise.resolve();
  private lastTeleportKey: string | null = null;
  private teleportGeneration = 0;

  constructor(
    private readonly streetViewer: StreetViewerFacade,
    private readonly platform: PlatformService,
    private readonly errorHandler: ErrorHandler
  ) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['seekerSearchZone'] && !this.seekerSearchZone) {
      this.teleportGeneration += 1;
    }

    if (
      this.viewReady &&
      this.viewerInitialized &&
      this.platform.isBrowser() &&
      (changes['seekerSearchZone'] || changes['seekerTurnIndex']) &&
      this.seekerSearchZone
    ) {
      void this.teleportToSearchZone(this.seekerSearchZone, this.seekerTurnIndex);
    } else if (
      this.viewReady &&
      this.viewerInitialized &&
      this.platform.isBrowser() &&
      changes['targetPosition'] &&
      this.targetPosition?.imageId
    ) {
      void this.moveToTargetImage();
    } else if (
      this.viewReady &&
      this.viewerInitialized &&
      changes['initialLocation'] &&
      this.platform.isBrowser() &&
      this.hasLocationChanged()
    ) {
      this.moveToInputLocation();
    }
    if (this.viewerInitialized && changes['navigationLocked']) {
      this.streetViewer.setNavigationLocked(this.navigationLocked);
    }
  }

  ngAfterViewInit(): void {
    this.viewReady = true;
    if (!this.platform.isBrowser()) {
      return;
    }

    const openedLocation = this.initialLocation;
    this.viewerLocation = openedLocation;
    void this.streetViewer
      .open(
        this.container.nativeElement,
        this.initialImageId,
        (position) => this.positionChanged.emit(position),
        openedLocation
      )
      .then(async () => {
        this.viewerInitialized = true;
        this.streetViewer.setNavigationLocked(this.navigationLocked);
        if (this.seekerSearchZone) {
          await this.teleportToSearchZone(
            this.seekerSearchZone,
            this.seekerTurnIndex
          );
          return;
        }
        if (this.targetPosition?.imageId) {
          await this.moveToTargetImage();
          return;
        }
        if (this.hasLocationChanged()) {
          await this.moveToInputLocation();
        }
      })
      .catch((error: unknown) => this.errorHandler.handleError(error));
  }

  ngOnDestroy(): void {
    this.streetViewer.close();
  }

  private hasLocationChanged(): boolean {
    return (
      this.initialLocation.lat !== this.viewerLocation.lat ||
      this.initialLocation.lng !== this.viewerLocation.lng
    );
  }

  private async moveToInputLocation(): Promise<void> {
    const location = { ...this.initialLocation };
    this.viewerLocation = location;
    this.locationUpdates = this.locationUpdates.then(async () => {
      try {
        await this.streetViewer.moveToLocation(location.lat, location.lng);
      } catch (error: unknown) {
        this.errorHandler.handleError(error);
      }
    });
    await this.locationUpdates;
  }

  private async moveToTargetImage(): Promise<void> {
    const imageId = this.targetPosition?.imageId;
    if (!imageId) {
      return;
    }

    this.locationUpdates = this.locationUpdates.then(async () => {
      try {
        await this.streetViewer.moveToImage(imageId);
      } catch (error: unknown) {
        this.errorHandler.handleError(error);
      }
    });
    await this.locationUpdates;
  }

  private async teleportToSearchZone(zone: SearchZone, turnIndex: number): Promise<void> {
    const searchKey = `${turnIndex}:${zone.centerLat}:${zone.centerLng}:${zone.radiusMeters}`;
    if (searchKey === this.lastTeleportKey) {
      return;
    }
    this.lastTeleportKey = searchKey;
    const generation = ++this.teleportGeneration;
    const initialRadius = Math.min(300, zone.radiusMeters);
    const expandedRadius = zone.radiusMeters * 1.5;

    this.locationUpdates = this.locationUpdates.then(async () => {
      try {
        let image = await this.streetViewer.findNearestImageNear(
          zone.centerLat,
          zone.centerLng,
          initialRadius
        );
        if (
          generation !== this.teleportGeneration ||
          this.seekerSearchZone !== zone ||
          this.seekerTurnIndex !== turnIndex
        ) {
          return;
        }
        if (!image) {
          image = await this.streetViewer.findNearestImageNear(
            zone.centerLat,
            zone.centerLng,
            expandedRadius
          );
        }
        if (!image) {
          throw new Error('No se encontró una imagen de Mapillary en la zona de búsqueda.');
        }
        if (
          generation !== this.teleportGeneration ||
          this.seekerSearchZone !== zone ||
          this.seekerTurnIndex !== turnIndex
        ) {
          return;
        }

        await this.streetViewer.moveToImage(image.imageId);
        if (generation !== this.teleportGeneration) {
          return;
        }
        const position = { ...image, bearing: 0 };
        this.viewerLocation = { lat: position.lat, lng: position.lng };
        this.positionChanged.emit(position);
      } catch (error: unknown) {
        if (generation === this.teleportGeneration) {
          this.errorHandler.handleError(error);
        }
      }
    });
    await this.locationUpdates;
  }
}
