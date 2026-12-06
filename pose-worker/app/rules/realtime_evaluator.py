"""
realtime_evaluator.py
=====================
Lightweight real-time pose state evaluator for live WebSocket camera stream.
Maintains state per active socket connection (reps, phases, angles, feedback).
"""

import time
from typing import Any, Dict, List, Optional
import numpy as np
from app.cv.angle_math import calculate_angle_3d, calculate_signed_body_alignment
from app.rules import EXERCISE_RULES
from app.rules.base_rule import RepBasedRule
from app.rules.bodyweight_rules import WALL_SIT
from app.schemas.response import PoseIssue, PoseIssueEvidence, RepStatus

ALL_BODY_KEYPOINTS = ["11", "12", "13", "14", "15", "16", "23", "24", "25", "26", "27", "28"]


def _pt3d(lm: Dict[str, Any], idx: str) -> np.ndarray:
    item = lm[idx]
    if "world_x" in item:
        return np.array([item["world_x"], item["world_y"], item["world_z"]], dtype=np.float32)
    return np.array([item["x"], item["y"], item["z"]], dtype=np.float32)


class RealtimePoseEvaluator:
    def __init__(self, exercise_type: str = "squat"):
        key = exercise_type.strip().lower()
        if key.endswith("_v1"):
            key = key[:-3]
        if key not in EXERCISE_RULES:
            raise ValueError(f"Unsupported exercise_type: {exercise_type}")
        self.exercise_type = key
        self.rep_count = 0
        self.good_rep_count = 0
        self.state = "READY"  # READY -> DESCENDING -> BOTTOM -> ASCENDING
        self.smoothed_angle = 175.0
        self.min_angle_in_rep = 180.0
        self.feedback = "Đứng vào khung hình"
        self.last_rep_status: Optional[str] = None
        self.alpha = 0.4  # EMA smoothing factor
        # Generic rep rules (lunge, glute_bridge, ...) state
        self._session_start = time.monotonic()
        self._rep_scores: List[float] = []
        self._effort = 0.0
        self._peak = 0.0
        self._series: Dict[str, List[float]] = {}
        self._t0 = 0.0
        self._ctx: Dict[str, Any] = {}
        self._mc_legs: Dict[int, Dict[str, Any]] = {
            0: {"active": False, "effort": 0.0, "peak": 0.0, "t0": 0.0, "last_end": -999.0, "series": {}},
            1: {"active": False, "effort": 0.0, "peak": 0.0, "t0": 0.0, "last_end": -999.0, "series": {}},
        }
        self._hold_sec = 0.0
        self._good_hold_sec = 0.0
        self._last_hold_ts: Optional[float] = None

    def _session_score(self, default: float = 100.0) -> float:
        if not self._rep_scores:
            return default
        return round(sum(self._rep_scores) / len(self._rep_scores), 1)

    @staticmethod
    def _serialize_issue(issue: PoseIssue) -> Dict[str, Any]:
        return {
            "issue_code": issue.issue_code,
            "severity": issue.severity,
            "message": issue.message,
            "detail": issue.detail,
            "evidence": issue.evidence.model_dump() if issue.evidence is not None else None,
        }

    def _build_rep_event(
        self,
        rep_number: int,
        score: float,
        status: str,
        is_rep_valid: bool,
        timestamp_sec: float,
        issues: List[PoseIssue],
    ) -> Dict[str, Any]:
        return {
            "rep_number": rep_number,
            "score": round(float(score), 1),
            "status": status,
            "is_rep_valid": is_rep_valid,
            "timestamp_sec": round(float(timestamp_sec), 2),
            "issues": [self._serialize_issue(i) for i in issues],
        }

    def _update_ema(self, raw_angle: float) -> float:
        self.smoothed_angle = self.alpha * raw_angle + (1.0 - self.alpha) * self.smoothed_angle
        return self.smoothed_angle

    def evaluate_frame(
        self, lm: Dict[str, Any], timestamp_sec: Optional[float] = None
    ) -> Dict[str, Any]:
        """Process one frame's landmarks and advance the state machine."""
        now = float(timestamp_sec) if timestamp_sec is not None else time.monotonic()
        event_ts = (
            round(float(timestamp_sec), 2)
            if timestamp_sec is not None
            else round(time.monotonic() - self._session_start, 2)
        )

        if not lm:
            return {
                "pose_detected": False,
                "rep_count": self.rep_count,
                "good_rep_count": self.good_rep_count,
                "score": self._session_score(),
                "angle": 0.0,
                "state": "NO_POSE",
                "status": None,
                "feedback": "Không thấy người trong camera",
                "keypoints": {},
                "rep_event": None,
            }

        if self.exercise_type == "pushup":
            return self._evaluate_pushup(lm, event_ts)
        if self.exercise_type == "plank":
            return self._evaluate_plank(lm, now)
        if self.exercise_type == "wall_sit":
            return self._evaluate_wall_sit(lm, now)
        if self.exercise_type == "squat":
            return self._evaluate_squat(lm, event_ts)
        if self.exercise_type == "mountain_climber":
            return self._evaluate_mountain_climber(lm, now, event_ts)
        rule = EXERCISE_RULES[self.exercise_type]
        if isinstance(rule, RepBasedRule):
            return self._evaluate_rep_rule(lm, rule, now, event_ts)
        raise ValueError(f"Unsupported exercise_type: {self.exercise_type}")

    def _evaluate_rep_rule(
        self, lm: Dict[str, Any], rule: RepBasedRule, now: float, event_ts: float
    ) -> Dict[str, Any]:
        keypoint_ids = getattr(rule, "REQUIRED_LANDMARKS", getattr(rule, "KEYPOINTS", []))
        m = rule.measure(lm)
        if m is None:
            return {
                "pose_detected": True,
                "rep_count": self.rep_count,
                "good_rep_count": self.good_rep_count,
                "score": self._session_score(),
                "angle": 0.0,
                "state": self.state,
                "status": None,
                "feedback": rule.VIS_MSG,
                "keypoints": self._extract_keypoints(lm, list(keypoint_ids)),
                "rep_event": None,
            }

        self._effort = rule.ALPHA * m["effort"] + (1.0 - rule.ALPHA) * self._effort
        m["effort"] = self._effort
        status_event = None
        rep_event: Optional[Dict[str, Any]] = None

        if self.state != "ACTIVE":
            self.feedback = "Bắt đầu động tác"
            if self._effort >= rule.START:
                self.state, self._series, self._peak, self._t0 = "ACTIVE", {}, self._effort, now
        if self.state == "ACTIVE":
            self._peak = max(self._peak, self._effort)
            for k, v in m.items():
                self._series.setdefault(k, []).append(v)
            if self._effort <= rule.END:
                self.state = "READY"
                dur = now - self._t0
                if dur >= rule.MIN_REP_SEC:
                    fps = len(self._series["effort"]) / max(dur, 1e-3)
                    issues, rep_score, st, is_valid = rule.grade_rep(self._peak, self._series, fps, self._ctx)
                    self.rep_count += 1
                    self._rep_scores.append(rep_score)
                    if st == RepStatus.GOOD_REP:
                        self.good_rep_count += 1
                        status_event, self.feedback = "GOOD_REP", "Rep chuẩn! Tiếp tục"
                    else:
                        status_event = st.value
                        self.feedback = issues[0].message if issues else "Chưa đạt form"
                    rep_event = self._build_rep_event(
                        self.rep_count, rep_score, st.value, is_valid, event_ts, issues
                    )

        return {
            "pose_detected": True,
            "rep_count": self.rep_count,
            "good_rep_count": self.good_rep_count,
            "score": self._session_score(),
            "angle": round(m["angle"], 1),
            "state": self.state,
            "status": status_event,
            "feedback": self.feedback,
            "keypoints": self._extract_keypoints(lm, list(keypoint_ids)),
            "rep_event": rep_event,
        }

    def _evaluate_mountain_climber(
        self, lm: Dict[str, Any], now: float, event_ts: float
    ) -> Dict[str, Any]:
        rule = EXERCISE_RULES["mountain_climber"]
        keypoint_ids = getattr(rule, "REQUIRED_LANDMARKS", [])
        m = rule.measure(lm)
        if m is None:
            return {
                "pose_detected": True,
                "rep_count": self.rep_count,
                "good_rep_count": self.good_rep_count,
                "score": self._session_score(),
                "angle": 0.0,
                "state": self.state,
                "status": None,
                "feedback": rule.VIS_MSG,
                "keypoints": self._extract_keypoints(lm, list(keypoint_ids)),
                "rep_event": None,
            }

        status_event = None
        rep_event: Optional[Dict[str, Any]] = None

        for leg_idx in (0, 1):
            eff_key = f"effort_{leg_idx}"
            if eff_key not in m:
                continue
            tr = self._mc_legs[leg_idx]
            tr["effort"] = rule.ALPHA * m[eff_key] + (1.0 - rule.ALPHA) * tr["effort"]
            leg_eff = tr["effort"]

            if not tr["active"] and leg_eff >= rule.START and (now - tr["last_end"]) >= rule.COOLDOWN_SEC:
                tr["active"], tr["series"], tr["peak"], tr["t0"] = True, {}, leg_eff, now

            if tr["active"]:
                tr["peak"] = max(tr["peak"], leg_eff)
                s = tr["series"]
                s.setdefault("effort", []).append(leg_eff)
                s.setdefault("leg", []).append(float(leg_idx))
                s.setdefault("two_legs", []).append(m["two_legs"])
                for k in ("hip_dev", "wrist_off"):
                    if k in m:
                        s.setdefault(k, []).append(m[k])

                if leg_eff <= rule.END:
                    tr["active"] = False
                    dur = now - tr["t0"]
                    if dur >= rule.MIN_REP_SEC:
                        fps = len(s["effort"]) / max(dur, 1e-3)
                        issues, rep_score, st, is_valid = rule.grade_rep(tr["peak"], s, fps, self._ctx)
                        self.rep_count += 1
                        self._rep_scores.append(rep_score)
                        tr["last_end"] = now
                        if st == RepStatus.GOOD_REP:
                            self.good_rep_count += 1
                            status_event, self.feedback = "GOOD_REP", "Rep chuẩn! Tiếp tục"
                        else:
                            status_event = st.value
                            self.feedback = issues[0].message if issues else "Chưa đạt form"
                        rep_event = self._build_rep_event(
                            self.rep_count, rep_score, st.value, is_valid, event_ts, issues
                        )

        any_active = self._mc_legs[0]["active"] or self._mc_legs[1]["active"]
        self.state = "ACTIVE" if any_active else "READY"
        if not status_event:
            self.feedback = "Đang kéo gối..." if any_active else "Bắt đầu động tác"

        return {
            "pose_detected": True,
            "rep_count": self.rep_count,
            "good_rep_count": self.good_rep_count,
            "score": self._session_score(),
            "angle": round(m["angle"], 1),
            "state": self.state,
            "status": status_event,
            "feedback": self.feedback,
            "keypoints": self._extract_keypoints(lm, list(keypoint_ids)),
            "rep_event": rep_event,
        }

    def _accumulate_hold(self, now: float, is_good: bool) -> None:
        if self._last_hold_ts is not None:
            dt = min(0.5, max(0.0, now - self._last_hold_ts))
            self._hold_sec += dt
            if is_good:
                self._good_hold_sec += dt
        self._last_hold_ts = now

    def _evaluate_wall_sit(self, lm: Dict[str, Any], now: float) -> Dict[str, Any]:
        keypoint_ids = getattr(WALL_SIT, "REQUIRED_LANDMARKS", getattr(WALL_SIT, "KEYPOINTS", []))
        m = WALL_SIT.measure(lm)
        keypoints = self._extract_keypoints(lm, list(keypoint_ids))
        if m is None:
            return {
                "pose_detected": True, "rep_count": self.rep_count, "good_rep_count": self.good_rep_count,
                "hold_sec": round(self._hold_sec, 1), "good_hold_sec": round(self._good_hold_sec, 1),
                "score": 100.0, "angle": 0.0, "state": "HOLD",
                "status": None, "feedback": "Cần thấy rõ hông, gối và cổ chân", "keypoints": keypoints,
                "rep_event": None,
            }
        knee = self._update_ema(m["knee"])
        flags = WALL_SIT.flags(m)
        is_good = len(flags) == 0
        self._accumulate_hold(now, is_good)
        hold_score = 100.0 if is_good else 65.0
        self.feedback = WALL_SIT.FLAGS[flags[0]][1] if flags else "Tư thế wall sit chuẩn! Giữ vững"
        return {
            "pose_detected": True,
            "rep_count": self.rep_count,
            "good_rep_count": self.good_rep_count,
            "hold_sec": round(self._hold_sec, 1),
            "good_hold_sec": round(self._good_hold_sec, 1),
            "score": hold_score,
            "angle": round(knee, 1),
            "state": "HOLD",
            "status": "BAD_FORM" if flags else "GOOD_REP",
            "feedback": self.feedback,
            "keypoints": keypoints,
            "rep_event": None,
        }

    def _evaluate_squat(self, lm: Dict[str, Any], event_ts: float) -> Dict[str, Any]:
        # Knee angle from left or right side
        has_left = "23" in lm and "25" in lm and "27" in lm
        has_right = "24" in lm and "26" in lm and "28" in lm

        if not has_left and not has_right:
            return {
                "pose_detected": True,
                "rep_count": self.rep_count,
                "good_rep_count": self.good_rep_count,
                "score": self._session_score(),
                "angle": round(self.smoothed_angle, 1),
                "state": self.state,
                "status": None,
                "feedback": "Cần thấy rõ chân để phân tích squat",
                "keypoints": self._extract_keypoints(lm, ["11", "12", "23", "24"]),
                "rep_event": None,
            }

        if has_left and not has_right:
            raw_knee = calculate_angle_3d(_pt3d(lm, "23"), _pt3d(lm, "25"), _pt3d(lm, "27"))
        elif has_right and not has_left:
            raw_knee = calculate_angle_3d(_pt3d(lm, "24"), _pt3d(lm, "26"), _pt3d(lm, "28"))
        else:
            ka_l = calculate_angle_3d(_pt3d(lm, "23"), _pt3d(lm, "25"), _pt3d(lm, "27"))
            ka_r = calculate_angle_3d(_pt3d(lm, "24"), _pt3d(lm, "26"), _pt3d(lm, "28"))
            raw_knee = (ka_l + ka_r) / 2.0

        ka = self._update_ema(raw_knee)
        status_event = None
        rep_event: Optional[Dict[str, Any]] = None

        # Squat State Machine
        if self.state in ("READY", "TOP"):
            self.feedback = "Bắt đầu hạ người xuống"
            if ka < 148.0:
                self.state = "DESCENDING"
                self.min_angle_in_rep = ka
                self.feedback = "Đang xuống..."

        elif self.state == "DESCENDING":
            self.min_angle_in_rep = min(self.min_angle_in_rep, ka)
            if ka <= 95.0:
                self.state = "BOTTOM"
                self.feedback = "Độ sâu chuẩn! Đẩy lên"
            elif ka > self.min_angle_in_rep + 15.0 and self.min_angle_in_rep <= 125.0:
                # Started ascending without reaching full bottom
                self.state = "ASCENDING"
                self.feedback = "Hơi nông, lần sau xuống sâu hơn"

        elif self.state == "BOTTOM":
            self.min_angle_in_rep = min(self.min_angle_in_rep, ka)
            if ka > 105.0:
                self.state = "ASCENDING"
                self.feedback = "Đang đứng lên..."

        elif self.state == "ASCENDING":
            if ka >= 150.0:
                # Rep completed!
                self.rep_count += 1
                is_good = self.min_angle_in_rep <= 100.0
                issues: List[PoseIssue] = []
                if is_good:
                    rep_score = 100.0
                    self.good_rep_count += 1
                    status_event = "GOOD_REP"
                    self.feedback = "Rep chuẩn! Tiếp tục"
                else:
                    rep_score = 70.0
                    status_event = "BAD_FORM"
                    self.feedback = "Chưa đủ độ sâu (Squat nông)"
                    issues.append(
                        PoseIssue(
                            issue_code="INSUFFICIENT_DEPTH",
                            severity="medium",
                            message="Chưa đủ độ sâu (Squat nông)",
                            detail="Gối chưa gập đủ sâu ở điểm thấp nhất. Hạ hông thấp hơn đến khi đùi song song sàn.",
                            evidence=PoseIssueEvidence(
                                measured=round(self.min_angle_in_rep, 1),
                                threshold=100.0,
                                unit="°",
                                comparator=">",
                            ),
                        )
                    )
                self._rep_scores.append(rep_score)
                rep_event = self._build_rep_event(
                    self.rep_count, rep_score, status_event, is_good, event_ts, issues
                )

                self.state = "READY"
                self.min_angle_in_rep = 180.0

        return {
            "pose_detected": True,
            "rep_count": self.rep_count,
            "good_rep_count": self.good_rep_count,
            "score": self._session_score(),
            "angle": round(ka, 1),
            "state": self.state,
            "status": status_event,
            "feedback": self.feedback,
            "keypoints": self._extract_keypoints(lm, ["11", "12", "23", "24", "25", "26", "27", "28"]),
            "rep_event": rep_event,
        }

    def _evaluate_pushup(self, lm: Dict[str, Any], event_ts: float) -> Dict[str, Any]:
        has_left = "11" in lm and "13" in lm and "15" in lm
        has_right = "12" in lm and "14" in lm and "16" in lm

        if not has_left and not has_right:
            return {
                "pose_detected": True,
                "rep_count": self.rep_count,
                "good_rep_count": self.good_rep_count,
                "score": self._session_score(),
                "angle": round(self.smoothed_angle, 1),
                "state": self.state,
                "status": None,
                "feedback": "Cần thấy rõ cánh tay",
                "keypoints": self._extract_keypoints(lm, []),
                "rep_event": None,
            }

        if has_left and not has_right:
            raw_elbow = calculate_angle_3d(_pt3d(lm, "11"), _pt3d(lm, "13"), _pt3d(lm, "15"))
        elif has_right and not has_left:
            raw_elbow = calculate_angle_3d(_pt3d(lm, "12"), _pt3d(lm, "14"), _pt3d(lm, "16"))
        else:
            ea_l = calculate_angle_3d(_pt3d(lm, "11"), _pt3d(lm, "13"), _pt3d(lm, "15"))
            ea_r = calculate_angle_3d(_pt3d(lm, "12"), _pt3d(lm, "14"), _pt3d(lm, "16"))
            raw_elbow = (ea_l + ea_r) / 2.0

        ea = self._update_ema(raw_elbow)
        status_event = None
        rep_event: Optional[Dict[str, Any]] = None

        if self.state in ("READY", "TOP"):
            self.feedback = "Hạ thấp ngực xuống"
            if ea < 145.0:
                self.state = "DESCENDING"
                self.min_angle_in_rep = ea

        elif self.state == "DESCENDING":
            self.min_angle_in_rep = min(self.min_angle_in_rep, ea)
            if ea <= 90.0:
                self.state = "BOTTOM"
                self.feedback = "Tốt! Đẩy người lên"
            elif ea > self.min_angle_in_rep + 12.0:
                self.state = "ASCENDING"

        elif self.state == "BOTTOM":
            if ea > 100.0:
                self.state = "ASCENDING"

        elif self.state == "ASCENDING":
            if ea >= 148.0:
                self.rep_count += 1
                is_good = self.min_angle_in_rep <= 95.0
                issues: List[PoseIssue] = []
                if is_good:
                    rep_score = 100.0
                    self.good_rep_count += 1
                    status_event = "GOOD_REP"
                    self.feedback = "Chống đẩy chuẩn!"
                else:
                    rep_score = 70.0
                    status_event = "BAD_FORM"
                    self.feedback = "Chưa hạ đủ sâu"
                    issues.append(
                        PoseIssue(
                            issue_code="HALF_REP",
                            severity="high",
                            message="Chưa hạ ngực đủ sâu",
                            detail="Góc khuỷu tay chưa gập đến 95°. Hạ ngực xuống gần sàn hơn trước khi đẩy lên.",
                            evidence=PoseIssueEvidence(
                                measured=round(self.min_angle_in_rep, 1),
                                threshold=95.0,
                                unit="°",
                                comparator=">",
                            ),
                        )
                    )
                self._rep_scores.append(rep_score)
                rep_event = self._build_rep_event(
                    self.rep_count, rep_score, status_event, is_good, event_ts, issues
                )
                self.state = "READY"
                self.min_angle_in_rep = 180.0

        return {
            "pose_detected": True,
            "rep_count": self.rep_count,
            "good_rep_count": self.good_rep_count,
            "score": self._session_score(),
            "angle": round(ea, 1),
            "state": self.state,
            "status": status_event,
            "feedback": self.feedback,
            "keypoints": self._extract_keypoints(lm, ["11", "12", "13", "14", "15", "16", "23", "24"]),
            "rep_event": rep_event,
        }

    def _evaluate_plank(self, lm: Dict[str, Any], now: float) -> Dict[str, Any]:
        # Body alignment: shoulder - hip - ankle
        has_left = "11" in lm and "23" in lm and "27" in lm
        has_right = "12" in lm and "24" in lm and "28" in lm

        if not has_left and not has_right:
            return {
                "pose_detected": True,
                "rep_count": self.rep_count,
                "good_rep_count": self.good_rep_count,
                "hold_sec": round(self._hold_sec, 1),
                "good_hold_sec": round(self._good_hold_sec, 1),
                "score": 100.0,
                "angle": 180.0,
                "state": "HOLD",
                "status": None,
                "feedback": "Cần thấy rõ toàn thân",
                "keypoints": self._extract_keypoints(lm, []),
                "rep_event": None,
            }

        idx_s = "11" if has_left else "12"
        idx_h = "23" if has_left else "24"
        idx_a = "27" if has_left else "28"
        raw_align = calculate_signed_body_alignment(
            _pt3d(lm, idx_s), _pt3d(lm, idx_h), _pt3d(lm, idx_a), use_3d=True
        )
        align = self._update_ema(raw_align)

        is_aligned = 160.0 <= align <= 200.0
        self._accumulate_hold(now, is_aligned)
        if align < 160.0:
            self.feedback = "Hông bị võng, siết cơ bụng!"
        elif align > 200.0:
            self.feedback = "Hông nhô quá cao, hạ hông xuống!"
        else:
            self.feedback = "Tư thế plank thẳng đẹp!"

        return {
            "pose_detected": True,
            "rep_count": self.rep_count,
            "good_rep_count": self.good_rep_count,
            "hold_sec": round(self._hold_sec, 1),
            "good_hold_sec": round(self._good_hold_sec, 1),
            "score": 100.0 if is_aligned else 65.0,
            "angle": round(align, 1),
            "state": "HOLD",
            "status": "GOOD_REP" if is_aligned else "BAD_FORM",
            "feedback": self.feedback,
            "keypoints": self._extract_keypoints(lm, ["11", "12", "23", "24", "25", "26", "27", "28"]),
            "rep_event": None,
        }

    def _extract_keypoints(self, lm: Dict[str, Any], indices: List[str]) -> Dict[str, Any]:
        """Extract simplified 2D screen normalized points for skeleton visualization."""
        out = {}
        seen = set(indices)
        merged = list(indices) + [idx for idx in ALL_BODY_KEYPOINTS if idx not in seen]
        for idx in merged:
            if idx in lm:
                out[idx] = {"x": lm[idx]["x"], "y": lm[idx]["y"]}
        return out
