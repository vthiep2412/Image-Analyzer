import { EvidencePin, Point2D, RulerMeasurement, WorkspaceLayer } from '../types/forensics';

export interface WorldBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export interface ViewportWorldRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Computes the axis-aligned bounding box of a rotated rectangular layer.
 */
export function getRotatedLayerBounds(layer: Pick<WorkspaceLayer, 'x' | 'y' | 'width' | 'height' | 'rotation'>): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  const cx = layer.x + layer.width / 2;
  const cy = layer.y + layer.height / 2;
  const rad = (layer.rotation * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const halfW = (layer.width * cos + layer.height * sin) / 2;
  const halfH = (layer.width * sin + layer.height * cos) / 2;

  return {
    minX: cx - halfW,
    minY: cy - halfH,
    maxX: cx + halfW,
    maxY: cy + halfH,
  };
}

/**
 * Computes the world-space rectangle currently visible inside the canvas viewport.
 */
export function getViewportWorldRect(
  pan: Point2D,
  zoom: number,
  viewportWidth: number,
  viewportHeight: number
): ViewportWorldRect {
  const safeZoom = Math.max(0.05, zoom);
  return {
    x: -pan.x / safeZoom,
    y: -pan.y / safeZoom,
    width: Math.max(1, viewportWidth) / safeZoom,
    height: Math.max(1, viewportHeight) / safeZoom,
  };
}

/**
 * Computes unified workspace bounds encompassing all visible layers, pins,
 * measurements, and the active viewport rectangle (with padding) for the mini-map.
 */
export function computeWorkspaceBounds(
  layers: Pick<WorkspaceLayer, 'x' | 'y' | 'width' | 'height' | 'rotation' | 'visible'>[],
  pins: Pick<EvidencePin, 'x' | 'y'>[],
  measurements: Pick<RulerMeasurement, 'p1' | 'p2'>[],
  viewportWorldRect: ViewportWorldRect,
  padding = 140
): WorldBounds {
  let minX = viewportWorldRect.x;
  let minY = viewportWorldRect.y;
  let maxX = viewportWorldRect.x + viewportWorldRect.width;
  let maxY = viewportWorldRect.y + viewportWorldRect.height;

  for (const layer of layers) {
    if (!layer.visible) continue;
    const b = getRotatedLayerBounds(layer);
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }

  for (const pin of pins) {
    if (pin.x - 20 < minX) minX = pin.x - 20;
    if (pin.y - 20 < minY) minY = pin.y - 20;
    if (pin.x + 20 > maxX) maxX = pin.x + 20;
    if (pin.y + 20 > maxY) maxY = pin.y + 20;
  }

  for (const m of measurements) {
    for (const pt of [m.p1, m.p2]) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
  }

  minX -= padding;
  minY -= padding;
  maxX += padding;
  maxY += padding;

  const width = Math.max(200, maxX - minX);
  const height = Math.max(150, maxY - minY);

  return { minX, minY, maxX: minX + width, maxY: minY + height, width, height };
}

/**
 * Computes uniform aspect-preserving projection parameters between world bounds and mini-map pixels.
 */
export function getMinimapProjection(
  bounds: WorldBounds,
  mapWidth: number,
  mapHeight: number,
  inset = 8
): { scale: number; offsetX: number; offsetY: number } {
  const usableW = Math.max(10, mapWidth - inset * 2);
  const usableH = Math.max(10, mapHeight - inset * 2);
  const scale = Math.min(usableW / bounds.width, usableH / bounds.height);
  const drawnW = bounds.width * scale;
  const drawnH = bounds.height * scale;
  const offsetX = inset + (usableW - drawnW) / 2;
  const offsetY = inset + (usableH - drawnH) / 2;
  return { scale, offsetX, offsetY };
}

export function worldToMinimap(
  pt: Point2D,
  bounds: WorldBounds,
  mapWidth: number,
  mapHeight: number,
  inset = 8
): Point2D {
  const { scale, offsetX, offsetY } = getMinimapProjection(bounds, mapWidth, mapHeight, inset);
  return {
    x: offsetX + (pt.x - bounds.minX) * scale,
    y: offsetY + (pt.y - bounds.minY) * scale,
  };
}

export function minimapToWorld(
  pt: Point2D,
  bounds: WorldBounds,
  mapWidth: number,
  mapHeight: number,
  inset = 8
): Point2D {
  const { scale, offsetX, offsetY } = getMinimapProjection(bounds, mapWidth, mapHeight, inset);
  return {
    x: bounds.minX + (pt.x - offsetX) / scale,
    y: bounds.minY + (pt.y - offsetY) / scale,
  };
}

/**
 * Returns the canvas pan offset required to center a given world coordinate in the viewport.
 */
export function computePanToCenterWorldPoint(
  worldPt: Point2D,
  viewportWidth: number,
  viewportHeight: number,
  zoom: number
): Point2D {
  return {
    x: Math.round(viewportWidth / 2 - worldPt.x * zoom),
    y: Math.round(viewportHeight / 2 - worldPt.y * zoom),
  };
}

/**
 * Computes the new zoom and pan offset when zooming toward a specific anchor point
 * inside the viewport (e.g., cursor position during scroll-wheel zoom).
 */
export function computeZoomAroundPoint(
  currentZoom: number,
  currentPan: Point2D,
  targetZoom: number,
  anchorInViewport: Point2D,
  minZoom = 0.25,
  maxZoom = 3
): { zoom: number; pan: Point2D } {
  const clampedZoom = Math.max(minZoom, Math.min(maxZoom, Number(targetZoom.toFixed(3))));
  const safeCurrentZoom = Math.max(0.05, currentZoom);
  const worldX = (anchorInViewport.x - currentPan.x) / safeCurrentZoom;
  const worldY = (anchorInViewport.y - currentPan.y) / safeCurrentZoom;
  return {
    zoom: clampedZoom,
    pan: {
      x: Math.round(anchorInViewport.x - worldX * clampedZoom),
      y: Math.round(anchorInViewport.y - worldY * clampedZoom),
    },
  };
}

/**
 * Computes a zoom & pan transform that cleanly fits all visible layers and pins inside the viewport.
 */
export function computeFitViewTransform(
  layers: Pick<WorkspaceLayer, 'x' | 'y' | 'width' | 'height' | 'rotation' | 'visible'>[],
  pins: Pick<EvidencePin, 'x' | 'y'>[],
  viewportWidth: number,
  viewportHeight: number,
  padding = 64
): { zoom: number; pan: Point2D } {
  const visibleLayers = layers.filter((l) => l.visible);
  if (visibleLayers.length === 0 && pins.length === 0) {
    return { zoom: 1, pan: { x: 0, y: 0 } };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const layer of visibleLayers) {
    const b = getRotatedLayerBounds(layer);
    minX = Math.min(minX, b.minX);
    minY = Math.min(minY, b.minY);
    maxX = Math.max(maxX, b.maxX);
    maxY = Math.max(maxY, b.maxY);
  }
  for (const pin of pins) {
    minX = Math.min(minX, pin.x - 24);
    minY = Math.min(minY, pin.y - 24);
    maxX = Math.max(maxX, pin.x + 24);
    maxY = Math.max(maxY, pin.y + 24);
  }

  const contentW = Math.max(80, maxX - minX);
  const contentH = Math.max(80, maxY - minY);
  const availW = Math.max(120, viewportWidth - padding * 2);
  const availH = Math.max(120, viewportHeight - padding * 2);

  const zoom = Math.max(0.25, Math.min(1.5, Number(Math.min(availW / contentW, availH / contentH).toFixed(2))));
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;

  return {
    zoom,
    pan: computePanToCenterWorldPoint({ x: centerX, y: centerY }, viewportWidth, viewportHeight, zoom),
  };
}
