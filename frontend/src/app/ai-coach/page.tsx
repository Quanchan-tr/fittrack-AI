'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest, generateUUID } from '@/lib/api';
import {
  usePoseDetection,
  type ExerciseType,
  type PoseFeedbackIssue,
  type RepStatus,
} from '@/hooks/usePoseDetection';
import { isLocalPoseExercise, POSE_EXERCISES } from '@/lib/poseRuleEngine';
import {
  Video,
  Bot,
  Dumbbell,
  CheckCircle2,
  AlertCircle,
  Play,
  Square,
  RefreshCw,
  Upload,
  Wifi,
  WifiOff,
  Activity,
  Target,
  Timer,
  Zap,
  Camera,
  CameraOff,
  ChevronDown,
  ChevronUp,
  BookOpen,
} from 'lucide-react';
import { Skeleton } from '@/components/ui/Skeleton';
import { AiWorkoutPlannerWizard } from '@/components/ai/AiWorkoutPlannerWizard';
import exerciseDataset from '@/data/exerciseDataset.json';

// ─── Types ────────────────────────────────────────────────────────────────────

type TabType = 'pose' | 'workout';

interface RepLog {
  repNumber: number;
  score: number;
  status: RepStatus;
  isRepValid: boolean;
  issues: PoseFeedbackIssue[];
  timestamp: number;
  timestampSec?: number;
}

interface PoseExerciseDetail {
  id: string;
  name?: string;
  gif_url?: string | null;
  thumbnail_url?: string | null;
  description?: string | null;
  instructions?: string[] | string | { vi?: string | string[]; en?: string | string[] } | null;
  target_muscle?: string | null;
  body_part?: string | null;
  muscle_group?: string | null;
  equipment?: string | null;
  difficulty?: string | null;
  pose_rules_key?: string | null;
}

interface ServerUploadSessionResult {
  sessionId: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  repCount: number;
  validRepCount: number;
  score: number;
  repLogs: RepLog[];
  issues: PoseFeedbackIssue[];
  errorMessage?: string;
}

function extractInstructionSteps(detail?: PoseExerciseDetail | null): string[] {
  if (!detail) return [];
  const inst = detail.instructions;
  if (Array.isArray(inst)) {
    return inst.map((s) => String(s).trim()).filter(Boolean).slice(0, 5);
  }
  if (inst && typeof inst === 'object') {
    const localized = inst.vi ?? inst.en;
    if (Array.isArray(localized)) {
      return localized.map((s) => String(s).trim()).filter(Boolean).slice(0, 5);
    }
    if (typeof localized === 'string' && localized.trim()) {
      return localized
        .split(/\.\s+|\r?\n+/)
        .map((s) => s.trim())
        .filter((s) => s.length > 4)
        .slice(0, 5);
    }
  }
  const raw = typeof inst === 'string' && inst.trim()
    ? inst
    : detail.description || '';
  return raw
    .split(/\.\s+|\r?\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 4)
    .slice(0, 5);
}

const PREFERRED_POSE_EXERCISE_NAMES: Record<ExerciseType, string[]> = {
  squat: ['bodyweight squat', 'air squat', 'dumbbell squat', 'barbell back squat', 'barbell full squat (side pov)'],
  pushup: ['push-up', 'push up'],
  plank: ['front plank', 'plank', 'weighted front plank', 'front plank with twist'],
  lunge: ['forward lunge (male)', 'walking lunge', 'dumbbell lunge', 'barbell lunge'],
  glute_bridge: ['low glute bridge on floor', 'glute bridge', 'barbell glute bridge'],
  jumping_jack: ['jumping jack', 'jack jump (male)'],
  mountain_climber: ['mountain climber'],
  wall_sit: ['wall sit', 'wall-sit', 'march sit (wall)'],
  bicep_curl: ['dumbbell biceps curl', 'dumbbell standing biceps curl', 'barbell curl', 'dumbbell alternate biceps curl'],
  shoulder_press: ['dumbbell standing overhead press', 'dumbbell seated shoulder press', 'barbell seated overhead press', 'barbell standing wide military press'],
  deadlift: ['barbell deadlift', 'dumbbell deadlift'],
  situp: ['sit-up with arms on chest', 'sit-up v. 2', 'arms overhead full sit-up (male)'],
  lateral_raise: ['dumbbell lateral raise'],
};

const EXOTIC_MODIFIERS = [
  'band', 'bosu', 'archer', 'one arm', 'single arm', 'single leg',
  'swiss ball', 'stability ball', 'cable', 'smith', 'kettlebell', 'suspended',
  'decline', 'cross body', 'lever', 'leverage', 'jump', 'plyo', 'clap',
  'march', 'power point', 'concentration', 'arnold', '3/4', 'quarter', 'half',
  'split', 'sissy', 'potty', 'curtsey', 'curtsy', 'side', 'reverse',
  'kneeling', 'jackknife', 'jack knife', 'twisting', 'incline', 'rear',
  'landmine', 'assisted', 'leg', 'wrist', 'stork', 'waiter',
];

function scoreExerciseCandidate(key: ExerciseType, ex: PoseExerciseDetail): number {
  let score = 0;
  if (ex.gif_url || ex.thumbnail_url) score += 100;
  if (extractInstructionSteps(ex).length > 0) score += 20;
  const normalizedRule = (ex.pose_rules_key || '').toLowerCase().replace(/_v1$/, '');
  if (normalizedRule === key) score += 15;

  const name = (ex.name || '').toLowerCase().trim();
  const eq = (ex.equipment || '').toLowerCase();
  const prefIdx = (PREFERRED_POSE_EXERCISE_NAMES[key] || []).indexOf(name);
  if (prefIdx >= 0) {
    score += 80 - prefIdx * 10;
  }
  if (eq.includes('body weight') || eq.includes('trọng lượng cơ thể')) score += 4;
  if (prefIdx < 0) {
    for (const mod of EXOTIC_MODIFIERS) {
      if (name.includes(mod)) score -= 14;
    }
  }
  if (name === key.replace('_', ' ') || name === key.replace('_', '-')) score += 15;
  score -= Math.min(20, Math.floor(name.length / 4));
  return score;
}

const POSE_NAME_FALLBACK_PATTERNS: Array<{ key: ExerciseType; keywords: string[] }> = [
  { key: 'wall_sit', keywords: ['wall sit', 'wall-sit', 'march sit (wall)'] },
  { key: 'glute_bridge', keywords: ['glute bridge', 'hip thrust'] },
  { key: 'jumping_jack', keywords: ['jumping jack', 'jack jump'] },
  { key: 'mountain_climber', keywords: ['mountain climber'] },
  { key: 'lunge', keywords: ['lunge'] },
  { key: 'bicep_curl', keywords: ['bicep curl', 'hammer curl', 'barbell curl', 'dumbbell curl'] },
  { key: 'shoulder_press', keywords: ['shoulder press', 'overhead press', 'military press'] },
  { key: 'lateral_raise', keywords: ['lateral raise', 'side raise'] },
  { key: 'deadlift', keywords: ['deadlift'] },
  { key: 'situp', keywords: ['sit up', 'sit-up', 'situp', 'crunch'] },
  { key: 'pushup', keywords: ['push up', 'push-up', 'pushup'] },
  { key: 'plank', keywords: ['plank'] },
  { key: 'squat', keywords: ['squat'] },
];

const SUPPORTED_POSE_KEYS = new Set<string>(POSE_EXERCISES.map((ex) => ex.id));

function mapBestPoseExercises(items: PoseExerciseDetail[]): {
  ids: Partial<Record<ExerciseType, string>>;
  details: Partial<Record<ExerciseType, PoseExerciseDetail>>;
} {
  const bestScores: Partial<Record<ExerciseType, number>> = {};
  const ids: Partial<Record<ExerciseType, string>> = {};
  const details: Partial<Record<ExerciseType, PoseExerciseDetail>> = {};

  const consider = (typedKey: ExerciseType, ex: PoseExerciseDetail) => {
    const sc = scoreExerciseCandidate(typedKey, ex);
    const prev = bestScores[typedKey];
    if (prev === undefined || sc > prev) {
      bestScores[typedKey] = sc;
      ids[typedKey] = ex.id;
      details[typedKey] = ex;
    }
  };

  for (const ex of items) {
    const key = (ex.pose_rules_key || '').toLowerCase().replace(/_v1$/, '');
    if (SUPPORTED_POSE_KEYS.has(key)) {
      consider(key as ExerciseType, ex);
    }
    const name = (ex.name || '').toLowerCase();
    for (const pat of POSE_NAME_FALLBACK_PATTERNS) {
      if (pat.keywords.some((kw) => name.includes(kw))) {
        consider(pat.key, ex);
        break;
      }
    }
  }

  return { ids, details };
}

const LOCAL_DATASET_POSE_DETAILS: Partial<Record<ExerciseType, PoseExerciseDetail>> =
  mapBestPoseExercises(exerciseDataset as PoseExerciseDetail[]).details;

// ─── Score colour helper ──────────────────────────────────────────────────────

function scoreColour(score: number): string {
  if (score >= 85) return 'text-emerald-500';
  if (score >= 65) return 'text-amber-400';
  return 'text-rose-500';
}

function scoreBgColour(score: number): string {
  if (score >= 85) return 'bg-emerald-500';
  if (score >= 65) return 'bg-amber-400';
  return 'bg-rose-500';
}

export default function AiCoachPage() {
  const [activeTab, setActiveTab] = useState<TabType>('pose');
  const [poseExercise, setPoseExercise] = useState<ExerciseType>('squat');
  const [poseExerciseIds, setPoseExerciseIds] = useState<Partial<Record<ExerciseType, string>>>({});
  const [poseExerciseDetails, setPoseExerciseDetails] = useState<Partial<Record<ExerciseType, PoseExerciseDetail>>>(
    () => LOCAL_DATASET_POSE_DETAILS,
  );
  const [isGuideOpen, setIsGuideOpen] = useState(true);
  const [guideMediaError, setGuideMediaError] = useState(false);
  const [repLogs, setRepLogs] = useState<RepLog[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const uploadedVideoRef = useRef<HTMLVideoElement>(null);
  const uploadedVideoUrlRef = useRef<string | null>(null);
  const serverPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const serverPollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [uploadedVideoUrl, setUploadedVideoUrl] = useState<string | null>(null);
  const [isUploadAnalyzing, setIsUploadAnalyzing] = useState(false);
  const [uploadResult, setUploadResult] = useState<any>(null);
  const [serverUploadSession, setServerUploadSession] = useState<ServerUploadSessionResult | null>(null);

  const stopServerPolling = useCallback(() => {
    if (serverPollTimeoutRef.current) {
      clearTimeout(serverPollTimeoutRef.current);
      serverPollTimeoutRef.current = null;
    }
    if (serverPollRef.current) {
      clearInterval(serverPollRef.current);
      serverPollRef.current = null;
    }
  }, []);

  const clearUploadedVideo = useCallback(() => {
    if (uploadedVideoUrlRef.current) {
      URL.revokeObjectURL(uploadedVideoUrlRef.current);
      uploadedVideoUrlRef.current = null;
    }
    setUploadedVideoUrl(null);
  }, []);

  useEffect(() => {
    return () => {
      stopServerPolling();
      clearUploadedVideo();
    };
  }, [clearUploadedVideo, stopServerPolling]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiRequest<{ data?: PoseExerciseDetail[] }>(
          '/exercises?has_pose_check=true&per_page=500',
        );
        if (cancelled) return;
        const initialItems = Array.isArray(res?.data) ? res.data : [];
        let mapped = mapBestPoseExercises(initialItems);

        // Fallback when DB migration for all 13 rules hasn't tagged all rows yet:
        // fetch full catalog so all 13 rules still resolve a real exercise_id + DB metadata.
        if (Object.keys(mapped.ids).length < POSE_EXERCISES.length) {
          try {
            const fullRes = await apiRequest<{ data?: PoseExerciseDetail[] }>('/exercises?per_page=2000');
            if (!cancelled && Array.isArray(fullRes?.data) && fullRes.data.length > 0) {
              mapped = mapBestPoseExercises([...initialItems, ...fullRes.data]);
            }
          } catch {
            // Keep partial API map + local dataset details
          }
        }

        if (!cancelled) {
          setPoseExerciseIds(mapped.ids);
          setPoseExerciseDetails((prev) => {
            const merged: Partial<Record<ExerciseType, PoseExerciseDetail>> = { ...prev };
            for (const key of POSE_EXERCISES.map((p) => p.id)) {
              const apiDet = mapped.details[key];
              const localDet = prev[key];
              if (!apiDet) continue;
              // Merge so local GIF/description isn't overwritten by a sparse API record
              merged[key] = {
                ...localDet,
                ...apiDet,
                gif_url: apiDet.gif_url || localDet?.gif_url,
                thumbnail_url: apiDet.thumbnail_url || localDet?.thumbnail_url,
                description: apiDet.description || localDet?.description,
                instructions:
                  extractInstructionSteps(apiDet).length > 0
                    ? apiDet.instructions
                    : localDet?.instructions,
                target_muscle: apiDet.target_muscle || localDet?.target_muscle,
                body_part: apiDet.body_part || localDet?.body_part,
                equipment: apiDet.equipment || localDet?.equipment,
              };
            }
            return merged;
          });
        }
      } catch {
        // Offline / unauthenticated still displays LOCAL_DATASET_POSE_DETAILS
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Rep completion callback
  const handleRepCompleted = useCallback(
    (
      repNum: number,
      score: number,
      issues: PoseFeedbackIssue[],
      status: RepStatus = 'GOOD_REP',
      isRepValid: boolean = true,
      timestampSec?: number,
    ) => {
      setRepLogs((prev) => [
        ...prev,
        { repNumber: repNum, score, issues, status, isRepValid, timestamp: Date.now(), timestampSec },
      ]);
    },
    []
  );

  const saveSessionRef = useRef<(finalState: any) => Promise<void>>();
  const activeSessionSourceRef = useRef<'camera' | 'upload_synced' | 'upload_local'>('camera');

  // MediaPipe hook
  const {
    videoRef,
    canvasRef,
    isModelLoading,
    isRunning,
    wsStatus,
    error: poseError,
    metrics,
    start,
    stop,
    reset,
  } = usePoseDetection({
    exercise: poseExercise,
    onRepCompleted: handleRepCompleted,
    onVideoEnded: (finalState) => {
      // Uploaded videos that already created a server UPLOAD session must NOT duplicate as REALTIME.
      if (finalState?.repCount > 0 && activeSessionSourceRef.current !== 'upload_synced') {
        saveSessionRef.current?.(finalState);
      }
    },
  });

  // Save session to backend
  const saveSession = useCallback(async (finalState: any) => {
    const exerciseId = poseExerciseIds[poseExercise];
    if (!exerciseId) {
      console.warn('[AiCoachPage] Missing exercise_id for pose exercise:', poseExercise);
      return;
    }

    setIsSaving(true);
    try {
      const feedbackJson = {
        rep_count: finalState?.repCount ?? metrics.repCount,
        valid_rep_count: finalState?.validRepCount ?? metrics.validRepCount,
        good_rep_count: finalState?.goodRepCount ?? metrics.goodRepCount,
        score: finalState?.score ?? metrics.score,
        rep_feedback: repLogs.map((r) => ({
          rep_number: r.repNumber,
          score: r.score,
          status: r.status,
          is_rep_valid: r.isRepValid,
          timestamp_sec: r.timestampSec ?? null,
          issues: r.issues.map((i) => ({
            issue_code: i.issueCode,
            severity: i.severity,
            message: i.message,
            detail: i.detail ?? i.message,
            evidence: i.evidence ?? null,
          })),
        })),
      };

      await apiRequest('/pose-check/realtime/result', {
        method: 'POST',
        body: JSON.stringify({
          exercise_id: exerciseId,
          rep_count: finalState?.repCount ?? metrics.repCount,
          score: finalState?.score ?? metrics.score,
          feedback_json: feedbackJson,
        }),
        useIdempotency: true,
      });

      setSaveSuccess(true);
    } catch (err) {
      console.warn('[AiCoachPage] Save session failed (non-blocking):', err);
    } finally {
      setIsSaving(false);
    }
  }, [metrics, poseExercise, poseExerciseIds, repLogs]);

  saveSessionRef.current = saveSession;

  const selectedExerciseMeta =
    POSE_EXERCISES.find((ex) => ex.id === poseExercise) ?? POSE_EXERCISES[0];
  const selectedExerciseDetail = poseExerciseDetails[poseExercise];
  const selectedGuideMedia = selectedExerciseDetail?.gif_url || selectedExerciseDetail?.thumbnail_url || null;
  const selectedGuideSteps = selectedExerciseMeta.defaultSteps;
  const selectedMuscleLabel = selectedExerciseMeta.defaultMuscle;

  useEffect(() => {
    if (isRunning) {
      setIsGuideOpen(false);
    }
  }, [isRunning]);

  // Start / Stop handler
  const handleToggleSession = async () => {
    if (isRunning) {
      // Stop and save session (skip if this playback was an already-uploaded server session)
      const finalState = stop();
      const shouldSaveHold = Boolean(selectedExerciseMeta.isHold && metrics.landmarks !== null);

      if ((metrics.repCount > 0 || shouldSaveHold) && activeSessionSourceRef.current !== 'upload_synced') {
        await saveSession(finalState);
      }
    } else {
      // Start new live camera session
      stopServerPolling();
      clearUploadedVideo();
      setServerUploadSession(null);
      setUploadResult(null);
      activeSessionSourceRef.current = 'camera';
      setRepLogs([]);
      setSaveSuccess(false);
      reset();
      await start();
    }
  };

  // Exercise change resets state
  const handleExerciseChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    if (isRunning) return; // Can't change mid-session
    stopServerPolling();
    clearUploadedVideo();
    setServerUploadSession(null);
    setUploadResult(null);
    setGuideMediaError(false);
    setIsGuideOpen(true);
    setPoseExercise(e.target.value as ExerciseType);
    reset();
    setRepLogs([]);
  };

  const pollServerUploadSession = useCallback(
    (sessionId: string) => {
      stopServerPolling();
      let attempts = 0;
      const pollOnce = async () => {
        attempts += 1;
        if (attempts > 80) {
          stopServerPolling();
          return;
        }
        try {
          const res = await apiRequest<{ data?: any }>(`/pose-check/sessions/${sessionId}`);
          const data = res?.data;
          if (!data) return;

          if (data.status === 'completed') {
            stopServerPolling();
            const fb = data.feedback_json ?? {};
            const rawReps: any[] = Array.isArray(fb.rep_feedback) ? fb.rep_feedback : [];
            const mapIssue = (iss: any): PoseFeedbackIssue => ({
              issueCode: String(iss.issue_code ?? 'FORM_ISSUE'),
              severity: (iss.severity === 'high' || iss.severity === 'medium' || iss.severity === 'low'
                ? iss.severity
                : 'medium') as PoseFeedbackIssue['severity'],
              message: String(iss.message ?? ''),
              detail: iss.detail ?? undefined,
              evidence: iss.evidence ?? undefined,
            });
            const mappedLogs: RepLog[] = rawReps.map((r: any, idx: number) => ({
              repNumber: Number(r.rep_number ?? idx + 1),
              score: Math.round(Number(r.score ?? 0)),
              status: (r.status ?? 'GOOD_REP') as RepStatus,
              isRepValid: r.is_rep_valid !== false,
              timestamp: Date.now(),
              timestampSec: typeof r.timestamp_sec === 'number' ? r.timestamp_sec : undefined,
              issues: Array.isArray(r.issues) ? r.issues.map(mapIssue) : [],
            }));
            const summaryIssuesRaw: any[] = Array.isArray(fb.session_summary?.common_issues)
              ? fb.session_summary.common_issues
              : [];
            const mappedIssues: PoseFeedbackIssue[] =
              summaryIssuesRaw.length > 0
                ? summaryIssuesRaw.map(mapIssue)
                : Array.from(
                    new Map(
                      mappedLogs.flatMap((r) => r.issues).map((iss) => [iss.issueCode, iss]),
                    ).values(),
                  );
            const finalReps = Number(data.rep_count ?? fb.rep_count ?? mappedLogs.length);
            const finalValid = Number(
              fb.valid_rep_count ?? mappedLogs.filter((r) => r.isRepValid).length
            );
            const finalScore = Math.round(Number(data.score ?? fb.score ?? 0));

            setServerUploadSession({
              sessionId,
              status: 'completed',
              repCount: finalReps,
              validRepCount: finalValid,
              score: finalScore,
              repLogs: mappedLogs,
              issues: mappedIssues,
            });
          } else if (data.status === 'failed') {
            stopServerPolling();
            const errMsg = data.error_message || 'AI Server không thể xử lý video này.';
            setServerUploadSession({
              sessionId,
              status: 'failed',
              repCount: 0,
              validRepCount: 0,
              score: 0,
              repLogs: [],
              issues: [],
              errorMessage: errMsg,
            });
            setUploadResult({ error: errMsg });
          }
        } catch {
          // Non-fatal transient polling error; retry on next tick
        }
      };

      serverPollTimeoutRef.current = setTimeout(() => {
        pollOnce();
        serverPollRef.current = setInterval(pollOnce, 1500);
      }, 700);
    },
    [stopServerPolling]
  );

  // Upload video for analysis (Single Source of Truth: server worker when online; local MediaPipe fallback offline)
  const handleVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    stopServerPolling();
    clearUploadedVideo();
    if (isRunning) {
      stop();
    }
    reset();
    setRepLogs([]);
    setSaveSuccess(false);
    setIsUploadAnalyzing(true);
    setUploadResult(null);
    setServerUploadSession(null);
    setIsGuideOpen(false);

    let sessionId = generateUUID();
    let isServerUploaded = false;

    // 1. Upload to backend for deterministic, single-engine server-side analysis
    const exerciseId = poseExerciseIds[poseExercise];
    if (exerciseId) {
      try {
        const formData = new FormData();
        formData.append('video', file);
        formData.append('exercise_id', exerciseId);

        const result = await apiRequest<{ data: { session_id: string; status: string } }>(
          '/pose-check/upload',
          {
            method: 'POST',
            body: formData,
            useIdempotency: true,
          }
        );
        if (result?.data?.session_id) {
          sessionId = result.data.session_id;
          isServerUploaded = true;
          const objectUrl = URL.createObjectURL(file);
          uploadedVideoUrlRef.current = objectUrl;
          setUploadedVideoUrl(objectUrl);
          setServerUploadSession({
            sessionId,
            status: 'processing',
            repCount: 0,
            validRepCount: 0,
            score: 0,
            repLogs: [],
            issues: [],
          });
          pollServerUploadSession(sessionId);
        }
      } catch (err) {
        console.warn('[AiCoachPage] Server upload offline (falling back to local MediaPipe):', err);
      }
    }

    if (isServerUploaded) {
      setIsUploadAnalyzing(false);
      if (uploadInputRef.current) uploadInputRef.current.value = '';
      return;
    }

    // 2. Offline fallback: run local MediaPipe AI directly in the viewport when server upload is unavailable
    try {
      activeSessionSourceRef.current = 'upload_local';
      await start(file);
    } catch (err: any) {
      console.error('[AiCoachPage] Local video analysis failed:', err);
      setUploadResult({ error: err?.message || 'Không thể xử lý file video.' });
    } finally {
      setIsUploadAnalyzing(false);
      if (uploadInputRef.current) uploadInputRef.current.value = '';
    }
  };




  const isServerProcessing = !isRunning && serverUploadSession?.status === 'processing';
  const isUsingServerResult =
    !isRunning && serverUploadSession?.status === 'completed';
  const displayedRepCount = isUsingServerResult ? serverUploadSession.repCount : metrics.repCount;
  const displayedValidRepCount = isUsingServerResult
    ? serverUploadSession.validRepCount
    : metrics.validRepCount;
  const displayedScore = isUsingServerResult ? serverUploadSession.score : metrics.score;
  const displayedRepLogs = isUsingServerResult ? serverUploadSession.repLogs : repLogs;
  const displayedIssues = isUsingServerResult ? serverUploadSession.issues : metrics.issues;

  // ─── Render ───────────────────────────────────────────────────────────────

  return (
    <main className="flex-1 flex flex-col min-w-0 bg-slate-50 min-h-screen">
      <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-6xl mx-auto w-full">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200">
          <div>
            <h1 className="text-3xl sm:text-4xl font-black text-slate-900 tracking-tight flex items-center gap-3">
              <Video className="w-7 h-7 sm:w-8 sm:h-8 text-[#FF5722]" />
              <span>AI Pose Check &amp; Huấn luyện</span>
            </h1>
          </div>
        </div>

        {/* Tab Selector */}
        <div className="flex gap-1.5 bg-slate-200/70 p-1 rounded-lg w-fit">
          <button
            id="tab-pose"
            onClick={() => setActiveTab('pose')}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer ${
              activeTab === 'pose'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Video className="w-3.5 h-3.5" />
            <span>AI Pose Check (Webcam)</span>
          </button>
          <button
            id="tab-workout"
            onClick={() => setActiveTab('workout')}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer ${
              activeTab === 'workout'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Dumbbell className="w-3.5 h-3.5" />
            <span>AI Workout Planner</span>
          </button>
        </div>

        {/* ── Tab 1: AI Pose Check Studio ─────────────────────────────────── */}
        {activeTab === 'pose' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Camera / Skeleton Viewport (8 cols) */}
            <div className="lg:col-span-8 bg-slate-950 rounded-xl overflow-hidden border border-slate-800 relative flex flex-col min-h-[460px]">
              {/* HUD Top Bar */}
              <div className="p-3.5 flex items-center justify-between z-10 bg-slate-900/90 border-b border-slate-800">
                <div className="flex items-center gap-2">
                  <span
                    className={`w-2.5 h-2.5 rounded-full ${
                      isRunning
                        ? 'bg-red-500 animate-pulse'
                        : isModelLoading
                        ? 'bg-amber-400 animate-pulse'
                        : 'bg-emerald-500'
                    }`}
                  />
                  <span className="text-white text-xs font-bold tracking-wide">
                    {isRunning
                      ? 'Đang phân tích realtime'
                      : isModelLoading
                      ? 'Đang tải mô hình AI...'
                      : 'MediaPipe BlazePose Sẵn sàng'}
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  {isRunning && (
                    <div className="flex items-center gap-1.5 text-xs text-slate-400">
                      <Activity className="w-3 h-3 text-emerald-400" />
                      <span className="text-emerald-400 font-bold tabular-nums">
                        {metrics.fps} FPS
                      </span>
                    </div>
                  )}
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-400">
                    <span>Quy tắc:</span>
                    <span className="text-slate-200 font-bold uppercase px-2 py-0.5 rounded bg-slate-800">
                      {poseExercise}_v2
                    </span>
                  </div>
                  {isRunning && !isLocalPoseExercise(poseExercise) && wsStatus !== 'connected' && (
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded ${
                        wsStatus === 'error'
                          ? 'bg-rose-900/70 text-rose-300 border border-rose-700'
                          : 'bg-amber-900/70 text-amber-300 border border-amber-700'
                      }`}
                    >
                      {wsStatus === 'error' ? <WifiOff className="w-3 h-3" /> : <Wifi className="w-3 h-3" />}
                      {wsStatus === 'error' ? 'Mất kết nối Pose Server' : 'Đang kết nối AI...'}
                    </span>
                  )}
                </div>
              </div>

              {/* Video + Canvas Overlay */}
              <div className="relative flex-1 flex items-center justify-center bg-slate-950 min-h-[360px]">
                {/* Hidden video element for webcam stream */}
                <video
                  ref={videoRef}
                  className="absolute inset-0 w-full h-full object-cover"
                  style={{ transform: 'scaleX(-1)', display: isRunning ? 'block' : 'none' }}
                  playsInline
                  muted
                />

                {/* Canvas for skeleton overlay */}
                <canvas
                  ref={canvasRef}
                  width={640}
                  height={480}
                  className="absolute inset-0 w-full h-full object-cover"
                  style={{ display: isRunning ? 'block' : 'none' }}
                />

                {/* Placeholder or uploaded video player when live camera is off */}
                {!isRunning && uploadedVideoUrl && (
                  <div className="relative w-full h-full flex items-center justify-center bg-black">
                    <video
                      ref={uploadedVideoRef}
                      src={uploadedVideoUrl}
                      controls
                      playsInline
                      className="w-full h-full max-h-[460px] object-contain"
                    />
                    {isServerProcessing && (
                      <div className="absolute top-3 right-3 bg-slate-900/85 backdrop-blur-sm text-white text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-700 flex items-center gap-2 pointer-events-none">
                        <span className="w-3.5 h-3.5 border-2 border-[#FF5722] border-t-transparent rounded-full animate-spin" />
                        <span>Đang phân tích video...</span>
                      </div>
                    )}
                  </div>
                )}

                {!isRunning && !uploadedVideoUrl && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-white/80 p-8">
                    {/* Viewfinder corners */}
                    <div className="absolute top-6 left-6 w-8 h-8 border-t-2 border-l-2 border-orange-500/50" />
                    <div className="absolute top-6 right-6 w-8 h-8 border-t-2 border-r-2 border-orange-500/50" />
                    <div className="absolute bottom-6 left-6 w-8 h-8 border-b-2 border-l-2 border-orange-500/50" />
                    <div className="absolute bottom-6 right-6 w-8 h-8 border-b-2 border-r-2 border-orange-500/50" />

                    {isModelLoading ? (
                      <div className="flex flex-col items-center gap-3">
                        <div className="w-12 h-12 border-2 border-[#FF5722] border-t-transparent rounded-full animate-spin" />
                        <p className="text-sm font-semibold text-slate-300">
                          Đang tải mô hình MediaPipe...
                        </p>
                      </div>
                    ) : poseError && (poseError.toLowerCase().includes('permission') || poseError.toLowerCase().includes('notallowed') || poseError.toLowerCase().includes('từ chối') || poseError.toLowerCase().includes('quyền')) ? (
                      <div className="bg-slate-900/90 border border-amber-500/50 rounded-2xl p-6 text-center max-w-md mx-4 space-y-3.5 backdrop-blur-md shadow-2xl">
                        <div className="w-12 h-12 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 mx-auto">
                          <CameraOff className="w-6 h-6" />
                        </div>
                        <div>
                          <h4 className="text-sm font-extrabold text-white">
                            Quyền truy cập Camera bị từ chối
                          </h4>
                          <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
                            MediaPipe AI cần quyền truy cập webcam để phân tích 33 điểm khớp và đếm rep theo thời gian thực. Hình ảnh chỉ được xử lý cục bộ trên trình duyệt.
                          </p>
                        </div>
                        <div className="p-3 bg-slate-800/80 rounded-xl text-[11px] text-slate-300 text-left border border-slate-700/80 space-y-1">
                          <p className="font-bold text-amber-300">Cách cấp quyền lại:</p>
                          <ol className="list-decimal list-inside space-y-0.5 text-slate-400">
                            <li>Nhấp vào biểu tượng Ổ khóa / Camera ở thanh địa chỉ URL.</li>
                            <li>Bật quyền &ldquo;Camera&rdquo; sang trạng thái Cho phép (Allow).</li>
                            <li>Tải lại trang hoặc bấm &ldquo;Thử lại&rdquo; bên dưới.</li>
                          </ol>
                        </div>
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => uploadInputRef.current?.click()}
                            className="flex-1 py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer border border-slate-600"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>Tải video lên</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleToggleSession}
                            className="py-2 px-4 rounded-xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Thử lại</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-4 text-center">
                        <div className="w-20 h-20 rounded-full bg-slate-900/80 border-2 border-[#FF5722] flex items-center justify-center shadow-lg shadow-orange-500/20">
                          <Camera className="w-9 h-9 text-[#FF5722]" />
                        </div>
                        <div>
                          <p className="font-bold text-slate-200 text-base">
                            Camera chưa được bật
                          </p>
                          <p className="text-slate-500 text-xs mt-1">
                            Nhấn &quot;Bắt đầu phân tích&quot; để mở camera và chạy AI
                          </p>
                        </div>
                        {poseError && (
                          <div className="bg-rose-900/70 border border-rose-700 rounded-xl p-3 text-xs text-rose-200 max-w-xs space-y-2">
                            <div className="flex items-center gap-1.5 font-bold text-rose-300">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                              <span>Lỗi kết nối camera</span>
                            </div>
                            <p className="text-[11px] leading-tight text-rose-300/80">{poseError}</p>
                            <button
                              type="button"
                              onClick={() => uploadInputRef.current?.click()}
                              className="w-full py-1 rounded bg-rose-950 hover:bg-rose-900 text-white text-[11px] font-semibold border border-rose-700"
                            >
                              Tải video lên thay thế
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Realtime score overlay (when running) */}
                {isRunning && (
                  <div className="absolute top-3 left-3 flex gap-2">
                    <div className="bg-slate-900/80 backdrop-blur-sm rounded-lg px-3 py-2 border border-slate-700">
                      <div className="text-[10px] text-slate-400 font-semibold uppercase tracking-wide">
                        {selectedExerciseMeta.isHold ? 'Thời gian giữ' : 'Chu kỳ'}
                      </div>
                      <div className="text-2xl font-black text-white tabular-nums leading-none">
                        {selectedExerciseMeta.isHold ? `${Math.floor(metrics.holdSeconds)}s` : metrics.repCount}
                      </div>
                    </div>
                    <div className="bg-slate-900/80 backdrop-blur-sm rounded-lg px-3 py-2 border border-slate-700">
                      <div className="text-[10px] text-slate-400 font-semibold uppercase tracking-wide">
                        {selectedExerciseMeta.isHold ? 'Giữ chuẩn' : 'Hợp lệ'}
                      </div>
                      <div className="text-2xl font-black text-emerald-400 tabular-nums leading-none">
                        {selectedExerciseMeta.isHold ? `${Math.floor(metrics.goodHoldSeconds)}s` : metrics.validRepCount}
                      </div>
                    </div>
                    <div className="bg-slate-900/80 backdrop-blur-sm rounded-lg px-3 py-2 border border-slate-700">
                      <div className="text-[10px] text-slate-400 font-semibold uppercase tracking-wide">
                        Điểm Form
                      </div>
                      <div
                        className={`text-2xl font-black tabular-nums leading-none ${scoreColour(metrics.score)}`}
                      >
                        {metrics.score}%
                      </div>
                    </div>
                  </div>
                )}

                {/* Status indicator (In rep / Last rep badge) */}
                {isRunning && (
                  <div className="absolute top-3 right-3 flex flex-col items-end gap-1.5">
                    {metrics.isInRep && (
                      <div className="bg-[#FF5722]/90 text-white text-xs font-bold px-2.5 py-1 rounded shadow animate-pulse">
                        ● ĐANG THỰC HIỆN
                      </div>
                    )}
                    {metrics.lastRepStatus && (
                      <div
                        className={`text-xs font-black px-2.5 py-1 rounded-md shadow-lg flex items-center gap-1.5 transition-all ${
                          metrics.lastRepStatus === 'GOOD_REP'
                            ? 'bg-emerald-600 text-white border border-emerald-400'
                            : metrics.lastRepStatus === 'BAD_FORM'
                            ? 'bg-amber-600 text-white border border-amber-400'
                            : 'bg-rose-600 text-white border border-rose-400'
                        }`}
                      >
                        {metrics.lastRepStatus === 'GOOD_REP' && '✓ GOOD REP'}
                        {metrics.lastRepStatus === 'BAD_FORM' && '⚠ BAD FORM'}
                        {metrics.lastRepStatus === 'NO_REP' && '✕ NO REP'}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Bottom Control Dock */}
              <div className="p-3.5 bg-slate-900/90 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <button
                    id="btn-start-stop"
                    onClick={handleToggleSession}
                    disabled={isModelLoading || isSaving}
                    className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-bold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                      isRunning
                        ? 'bg-rose-600 hover:bg-rose-700 text-white'
                        : 'bg-[#FF5722] hover:bg-[#E64A19] text-white'
                    }`}
                  >
                    {isRunning ? (
                      <>
                        <Square className="w-4 h-4 fill-current" />
                        <span>
                          {isSaving ? 'Đang lưu...' : 'Kết thúc & Lưu kết quả'}
                        </span>
                      </>
                    ) : (
                      <>
                        <Play className="w-4 h-4 fill-current" />
                        <span>
                          {isModelLoading ? 'Đang tải...' : 'Bắt đầu phân tích'}
                        </span>
                      </>
                    )}
                  </button>

                  {saveSuccess && (
                    <span className="text-xs text-emerald-400 font-semibold flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Đã lưu!
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <label className="bg-slate-800 hover:bg-slate-700 text-slate-300 px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 border border-slate-700 transition-colors cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>
                      {isUploadAnalyzing ? 'Đang phân tích...' : 'Tải video phân tích'}
                    </span>
                    <input
                      ref={uploadInputRef}
                      type="file"
                      accept="video/mp4,video/mov,video/quicktime"
                      className="hidden"
                      onChange={handleVideoUpload}
                      disabled={isUploadAnalyzing}
                    />
                  </label>
                </div>
              </div>

              {/* Upload error notification only */}
              {uploadResult?.error && (
                <div className="px-4 py-2.5 text-xs font-semibold border-t bg-rose-900/30 text-rose-300 border-rose-800">
                  <span>⚠ Lỗi upload: {uploadResult.error}</span>
                </div>
              )}
            </div>

            {/* Right Panel: Metrics + Feedback (4 cols) */}
            <div className="lg:col-span-4 space-y-4">
              {/* Exercise selector */}
              <div className="bg-white p-4 rounded-xl border border-slate-200">
                <label className="text-xs font-bold text-slate-700 uppercase tracking-wide block mb-2">
                  Chọn bài tập kiểm tra form
                </label>
                <select
                  id="exercise-select"
                  value={poseExercise}
                  onChange={handleExerciseChange}
                  disabled={isRunning}
                  className="w-full bg-slate-50 px-3 py-2 rounded-lg border border-slate-200 text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#FF5722] disabled:opacity-50"
                >
                  {POSE_EXERCISES.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.label}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-400 mt-1.5">
                  {selectedExerciseMeta.cameraHint}
                </p>
              </div>

              {/* Exercise Guide Card */}
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setIsGuideOpen((v) => !v)}
                  className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-slate-50/80 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <BookOpen className="w-4 h-4 text-[#FF5722] shrink-0" />
                    <span className="text-xs font-bold text-slate-700 uppercase tracking-wide truncate">
                      Hướng dẫn bài tập
                    </span>
                  </div>
                  {isGuideOpen ? (
                    <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                </button>

                {isGuideOpen && (
                  <div className="px-4 pb-4 pt-1 border-t border-slate-100 space-y-3">
                    {selectedGuideMedia && !guideMediaError && (
                      <div className="rounded-lg bg-slate-50 border border-slate-100 p-2 flex items-center justify-center overflow-hidden">
                        <img
                          src={selectedGuideMedia}
                          alt={selectedExerciseDetail?.name || selectedExerciseMeta.label}
                          onError={() => setGuideMediaError(true)}
                          className="max-h-44 w-auto object-contain rounded"
                        />
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <div className="text-xs font-bold text-slate-900">
                        {selectedExerciseMeta.label}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {selectedMuscleLabel && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-orange-50 text-orange-700 border border-orange-200 text-[10px] font-semibold">
                            Nhóm cơ: {selectedMuscleLabel}
                          </span>
                        )}
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-semibold">
                          Dụng cụ: {selectedExerciseMeta.defaultEquipment}
                        </span>
                        {selectedExerciseDetail?.difficulty && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-semibold capitalize">
                            Độ khó: {selectedExerciseDetail.difficulty}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="rounded-lg bg-amber-50/70 border border-amber-200/70 px-2.5 py-2 text-[11px] text-amber-900 leading-snug">
                      <span className="font-bold">Góc quay chuẩn:</span> {selectedExerciseMeta.cameraHint}
                    </div>

                    {selectedGuideSteps.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-bold text-slate-600 uppercase tracking-wide">
                          Kỹ thuật thực hiện
                        </div>
                        <ol className="space-y-1 text-[11px] text-slate-600 list-decimal list-inside leading-relaxed">
                          {selectedGuideSteps.map((step, idx) => (
                            <li key={idx}>{step}</li>
                          ))}
                        </ol>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Score + Rep Metrics */}
              <div className="bg-white p-4 rounded-xl border border-slate-200">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                    Thống kê phiên tập
                  </h3>
                  {isServerProcessing && (
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                      Đang phân tích...
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200 text-center">
                    <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide block">
                      {selectedExerciseMeta.isHold ? 'Thời gian giữ' : 'Chu kỳ'}
                    </span>
                    <div className="text-2xl font-black text-slate-900 mt-0.5 tabular-nums">
                      {isServerProcessing
                        ? '—'
                        : selectedExerciseMeta.isHold && !isUsingServerResult
                        ? `${Math.floor(metrics.holdSeconds)}s`
                        : displayedRepCount}
                    </div>
                  </div>
                  <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200 text-center">
                    <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide block">
                      {selectedExerciseMeta.isHold ? 'Giữ chuẩn' : 'Hợp Lệ'}
                    </span>
                    <div className="text-2xl font-black text-emerald-600 mt-0.5 tabular-nums">
                      {isServerProcessing
                        ? '—'
                        : selectedExerciseMeta.isHold && !isUsingServerResult
                        ? `${Math.floor(metrics.goodHoldSeconds)}s`
                        : displayedValidRepCount}
                    </div>
                  </div>
                  <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200 text-center">
                    <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide block">
                      Điểm Form
                    </span>
                    <div
                      className={`text-2xl font-black mt-0.5 tabular-nums ${
                        isServerProcessing ? 'text-slate-400' : scoreColour(displayedScore)
                      }`}
                    >
                      {isServerProcessing ? '—' : `${displayedScore}%`}
                    </div>
                  </div>
                </div>

                {/* Score bar */}
                <div className="mt-3">
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        isServerProcessing ? 'bg-slate-200' : scoreBgColour(displayedScore)
                      }`}
                      style={{ width: isServerProcessing ? '0%' : `${displayedScore}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Realtime Feedback Issues */}
              <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
                <span className="text-xs font-bold uppercase tracking-wide text-slate-700 block">
                  Phân tích động học trực tiếp
                </span>

                {isServerProcessing ? (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 flex items-center gap-2.5 text-xs text-amber-900">
                    <RefreshCw className="w-4 h-4 text-amber-600 shrink-0 animate-spin" />
                    <span className="font-medium">Đang phân tích video để đưa ra đánh giá chính xác...</span>
                  </div>
                ) : displayedIssues.length === 0 ? (
                  <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center gap-2.5 text-xs text-emerald-900">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span className="font-medium">
                      {isRunning || isUsingServerResult
                        ? 'Tư thế tốt! Tiếp tục duy trì.'
                        : 'Bắt đầu phiên tập để xem phân tích.'}
                    </span>
                  </div>
                ) : (
                  displayedIssues.map((issue, i) => (
                    <div
                      key={i}
                      className={`p-3 rounded-lg text-xs font-medium flex items-start gap-2.5 border ${
                        issue.severity === 'high'
                          ? 'bg-rose-50 text-rose-950 border-rose-200'
                          : 'bg-amber-50 text-amber-950 border-amber-200'
                      }`}
                    >
                      <AlertCircle
                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                          issue.severity === 'high' ? 'text-rose-600' : 'text-amber-600'
                        }`}
                      />
                      <span className="leading-snug">{issue.message}</span>
                    </div>
                  ))
                )}
              </div>

              {/* Rep History Log */}
              {displayedRepLogs.length > 0 && (
                <div className="bg-white p-4 rounded-xl border border-slate-200">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                      Lịch sử reps ({displayedRepLogs.length})
                    </h3>
                    <div className="flex items-center gap-2 text-[10px] font-semibold text-slate-500">
                      <span className="text-emerald-600">
                        {displayedRepLogs.filter((r) => r.status === 'GOOD_REP').length} Good
                      </span>
                      <span>•</span>
                      <span className="text-amber-600">
                        {displayedRepLogs.filter((r) => r.status === 'BAD_FORM').length} Bad Form
                      </span>
                      <span>•</span>
                      <span className="text-rose-600">
                        {displayedRepLogs.filter((r) => r.status === 'NO_REP').length} No Rep
                      </span>
                    </div>
                  </div>
                  <div className="space-y-2 max-h-56 overflow-y-auto">
                    {displayedRepLogs.map((rep) => (
                      <div
                        key={rep.repNumber}
                        onClick={() => {
                          if (
                            uploadedVideoUrl &&
                            uploadedVideoRef.current &&
                            typeof rep.timestampSec === 'number'
                          ) {
                            uploadedVideoRef.current.currentTime = Math.max(0, rep.timestampSec);
                            uploadedVideoRef.current.play().catch(() => {});
                          }
                        }}
                        className={`p-2 rounded-lg bg-slate-50 border border-slate-100 space-y-1 text-xs ${
                          uploadedVideoUrl && typeof rep.timestampSec === 'number'
                            ? 'cursor-pointer hover:border-orange-300 transition-colors'
                            : ''
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-800">
                              Rep #{rep.repNumber}
                            </span>
                            <span
                              className={`text-[10px] font-black px-1.5 py-0.5 rounded uppercase tracking-wider ${
                                rep.status === 'GOOD_REP'
                                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                  : rep.status === 'BAD_FORM'
                                  ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                  : 'bg-rose-100 text-rose-800 border border-rose-300'
                              }`}
                            >
                              {rep.status === 'GOOD_REP' && 'GOOD REP'}
                              {rep.status === 'BAD_FORM' && 'BAD FORM'}
                              {rep.status === 'NO_REP' && 'NO REP'}
                            </span>
                          </div>
                          <span
                            className={`font-black tabular-nums ${scoreColour(rep.score)}`}
                          >
                            {rep.score}%
                          </span>
                        </div>
                        {rep.issues.length > 0 && (
                          <div className="text-[11px] text-slate-600 pl-1 border-l-2 border-slate-300">
                            {rep.issues.map((iss, idx) => (
                              <div key={idx} className="leading-tight text-slate-700">
                                • {iss.message}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── Tab 2: AI Workout Planner ────────────────────────────────────── */}
        {activeTab === 'workout' && <AiWorkoutPlannerWizard />}
      </div>
    </main>
  );
}
