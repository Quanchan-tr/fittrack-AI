'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Dumbbell,
  GripVertical,
  ShieldAlert,
  Sparkles,
  User as UserIcon,
  X,
  XCircle,
} from 'lucide-react';
import type { AdminAiPlannerLogDetail, AdminAiPoseLogDetail } from '@/lib/adminApi';
import { getPoseRuleMeta } from '@/lib/poseRuleEngine';

const ERROR_CODE_VI: Record<string, string> = {
  LLM_TIMEOUT: 'LLM chính phản hồi quá thời gian chờ (timeout)',
  LLM_EXCEPTION: 'Lỗi kết nối hoặc ngoại lệ khi gọi LLM chính',
  LLM_JSON_DECODE_FAILED: 'Nội dung LLM trả về không thể parse thành JSON hợp lệ',
  LLM_JSON_SCHEMA_FAILED: 'JSON của LLM thiếu trường hoặc sai cấu trúc schema Baseline v2',
  SAFETY_FAIL: 'Vi phạm ràng buộc an toàn (chấn thương, thiết bị, giới hạn set/thời gian)',
  DATA_INTEGRITY_FAIL: 'LLM bịa bài tập (hallucination) hoặc ID không tồn tại trong kho bài tập',
  JUDGE_TIMEOUT: 'LLM đánh giá (Judge) phản hồi quá thời gian chờ (timeout)',
  JUDGE_JSON_INVALID: 'LLM đánh giá trả về JSON sai định dạng chấm điểm',
  QUALITY_BELOW_THRESHOLD: 'Điểm đánh giá tổng có trọng số thấp hơn ngưỡng 90',
  AI_KEY_NOT_CONFIGURED: 'Chưa cấu hình API Key cho dịch vụ LLM',
  NO_SAFE_VERIFIED_EXERCISES: 'Không có bài tập đã xác minh phù hợp thiết bị & chấn thương',
};

type RuleStatus = 'pass' | 'partial' | 'fail';

interface ResolvedRuleItem {
  label: string;
  status: RuleStatus;
  note?: string;
}

const RULE_STATUS_BADGE: Record<
  RuleStatus,
  { text: string; bg: string; border: string; pill: string; Icon: typeof CheckCircle2 }
> = {
  pass: {
    text: 'Đạt',
    bg: 'bg-emerald-50/60',
    border: 'border-emerald-200/90',
    pill: 'bg-emerald-100 text-emerald-700',
    Icon: CheckCircle2,
  },
  partial: {
    text: 'Đạt một phần',
    bg: 'bg-amber-50/70',
    border: 'border-amber-200/90',
    pill: 'bg-amber-100 text-amber-800',
    Icon: AlertTriangle,
  },
  fail: {
    text: 'Chưa đạt',
    bg: 'bg-rose-50/70',
    border: 'border-rose-200/90',
    pill: 'bg-rose-100 text-rose-700',
    Icon: XCircle,
  },
};

function inferRuleStatus(
  ruleText: string,
  critScore: number | null,
  failedReasons: string[],
  recoveryWarnings: string[],
): RuleStatus {
  const upper = ruleText.toUpperCase();
  const joinedFailures = failedReasons.join(' ').toLowerCase();

  if (
    (upper.includes('SESSION_TIME') && /time|limit|duration|phút/.test(joinedFailures)) ||
    (upper.includes('VOLUME_WEEKLY') && /volume|mev|mrv|set/.test(joinedFailures)) ||
    (upper.includes('TRACK_REP') && /track|rep/.test(joinedFailures)) ||
    (upper.includes('COMPOUND_FIRST') && /compound|order|structure/.test(joinedFailures)) ||
    (upper.includes('SUB_MUSCLE') && /injury|equipment|chấn thương|thiết bị/.test(joinedFailures)) ||
    (upper.includes('RECOVERY_48H') && /recovery|48h|giãn cách/.test(joinedFailures))
  ) {
    return 'fail';
  }
  if (upper.includes('RECOVERY_48H') && recoveryWarnings.length > 0) {
    return 'partial';
  }
  if (critScore === null) return 'partial';
  if (critScore >= 90) return 'pass';
  if (critScore >= 75) return 'partial';
  return 'fail';
}

function resolveCriterionRuleItems(
  critMeta: (typeof SYSTEM_CRITERIA_META)[number],
  critObj:
    | {
        score?: number;
        rationale?: string;
        rules_applied?: string[];
        rule_checks?: Array<{ rule: string; status: RuleStatus; note?: string }>;
      }
    | undefined,
  critScore: number | null,
  failedReasons: string[],
  recoveryWarnings: string[],
): ResolvedRuleItem[] {
  const defaultByCode = new Map<string, string>();
  for (const defRule of critMeta.defaultRules) {
    const code = defRule.split(':')[0]?.trim().toUpperCase();
    if (code) defaultByCode.set(code, defRule);
  }

  if (Array.isArray(critObj?.rule_checks) && critObj!.rule_checks.length > 0) {
    return critObj!.rule_checks.map((chk) => {
      const code = String(chk.rule ?? '').trim();
      const matchedDef = defaultByCode.get(code.toUpperCase());
      return {
        label: matchedDef || code,
        status: chk.status === 'fail' || chk.status === 'partial' ? chk.status : 'pass',
        note: chk.note?.trim() || undefined,
      };
    });
  }

  const rawRules =
    critObj && Array.isArray(critObj.rules_applied) && critObj.rules_applied.length > 0
      ? critObj.rules_applied
      : [...critMeta.defaultRules];

  return rawRules.map((rule) => {
    const codePrefix = rule.split(':')[0]?.trim().toUpperCase();
    const matchedDef = codePrefix ? defaultByCode.get(codePrefix) : undefined;
    return {
      label: matchedDef && rule.trim().toUpperCase() === codePrefix ? matchedDef : rule,
      status: inferRuleStatus(rule, critScore, failedReasons, recoveryWarnings),
    };
  });
}

export const SYSTEM_CRITERIA_META = [
  {
    key: 'volume_and_track_alignment',
    label: 'Volume & Track',
    weight: '40%',
    defaultRules: [
      'RULE_VOLUME_WEEKLY_MEV: Tổng set trực tiếp/tuần phải đạt tối thiểu MEV và không vượt MRV theo trình độ.',
      'RULE_TRACK_REP_RANGE: Strength (1–6 rep), Hypertrophy (6–15 rep), Hybrid kết hợp cả hai track.',
    ],
  },
  {
    key: 'structure_and_sub_muscle_coverage',
    label: 'Cấu trúc & Nhóm cơ',
    weight: '30%',
    defaultRules: [
      'RULE_COMPOUND_FIRST: Ưu tiên bài Compound trước Isolation trong mỗi buổi tập.',
      'RULE_SUB_MUSCLE_VARIETY: Đa góc tác động cho ngực/lưng/đùi; loại trừ bài vi phạm chấn thương & thiếu thiết bị.',
    ],
  },
  {
    key: 'recovery_and_time',
    label: 'Phục hồi & Thời gian',
    weight: '30%',
    defaultRules: [
      'RULE_SESSION_TIME_LIMIT: Thời lượng ước tính buổi tập không vượt trần phút người dùng chọn.',
      'RULE_RECOVERY_48H_GAP: Giãn cách tối thiểu 48h giữa các buổi cùng nhóm cơ chính; tổng set tay/vai <= 18/tuần.',
    ],
  },
] as const;

const GOAL_LABELS: Record<string, string> = {
  gain_muscle: 'Tăng cơ (Hypertrophy)',
  muscle_gain: 'Tăng cơ (Hypertrophy)',
  fat_loss: 'Giảm mỡ (Fat Loss)',
  lose_weight: 'Giảm cân / Giảm mỡ',
  maintain: 'Duy trì thể lực',
  strength: 'Tăng sức mạnh',
  hybrid: 'Hybrid (Sức mạnh + Cơ bắp)',
  hypertrophy: 'Phì đại cơ bắp (Hypertrophy)',
};

const LEVEL_LABELS: Record<string, string> = {
  beginner: 'Mới bắt đầu (Beginner)',
  some_experience: 'Đã tập cơ bản',
  intermediate: 'Trung cấp (Intermediate)',
  advanced: 'Nâng cao (Advanced)',
};

const SPLIT_LABELS: Record<string, string> = {
  auto: 'AI Tự động tối ưu',
  upper_lower: 'Upper / Lower',
  ppl: 'Push / Pull / Legs',
  full_body: 'Full Body',
  bro_split: 'Bro Split',
};

function explainErrorCode(code: string | null): string {
  if (!code) return '—';
  if (ERROR_CODE_VI[code]) return ERROR_CODE_VI[code];
  if (code.startsWith('LLM_HTTP_')) {
    return `LLM chính trả về mã lỗi HTTP ${code.replace('LLM_HTTP_', '')}`;
  }
  if (code.startsWith('JUDGE_HTTP_')) {
    return `LLM đánh giá trả về mã lỗi HTTP ${code.replace('JUDGE_HTTP_', '')}`;
  }
  return code;
}

export function formatMmSs(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || Number.isNaN(sec)) return '—';
  const totalTenths = Math.round(sec * 10);
  const mins = Math.floor(totalTenths / 600);
  const remTenths = totalTenths % 600;
  const wholeSec = Math.floor(remTenths / 10);
  const tenths = remTenths % 10;
  return `${String(mins).padStart(2, '0')}:${String(wholeSec).padStart(2, '0')}.${tenths}`;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('vi-VN');
  } catch {
    return iso;
  }
}

function ResizableDrawer({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string | null;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const [widthPct, setWidthPct] = useState<number>(56);
  const [isDesktop, setIsDesktop] = useState<boolean>(true);
  const draggingRef = useRef<boolean>(false);

  useEffect(() => {
    const syncViewport = () => setIsDesktop(window.innerWidth >= 768);
    syncViewport();
    window.addEventListener('resize', syncViewport);
    return () => window.removeEventListener('resize', syncViewport);
  }, []);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!draggingRef.current) return;
      const pct = ((window.innerWidth - e.clientX) / window.innerWidth) * 100;
      setWidthPct(Math.max(42, Math.min(88, Math.round(pct))));
    };
    const handleMouseUp = () => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };
  }, []);

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    draggingRef.current = true;
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#111111]/45 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="relative bg-[#FFFFFF] h-full shadow-2xl border-l border-[#E5E7EB] flex flex-col"
        style={{ width: isDesktop ? `${widthPct}vw` : '100%' }}
      >
        {/* Drag Handle (desktop left border) */}
        <div
          role="separator"
          aria-orientation="vertical"
          title="Kéo trái/phải để điều chỉnh độ rộng"
          onMouseDown={startResize}
          className="hidden md:flex absolute left-0 top-0 bottom-0 w-2 -translate-x-1/2 cursor-col-resize items-center justify-center group z-20"
        >
          <div className="w-1 h-16 rounded-full bg-slate-300/70 group-hover:bg-[#2563EB] transition-colors flex items-center justify-center">
            <GripVertical className="w-3 h-3 text-slate-500 opacity-0 group-hover:opacity-100" />
          </div>
        </div>

        {/* Drawer Header */}
        <div className="px-6 py-4 border-b border-[#E5E7EB] flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-[#111111] truncate">{title}</h3>
            {subtitle && (
              <p className="text-[11px] font-mono text-[#6B7280] truncate mt-0.5">{subtitle}</p>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="hidden md:inline-flex items-center rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setWidthPct(50)}
                className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                  widthPct <= 60 ? 'bg-white text-[#2563EB] shadow-xs' : 'text-[#6B7280] hover:text-[#111111]'
                }`}
                title="Rộng 1/2 màn hình"
              >
                1/2
              </button>
              <button
                type="button"
                onClick={() => setWidthPct(75)}
                className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                  widthPct > 60 ? 'bg-white text-[#2563EB] shadow-xs' : 'text-[#6B7280] hover:text-[#111111]'
                }`}
                title="Rộng 3/4 màn hình"
              >
                3/4
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-[#6B7280] hover:text-[#111111] hover:bg-[#F8FAFC] cursor-pointer"
              aria-label="Đóng"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Drawer Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">{children}</div>
      </div>
    </div>
  );
}

function CollapsibleDebugExcerpt({ title, data }: { title: string; data: unknown }) {
  const [open, setOpen] = useState(false);
  if (data === null || data === undefined) return null;
  const text = typeof data === 'string' ? data : JSON.stringify(data, null, 2);

  return (
    <div className="border border-[#E5E7EB] rounded-xl overflow-hidden bg-[#F8FAFC]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-[#111111] hover:bg-slate-100/70 transition-colors cursor-pointer"
      >
        <span>{title}</span>
        {open ? <ChevronDown className="w-4 h-4 text-[#6B7280]" /> : <ChevronRight className="w-4 h-4 text-[#6B7280]" />}
      </button>
      {open && (
        <pre className="p-3.5 text-[11px] font-mono text-[#111111] bg-white border-t border-[#E5E7EB] overflow-x-auto max-h-72 whitespace-pre-wrap break-words">
          {text}
        </pre>
      )}
    </div>
  );
}

function formatListValue(val: unknown): string {
  if (Array.isArray(val)) {
    return val.length > 0 ? val.map((v) => String(v)).join(', ') : 'Không có';
  }
  if (val === null || val === undefined || val === '') return '—';
  return String(val);
}

function InputContextSection({ context }: { context: Record<string, unknown> }) {
  const goalKey = String(context.goal ?? context.goal_mode ?? '');
  const levelKey = String(context.user_level ?? context.experience ?? '');
  const splitKey = String(context.split_type ?? '');

  const fields = [
    { label: 'Mục tiêu', value: GOAL_LABELS[goalKey] ?? (goalKey || '—') },
    { label: 'Trình độ', value: LEVEL_LABELS[levelKey] ?? (levelKey || '—') },
    { label: 'Số buổi / tuần', value: context.days_per_week != null ? `${context.days_per_week} buổi` : '—' },
    {
      label: 'Giới hạn thời lượng',
      value:
        context.hard_session_time_limit_min ?? context.duration_minutes
          ? `${context.hard_session_time_limit_min ?? context.duration_minutes} phút / buổi`
          : '—',
    },
    { label: 'Phân chia lịch', value: SPLIT_LABELS[splitKey] ?? (splitKey || '—') },
    {
      label: 'Thiết bị sẵn có',
      value: Array.isArray(context.available_equipment)
        ? formatListValue(context.available_equipment)
        : formatListValue(context.equipment),
    },
    {
      label: 'Vùng chấn thương / loại trừ',
      value: formatListValue(context.injury_exclusions ?? context.injuries ?? []),
    },
    {
      label: 'Nhóm cơ ưu tiên',
      value: formatListValue(context.focus_muscles ?? []),
    },
  ];

  const targetDays = Array.isArray(context.target_days) && context.target_days.length > 0
    ? context.target_days.map(String).join(', ')
    : null;
  const biometrics =
    context.weight_kg || context.height_cm || context.age
      ? [
          context.gender ? (context.gender === 'female' ? 'Nữ' : 'Nam') : null,
          context.age ? `${context.age} tuổi` : null,
          context.weight_kg ? `${context.weight_kg} kg` : null,
          context.height_cm ? `${context.height_cm} cm` : null,
        ]
          .filter(Boolean)
          .join(' • ')
      : null;

  return (
    <div className="rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.05em] text-[#6B7280]">
          <UserIcon className="w-3.5 h-3.5 text-[#2563EB]" />
          <span>Thông số đầu vào gửi AI</span>
        </div>
        {biometrics && <span className="text-[11px] font-medium text-[#6B7280]">{biometrics}</span>}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        {fields.map((f) => (
          <div key={f.label} className="rounded-lg bg-[#F8FAFC] border border-[#E5E7EB] px-3 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[#6B7280]">
              {f.label}
            </div>
            <div className="text-xs font-semibold text-[#111111] mt-0.5 break-words">{f.value}</div>
          </div>
        ))}
      </div>

      {targetDays && (
        <div className="rounded-lg bg-[#F8FAFC] border border-[#E5E7EB] px-3 py-2 text-xs">
          <span className="text-[#6B7280] font-medium">Ngày tập chỉ định: </span>
          <span className="font-semibold text-[#111111]">{targetDays}</span>
        </div>
      )}
    </div>
  );
}

function OutputPlanSection({ output }: { output: Record<string, unknown> }) {
  const sessions = Array.isArray(output.sessions) ? (output.sessions as Array<Record<string, unknown>>) : [];
  const planTitle = String(output.plan_name ?? output.split_label ?? output.split ?? 'Kế hoạch tập luyện');
  const summaryText = typeof output.rationale === 'string'
    ? output.rationale
    : typeof output.summary === 'string'
    ? output.summary
    : null;

  return (
    <div className="rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.05em] text-[#6B7280]">
          <Calendar className="w-3.5 h-3.5 text-emerald-600" />
          <span>Kết quả lịch tập trả về</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="px-2.5 py-0.5 rounded-full bg-blue-50 text-[#2563EB] font-semibold">
            {planTitle}
          </span>
          {output.days_per_week != null && (
            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-[#111111] font-mono">
              {String(output.days_per_week)} buổi/tuần
            </span>
          )}
          {output.sessions_count != null && sessions.length === 0 && (
            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-[#111111] font-mono">
              {String(output.sessions_count)} buổi
            </span>
          )}
        </div>
      </div>

      {summaryText && (
        <p className="text-xs text-[#111111] bg-[#F8FAFC] border border-[#E5E7EB] rounded-lg px-3.5 py-2.5 leading-relaxed">
          {summaryText}
        </p>
      )}

      {sessions.length > 0 ? (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          {sessions.map((sess, idx) => {
            const isRest = Boolean(sess.is_rest);
            const dayLabel = String(sess.day_of_week ?? sess.day_label ?? sess.day ?? `Ngày ${idx + 1}`);
            const sessTitle = String(sess.session_title ?? sess.title ?? sess.focus_area ?? (isRest ? 'Ngày nghỉ phục hồi' : 'Buổi tập'));
            const exercises = Array.isArray(sess.exercises)
              ? (sess.exercises as Array<Record<string, unknown>>)
              : [];

            return (
              <div
                key={`${dayLabel}-${idx}`}
                className={`rounded-xl border p-3.5 space-y-2 ${
                  isRest ? 'bg-slate-50/70 border-slate-200' : 'bg-white border-[#E5E7EB]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold uppercase tracking-[0.04em] text-[#2563EB]">
                      {dayLabel}
                    </div>
                    <div className="text-xs font-bold text-[#111111] truncate">{sessTitle}</div>
                  </div>
                  {isRest ? (
                    <span className="px-2 py-0.5 rounded-full bg-slate-200/80 text-slate-600 text-[10px] font-semibold">
                      Nghỉ phục hồi
                    </span>
                  ) : sess.estimated_duration_min ? (
                    <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-mono text-[10px] font-semibold shrink-0">
                      ~{String(sess.estimated_duration_min)} phút
                    </span>
                  ) : null}
                </div>

                {!isRest && exercises.length > 0 && (
                  <div className="divide-y divide-slate-100 border-t border-slate-100 pt-1.5">
                    {exercises.map((ex, exIdx) => {
                      const exName = String(ex.exercise_name ?? ex.name ?? `Bài tập #${exIdx + 1}`);
                      const repRange = Array.isArray(ex.rep_range)
                        ? `${ex.rep_range[0]}–${ex.rep_range[1]} rep`
                        : ex.reps
                        ? `${String(ex.reps)} rep`
                        : '';
                      const sets = ex.sets != null ? `${String(ex.sets)} set` : '';
                      const track = ex.goal_track ? String(ex.goal_track) : '';
                      return (
                        <div key={exIdx} className="py-1.5 flex items-center justify-between gap-2 text-[11px]">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <Dumbbell className="w-3 h-3 text-[#6B7280] shrink-0" />
                            <span className="font-medium text-[#111111] truncate">{exName}</span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px] text-[#6B7280]">
                            <span className="text-[#111111] font-semibold">
                              {[sets, repRange].filter(Boolean).join(' × ')}
                            </span>
                            {track && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                                {track}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-lg bg-[#F8FAFC] border border-dashed border-[#E5E7EB] p-3 text-xs text-[#6B7280] flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[#2563EB] shrink-0" />
          <span>Bản ghi mẫu chỉ lưu tóm tắt giáo án ({planTitle}) không kèm danh sách bài tập chi tiết từng ngày.</span>
        </div>
      )}
    </div>
  );
}

const STAGE_ORDER = ['LLM_CALL', 'JSON_PARSE', 'SAFETY', 'JUDGE', 'THRESHOLD'] as const;
const STAGE_LABELS: Record<string, string> = {
  LLM_CALL: '1. Gọi LLM đề xuất',
  JSON_PARSE: '2. Parse & Schema',
  SAFETY: '3. Layer 1 An toàn',
  JUDGE: '4. LLM Đánh giá',
  THRESHOLD: '5. So ngưỡng 90',
};

function stageStatusForAttempt(
  stage: string,
  stageFailed: string | null,
  actionTaken: string,
): 'pass' | 'fail' | 'skip' {
  if (actionTaken === 'FALLBACK' && !stageFailed) return 'skip';
  if (!stageFailed) return 'pass';
  const failIdx = STAGE_ORDER.indexOf(stageFailed as (typeof STAGE_ORDER)[number]);
  const curIdx = STAGE_ORDER.indexOf(stage as (typeof STAGE_ORDER)[number]);
  if (failIdx === -1) return 'skip';
  if (curIdx < failIdx) return 'pass';
  if (curIdx === failIdx) return 'fail';
  return 'skip';
}

export const PlannerDetailDrawer: React.FC<{
  detail: AdminAiPlannerLogDetail | null;
  loading: boolean;
  onClose: () => void;
  onSelectUser: (user: { id: string; name: string; email: string }) => void;
}> = ({ detail, loading, onClose, onSelectUser }) => {
  if (!loading && !detail) return null;

  return (
    <ResizableDrawer
      title="Chi tiết AI Planner Trace"
      subtitle={detail ? `request_id: ${detail.request_id}` : null}
      onClose={onClose}
    >
      {loading || !detail ? (
        <div className="space-y-3">
          <div className="h-24 rounded-xl bg-slate-100 animate-pulse" />
          <div className="h-44 rounded-xl bg-slate-100 animate-pulse" />
        </div>
      ) : (
        <>
          {/* Summary Header */}
          <div className="rounded-xl bg-[#F8FAFC] border border-[#E5E7EB] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                    detail.result === 'LLM_OK'
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : detail.result === 'REJECT'
                      ? 'bg-rose-50 text-rose-700 border border-rose-200'
                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                  }`}
                >
                  {detail.result === 'FALLBACK' ? 'FALLBACK (Dùng lịch cứng)' : detail.result}
                </span>
                <span className="text-xs font-mono text-[#6B7280]">
                  {formatDateTime(detail.logged_at)}
                </span>
              </div>
              {detail.user && (
                <button
                  type="button"
                  onClick={() => onSelectUser(detail.user!)}
                  className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
                >
                  {detail.user.name} ({detail.user.email})
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <div className="text-[#6B7280] text-[11px]">Level / Goal</div>
                <div className="font-semibold text-[#111111]">
                  {detail.user_level} • {detail.goal_mode}
                </div>
              </div>
              <div>
                <div className="text-[#6B7280] text-[11px]">Model / Prompt</div>
                <div className="font-mono text-[#111111] truncate">
                  {detail.recommendation?.model_used ?? '—'} ({detail.prompt_version})
                </div>
              </div>
              <div>
                <div className="text-[#6B7280] text-[11px]">Tổng Latency</div>
                <div className="font-mono font-semibold text-[#111111]">
                  {detail.recommendation?.latency_ms != null ? `${detail.recommendation.latency_ms} ms` : '—'}
                </div>
              </div>
              <div>
                <div className="text-[#6B7280] text-[11px]">Tổng Tokens (gồm Judge)</div>
                <div className="font-mono font-semibold text-[#111111]">
                  {detail.recommendation
                    ? (detail.recommendation.prompt_tokens ?? 0) + (detail.recommendation.completion_tokens ?? 0)
                    : '—'}
                </div>
              </div>
            </div>

            {detail.result === 'FALLBACK' && (
              <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">FALLBACK đã được kích hoạt</div>
                  <div className="mt-0.5 font-mono text-[11px] break-all">
                    Lý do: {detail.recommendation?.fallback_reason || 'Hết lượt retry hoặc chưa cấu hình LLM'}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Attempt Timeline */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-[0.05em] text-[#6B7280]">
              Luồng thực thi theo Attempt ({detail.attempts.length})
            </h4>

            {detail.attempts.map((a) => {
              const judgeScores = a.judge_score_json;
              return (
                <div
                  key={a.id}
                  className="rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-[#111111] font-mono text-xs font-bold">
                        Attempt #{a.attempt_number}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-xs font-semibold ${
                          a.action_taken === 'ACCEPT'
                            ? 'bg-emerald-50 text-emerald-700'
                            : a.action_taken === 'FALLBACK'
                            ? 'bg-amber-50 text-amber-800'
                            : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {a.action_taken}
                      </span>
                      {a.stage_failed && (
                        <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 text-[11px] font-mono">
                          Fail @ {a.stage_failed}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-mono text-[#6B7280] flex items-center gap-3">
                      <span>LLM: {a.llm_latency_ms != null ? `${a.llm_latency_ms}ms` : '—'}</span>
                      <span>Judge: {a.judge_latency_ms != null ? `${a.judge_latency_ms}ms` : '—'}</span>
                      <span>
                        Tok: {a.prompt_tokens != null || a.completion_tokens != null
                          ? `${(a.prompt_tokens ?? 0) + (a.completion_tokens ?? 0)}`
                          : '—'}
                      </span>
                    </div>
                  </div>

                  {/* 5-Stage Progress Pills */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                    {STAGE_ORDER.map((stage) => {
                      const st = stageStatusForAttempt(stage, a.stage_failed, a.action_taken);
                      return (
                        <div
                          key={stage}
                          className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium flex items-center gap-1 ${
                            st === 'pass'
                              ? 'bg-emerald-50/70 border-emerald-200 text-emerald-800'
                              : st === 'fail'
                              ? 'bg-rose-50 border-rose-200 text-rose-800'
                              : 'bg-slate-50 border-slate-200 text-slate-400'
                          }`}
                        >
                          {st === 'pass' && <CheckCircle2 className="w-3 h-3 shrink-0" />}
                          {st === 'fail' && <XCircle className="w-3 h-3 shrink-0" />}
                          {st === 'skip' && <Clock className="w-3 h-3 shrink-0" />}
                          <span className="truncate">{STAGE_LABELS[stage]}</span>
                        </div>
                      );
                    })}
                  </div>

                  {a.error_code && (
                    <div className="rounded-lg bg-rose-50/70 border border-rose-200/80 p-2.5 text-xs text-rose-900">
                      <span className="font-mono font-bold">{a.error_code}:</span>{' '}
                      <span>{explainErrorCode(a.error_code)}</span>
                    </div>
                  )}

                  {/* Judge 3-Criteria Score Card + Rationale + System Rule Basis */}
                  {(a.program_quality_score !== null || judgeScores) && (
                    <div className="rounded-lg bg-[#F8FAFC] border border-[#E5E7EB] p-3.5 space-y-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-[#111111]">
                          Điểm LLM Judge {a.judge_model ? `(${a.judge_model})` : ''}
                        </span>
                        <span
                          className={`font-mono font-bold ${
                            (a.program_quality_score ?? 0) >= 90 ? 'text-emerald-600' : 'text-amber-700'
                          }`}
                        >
                          {a.program_quality_score ?? '—'} / 100 (ngưỡng 90)
                        </span>
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5 text-[11px]">
                        {SYSTEM_CRITERIA_META.map((c) => {
                          const critObj = judgeScores?.[c.key];
                          const critScore =
                            typeof critObj === 'object' && critObj !== null
                              ? critObj.score
                              : (a.score_breakdown?.[c.key] ?? null);
                          const critRationale =
                            typeof critObj === 'object' && critObj !== null ? critObj.rationale : null;
                          const ruleItems = resolveCriterionRuleItems(
                            c,
                            typeof critObj === 'object' && critObj !== null ? critObj : undefined,
                            critScore,
                            a.failed_reasons,
                            a.recovery_warnings,
                          );
                          const scoreBarColor =
                            critScore === null
                              ? 'bg-slate-300'
                              : critScore >= 90
                              ? 'bg-emerald-500'
                              : critScore >= 75
                              ? 'bg-amber-400'
                              : 'bg-rose-500';

                          return (
                            <div key={c.key} className="bg-white border border-[#E5E7EB] rounded-lg p-3 space-y-2.5 flex flex-col justify-between">
                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold text-[#111111]">{c.label}</span>
                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[#6B7280] font-mono text-[10px]">
                                    Trọng số {c.weight}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-2">
                                  <div className="font-mono font-bold text-base text-[#111111]">
                                    {critScore !== null ? `${critScore}/100` : '—'}
                                  </div>
                                  {critScore !== null && (
                                    <span
                                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                        critScore >= 90
                                          ? 'bg-emerald-50 text-emerald-700'
                                          : critScore >= 75
                                          ? 'bg-amber-50 text-amber-700'
                                          : 'bg-rose-50 text-rose-700'
                                      }`}
                                    >
                                      {critScore >= 90 ? 'Đạt chuẩn' : critScore >= 75 ? 'Khá' : 'Cần cải thiện'}
                                    </span>
                                  )}
                                </div>
                                <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                                  <div
                                    className={`h-full rounded-full transition-all ${scoreBarColor}`}
                                    style={{ width: `${Math.max(0, Math.min(100, critScore ?? 0))}%` }}
                                  />
                                </div>
                                <div className="text-[#111111] leading-snug pt-0.5">
                                  <span className="font-semibold text-[#6B7280]">Lý do chấm: </span>
                                  {critRationale || 'Đánh giá dựa trên các chỉ số volume, cấu trúc bài tập và thời gian ước tính.'}
                                </div>
                              </div>

                              <div className="pt-2 border-t border-slate-100 space-y-1.5">
                                <div className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.04em] text-[#2563EB]">
                                  <BookOpen className="w-3 h-3" />
                                  <span>Căn cứ Rule hệ thống</span>
                                </div>
                                <ul className="space-y-1.5 text-[10px] leading-snug">
                                  {ruleItems.map((item, rIdx) => {
                                    const badge = RULE_STATUS_BADGE[item.status];
                                    const StatusIcon = badge.Icon;
                                    return (
                                      <li
                                        key={rIdx}
                                        className={`${badge.bg} border ${badge.border} rounded-md px-2 py-1.5 space-y-1`}
                                      >
                                        <div className="flex items-start justify-between gap-1.5">
                                          <div className="flex items-start gap-1.5 min-w-0">
                                            <StatusIcon className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                                              item.status === 'pass'
                                                ? 'text-emerald-600'
                                                : item.status === 'partial'
                                                ? 'text-amber-600'
                                                : 'text-rose-600'
                                            }`} />
                                            <span className="text-[#111111] font-medium break-words">
                                              {item.label}
                                            </span>
                                          </div>
                                          <span className={`shrink-0 px-1.5 py-0.5 rounded font-bold text-[9px] whitespace-nowrap ${badge.pill}`}>
                                            {badge.text}
                                          </span>
                                        </div>
                                        {item.note && (
                                          <p className="text-[10px] text-[#475569] pl-5 leading-snug">
                                            {item.note}
                                          </p>
                                        )}
                                      </li>
                                    );
                                  })}
                                </ul>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {a.judge_rationale && (
                        <p className="text-[11px] text-[#111111] bg-white border border-[#E5E7EB] rounded-lg px-3 py-2">
                          <span className="font-semibold text-[#6B7280]">Nhận xét tổng quát: </span>
                          {a.judge_rationale}
                        </p>
                      )}
                    </div>
                  )}

                  {a.failed_reasons.length > 0 && (
                    <div className="text-xs text-rose-800 space-y-1">
                      <div className="font-semibold">Lý do chi tiết:</div>
                      <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
                        {a.failed_reasons.map((r, idx) => (
                          <li key={idx} className="break-words">{r}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {(a.hallucinated_exercises.length > 0 || a.auto_substituted.length > 0 || a.recovery_warnings.length > 0) && (
                    <div className="flex flex-wrap gap-2 text-[11px]">
                      {a.hallucinated_exercises.length > 0 && (
                        <span className="px-2 py-1 rounded bg-rose-50 text-rose-700">
                          Bịa bài tập: {a.hallucinated_exercises.join(', ')}
                        </span>
                      )}
                      {a.auto_substituted.length > 0 && (
                        <span className="px-2 py-1 rounded bg-blue-50 text-blue-700">
                          Auto-substituted: {a.auto_substituted.length}
                        </span>
                      )}
                      {a.recovery_warnings.length > 0 && (
                        <span className="px-2 py-1 rounded bg-amber-50 text-amber-800">
                          Recovery warnings: {a.recovery_warnings.join('; ')}
                        </span>
                      )}
                    </div>
                  )}

                  {a.raw_response_excerpt && (
                    <CollapsibleDebugExcerpt
                      title="Raw Response Excerpt (Attempt thất bại, ≤ 8KB)"
                      data={a.raw_response_excerpt}
                    />
                  )}
                </div>
              );
            })}
          </div>

          {/* Structured Input Context & Weekly Plan Output (replaces raw JSON dumps) */}
          {detail.recommendation && (
            <div className="space-y-4">
              <InputContextSection context={detail.recommendation.input_context_json ?? {}} />
              <OutputPlanSection output={detail.recommendation.output_json ?? {}} />
            </div>
          )}
        </>
      )}
    </ResizableDrawer>
  );
};

export const PoseDetailDrawer: React.FC<{
  detail: AdminAiPoseLogDetail | null;
  loading: boolean;
  onClose: () => void;
  onSelectUser: (user: { id: string; name: string; email: string }) => void;
}> = ({ detail, loading, onClose, onSelectUser }) => {
  if (!loading && !detail) return null;

  const reps = [...(detail?.feedback_json?.rep_feedback ?? [])].sort(
    (a, b) => (a.timestamp_sec ?? a.rep_number) - (b.timestamp_sec ?? b.rep_number),
  );
  const warnings = detail?.feedback_json?.visibility_warnings ?? [];

  return (
    <ResizableDrawer
      title="Chi tiết Pose Check Session"
      subtitle={detail ? `session_id: ${detail.id}` : null}
      onClose={onClose}
    >
      {loading || !detail ? (
        <div className="space-y-3">
          <div className="h-24 rounded-xl bg-slate-100 animate-pulse" />
          <div className="h-44 rounded-xl bg-slate-100 animate-pulse" />
        </div>
      ) : (
        <>
          <div className="rounded-xl bg-[#F8FAFC] border border-[#E5E7EB] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-bold text-sm text-[#111111]">
                  {detail.exercise?.name ?? 'Bài tập'}
                </span>
                <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[11px] font-semibold uppercase">
                  {detail.mode}
                </span>
                <span
                  className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                    detail.status === 'completed'
                      ? 'bg-emerald-50 text-emerald-700'
                      : detail.status === 'failed'
                      ? 'bg-rose-50 text-rose-700'
                      : 'bg-amber-50 text-amber-800'
                  }`}
                >
                  {detail.status}
                </span>
              </div>
              {detail.user && (
                <button
                  type="button"
                  onClick={() => onSelectUser(detail.user!)}
                  className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
                >
                  {detail.user.name} ({detail.user.email})
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <div className="text-[#6B7280] text-[11px]">Điểm / Số rep</div>
                <div className="font-mono font-bold text-[#111111]">
                  {detail.score != null ? `${detail.score}/100` : '—'} • {detail.rep_count ?? 0} rep
                </div>
              </div>
              <div>
                <div className="text-[#6B7280] text-[11px]">Độ dài video</div>
                <div className="font-mono text-[#111111]">
                  {detail.video_duration_sec != null ? `${detail.video_duration_sec}s` : '—'}
                </div>
              </div>
              <div>
                <div className="text-[#6B7280] text-[11px]">Thời gian xử lý</div>
                <div className="font-mono text-[#111111]">
                  {detail.processing_duration_sec != null ? `${detail.processing_duration_sec}s` : '—'}
                </div>
              </div>
              <div>
                <div className="text-[#6B7280] text-[11px]">Worker / Lúc</div>
                <div className="font-mono text-[#111111] truncate">
                  {detail.worker_version ?? '—'} • {formatDateTime(detail.created_at)}
                </div>
              </div>
            </div>

            {detail.status === 'failed' && (
              <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-900 flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">
                    Session lỗi ở worker — không có mốc thời gian
                  </div>
                  <div className="mt-0.5 font-mono text-[11px]">
                    {detail.error_code ?? 'UNKNOWN_ERROR'}: {detail.error_message || 'Không có thông báo lỗi chi tiết'}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Rep-by-rep timeline */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-[0.05em] text-[#6B7280]">
              Lịch sử chấm điểm &amp; vi phạm theo thời gian ({reps.length} rep)
            </h4>

            {reps.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#E5E7EB] p-6 text-center text-xs text-[#6B7280]">
                Không có dữ liệu rep_feedback trong session này.
              </div>
            ) : (
              <div className="space-y-2.5">
                {reps.map((rep) => {
                  const issues = rep.issues ?? [];
                  return (
                    <div
                      key={rep.rep_number}
                      className="rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-3.5 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-xs text-[#111111]">
                            Rep #{rep.rep_number}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-100 font-mono text-[11px] text-[#111111]">
                            {formatMmSs(rep.timestamp_sec)}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                              rep.status === 'GOOD_REP'
                                ? 'bg-emerald-50 text-emerald-700'
                                : rep.status === 'BAD_FORM'
                                ? 'bg-amber-50 text-amber-800'
                                : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {rep.status}
                          </span>
                        </div>
                        <span className="font-mono font-bold text-xs text-[#111111]">
                          {rep.score}/100
                        </span>
                      </div>

                      {issues.length === 0 ? (
                        <div className="text-[11px] text-emerald-700">
                          Không phát hiện lỗi kỹ thuật.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {issues.map((iss, idx) => {
                            const meta = getPoseRuleMeta(iss.issue_code);
                            const evRaw = iss.evidence as Record<string, unknown> | null | undefined;
                            const measured = evRaw ? (evRaw.measured ?? evRaw.observed) : null;
                            const comparator = evRaw ? (evRaw.comparator ?? evRaw.operator ?? '') : '';
                            const threshold = evRaw ? evRaw.threshold : null;
                            const unit = evRaw?.unit ? String(evRaw.unit) : '';
                            return (
                              <div
                                key={`${iss.issue_code}-${idx}`}
                                className="rounded-lg bg-[#F8FAFC] border border-[#E5E7EB] p-2.5 text-xs space-y-1"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <span className="font-semibold text-[#111111]">
                                      {meta?.name_vi ?? iss.issue_code}
                                    </span>
                                    <span className="font-mono text-[10px] text-[#6B7280]">
                                      ({iss.issue_code})
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    {measured !== null && threshold !== null ? (
                                      <span className="px-2 py-0.5 rounded bg-blue-50 text-[#2563EB] font-mono text-[11px] font-semibold">
                                        Đo: {String(measured)}{unit} ({String(comparator)} ngưỡng {String(threshold)}{unit})
                                      </span>
                                    ) : (
                                      <span className="text-[11px] font-mono text-[#6B7280]">
                                        Minh chứng: —
                                      </span>
                                    )}
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                        iss.severity === 'high'
                                          ? 'bg-rose-100 text-rose-800'
                                          : iss.severity === 'medium'
                                          ? 'bg-amber-100 text-amber-800'
                                          : 'bg-slate-200 text-slate-700'
                                      }`}
                                    >
                                      {iss.severity}
                                    </span>
                                  </div>
                                </div>
                                <div className="text-[11px] text-[#111111]">{iss.message}</div>
                                {iss.detail && iss.detail !== iss.message && (
                                  <div className="text-[11px] text-[#6B7280]">{iss.detail}</div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Visibility Warnings */}
          {warnings.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-[0.05em] text-[#6B7280]">
                Cảnh báo góc quay / che khuất ({warnings.length})
              </h4>
              <div className="space-y-1.5">
                {warnings.map((w, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg bg-amber-50/70 border border-amber-200 px-3 py-2 text-xs text-amber-900 flex items-center justify-between gap-2"
                  >
                    <span>
                      <span className="font-mono font-semibold">{w.warning_code}:</span> {w.message}
                    </span>
                    <span className="font-mono text-[11px] shrink-0">
                      {formatMmSs(w.timestamp_sec)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </ResizableDrawer>
  );
};
