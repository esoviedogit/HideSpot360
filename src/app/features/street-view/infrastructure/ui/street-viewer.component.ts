import { AfterViewInit, Component, ElementRef, ErrorHandler, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges, ViewChild } from '@angular/core';
import { PlatformService } from '../../../../core/services/platform.service';
import { StreetViewerFacade } from '../../application/use-cases/street-viewer.facade';
import { STREET_VIEWER_PORT } from '../../application/use-cases/street-viewer.tokens';
import { InitialLocationService } from '../../application/use-cases/initial-location.service';
import type { PlayerPosition } from '../../domain/models/player-position';
import { SearchZone } from '../../../game-room/domain/models/search-zone';
import { DEFAULT_START_LOCATION_SELECTION } from '../../../../shared/domain/start-location';
import type { StartLocationSelection } from '../../../../shared/domain/start-location';
import { MapillaryStreetViewerAdapter } from '../adapters/mapillary-street-viewer.adapter';

@Component({
  selector: 'app-street-viewer',
  imports: [],
  host: { ngSkipHydration: 'true' },
  templateUrl: './street-viewer.component.html',
  styleUrl: './street-viewer.component.scss',
  providers: [
    StreetViewerFacade,
    InitialLocationService,
    { provide: STREET_VIEWER_PORT, useClass: MapillaryStreetViewerAdapter }
  ]
})
export class StreetViewerComponent implements AfterViewInit, OnChanges, OnDestroy {
  @ViewChild('mlyContainer', { static: true }) container!: ElementRef<HTMLDivElement>;

  @Input() initialImageId?: string;
  @Input() initialLocation: Pick<PlayerPosition, 'lat' | 'lng'> | null = null;
  @Input() hiderStartLocation: StartLocationSelection =
    DEFAULT_START_LOCATION_SELECTION;
  @Input() hidingTurnIndex: number | null = null;
  @Input() targetPosition: PlayerPosition | null = null;
  @Input() seekerSearchZone: SearchZone | null = null;
  @Input() seekerTurnIndex = 0;
  @Input() navigationLocked = false;

  @Output() positionChanged = new EventEmitter<PlayerPosition>();
  private viewReady = false;
  private viewerInitialized = false;
  private viewerLocation: Pick<PlayerPosition, 'lat' | 'lng'> | null = null;
  private locationUpdates = Promise.resolve();
  private lastTeleportKey: string | null = null;
  private lastHidingStartKey: string | null = null;
  private teleportGeneration = 0;

  constructor(
    private readonly streetViewer: StreetViewerFacade,
    private readonly initialLocationService: InitialLocationService,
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
      changes['hidingTurnIndex'] &&
      this.hidingTurnIndex !== null
    ) {
      void this.moveToHidingStartLocation(this.hidingTurnIndex);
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

    void this.initializeViewer().catch((error: unknown) =>
      this.errorHandler.handleError(error)
    );
  }

  ngOnDestroy(): void {
    this.streetViewer.close();
  }

  private hasLocationChanged(): boolean {
    if (!this.initialLocation || !this.viewerLocation) {
      return false;
    }
    return (
      this.initialLocation.lat !== this.viewerLocation.lat ||
      this.initialLocation.lng !== this.viewerLocation.lng
    );
  }

  private async initializeViewer(): Promise<void> {
    let imageId = this.initialImageId;
    let location = this.initialLocation;
    if (!imageId) {
      const position = location
        ? await this.initialLocationService.resolveNearLocation(location)
        : await this.initialLocationService.resolveInitialLocation();
      imageId = position.imageId;
      location = { lat: position.lat, lng: position.lng };
    }
    this.viewerLocation = location;

    await this.streetViewer.open(
      this.container.nativeElement,
      imageId,
      (position) => this.positionChanged.emit(position),
      location ?? undefined
    );
    this.viewerInitialized = true;
    this.streetViewer.setNavigationLocked(this.navigationLocked);
    if (this.seekerSearchZone) {
      await this.teleportToSearchZone(this.seekerSearchZone, this.seekerTurnIndex);
      return;
    }
    if (this.targetPosition?.imageId) {
      await this.moveToTargetImage();
      return;
    }
    if (this.hidingTurnIndex !== null) {
      await this.moveToHidingStartLocation(this.hidingTurnIndex);
    }
  }

  private async moveToInputLocation(): Promise<void> {
    if (!this.initialLocation) {
      return;
    }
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

  private async moveToHidingStartLocation(turnIndex: number): Promise<void> {
    const selection = this.hiderStartLocation;
    const startKey = [
      turnIndex,
      selection.mode,
      selection.countryCode ?? '',
      selection.searchLocation?.lat ?? '',
      selection.searchLocation?.lng ?? '',
      selection.hostLocation?.lat ?? '',
      selection.hostLocation?.lng ?? ''
    ].join(':');
    if (startKey === this.lastHidingStartKey) {
      return;
    }
    this.lastHidingStartKey = startKey;

    this.locationUpdates = this.locationUpdates.then(async () => {
      try {
        const position = await this.initialLocationService.resolveStartLocation(selection);
        if (this.hidingTurnIndex !== turnIndex) {
          return;
        }
        await this.streetViewer.moveToImage(position.imageId);
        if (this.hidingTurnIndex !== turnIndex) {
          return;
        }
        this.viewerLocation = { lat: position.lat, lng: position.lng };
        this.positionChanged.emit({ ...position, bearing: 0 });
      } catch (error: unknown) {
        if (this.hidingTurnIndex === turnIndex) {
          this.errorHandler.handleError(error);
        }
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
