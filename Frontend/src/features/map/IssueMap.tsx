import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Layers, LocateFixed } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { STATUS_HEX, STATUS_LABEL } from '@/lib/format';
import { currentPosition, MUMBAI } from '@/lib/geo';
import type { IssueSummary } from '@/lib/types';
import { cx } from '@/ui';

const BASEMAPS: Record<'streets' | 'satellite', { url: string; attribution: string }> = {
  // OpenStreetMap's public tiles suit development and light use only. For launch, set
  // VITE_TILE_URL / VITE_TILE_ATTRIBUTION to a keyed provider (MapTiler, Stadia, etc.).
  streets: {
    url: import.meta.env.VITE_TILE_URL ?? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: import.meta.env.VITE_TILE_ATTRIBUTION ?? '&copy; OpenStreetMap contributors',
  },
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Imagery &copy; Esri',
  },
};
type Basemap = keyof typeof BASEMAPS;

function pinIcon(issue: IssueSummary, selected: boolean): L.DivIcon {
  const color = STATUS_HEX[issue.status];
  const size = selected ? 30 : issue.priority >= 70 ? 22 : issue.priority >= 45 ? 18 : 15;
  const ring = selected ? `0 0 0 4px ${color}33,` : '';
  return L.divIcon({
    className: 'issue-pin',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<span style="display:block;width:${size}px;height:${size}px;border-radius:50%;background:${color};border:2px solid #fff;box-shadow:${ring}0 1px 3px rgb(0 0 0/.35)"></span>`,
  });
}

export interface MapView {
  bbox: [number, number, number, number];
  center: [number, number];
}

interface Props {
  issues?: IssueSummary[];
  selected?: number | null;
  onSelect?: (n: number) => void;
  onViewChange?: (v: MapView) => void;
  /** Picker mode: shows a fixed centre pin; the map centre is the chosen point. */
  picker?: boolean;
  onPick?: (lat: number, lon: number) => void;
  center?: [number, number];
  zoom?: number;
  className?: string;
  locateOnMount?: boolean;
}

export function IssueMap({
  issues = [],
  selected = null,
  onSelect,
  onViewChange,
  picker,
  onPick,
  center,
  zoom = 15,
  className,
  locateOnMount,
}: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const tiles = useRef<L.TileLayer | null>(null);
  const markers = useRef<L.LayerGroup | null>(null);
  const cb = useRef({ onSelect, onViewChange, onPick });
  cb.current = { onSelect, onViewChange, onPick };
  const [basemap, setBasemap] = useState<Basemap>('streets');
  const [locating, setLocating] = useState(false);

  useEffect(() => {
    if (!el.current) return;
    const m = L.map(el.current, { zoomControl: false, attributionControl: true }).setView(center ?? MUMBAI, zoom);
    L.control.zoom({ position: 'bottomright' }).addTo(m);
    markers.current = L.layerGroup().addTo(m);
    const emit = () => {
      const b = m.getBounds();
      const c = m.getCenter();
      cb.current.onViewChange?.({
        bbox: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()],
        center: [c.lat, c.lng],
      });
      cb.current.onPick?.(c.lat, c.lng);
    };
    m.on('moveend', emit);
    // Leaflet does not notice container resizes (panels opening, rotation, layout shifts).
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(el.current);
    map.current = m;
    emit();
    if (locateOnMount && !center) {
      currentPosition(6000)
        .then((p) => m.setView(p, 16))
        .catch(() => undefined);
    }
    return () => {
      ro.disconnect();
      m.remove();
      map.current = null;
    };
    // Created once; later centre changes go through the effect below.
  }, []);

  useEffect(() => {
    if (map.current && center) map.current.setView(center, Math.max(map.current.getZoom(), zoom));
  }, [center?.[0], center?.[1]]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    tiles.current?.remove();
    const b = BASEMAPS[basemap];
    tiles.current = L.tileLayer(b.url, { attribution: b.attribution, maxZoom: 19, detectRetina: true }).addTo(m);
  }, [basemap]);

  useEffect(() => {
    const g = markers.current;
    if (!g || picker) return;
    g.clearLayers();
    for (const issue of issues) {
      const isSel = issue.number === selected;
      L.marker([issue.lat, issue.lon], {
        icon: pinIcon(issue, isSel),
        zIndexOffset: isSel ? 1000 : issue.priority,
        keyboard: true,
        title: `${issue.title} (${STATUS_LABEL[issue.status]})`,
      })
        .on('click', () => cb.current.onSelect?.(issue.number))
        .addTo(g);
    }
  }, [issues, selected, picker]);

  const locate = async () => {
    setLocating(true);
    try {
      map.current?.setView(await currentPosition(), 17);
    } catch {
      /* the picker shows its own guidance; the map just stays put */
    } finally {
      setLocating(false);
    }
  };

  return (
    <div className={cx('relative isolate overflow-hidden', className)}>
      <div ref={el} className={cx('absolute inset-0', basemap === 'streets' && 'map-muted')} />
      {picker && (
        <div className="pointer-events-none absolute inset-0 z-[500] flex items-center justify-center">
          <svg width="36" height="48" viewBox="0 0 36 48" className="-translate-y-6 drop-shadow" aria-hidden>
            <path d="M18 47s16-17.4 16-29A16 16 0 0 0 2 18c0 11.6 16 29 16 29z" fill="#E8771E" stroke="#fff" strokeWidth="2" />
            <circle cx="18" cy="18" r="6" fill="#fff" />
          </svg>
        </div>
      )}
      <div className="absolute top-3 right-3 z-[500] flex flex-col gap-2">
        <MapButton label={basemap === 'streets' ? 'Show satellite' : 'Show streets'} onClick={() => setBasemap(basemap === 'streets' ? 'satellite' : 'streets')}>
          <Layers className="size-4" />
        </MapButton>
        <MapButton label="Go to my location" onClick={locate} busy={locating}>
          <LocateFixed className="size-4" />
        </MapButton>
      </div>
    </div>
  );
}

function MapButton({ label, onClick, children, busy }: { label: string; onClick: () => void; children: React.ReactNode; busy?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      disabled={busy}
      className="flex size-10 items-center justify-center rounded-ctl bg-surface text-ink shadow-float transition-colors hover:bg-canvas disabled:text-ink-3"
    >
      {children}
    </button>
  );
}
