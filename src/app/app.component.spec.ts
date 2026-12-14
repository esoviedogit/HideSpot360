import { TestBed } from '@angular/core/testing';
import { AppComponent } from './app.component';
import { StreetViewerComponent } from './features/street-view/infrastructure/ui/street-viewer.component';
import { StreetViewerFacade } from './features/street-view/application/use-cases/street-viewer.facade';
import { StreetViewerPort } from './features/street-view/domain/ports/street-viewer.port';
import { STREET_VIEWER_PORT } from './features/street-view/application/use-cases/street-viewer.tokens';
import { RealtimeRoomPort } from './features/game-room/domain/ports/realtime-room.port';
import { REALTIME_ROOM_PORT } from './features/game-room/application/use-cases/game-room.tokens';
import { HidingCluePort } from './features/game-room/domain/ports/hiding-clue.port';
import { HIDING_CLUE_PORT } from './features/game-room/application/use-cases/hiding-clue.token';
import { provideRouter } from '@angular/router';
import { InitialLocationService } from './features/street-view/application/use-cases/initial-location.service';

describe('AppComponent', () => {
  beforeEach(async () => {
    const viewerPort = jasmine.createSpyObj<StreetViewerPort>('StreetViewerPort', [
      'open',
      'moveToLocation',
      'moveToImage',
      'setNavigationLocked',
      'findRandomImageNear',
      'findNearestImageNear',
      'close'
    ]);
    viewerPort.open.and.returnValue(Promise.resolve());
    viewerPort.findNearestImageNear.and.resolveTo(null);
    const initialLocationService = jasmine.createSpyObj<InitialLocationService>(
      'InitialLocationService',
      ['resolveInitialLocation', 'resolveStartLocation', 'resolveNearLocation']
    );
    initialLocationService.resolveInitialLocation.and.resolveTo({
      imageId: 'initial-image',
      lat: 4.711,
      lng: -74.0721,
      bearing: 0
    });
    initialLocationService.resolveStartLocation.and.resolveTo({
      imageId: 'initial-image',
      lat: 4.711,
      lng: -74.0721,
      bearing: 0
    });
    initialLocationService.resolveNearLocation.and.resolveTo({
      imageId: 'initial-image',
      lat: 4.711,
      lng: -74.0721,
      bearing: 0
    });
    const realtimePort = jasmine.createSpyObj<RealtimeRoomPort>('RealtimeRoomPort', [
      'joinRoom',
      'leaveRoom',
      'broadcastGameState',
      'broadcastPlayerMove',
      'broadcastCaptureAttempt',
      'updatePlayerPresence',
      'onRoomEvent'
    ]);
    realtimePort.leaveRoom.and.resolveTo();
    realtimePort.onRoomEvent.and.returnValue(() => {});
    const hidingCluePort = jasmine.createSpyObj<HidingCluePort>('HidingCluePort', [
      'getHidingClue',
      'getTargetPosition'
    ]);
    hidingCluePort.getHidingClue.and.resolveTo({
      imageId: 'image',
      bearing: 0,
      imageUrl: null,
      neighborhoodHint: null
    });
    hidingCluePort.getTargetPosition.and.resolveTo(null);

    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideRouter([]),
        { provide: REALTIME_ROOM_PORT, useValue: realtimePort },
        { provide: HIDING_CLUE_PORT, useValue: hidingCluePort }
      ]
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
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it(`should have the 'hidespot-360' title`, () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    expect(app.title).toEqual('hidespot-360');
  });

  it('should render the street viewer', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('app-street-viewer')).toBeTruthy();
  });
});
