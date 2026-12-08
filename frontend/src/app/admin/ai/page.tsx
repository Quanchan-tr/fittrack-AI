'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Bot,
  Camera,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Search,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  adminApi,
  type AdminAiPlannerLogDetail,
  type AdminAiPlannerLogRow,
  type AdminAiPoseLogDetail,
  type AdminAiPoseLogRow,
  type AdminAiStatsData,
  type AdminStatsRange,
  type AdminUser,
} from '@/lib/adminApi';
import { AiTelemetryCards } from '@/components/admin/AiTelemetryCards';
import { PlannerDetailDrawer, PoseDetailDrawer } from '@/components/admin/AiLogDrawers';
import { AiRulesReferenceCard } from '@/components/admin/AiRulesReferenceCard';
import { getPoseRuleMeta } from '@/lib/poseRuleEngine';

const RANGE_OPTIONS: Array<{ value: AdminStatsRange; label: string }> = [
  { value: '7d', label: '7 ngày' },
  { value: '30d', label: '30 ngày' },
  { value: '90d', label: '90 ngày' },
];

const STAGE_COLOR: Record<string, string> = {
  LLM_CALL: 'bg-rose-500',
  JSON_PARSE: 'bg-orange-500',
  SAFETY: 'bg-red-600',
  JUDGE: 'bg-purple-500',
  THRESHOLD: 'bg-amber-500',
};

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export default function AdminAiPage() {
  const [range, setRange] = useState<AdminStatsRange>('30d');
  const [selectedUser, setSelectedUser] = useState<{ id: string; name: string; email: string } | null>(null);
  const [userQuery, setUserQuery] = useState('');
  const [userResults, setUserResults] = useState<AdminUser[]>([]);
  const [showUserDropdown, setShowUserDropdown] = useState(false);

  const [exerciseFilter, setExerciseFilter] = useState<string>('');
  const [stats, setStats] = useState<AdminAiStatsData | null>(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'planner' | 'pose'>('planner');

  // Planner logs state
  const [plannerRows, setPlannerRows] = useState<AdminAiPlannerLogRow[]>([]);
  const [plannerMeta, setPlannerMeta] = useState({ page: 1, per_page: 20, total: 0, last_page: 1 });
  const [plannerResultFilter, setPlannerResultFilter] = useState<string>('');
  const [plannerLoading, setPlannerLoading] = useState(false);

  // Pose logs state
  const [poseRows, setPoseRows] = useState<AdminAiPoseLogRow[]>([]);
  const [poseMeta, setPoseMeta] = useState({ page: 1, per_page: 20, total: 0, last_page: 1 });
  const [poseModeFilter, setPoseModeFilter] = useState<string>('');
  const [poseStatusFilter, setPoseStatusFilter] = useState<string>('');
  const [poseLoading, setPoseLoading] = useState(false);

  // Drawers
  const [plannerDrawerOpen, setPlannerDrawerOpen] = useState(false);
  const [plannerDetail, setPlannerDetail] = useState<AdminAiPlannerLogDetail | null>(null);
  const [plannerDetailLoading, setPlannerDetailLoading] = useState(false);

  const [poseDrawerOpen, setPoseDrawerOpen] = useState(false);
  const [poseDetail, setPoseDetail] = useState<AdminAiPoseLogDetail | null>(null);
  const [poseDetailLoading, setPoseDetailLoading] = useState(false);

  const loadStats = useCallback(async () => {
    setStatsLoading(true);
    setStatsError(null);
    try {
      const res = await adminApi.getAiStats({
        range,
        user_id: selectedUser?.id,
        exercise_id: exerciseFilter || undefined,
      });
      setStats(res.data);
    } catch (err) {
      setStatsError(err instanceof Error ? err.message : 'Không thể tải thống kê AI');
    } finally {
      setStatsLoading(false);
    }
  }, [range, selectedUser?.id, exerciseFilter]);

  const loadPlannerLogs = useCallback(
    async (page = 1) => {
      setPlannerLoading(true);
      try {
        const res = await adminApi.getAiPlannerLogs({
          range,
          user_id: selectedUser?.id,
          result: plannerResultFilter || undefined,
          page,
        });
        setPlannerRows(res.data);
        setPlannerMeta(res.meta);
      } catch {
        setPlannerRows([]);
      } finally {
        setPlannerLoading(false);
      }
    },
    [range, selectedUser?.id, plannerResultFilter],
  );

  const loadPoseLogs = useCallback(
    async (page = 1) => {
      setPoseLoading(true);
      try {
        const res = await adminApi.getAiPoseLogs({
          range,
          user_id: selectedUser?.id,
          mode: poseModeFilter || undefined,
          status: poseStatusFilter || undefined,
          page,
        });
        setPoseRows(res.data);
        setPoseMeta(res.meta);
      } catch {
        setPoseRows([]);
      } finally {
        setPoseLoading(false);
      }
    },
    [range, selectedUser?.id, poseModeFilter, poseStatusFilter],
  );

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  useEffect(() => {
    loadPlannerLogs(1);
  }, [loadPlannerLogs]);

  useEffect(() => {
    loadPoseLogs(1);
  }, [loadPoseLogs]);

  // Searchable user picker (debounced)
  useEffect(() => {
    if (!showUserDropdown) return;
    const handle = setTimeout(async () => {
      try {
        const res = await adminApi.getUsers({ q: userQuery.trim() || undefined, per_page: 8 });
        setUserResults(res.data);
      } catch {
        setUserResults([]);
      }
    }, 250);
    return () => clearTimeout(handle);
  }, [userQuery, showUserDropdown]);

  const openPlannerDetail = async (requestId: string) => {
    setPlannerDrawerOpen(true);
    setPlannerDetailLoading(true);
    setPlannerDetail(null);
    try {
      const res = await adminApi.getAiPlannerLogDetail(requestId);
      setPlannerDetail(res.data);
    } catch {
      setPlannerDetail(null);
    } finally {
      setPlannerDetailLoading(false);
    }
  };

  const openPoseDetail = async (id: string) => {
    setPoseDrawerOpen(true);
    setPoseDetailLoading(true);
    setPoseDetail(null);
    try {
      const res = await adminApi.getAiPoseLogDetail(id);
      setPoseDetail(res.data);
    } catch {
      setPoseDetail(null);
    } finally {
      setPoseDetailLoading(false);
    }
  };

  const handleQuickFilterUser = (user: { id: string; name: string; email: string }, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setSelectedUser(user);
    setShowUserDropdown(false);
    setPlannerDrawerOpen(false);
    setPoseDrawerOpen(false);
  };

  if (statsError && !stats) {
    return (
      <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-8 text-center max-w-lg mx-auto my-8 shadow-sm">
        <AlertCircle className="w-10 h-10 text-rose-600 mx-auto mb-3" />
        <h2 className="text-base font-bold text-[#111111]">Không thể tải thống kê AI</h2>
        <p className="text-sm text-[#6B7280] mt-1">{statsError}</p>
        <button
          type="button"
          onClick={loadStats}
          className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" />
          <span>Thử lại</span>
        </button>
      </div>
    );
  }

  const maxFailureCount = Math.max(1, ...(stats?.planner_failure_reasons ?? []).map((r) => r.count));
  const maxTopIssueCount = Math.max(1, ...(stats?.pose_top_issues ?? []).map((r) => r.count));
  const maxProcSec = Math.max(1, ...(stats?.pose_processing_latency_by_duration ?? []).map((r) => r.p95_sec));

  const judgeData = stats?.planner_judge_scores;
  const judgeBars = judgeData
    ? [
        { label: 'Tổng điểm có trọng số', score: judgeData.avg_total_score, isTotal: true },
        { label: 'Volume & Track', score: judgeData.criteria.volume_and_track_alignment, isTotal: false },
        { label: 'Cấu trúc & Nhóm cơ', score: judgeData.criteria.structure_and_sub_muscle_coverage, isTotal: false },
        { label: 'Phục hồi & Thời gian', score: judgeData.criteria.recovery_and_time, isTotal: false },
      ]
    : [];

  return (
    <div className="space-y-6">
      {/* Unified Filter Bar */}
      <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-[#111111] tracking-tight">
            AI Planner &amp; AI Pose Check
          </h2>
          <p className="text-xs text-[#6B7280] mt-0.5">
            Theo dõi chất lượng LLM Judge, nguyên nhân retry/fallback, lỗi kỹ thuật MediaPipe &amp; audit trace
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Searchable User Picker */}
          <div className="relative">
            {selectedUser ? (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#EFF6FF] border border-blue-200 text-xs font-semibold text-[#2563EB]">
                <UserIcon className="w-3.5 h-3.5" />
                <span>
                  {selectedUser.name} ({selectedUser.email})
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedUser(null)}
                  className="p-0.5 rounded hover:bg-blue-100 cursor-pointer"
                  aria-label="Xóa lọc người dùng"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={userQuery}
                  onFocus={() => setShowUserDropdown(true)}
                  onChange={(e) => {
                    setUserQuery(e.target.value);
                    setShowUserDropdown(true);
                  }}
                  placeholder="Lọc theo tên / email user..."
                  className="pl-8 pr-3 py-1.5 w-64 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] text-xs text-[#111111] focus:outline-none focus:border-[#2563EB]"
                />
                {showUserDropdown && (
                  <div className="absolute right-0 mt-1.5 w-72 bg-white border border-[#E5E7EB] rounded-xl shadow-lg z-30 py-1 max-h-60 overflow-y-auto">
                    <div className="px-3 py-1.5 flex items-center justify-between border-b border-[#E5E7EB] text-[11px] text-[#6B7280]">
                      <span>Chọn người dùng</span>
                      <button
                        type="button"
                        onClick={() => setShowUserDropdown(false)}
                        className="text-[#6B7280] hover:text-[#111111] cursor-pointer"
                      >
                        Đóng
                      </button>
                    </div>
                    {userResults.length === 0 ? (
                      <div className="px-3 py-3 text-xs text-[#6B7280]">Không tìm thấy user</div>
                    ) : (
                      userResults.map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => {
                            setSelectedUser({ id: u.id, name: u.name, email: u.email });
                            setUserQuery('');
                            setShowUserDropdown(false);
                          }}
                          className="w-full px-3 py-2 text-left hover:bg-[#F8FAFC] flex flex-col cursor-pointer"
                        >
                          <span className="text-xs font-semibold text-[#111111]">{u.name}</span>
                          <span className="text-[11px] text-[#6B7280]">{u.email}</span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Range Toggle */}
          <div className="inline-flex rounded-xl bg-[#F8FAFC] border border-[#E5E7EB] p-1">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setRange(opt.value)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  range === opt.value
                    ? 'bg-[#2563EB] text-white shadow-xs'
                    : 'text-[#6B7280] hover:text-[#111111]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 2 Shared KPI Cards (includes P5 latency p50/p95 + tokens/request) */}
      {stats ? (
        <AiTelemetryCards
          range={range}
          aiPlan={stats.ai_exercise_plan}
          aiPose={stats.ai_pose}
          showP5Details
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-56 bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl animate-pulse" />
          <div className="h-56 bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl animate-pulse" />
        </div>
      )}

      {/* 6 Insight Charts Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* P2: Failure reasons by stage_failed / error_code */}
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-4">
          <div>
            <h3 className="text-sm font-bold text-[#111111]">
              Nguyên nhân attempt thất bại theo Stage
            </h3>
            <p className="text-[11px] text-[#6B7280]">
              Đếm các attempt bị lỗi hoặc không đạt ngưỡng, bao gồm cả lượt trước khi retry thành công
            </p>
          </div>
          {statsLoading && !stats ? (
            <div className="h-44 bg-slate-100 rounded-xl animate-pulse" />
          ) : (stats?.planner_failure_reasons.length ?? 0) === 0 ? (
            <div className="h-44 flex items-center justify-center text-xs text-[#6B7280] border border-dashed border-[#E5E7EB] rounded-xl">
              Chưa ghi nhận attempt thất bại trong kỳ lọc.
            </div>
          ) : (
            <div className="space-y-2.5">
              {stats!.planner_failure_reasons.slice(0, 8).map((item, idx) => {
                const pct = Math.max(4, Math.round((item.count / maxFailureCount) * 100));
                const barCls = STAGE_COLOR[item.stage_failed] ?? 'bg-slate-500';
                return (
                  <div key={`${item.stage_failed}-${item.error_code}-${idx}`} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 font-mono text-[10px] font-bold text-[#111111] shrink-0">
                          {item.stage_failed}
                        </span>
                        <span className="font-mono text-[11px] text-[#111111] truncate">
                          {item.error_code}
                        </span>
                      </div>
                      <span className="font-mono font-bold text-[#111111] shrink-0">{item.count}</span>
                    </div>
                    <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div className={`h-full ${barCls} rounded-full`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* P4: Average Judge Scores across 3 criteria + weighted total vs 90 */}
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#111111]">
                Điểm LLM Judge TB theo 3 tiêu chí
              </h3>
              <p className="text-[11px] text-[#6B7280]">
                Ngưỡng {judgeData?.threshold ?? 90} áp dụng cho Tổng điểm có trọng số — {judgeData?.sample_count ?? 0} mẫu
              </p>
            </div>
          </div>

          {judgeData && judgeData.sample_count > 0 ? (
            <div className="relative space-y-3 pt-1">
              {judgeBars.map((b) => {
                const clamped = Math.max(0, Math.min(100, b.score));
                const thresholdPos = Math.max(0, Math.min(100, judgeData.threshold));
                const ok = b.score >= judgeData.threshold;
                return (
                  <div key={b.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className={b.isTotal ? 'font-bold text-[#111111]' : 'text-[#6B7280]'}>
                        {b.label}
                      </span>
                      <span className="font-mono font-bold text-[#111111]">{b.score}/100</span>
                    </div>
                    <div className="relative h-3 w-full bg-slate-100 rounded-full overflow-visible">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          b.isTotal ? (ok ? 'bg-emerald-500' : 'bg-amber-500') : 'bg-[#2563EB]'
                        }`}
                        style={{ width: `${clamped}%` }}
                      />
                      <div
                        className="absolute -top-1 -bottom-1 w-0.5 bg-rose-500"
                        style={{ left: `${thresholdPos}%` }}
                        title={`Ngưỡng ${judgeData.threshold}`}
                      />
                    </div>
                  </div>
                );
              })}
              <div className="text-[11px] text-rose-600 font-mono text-right">
                Vạch đỏ: ngưỡng chấp nhận {judgeData.threshold}
              </div>
            </div>
          ) : (
            <div className="h-44 flex items-center justify-center text-xs text-[#6B7280] border border-dashed border-[#E5E7EB] rounded-xl">
              Chưa có dữ liệu chấm điểm LLM Judge trong kỳ lọc.
            </div>
          )}

          {/* P5 Compact Latency & Judge Breakdown */}
          {stats && (
            <div className="pt-3 border-t border-[#E5E7EB] grid grid-cols-3 gap-3 text-xs">
              <div className="rounded-lg bg-[#F8FAFC] p-2.5">
                <div className="text-[10px] uppercase text-[#6B7280] font-semibold">P50 / P95 Request</div>
                <div className="font-mono font-bold text-[#111111] mt-0.5">
                  {stats.ai_exercise_plan.p50_latency_ms} / {stats.ai_exercise_plan.p95_latency_ms} ms
                </div>
              </div>
              <div className="rounded-lg bg-[#F8FAFC] p-2.5">
                <div className="text-[10px] uppercase text-[#6B7280] font-semibold">Judge TB / Lượt</div>
                <div className="font-mono font-bold text-[#111111] mt-0.5">
                  {stats.ai_exercise_plan.avg_judge_latency_ms} ms ({stats.ai_exercise_plan.judge_calls_count})
                </div>
              </div>
              <div className="rounded-lg bg-[#F8FAFC] p-2.5">
                <div className="text-[10px] uppercase text-[#6B7280] font-semibold">Tokens / Request</div>
                <div className="font-mono font-bold text-[#111111] mt-0.5">
                  {stats.ai_exercise_plan.avg_tokens_per_request}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* S1: Top Form Issues (Pareto) with Exercise Dropdown */}
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#111111]">Top lỗi kỹ thuật Pose</h3>
              <p className="text-[11px] text-[#6B7280]">
                Tên luật từ pose_rules.json — ưu tiên cải thiện hướng dẫn cho lỗi gặp nhiều nhất
              </p>
            </div>
            <select
              value={exerciseFilter}
              onChange={(e) => setExerciseFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] text-xs text-[#111111]"
            >
              <option value="">Tất cả bài tập</option>
              {(stats?.pose_exercises ?? []).map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.name}
                </option>
              ))}
            </select>
          </div>

          {(stats?.pose_top_issues.length ?? 0) === 0 ? (
            <div className="h-44 flex items-center justify-center text-xs text-[#6B7280] border border-dashed border-[#E5E7EB] rounded-xl">
              Chưa ghi nhận lỗi form trong các session hoàn tất.
            </div>
          ) : (
            <div className="space-y-2.5">
              {stats!.pose_top_issues.map((item) => {
                const meta = getPoseRuleMeta(item.issue_code);
                const pct = Math.max(4, Math.round((item.count / maxTopIssueCount) * 100));
                return (
                  <div key={item.issue_code} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <div className="min-w-0 truncate">
                        <span className="font-semibold text-[#111111]">
                          {meta?.name_vi ?? item.issue_code}
                        </span>{' '}
                        <span className="font-mono text-[10px] text-[#6B7280]">({item.issue_code})</span>
                      </div>
                      <span className="font-mono font-bold text-[#111111] shrink-0">{item.count}</span>
                    </div>
                    <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full bg-indigo-500 rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* S2: Rep breakdown (100% stacked bar) + S4: Processing p95 */}
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-6">
          {/* S2 */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-[#111111]">
                  Cơ cấu Rep theo bài tập
                </h3>
                <p className="text-[11px] text-[#6B7280]">Tỷ lệ GOOD_REP / BAD_FORM / NO_REP</p>
              </div>
              <div className="flex items-center gap-2 text-[10px] font-semibold">
                <span className="text-emerald-700">● Good</span>
                <span className="text-amber-700">● Bad Form</span>
                <span className="text-rose-700">● No Rep</span>
              </div>
            </div>

            {(stats?.pose_rep_breakdown_by_exercise.length ?? 0) === 0 ? (
              <div className="h-24 flex items-center justify-center text-xs text-[#6B7280] border border-dashed border-[#E5E7EB] rounded-xl">
                Chưa có dữ liệu rep.
              </div>
            ) : (
              <div className="space-y-2.5">
                {stats!.pose_rep_breakdown_by_exercise.slice(0, 6).map((row) => {
                  const total = Math.max(1, row.total_reps);
                  const gPct = Math.round((row.good_reps / total) * 100);
                  const bPct = Math.round((row.bad_form_reps / total) * 100);
                  const nPct = Math.max(0, 100 - gPct - bPct);
                  return (
                    <div key={row.exercise_id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-[#111111] truncate">{row.exercise_name}</span>
                        <span className="font-mono text-[11px] text-[#6B7280]">
                          {gPct}% / {bPct}% / {nPct}% ({row.total_reps})
                        </span>
                      </div>
                      <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-slate-100">
                        <div className="bg-emerald-500 h-full" style={{ width: `${gPct}%` }} />
                        <div className="bg-amber-400 h-full" style={{ width: `${bPct}%` }} />
                        <div className="bg-rose-500 h-full" style={{ width: `${nPct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* S4 */}
          <div className="pt-4 border-t border-[#E5E7EB] space-y-3">
            <div>
              <h3 className="text-sm font-bold text-[#111111]">
                Thời gian xử lý video p95 theo độ dài video
              </h3>
              <p className="text-[11px] text-[#6B7280]">
                Trục ngang: độ dài video • Giá trị cột: thời gian server xử lý (p95)
              </p>
            </div>
            <div className="grid grid-cols-4 gap-3 items-end h-32 pt-2">
              {(stats?.pose_processing_latency_by_duration ?? []).map((b) => {
                const hPct = b.count > 0 ? Math.max(10, Math.round((b.p95_sec / maxProcSec) * 100)) : 4;
                return (
                  <div
                    key={b.bucket}
                    title={`Độ dài video: ${b.bucket} • ${b.count} video • Thời gian xử lý p95: ${b.p95_sec}s`}
                    className="flex flex-col items-center gap-1 h-full justify-end"
                  >
                    <span className="text-[11px] font-mono font-bold text-[#111111] whitespace-nowrap">
                      {b.count > 0 ? `p95: ${b.p95_sec}s` : '—'}
                    </span>
                    <div className="w-full max-w-[44px] bg-slate-100 rounded-t-lg h-16 flex items-end overflow-hidden">
                      <div
                        className={`w-full rounded-t-lg ${b.count > 0 ? 'bg-[#2563EB]' : 'bg-slate-200'}`}
                        style={{ height: `${hPct}%` }}
                      />
                    </div>
                    <div className="text-center leading-tight">
                      <span className="block text-[11px] font-mono font-semibold text-[#334155]">
                        Video {b.bucket}
                      </span>
                      <span className="block text-[10px] font-mono text-[#6B7280]">
                        ({b.count} mẫu)
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Logs Tabs Section */}
      <section className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
        <div className="px-6 pt-4 border-b border-[#E5E7EB] flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('planner')}
              className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors flex items-center gap-2 cursor-pointer ${
                activeTab === 'planner'
                  ? 'border-[#2563EB] text-[#2563EB]'
                  : 'border-transparent text-[#6B7280] hover:text-[#111111]'
              }`}
            >
              <Bot className="w-4 h-4" />
              <span>AI Planner Logs</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('pose')}
              className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors flex items-center gap-2 cursor-pointer ${
                activeTab === 'pose'
                  ? 'border-[#2563EB] text-[#2563EB]'
                  : 'border-transparent text-[#6B7280] hover:text-[#111111]'
              }`}
            >
              <Camera className="w-4 h-4" />
              <span>AI Pose Check Logs</span>
            </button>
          </div>

          {/* Tab-specific filters */}
          <div className="pb-3 flex flex-wrap items-center gap-2">
            {activeTab === 'planner' ? (
              <select
                value={plannerResultFilter}
                onChange={(e) => setPlannerResultFilter(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] text-xs text-[#111111]"
              >
                <option value="">Tất cả kết quả</option>
                <option value="LLM_OK">LLM_OK</option>
                <option value="FALLBACK">FALLBACK</option>
                <option value="REJECT">REJECT</option>
              </select>
            ) : (
              <>
                <select
                  value={poseModeFilter}
                  onChange={(e) => setPoseModeFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] text-xs text-[#111111]"
                >
                  <option value="">Tất cả Mode</option>
                  <option value="upload">Upload</option>
                  <option value="realtime">Realtime</option>
                </select>
                <select
                  value={poseStatusFilter}
                  onChange={(e) => setPoseStatusFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] text-xs text-[#111111]"
                >
                  <option value="">Tất cả Trạng thái</option>
                  <option value="completed">Completed</option>
                  <option value="failed">Failed</option>
                  <option value="processing">Processing</option>
                  <option value="pending">Pending</option>
                </select>
              </>
            )}
          </div>
        </div>

        {/* Tab 1: Planner Logs Table */}
        {activeTab === 'planner' ? (
          <div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E5E7EB] text-[11px] uppercase tracking-[0.04em] text-[#6B7280]">
                    <th className="py-3 px-4 font-semibold">Thời gian</th>
                    <th className="py-3 px-4 font-semibold">Người dùng</th>
                    <th className="py-3 px-4 font-semibold">Level / Goal</th>
                    <th className="py-3 px-4 font-semibold">Kết quả</th>
                    <th className="py-3 px-4 font-semibold">Attempts</th>
                    <th className="py-3 px-4 font-semibold">Điểm Judge</th>
                    <th className="py-3 px-4 font-semibold">Latency</th>
                    <th className="py-3 px-4 font-semibold">Tokens</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {plannerLoading ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-[#6B7280]">
                        Đang tải logs...
                      </td>
                    </tr>
                  ) : plannerRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-[#6B7280]">
                        Không có lượt gọi AI Planner nào trong kỳ lọc.
                      </td>
                    </tr>
                  ) : (
                    plannerRows.map((row) => (
                      <tr
                        key={row.request_id}
                        onClick={() => openPlannerDetail(row.request_id)}
                        className="hover:bg-[#F8FAFC] cursor-pointer transition-colors"
                      >
                        <td className="py-3 px-4 font-mono text-[#6B7280] whitespace-nowrap">
                          {formatDateTime(row.logged_at)}
                        </td>
                        <td className="py-3 px-4">
                          {row.user ? (
                            <button
                              type="button"
                              onClick={(e) => handleQuickFilterUser(row.user!, e)}
                              className="text-left hover:underline cursor-pointer"
                            >
                              <div className="font-semibold text-[#111111]">{row.user.name}</div>
                              <div className="text-[11px] text-[#6B7280]">{row.user.email}</div>
                            </button>
                          ) : (
                            <span className="text-[#6B7280]">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-[#111111]">
                          {row.user_level} • {row.goal_mode}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                              row.result === 'LLM_OK'
                                ? 'bg-emerald-50 text-emerald-700'
                                : row.result === 'REJECT'
                                ? 'bg-rose-50 text-rose-700'
                                : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {row.result}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono text-[#111111]">{row.attempts_count}</td>
                        <td className="py-3 px-4 font-mono font-semibold text-[#111111]">
                          {row.final_score !== null ? `${row.final_score}/100` : '—'}
                        </td>
                        <td className="py-3 px-4 font-mono text-[#111111]">
                          {row.latency_ms !== null ? `${row.latency_ms} ms` : '—'}
                        </td>
                        <td className="py-3 px-4 font-mono text-[#111111]">
                          {row.total_tokens || '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="px-4 py-3 border-t border-[#E5E7EB] flex items-center justify-between text-xs text-[#6B7280]">
              <span>
                Tổng {plannerMeta.total} request • Trang {plannerMeta.page}/{plannerMeta.last_page}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={plannerMeta.page <= 1}
                  onClick={() => loadPlannerLogs(plannerMeta.page - 1)}
                  className="p-1.5 rounded-lg border border-[#E5E7EB] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={plannerMeta.page >= plannerMeta.last_page}
                  onClick={() => loadPlannerLogs(plannerMeta.page + 1)}
                  className="p-1.5 rounded-lg border border-[#E5E7EB] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* Tab 2: Pose Logs Table */
          <div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E5E7EB] text-[11px] uppercase tracking-[0.04em] text-[#6B7280]">
                    <th className="py-3 px-4 font-semibold">Thời gian</th>
                    <th className="py-3 px-4 font-semibold">Người dùng</th>
                    <th className="py-3 px-4 font-semibold">Bài tập</th>
                    <th className="py-3 px-4 font-semibold">Mode</th>
                    <th className="py-3 px-4 font-semibold">Trạng thái</th>
                    <th className="py-3 px-4 font-semibold">Reps</th>
                    <th className="py-3 px-4 font-semibold">Điểm Form</th>
                    <th className="py-3 px-4 font-semibold">Số lỗi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {poseLoading ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-[#6B7280]">
                        Đang tải logs...
                      </td>
                    </tr>
                  ) : poseRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-[#6B7280]">
                        Không có session Pose Check nào trong kỳ lọc.
                      </td>
                    </tr>
                  ) : (
                    poseRows.map((row) => (
                      <tr
                        key={row.id}
                        onClick={() => openPoseDetail(row.id)}
                        className="hover:bg-[#F8FAFC] cursor-pointer transition-colors"
                      >
                        <td className="py-3 px-4 font-mono text-[#6B7280] whitespace-nowrap">
                          {formatDateTime(row.created_at)}
                        </td>
                        <td className="py-3 px-4">
                          {row.user ? (
                            <button
                              type="button"
                              onClick={(e) => handleQuickFilterUser(row.user!, e)}
                              className="text-left hover:underline cursor-pointer"
                            >
                              <div className="font-semibold text-[#111111]">{row.user.name}</div>
                              <div className="text-[11px] text-[#6B7280]">{row.user.email}</div>
                            </button>
                          ) : (
                            <span className="text-[#6B7280]">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-semibold text-[#111111]">
                          {row.exercise?.name ?? '—'}
                        </td>
                        <td className="py-3 px-4">
                          <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[11px] font-semibold uppercase">
                            {row.mode}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                              row.status === 'completed'
                                ? 'bg-emerald-50 text-emerald-700'
                                : row.status === 'failed'
                                ? 'bg-rose-50 text-rose-700'
                                : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {row.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono text-[#111111]">{row.rep_count ?? '—'}</td>
                        <td className="py-3 px-4 font-mono font-semibold text-[#111111]">
                          {row.score !== null ? `${row.score}/100` : '—'}
                        </td>
                        <td className="py-3 px-4 font-mono text-[#111111]">{row.issues_count}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="px-4 py-3 border-t border-[#E5E7EB] flex items-center justify-between text-xs text-[#6B7280]">
              <span>
                Tổng {poseMeta.total} session • Trang {poseMeta.page}/{poseMeta.last_page}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={poseMeta.page <= 1}
                  onClick={() => loadPoseLogs(poseMeta.page - 1)}
                  className="p-1.5 rounded-lg border border-[#E5E7EB] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={poseMeta.page >= poseMeta.last_page}
                  onClick={() => loadPoseLogs(poseMeta.page + 1)}
                  className="p-1.5 rounded-lg border border-[#E5E7EB] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* System Rules Reference Card */}
      <AiRulesReferenceCard judgeThreshold={judgeData?.threshold ?? 90} />

      {/* Slide-over Drawers */}
      {plannerDrawerOpen && (
        <PlannerDetailDrawer
          detail={plannerDetail}
          loading={plannerDetailLoading}
          onClose={() => setPlannerDrawerOpen(false)}
          onSelectUser={(u) => handleQuickFilterUser(u)}
        />
      )}

      {poseDrawerOpen && (
        <PoseDetailDrawer
          detail={poseDetail}
          loading={poseDetailLoading}
          onClose={() => setPoseDrawerOpen(false)}
          onSelectUser={(u) => handleQuickFilterUser(u)}
        />
      )}
    </div>
  );
}
