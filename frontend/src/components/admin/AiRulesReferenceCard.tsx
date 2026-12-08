'use client';

import React, { useState } from 'react';
import { Bot, Camera, ShieldCheck } from 'lucide-react';
import poseRulesJson from '@/data/pose_rules.json';
import { POSE_EXERCISES, type ExerciseType } from '@/lib/poseRuleEngine';
import { SYSTEM_CRITERIA_META } from '@/components/admin/AiLogDrawers';

interface AiRulesReferenceCardProps {
  judgeThreshold?: number;
}

const SEVERITY_BADGE: Record<string, string> = {
  high: 'bg-rose-50 text-rose-700 border-rose-200',
  medium: 'bg-amber-50 text-amber-800 border-amber-200',
  low: 'bg-slate-100 text-slate-700 border-slate-200',
};

export function AiRulesReferenceCard({ judgeThreshold = 90 }: AiRulesReferenceCardProps) {
  const [activeTab, setActiveTab] = useState<'planner' | 'pose'>('planner');
  const [selectedExercise, setSelectedExercise] = useState<ExerciseType>('squat');

  const thresholds = poseRulesJson.thresholds as Record<string, Record<string, number>>;
  const commonThresholds = thresholds.common ?? {};
  const exerciseThresholds = thresholds[selectedExercise] ?? {};
  const selectedMeta =
    POSE_EXERCISES.find((ex) => ex.id === selectedExercise) ?? POSE_EXERCISES[0];
  const issueEntries = Object.entries(poseRulesJson.issues);

  return (
    <section className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
      {/* Header + Sub-tabs */}
      <div className="px-6 pt-4 border-b border-[#E5E7EB] flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2 pb-3">
          <ShieldCheck className="w-4 h-4 text-[#2563EB]" />
          <h3 className="text-sm font-bold text-[#111111]">Danh mục Rule hệ thống</h3>
        </div>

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
            <span>AI Planner Rules</span>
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
            <span>AI Pose Rules</span>
          </button>
        </div>
      </div>

      {/* Tab Content */}
      <div className="p-6">
        {activeTab === 'planner' ? (
          <div className="space-y-4">
            {/* Summary Banner */}
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[#F8FAFC] border border-[#E5E7EB] px-4 py-3 text-xs text-[#334155]">
              <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                Ngưỡng chấp nhận: ≥ {judgeThreshold}/100
              </span>
              <span className="px-2 py-0.5 rounded-md bg-blue-50 text-[#2563EB] border border-blue-200 font-semibold">
                Trọng số: 40% / 30% / 30%
              </span>
              <span className="text-[#6B7280]">
                Track Rep Range: <strong className="text-[#111111]">Strength</strong> (1–6) •{' '}
                <strong className="text-[#111111]">Hypertrophy</strong> (6–15) •{' '}
                <strong className="text-[#111111]">Hybrid</strong> (1–2 compound đầu buổi + hypertrophy)
              </span>
            </div>

            {/* 3 Criteria Columns */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {SYSTEM_CRITERIA_META.map((crit) => (
                <div
                  key={crit.key}
                  className="rounded-xl border border-[#E5E7EB] bg-[#F8FAFC]/60 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-bold text-[#111111] uppercase tracking-wide">
                      {crit.label}
                    </h4>
                    <span className="px-2 py-0.5 rounded-full bg-white border border-[#E5E7EB] font-mono text-[11px] font-bold text-[#2563EB]">
                      Trọng số {crit.weight}
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {crit.defaultRules.map((rawRule) => {
                      const colonIdx = rawRule.indexOf(':');
                      const code = colonIdx > 0 ? rawRule.slice(0, colonIdx).trim() : rawRule;
                      const desc = colonIdx > 0 ? rawRule.slice(colonIdx + 1).trim() : '';
                      return (
                        <div
                          key={code}
                          className="rounded-lg bg-white border border-[#E5E7EB] p-3 space-y-1"
                        >
                          <div className="font-mono text-[11px] font-bold text-[#111111]">
                            {code}
                          </div>
                          {desc && (
                            <p className="text-xs text-[#4B5563] leading-relaxed">{desc}</p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Common Thresholds & Version */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#F8FAFC] border border-[#E5E7EB] px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 font-mono text-[11px] font-bold">
                  pose_rules.json v{poseRulesJson.version}
                </span>
                <span className="text-xs text-[#6B7280]">
                  13 bài tập • {issueEntries.length} mã lỗi kỹ thuật
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#334155]">
                <span className="px-2 py-0.5 rounded bg-white border border-[#E5E7EB]">
                  EMA α: <strong>{commonThresholds.ema_alpha}</strong>
                </span>
                <span className="px-2 py-0.5 rounded bg-white border border-[#E5E7EB]">
                  Visibility: <strong>{commonThresholds.visibility_threshold}</strong>
                </span>
                <span className="px-2 py-0.5 rounded bg-white border border-[#E5E7EB]">
                  Min Rep: <strong>{commonThresholds.min_rep_duration_ms}ms</strong>
                </span>
                <span className="px-2 py-0.5 rounded bg-white border border-[#E5E7EB]">
                  Cooldown: <strong>{commonThresholds.rep_cooldown_ms}ms</strong>
                </span>
              </div>
            </div>

            {/* Section A: Per-Exercise Thresholds */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-[#111111] uppercase tracking-wide">
                  Ngưỡng góc &amp; thông số theo bài tập (13 bài tập)
                </h4>
                <span className="text-[11px] text-[#6B7280]">
                  Engine:{' '}
                  <strong className="font-mono text-[#111111]">
                    {selectedMeta.engine === 'local' ? 'Client Local' : 'Pose Worker WS'}
                  </strong>{' '}
                  • {selectedMeta.cameraHint}
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {POSE_EXERCISES.map((ex) => {
                  const active = ex.id === selectedExercise;
                  return (
                    <button
                      key={ex.id}
                      type="button"
                      onClick={() => setSelectedExercise(ex.id)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#2563EB] text-white border-[#2563EB]'
                          : 'bg-[#F8FAFC] text-[#4B5563] border-[#E5E7EB] hover:text-[#111111] hover:border-slate-300'
                      }`}
                    >
                      {ex.label}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                {Object.entries(exerciseThresholds).map(([key, value]) => (
                  <div
                    key={key}
                    className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <span className="font-mono text-[11px] text-[#4B5563] truncate" title={key}>
                      {key}
                    </span>
                    <span className="font-mono text-xs font-bold text-[#111111] shrink-0">
                      {value}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Section B: Issue Rules Directory */}
            <div className="space-y-2.5 pt-2 border-t border-[#E5E7EB]">
              <h4 className="text-xs font-bold text-[#111111] uppercase tracking-wide">
                Danh mục mã lỗi kỹ thuật ({issueEntries.length})
              </h4>

              <div className="max-h-72 overflow-y-auto border border-[#E5E7EB] rounded-xl divide-y divide-[#E5E7EB]">
                {issueEntries.map(([code, meta]) => {
                  const sevCls =
                    SEVERITY_BADGE[meta.severity] ?? 'bg-slate-100 text-slate-700 border-slate-200';
                  return (
                    <div
                      key={code}
                      className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-[#F8FAFC]"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] font-bold text-[#111111]">
                            {code}
                          </span>
                          <span className="text-xs font-semibold text-[#111111]">
                            {meta.name_vi}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#6B7280] leading-snug">
                          {meta.description_vi}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono text-[11px] text-[#334155] bg-[#F8FAFC] border border-[#E5E7EB] px-2 py-0.5 rounded">
                          {meta.comparator} {meta.threshold} {meta.unit}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${sevCls}`}
                        >
                          {meta.severity}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
