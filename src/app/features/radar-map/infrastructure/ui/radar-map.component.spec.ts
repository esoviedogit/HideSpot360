import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PlatformService } from '../../../../core/services/platform.service';
import { RadarMapFacade } from '../../application/radar-map.facade';
import { PANORAMA_SEARCH_PORT } from '../../application/radar-map.tokens';
import { RadarMapPort } from '../../domain/ports/radar-map.port';
import { RadarMapComponent } from './radar-map.component';

describe('RadarMapComponent', () => {
  let fixture: ComponentFixture<RadarMapComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RadarMapComponent]
    })
      .overrideComponent(RadarMapComponent, {
        set: {
          providers: [
            { provide: RadarMapFacade, useValue: {} },
            { provide: PANORAMA_SEARCH_PORT, useValue: {} }
          ]
        }
      })
      .overrideProvider(PlatformService, {
        useValue: { isBrowser: () => false }
      })
      .compileComponents();
    fixture = TestBed.createComponent(RadarMapComponent);
    fixture.detectChanges();
  });

  it('waits for a resolved initial center instead of using a hardcoded city', () => {
    expect(fixture.componentInstance.initialCenter).toBeNull();
  });

  it('updates the map center when the resolved initial location changes', () => {
    const map = jasmine.createSpyObj<RadarMapPort>('RadarMapPort', [
      'initialize',
      'setCenter',
      'setPlayers',
      'setSearchZone',
      'focusView',
      'setHidingSpot',
      'setSpottedHider',
      'setHighlightedSeekerPath',
      'setClosestApproaches',
      'setSelectedPanorama',
      'updateSize',
      'destroy'
    ]);
    Reflect.set(fixture.componentInstance, 'map', map);
    const center = { lat: 35.6762, lng: 139.6503 };
    fixture.componentRef.setInput('initialCenter', center);
    fixture.detectChanges();

    expect(map.setCenter).toHaveBeenCalledWith(center);
  });

  it('recenters on the active search zone', () => {
    const map = jasmine.createSpyObj<RadarMapPort>('RadarMapPort', [
      'initialize',
      'setCenter',
      'setPlayers',
      'setSearchZone',
      'focusView',
      'setHidingSpot',
      'setSpottedHider',
      'setHighlightedSeekerPath',
      'setClosestApproaches',
      'setSelectedPanorama',
      'updateSize',
      'destroy'
    ]);
    Reflect.set(fixture.componentInstance, 'map', map);
    const zone = { centerLat: 7.1193, centerLng: -73.1227, radiusMeters: 500 };
    fixture.componentRef.setInput('activeSearchZone', zone);
    fixture.componentRef.setInput('initialCenter', { lat: 7.1193, lng: -73.1227 });
    fixture.detectChanges();

    fixture.componentInstance.recenterView();

    expect(map.updateSize).toHaveBeenCalled();
    expect(map.focusView).toHaveBeenCalledWith(
      zone,
      jasmine.objectContaining({ lat: 7.1193, lng: -73.1227 })
    );
  });
});
