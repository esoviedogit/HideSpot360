import { fromLonLat, toLonLat } from 'ol/proj';
import Feature from 'ol/Feature';
import OlMap from 'ol/Map';
import View from 'ol/View';
import { extendCoordinate } from 'ol/extent';
import { Circle as CircleGeometry, Point } from 'ol/geom';
import LineString from 'ol/geom/LineString';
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
import { HighlightedSeekerPath } from '../../../game-room/domain/models/highlighted-seeker-path';
import { RadarPlayerMarker } from '../../domain/models/radar-player-marker';
import { RadarMapPort } from '../../domain/ports/radar-map.port';
import { selectNumberedPathNodes } from '../../domain/services/numbered-path-nodes';

export class OpenLayersMapAdapter implements RadarMapPort {
  private map?: OlMap;
  private readonly playersSource = new VectorSource();
  private readonly searchAreaSource = new VectorSource();
  private readonly hidingSpotSource = new VectorSource();
  private readonly closestApproachSource = new VectorSource();
  private readonly selectedPanoramaSource = new VectorSource();
  private readonly spottedHiderSource = new VectorSource();
  private readonly highlightedPathSource = new VectorSource();
  private readonly avatarIcons = new Map<string, Icon>();
  private locationHandler?: (position: GeoPosition) => void;
  private captureHandler?: () => void;
  private spottedPulseFrame?: number;
  private selectedClickFrame?: number;
  private hidingSpotPositionKey: string | null = null;
  private spottedHiderPositionKey: string | null = null;
  private hidingSpotViewSignature: string | null = null;
  private activeSearchZoneSignature: string | null = null;
  private highlightedPathSignature: string | null = null;
  private searchZoneGeometry?: Polygon;
  private fittedSearchZone: string | null = null;

  initialize(
    container: HTMLElement,
    center: GeoPosition,
    onLocationSelected: (position: GeoPosition) => void,
    onCaptureRequested: () => void
  ): void {
    if (this.map) {
      return;
    }

    this.locationHandler = onLocationSelected;
    this.captureHandler = onCaptureRequested;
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
          source: this.highlightedPathSource,
          style: (feature) => {
            const kind = feature.get('kind');
            if (kind === 'route') {
              return new Style({
                stroke: new Stroke({
                  color: '#f59e0b',
                  width: 4,
                  lineDash: [10, 6]
                }),
                zIndex: 10
              });
            }

            const isStart = kind === 'start';
            const isEnd = kind === 'end';
            return new Style({
              image: new CircleStyle({
                radius: 11,
                fill: new Fill({
                  color: isStart ? '#10b981' : isEnd ? '#f59e0b' : '#0f172a'
                }),
                stroke: new Stroke({
                  color: isStart ? '#f59e0b' : isEnd ? '#ffffff' : '#f59e0b',
                  width: 2.5
                })
              }),
              text: new Text({
                text: String(feature.get('number')),
                font: 'bold 11px sans-serif',
                fill: new Fill({ color: '#ffffff' }),
                offsetY: 1
              }),
              zIndex: 20
            });
          }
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
          style: (feature) => {
            if (feature.get('kind') === 'connector') {
              return new Style({
                stroke: new Stroke({
                  color: 'rgba(20, 184, 166, 0.72)',
                  width: 2,
                  lineDash: [4, 4]
                }),
                zIndex: 10
              });
            }
            if (feature.get('kind') === 'click') {
              const phase = ((Date.now() - Number(feature.get('startedAt'))) % 600) / 600;
              return new Style({
                image: new CircleStyle({
                  radius: 5 + phase * 7,
                  fill: new Fill({ color: `rgba(20, 184, 166, ${0.22 * (1 - phase)})` }),
                  stroke: new Stroke({
                    color: `rgba(20, 184, 166, ${0.9 * (1 - phase)})`,
                    width: 2
                  })
                }),
                zIndex: 22
              });
            }
            if (feature.get('kind') === 'snapped-point') {
              return new Style({
                image: new CircleStyle({
                  radius: 4,
                  fill: new Fill({ color: '#14b8a6' }),
                  stroke: new Stroke({ color: '#ffffff', width: 1.5 })
                }),
                zIndex: 12
              });
            }
            return new Style({
              image: new CircleStyle({
                radius: 12,
                fill: new Fill({ color: '#14b8a6' }),
                stroke: new Stroke({ color: '#ffffff', width: 3 })
              }),
              text: new Text({
                text: '360',
                offsetY: Number(feature.get('labelOffsetY') ?? -25),
                fill: new Fill({ color: '#ffffff' }),
                stroke: new Stroke({ color: 'rgba(0,0,0,0.8)', width: 3 }),
                font: 'bold 11px sans-serif'
              }),
              zIndex: 20
            });
          }
        }),
        new VectorLayer({
          source: this.spottedHiderSource,
          style: (feature) => {
            const avatarUrl = String(
              feature.get('avatarUrl') ??
                buildAvatarUrl(DEFAULT_AVATAR_STYLE, String(feature.get('label') ?? 'hider'))
            );
            let icon = this.avatarIcons.get(avatarUrl);
            if (!icon) {
              icon = new Icon({
                src: avatarUrl,
                crossOrigin: 'anonymous',
                scale: 0.34,
                anchor: [0.5, 0.5],
                anchorXUnits: 'fraction',
                anchorYUnits: 'fraction'
              });
              this.avatarIcons.set(avatarUrl, icon);
            }
            const pulseRadius = 19 + 4 * (0.5 + 0.5 * Math.sin(Date.now() / 220));
            return [
              new Style({
                image: new CircleStyle({
                  radius: pulseRadius,
                  fill: new Fill({ color: 'rgba(255, 54, 76, 0.26)' }),
                  stroke: new Stroke({ color: '#ffd166', width: 4 })
                })
              }),
              new Style({ image: icon, zIndex: 21 }),
              new Style({
                text: new Text({
                  text: '¡AQUÍ! Clic para capturar',
                  offsetY: -38,
                  fill: new Fill({ color: '#ffffff' }),
                  stroke: new Stroke({ color: 'rgba(100, 8, 24, 0.95)', width: 4 }),
                  font: 'bold 12px sans-serif'
                }),
                zIndex: 22
              })
            ];
          }
        })
      ],
      view: new View({
        center: fromLonLat([center.lng, center.lat]),
        zoom: 15
      })
    });
    this.map = map;

    map.on('click', (event) => {
      const spottedHiderHit = map.forEachFeatureAtPixel(
        event.pixel,
        (feature) => feature.get('kind') === 'spotted-hider' ? true : undefined,
        { hitTolerance: 16 }
      );
      if (spottedHiderHit) {
        this.captureHandler?.();
        return;
      }

      const clickCoordinate =
        event.originalEvent instanceof MouseEvent
          ? map.getEventCoordinate(event.originalEvent)
          : event.coordinate;
      const [clickedLng, clickedLat] = toLonLat(clickCoordinate);
      this.locationHandler?.({ lat: clickedLat, lng: clickedLng });
    });
  }

  setPlayers(players: RadarPlayerMarker[]): void {
    this.playersSource.clear();
    const seenPositions = new Set<string>();
    this.playersSource.addFeatures(
      players.flatMap((player) => {
        const positionKey = this.positionKey(player.position);
        if (
          positionKey === this.hidingSpotPositionKey ||
          positionKey === this.spottedHiderPositionKey ||
          seenPositions.has(positionKey)
        ) {
          return [];
        }
        seenPositions.add(positionKey);
        const feature = new Feature({
          geometry: new Point(fromLonLat([player.position.lng, player.position.lat]))
        });
        feature.setProperties({
          label: player.nickname,
          color: player.role === 'SEEKER' ? '#4d9dff' : '#50dfaa',
          bearing: player.position.bearing,
          avatarUrl: buildAvatarUrl(player.avatarStyle, player.avatarSeed || player.nickname)
        });
        return [feature];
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
    const positionKey = position ? this.positionKey(position) : null;
    const shouldCenter = positionKey !== null && positionKey !== this.hidingSpotViewSignature;
    this.hidingSpotPositionKey = positionKey;
    this.hidingSpotViewSignature = positionKey;
    if (!position) {
      return;
    }

    const coordinate = fromLonLat([position.lng, position.lat]);
    const feature = new Feature({
      geometry: new Point(coordinate)
    });
    feature.setProperties({ color, avatarUrl });
    this.hidingSpotSource.addFeature(feature);
    if (shouldCenter) {
      this.map?.getView().animate({ center: coordinate, duration: 500 });
    }
  }

  setSpottedHider(position: GeoPosition | null, avatarUrl?: string): void {
    this.spottedHiderSource.clear();
    this.spottedHiderPositionKey = position ? this.positionKey(position) : null;
    if (!position) {
      if (this.spottedPulseFrame !== undefined) {
        cancelAnimationFrame(this.spottedPulseFrame);
        this.spottedPulseFrame = undefined;
      }
      return;
    }

    const feature = new Feature({
      geometry: new Point(fromLonLat([position.lng, position.lat]))
    });
    feature.setProperties({
      kind: 'spotted-hider',
      label: '¡AQUÍ! Clic para capturar',
      avatarUrl
    });
    this.spottedHiderSource.addFeature(feature);
    this.animateSpottedHider();
  }

  setHighlightedSeekerPath(
    path: HighlightedSeekerPath | null,
    hidingSpot: GeoPosition | null
  ): void {
    const signature = path
      ? `${path.playerId}:${path.points.map(({ lat, lng }) => `${lat},${lng}`).join(';')}:${hidingSpot?.lat}:${hidingSpot?.lng}`
      : null;
    if (signature === this.highlightedPathSignature) {
      return;
    }
    this.highlightedPathSignature = signature;
    this.highlightedPathSource.clear();
    if (!path || path.points.length < 2) {
      return;
    }

    const coordinates = path.points.map((point) => fromLonLat([point.lng, point.lat]));
    const route = new LineString(coordinates);
    const routeFeature = new Feature({ geometry: route });
    routeFeature.set('kind', 'route');
    this.highlightedPathSource.addFeature(routeFeature);

    selectNumberedPathNodes(path.points).forEach((node) => {
      const feature = new Feature({
        geometry: new Point(fromLonLat([node.point.lng, node.point.lat]))
      });
      feature.setProperties({ kind: node.kind, number: node.number });
      this.highlightedPathSource.addFeature(feature);
    });

    const extent = route.getExtent();
    if (hidingSpot) {
      extendCoordinate(extent, fromLonLat([hidingSpot.lng, hidingSpot.lat]));
    }
    this.map?.getView().fit(extent, {
      padding: [32, 32, 32, 32],
      maxZoom: 16,
      duration: 500
    });
  }

  setClosestApproaches(
    approaches: ClosestApproach[],
    hidingSpot: GeoPosition | null
  ): void {
    this.closestApproachSource.clear();
    if (!hidingSpot) {
      return;
    }

    const hidingSpotKey = this.positionKey(hidingSpot);
    const seenApproachPositions = new Set<string>();
    const seenApproachLines = new Set<string>();
    for (const approach of approaches) {
      const positionKey = this.positionKey(approach.position);
      if (positionKey !== hidingSpotKey && !seenApproachPositions.has(positionKey)) {
        seenApproachPositions.add(positionKey);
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
      }

      if (positionKey !== hidingSpotKey && !seenApproachLines.has(positionKey)) {
        seenApproachLines.add(positionKey);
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
  }

  setSelectedPanorama(position: GeoPosition | null, clickedPosition?: GeoPosition): void {
    this.stopSelectedClickAnimation();
    this.selectedPanoramaSource.clear();
    if (!position) {
      return;
    }

    if (
      clickedPosition &&
      this.positionKey(clickedPosition) !== this.positionKey(position)
    ) {
      const connector = new Feature({
        geometry: new LineString([
          fromLonLat([clickedPosition.lng, clickedPosition.lat]),
          fromLonLat([position.lng, position.lat])
        ])
      });
      connector.set('kind', 'connector');
      this.selectedPanoramaSource.addFeature(connector);

      const clickPoint = new Feature({
        geometry: new Point(fromLonLat([clickedPosition.lng, clickedPosition.lat]))
      });
      clickPoint.setProperties({ kind: 'click', startedAt: Date.now() });
      this.selectedPanoramaSource.addFeature(clickPoint);

      const snappedPoint = new Feature({
        geometry: new Point(fromLonLat([position.lng, position.lat]))
      });
      snappedPoint.set('kind', 'snapped-point');
      this.selectedPanoramaSource.addFeature(snappedPoint);
      this.animateSelectedClick();
    }

    const panorama = new Feature({
      geometry: new Point(
        fromLonLat([
          clickedPosition?.lng ?? position.lng,
          clickedPosition?.lat ?? position.lat
        ])
      )
    });
    panorama.setProperties({
      kind: 'panorama',
      labelOffsetY: clickedPosition || !position.imageId ? 25 : -25
    });
    this.selectedPanoramaSource.addFeature(panorama);
  }

  updateSize(): void {
    this.map?.updateSize();
    this.fitSearchZoneIfNeeded();
  }

  destroy(): void {
    this.locationHandler = undefined;
    this.captureHandler = undefined;
    if (this.spottedPulseFrame !== undefined) {
      cancelAnimationFrame(this.spottedPulseFrame);
      this.spottedPulseFrame = undefined;
    }
    this.stopSelectedClickAnimation();
    this.map?.setTarget(undefined);
    this.map = undefined;
    this.playersSource.clear();
    this.searchAreaSource.clear();
    this.hidingSpotSource.clear();
    this.closestApproachSource.clear();
    this.selectedPanoramaSource.clear();
    this.spottedHiderSource.clear();
    this.hidingSpotPositionKey = null;
    this.spottedHiderPositionKey = null;
    this.hidingSpotViewSignature = null;
    this.highlightedPathSource.clear();
    this.avatarIcons.clear();
    this.activeSearchZoneSignature = null;
    this.highlightedPathSignature = null;
    this.searchZoneGeometry = undefined;
    this.fittedSearchZone = null;
  }

  private animateSpottedHider(): void {
    if (this.spottedPulseFrame !== undefined) {
      return;
    }

    const renderFrame = (): void => {
      if (!this.map || this.spottedHiderSource.getFeatures().length === 0) {
        this.spottedPulseFrame = undefined;
        return;
      }
      this.spottedHiderSource.getFeatures().forEach((feature) => feature.changed());
      this.map.render();
      this.spottedPulseFrame = requestAnimationFrame(renderFrame);
    };
    this.spottedPulseFrame = requestAnimationFrame(renderFrame);
  }

  private animateSelectedClick(): void {
    if (this.selectedClickFrame !== undefined) {
      return;
    }
    const renderFrame = (): void => {
      const clickPoint = this.selectedPanoramaSource
        .getFeatures()
        .find((feature) => feature.get('kind') === 'click');
      if (!this.map || !clickPoint) {
        this.selectedClickFrame = undefined;
        return;
      }
      clickPoint.changed();
      this.map.render();
      this.selectedClickFrame = requestAnimationFrame(renderFrame);
    };
    this.selectedClickFrame = requestAnimationFrame(renderFrame);
  }

  private stopSelectedClickAnimation(): void {
    if (this.selectedClickFrame !== undefined) {
      cancelAnimationFrame(this.selectedClickFrame);
      this.selectedClickFrame = undefined;
    }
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
        scale: 0.45,
        anchor: [0.5, 0.5],
        anchorXUnits: 'fraction',
        anchorYUnits: 'fraction'
      });
      this.avatarIcons.set(avatarUrl, icon);
    }

    return [
      new Style({
        image: new CircleStyle({
          radius: 10,
          fill: new Fill({ color }),
          stroke: new Stroke({ color: '#ffffff', width: 2 })
        })
      }),
      new Style({ image: icon }),
      new Style({
        text: new Text({
          text: label,
          offsetY: -18,
          fill: new Fill({ color: '#ffffff' }),
          stroke: new Stroke({ color: 'rgba(0,0,0,0.8)', width: 3 }),
          font: '600 10px sans-serif',
          padding: [2, 5, 2, 5]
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

  private positionKey(position: GeoPosition): string {
    return `${position.lat.toFixed(7)}:${position.lng.toFixed(7)}`;
  }
}
