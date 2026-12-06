from enum import Enum
from typing import List, Optional, Dict, Any
from pydantic import BaseModel, Field


class RepStatus(str, Enum):
    """Decoupled rep classification: Range of Motion (ROM) vs Technical Form."""
    GOOD_REP = "GOOD_REP"      # Đủ biên độ & Form chuẩn
    BAD_FORM = "BAD_FORM"      # Đủ biên độ nhưng sai form kỹ thuật (lưng cong, gối chụm, v.v.)
    NO_REP = "NO_REP"          # Chưa đủ biên độ vận động tối thiểu (hạ chưa đủ sâu)


class PoseIssueEvidence(BaseModel):
    """Measured biomechanical evidence vs rule threshold."""
    measured: float
    threshold: float
    unit: str
    comparator: str


class PoseIssue(BaseModel):
    """A single form issue detected during a rep or hold."""
    issue_code: str
    severity: str = Field(..., pattern="^(low|medium|high)$")
    message: str  # Realtime short message (shown during exercise)
    detail: Optional[str] = None  # Post-session detailed explanation (injury risk, correction tip)
    evidence: Optional[PoseIssueEvidence] = None


class BreathingCue(BaseModel):
    """Breathing guidance for a specific phase of the movement."""
    phase: str  # e.g. "DESCENDING", "ASCENDING", "HOLD", "TOP", "BOTTOM"
    instruction: str  # e.g. "Hít vào" / "Thở ra"


class VisibilityWarning(BaseModel):
    """Warning when required landmarks are not visible / occluded."""
    warning_code: str  # e.g. "LANDMARKS_OCCLUDED", "POSE_NOT_DETECTED"
    message: str
    affected_landmarks: List[str] = []  # landmark indices that are missing
    frame_index: Optional[int] = None
    timestamp_sec: Optional[float] = None


class RepFeedback(BaseModel):
    rep_number: int = Field(..., ge=1)
    score: float = Field(..., ge=0, le=100)
    status: RepStatus = RepStatus.GOOD_REP  # GOOD_REP | BAD_FORM | NO_REP
    is_rep_valid: bool = True  # True if met minimum ROM (GOOD_REP or BAD_FORM), False if NO_REP
    timestamp_sec: Optional[float] = None
    issues: List[PoseIssue] = []
    breathing_cue: Optional[BreathingCue] = None  # Breathing guidance for this rep's phase
    visibility_warnings: List[VisibilityWarning] = []


class SessionSummary(BaseModel):
    """
    Post-session summary with detailed feedback.
    Only shown AFTER the user stops or completes all reps.
    """
    total_reps: int = 0
    valid_reps: int = 0
    good_reps: int = 0
    bad_form_reps: int = 0
    no_reps: int = 0
    average_score: float = 0.0
    overall_grade: str = "B"  # A / B / C / D / F
    strengths: List[str] = []  # Things done well
    improvement_areas: List[str] = []  # Detailed correction tips with injury risk info
    common_issues: List[PoseIssue] = []  # Most frequent issues across all reps
    visibility_note: Optional[str] = None  # Overall note about camera quality
    camera_view: Optional[str] = None  # FRONT_VIEW, SIDE_VIEW, DIAGONAL_VIEW


class PoseFeedbackResponse(BaseModel):
    rep_count: int = Field(..., ge=0, le=500)
    valid_rep_count: int = 0
    good_rep_count: int = 0
    score: float = Field(..., ge=0, le=100)
    camera_view: Optional[str] = "UNKNOWN"  # FRONT_VIEW, SIDE_VIEW, DIAGONAL_VIEW
    rep_feedback: List[RepFeedback] = []
    session_summary: Optional[SessionSummary] = None
    visibility_warnings: List[VisibilityWarning] = []  # Frame-level visibility issues


class WorkerTaskResult(BaseModel):
    session_id: str
    status: str = "completed"  # 'completed' or 'failed'
    rep_count: int = 0
    score: float = 0.0
    video_duration_sec: Optional[float] = None
    feedback_json: PoseFeedbackResponse
    worker_version: str = "2.0.0"
