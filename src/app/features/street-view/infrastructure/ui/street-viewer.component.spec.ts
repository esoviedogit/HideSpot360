import { ComponentFixture, TestBed } from '@angular/core/testing';
import { StreetViewerFacade } from '../../application/use-cases/street-viewer.facade';
import { STREET_VIEWER_PORT } from '../../application/use-cases/street-viewer.tokens';
import { StreetViewerPort } from '../../domain/ports/street-viewer.port';
import { StreetViewerComponent } from './street-viewer.component';

describe('StreetViewerComponent', () => {
  let component: StreetViewerComponent;
  let fixture: ComponentFixture<StreetViewerComponent>;
  let viewerPort: jasmine.SpyObj<StreetViewerPort>;

  beforeEach(async () => {
    viewerPort = jasmine.createSpyObj<StreetViewerPort>('StreetViewerPort', [
      'open',
      'moveToLocation',
      'moveToImage',
      'setNavigationLocked',
      'findRandomImageNear',
      'close'
    ]);
    viewerPort.open.and.returnValue(Promise.resolve());
    viewerPort.moveToLocation.and.resolveTo();
    viewerPort.moveToImage.and.resolveTo();

    await TestBed.configureTestingModule({
      imports: [StreetViewerComponent]
    })
      .overrideComponent(StreetViewerComponent, {
        set: {
          providers: [
            StreetViewerFacade,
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
      component.initialImageId,
      jasmine.any(Function),
      component.initialLocation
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
});
