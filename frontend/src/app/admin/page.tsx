'use client';

import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { AiTelemetryCards } from '@/components/admin/AiTelemetryCards';
import { buildMonotoneSplinePath, type Point2D } from '@/lib/splinePath';
import {
  Activity,
  AlertCircle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Bot,
  Camera,
  Check,
  Copy,
  Dumbbell,
  Plus,
  RefreshCw,
  ShieldAlert,
  Users,
  Utensils,
  X,
} from 'lucide-react';
import {
  adminApi,
  type AdminRecentError,
  type AdminStatsData,
  type AdminStatsRange,
  type AdminStatsSeriesPoint,
} from '@/lib/adminApi';

type ChartMetricKey = 'workouts' | 'new_users' | 'ai_plan_uses' | 'ai_pose_uses';

const RANGE_OPTIONS: Array<{ value: AdminStatsRange; label: string }> = [
  { value: '7d', label: '7 ngày' },
  { value: '30d', label: '30 ngày' },
  { value: '90d', label: '90 ngày' },
];

const CHART_METRICS: Array<{ key: ChartMetricKey; label: string; unit: string }> = [
  { key: 'workouts', label: 'Buổi tập', unit: 'buổi' },
  { key: 'new_users', label: 'Users mới', unit: 'users' },
  { key: 'ai_plan_uses', label: 'AI Đề xuất', unit: 'lượt' },
  { key: 'ai_pose_uses', label: 'AI Pose', unit: 'lượt' },
];

function formatNumber(n: number): string {
  return n.toLocaleString('vi-VN');
}

function formatErrorTimestamp(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm} ${hh}:${min}`;
}

function toTitleCase(input: string): string {
  return input
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => {
      let idx = -1;
      for (let i = 0; i < w.length; i++) {
        if (w[i].toLowerCase() !== w[i].toUpperCase()) {
          idx = i;
          break;
        }
      }
      if (idx < 0) return w;
      return w.slice(0, idx) + w[idx].toUpperCase() + w.slice(idx + 1);
    })
    .join(' ');
}

interface DeltaInfo {
  label: string;
  trend: 'up' | 'down' | 'flat';
}

function computeDelta(current: number, prev?: number): DeltaInfo | null {
  if (prev === undefined || prev === null) return null;
  if (prev === 0 && current === 0) return { label: '0%', trend: 'flat' };
  if (prev === 0 && current > 0) return { label: '+100%', trend: 'up' };
  const pct = ((current - prev) / prev) * 100;
  const rounded = Math.round(Math.abs(pct) * 10) / 10;
  if (pct > 0.05) return { label: `+${rounded}%`, trend: 'up' };
  if (pct < -0.05) return { label: `-${rounded}%`, trend: 'down' };
  return { label: '0%', trend: 'flat' };
}

function DeltaBadge({ delta }: { delta: DeltaInfo | null }) {
  if (!delta) return null;
  if (delta.trend === 'up') {
    return (
      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15 text-[11px] font-semibold font-mono tabular-nums">
        <ArrowUpRight className="w-3 h-3" />
        {delta.label}
      </span>
    );
  }
  if (delta.trend === 'down') {
    return (
      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-rose-50 text-rose-700 ring-1 ring-rose-600/15 text-[11px] font-semibold font-mono tabular-nums">
        <ArrowDownRight className="w-3 h-3" />
        {delta.label}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[11px] font-semibold font-mono tabular-nums">
      0%
    </span>
  );
}

function MiniSparkline({ values, color = '#2563EB' }: { values: number[]; color?: string }) {
  const gradId = useId();
  const safeValues = values.length >= 2 ? values : [values[0] ?? 0, values[0] ?? 0];
  const w = 72;
  const h = 26;
  const minVal = Math.min(...safeValues);
  const maxVal = Math.max(...safeValues);
  const span = Math.max(1, maxVal - minVal);

  const pts: Point2D[] = safeValues.map((v, idx) => ({
    x: (idx / Math.max(1, safeValues.length - 1)) * w,
    y: h - 3 - ((v - minVal) / span) * (h - 6),
  }));

  const linePath = buildMonotoneSplinePath(pts);
  const areaPath = `${linePath} L ${w} ${h} L 0 ${h} Z`;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-[72px] h-[26px] shrink-0 overflow-visible" aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.22" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path d={linePath} fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
}

export default function AdminStatsPage() {
  const [range, setRange] = useState<AdminStatsRange>('30d');
  const [stats, setStats] = useState<AdminStatsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [chartMetric, setChartMetric] = useState<ChartMetricKey>('workouts');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [copiedErrorId, setCopiedErrorId] = useState<string | null>(null);
  const [selectedError, setSelectedError] = useState<AdminRecentError | null>(null);
  const areaGradId = useId();

  const loadStats = useCallback(async (selectedRange: AdminStatsRange) => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getStats(selectedRange);
      setStats(res.data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Không thể tải dữ liệu thống kê từ máy chủ.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStats(range);
  }, [range, loadStats]);

  const series = useMemo(() => stats?.series ?? [], [stats]);
  const maxSeriesVal = useMemo(() => {
    if (series.length === 0) return 1;
    return Math.max(1, ...series.map((p) => p[chartMetric]));
  }, [series, chartMetric]);

  const avgSeriesVal = useMemo(() => {
    if (series.length === 0) return 0;
    const sum = series.reduce((acc, p) => acc + p[chartMetric], 0);
    return Math.round((sum / series.length) * 10) / 10;
  }, [series, chartMetric]);

  const maxExerciseSets = useMemo(() => {
    const list = stats?.top_exercises ?? [];
    if (list.length === 0) return 1;
    return Math.max(1, ...list.map((e) => e.sets_count));
  }, [stats]);

  const totalTopExerciseSets = useMemo(() => {
    const list = stats?.top_exercises ?? [];
    return Math.max(
      1,
      list.reduce((sum, e) => sum + e.sets_count, 0)
    );
  }, [stats]);

  const handleCopyError = async (err: AdminRecentError, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const text = JSON.stringify(
      {
        id: err.id,
        source: err.source,
        service: err.service,
        code: err.code,
        status: err.status,
        reason: err.reason,
        occurred_at: err.occurred_at,
      },
      null,
      2
    );
    try {
      await navigator.clipboard.writeText(text);
      setCopiedErrorId(err.id);
      setTimeout(() => setCopiedErrorId((prev) => (prev === err.id ? null : prev)), 1800);
    } catch {
      // Clipboard blocked in insecure contexts; ignore silently
    }
  };

  if (loading && !stats) {
    return (
      <div className="space-y-6">
        <div className="h-12 w-full bg-[#E5E7EB]/70 rounded-2xl animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-36 bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 h-72 bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl animate-pulse" />
          <div className="h-72 bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl animate-pulse" />
        </div>
      </div>
    );
  }

  if (error && !stats) {
    return (
      <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-8 text-center max-w-lg mx-auto my-8 shadow-sm">
        <AlertCircle className="w-10 h-10 text-rose-600 mx-auto mb-3" />
        <h2 className="text-base font-bold text-[#111111]">Không thể tải thống kê hệ thống</h2>
        <p className="text-sm text-[#6B7280] mt-1">{error}</p>
        <button
          type="button"
          onClick={() => loadStats(range)}
          className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold transition-colors cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" />
          <span>Thử lại</span>
        </button>
      </div>
    );
  }

  const kpis = stats!.kpis;
  const aiPlan = stats!.ai_exercise_plan;
  const aiPose = stats!.ai_pose;
  const recentErrors: AdminRecentError[] = (stats!.recent_errors ?? []).slice(0, 6);
  const pendingTotal = kpis.pending_exercises_count + kpis.pending_reports_count;

  const sparkSeries = series.slice(-10);
  const userSpark = sparkSeries.map((p) => p.new_users);
  const workoutSpark = sparkSeries.map((p) => p.workouts);
  const aiSpark = sparkSeries.map((p) => p.ai_plan_uses + p.ai_pose_uses);

  const userDelta = computeDelta(kpis.new_users, kpis.prev_new_users);
  const workoutDelta = computeDelta(kpis.workouts_in_range, kpis.prev_workouts_in_range);
  const nutritionDelta = computeDelta(kpis.nutrition_logs_in_range, kpis.prev_nutrition_logs_in_range);
  const communityDelta = computeDelta(kpis.community_posts_in_range, kpis.prev_community_posts_in_range);

  // Smooth SVG Area Chart geometry (viewBox 680x235)
  const chartW = 680;
  const chartH = 235;
  const padL = 36;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const chartPoints: Array<Point2D & { point: AdminStatsSeriesPoint; idx: number }> = series.map(
    (point, idx) => {
      const x =
        series.length === 1
          ? padL + plotW / 2
          : padL + (idx / Math.max(1, series.length - 1)) * plotW;
      const y = padT + plotH - (point[chartMetric] / maxSeriesVal) * plotH;
      return { x, y, point, idx };
    }
  );

  const splinePath = buildMonotoneSplinePath(chartPoints);
  const areaPath =
    chartPoints.length > 0
      ? `${splinePath} L ${chartPoints[chartPoints.length - 1].x.toFixed(2)} ${(padT + plotH).toFixed(2)} L ${chartPoints[0].x.toFixed(2)} ${(padT + plotH).toFixed(2)} Z`
      : '';

  const activeEntry = hoveredIdx !== null && chartPoints[hoveredIdx] ? chartPoints[hoveredIdx] : null;
  const activeMetricMeta = CHART_METRICS.find((m) => m.key === chartMetric) ?? CHART_METRICS[0];

  return (
    <div className="space-y-6">
      {/* System Health Bar + Header + Quick Actions */}
      <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-xl sm:text-2xl font-bold text-[#111111] tracking-tight">
                Tổng quan Hệ thống
              </h2>

              {recentErrors.length === 0 ? (
                <span className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200/80 text-emerald-700 text-xs font-semibold">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                  </span>
                  Hệ thống ổn định
                </span>
              ) : (
                <a
                  href="#live-error-stream"
                  className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold hover:bg-amber-100/70 transition-colors"
                >
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500" />
                  </span>
                  {recentErrors.length} sự cố AI trong kỳ
                </a>
              )}
            </div>
            <p className="text-xs text-[#6B7280] mt-0.5">
              Theo dõi hiệu suất người dùng, AI Pose Check và dịch vụ đề xuất bài tập theo thời gian thực
            </p>
          </div>
        </div>

        {/* Quick Actions + Period Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {pendingTotal > 0 && (
            <Link
              href="/admin/exercises"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 hover:bg-amber-100 text-xs font-semibold transition-colors"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>{pendingTotal} mục chờ duyệt</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          )}

          <Link
            href="/admin/exercises?action=new"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold transition-colors shadow-sm"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Thêm bài tập</span>
          </Link>

          <Link
            href="/admin/foods?action=new"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F8FAFC] border border-[#E5E7EB] hover:border-[#2563EB] hover:text-[#2563EB] text-[#111111] text-xs font-semibold transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Thêm món ăn</span>
          </Link>

          <div className="h-5 w-px bg-[#E5E7EB] mx-0.5 hidden sm:block" />

          <div className="inline-flex bg-[#F1F5F9] rounded-lg p-1">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setRange(opt.value)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                  range === opt.value
                    ? 'bg-[#FFFFFF] text-[#111111] shadow-sm'
                    : 'text-[#6B7280] hover:text-[#111111]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => loadStats(range)}
            disabled={loading}
            className="p-2 rounded-lg bg-[#FFFFFF] border border-[#E5E7EB] text-[#6B7280] hover:text-[#2563EB] hover:border-[#2563EB] transition-colors cursor-pointer disabled:opacity-50"
            title="Làm mới số liệu"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Section 1: 5 Modern KPI Cards with Growth Delta + Mini Sparklines */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {/* KPI 1: Users */}
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] hover:border-[#CBD5E1] hover:shadow-md shadow-[0_1px_2px_rgba(15,23,42,0.04)] rounded-2xl p-5 transition-all flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#6B7280]">
                Người dùng
              </span>
              <span className="w-8 h-8 rounded-xl bg-blue-50 text-[#2563EB] ring-1 ring-blue-500/15 flex items-center justify-center">
                <Users className="w-4 h-4" />
              </span>
            </div>
            <div className="mt-2.5 flex items-baseline gap-2 flex-wrap">
              <span className="text-3xl font-bold text-[#111111] font-mono tabular-nums tracking-tight">
                {formatNumber(kpis.total_users)}
              </span>
              <DeltaBadge delta={userDelta} />
            </div>
          </div>

          <div className="mt-3 pt-2.5 border-t border-[#F1F5F9] flex items-end justify-between gap-2">
            <div className="text-[11px] text-[#6B7280] leading-relaxed font-mono tabular-nums">
              <div className="font-semibold text-[#10B981]">+{formatNumber(kpis.new_users)} mới</div>
              <div>{formatNumber(kpis.active_users)} hoạt động</div>
            </div>
            <MiniSparkline values={userSpark} color="#2563EB" />
          </div>
        </div>

        {/* KPI 2: Workouts */}
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] hover:border-[#CBD5E1] hover:shadow-md shadow-[0_1px_2px_rgba(15,23,42,0.04)] rounded-2xl p-5 transition-all flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#6B7280]">
                Buổi tập
              </span>
              <span className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-500/15 flex items-center justify-center">
                <Activity className="w-4 h-4" />
              </span>
            </div>
            <div className="mt-2.5 flex items-baseline gap-2 flex-wrap">
              <span className="text-3xl font-bold text-[#111111] font-mono tabular-nums tracking-tight">
                {formatNumber(kpis.workouts_in_range)}
              </span>
              <DeltaBadge delta={workoutDelta} />
            </div>
          </div>

          <div className="mt-3 pt-2.5 border-t border-[#F1F5F9] flex items-end justify-between gap-2">
            <div className="text-[11px] text-[#6B7280] font-mono tabular-nums">
              <div>Kỳ {range}</div>
              <div>
                Tổng <span className="font-semibold text-[#111111]">{formatNumber(kpis.total_workouts)}</span>
              </div>
            </div>
            <MiniSparkline values={workoutSpark} color="#4F46E5" />
          </div>
        </div>

        {/* KPI 3: Nutrition */}
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] hover:border-[#CBD5E1] hover:shadow-md shadow-[0_1px_2px_rgba(15,23,42,0.04)] rounded-2xl p-5 transition-all flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#6B7280]">
                Bữa ăn
              </span>
              <span className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-500/15 flex items-center justify-center">
                <Utensils className="w-4 h-4" />
              </span>
            </div>
            <div className="mt-2.5 flex items-baseline gap-2 flex-wrap">
              <span className="text-3xl font-bold text-[#111111] font-mono tabular-nums tracking-tight">
                {formatNumber(kpis.nutrition_logs_in_range)}
              </span>
              <DeltaBadge delta={nutritionDelta} />
            </div>
          </div>

          <div className="mt-3 pt-2.5 border-t border-[#F1F5F9] flex items-end justify-between gap-2">
            <div className="text-[11px] text-[#6B7280] font-mono tabular-nums">
              <div>Nhật ký dinh dưỡng</div>
              <div>
                Tổng{' '}
                <span className="font-semibold text-[#111111]">
                  {formatNumber(kpis.total_nutrition_logs ?? kpis.nutrition_logs_in_range)}
                </span>
              </div>
            </div>
            <MiniSparkline values={aiSpark} color="#10B981" />
          </div>
        </div>

        {/* KPI 4: Catalog & Community */}
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] hover:border-[#CBD5E1] hover:shadow-md shadow-[0_1px_2px_rgba(15,23,42,0.04)] rounded-2xl p-5 transition-all flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#6B7280]">
                Kho Dữ liệu
              </span>
              <span className="w-8 h-8 rounded-xl bg-violet-50 text-violet-600 ring-1 ring-violet-500/15 flex items-center justify-center">
                <Dumbbell className="w-4 h-4" />
              </span>
            </div>
            <div className="mt-2.5 flex items-baseline gap-2 flex-wrap">
              <span className="text-3xl font-bold text-[#111111] font-mono tabular-nums tracking-tight">
                {formatNumber(kpis.total_exercises)}
              </span>
              <DeltaBadge delta={communityDelta} />
            </div>
          </div>

          <div className="mt-3 pt-2.5 border-t border-[#F1F5F9] text-[11px] text-[#6B7280] font-mono tabular-nums">
            <div>
              <span className="font-semibold text-[#111111]">{formatNumber(kpis.total_foods)}</span> món ăn
            </div>
            <div>
              <span className="font-semibold text-[#111111]">{formatNumber(kpis.community_posts_in_range)}</span> bài cộng đồng
            </div>
          </div>
        </div>

        {/* KPI 5: Moderation Queue */}
        <Link
          href="/admin/exercises"
          className={`bg-[#FFFFFF] border rounded-2xl p-5 transition-all flex flex-col justify-between shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:shadow-md ${
            pendingTotal > 0
              ? 'border-amber-200 hover:border-amber-400'
              : 'border-[#E5E7EB] hover:border-[#2563EB]'
          }`}
        >
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#6B7280]">
                Chờ kiểm duyệt
              </span>
              <span
                className={`w-8 h-8 rounded-xl ring-1 flex items-center justify-center ${
                  pendingTotal > 0
                    ? 'bg-amber-50 text-amber-600 ring-amber-500/20'
                    : 'bg-emerald-50 text-emerald-600 ring-emerald-500/20'
                }`}
              >
                <ShieldAlert className="w-4 h-4" />
              </span>
            </div>
            <div className="mt-2.5 flex items-baseline gap-2">
              <span className="text-3xl font-bold text-[#111111] font-mono tabular-nums tracking-tight">
                {formatNumber(pendingTotal)}
              </span>
              <span
                className={`text-[11px] font-semibold px-1.5 py-0.5 rounded-md ${
                  pendingTotal > 0 ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'
                }`}
              >
                {pendingTotal > 0 ? 'Cần xử lý' : 'Sạch'}
              </span>
            </div>
          </div>

          <div className="mt-3 pt-2.5 border-t border-[#F1F5F9] text-[11px] text-[#6B7280] flex items-center justify-between">
            <span className="font-mono tabular-nums">
              {kpis.pending_exercises_count} bài • {kpis.pending_reports_count} báo cáo
            </span>
            <span className="inline-flex items-center gap-1 font-semibold text-[#2563EB]">
              <span>Mở</span>
              <ArrowRight className="w-3 h-3" />
            </span>
          </div>
        </Link>
      </section>

      {/* Section 2: Smooth Area Spline Chart + Top 5 Popular Exercises */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
            <div>
              <h3 className="text-base font-bold text-[#111111]">Xu hướng hoạt động</h3>
              <p className="text-xs text-[#6B7280] mt-0.5 tabular-nums">
                Trung bình kỳ này:{' '}
                <span className="font-semibold text-[#111111]">
                  {avgSeriesVal} {activeMetricMeta.unit}/mốc
                </span>{' '}
                • Rê chuột lên biểu đồ để soi chi tiết
              </p>
            </div>

            {/* Apple/Linear Segmented Control */}
            <div className="inline-flex flex-wrap bg-[#F1F5F9] p-1 rounded-xl gap-0.5">
              {CHART_METRICS.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setChartMetric(m.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    chartMetric === m.key
                      ? 'bg-[#FFFFFF] text-[#111111] shadow-sm'
                      : 'text-[#6B7280] hover:text-[#111111]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {series.length === 0 ? (
            <div className="h-60 flex items-center justify-center text-sm text-[#6B7280]">
              Chưa có dữ liệu chuỗi thời gian.
            </div>
          ) : (
            <div className="relative w-full">
              {/* Floating Dark Glass Tooltip */}
              {activeEntry && (
                <div
                  className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full rounded-xl bg-[#0F172A]/95 backdrop-blur-sm text-white px-3 py-2 shadow-xl border border-white/10 text-xs whitespace-nowrap"
                  style={{
                    left: `${Math.min(86, Math.max(14, (activeEntry.x / chartW) * 100))}%`,
                    top: `${Math.max(18, (activeEntry.y / chartH) * 100 - 4)}%`,
                  }}
                >
                  <div className="text-[10px] text-slate-300 font-mono">
                    {activeEntry.point.label} ({activeEntry.point.date})
                  </div>
                  <div className="mt-0.5 font-bold font-mono text-sm tabular-nums">
                    {formatNumber(activeEntry.point[chartMetric])}{' '}
                    <span className="text-xs font-normal text-slate-300">{activeMetricMeta.unit}</span>
                  </div>
                  <div className="text-[10px] text-slate-400 font-mono">
                    TB kỳ: {avgSeriesVal} {activeMetricMeta.unit}
                  </div>
                </div>
              )}

              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                className="w-full h-60 select-none overflow-visible"
                role="img"
                aria-label="Biểu đồ xu hướng hoạt động"
                onMouseLeave={() => setHoveredIdx(null)}
              >
                <defs>
                  <linearGradient id={areaGradId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#2563EB" stopOpacity="0.24" />
                    <stop offset="100%" stopColor="#2563EB" stopOpacity="0.01" />
                  </linearGradient>
                </defs>

                {/* Horizontal Gridlines & Y-axis labels */}
                {[0, 0.25, 0.5, 0.75, 1].map((ratio, idx) => {
                  const y = padT + plotH - ratio * plotH;
                  const yLabel = Math.round(maxSeriesVal * ratio);
                  return (
                    <g key={idx}>
                      <line
                        x1={padL}
                        y1={y}
                        x2={chartW - padR}
                        y2={y}
                        stroke={ratio === 0 ? '#CBD5E1' : '#E2E8F0'}
                        strokeWidth="1"
                        strokeDasharray={ratio === 0 ? undefined : '3 3'}
                      />
                      <text
                        x={padL - 8}
                        y={y + 3.5}
                        textAnchor="end"
                        fontSize="10"
                        className="fill-[#94A3B8] font-mono"
                      >
                        {yLabel}
                      </text>
                    </g>
                  );
                })}

                {/* Area Gradient + Smooth Spline Line */}
                {areaPath && <path d={areaPath} fill={`url(#${areaGradId})`} />}
                {splinePath && (
                  <path
                    d={splinePath}
                    fill="none"
                    stroke="#2563EB"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                )}

                {/* Hairline Cursor on hover */}
                {activeEntry && (
                  <line
                    x1={activeEntry.x}
                    y1={padT}
                    x2={activeEntry.x}
                    y2={padT + plotH}
                    stroke="#2563EB"
                    strokeOpacity="0.45"
                    strokeWidth="1.25"
                    strokeDasharray="3 3"
                  />
                )}

                {/* Interactive hover zones, dots & X-axis labels */}
                {chartPoints.map((entry) => {
                  const { x, y, point, idx } = entry;
                  const showLabel =
                    series.length <= 14 ||
                    idx === 0 ||
                    idx === series.length - 1 ||
                    idx % Math.ceil(series.length / 7) === 0;
                  const isHovered = hoveredIdx === idx;
                  const hitW = Math.max(14, plotW / Math.max(1, series.length));

                  return (
                    <g
                      key={point.date}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      className="cursor-pointer"
                    >
                      {/* Invisible full-height hover column */}
                      <rect
                        x={x - hitW / 2}
                        y={padT}
                        width={hitW}
                        height={plotH}
                        fill="transparent"
                      />

                      {isHovered && (
                        <>
                          <circle cx={x} cy={y} r={9} fill="#2563EB" fillOpacity="0.16" />
                          <circle cx={x} cy={y} r={4.5} fill="#2563EB" stroke="#FFFFFF" strokeWidth="2" />
                        </>
                      )}

                      {!isHovered && series.length <= 14 && (
                        <circle cx={x} cy={y} r={3} fill="#FFFFFF" stroke="#2563EB" strokeWidth="1.75" />
                      )}

                      {showLabel && (
                        <text
                          x={x}
                          y={chartH - 10}
                          textAnchor="middle"
                          fontSize="10"
                          className={isHovered ? 'fill-[#2563EB] font-semibold font-mono' : 'fill-[#64748B] font-mono'}
                        >
                          {point.label}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </div>

        {/* Top 5 Popular Exercises — Horizontal Bar Chart */}
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-[#111111]">Top 5 Bài tập phổ biến</h3>
              <span className="text-[11px] font-semibold text-[#6B7280] bg-[#F8FAFC] px-2 py-0.5 rounded-md border border-[#E5E7EB]">
                Sets
              </span>
            </div>

            {stats!.top_exercises.length === 0 ? (
              <div className="py-12 text-center text-sm text-[#6B7280]">
                Chưa có hiệp tập nào trong kỳ này.
              </div>
            ) : (
              <div className="relative space-y-3.5">
                {stats!.top_exercises.map((ex, idx) => {
                  const barWidthPct = Math.max(8, Math.round((ex.sets_count / maxExerciseSets) * 100));
                  const sharePct = Math.round((ex.sets_count / totalTopExerciseSets) * 100);
                  const displayName = toTitleCase(ex.name);
                  return (
                    <div key={ex.id} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[11px] font-mono font-bold text-[#6B7280] w-4 shrink-0 tabular-nums">
                            {idx + 1}.
                          </span>
                          <span className="font-semibold text-[#111111] truncate" title={displayName}>
                            {displayName}
                          </span>
                          {ex.muscle_group && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#EFF6FF] text-[#2563EB] shrink-0">
                              {ex.muscle_group}
                            </span>
                          )}
                        </div>
                        <span className="font-mono font-bold text-[#2563EB] shrink-0 tabular-nums">
                          {formatNumber(ex.sets_count)}{' '}
                          <span className="text-[10px] font-medium text-[#6B7280]">({sharePct}%)</span>
                        </span>
                      </div>
                      <div className="relative h-4 w-full bg-[#F8FAFC] border border-[#E5E7EB] rounded-full overflow-hidden">
                        <div
                          className="relative h-full bg-gradient-to-r from-[#3B82F6] to-[#2563EB] rounded-full transition-all duration-300"
                          style={{ width: `${barWidthPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {stats!.top_exercises.length > 0 && (
            <div className="mt-4 pt-2 border-t border-[#E5E7EB] flex items-center justify-between text-[10px] font-mono text-[#6B7280] tabular-nums">
              <span>0</span>
              <span>{formatNumber(Math.round(maxExerciseSets / 2))}</span>
              <span>{formatNumber(maxExerciseSets)} sets</span>
            </div>
          )}
        </div>
      </section>

      {/* Section 3: AI Telemetry Cards (LangSmith / Helicone style) */}
      <AiTelemetryCards range={range} aiPlan={aiPlan} aiPose={aiPose} />

      {/* Section 4: Live Error Stream (Sentry / Audit Log style) */}
      <section
        id="live-error-stream"
        className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
      >
        <div className="flex items-center justify-between gap-2 pb-4 border-b border-[#E5E7EB]">
          <div className="flex items-center gap-2.5">
            <span className="relative flex h-2.5 w-2.5">
              <span
                className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                  recentErrors.length === 0 ? 'bg-emerald-400' : 'bg-rose-400'
                }`}
              />
              <span
                className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                  recentErrors.length === 0 ? 'bg-emerald-500' : 'bg-rose-500'
                }`}
              />
            </span>
            <h3 className="text-sm font-bold text-[#111111]">Nhật ký sự cố gần nhất (Live Error Stream)</h3>
          </div>

          {recentErrors.length > 0 ? (
            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 ring-1 ring-rose-500/15 tabular-nums">
              {recentErrors.length} sự cố
            </span>
          ) : (
            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
              100% Khỏe mạnh
            </span>
          )}
        </div>

        {recentErrors.length === 0 ? (
          <div className="text-xs text-[#6B7280] py-6 text-center">
            Không ghi nhận sự cố AI hoặc Pose Worker nào trong kỳ {range}.
          </div>
        ) : (
          <div className="divide-y divide-[#F1F5F9] mt-2">
            {recentErrors.map((err) => {
              const isPose = err.source === 'pose_worker';
              const isCopied = copiedErrorId === err.id;
              return (
                <div
                  key={`${err.source}-${err.id}`}
                  onClick={() => setSelectedError(err)}
                  className="py-3 px-2 -mx-2 rounded-xl hover:bg-[#F8FAFC] transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                        isPose ? 'bg-rose-50 text-rose-600' : 'bg-amber-50 text-amber-600'
                      }`}
                    >
                      {isPose ? <Camera className="w-3.5 h-3.5" /> : <Bot className="w-3.5 h-3.5" />}
                    </span>

                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold shrink-0 ${
                        isPose ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700'
                      }`}
                    >
                      {isPose ? 'pose-worker' : 'LLM API'}
                    </span>

                    {err.code && (
                      <code className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-[#F1F5F9] border border-[#E2E8F0] text-[#111111] shrink-0">
                        {err.code}
                      </code>
                    )}

                    <span className="text-[#111111] font-medium truncate" title={err.reason}>
                      {err.reason}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                    <span className="text-[11px] font-mono text-[#6B7280] tabular-nums">
                      {formatErrorTimestamp(err.occurred_at)}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => handleCopyError(err, e)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#E5E7EB] bg-[#FFFFFF] hover:border-[#2563EB] hover:text-[#2563EB] text-[11px] font-medium text-[#6B7280] transition-colors cursor-pointer"
                    >
                      {isCopied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                      <span>{isCopied ? 'Đã chép' : 'Sao chép'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Error Detail Modal */}
      {selectedError && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setSelectedError(null)}
        >
          <div
            className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl max-w-lg w-full p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#E5E7EB]">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600" />
                <h4 className="text-sm font-bold text-[#111111]">Chi tiết sự cố hệ thống</h4>
              </div>
              <button
                type="button"
                onClick={() => setSelectedError(null)}
                className="p-1.5 rounded-lg text-[#6B7280] hover:bg-[#F8FAFC] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[#6B7280]">Dịch vụ:</span>
                <span className="font-semibold text-[#111111]">{selectedError.service}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#6B7280]">Mã trạng thái / Lỗi:</span>
                <code className="font-mono px-2 py-0.5 rounded bg-[#F8FAFC] border border-[#E5E7EB]">
                  {selectedError.code || selectedError.status}
                </code>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#6B7280]">Thời gian:</span>
                <span className="font-mono text-[#111111]">
                  {formatErrorTimestamp(selectedError.occurred_at)}
                </span>
              </div>
              <div className="pt-2">
                <div className="text-[#6B7280] mb-1">Thông điệp lỗi / Payload:</div>
                <pre className="p-3 rounded-xl bg-[#0F172A] text-slate-100 font-mono text-[11px] whitespace-pre-wrap break-words max-h-52 overflow-y-auto">
                  {selectedError.reason}
                </pre>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E5E7EB]">
              <button
                type="button"
                onClick={() => handleCopyError(selectedError)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{copiedErrorId === selectedError.id ? 'Đã chép JSON' : 'Sao chép Log JSON'}</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedError(null)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-[#6B7280] hover:bg-[#F8FAFC] cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
