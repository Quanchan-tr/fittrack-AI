/**
 * usePoseDetection.ts
 *
 * Custom hook for real-time pose detection using @mediapipe/tasks-vision.
 * All biomechanical rules, thresholds, and angle math are imported from
 * `@/lib/poseRuleEngine` (which reads `frontend/src/data/pose_rules.json`,
 * mirrored from `pose-worker/app/rules/pose_rules.json`).
 */

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  PoseLandmarker,
  PoseLandmarkerResult,
} from '@mediapipe/tasks-vision';
import {
  LM,
  checkVisibility,
  createEmaAngles,
  createInitialMetrics,
  createRepState,
  detectCameraView,
  isLocalPoseExercise,
  processPlankFrame,
  processPushupFrame,
  processSquatFrame,
  type CameraView,
  type EmaAngles,
  type ExerciseType,
  type IssueSeverity,
  type NormalisedLandmark,
  type PoseFeedbackIssue,
  type PoseIssueEvidence,
  type PoseMetrics,
  type RepEngineState,
  type RepStatus,
  type VisibilityWarning,
} from '@/lib/poseRuleEngine';

export type {
  CameraView,
  ExerciseType,
  IssueSeverity,
  NormalisedLandmark,
  PoseFeedbackIssue,
  PoseIssueEvidence,
  PoseMetrics,
  RepStatus,
  VisibilityWarning,
};

interface UsePoseDetectionOptions {
  exercise: ExerciseType;
  onRepCompleted?: (
    repNum: number,
    score: number,
    issues: PoseFeedbackIssue[],
    status?: RepStatus,
    isRepValid?: boolean,
    timestampSec?: number,
  ) => void;
  onVideoEnded?: (finalState: RepEngineState) => void;
}

const WASM_BUNDLE_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.0.1/wasm';
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const DEFAULT_POSE_WS_URL = (process.env.NEXT_PUBLIC_POSE_WS_URL || 'wss://myfittrack.io.vn').replace(/\/$/, '');
const WS_LANDMARK_SEND_INTERVAL_MS = 100;

export type WsStreamStatus = 'idle' | 'connecting' | 'connected' | 'error';

// ---------------------------------------------------------------------------
// Skeleton Drawing
// ---------------------------------------------------------------------------

const POSE_CONNECTIONS: [number, number][] = [
  [LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER],
  [LM.LEFT_SHOULDER, LM.LEFT_ELBOW],
  [LM.LEFT_ELBOW, LM.LEFT_WRIST],
  [LM.RIGHT_SHOULDER, LM.RIGHT_ELBOW],
  [LM.RIGHT_ELBOW, LM.RIGHT_WRIST],
  [LM.LEFT_SHOULDER, LM.LEFT_HIP],
  [LM.RIGHT_SHOULDER, LM.RIGHT_HIP],
  [LM.LEFT_HIP, LM.RIGHT_HIP],
  [LM.LEFT_HIP, LM.LEFT_KNEE],
  [LM.LEFT_KNEE, LM.LEFT_ANKLE],
  [LM.RIGHT_HIP, LM.RIGHT_KNEE],
  [LM.RIGHT_KNEE, LM.RIGHT_ANKLE],
];

function drawSkeleton(
  ctx: CanvasRenderingContext2D,
  lms: NormalisedLandmark[],
  canvasWidth: number,
  canvasHeight: number,
  score: number,
  isFrameValid: boolean,
  isMirrored: boolean = false,
) {
  const alpha = isFrameValid ? 1.0 : 0.3;
  const colour = isFrameValid
    ? score >= 80 ? '#22c55e' : score >= 60 ? '#f59e0b' : '#ef4444'
    : '#94a3b8';

  ctx.globalAlpha = alpha;
  ctx.strokeStyle = colour;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';

  const getX = (lm: NormalisedLandmark) => isMirrored ? (1 - lm.x) * canvasWidth : lm.x * canvasWidth;
  const getY = (lm: NormalisedLandmark) => lm.y * canvasHeight;

  for (const [a, b] of POSE_CONNECTIONS) {
    const la = lms[a];
    const lb = lms[b];
    if (!la || !lb) continue;
    if ((la.visibility ?? 1) < 0.35 || (lb.visibility ?? 1) < 0.35) continue;
    ctx.beginPath();
    ctx.moveTo(getX(la), getY(la));
    ctx.lineTo(getX(lb), getY(lb));
    ctx.stroke();
  }

  for (let i = 0; i < lms.length; i++) {
    const lm = lms[i];
    if (!lm || (lm.visibility ?? 1) < 0.35) continue;
    const isKeyJoint = Object.values(LM).includes(i as typeof LM[keyof typeof LM]);
    const radius = isKeyJoint ? 5 : 3;
    ctx.fillStyle = isKeyJoint ? colour : 'rgba(255,255,255,0.5)';
    ctx.beginPath();
    ctx.arc(getX(lm), getY(lm), radius, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.globalAlpha = 1.0;
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function usePoseDetection({ exercise, onRepCompleted, onVideoEnded }: UsePoseDetectionOptions) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const landmarkerRef = useRef<PoseLandmarker | null>(null);
  const animFrameRef = useRef<number>(0);
  const streamRef = useRef<MediaStream | null>(null);
  const videoUrlRef = useRef<string | null>(null);
  const isVideoFileRef = useRef<boolean>(false);
  const repStateRef = useRef<RepEngineState>(createRepState());
  const emaRef = useRef<EmaAngles>(createEmaAngles());
  const lastFrameTimeRef = useRef<number>(0);
  const lastVideoTimestampRef = useRef<number>(0);
  const videoTsOffsetRef = useRef<number>(0);
  const lastVideoWsTimeRef = useRef<number>(-1);
  const sessionStartTimeRef = useRef<number>(0);
  const fpsRef = useRef<number>(0);
  const wsRef = useRef<WebSocket | null>(null);
  const lastWsSendRef = useRef<number>(0);

  const [isModelLoading, setIsModelLoading] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [wsStatus, setWsStatus] = useState<WsStreamStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<PoseMetrics>(createInitialMetrics());

  const closeWebSocket = useCallback(() => {
    const ws = wsRef.current;
    wsRef.current = null;
    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close();
        }
      } catch {
        // Ignore close errors during teardown
      }
    }
    setWsStatus('idle');
  }, []);

  const openWebSocket = useCallback(
    (targetExercise: ExerciseType) => {
      closeWebSocket();
      setWsStatus('connecting');
      const ws = new WebSocket(`${DEFAULT_POSE_WS_URL}/ws/pose-stream/${targetExercise}`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (wsRef.current === ws) setWsStatus('connected');
      };

      ws.onerror = () => {
        if (wsRef.current === ws) setWsStatus('error');
      };

      ws.onclose = () => {
        if (wsRef.current === ws) {
          setWsStatus((prev) => (prev === 'idle' ? 'idle' : 'error'));
        }
      };

      ws.onmessage = (event) => {
        if (wsRef.current !== ws) return;
        try {
          const data = JSON.parse(event.data);
          const s = repStateRef.current;
          s.repCount = typeof data.rep_count === 'number' ? data.rep_count : s.repCount;
          s.goodRepCount = typeof data.good_rep_count === 'number' ? data.good_rep_count : s.goodRepCount;
          if (typeof data.score === 'number') {
            s.score = Math.round(data.score);
          }
          if (typeof data.hold_sec === 'number') {
            s.holdSeconds = data.hold_sec;
          }
          if (typeof data.good_hold_sec === 'number') {
            s.goodHoldSeconds = data.good_hold_sec;
          }
          s.isInRep = data.state === 'ACTIVE' || data.state === 'DESCENDING' || data.state === 'ASCENDING' || data.state === 'BOTTOM' || data.state === 'HOLD';

          const repEvent = data.rep_event;
          if (repEvent && typeof repEvent.rep_number === 'number') {
            const mappedIssues: PoseFeedbackIssue[] = Array.isArray(repEvent.issues)
              ? repEvent.issues.map((iss: any) => ({
                  issueCode: String(iss.issue_code ?? iss.issueCode ?? 'FORM_ISSUE'),
                  severity: (iss.severity === 'high' || iss.severity === 'medium' || iss.severity === 'low' ? iss.severity : 'medium') as IssueSeverity,
                  message: String(iss.message ?? ''),
                  detail: iss.detail ?? undefined,
                  evidence: iss.evidence ?? undefined,
                }))
              : [];
            const status = (repEvent.status ?? 'GOOD_REP') as RepStatus;
            const isRepValid = repEvent.is_rep_valid !== false;
            const repScore = typeof repEvent.score === 'number' ? Math.round(repEvent.score) : s.score;
            const tsSec = typeof repEvent.timestamp_sec === 'number' ? repEvent.timestamp_sec : undefined;

            s.lastRepStatus = status;
            s.currentRepScore = repScore;
            if (isRepValid) s.validRepCount += 1;
            s.issues = mappedIssues;

            onRepCompleted?.(repEvent.rep_number, repScore, mappedIssues, status, isRepValid, tsSec);
          } else if (data.status === 'BAD_FORM' && typeof data.feedback === 'string' && data.feedback) {
            s.lastRepStatus = 'BAD_FORM';
            s.issues = [
              {
                issueCode: 'POSE_FORM_WARNING',
                severity: 'medium',
                message: data.feedback,
              },
            ];
          } else if (data.status === 'GOOD_REP') {
            s.lastRepStatus = 'GOOD_REP';
            s.issues = [];
          }

          setMetrics((prev) => ({
            ...prev,
            repCount: s.repCount,
            validRepCount: s.validRepCount,
            goodRepCount: s.goodRepCount,
            lastRepStatus: s.lastRepStatus,
            score: s.score,
            isInRep: s.isInRep,
            currentRepScore: s.currentRepScore,
            issues: s.issues,
            holdSeconds: s.holdSeconds,
            goodHoldSeconds: s.goodHoldSeconds,
          }));
        } catch {
          // Ignore malformed WS message
        }
      };
    },
    [closeWebSocket, onRepCompleted],
  );

  const loadModel = useCallback(async () => {
    if (landmarkerRef.current) return;
    setIsModelLoading(true);
    setError(null);
    try {
      const { PoseLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision');
      const vision = await FilesetResolver.forVisionTasks(WASM_BUNDLE_URL);
      try {
        landmarkerRef.current = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' },
          runningMode: 'VIDEO',
          numPoses: 1,
          minPoseDetectionConfidence: 0.5,
          minPosePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      } catch (gpuErr) {
        console.warn('[usePoseDetection] GPU delegate not supported, falling back to CPU:', gpuErr);
        landmarkerRef.current = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: MODEL_URL, delegate: 'CPU' },
          runningMode: 'VIDEO',
          numPoses: 1,
          minPoseDetectionConfidence: 0.5,
          minPosePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      }
    } catch (err) {
      console.warn('[usePoseDetection] Failed to load MediaPipe PoseLandmarker:', err);
      setError('Không thể tải mô hình MediaPipe Pose. Vui lòng thử lại hoặc kiểm tra kết nối mạng.');
    } finally {
      setIsModelLoading(false);
    }
  }, []);

  const processFrame = useCallback(
    (timestamp: number) => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      const landmarker = landmarkerRef.current;

      if (!video || !canvas || !landmarker || video.readyState < 2) {
        if (!video?.ended) {
          animFrameRef.current = requestAnimationFrame(processFrame);
        }
        return;
      }

      if (video.ended) {
        setIsRunning(false);
        cancelAnimationFrame(animFrameRef.current);
        return;
      }

      if (video.videoWidth > 0 && canvas.width !== video.videoWidth) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
      }

      const dt = timestamp - lastFrameTimeRef.current;
      if (dt > 0) fpsRef.current = Math.round(1000 / dt);
      lastFrameTimeRef.current = timestamp;

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        animFrameRef.current = requestAnimationFrame(processFrame);
        return;
      }

      ctx.save();
      if (isVideoFileRef.current) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      } else {
        ctx.scale(-1, 1);
        ctx.translate(-canvas.width, 0);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      }
      ctx.restore();

      // MediaPipe VIDEO mode requires strictly monotonically increasing timestamps across landmarker calls
      // throughout the entire lifetime of the PoseLandmarker instance (never reset to 0 between runs).
      const videoTimeSec = isVideoFileRef.current ? (video.currentTime || 0) : 0;
      const videoTimeMs = Math.round(videoTimeSec * 1000);
      const desiredMpTs = isVideoFileRef.current ? videoTsOffsetRef.current + videoTimeMs : Math.round(timestamp);
      const safeTimestamp = Math.max(desiredMpTs, lastVideoTimestampRef.current + 1);
      lastVideoTimestampRef.current = safeTimestamp;

      let result: PoseLandmarkerResult;
      try {
        result = landmarker.detectForVideo(video, safeTimestamp);
      } catch (detectErr) {
        console.warn('[usePoseDetection] detectForVideo skipped frame:', detectErr);
        animFrameRef.current = requestAnimationFrame(processFrame);
        return;
      }

      const lms = (result.landmarks?.[0] ?? null) as NormalisedLandmark[] | null;
      const worldLms = (result.worldLandmarks?.[0] ?? null) as NormalisedLandmark[] | null;
      const cameraView = detectCameraView(lms);

      const visWarning = checkVisibility(lms, exercise);
      const isFrameValid = visWarning === null;

      if (lms) {
        drawSkeleton(
          ctx,
          lms,
          canvas.width,
          canvas.height,
          repStateRef.current.score,
          isFrameValid,
          !isVideoFileRef.current
        );
      }

      if (!isFrameValid || !lms) {
        setMetrics((prev) => ({
          ...prev,
          fps: fpsRef.current,
          landmarks: lms,
          cameraView,
          isFrameValid: false,
          visibilityWarning: visWarning,
        }));
        animFrameRef.current = requestAnimationFrame(processFrame);
        return;
      }

      const nowMs = performance.now();
      if (sessionStartTimeRef.current === 0) {
        sessionStartTimeRef.current = nowMs;
      }
      const evalNowMs = isVideoFileRef.current ? videoTimeMs : nowMs;
      const timestampSec = isVideoFileRef.current
        ? Number(videoTimeSec.toFixed(2))
        : Number(((nowMs - sessionStartTimeRef.current) / 1000).toFixed(2));

      const onRep = (s: RepEngineState, status: RepStatus, isRepValid: boolean) => {
        onRepCompleted?.(s.repCount, s.currentRepScore, s.issues, status, isRepValid, timestampSec);
      };

      let engineResult: { state: RepEngineState; ema: EmaAngles };

      if (isLocalPoseExercise(exercise)) {
        switch (exercise) {
          case 'squat':
            engineResult = processSquatFrame(lms, worldLms, cameraView, repStateRef.current, emaRef.current, evalNowMs, onRep);
            break;
          case 'pushup':
            engineResult = processPushupFrame(lms, worldLms, repStateRef.current, emaRef.current, evalNowMs, onRep);
            break;
          case 'plank':
            engineResult = processPlankFrame(lms, repStateRef.current, emaRef.current, evalNowMs, onRep);
            break;
          default:
            engineResult = { state: repStateRef.current, ema: emaRef.current };
        }
      } else {
        engineResult = { state: repStateRef.current, ema: emaRef.current };
        const ws = wsRef.current;
        const shouldSendWs = isVideoFileRef.current
          ? lastVideoWsTimeRef.current < 0 || videoTimeSec - lastVideoWsTimeRef.current >= WS_LANDMARK_SEND_INTERVAL_MS / 1000
          : nowMs - lastWsSendRef.current >= WS_LANDMARK_SEND_INTERVAL_MS;
        if (ws && ws.readyState === WebSocket.OPEN && shouldSendWs) {
          lastWsSendRef.current = nowMs;
          if (isVideoFileRef.current) {
            lastVideoWsTimeRef.current = videoTimeSec;
          }
          const lmPayload: Record<string, Record<string, number>> = {};
          for (let i = 0; i < lms.length; i++) {
            const p = lms[i];
            if (!p) continue;
            const entry: Record<string, number> = {
              x: p.x,
              y: p.y,
              z: p.z,
              visibility: p.visibility ?? 1,
            };
            const wp = worldLms?.[i];
            if (wp) {
              entry.world_x = wp.x;
              entry.world_y = wp.y;
              entry.world_z = wp.z;
            }
            lmPayload[String(i)] = entry;
          }
          ws.send(JSON.stringify({ landmarks: lmPayload, timestamp_sec: timestampSec }));
        }
      }

      repStateRef.current = engineResult.state;
      emaRef.current = engineResult.ema;

      const ns = repStateRef.current;
      setMetrics({
        repCount: ns.repCount,
        validRepCount: ns.validRepCount,
        goodRepCount: ns.goodRepCount,
        lastRepStatus: ns.lastRepStatus,
        score: ns.score,
        isInRep: ns.isInRep,
        currentRepScore: ns.currentRepScore,
        cameraView,
        issues: ns.issues,
        landmarks: lms,
        fps: fpsRef.current,
        isFrameValid: true,
        visibilityWarning: null,
        holdSeconds: ns.holdSeconds,
        goodHoldSeconds: ns.goodHoldSeconds,
      });

      animFrameRef.current = requestAnimationFrame(processFrame);
    },
    [exercise, onRepCompleted],
  );

  const stop = useCallback(() => {
    cancelAnimationFrame(animFrameRef.current);
    closeWebSocket();
    setIsRunning(false);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.srcObject = null;
      if (videoUrlRef.current) {
        URL.revokeObjectURL(videoUrlRef.current);
        videoUrlRef.current = null;
        videoRef.current.src = '';
      }
    }
    return repStateRef.current;
  }, [closeWebSocket]);

  const start = useCallback(async (videoFile?: File) => {
    setError(null);
    cancelAnimationFrame(animFrameRef.current);
    if (!landmarkerRef.current) await loadModel();
    if (!landmarkerRef.current) return;

    try {
      if (videoFile) {
        isVideoFileRef.current = true;
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
        }
        if (videoRef.current) {
          if (videoUrlRef.current) {
            URL.revokeObjectURL(videoUrlRef.current);
          }
          const url = URL.createObjectURL(videoFile);
          videoUrlRef.current = url;
          videoRef.current.srcObject = null;
          videoRef.current.src = url;
          videoRef.current.muted = true;
          videoRef.current.playsInline = true;
          videoRef.current.onended = () => {
            stop();
            onVideoEnded?.(repStateRef.current);
          };
          await videoRef.current.play();
        }
      } else {
        isVideoFileRef.current = false;
        if (videoUrlRef.current) {
          URL.revokeObjectURL(videoUrlRef.current);
          videoUrlRef.current = null;
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: 640, height: 480, facingMode: 'user' },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.onended = null;
          videoRef.current.src = '';
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
      }
    } catch {
      setError(videoFile ? 'Không thể phát video đã tải lên.' : 'Khong the truy cap webcam. Vui long cap quyen camera.');
      return;
    }

    repStateRef.current = createRepState();
    emaRef.current = createEmaAngles();
    sessionStartTimeRef.current = performance.now();
    // Advance MediaPipe offset strictly beyond all previous runs while keeping rule timeline at 0ms.
    videoTsOffsetRef.current = lastVideoTimestampRef.current + 1000;
    lastVideoWsTimeRef.current = -1;
    lastWsSendRef.current = 0;
    setMetrics(createInitialMetrics());

    if (!isLocalPoseExercise(exercise)) {
      openWebSocket(exercise);
    } else {
      closeWebSocket();
    }

    setIsRunning(true);
    animFrameRef.current = requestAnimationFrame(processFrame);
  }, [closeWebSocket, exercise, loadModel, onVideoEnded, openWebSocket, processFrame, stop]);

  const reset = useCallback(() => {
    repStateRef.current = createRepState();
    emaRef.current = createEmaAngles();
    sessionStartTimeRef.current = performance.now();
    videoTsOffsetRef.current = lastVideoTimestampRef.current + 1000;
    lastVideoWsTimeRef.current = -1;
    setMetrics(createInitialMetrics());
  }, []);

  useEffect(() => {
    return () => {
      cancelAnimationFrame(animFrameRef.current);
      closeWebSocket();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      if (videoUrlRef.current) {
        URL.revokeObjectURL(videoUrlRef.current);
      }
    };
  }, [closeWebSocket]);

  return { videoRef, canvasRef, isModelLoading, isRunning, wsStatus, error, metrics, start, stop, reset };
}
