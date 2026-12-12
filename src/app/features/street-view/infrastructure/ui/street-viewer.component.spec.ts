import { ComponentFixture, TestBed } from '@angular/core/testing';
import { StreetViewerFacade } from '../../application/use-cases/street-viewer.facade';
import { STREET_VIEWER_PORT } from '../../application/use-cases/street-viewer.tokens';
import { PlayerPosition } from '../../domain/models/player-position';
import { StreetViewerPort } from '../../domain/ports/street-viewer.port';
import { InitialLocationService } from '../../application/use-cases/initial-location.service';
import { StreetViewerComponent } from './street-viewer.component';

describe('StreetViewerComponent', () => {
  let component: StreetViewerComponent;
  let fixture: ComponentFixture<StreetViewerComponent>;
  let viewerPort: jasmine.SpyObj<StreetViewerPort>;
  let initialLocationService: jasmine.SpyObj<InitialLocationService>;
  const initialPosition: PlayerPosition = {
    imageId: 'initial-panorama',
    lat: 48.8566,
    lng: 2.3522,
    bearing: 0
  };

  beforeEach(async () => {
    initialLocationService = jasmine.createSpyObj<InitialLocationService>(
      'InitialLocationService',
      ['resolveInitialLocation', 'resolveStartLocation', 'resolveNearLocation']
    );
    initialLocationService.resolveInitialLocation.and.resolveTo(initialPosition);
    initialLocationService.resolveStartLocation.and.resolveTo(initialPosition);
    initialLocationService.resolveNearLocation.and.resolveTo(initialPosition);

    viewerPort = jasmine.createSpyObj<StreetViewerPort>('StreetViewerPort', [
      'open',
      'moveToLocation',
      'moveToImage',
      'setNavigationLocked',
      'findRandomImageNear',
      'findNearestImageNear',
      'close'
    ]);
    viewerPort.open.and.returnValue(Promise.resolve());
    viewerPort.moveToLocation.and.resolveTo();
    viewerPort.moveToImage.and.resolveTo();
    viewerPort.findNearestImageNear.and.resolveTo(null);

    await TestBed.configureTestingModule({
      imports: [StreetViewerComponent]
    })
      .overrideComponent(StreetViewerComponent, {
        set: {
          providers: [
            StreetViewerFacade,
            { provide: InitialLocationService, useValue: initialLocationService },
            { provide: STREET_VIEWER_PORT, useValue: viewerPort }
          ]
        }
      })
      .compileComponents();

    fixture = TestBed.createComponent(StreetViewerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should open the viewer in the browser and close it on destroy', () => {
    expect(viewerPort.open).toHaveBeenCalledWith(
      fixture.nativeElement.querySelector('.viewer-container'),
      'initial-panorama',
      jasmine.any(Function),
      { lat: 48.8566, lng: 2.3522 }
    );

    fixture.destroy();
    expect(viewerPort.close).toHaveBeenCalled();
  });

  it('moves the existing viewer when the selected city changes', async () => {
    await fixture.whenStable();
    fixture.componentRef.setInput('initialLocation', { lat: 4.711, lng: -74.0721 });
    fixture.detectChanges();
    await fixture.whenStable();

    expect(viewerPort.open).toHaveBeenCalledTimes(1);
    expect(viewerPort.moveToLocation).toHaveBeenCalledWith(4.711, -74.0721);
  });

  it('moves to a selected image and locks image navigation while preserving camera controls', async () => {
    await fixture.whenStable();
    fixture.componentRef.setInput('targetPosition', {
      imageId: 'panorama-123',
      lat: 7.894,
      lng: -72.5077,
      bearing: 0
    });
    fixture.componentRef.setInput('navigationLocked', true);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(viewerPort.moveToImage).toHaveBeenCalledWith('panorama-123');
    expect(viewerPort.setNavigationLocked).toHaveBeenCalledWith(true);
  });

  it('moves the hider to the configured start location at the start of each turn', async () => {
    const cityPosition: PlayerPosition = {
      imageId: 'madrid-panorama',
      lat: 40.4168,
      lng: -3.7038,
      bearing: 0
    };
    initialLocationService.resolveStartLocation.and.resolveTo(cityPosition);

    await fixture.whenStable();
    viewerPort.moveToImage.calls.reset();
    fixture.componentRef.setInput('hiderStartLocation', {
      mode: 'COUNTRY',
      countryCode: 'ES',
      searchLocation: null,
      hostLocation: null
    });
    fixture.componentRef.setInput('hidingTurnIndex', 0);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(initialLocationService.resolveStartLocation).toHaveBeenCalledWith({
      mode: 'COUNTRY',
      countryCode: 'ES',
      searchLocation: null,
      hostLocation: null
    });
    expect(viewerPort.moveToImage).toHaveBeenCalledWith('madrid-panorama');
  });

  it('forces seeker teleport and expands the Mapillary search radius when needed', async () => {
    const position: PlayerPosition = {
      imageId: 'paris-panorama',
      lat: 48.8566,
      lng: 2.3522,
      bearing: 0
    };
    viewerPort.findNearestImageNear.and.returnValues(
      Promise.resolve(null),
      Promise.resolve(position)
    );
    const movedPositions: PlayerPosition[] = [];
    component.positionChanged.subscribe((movedPosition) =>
      movedPositions.push(movedPosition)
    );

    await fixture.whenStable();
    fixture.componentRef.setInput('seekerSearchZone', {
      centerLat: 48.8566,
      centerLng: 2.3522,
      radiusMeters: 500
    });
    fixture.componentRef.setInput('seekerTurnIndex', 1);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(viewerPort.findNearestImageNear.calls.argsFor(0)).toEqual([
      48.8566,
      2.3522,
      300
    ]);
    expect(viewerPort.findNearestImageNear.calls.argsFor(1)).toEqual([
      48.8566,
      2.3522,
      750
    ]);
    expect(viewerPort.moveToImage).toHaveBeenCalledWith('paris-panorama');
    expect(movedPositions[0]).toEqual(position);
  });
});
