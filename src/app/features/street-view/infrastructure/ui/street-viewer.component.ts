import { AfterViewInit, Component, ElementRef, ErrorHandler, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges, ViewChild } from '@angular/core';
import { PlatformService } from '../../../../core/services/platform.service';
import { StreetViewerFacade } from '../../application/use-cases/street-viewer.facade';
import { STREET_VIEWER_PORT } from '../../application/use-cases/street-viewer.tokens';
import { PlayerPosition } from '../../domain/models/player-position';
import { MapillaryStreetViewerAdapter } from '../adapters/mapillary-street-viewer.adapter';

const DEFAULT_LOCATION = { lat: 7.8939, lng: -72.5078 };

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
  @Input() navigationLocked = false;

  @Output() positionChanged = new EventEmitter<PlayerPosition>();
  private viewReady = false;
  private viewerInitialized = false;
  private viewerLocation = DEFAULT_LOCATION;
  private locationUpdates = Promise.resolve();

  constructor(
    private readonly streetViewer: StreetViewerFacade,
    private readonly platform: PlatformService,
    private readonly errorHandler: ErrorHandler
  ) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (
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
}
