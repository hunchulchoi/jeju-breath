"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { LayerGroup, Map as LeafletMap } from "leaflet";
import "leaflet/dist/leaflet.css";
import { RULES } from "@/lib/rules";
import type { Stats, StatsMapCell } from "@/lib/stats";
import { INTENSITY_COLORS, INTENSITY_LABELS, INTENSITY_TEXT } from "@/lib/types";
import { AEWOL_CENTER } from "../components/odorMapCommon";

const hourLabel = (hour: number) => `${hour}시~${hour + 1}시`;
const cellKey = (cell: StatsMapCell) => `${cell.grid_lat},${cell.grid_lng}`;

export default function StatsTimeMap({ stats, loading, rangeText }: { stats: Stats; loading: boolean; rangeText: string }) {
  const [hour, setHour] = useState(() => stats.map_by_hour.find((h) => h.cells.length)?.hour ?? 0);
  const [playing, setPlaying] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const layerRef = useRef<LayerGroup | null>(null);
  const leafletRef = useRef<typeof import("leaflet") | null>(null);
  const allCells = useMemo(() => stats.map_by_hour.flatMap((h) => h.cells), [stats.map_by_hour]);
  const cells = stats.map_by_hour[hour].cells;
  const count = cells.reduce((sum, cell) => sum + cell.count, 0);
  const shown = cells.find((cell) => cellKey(cell) === selected);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      setReducedMotion(preference.matches);
      if (preference.matches) setPlaying(false);
    };
    update();
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (loading) setPlaying(false);
  }, [loading]);

  useEffect(() => {
    if (!playing || loading || reducedMotion) return;
    if (hour === 23) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setSelected(null);
      setHour((h) => h + 1);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [playing, hour, loading, reducedMotion]);

  useEffect(() => {
    let disposed = false;
    let tileTimer: ReturnType<typeof setTimeout> | undefined;
    import("leaflet").then((L) => {
      if (disposed || !mapEl.current) return;
      leafletRef.current = L;
      const map = L.map(mapEl.current, { zoomControl: false, zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false })
        .setView([AEWOL_CENTER.lat, AEWOL_CENTER.lng], 12);
      L.control.zoom({ position: "topright" }).addTo(map);
      const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 18,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      });
      let loaded = false;
      tiles.on("tileload", () => {
        loaded = true;
        clearTimeout(tileTimer);
        if (!disposed) setFailed(false);
      });
      tiles.on("tileerror", () => {
        if (!loaded && !disposed) setFailed(true);
      });
      tileTimer = setTimeout(() => { if (!loaded && !disposed) setFailed(true); }, 10000);
      tiles.addTo(map);
      layerRef.current = L.layerGroup().addTo(map);
      map.on("click", () => setSelected(null));
      mapRef.current = map;
      setReady(true);
    }).catch(() => { if (!disposed) setFailed(true); });
    return () => {
      disposed = true;
      clearTimeout(tileTimer);
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, []);

  // 시간대를 바꿔도 같은 범위로 비교하도록 기간 전체 제보로 한 번만 맞춘다.
  useEffect(() => {
    const L = leafletRef.current;
    if (!ready || !L || !mapRef.current || !allCells.length) return;
    const bounds = L.latLngBounds(allCells.map((cell) => [cell.grid_lat, cell.grid_lng]));
    mapRef.current.fitBounds(bounds, { padding: [32, 32], maxZoom: 14, animate: false });
  }, [ready, allCells]);

  useEffect(() => {
    const L = leafletRef.current;
    const layer = layerRef.current;
    if (!ready || !L || !layer) return;
    layer.clearLayers();
    for (const cell of cells) {
      const size = Math.min(64, 36 + Math.sqrt(cell.count) * 4);
      const label = `제보 ${cell.count}건, 가장 높은 강도 ${cell.max_intensity}`;
      const icon = L.divIcon({
        className: "",
        html: `<span class="stats-map-marker" style="width:${size}px;height:${size}px;background:${INTENSITY_COLORS[cell.max_intensity]};color:${INTENSITY_TEXT[cell.max_intensity]}">${cell.count}</span>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
      });
      L.marker([cell.grid_lat, cell.grid_lng], { icon, title: label, alt: label })
        .on("click", () => setSelected(cellKey(cell))).addTo(layer);
    }
  }, [ready, cells]);

  function choose(next: number) {
    setPlaying(false);
    setSelected(null);
    setHour(next);
  }

  return (
    <section className="card stats-time-map" aria-labelledby="stats-map-title">
      <h2 id="stats-map-title">시간대별 제보 지도</h2>
      <p>{rangeText} · 서울 시각 기준이에요.{stats.range.days > 1 ? " 이 기간의 같은 시간대 제보를 모두 모았어요." : ""}</p>
      <p className="muted">원의 숫자는 제보 건수예요. 많을수록 원이 커지고, 색은 그곳에서 가장 높은 강도예요. 위치는 약 {RULES.gridMeters}m 격자로 보여요.</p>
      <div className="stats-time-status" aria-live="polite" aria-atomic="true">
        <strong>{hourLabel(hour)}</strong> · 제보 {count}건 · {cells.length}곳
      </div>
      <label htmlFor="stats-map-hour">보고 싶은 시간대를 골라 주세요</label>
      <input id="stats-map-hour" className="stats-hour-slider" type="range" min={0} max={23} step={1} value={hour}
        aria-valuetext={`${hourLabel(hour)}, 제보 ${count}건`} disabled={loading || !allCells.length}
        onChange={(e) => choose(Number(e.target.value))} />
      <div className="stats-time-controls">
        <button type="button" className="btn secondary" disabled={loading || hour === 0 || !allCells.length} onClick={() => choose(hour - 1)}>이전</button>
        <button type="button" className="btn" disabled={loading || !allCells.length || reducedMotion} aria-pressed={playing}
          onClick={() => {
            setSelected(null);
            if (!playing && hour === 23) setHour(0);
            setPlaying((v) => !v);
          }}>{playing ? "일시정지" : "재생"}</button>
        <button type="button" className="btn secondary" disabled={loading || hour === 23 || !allCells.length} onClick={() => choose(hour + 1)}>다음</button>
      </div>
      {reducedMotion ? <p className="muted">움직임 줄이기 설정을 사용 중이에요. 이전·다음 버튼으로 살펴봐 주세요.</p> : null}
      {!allCells.length ? <p>이 기간에는 제보가 없어요.</p> : count === 0 ? <p>이 시간대에는 제보가 없어요.</p> : null}
      {failed ? <p role="status">지도를 불러오지 못했어요. 아래 표로 제보를 확인해 주세요.</p> : null}
      <div ref={mapEl} className="map stats-map" role="region" aria-label={`${hourLabel(hour)} 제보 지도`} />
      {shown ? <p className="stats-selected" role="status">선택한 곳 · 제보 {shown.count}건 · 가장 높은 강도 {shown.max_intensity} ({INTENSITY_LABELS[shown.max_intensity].short})</p> : null}
      <ul className="chart-legend" aria-label="가장 높은 강도 색상 범례">
        {[1, 2, 3, 4, 5].map((n) => <li key={n}><span className="swatch" style={{ background: INTENSITY_COLORS[n] }} aria-hidden="true" />{n} {INTENSITY_LABELS[n].short}</li>)}
      </ul>
      <details className="chart-table" open={failed || undefined}>
        <summary>이 시간대 표로 보기</summary>
        <table>
          <caption>{hourLabel(hour)} 격자별 제보</caption>
          <thead><tr><th scope="col">격자 위치 (위도, 경도)</th><th scope="col">제보</th><th scope="col">최고 강도</th></tr></thead>
          <tbody>{cells.length ? cells.map((cell) => <tr key={cellKey(cell)}><th scope="row">{cell.grid_lat.toFixed(4)}, {cell.grid_lng.toFixed(4)}</th><td>{cell.count}건</td><td>{cell.max_intensity}</td></tr>) : <tr><td colSpan={3}>이 시간대에는 제보가 없어요.</td></tr>}</tbody>
        </table>
      </details>
    </section>
  );
}
