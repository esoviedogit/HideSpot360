import { fromLonLat, toLonLat } from 'ol/proj';
import Feature from 'ol/Feature';
import OlMap from 'ol/Map';
import View from 'ol/View';
import { Circle as CircleGeometry, LineString, Point } from 'ol/geom';
import Polygon, { fromCircle } from 'ol/geom/Polygon';
import TileLayer from 'ol/layer/Tile';
import VectorLayer from 'ol/layer/Vector';
import { Style, Fill, Stroke, Circle as CircleStyle, Text, Icon } from 'ol/style';
import OSM from 'ol/source/OSM';
import VectorSource from 'ol/source/Vector';
import { buildAvatarUrl, DEFAULT_AVATAR_STYLE } from '../../../../shared/domain/avatar';
import { GeoPosition } from '../../../game-room/domain/models/geo-position';
import { SearchZone } from '../../../game-room/domain/models/search-zone';
import { ClosestApproach } from '../../domain/models/closest-approach';
import { RadarPlayerMarker } from '../../domain/models/radar-player-marker';
import { RadarMapPort } from '../../domain/ports/radar-map.port';

export class OpenLayersMapAdapter implements RadarMapPort {
  private map?: OlMap;
  private readonly playersSource = new VectorSource();
  private readonly searchAreaSource = new VectorSource();
  private readonly hidingSpotSource = new VectorSource();
  private readonly closestApproachSource = new VectorSource();
  private readonly selectedPanoramaSource = new VectorSource();
  private readonly avatarIcons = new Map<string, Icon>();
  private locationHandler?: (position: GeoPosition) => void;
  private activeSearchZoneSignature: string | null = null;
  private searchZoneGeometry?: Polygon;
  private fittedSearchZone: string | null = null;

  initialize(
    container: HTMLElement,
    center: GeoPosition,
    onLocationSelected: (position: GeoPosition) => void
  ): void {
    if (this.map) {
      return;
    }

    this.locationHandler = onLocationSelected;
    const map = new OlMap({
      target: container,
      layers: [
        new TileLayer({ source: new OSM() }),
        new VectorLayer({
          source: this.searchAreaSource,
          style: new Style({
            fill: new Fill({ color: 'rgba(80, 155, 255, 0.16)' }),
            stroke: new Stroke({
              color: 'rgba(104, 178, 255, 0.9)',
              width: 2,
              lineDash: [8, 6]
            })
          })
        }),
        new VectorLayer({
          source: this.closestApproachSource,
          style: (feature) =>
            feature.get('kind') === 'line'
              ? new Style({
                  stroke: new Stroke({
                    color: 'rgba(255,255,255,0.8)',
                    width: 2,
                    lineDash: [8, 8]
                  })
                })
              : this.avatarMarkerStyle(
                  String(feature.get('label') ?? ''),
                  '#eda35f',
                  String(
                    feature.get('avatarUrl') ??
                      buildAvatarUrl(DEFAULT_AVATAR_STYLE, String(feature.get('label') ?? 'player'))
                  ),
                  Number(feature.get('bearing') ?? 0)
                )
        }),
        new VectorLayer({
          source: this.hidingSpotSource,
          style: (feature) => {
            const color = feature.get('color') === 'green' ? '#50dfaa' : '#f06472';
            const avatarUrl = feature.get('avatarUrl');
            return typeof avatarUrl === 'string'
              ? this.avatarMarkerStyle('ESCONDITE', color, avatarUrl)
              : this.markerStyle('ESCONDITE', color, '✦');
          }
        }),
        new VectorLayer({
          source: this.playersSource,
          style: (feature) =>
            this.avatarMarkerStyle(
              String(feature.get('label') ?? ''),
              String(feature.get('color') ?? '#4d9dff'),
              String(
                feature.get('avatarUrl') ??
                  buildAvatarUrl(DEFAULT_AVATAR_STYLE, String(feature.get('label') ?? 'player'))
              ),
              Number(feature.get('bearing') ?? 0)
            )
        }),
        new VectorLayer({
          source: this.selectedPanoramaSource,
          style: new Style({
            image: new CircleStyle({
              radius: 12,
              fill: new Fill({ color: '#14b8a6' }),
              stroke: new Stroke({ color: '#ffffff', width: 3 })
            }),
            text: new Text({
              text: '360',
              offsetY: -25,
              fill: new Fill({ color: '#ffffff' }),
              stroke: new Stroke({ color: 'rgba(0,0,0,0.8)', width: 3 }),
              font: 'bold 11px sans-serif'
            }),
            zIndex: 20
          })
        })
      ],
      view: new View({
        center: fromLonLat([center.lng, center.lat]),
        zoom: 15
      })
    });
    this.map = map;

    map.on('click', (event) => {
      const [lng, lat] = toLonLat(event.coordinate);
      this.locationHandler?.({ lat, lng });
    });
  }

  setPlayers(players: RadarPlayerMarker[]): void {
    this.playersSource.clear();
    this.playersSource.addFeatures(
      players.map((player) => {
        const feature = new Feature({
          geometry: new Point(fromLonLat([player.position.lng, player.position.lat]))
        });
        feature.setProperties({
          label: player.nickname,
          color: player.role === 'SEEKER' ? '#4d9dff' : '#50dfaa',
          bearing: player.position.bearing,
          avatarUrl: buildAvatarUrl(player.avatarStyle, player.avatarSeed || player.nickname)
        });
        return feature;
      })
    );
  }

  setSearchZone(zone: SearchZone | null): void {
    const signature = zone
      ? `${zone.centerLat}:${zone.centerLng}:${zone.radiusMeters}`
      : null;
    if (signature === this.activeSearchZoneSignature) {
      return;
    }

    this.activeSearchZoneSignature = signature;
    this.searchAreaSource.clear();
    if (!zone) {
      this.searchZoneGeometry = undefined;
      this.fittedSearchZone = null;
      return;
    }

    const latitudeRadians = (zone.centerLat * Math.PI) / 180;
    const mercatorRadius =
      zone.radiusMeters / Math.max(Math.cos(latitudeRadians), 0.01);
    const circlePolygon = fromCircle(
      new CircleGeometry(
        fromLonLat([zone.centerLng, zone.centerLat]),
        mercatorRadius
      ),
      128
    );
    this.searchZoneGeometry = circlePolygon;
    this.searchAreaSource.addFeature(new Feature(circlePolygon));
    this.fitSearchZoneIfNeeded();
  }

  setHidingSpot(
    position: GeoPosition | null,
    color: 'red' | 'green',
    avatarUrl?: string
  ): void {
    this.hidingSpotSource.clear();
    if (!position) {
      return;
    }

    const feature = new Feature({
      geometry: new Point(fromLonLat([position.lng, position.lat]))
    });
    feature.setProperties({ color, avatarUrl });
    this.hidingSpotSource.addFeature(feature);
  }

  setClosestApproaches(
    approaches: ClosestApproach[],
    hidingSpot: GeoPosition | null
  ): void {
    this.closestApproachSource.clear();
    if (!hidingSpot) {
      return;
    }

    for (const approach of approaches) {
      const point = new Feature({
        geometry: new Point(fromLonLat([approach.position.lng, approach.position.lat]))
      });
      point.setProperties({
        kind: 'point',
        label: `${approach.nickname} · ${Math.round(approach.distanceMeters)} m`,
        color: '#eda35f',
        avatarUrl: buildAvatarUrl(approach.avatarStyle, approach.avatarSeed || approach.nickname),
        bearing: approach.position.bearing
      });
      this.closestApproachSource.addFeature(point);

      const line = new Feature({
        geometry: new LineString([
          fromLonLat([approach.position.lng, approach.position.lat]),
          fromLonLat([hidingSpot.lng, hidingSpot.lat])
        ])
      });
      line.set('kind', 'line');
      this.closestApproachSource.addFeature(line);
    }
  }

  setSelectedPanorama(position: GeoPosition | null): void {
    this.selectedPanoramaSource.clear();
    if (!position) {
      return;
    }

    this.selectedPanoramaSource.addFeature(
      new Feature({
        geometry: new Point(fromLonLat([position.lng, position.lat]))
      })
    );
  }

  updateSize(): void {
    this.map?.updateSize();
    this.fitSearchZoneIfNeeded();
  }

  destroy(): void {
    this.locationHandler = undefined;
    this.map?.setTarget(undefined);
    this.map = undefined;
    this.playersSource.clear();
    this.searchAreaSource.clear();
    this.hidingSpotSource.clear();
    this.closestApproachSource.clear();
    this.selectedPanoramaSource.clear();
    this.avatarIcons.clear();
    this.activeSearchZoneSignature = null;
    this.searchZoneGeometry = undefined;
    this.fittedSearchZone = null;
  }

  private fitSearchZoneIfNeeded(): void {
    if (
      !this.map ||
      !this.searchZoneGeometry ||
      !this.activeSearchZoneSignature ||
      this.activeSearchZoneSignature === this.fittedSearchZone
    ) {
      return;
    }

    const size = this.map.getSize();
    if (!size || size[0] <= 0 || size[1] <= 0) {
      return;
    }
    this.map.getView().fit(this.searchZoneGeometry.getExtent(), {
      padding: [24, 24, 24, 24],
      maxZoom: 16,
      duration: 500,
      size
    });
    this.fittedSearchZone = this.activeSearchZoneSignature;
  }

  private avatarMarkerStyle(
    label: string,
    color: string,
    avatarUrl: string,
    bearing = 0
  ): Style[] {
    let icon = this.avatarIcons.get(avatarUrl);
    if (!icon) {
      icon = new Icon({
        src: avatarUrl,
        crossOrigin: 'anonymous',
        scale: 0.32,
        anchor: [0.5, 0.5]
      });
      this.avatarIcons.set(avatarUrl, icon);
    }

    return [
      new Style({
        image: new CircleStyle({
          radius: 18,
          fill: new Fill({ color }),
          stroke: new Stroke({ color: '#ffffff', width: 2 })
        })
      }),
      new Style({ image: icon }),
      new Style({
        text: new Text({
          text: label,
          offsetY: -30,
          fill: new Fill({ color: '#ffffff' }),
          stroke: new Stroke({ color: 'rgba(0,0,0,0.8)', width: 3 }),
          font: 'bold 11px sans-serif'
        })
      }),
      new Style({
        text: new Text({
          text: '▲',
          offsetY: 19,
          rotation: (bearing * Math.PI) / 180,
          fill: new Fill({ color: '#ffffff' }),
          stroke: new Stroke({ color: 'rgba(0,0,0,0.8)', width: 2 }),
          font: 'bold 10px sans-serif'
        })
      })
    ];
  }

  private markerStyle(label: string, color: string, symbol: string, bearing = 0): Style {
    return new Style({
      image: new CircleStyle({
        radius: 11,
        fill: new Fill({ color }),
        stroke: new Stroke({ color: 'rgba(255,255,255,0.95)', width: 2 })
      }),
      text: new Text({
        text: label ? `${symbol} ${label}` : symbol,
        offsetY: -24,
        rotation: (bearing * Math.PI) / 180,
        fill: new Fill({ color: '#ffffff' }),
        stroke: new Stroke({ color: 'rgba(0,0,0,0.8)', width: 3 }),
        font: 'bold 12px sans-serif'
      }),
      zIndex: 10
    });
  }
}
