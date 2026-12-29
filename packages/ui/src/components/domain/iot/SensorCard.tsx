import React from 'react';
import {
  Thermometer,
  Droplets,
  Wind,
  CloudFog,
  Activity,
  Zap,
  ArrowUp,
  ArrowDown,
  ArrowRight,
  MapPin,
  Battery,
  BatteryWarning,
} from 'lucide-react';

// ─────────────────────────────────────────────────────────────────────────────
// SensorCard — density-aware IoT domain component
//
// Demonstrates adding a completely new domain to HARI by registering new
// components in the ComponentRegistry without touching the compiler or renderer.
//
// Executive: status chip + single value (wall-level glance)
// Operator:  last reading + trend + alert threshold
// Expert:    raw telemetry, firmware version, sampling rate
// ─────────────────────────────────────────────────────────────────────────────

export interface SensorReading {
  id: string;
  name: string;
  location: string;
  type: 'temperature' | 'humidity' | 'pressure' | 'co2' | 'motion' | 'power';
  value: number;
  unit: string;
  status: 'ok' | 'warning' | 'critical' | 'offline';
  threshold?: { warn: number; critical: number };
  trend?: 'rising' | 'falling' | 'stable';
  lastSeen: string; // ISO
  battery?: number; // 0-100
  // Expert-only fields
  firmwareVersion?: string;
  samplingRateHz?: number;
  rawPayload?: Record<string, unknown>;
}

const STATUS = {
  ok:       { bg: 'light-dark(#f0fdf4, var(--hari-success-subtle))', text: 'light-dark(#15803d, var(--hari-success-text))', border: 'light-dark(#86efac, #166534)', dot: '#22c55e' },
  warning:  { bg: 'light-dark(#fefce8, var(--hari-warning-subtle))', text: 'light-dark(#a16207, var(--hari-warning-text))', border: 'light-dark(#fde68a, #854d0e)', dot: '#eab308' },
  critical: { bg: 'light-dark(#fef2f2, var(--hari-danger-subtle))', text: 'light-dark(#dc2626, var(--hari-danger-text))', border: 'light-dark(#fecaca, #991b1b)', dot: '#ef4444' },
  offline:  { bg: 'light-dark(#f8fafc, var(--hari-surface-alt))', text: 'light-dark(#64748b, var(--hari-text-secondary))', border: 'light-dark(#e2e8f0, var(--hari-border))', dot: 'light-dark(#94a3b8, var(--hari-text-muted))' },
};

const TYPE_ICON: Record<SensorReading['type'], React.ElementType> = {
  temperature: Thermometer,
  humidity:    Droplets,
  pressure:    Wind,
  co2:         CloudFog,
  motion:      Activity,
  power:       Zap,
};

const TREND_ICON: Record<string, React.ElementType> = { rising: ArrowUp, falling: ArrowDown, stable: ArrowRight };

interface Props {
  sensor: SensorReading;
  density?: 'executive' | 'operator' | 'expert';
  onExplain?: (id: string) => void;
}

export function SensorCard({ sensor, density = 'operator', onExplain }: Props) {
  const s = STATUS[sensor.status] ?? STATUS.ok; // guard against unexpected status values
  const isCompact = density === 'executive';
  const Icon = TYPE_ICON[sensor.type] ?? Activity; // Activity as generic fallback for unknown types
  const TrendIcon = sensor.trend ? (TREND_ICON[sensor.trend] ?? null) : null;

  return (
    <div
      style={{
        backgroundColor: s.bg,
        border: `1px solid ${s.border}`,
        borderRadius: 'var(--hari-radius-lg)',
        padding: isCompact ? '0.625rem 0.875rem' : '1rem 1.125rem',
        position: 'relative',
      }}
    >
      {/* Why button */}
      {onExplain && (
        <button
          onClick={() => onExplain(sensor.id)}
          style={{
            position: 'absolute', top: '0.5rem', right: '0.5rem',
            padding: '0.1rem 0.375rem',
            borderRadius: 'var(--hari-radius-sm)',
            border: `1px solid ${s.border}`,
            backgroundColor: 'light-dark(rgba(255,255,255,0.7), rgba(0,0,0,0.3))',
            color: s.text,
            fontSize: '0.6rem', fontWeight: 700, cursor: 'pointer',
          }}
        >
          Why?
        </button>
      )}

      {/* Status dot + name */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: isCompact ? '0.25rem' : '0.375rem', paddingRight: onExplain ? '2.5rem' : undefined /* keep clear of the Why button */ }}>
        <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: s.dot, display: 'inline-block', flexShrink: 0 }} />
        <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'light-dark(#64748b, var(--hari-text-secondary))', textTransform: 'uppercase', letterSpacing: '0.06em', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
          <Icon size={14} style={{ flexShrink: 0 }} />
          {sensor.name}
        </span>
      </div>

      {/* Value */}
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.25rem' }}>
        <span style={{ fontSize: isCompact ? '1.375rem' : '1.875rem', fontWeight: 700, color: s.text, lineHeight: 1 }}>
          {sensor.status === 'offline' ? '—' : sensor.value}
        </span>
        <span style={{ fontSize: '0.8rem', color: 'light-dark(#64748b, var(--hari-text-secondary))' }}>{sensor.unit}</span>
        {sensor.trend && !isCompact && TrendIcon && (
          <span style={{ fontSize: '0.875rem', color: sensor.trend === 'rising' ? 'light-dark(#dc2626, var(--hari-danger-text))' : sensor.trend === 'falling' ? 'light-dark(#16a34a, var(--hari-success-text))' : 'light-dark(#94a3b8, var(--hari-text-muted))', marginLeft: '0.25rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center' }}>
            <TrendIcon size={16} />
          </span>
        )}
      </div>

      {/* Operator: threshold bar + location + battery */}
      {!isCompact && (
        <div style={{ marginTop: '0.5rem' }}>
          {sensor.threshold && (
            <ThresholdBar value={sensor.value} threshold={sensor.threshold} status={sensor.status} />
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '0.375rem', fontSize: '0.7rem', color: 'light-dark(#94a3b8, var(--hari-text-muted))' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}><MapPin size={12} /> {sensor.location}</span>
            <span>{timeAgo(sensor.lastSeen)}</span>
            {sensor.battery != null && (
              <span style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                {sensor.battery > 20 ? <Battery size={12} /> : <BatteryWarning size={12} />} {sensor.battery}%
              </span>
            )}
          </div>
        </div>
      )}

      {/* Expert: firmware + sampling rate + raw payload */}
      {density === 'expert' && (
        <div
          style={{
            marginTop: '0.625rem',
            paddingTop: '0.5rem',
            borderTop: `1px dashed ${s.border}`,
            fontSize: '0.7rem',
            color: 'light-dark(#94a3b8, var(--hari-text-muted))',
            fontFamily: 'monospace',
            display: 'flex',
            flexWrap: 'wrap',
            gap: '0.75rem',
          }}
        >
          {sensor.firmwareVersion && <span>fw {sensor.firmwareVersion}</span>}
          {sensor.samplingRateHz && <span>{sensor.samplingRateHz} Hz</span>}
          {sensor.rawPayload && (
            <details style={{ width: '100%' }}>
              <summary style={{ cursor: 'pointer', color: 'light-dark(#64748b, var(--hari-text-secondary))' }}>raw payload</summary>
              <pre style={{ margin: '0.25rem 0 0', whiteSpace: 'pre-wrap', fontSize: '0.65rem' }}>
                {JSON.stringify(sensor.rawPayload, null, 2)}
              </pre>
            </details>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function ThresholdBar({ value, threshold, status }: { value: number; threshold: { warn: number; critical: number }; status: string }) {
  const max = threshold.critical * 1.2;
  const pct = Math.min(100, (value / max) * 100);
  const barColor = status === 'critical' ? '#ef4444' : status === 'warning' ? '#eab308' : '#22c55e';

  return (
    <div style={{ position: 'relative', height: '6px', backgroundColor: 'light-dark(#e2e8f0, var(--hari-border))', borderRadius: 'var(--hari-radius-sm)', overflow: 'visible' }}>
      <div style={{ position: 'absolute', left: 0, top: 0, width: `${pct}%`, height: '100%', backgroundColor: barColor, borderRadius: 'var(--hari-radius-sm)', transition: 'width 0.3s' }} />
      {/* Warn marker */}
      <div style={{ position: 'absolute', left: `${(threshold.warn / max) * 100}%`, top: '-2px', width: '2px', height: '10px', backgroundColor: '#eab308' }} />
      {/* Critical marker */}
      <div style={{ position: 'absolute', left: `${(threshold.critical / max) * 100}%`, top: '-2px', width: '2px', height: '10px', backgroundColor: '#ef4444' }} />
    </div>
  );
}

function timeAgo(iso: string): string {
  if (!iso) return 'unknown';
  const ts = new Date(iso).getTime();
  if (isNaN(ts)) return 'unknown';
  const sec = Math.floor((Date.now() - ts) / 1000);
  if (sec < 0) return 'just now';
  if (sec < 60) return `${sec}s ago`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
  return `${Math.floor(sec / 3600)}h ago`;
}
