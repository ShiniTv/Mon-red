import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { List, Map as MapIcon, Maximize2, RefreshCw, ZoomIn, ZoomOut } from 'lucide-react';
import { api } from '../../api/client';
import { Button } from '../../components/ui/Button';
import { SelectMenu } from '../../components/ui/SelectMenu';
import type { DeviceStatus, TopologyNode, TopologyResponse } from '../../types';
import { DEVICE_TYPE_META, STATUS_META } from '../../components/ui/Primitives';
import { PageRoot } from '../../components/ui/EmptyWorkbench';
import { PageSituation } from '../../components/ui/PageSituation';
import {
  OperateRow,
  PageHeader,
  PanelShell,
} from '../../components/ui/ResponsiveData';
import { WorkbenchGrid } from '../../components/ui/WorkbenchGrid';

interface PositionedNode extends TopologyNode {
  x: number;
  y: number;
  depth: number;
}

interface LayoutLabel {
  id: string;
  text: string;
  x: number;
  y: number;
  kind: 'site' | 'dept';
}

const STATUS_STROKE: Record<DeviceStatus, string> = {
  online: 'var(--status-ok-fg)',
  degraded: 'var(--status-warn-fg)',
  offline: 'var(--status-danger-fg)',
  unreachable: 'var(--status-warn-fg)',
  maintenance: 'var(--accent-primary)',
  unknown: 'var(--text-muted)',
};

const STATUS_ORDER: DeviceStatus[] = [
  'online',
  'degraded',
  'offline',
  'unreachable',
  'maintenance',
];

const CARD_W = 176;
const CARD_H = 72;
const GAP_X = 22;
const GAP_Y = 96;
const GROUP_GAP_Y = 36;
const PAD = 40;
const MAX_COLS = 5;
/** Prefer readable cards; allow scroll instead of shrinking to unreadable fit. */
const MIN_FIT_ZOOM = 0.7;
const MAX_FIT_ZOOM = 2;
const MIN_MANUAL_ZOOM = 0.25;
const MAX_MANUAL_ZOOM = 2.5;
const NAME_X = 52;
const NAME_RIGHT_PAD = 28;

/** Approximate SVG sans truncation to keep labels inside a fixed width. */
function truncateToWidth(text: string, maxWidthPx: number, fontSize: number): string {
  const value = (text || '').trim();
  if (!value) return '';
  const avgChar = fontSize * 0.58;
  const maxChars = Math.max(1, Math.floor(maxWidthPx / avgChar));
  if (value.length <= maxChars) return value;
  if (maxChars <= 1) return '…';
  return `${value.slice(0, Math.max(1, maxChars - 1))}…`;
}

const STATUS_RANK: Record<DeviceStatus, number> = {
  offline: 0,
  unreachable: 1,
  degraded: 2,
  maintenance: 3,
  unknown: 4,
  online: 5,
};

function sortNodes(a: TopologyNode, b: TopologyNode) {
  const ra = STATUS_RANK[a.status] ?? 9;
  const rb = STATUS_RANK[b.status] ?? 9;
  if (ra !== rb) return ra - rb;
  const critOrder = { critical: 0, high: 1, warning: 2, normal: 3 } as const;
  const ca = critOrder[a.criticality] ?? 9;
  const cb = critOrder[b.criticality] ?? 9;
  if (ca !== cb) return ca - cb;
  return a.display_name.localeCompare(b.display_name, 'es');
}

function layoutTree(rawNodes: TopologyNode[], edges: TopologyResponse['edges']) {
  const idSet = new Set(rawNodes.map((n) => n.id));
  const childrenMap = new Map<string | null, TopologyNode[]>();
  for (const n of rawNodes) {
    const p = n.parent_device_id && idSet.has(n.parent_device_id) ? n.parent_device_id : null;
    const arr = childrenMap.get(p) ?? [];
    arr.push(n);
    childrenMap.set(p, arr);
  }
  for (const [, kids] of childrenMap) kids.sort(sortNodes);

  // Leaf-weighted width so parents sit above their subtrees
  const subtreeWidth = new Map<string, number>();
  function measure(id: string): number {
    if (subtreeWidth.has(id)) return subtreeWidth.get(id)!;
    const kids = childrenMap.get(id) ?? [];
    const w =
      kids.length === 0
        ? 1
        : kids.reduce((sum, ch) => sum + measure(ch.id), 0);
    subtreeWidth.set(id, w);
    return w;
  }

  const roots = (childrenMap.get(null) ?? []).slice().sort(sortNodes);
  for (const r of roots) measure(r.id);

  const positioned = new Map<string, PositionedNode>();
  const unit = CARD_W + GAP_X;

  function place(node: TopologyNode, depth: number, leftUnits: number) {
    const w = measure(node.id);
    const kids = childrenMap.get(node.id) ?? [];
    const centerUnits = leftUnits + w / 2;
    positioned.set(node.id, {
      ...node,
      x: PAD + centerUnits * unit,
      y: PAD + 28 + depth * GAP_Y,
      depth,
    });
    let cursor = leftUnits;
    for (const ch of kids) {
      const cw = measure(ch.id);
      place(ch, depth + 1, cursor);
      cursor += cw;
    }
  }

  let cursor = 0;
  for (const r of roots) {
    const w = measure(r.id);
    place(r, 0, cursor);
    cursor += w;
  }

  // Orphans not reached
  for (const n of rawNodes) {
    if (!positioned.has(n.id)) {
      place(n, 0, cursor);
      cursor += 1;
    }
  }

  const xs = Array.from(positioned.values()).map((n) => n.x);
  const ys = Array.from(positioned.values()).map((n) => n.y);
  const minX = Math.min(...xs, PAD);
  const maxX = Math.max(...xs, PAD);
  const maxY = Math.max(...ys, PAD);
  const shiftX = PAD + CARD_W / 2 - minX;
  if (Math.abs(shiftX) > 1) {
    for (const n of positioned.values()) n.x += shiftX;
  }

  const width = Math.max(PAD * 2 + CARD_W, maxX - minX + CARD_W + PAD * 2 + Math.abs(shiftX));
  const height = Math.max(PAD * 2 + CARD_H, maxY + CARD_H + PAD * 2);

  const drawnEdges = edges.filter((e) => positioned.has(e.source) && positioned.has(e.target));

  return {
    mode: 'tree' as const,
    nodes: Array.from(positioned.values()),
    map: positioned,
    edges: drawnEdges,
    labels: [] as LayoutLabel[],
    width,
    height,
  };
}

function layoutGrouped(rawNodes: TopologyNode[]) {
  const bySite = new Map<string, TopologyNode[]>();
  for (const n of rawNodes) {
    const site = (n.site_name || '').trim() || 'Sin sede';
    const arr = bySite.get(site) ?? [];
    arr.push(n);
    bySite.set(site, arr);
  }

  const siteNames = Array.from(bySite.keys()).sort((a, b) => {
    if (a === 'Sin sede') return 1;
    if (b === 'Sin sede') return -1;
    return a.localeCompare(b, 'es');
  });

  const positioned = new Map<string, PositionedNode>();
  const labels: LayoutLabel[] = [];
  let y = PAD;
  let maxCols = 1;

  for (const site of siteNames) {
    const siteNodes = bySite.get(site) ?? [];
    labels.push({
      id: `site-${site}`,
      text: site.toUpperCase(),
      x: PAD,
      y: y + 14,
      kind: 'site',
    });
    y += 28;

    const byDept = new Map<string, TopologyNode[]>();
    for (const n of siteNodes) {
      const dept = (n.department || '').trim() || 'General';
      const arr = byDept.get(dept) ?? [];
      arr.push(n);
      byDept.set(dept, arr);
    }
    const depts = Array.from(byDept.keys()).sort((a, b) => a.localeCompare(b, 'es'));

    for (const dept of depts) {
      const nodes = (byDept.get(dept) ?? []).slice().sort(sortNodes);
      if (depts.length > 1 || dept !== 'General') {
        labels.push({
          id: `dept-${site}-${dept}`,
          text: dept,
          x: PAD + 4,
          y: y + 12,
          kind: 'dept',
        });
        y += 24;
      }

      const cols = Math.min(MAX_COLS, Math.max(1, nodes.length));
      maxCols = Math.max(maxCols, cols);
      nodes.forEach((node, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        positioned.set(node.id, {
          ...node,
          x: PAD + CARD_W / 2 + col * (CARD_W + GAP_X),
          y: y + CARD_H / 2 + row * (CARD_H + 18),
          depth: 0,
        });
      });
      const rows = Math.ceil(nodes.length / cols);
      y += rows * (CARD_H + 18) + GROUP_GAP_Y;
    }
  }

  const width = Math.max(PAD * 2 + CARD_W, PAD * 2 + maxCols * (CARD_W + GAP_X));
  const height = Math.max(PAD * 2 + CARD_H, y + PAD);

  return {
    mode: 'grouped' as const,
    nodes: Array.from(positioned.values()),
    map: positioned,
    edges: [] as TopologyResponse['edges'],
    labels,
    width,
    height,
  };
}

export function TopologyPage({
  onSelectDevice,
  onSelectIncident,
  onToast,
}: {
  onSelectDevice: (id: string) => void;
  onSelectIncident?: (id: string) => void;
  onToast?: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}) {
  const [data, setData] = useState<TopologyResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [siteFilter, setSiteFilter] = useState<string>('all');
  const [zoom, setZoom] = useState(1);
  const [mobileView, setMobileView] = useState<'map' | 'list'>('list');
  const canvasRef = useRef<HTMLDivElement>(null);
  const fitZoomRef = useRef(1);
  const panRef = useRef<{ x: number; y: number; left: number; top: number } | null>(null);

  async function load() {
    setLoading(true);
    try {
      setData(await api.topology());
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Error cargando topología', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  const sites = useMemo(() => {
    const s = new Set<string>();
    for (const n of data?.nodes ?? []) {
      if (n.site_name) s.add(n.site_name);
    }
    return Array.from(s).sort();
  }, [data]);

  const layout = useMemo(() => {
    const rawNodes = (data?.nodes ?? []).filter(
      (n) => siteFilter === 'all' || n.site_name === siteFilter
    );
    const idSet = new Set(rawNodes.map((n) => n.id));
    const parentLinks = rawNodes.filter(
      (n) => n.parent_device_id && idSet.has(n.parent_device_id)
    ).length;
    const apiEdges = (data?.edges ?? []).filter(
      (e) => idSet.has(e.source) && idSet.has(e.target)
    );
    const hasHierarchy = parentLinks > 0 || apiEdges.length > 0;

    if (hasHierarchy) {
      const edges =
        apiEdges.length > 0
          ? apiEdges
          : rawNodes
              .filter((n) => n.parent_device_id && idSet.has(n.parent_device_id))
              .map((n) => ({
                source: n.parent_device_id as string,
                target: n.id,
                status: n.status,
              }));
      return layoutTree(rawNodes, edges);
    }
    return layoutGrouped(rawNodes);
  }, [data, siteFilter]);

  const applyFitZoom = useCallback(() => {
    const el = canvasRef.current;
    if (!el || layout.nodes.length === 0) return;
    const cw = el.clientWidth - 32;
    const ch = el.clientHeight - 32;
    if (cw <= 0 || ch <= 0) {
      requestAnimationFrame(() => {
        const retry = canvasRef.current;
        if (!retry || layout.nodes.length === 0) return;
        const rw = retry.clientWidth - 32;
        const rh = retry.clientHeight - 32;
        if (rw <= 0 || rh <= 0) return;
        const fit = Math.min(rw / layout.width, rh / layout.height);
        const next = Math.min(MAX_FIT_ZOOM, Math.max(MIN_FIT_ZOOM, Number(fit.toFixed(2))));
        fitZoomRef.current = next;
        setZoom(next);
      });
      return;
    }
    // Prefer readable scale; if content is larger than viewport, scroll instead of crushing to ~35%.
    const fit = Math.min(cw / layout.width, ch / layout.height);
    const next = Math.min(MAX_FIT_ZOOM, Math.max(MIN_FIT_ZOOM, Number(fit.toFixed(2))));
    fitZoomRef.current = next;
    setZoom(next);
  }, [layout.width, layout.height, layout.nodes.length]);

  useEffect(() => {
    applyFitZoom();
  }, [applyFitZoom, siteFilter, layout.mode, data]);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      const nearFit = Math.abs(zoom - fitZoomRef.current) < 0.08;
      if (nearFit) applyFitZoom();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [applyFitZoom, zoom]);

  const nodesBySite = useMemo(() => {
    const map = new Map<string, PositionedNode[]>();
    for (const n of layout.nodes) {
      const site = (n.site_name || '').trim() || 'Sin sede';
      const arr = map.get(site) ?? [];
      arr.push(n);
      map.set(site, arr);
    }
    return Array.from(map.entries()).sort(([a], [b]) => {
      if (a === 'Sin sede') return 1;
      if (b === 'Sin sede') return -1;
      return a.localeCompare(b, 'es');
    });
  }, [layout.nodes]);

  function onCanvasPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    // Mouse drag-to-pan; touch uses native overflow scrolling (touch-pan-*).
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const el = canvasRef.current;
    if (!el) return;
    const target = e.target as Element;
    if (target.closest('g.cursor-pointer')) return;
    panRef.current = {
      x: e.clientX,
      y: e.clientY,
      left: el.scrollLeft,
      top: el.scrollTop,
    };
    el.setPointerCapture(e.pointerId);
  }

  function onCanvasPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const pan = panRef.current;
    const el = canvasRef.current;
    if (!pan || !el) return;
    el.scrollLeft = pan.left - (e.clientX - pan.x);
    el.scrollTop = pan.top - (e.clientY - pan.y);
  }

  function onCanvasPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    panRef.current = null;
    try {
      canvasRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  }

  function openNode(n: TopologyNode) {
    if (n.open_incident_id && onSelectIncident) {
      onSelectIncident(n.open_incident_id);
    } else {
      onSelectDevice(n.id);
    }
  }

  const zoomControls = (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="w-8 px-0"
        onClick={() =>
          setZoom((z) => Math.max(MIN_MANUAL_ZOOM, Number((z - 0.15).toFixed(2))))
        }
        title="Alejar"
        aria-label="Alejar"
      >
        <ZoomOut className="w-3.5 h-3.5" />
      </Button>
      <span
        className="h-11 min-h-11 md:h-7 md:min-h-7 px-2.5 rounded-[var(--radius-control)] md:rounded-md text-[length:var(--type-label)] md:text-[length:var(--type-caption)] font-mono-num inline-flex items-center border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
        aria-live="polite"
      >
        {Math.round(zoom * 100)}%
      </span>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="w-8 px-0"
        onClick={() =>
          setZoom((z) => Math.min(MAX_MANUAL_ZOOM, Number((z + 0.15).toFixed(2))))
        }
        title="Acercar"
        aria-label="Acercar"
      >
        <ZoomIn className="w-3.5 h-3.5" />
      </Button>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={applyFitZoom}
        title="Ajustar al área visible"
      >
        <Maximize2 className="w-3.5 h-3.5" />
        Ajustar
      </Button>
    </>
  );

  const selectionLabel = siteFilter === 'all' ? 'Todas las sedes' : siteFilter;
  const linkCount = layout.mode === 'tree' ? layout.edges.length : 0;
  const fillWorkbench = layout.nodes.length > 0;

  return (
    <PageRoot className="md:overflow-hidden">
      <div className="hidden md:block shrink-0">
        <PageHeader
          title="Mapa de Topología de Red"
          subtitle={
            layout.mode === 'tree'
              ? 'Árbol de dependencias padre-hijo. Ideal para correlación anti-tormentas.'
              : 'Vista estructurada por sede y departamento. Asigna Nodo Padre en equipos para ver el árbol.'
          }
          actions={
            <>
              {sites.length > 0 && (
                <SelectMenu
                  label="Sede"
                  value={siteFilter}
                  onChange={setSiteFilter}
                  className="max-w-[11rem]"
                  options={[
                    { id: 'all', label: 'Todas las sedes' },
                    ...sites.map((s) => ({ id: s, label: s })),
                  ]}
                />
              )}
              <div className="flex items-center gap-1.5">{zoomControls}</div>
              <Button type="button" variant="secondary" size="sm" onClick={load}>
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Actualizar
              </Button>
            </>
          }
        />
      </div>

      <PageSituation
        variant="strip"
        eyebrow="Topología"
        title={`${layout.nodes.length} nodos`}
        detail={
          layout.mode === 'tree'
            ? `${linkCount} enlaces padre-hijo · ${selectionLabel}`
            : `Vista por sede · ${selectionLabel}`
        }
        chips={[
          { label: 'Nodos', value: layout.nodes.length, tone: 'neutral' },
          {
            label: 'Enlaces',
            value: layout.mode === 'tree' ? linkCount : '—',
            tone: 'neutral',
          },
          { label: 'Sede', value: siteFilter === 'all' ? 'Todas' : siteFilter, tone: 'neutral' },
        ]}
      />

      {/* Mobile: map/list + refresh */}
      <div className="md:hidden shrink-0 flex items-center gap-1.5">
        <Button
          type="button"
          variant={mobileView === 'map' ? 'primary' : 'secondary'}
          size="sm"
          className="flex-1"
          onClick={() => setMobileView('map')}
        >
          <MapIcon className="w-3.5 h-3.5" />
          Mapa
        </Button>
        <Button
          type="button"
          variant={mobileView === 'list' ? 'primary' : 'secondary'}
          size="sm"
          className="flex-1"
          onClick={() => setMobileView('list')}
        >
          <List className="w-3.5 h-3.5" />
          Por sede
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="!px-0 w-11 shrink-0"
          onClick={load}
          aria-label="Actualizar"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </Button>
      </div>

      <WorkbenchGrid layout="full" fill={fillWorkbench}>
        <div
          className={`min-w-0 flex flex-col gap-2 md:gap-2.5 ${
            fillWorkbench ? 'flex-1 min-h-0 md:flex-1 md:min-h-0' : ''
          }`}
        >
      <div className="shrink-0 flex flex-wrap items-center gap-2 px-0.5 py-1 border-b border-[var(--border-hairline)] text-[length:var(--type-caption)] text-[var(--text-secondary)]">
        {sites.length > 0 && (
          <SelectMenu
            label="Sede"
            value={siteFilter}
            onChange={setSiteFilter}
            className="md:hidden max-w-[9rem]"
            options={[
              { id: 'all', label: 'Todas' },
              ...sites.map((s) => ({ id: s, label: s })),
            ]}
          />
        )}
        <div className="hidden md:flex flex-wrap items-center gap-x-2 gap-y-1 flex-1 min-w-0">
          {STATUS_ORDER.map((status) => (
            <span key={status} className="inline-flex items-center gap-1">
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: STATUS_STROKE[status] }}
              />
              {STATUS_META[status].label}
            </span>
          ))}
        </div>
        <div className="hidden md:flex items-center gap-1.5 ml-auto">{zoomControls}</div>
        {layout.mode === 'grouped' && layout.nodes.length > 0 && (
          <span className="w-full md:w-auto text-[var(--text-muted)]">
            Sin árbol padre-hijo — asigna <span className="font-medium">Nodo Padre</span> en Equipos.
          </span>
        )}
      </div>

      {/* Mobile list-by-site */}
      {mobileView === 'list' && (
        <div className="md:hidden flex-1 min-h-0 overflow-y-auto overscroll-contain phone-tab-pad">
          {layout.nodes.length === 0 ? (
            <div className="px-1 py-2 text-left text-[length:var(--type-caption)] text-[var(--text-muted)]">
              Sin equipos para graficar.
            </div>
          ) : (
            <div className="space-y-3">
              {nodesBySite.map(([site, nodes]) => (
                <PanelShell
                  key={site}
                  title={site}
                  count={nodes.length}
                  bodyClassName="divide-y divide-[var(--border-hairline)]"
                >
                  {nodes
                    .slice()
                    .sort(sortNodes)
                    .map((n) => {
                      const chipClass =
                        n.status === 'online'
                          ? 'status-chip-ok'
                          : n.status === 'degraded' || n.status === 'unreachable'
                            ? 'status-chip-warn'
                            : n.status === 'offline'
                              ? 'status-chip-danger'
                              : 'status-chip-neutral';
                      return (
                        <OperateRow
                          key={n.id}
                          onClick={() => openNode(n)}
                          title={n.display_name}
                          chips={
                            <>
                              <span className={`status-chip ${chipClass}`}>
                                {STATUS_META[n.status]?.label ?? n.status}
                              </span>
                              {n.open_incidents > 0 && (
                                <span className="status-chip status-chip-danger font-mono-num">
                                  {n.open_incidents} inc.
                                </span>
                              )}
                            </>
                          }
                          meta={
                            <>
                              <span className="font-mono-num">{n.ip_address}</span>
                              {n.department && <span>{n.department}</span>}
                              <span className="uppercase">
                                {(DEVICE_TYPE_META[n.device_type] ?? DEVICE_TYPE_META.other).short}
                              </span>
                            </>
                          }
                          metric={
                            n.last_latency_ms != null ? (
                              <span className="font-mono-num text-[length:var(--type-caption)]">
                                {n.last_latency_ms.toFixed(0)} ms
                              </span>
                            ) : undefined
                          }
                        />
                      );
                    })}
                </PanelShell>
              ))}
            </div>
          )}
        </div>
      )}

      <div
        ref={canvasRef}
        onPointerDown={onCanvasPointerDown}
        onPointerMove={onCanvasPointerMove}
        onPointerUp={onCanvasPointerUp}
        onPointerCancel={onCanvasPointerUp}
        className={`rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] overflow-auto p-2 md:p-3 flex-1 min-h-[50vh] md:min-h-0 [scrollbar-gutter:stable] touch-pan-x touch-pan-y ${
          mobileView === 'list' ? 'hidden md:block' : ''
        }`}
        style={{ WebkitOverflowScrolling: 'touch' }}
      >
        {layout.nodes.length === 0 ? (
          <div className="px-1 py-2 text-left text-[length:var(--type-caption)] text-[var(--text-muted)]">
            Sin equipos para graficar. Registra routers, switches y servidores; opcionalmente asigna
            &quot;Nodo Padre&quot; para el árbol.
          </div>
        ) : (
          <svg
            width={layout.width * zoom}
            height={layout.height * zoom}
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            className="mx-auto block select-none"
          >
            {layout.labels.map((lab) => {
              const fontSize = lab.kind === 'site' ? 12 : 11;
              const maxW = Math.max(80, layout.width - lab.x - PAD);
              const shown = truncateToWidth(lab.text, maxW, fontSize);
              return (
                <text
                  key={lab.id}
                  x={lab.x}
                  y={lab.y}
                  fontSize={fontSize}
                  fontWeight={lab.kind === 'site' ? 700 : 500}
                  letterSpacing={lab.kind === 'site' ? 1.2 : 0}
                  fill={lab.kind === 'site' ? 'var(--text-primary)' : 'var(--text-muted)'}
                >
                  <title>{lab.text}</title>
                  {shown}
                </text>
              );
            })}

            {layout.edges.map((e) => {
              const src = layout.map.get(e.source);
              const dst = layout.map.get(e.target);
              if (!src || !dst) return null;
              const stroke = STATUS_STROKE[e.status] ?? 'var(--text-muted)';
              const midY = (src.y + dst.y) / 2;
              const d = `M ${src.x} ${src.y + CARD_H / 2} C ${src.x} ${midY}, ${dst.x} ${midY}, ${dst.x} ${dst.y - CARD_H / 2}`;
              return (
                <path
                  key={`${e.source}-${e.target}`}
                  d={d}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={e.status === 'offline' || e.status === 'unreachable' ? 2.4 : 1.5}
                  strokeDasharray={e.status === 'unreachable' ? '5 4' : undefined}
                  opacity={0.7}
                />
              );
            })}

            {layout.nodes.map((n) => {
              const stroke =
                n.is_root_cause ? 'var(--status-warn-fg)' : STATUS_STROKE[n.status] ?? 'var(--text-muted)';
              const meta = DEVICE_TYPE_META[n.device_type] ?? DEVICE_TYPE_META.other;
              const stressed =
                n.status === 'offline' || n.status === 'unreachable' || n.is_root_cause;
              const alert =
                stressed || n.open_incidents > 0;
              const w = CARD_W - 10;
              return (
                <g
                  key={n.id}
                  transform={`translate(${n.x - CARD_W / 2}, ${n.y - CARD_H / 2})`}
                  onClick={() => openNode(n)}
                  className={`cursor-pointer ${stressed ? 'topology-node-pulse' : ''}`}
                >
                  <rect
                    width={w}
                    height={CARD_H}
                    rx={10}
                    fill="var(--bg-surface)"
                    stroke={stroke}
                    strokeWidth={stressed ? 3.2 : alert ? 2.4 : 1.25}
                    opacity={0.98}
                  />
                  {/* Type chip */}
                  <rect
                    x={10}
                    y={10}
                    width={34}
                    height={18}
                    rx={5}
                    fill="var(--bg-subtle)"
                    stroke="var(--border-hairline)"
                  />
                  <text
                    x={27}
                    y={23}
                    textAnchor="middle"
                    fontSize={8}
                    fontWeight={700}
                    fill="var(--text-muted)"
                    letterSpacing={0.4}
                  >
                    {meta.short}
                  </text>
                  {/* Status ring */}
                  <circle cx={w - 16} cy={19} r={5.5} fill="none" stroke={stroke} strokeWidth={1.5} />
                  <circle cx={w - 16} cy={19} r={3} fill={stroke} />
                  {n.open_incidents > 0 && (
                    <circle cx={w - 6} cy={10} r={4} fill="var(--status-danger-fg)" />
                  )}
                  <text x={NAME_X} y={23} fontSize={12} fontWeight={600} fill="var(--text-primary)">
                    <title>{n.display_name}</title>
                    {truncateToWidth(
                      n.display_name,
                      Math.max(40, w - NAME_X - NAME_RIGHT_PAD),
                      12
                    )}
                  </text>
                  <text x={12} y={48} fontSize={10} fill="var(--text-muted)" fontFamily="monospace">
                    {n.ip_address}
                  </text>
                  <text
                    x={w - 12}
                    y={48}
                    textAnchor="end"
                    fontSize={10}
                    fill="var(--text-secondary)"
                    fontFamily="monospace"
                  >
                    {n.last_latency_ms != null ? `${n.last_latency_ms.toFixed(0)} ms` : '—'}
                  </text>
                  <text x={12} y={63} fontSize={9} fill="var(--text-muted)">
                    {STATUS_META[n.status]?.label ?? n.status}
                    {n.open_incidents > 0 ? ` · ${n.open_incidents} inc.` : ''}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
      </div>

      {/* Mobile bottom zoom bar */}
      {mobileView === 'map' && layout.nodes.length > 0 && (
        <div className="md:hidden shrink-0 flex items-center justify-center gap-2 pb-[env(safe-area-inset-bottom)]">
          {zoomControls}
        </div>
      )}
        </div>
      </WorkbenchGrid>
    </PageRoot>
  );
}
