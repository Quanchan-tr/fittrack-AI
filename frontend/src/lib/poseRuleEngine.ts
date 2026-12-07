import poseRulesJson from '../data/pose_rules.json' with { type: 'json' };

export type ExerciseType =
  | 'squat'
  | 'pushup'
  | 'plank'
  | 'lunge'
  | 'glute_bridge'
  | 'jumping_jack'
  | 'mountain_climber'
  | 'wall_sit'
  | 'bicep_curl'
  | 'shoulder_press'
  | 'deadlift'
  | 'situp'
  | 'lateral_raise';

export interface PoseExerciseMeta {
  id: ExerciseType;
  label: string;
  engine: 'local' | 'ws';
  isHold?: boolean;
  cameraHint: string;
  defaultMuscle: string;
  defaultEquipment: string;
  defaultSteps: string[];
}

export const POSE_EXERCISES: PoseExerciseMeta[] = [
  {
    id: 'squat',
    label: 'Squat cơ bản',
    engine: 'local',
    cameraHint: 'Đứng thẳng trước camera • Toàn thân trong khung hình',
    defaultMuscle: 'Cơ đùi trước & Cơ mông',
    defaultEquipment: 'Trọng lượng cơ thể',
    defaultSteps: [
      'Đứng hai chân rộng bằng vai, mũi chân hơi xoay nhẹ ra ngoài.',
      'Giữ lưng thẳng, đẩy hông ra sau và hạ người xuống cho đến khi đùi song song sàn.',
      'Đẩy gót chân đứng thẳng lên về vị trí ban đầu.',
    ],
  },
  {
    id: 'pushup',
    label: 'Hít đất (Push-up)',
    engine: 'local',
    cameraHint: 'Nghiêng người • Camera nhìn từ bên cạnh để tốt nhất',
    defaultMuscle: 'Cơ ngực, vai & tay sau',
    defaultEquipment: 'Trọng lượng cơ thể',
    defaultSteps: [
      'Chống hai tay rộng hơn vai, giữ đầu, lưng và gót chân thành một đường thẳng.',
      'Gập khuỷu tay hạ ngực xuống gần sàn, giữ khuỷu khép khoảng 45°.',
      'Đẩy tay nâng thân người trở lại vị trí ban đầu.',
    ],
  },
  {
    id: 'plank',
    label: 'Plank tĩnh',
    engine: 'local',
    isHold: true,
    cameraHint: 'Nằm nghiêng • Camera nhìn từ bên hông',
    defaultMuscle: 'Cơ bụng & Core',
    defaultEquipment: 'Trọng lượng cơ thể',
    defaultSteps: [
      'Chống cẳng tay vuông góc dưới vai, mũi chân chống xuống sàn.',
      'Siết chặt cơ bụng và mông để giữ lưng thẳng, tránh võng thắt lưng.',
      'Giữ tư thế ổn định và hít thở đều.',
    ],
  },
  {
    id: 'lunge',
    label: 'Chùng chân (Lunge)',
    engine: 'ws',
    cameraHint: 'Quay nghiêng 45°–90° • Thấy rõ thân trên và hai chân',
    defaultMuscle: 'Cơ đùi & Cơ mông',
    defaultEquipment: 'Trọng lượng cơ thể',
    defaultSteps: [
      'Đứng thẳng, bước một chân lên trước với khoảng cách thoải mái.',
      'Hạ thẳng thân người cho đến khi cả hai gối gập khoảng 90°, gối trước không vượt quá mũi chân.',
      'Đạp chân trước đứng dậy trở về tư thế ban đầu.',
    ],
  },
  {
    id: 'glute_bridge',
    label: 'Nâng hông (Glute Bridge)',
    engine: 'ws',
    cameraHint: 'Nằm ngửa ngang camera • Thấy rõ vai, hông và gối',
    defaultMuscle: 'Cơ mông & Cơ đùi sau',
    defaultEquipment: 'Trọng lượng cơ thể',
    defaultSteps: [
      'Nằm ngửa trên thảm, gập gối và đặt hai bàn chân phẳng trên sàn.',
      'Siết chặt cơ mông và cơ bụng, nhấc hông lên tạo đường thẳng từ vai đến gối.',
      'Giữ 1 nhịp ở đỉnh rồi từ từ hạ hông xuống vị trí ban đầu.',
    ],
  },
  {
    id: 'jumping_jack',
    label: 'Bật nhảy (Jumping Jack)',
    engine: 'ws',
    cameraHint: 'Đứng đối diện camera • Lùi xa thấy cả tay giơ cao và chân',
    defaultMuscle: 'Toàn thân & Tim mạch',
    defaultEquipment: 'Trọng lượng cơ thể',
    defaultSteps: [
      'Đứng thẳng, hai chân khép và hai tay xuôi theo thân.',
      'Bật nhảy tách rộng hai chân đồng thời vung hai tay lên cao qua đầu.',
      'Bật nhảy thu chân và hạ tay về tư thế ban đầu theo nhịp đều.',
    ],
  },
  {
    id: 'mountain_climber',
    label: 'Leo núi (Mountain Climber)',
    engine: 'ws',
    cameraHint: 'Quay ngang camera ở tư thế plank cao • Thấy toàn thân',
    defaultMuscle: 'Cơ bụng, Vai & Tim mạch',
    defaultEquipment: 'Trọng lượng cơ thể',
    defaultSteps: [
      'Vào tư thế plank cao, hai tay chống thẳng ngay dưới vai.',
      'Co nhanh một đầu gối về phía ngực trong khi giữ lưng và hông ổn định.',
      'Đổi chân liên tục theo nhịp kiểm soát.',
    ],
  },
  {
    id: 'wall_sit',
    label: 'Ngồi tường (Wall Sit)',
    engine: 'ws',
    isHold: true,
    cameraHint: 'Quay ngang khi dựa lưng vào tường • Thấy rõ hông, gối và cổ chân',
    defaultMuscle: 'Cơ đùi trước',
    defaultEquipment: 'Trọng lượng cơ thể',
    defaultSteps: [
      'Đứng tựa lưng phẳng vào tường, hai chân bước lên trước rộng bằng vai.',
      'Trượt lưng xuống tường cho đến khi đùi song song sàn và gối gập 90°.',
      'Giữ lưng áp sát tường và duy trì tư thế.',
    ],
  },
  {
    id: 'bicep_curl',
    label: 'Cuốn tạ tay (Bicep Curl)',
    engine: 'ws',
    cameraHint: 'Đứng hơi nghiêng hoặc chính diện • Thấy rõ vai, khuỷu và cổ tay',
    defaultMuscle: 'Cơ tay trước (Biceps)',
    defaultEquipment: 'Tạ đơn / Tạ đòn',
    defaultSteps: [
      'Đứng thẳng, hai tay cầm tạ buông xuôi, khuỷu tay khép sát thân người.',
      'Cuốn tạ lên về phía vai bằng cơ tay trước, giữ cố định phần khuỷu tay.',
      'Hạ tạ xuống chậm có kiểm soát về vị trí ban đầu.',
    ],
  },
  {
    id: 'shoulder_press',
    label: 'Đẩy vai (Shoulder Press)',
    engine: 'ws',
    cameraHint: 'Đứng đối diện camera • Chừa khoảng trống phía trên đầu',
    defaultMuscle: 'Cơ vai & Tay sau',
    defaultEquipment: 'Tạ đơn / Tạ đòn',
    defaultSteps: [
      'Giữ tạ ngang tầm vai, lưng thẳng và siết nhẹ cơ bụng.',
      'Đẩy tạ thẳng lên cao qua đầu nhưng không khóa cứng khớp khuỷu.',
      'Hạ tạ có kiểm soát trở về ngang vai.',
    ],
  },
  {
    id: 'deadlift',
    label: 'Deadlift',
    engine: 'ws',
    cameraHint: 'Đứng ngang 90° • Thấy rõ lưng, hông và gối',
    defaultMuscle: 'Cơ đùi sau, Mông & Lưng dưới',
    defaultEquipment: 'Tạ đòn / Tạ đơn',
    defaultSteps: [
      'Đứng rộng bằng hông, giữ lưng thẳng tự nhiên và đẩy hông ra sau để gập người.',
      'Nắm thanh tạ sát ống chân, siết chặt cơ lưng và cơ cốt lõi.',
      'Đạp sàn đẩy hông về trước để đứng thẳng lên, sau đó hạ tạ theo quỹ đạo ngược lại.',
    ],
  },
  {
    id: 'situp',
    label: 'Gập bụng (Sit-up)',
    engine: 'ws',
    cameraHint: 'Nằm nghiêng so với camera • Thấy đầu, vai, hông và gối',
    defaultMuscle: 'Cơ bụng',
    defaultEquipment: 'Trọng lượng cơ thể',
    defaultSteps: [
      'Nằm ngửa trên thảm, gập gối và đặt hai bàn chân trên sàn.',
      'Đặt nhẹ tay sau đầu hoặc trước ngực, gập thân trên lên bằng cơ bụng.',
      'Từ từ hạ lưng xuống có kiểm soát về vị trí ban đầu.',
    ],
  },
  {
    id: 'lateral_raise',
    label: 'Dang vai (Lateral Raise)',
    engine: 'ws',
    cameraHint: 'Đứng đối diện camera • Thấy đủ sải tay sang hai bên',
    defaultMuscle: 'Cơ vai giữa',
    defaultEquipment: 'Tạ đơn',
    defaultSteps: [
      'Đứng thẳng, hai tay cầm tạ đặt hai bên hông, khuỷu tay hơi gập nhẹ.',
      'Nâng hai tay sang ngang lên tới tầm vai, tránh nhún cầu vai.',
      'Hạ tạ xuống chậm có kiểm soát.',
    ],
  },
];

export function isLocalPoseExercise(exercise: ExerciseType): boolean {
  return exercise === 'squat' || exercise === 'pushup' || exercise === 'plank';
}
export type IssueSeverity = 'low' | 'medium' | 'high';
export type RepStatus = 'GOOD_REP' | 'BAD_FORM' | 'NO_REP';
export type CameraView = 'FRONT_VIEW' | 'SIDE_VIEW' | 'DIAGONAL_VIEW' | 'UNKNOWN';
export type RepState = 'READY' | 'DESCENDING' | 'BOTTOM' | 'ASCENDING' | 'TOP';

export interface PoseIssueEvidence {
  measured: number;
  threshold: number;
  unit: string;
  comparator: string;
}

export interface PoseFeedbackIssue {
  issueCode: string;
  severity: IssueSeverity;
  message: string;
  detail?: string;
  evidence?: PoseIssueEvidence;
}

export interface VisibilityWarning {
  code: 'INCOMPLETE_BODY_VISIBLE' | 'POSE_NOT_DETECTED';
  message: string;
}

export interface NormalisedLandmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface PoseMetrics {
  repCount: number;
  validRepCount: number;
  goodRepCount: number;
  lastRepStatus: RepStatus | null;
  score: number;
  isInRep: boolean;
  currentRepScore: number;
  cameraView: CameraView;
  issues: PoseFeedbackIssue[];
  landmarks: NormalisedLandmark[] | null;
  fps: number;
  isFrameValid: boolean;
  visibilityWarning: VisibilityWarning | null;
  holdSeconds: number;
  goodHoldSeconds: number;
}

export interface EmaAngles {
  kneeAngle: number;
  elbowAngle: number;
  bodyAlignment: number;
  leanAngle: number;
}

export interface RepEngineState {
  state: RepState;
  repCount: number;
  validRepCount: number;
  goodRepCount: number;
  lastRepStatus: RepStatus | null;
  score: number;
  currentRepScore: number;
  isInRep: boolean;
  issues: PoseFeedbackIssue[];
  minKneeAngle: number;
  maxLeanAngle: number;
  minElbowAngle: number;
  maxElbowFlare: number;
  minBodyAlignment: number;
  maxBodyAlignment: number;
  minValgusRatio: number;
  standingHipY: number;
  badBodyFrames: number;
  totalBodyFrames: number;
  repStartTime: number;
  lastRepTime: number;
  holdSeconds: number;
  goodHoldSeconds: number;
  lastHoldEvalMs: number;
}

export interface PoseRuleMeta {
  name_vi: string;
  description_vi: string;
  severity: IssueSeverity;
  unit: string;
  comparator: string;
  threshold: number;
}

export const POSE_RULES = poseRulesJson;

export function getPoseRuleMeta(issueCode: string): PoseRuleMeta | null {
  const issues = poseRulesJson.issues as Record<string, PoseRuleMeta>;
  return issues[issueCode] ?? null;
}

const COMMON_T = poseRulesJson.thresholds.common;
const SQUAT_T = poseRulesJson.thresholds.squat;
const PUSHUP_T = poseRulesJson.thresholds.pushup;
const PLANK_T = poseRulesJson.thresholds.plank;

export const VISIBILITY_THRESHOLD = COMMON_T.visibility_threshold;
export const EMA_ALPHA = COMMON_T.ema_alpha;
export const MIN_REP_DURATION_MS = COMMON_T.min_rep_duration_ms;
export const REP_COOLDOWN_MS = COMMON_T.rep_cooldown_ms;

export const LM = {
  NOSE: 0,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
} as const;

function buildEvidence(
  issueCode: string,
  measured: number,
  threshold?: number,
  unit?: string,
  comparator?: string,
): PoseIssueEvidence {
  const meta = getPoseRuleMeta(issueCode);
  return {
    measured: Number(measured.toFixed(2)),
    threshold: Number((threshold ?? meta?.threshold ?? 0).toFixed(2)),
    unit: unit ?? meta?.unit ?? '',
    comparator: comparator ?? meta?.comparator ?? '>',
  };
}

export function createInitialMetrics(): PoseMetrics {
  return {
    repCount: 0,
    validRepCount: 0,
    goodRepCount: 0,
    lastRepStatus: null,
    score: 100,
    isInRep: false,
    currentRepScore: 100,
    cameraView: 'UNKNOWN',
    issues: [],
    landmarks: null,
    fps: 0,
    isFrameValid: false,
    visibilityWarning: null,
    holdSeconds: 0,
    goodHoldSeconds: 0,
  };
}

export function createEmaAngles(): EmaAngles {
  return { kneeAngle: 170, elbowAngle: 170, bodyAlignment: 180, leanAngle: 0 };
}

export function createRepState(): RepEngineState {
  return {
    state: 'READY',
    repCount: 0,
    validRepCount: 0,
    goodRepCount: 0,
    lastRepStatus: null,
    score: 100,
    currentRepScore: 100,
    isInRep: false,
    issues: [],
    minKneeAngle: 180,
    maxLeanAngle: 0,
    minElbowAngle: 180,
    maxElbowFlare: 0,
    minBodyAlignment: 180,
    maxBodyAlignment: 180,
    minValgusRatio: 1.0,
    standingHipY: 0.5,
    badBodyFrames: 0,
    totalBodyFrames: 0,
    repStartTime: 0,
    lastRepTime: 0,
    holdSeconds: 0,
    goodHoldSeconds: 0,
    lastHoldEvalMs: 0,
  };
}

export function isVisible(lms: NormalisedLandmark[], idx: number): boolean {
  const lm = lms[idx];
  return !!lm && (lm.visibility ?? 1) >= VISIBILITY_THRESHOLD;
}

export function checkVisibility(
  lms: NormalisedLandmark[] | null | undefined,
  exercise: ExerciseType,
): VisibilityWarning | null {
  if (!lms || lms.length === 0) {
    return {
      code: 'POSE_NOT_DETECTED',
      message: 'Không phát hiện được tư thế. Hãy đứng vào khung hình.',
    };
  }

  if (exercise === 'squat') {
    const leftSide = isVisible(lms, LM.LEFT_HIP) && isVisible(lms, LM.LEFT_KNEE) && isVisible(lms, LM.LEFT_ANKLE);
    const rightSide = isVisible(lms, LM.RIGHT_HIP) && isVisible(lms, LM.RIGHT_KNEE) && isVisible(lms, LM.RIGHT_ANKLE);
    if (!leftSide && !rightSide) {
      return {
        code: 'INCOMPLETE_BODY_VISIBLE',
        message: 'Camera cần thấy rõ hông, đầu gối và cổ chân (ít nhất một bên). Hãy lùi xa hơn.',
      };
    }
  } else if (exercise === 'pushup') {
    const leftArm = isVisible(lms, LM.LEFT_SHOULDER) && isVisible(lms, LM.LEFT_ELBOW) && isVisible(lms, LM.LEFT_WRIST);
    const rightArm = isVisible(lms, LM.RIGHT_SHOULDER) && isVisible(lms, LM.RIGHT_ELBOW) && isVisible(lms, LM.RIGHT_WRIST);
    if (!leftArm && !rightArm) {
      return {
        code: 'INCOMPLETE_BODY_VISIBLE',
        message: 'Camera cần thấy rõ vai, khuỷu tay và cổ tay (ít nhất một bên). Điều chỉnh góc camera.',
      };
    }
    const hasHip = isVisible(lms, LM.LEFT_HIP) || isVisible(lms, LM.RIGHT_HIP);
    if (!hasHip) {
      return {
        code: 'INCOMPLETE_BODY_VISIBLE',
        message: 'Camera cần thấy được hông để kiểm tra tư thế cơ thể.',
      };
    }
  } else if (exercise === 'plank') {
    const leftSide = isVisible(lms, LM.LEFT_SHOULDER) && isVisible(lms, LM.LEFT_HIP) && isVisible(lms, LM.LEFT_ANKLE);
    const rightSide = isVisible(lms, LM.RIGHT_SHOULDER) && isVisible(lms, LM.RIGHT_HIP) && isVisible(lms, LM.RIGHT_ANKLE);
    if (!leftSide && !rightSide) {
      return {
        code: 'INCOMPLETE_BODY_VISIBLE',
        message: 'Camera cần thấy toàn bộ cơ thể (vai, hông, mắt cá ít nhất một bên).',
      };
    }
  }

  return null;
}

function angle2D(a: NormalisedLandmark, b: NormalisedLandmark, c: NormalisedLandmark): number {
  const ba = { x: a.x - b.x, y: a.y - b.y };
  const bc = { x: c.x - b.x, y: c.y - b.y };
  const dot = ba.x * bc.x + ba.y * bc.y;
  const magBa = Math.sqrt(ba.x ** 2 + ba.y ** 2) + 1e-7;
  const magBc = Math.sqrt(bc.x ** 2 + bc.y ** 2) + 1e-7;
  const cosAngle = Math.max(-1, Math.min(1, dot / (magBa * magBc)));
  return (Math.acos(cosAngle) * 180) / Math.PI;
}

function angle3D(
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number },
  c: { x: number; y: number; z: number },
): number {
  const ba = { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
  const bc = { x: c.x - b.x, y: c.y - b.y, z: c.z - b.z };
  const dot = ba.x * bc.x + ba.y * bc.y + ba.z * bc.z;
  const magBa = Math.sqrt(ba.x ** 2 + ba.y ** 2 + ba.z ** 2) + 1e-7;
  const magBc = Math.sqrt(bc.x ** 2 + bc.y ** 2 + bc.z ** 2) + 1e-7;
  if (magBa < 1e-7 || magBc < 1e-7) return 180.0;
  const cosAngle = Math.max(-1, Math.min(1, dot / (magBa * magBc)));
  return (Math.acos(cosAngle) * 180) / Math.PI;
}

function verticalAngle3D(
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number },
): number {
  const vec = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const norm = Math.sqrt(vec.x ** 2 + vec.y ** 2 + vec.z ** 2) + 1e-7;
  const cosAngle = Math.max(-1, Math.min(1, -vec.y / norm));
  return (Math.acos(cosAngle) * 180) / Math.PI;
}

function midpoint(a: NormalisedLandmark, b: NormalisedLandmark): NormalisedLandmark {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
}

function signedBodyAlignment(
  shoulder: NormalisedLandmark,
  hip: NormalisedLandmark,
  ankle: NormalisedLandmark,
  use3D = false,
): number {
  const angle = use3D ? angle3D(shoulder, hip, ankle) : angle2D(shoulder, hip, ankle);
  const dx = ankle.x - shoulder.x;
  const t = Math.abs(dx) > 1e-5 ? Math.max(0, Math.min(1, (hip.x - shoulder.x) / dx)) : 0.5;
  const lineY = shoulder.y + t * (ankle.y - shoulder.y);
  return hip.y < lineY ? 360 - angle : angle;
}

export function detectCameraView(lms: NormalisedLandmark[] | null | undefined): CameraView {
  if (!lms || lms.length === 0) return 'UNKNOWN';
  const lSh = lms[LM.LEFT_SHOULDER];
  const rSh = lms[LM.RIGHT_SHOULDER];
  const lHip = lms[LM.LEFT_HIP];
  const rHip = lms[LM.RIGHT_HIP];

  const hasLSh = !!lSh && (lSh.visibility ?? 1) >= VISIBILITY_THRESHOLD;
  const hasRSh = !!rSh && (rSh.visibility ?? 1) >= VISIBILITY_THRESHOLD;
  const hasLHip = !!lHip && (lHip.visibility ?? 1) >= VISIBILITY_THRESHOLD;
  const hasRHip = !!rHip && (rHip.visibility ?? 1) >= VISIBILITY_THRESHOLD;

  if (hasLSh !== hasRSh || hasLHip !== hasRHip) return 'SIDE_VIEW';
  if (!hasLSh || !hasRSh || !hasLHip || !hasRHip) return 'UNKNOWN';

  const shoulderDistX = Math.abs(lSh.x - rSh.x);
  const midSh = { x: (lSh.x + rSh.x) / 2, y: (lSh.y + rSh.y) / 2 };
  const midHip = { x: (lHip.x + rHip.x) / 2, y: (lHip.y + rHip.y) / 2 };
  const torsoLen = Math.sqrt((midSh.x - midHip.x) ** 2 + (midSh.y - midHip.y) ** 2);

  if (torsoLen < 1e-5) return 'FRONT_VIEW';
  const ratio = shoulderDistX / torsoLen;
  if (ratio < 0.22) return 'SIDE_VIEW';
  if (ratio > 0.42) return 'FRONT_VIEW';
  return 'DIAGONAL_VIEW';
}

export function processSquatFrame(
  lms: NormalisedLandmark[],
  worldLms: NormalisedLandmark[] | null | undefined,
  cameraView: CameraView,
  state: RepEngineState,
  prevEma: EmaAngles,
  nowMs: number,
  onRep: (s: RepEngineState, status: RepStatus, isRepValid: boolean) => void,
): { state: RepEngineState; ema: EmaAngles } {
  const s = { ...state };
  const lSide = isVisible(lms, LM.LEFT_HIP) && isVisible(lms, LM.LEFT_KNEE) && isVisible(lms, LM.LEFT_ANKLE);
  const rSide = isVisible(lms, LM.RIGHT_HIP) && isVisible(lms, LM.RIGHT_KNEE) && isVisible(lms, LM.RIGHT_ANKLE);
  const src = worldLms && worldLms.length >= 33 ? worldLms : lms;

  let rawKnee: number;
  let rawLean = 0;

  if (lSide && !rSide) {
    rawKnee = angle3D(src[LM.LEFT_HIP], src[LM.LEFT_KNEE], src[LM.LEFT_ANKLE]);
    if (src[LM.LEFT_SHOULDER]) {
      rawLean = verticalAngle3D(src[LM.LEFT_HIP], src[LM.LEFT_SHOULDER]);
    }
  } else if (!lSide && rSide) {
    rawKnee = angle3D(src[LM.RIGHT_HIP], src[LM.RIGHT_KNEE], src[LM.RIGHT_ANKLE]);
    if (src[LM.RIGHT_SHOULDER]) {
      rawLean = verticalAngle3D(src[LM.RIGHT_HIP], src[LM.RIGHT_SHOULDER]);
    }
  } else {
    const lAngle = angle3D(src[LM.LEFT_HIP], src[LM.LEFT_KNEE], src[LM.LEFT_ANKLE]);
    const rAngle = angle3D(src[LM.RIGHT_HIP], src[LM.RIGHT_KNEE], src[LM.RIGHT_ANKLE]);
    rawKnee = (lAngle + rAngle) / 2.0;

    const midHip = midpoint(src[LM.LEFT_HIP], src[LM.RIGHT_HIP]);
    const midShoulder = midpoint(src[LM.LEFT_SHOULDER], src[LM.RIGHT_SHOULDER]);
    rawLean = verticalAngle3D(midHip, midShoulder);
  }

  let valgusRatio = 1.0;
  if (lms[LM.LEFT_KNEE] && lms[LM.RIGHT_KNEE]) {
    const kneeWidth = Math.abs(lms[LM.LEFT_KNEE].x - lms[LM.RIGHT_KNEE].x);
    const ankleWidth = lms[LM.LEFT_ANKLE] && lms[LM.RIGHT_ANKLE]
      ? Math.abs(lms[LM.LEFT_ANKLE].x - lms[LM.RIGHT_ANKLE].x) : 0;
    const hipWidth = lms[LM.LEFT_HIP] && lms[LM.RIGHT_HIP]
      ? Math.abs(lms[LM.LEFT_HIP].x - lms[LM.RIGHT_HIP].x) : 0;
    const refWidth = Math.max(ankleWidth, hipWidth, 1e-5);
    valgusRatio = kneeWidth / refWidth;
  }

  const currentHipY = ((lms[LM.LEFT_HIP]?.y ?? 0) + (lms[LM.RIGHT_HIP]?.y ?? 0)) / 2 || lms[LM.LEFT_HIP]?.y || 0.5;
  if (s.state === 'READY' || s.state === 'TOP') {
    s.standingHipY = currentHipY;
  }
  const hipDrop = Math.max(0, currentHipY - s.standingHipY);

  const newEma: EmaAngles = {
    ...prevEma,
    kneeAngle: EMA_ALPHA * rawKnee + (1 - EMA_ALPHA) * prevEma.kneeAngle,
    leanAngle: EMA_ALPHA * rawLean + (1 - EMA_ALPHA) * prevEma.leanAngle,
  };

  const ka = newEma.kneeAngle;
  const la = newEma.leanAngle;

  switch (s.state) {
    case 'READY':
    case 'TOP':
      if (ka < SQUAT_T.knee_enter_descent || (cameraView === 'FRONT_VIEW' && hipDrop > 0.08)) {
        s.state = 'DESCENDING';
        s.isInRep = true;
        s.repStartTime = nowMs;
        s.minKneeAngle = ka;
        s.maxLeanAngle = la;
        s.minValgusRatio = valgusRatio;
        s.currentRepScore = 100;
      }
      break;

    case 'DESCENDING':
      s.minKneeAngle = Math.min(s.minKneeAngle, ka);
      s.maxLeanAngle = Math.max(s.maxLeanAngle, la);
      s.minValgusRatio = Math.min(s.minValgusRatio, valgusRatio);

      const isBottom = ka <= SQUAT_T.knee_confirm_bottom || (cameraView === 'FRONT_VIEW' && ka <= SQUAT_T.knee_start_ascent && hipDrop >= 0.12);
      if (isBottom) {
        s.state = 'BOTTOM';
      } else if (ka > s.minKneeAngle + 12) {
        s.state = 'ASCENDING';
      }
      break;

    case 'BOTTOM':
      s.minKneeAngle = Math.min(s.minKneeAngle, ka);
      s.maxLeanAngle = Math.max(s.maxLeanAngle, la);
      s.minValgusRatio = Math.min(s.minValgusRatio, valgusRatio);
      if (ka > s.minKneeAngle + 10 || ka > SQUAT_T.knee_start_ascent) {
        s.state = 'ASCENDING';
      }
      break;

    case 'ASCENDING':
      s.maxLeanAngle = Math.max(s.maxLeanAngle, la);
      s.minValgusRatio = Math.min(s.minValgusRatio, valgusRatio);
      const isStanding = ka >= SQUAT_T.knee_rep_complete || (ka >= s.minKneeAngle + 35 && ka >= 140) || (cameraView === 'FRONT_VIEW' && hipDrop <= 0.04);
      const isReSquat = ka < s.minKneeAngle + 8 && nowMs - s.repStartTime > 800;

      if (isStanding || isReSquat) {
        const repDuration = nowMs - s.repStartTime;
        const cooldownOk = nowMs - s.lastRepTime >= REP_COOLDOWN_MS;

        if (repDuration >= MIN_REP_DURATION_MS && cooldownOk) {
          const issues: PoseFeedbackIssue[] = [];
          let repScore = 100;

          const isRomSufficient = s.minKneeAngle <= SQUAT_T.knee_half_squat;
          if (!isRomSufficient) {
            repScore -= 30;
            issues.push({
              issueCode: 'HALF_SQUAT',
              severity: 'high',
              message: `Hạ chưa đủ sâu (góc gối 3D: ${Math.round(s.minKneeAngle)}°). Cần hạ thấp hơn (<= ${SQUAT_T.knee_confirm_bottom}°).`,
              detail: `Đầu gối chỉ gập đến ${Math.round(s.minKneeAngle)}° — chưa đủ biên độ chuẩn. Hạ người cho đến khi nếp gấp hông ngang hoặc dưới đầu gối (<= ${SQUAT_T.knee_confirm_bottom}°).`,
              evidence: buildEvidence('HALF_SQUAT', s.minKneeAngle, SQUAT_T.knee_half_squat, '°', '>'),
            });
          } else if (s.minKneeAngle > SQUAT_T.knee_confirm_bottom) {
            repScore -= 15;
            issues.push({
              issueCode: 'INSUFFICIENT_DEPTH',
              severity: 'medium',
              message: `Chưa hạ đủ sâu (góc gối ${Math.round(s.minKneeAngle)}°). Cần đùi song song sàn (<= ${SQUAT_T.knee_confirm_bottom}°).`,
              detail: `Đầu gối đạt ${Math.round(s.minKneeAngle)}°. Hạ thêm một chút để đạt độ sâu tối ưu.`,
              evidence: buildEvidence('INSUFFICIENT_DEPTH', s.minKneeAngle, SQUAT_T.knee_confirm_bottom, '°', '>'),
            });
          }

          if (cameraView === 'SIDE_VIEW' || cameraView === 'DIAGONAL_VIEW') {
            if (s.maxLeanAngle > SQUAT_T.torso_lean_danger) {
              repScore -= 25;
              issues.push({
                issueCode: 'EXCESSIVE_FORWARD_LEAN',
                severity: 'high',
                message: `Lưng bị gập quá mức (${Math.round(s.maxLeanAngle)}°). Mở ngực và giữ cột sống thẳng!`,
                detail: 'Thân trên ngả về trước quá nhiều tạo áp lực nguy hiểm lên cột sống thắt lưng. Hãy mở ngực, siết cơ core và giữ thân trên thẳng hơn.',
                evidence: buildEvidence('EXCESSIVE_FORWARD_LEAN', s.maxLeanAngle, SQUAT_T.torso_lean_danger, '°', '>'),
              });
            } else if (s.maxLeanAngle > SQUAT_T.torso_lean_warning) {
              repScore -= 10;
              issues.push({
                issueCode: 'FORWARD_LEAN',
                severity: 'medium',
                message: `Thân trên hơi ngả về trước (${Math.round(s.maxLeanAngle)}°). Giữ ngực thẳng hơn.`,
                detail: 'Thân trên hơi đổ về trước. Siết cơ bụng để nâng ngực lên.',
                evidence: buildEvidence('FORWARD_LEAN', s.maxLeanAngle, SQUAT_T.torso_lean_warning, '°', '>'),
              });
            }
          }

          if (cameraView === 'FRONT_VIEW' || cameraView === 'DIAGONAL_VIEW') {
            if (s.minValgusRatio < SQUAT_T.knee_valgus_ratio) {
              const sev: IssueSeverity = s.minValgusRatio < SQUAT_T.knee_valgus_severe_ratio ? 'high' : 'medium';
              repScore -= sev === 'high' ? 25 : 15;
              issues.push({
                issueCode: 'KNEE_VALGUS',
                severity: sev,
                message: 'Đầu gối chụm vào trong (Knee Valgus). Đẩy gối ra ngoài theo hướng ngón chân!',
                detail: 'Đầu gối bị khép vào trong khi squat, tạo lực xoắn nguy hiểm lên dây chằng ACL. Hãy chủ động đẩy đầu gối hướng ra theo hướng các ngón chân.',
                evidence: buildEvidence('KNEE_VALGUS', s.minValgusRatio, SQUAT_T.knee_valgus_ratio, 'ratio', '<'),
              });
            }
          }

          repScore = Math.max(0, repScore);

          const hasHighSeverity = issues.some(
            (i) => i.severity === 'high' && i.issueCode !== 'HALF_SQUAT',
          );
          let repStatus: RepStatus = 'GOOD_REP';
          let isRepValid = true;

          if (!isRomSufficient) {
            repStatus = 'NO_REP';
            isRepValid = false;
          } else if (hasHighSeverity || repScore < 75) {
            repStatus = 'BAD_FORM';
            isRepValid = true;
          } else {
            repStatus = 'GOOD_REP';
            isRepValid = true;
          }

          s.repCount += 1;
          if (isRepValid) s.validRepCount += 1;
          if (repStatus === 'GOOD_REP') s.goodRepCount += 1;
          s.lastRepStatus = repStatus;
          s.currentRepScore = repScore;
          s.score = Math.round(
            (s.score * (s.repCount - 1) + s.currentRepScore) / s.repCount,
          );
          s.issues = issues;
          s.lastRepTime = nowMs;
          onRep(s, repStatus, isRepValid);
        }

        s.state = 'READY';
        s.isInRep = false;
        s.minKneeAngle = 180;
        s.maxLeanAngle = 0;
        s.minValgusRatio = 1.0;
        s.standingHipY = currentHipY;
      }
      break;
  }

  return { state: s, ema: newEma };
}

export function processPushupFrame(
  lms: NormalisedLandmark[],
  worldLms: NormalisedLandmark[] | null | undefined,
  state: RepEngineState,
  prevEma: EmaAngles,
  nowMs: number,
  onRep: (s: RepEngineState, status: RepStatus, isRepValid: boolean) => void,
): { state: RepEngineState; ema: EmaAngles } {
  const s = { ...state };
  const lArm = isVisible(lms, LM.LEFT_SHOULDER) && isVisible(lms, LM.LEFT_ELBOW) && isVisible(lms, LM.LEFT_WRIST);
  const rArm = isVisible(lms, LM.RIGHT_SHOULDER) && isVisible(lms, LM.RIGHT_ELBOW) && isVisible(lms, LM.RIGHT_WRIST);
  const src = worldLms && worldLms.length >= 33 ? worldLms : lms;

  let shoulder: NormalisedLandmark;
  let elbow: NormalisedLandmark;
  let wrist: NormalisedLandmark;
  let hip: NormalisedLandmark;
  let ankle: NormalisedLandmark;

  if (lArm && !rArm) {
    shoulder = src[LM.LEFT_SHOULDER];
    elbow = src[LM.LEFT_ELBOW];
    wrist = src[LM.LEFT_WRIST];
    hip = src[LM.LEFT_HIP] ?? src[LM.RIGHT_HIP];
    ankle = src[LM.LEFT_ANKLE] ?? src[LM.RIGHT_ANKLE];
  } else if (!lArm && rArm) {
    shoulder = src[LM.RIGHT_SHOULDER];
    elbow = src[LM.RIGHT_ELBOW];
    wrist = src[LM.RIGHT_WRIST];
    hip = src[LM.RIGHT_HIP] ?? src[LM.LEFT_HIP];
    ankle = src[LM.RIGHT_ANKLE] ?? src[LM.LEFT_ANKLE];
  } else {
    shoulder = midpoint(src[LM.LEFT_SHOULDER] ?? src[LM.RIGHT_SHOULDER], src[LM.RIGHT_SHOULDER] ?? src[LM.LEFT_SHOULDER]);
    elbow = midpoint(src[LM.LEFT_ELBOW] ?? src[LM.RIGHT_ELBOW], src[LM.RIGHT_ELBOW] ?? src[LM.LEFT_ELBOW]);
    wrist = midpoint(src[LM.LEFT_WRIST] ?? src[LM.RIGHT_WRIST], src[LM.RIGHT_WRIST] ?? src[LM.LEFT_WRIST]);
    hip = midpoint(src[LM.LEFT_HIP] ?? src[LM.RIGHT_HIP], src[LM.RIGHT_HIP] ?? src[LM.LEFT_HIP]);
    ankle = midpoint(src[LM.LEFT_ANKLE] ?? src[LM.RIGHT_ANKLE], src[LM.RIGHT_ANKLE] ?? src[LM.LEFT_ANKLE]);
  }

  const rawFlare = hip ? angle3D(elbow, shoulder, hip) : 45;
  const rawElbow = angle3D(shoulder, elbow, wrist);
  const rawBody = hip && ankle ? signedBodyAlignment(shoulder, hip, ankle, true) : 180;

  const newEma: EmaAngles = {
    ...prevEma,
    elbowAngle: EMA_ALPHA * rawElbow + (1 - EMA_ALPHA) * prevEma.elbowAngle,
    bodyAlignment: EMA_ALPHA * rawBody + (1 - EMA_ALPHA) * prevEma.bodyAlignment,
  };

  const ea = newEma.elbowAngle;
  const ba = newEma.bodyAlignment;

  switch (s.state) {
    case 'READY':
    case 'TOP':
      if (ea < PUSHUP_T.elbow_enter_descent) {
        s.state = 'DESCENDING';
        s.isInRep = true;
        s.repStartTime = nowMs;
        s.minElbowAngle = ea;
        s.maxElbowFlare = rawFlare;
        s.minBodyAlignment = ba;
        s.maxBodyAlignment = ba;
        s.currentRepScore = 100;
      }
      break;

    case 'DESCENDING':
      s.minElbowAngle = Math.min(s.minElbowAngle, ea);
      s.maxElbowFlare = Math.max(s.maxElbowFlare, rawFlare);
      s.minBodyAlignment = Math.min(s.minBodyAlignment, ba);
      s.maxBodyAlignment = Math.max(s.maxBodyAlignment, ba);
      if (ea <= PUSHUP_T.elbow_confirm_bottom) {
        s.state = 'BOTTOM';
      } else if (ea > s.minElbowAngle + 12 && s.minElbowAngle > PUSHUP_T.elbow_confirm_bottom) {
        s.state = 'ASCENDING';
      }
      break;

    case 'BOTTOM':
      s.minElbowAngle = Math.min(s.minElbowAngle, ea);
      s.maxElbowFlare = Math.max(s.maxElbowFlare, rawFlare);
      s.minBodyAlignment = Math.min(s.minBodyAlignment, ba);
      s.maxBodyAlignment = Math.max(s.maxBodyAlignment, ba);
      if (ea > s.minElbowAngle + 10 || ea > PUSHUP_T.elbow_start_ascent) {
        s.state = 'ASCENDING';
      }
      break;

    case 'ASCENDING':
      s.maxElbowFlare = Math.max(s.maxElbowFlare, rawFlare);
      s.minBodyAlignment = Math.min(s.minBodyAlignment, ba);
      s.maxBodyAlignment = Math.max(s.maxBodyAlignment, ba);
      const isExtended = ea >= PUSHUP_T.elbow_rep_complete || (ea >= s.minElbowAngle + 35 && ea >= 135);
      const isReDescent = ea < s.minElbowAngle + 8 && nowMs - s.repStartTime > 800;

      if (isExtended || isReDescent) {
        const repDuration = nowMs - s.repStartTime;
        const cooldownOk = nowMs - s.lastRepTime >= REP_COOLDOWN_MS;

        if (repDuration >= MIN_REP_DURATION_MS && cooldownOk) {
          const issues: PoseFeedbackIssue[] = [];
          let repScore = 100;

          const isRomSufficient = s.minElbowAngle <= PUSHUP_T.elbow_half_rep_min;
          if (!isRomSufficient) {
            repScore -= 35;
            issues.push({
              issueCode: 'HALF_REP',
              severity: 'high',
              message: `Hạ chưa đủ sâu (khuỷu tay ${Math.round(s.minElbowAngle)}°). Cần hạ thấp hơn (<= ${PUSHUP_T.elbow_confirm_bottom}°).`,
              detail: 'Bạn chưa hạ đủ biên độ tối thiểu để tính là 1 rep hợp lệ. Hãy hạ người cho đến khi khuỷu tay tạo góc ~90° hoặc ngực gần chạm sàn.',
              evidence: buildEvidence('HALF_REP', s.minElbowAngle, PUSHUP_T.elbow_half_rep_min, '°', '>'),
            });
          } else if (s.minElbowAngle > PUSHUP_T.elbow_confirm_bottom) {
            repScore -= 15;
            issues.push({
              issueCode: 'INSUFFICIENT_DEPTH',
              severity: 'medium',
              message: `Khuỷu tay đạt ${Math.round(s.minElbowAngle)}°. Cố gắng hạ sâu hơn (<= ${PUSHUP_T.elbow_confirm_bottom}°).`,
              detail: `Khuỷu tay chỉ đạt ${Math.round(s.minElbowAngle)}° thay vì 90–100° trở xuống. Hạ người sâu hơn để kích hoạt tối đa cơ ngực và cơ tay sau.`,
              evidence: buildEvidence('INSUFFICIENT_DEPTH', s.minElbowAngle, PUSHUP_T.elbow_confirm_bottom, '°', '>'),
            });
          }

          if (s.minBodyAlignment < PUSHUP_T.body_sag_threshold) {
            const sagSeverity: IssueSeverity = s.minBodyAlignment < PUSHUP_T.body_sag_severe ? 'high' : 'medium';
            repScore -= sagSeverity === 'high' ? 25 : 15;
            issues.push({
              issueCode: 'HIPS_SAGGING',
              severity: sagSeverity,
              message: `Lưng bị võng quá mức (${Math.round(s.minBodyAlignment)}°). Siết core và mông để giữ thẳng người!`,
              detail: 'Hông bị xệ xuống khiến cột sống thắt lưng bị uốn quá mức. Siết chặt cơ core (bụng + mông) để giữ cơ thể thẳng như một tấm ván.',
              evidence: buildEvidence('HIPS_SAGGING', s.minBodyAlignment, PUSHUP_T.body_sag_threshold, '°', '<'),
            });
          } else if (s.maxBodyAlignment > PUSHUP_T.body_pike_threshold) {
            repScore -= 15;
            issues.push({
              issueCode: 'HIPS_PIKING',
              severity: 'medium',
              message: `Hông nhô lên quá cao (${Math.round(s.maxBodyAlignment)}°). Hạ hông xuống ngang thân.`,
              detail: 'Hông nhô lên cao khiến tải trọng dồn về vai thay vì phân bổ đều. Hạ hông xuống sao cho cơ thể tạo thành đường thẳng.',
              evidence: buildEvidence('HIPS_PIKING', s.maxBodyAlignment, PUSHUP_T.body_pike_threshold, '°', '>'),
            });
          }

          if (s.maxElbowFlare > PUSHUP_T.elbow_flare_danger) {
            repScore -= 25;
            issues.push({
              issueCode: 'ELBOW_FLARE_T_SHAPE',
              severity: 'high',
              message: `Khuỷu tay xòe ngang ${Math.round(s.maxElbowFlare)}° chữ T. Khép vào ~45° để bảo vệ vai!`,
              detail: 'Cánh tay xòe ngang tạo thành hình chữ T so với thân người, gây áp lực cực lớn lên khớp vai và chóp xoay. Hãy khép khuỷu tay vào khoảng 45°.',
              evidence: buildEvidence('ELBOW_FLARE_T_SHAPE', s.maxElbowFlare, PUSHUP_T.elbow_flare_danger, '°', '>'),
            });
          } else if (s.maxElbowFlare > PUSHUP_T.elbow_flare_warning) {
            repScore -= 10;
            issues.push({
              issueCode: 'ELBOW_FLARE_WIDE',
              severity: 'medium',
              message: `Khuỷu tay hơi xòe (${Math.round(s.maxElbowFlare)}°). Khép vào khoảng 45°.`,
              detail: `Khuỷu tay đang ở góc ${Math.round(s.maxElbowFlare)}° so với thân, hơi rộng. Mục tiêu lý tưởng: khoảng 45°.`,
              evidence: buildEvidence('ELBOW_FLARE_WIDE', s.maxElbowFlare, PUSHUP_T.elbow_flare_warning, '°', '>'),
            });
          }

          repScore = Math.max(0, repScore);

          const hasHighSeverity = issues.some(
            (i) => i.severity === 'high' && i.issueCode !== 'HALF_REP',
          );
          let repStatus: RepStatus = 'GOOD_REP';
          let isRepValid = true;

          if (!isRomSufficient) {
            repStatus = 'NO_REP';
            isRepValid = false;
          } else if (hasHighSeverity || repScore < 75) {
            repStatus = 'BAD_FORM';
            isRepValid = true;
          } else {
            repStatus = 'GOOD_REP';
            isRepValid = true;
          }

          s.repCount += 1;
          if (isRepValid) s.validRepCount += 1;
          if (repStatus === 'GOOD_REP') s.goodRepCount += 1;
          s.lastRepStatus = repStatus;
          s.currentRepScore = repScore;
          s.score = Math.round(
            (s.score * (s.repCount - 1) + s.currentRepScore) / s.repCount,
          );
          s.issues = issues;
          s.lastRepTime = nowMs;
          onRep(s, repStatus, isRepValid);
        }

        s.state = 'TOP';
        s.isInRep = false;
        s.minElbowAngle = 180;
        s.maxElbowFlare = 0;
        s.minBodyAlignment = 180;
        s.maxBodyAlignment = 180;
      }
      break;
  }

  return { state: s, ema: newEma };
}

export function processPlankFrame(
  lms: NormalisedLandmark[],
  state: RepEngineState,
  prevEma: EmaAngles,
  nowMs: number,
  _onRep: (s: RepEngineState, status: RepStatus, isRepValid: boolean) => void,
): { state: RepEngineState; ema: EmaAngles } {
  const s = { ...state };
  const leftVis = isVisible(lms, LM.LEFT_SHOULDER) && isVisible(lms, LM.LEFT_HIP) && isVisible(lms, LM.LEFT_ANKLE);
  const rightVis = isVisible(lms, LM.RIGHT_SHOULDER) && isVisible(lms, LM.RIGHT_HIP) && isVisible(lms, LM.RIGHT_ANKLE);

  if (!leftVis && !rightVis) {
    return { state: s, ema: prevEma };
  }

  let shoulder: NormalisedLandmark;
  let hip: NormalisedLandmark;
  let ankle: NormalisedLandmark;

  if (leftVis && rightVis) {
    shoulder = midpoint(lms[LM.LEFT_SHOULDER], lms[LM.RIGHT_SHOULDER]);
    hip = midpoint(lms[LM.LEFT_HIP], lms[LM.RIGHT_HIP]);
    ankle = midpoint(lms[LM.LEFT_ANKLE], lms[LM.RIGHT_ANKLE]);
  } else if (leftVis) {
    shoulder = lms[LM.LEFT_SHOULDER];
    hip = lms[LM.LEFT_HIP];
    ankle = lms[LM.LEFT_ANKLE];
  } else {
    shoulder = lms[LM.RIGHT_SHOULDER];
    hip = lms[LM.RIGHT_HIP];
    ankle = lms[LM.RIGHT_ANKLE];
  }

  const rawBody = signedBodyAlignment(shoulder, hip, ankle, false);
  const newEma: EmaAngles = {
    ...prevEma,
    bodyAlignment: EMA_ALPHA * rawBody + (1 - EMA_ALPHA) * prevEma.bodyAlignment,
  };
  const ba = newEma.bodyAlignment;

  s.totalBodyFrames += 1;
  s.isInRep = true;

  const issues: PoseFeedbackIssue[] = [];

  if (ba < PLANK_T.body_sag_threshold) {
    s.badBodyFrames += 1;
    issues.push({
      issueCode: 'HIPS_SAGGING',
      severity: ba < PLANK_T.body_sag_severe ? 'high' : 'medium',
      message: 'Lưng dưới đang võng. Siết cơ bụng và giữ đường thẳng vai-hông-gót.',
      detail: 'Hông bị võng xuống tạo áp lực lên cột sống thắt lưng. Siết chặt cơ bụng và mông.',
      evidence: buildEvidence('HIPS_SAGGING', ba, PLANK_T.body_sag_threshold, '°', '<'),
    });
  } else if (ba > PLANK_T.body_pike_threshold) {
    s.badBodyFrames += 1;
    issues.push({
      issueCode: 'HIPS_PIKING',
      severity: 'medium',
      message: 'Hông đang nhô cao. Hạ xương chậu nhẹ để căng cơ bụng.',
      detail: 'Hông nhô lên cao làm giảm kích hoạt cơ bụng. Hạ hông ngang vai-gót.',
      evidence: buildEvidence('HIPS_PIKING', ba, PLANK_T.body_pike_threshold, '°', '>'),
    });
  }

  s.issues = issues;

  if (s.lastHoldEvalMs > 0) {
    const dtSec = Math.min(0.5, Math.max(0, (nowMs - s.lastHoldEvalMs) / 1000));
    s.holdSeconds += dtSec;
    if (issues.length === 0) {
      s.goodHoldSeconds += dtSec;
    }
  }
  s.lastHoldEvalMs = nowMs;

  if (s.totalBodyFrames > 0) {
    const badRatio = s.badBodyFrames / s.totalBodyFrames;
    s.score = Math.max(0, Math.round(100 - badRatio * 100));
    s.currentRepScore = s.score;
    const hasSevere = issues.some((i) => i.severity === 'high');
    s.lastRepStatus = s.score >= 75 && !hasSevere ? 'GOOD_REP' : s.score >= 40 ? 'BAD_FORM' : 'NO_REP';
    s.validRepCount = s.totalBodyFrames >= Math.round(PLANK_T.min_hold_sec * 30) ? 1 : 0;
    s.repCount = s.validRepCount;
    if (s.lastRepStatus === 'GOOD_REP' && s.validRepCount > 0) {
      s.goodRepCount = 1;
    }
  }

  return { state: s, ema: newEma };
}

export interface SequenceRepResult {
  repNumber: number;
  score: number;
  status: RepStatus;
  isRepValid: boolean;
  timestampSec: number;
  issues: PoseFeedbackIssue[];
}

export function evaluatePoseSequence(
  exercise: ExerciseType,
  frames: Array<{ landmarks: NormalisedLandmark[]; worldLandmarks?: NormalisedLandmark[] }>,
  fps = 30,
): SequenceRepResult[] {
  let state = createRepState();
  let ema = createEmaAngles();
  const reps: SequenceRepResult[] = [];
  const stepMs = 1000 / Math.max(fps, 1);

  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    const nowMs = i * stepMs;
    const vis = checkVisibility(frame.landmarks, exercise);
    if (vis) continue;

    const cameraView = detectCameraView(frame.landmarks);
    const onRep = (s: RepEngineState, status: RepStatus, isRepValid: boolean) => {
      reps.push({
        repNumber: s.repCount,
        score: s.currentRepScore,
        status,
        isRepValid,
        timestampSec: Number((nowMs / 1000).toFixed(2)),
        issues: s.issues,
      });
    };

    if (exercise === 'squat') {
      const res = processSquatFrame(frame.landmarks, frame.worldLandmarks, cameraView, state, ema, nowMs, onRep);
      state = res.state;
      ema = res.ema;
    } else if (exercise === 'pushup') {
      const res = processPushupFrame(frame.landmarks, frame.worldLandmarks, state, ema, nowMs, onRep);
      state = res.state;
      ema = res.ema;
    } else {
      const res = processPlankFrame(frame.landmarks, state, ema, nowMs, onRep);
      state = res.state;
      ema = res.ema;
    }
  }

  return reps;
}
