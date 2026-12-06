import asyncio
import base64
from contextlib import ExitStack
import hmac
import json
import logging
import os
from typing import Any, Optional

import cv2
import numpy as np
from fastapi import FastAPI, Header, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from app.config import config
from app.cv.mediapipe_extractor import get_extractor
from app.rules import EXERCISE_RULES
from app.schemas.request import ProcessVideoRequest
from app.schemas.response import WorkerTaskResult

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("fitnessleveling-pose-worker")

_is_local = config.app_env == "local"
app = FastAPI(
    title=config.app_name,
    version=config.version,
    docs_url="/docs" if _is_local else None,
    redoc_url="/redoc" if _is_local else None,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=config.cors_allowed_origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

RULES_REGISTRY = {}
for _name, _rule in EXERCISE_RULES.items():
    RULES_REGISTRY[_name] = _rule
    RULES_REGISTRY[f"{_name}_v1"] = _rule


def _is_within_private_storage(video_path: str) -> bool:
    """Verify video_path resolves inside the configured private storage directory."""
    root = os.path.realpath(config.private_storage_path)
    target = os.path.realpath(video_path)
    try:
        return os.path.commonpath([root, target]) == root
    except ValueError:
        return False


def _process_ws_frame(
    frame_bytes: bytes,
    extractor: Any,
    pose: Any,
    evaluator: Any,
) -> Optional[dict]:
    """Decode and evaluate a single WebSocket camera frame in a worker thread."""
    img_array = np.frombuffer(frame_bytes, dtype=np.uint8)
    bgr_frame = cv2.imdecode(img_array, cv2.IMREAD_COLOR)
    if bgr_frame is None:
        return None
    lm_dict = extractor.extract_frame(bgr_frame, pose=pose, min_visibility=0.35)
    return evaluator.evaluate_frame(lm_dict)



@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "service": config.app_name,
        "version": config.version,
        "supported_rules": list(RULES_REGISTRY.keys()),
    }


@app.post("/v1/process-video", response_model=WorkerTaskResult)
def process_video_task(
    payload: ProcessVideoRequest,
    x_worker_secret: Optional[str] = Header(default=None, alias="X-Worker-Secret"),
):
    """
    Process a pose-check video and return analysis results.

    v2 MVP: reads video from `video_path` on the shared Docker named volume
    (private_storage). No S3 / boto3 download. No external URL needed.

    The video_path received from Laravel is the absolute path within the
    pose-worker container (e.g. /app/private_storage/pose-videos/{uid}/{sid}.mp4).
    """
    if config.worker_secret and not hmac.compare_digest(
        x_worker_secret or "", config.worker_secret
    ):
        raise HTTPException(
            status_code=401,
            detail={
                "error": "UNAUTHORIZED",
                "message": "Invalid worker secret.",
            },
        )

    logger.info(
        f"Received video processing task | session={payload.session_id} "
        f"exercise={payload.exercise_type} path={payload.video_path}"
    )

    if not _is_within_private_storage(payload.video_path):
        logger.warning(
            f"Rejected out-of-bounds video_path: {payload.video_path} "
            f"(session={payload.session_id})"
        )
        raise HTTPException(
            status_code=400,
            detail={
                "error": "INVALID_VIDEO_PATH",
                "message": "Video path is outside the allowed private storage directory.",
            },
        )

    # --- Select rule engine (no silent fallback) ---
    rule_key = payload.exercise_type.strip().lower()
    rule_engine = RULES_REGISTRY.get(rule_key)
    if rule_engine is None:
        raise HTTPException(
            status_code=422,
            detail={
                "error": "UNSUPPORTED_EXERCISE_TYPE",
                "message": f"Unsupported exercise_type '{payload.exercise_type}'.",
            },
        )

    # --- Validate that the file is accessible on the shared volume ---
    if not os.path.isfile(payload.video_path):
        logger.error(
            f"Video file not found on shared volume: {payload.video_path} "
            f"(session={payload.session_id})"
        )
        raise HTTPException(
            status_code=422,
            detail={
                "error": "VIDEO_NOT_FOUND",
                "message": (
                    f"Video file not accessible at path '{payload.video_path}'. "
                    "Ensure the private_storage volume is correctly mounted."
                ),
            },
        )

    if not os.access(payload.video_path, os.R_OK):
        logger.error(
            f"Video file not readable: {payload.video_path} (session={payload.session_id})"
        )
        raise HTTPException(
            status_code=422,
            detail={
                "error": "VIDEO_NOT_READABLE",
                "message": "Video file exists but cannot be read. Check file permissions.",
            },
        )

    # --- Process video from local filesystem via MediaPipe ---
    logger.info(
        f"Extracting pose landmarks from: {payload.video_path} "
        f"(session={payload.session_id})"
    )

    try:
        extractor = get_extractor(model_complexity=1, frame_skip=1)
        frames_landmarks, video_meta = extractor.extract(payload.video_path)
    except RuntimeError as exc:
        logger.error(
            f"MediaPipe extraction failed for session={payload.session_id}: {exc}"
        )
        raise HTTPException(
            status_code=422,
            detail={
                "error": "VIDEO_EXTRACTION_FAILED",
                "message": str(exc),
            },
        )
    except Exception as exc:
        logger.exception(
            f"Unexpected error during landmark extraction (session={payload.session_id})"
        )
        raise HTTPException(
            status_code=500,
            detail={
                "error": "INTERNAL_EXTRACTION_ERROR",
                "message": f"Landmark extraction raised an unexpected error: {exc}",
            },
        )

    # Use real fps from the video metadata
    effective_fps = video_meta.fps

    # Feed extracted landmarks into the rule engine
    feedback_result = rule_engine.process_landmarks_sequence(
        frames_landmarks, fps=effective_fps
    )

    logger.info(
        f"Session {payload.session_id} processed | "
        f"reps={feedback_result.rep_count} score={feedback_result.score} "
        f"frames={len(frames_landmarks)} fps={effective_fps:.1f}"
    )

    return WorkerTaskResult(
        session_id=payload.session_id,
        status="completed",
        rep_count=feedback_result.rep_count,
        score=feedback_result.score,
        video_duration_sec=round(video_meta.duration_sec, 2),
        feedback_json=feedback_result,
        worker_version=config.version,
    )


from app.rules.realtime_evaluator import RealtimePoseEvaluator


@app.websocket("/ws/pose-stream/{exercise_type}")
async def pose_stream_endpoint(websocket: WebSocket, exercise_type: str):
    """
    Real-time bidirectional WebSocket stream for mobile/web camera clients.
    Accepts raw binary JPEG/PNG frames, JSON with base64 frame, or pre-extracted
    JSON landmarks (`{"landmarks": {...}, "timestamp_sec": ...}`).
    """
    try:
        evaluator = RealtimePoseEvaluator(exercise_type=exercise_type)
    except ValueError as exc:
        await websocket.close(code=1008, reason=str(exc))
        return

    await websocket.accept()
    extractor = get_extractor(model_complexity=1, frame_skip=1)
    logger.info(f"WebSocket client connected for live stream: {exercise_type}")

    pose_stack = ExitStack()
    pose = None
    try:
        while True:
            message = await websocket.receive()
            frame_bytes = None

            if "bytes" in message and message["bytes"]:
                frame_bytes = message["bytes"]
            elif "text" in message and message["text"]:
                try:
                    payload = json.loads(message["text"])
                    if isinstance(payload, dict) and "landmarks" in payload:
                        lm_payload = payload.get("landmarks") or {}
                        ts_sec = payload.get("timestamp_sec")
                        result = evaluator.evaluate_frame(lm_payload, timestamp_sec=ts_sec)
                        await websocket.send_json(result)
                        continue
                    b64_str = payload.get("frame", "") if isinstance(payload, dict) else ""
                    if b64_str:
                        frame_bytes = base64.b64decode(b64_str)
                except Exception:
                    pass

            if not frame_bytes:
                continue

            if pose is None:
                pose = pose_stack.enter_context(extractor.pose_session())

            result = await asyncio.to_thread(
                _process_ws_frame, frame_bytes, extractor, pose, evaluator
            )
            if result is not None:
                await websocket.send_json(result)

    except WebSocketDisconnect:
        logger.info(f"WebSocket client disconnected | reps={evaluator.rep_count}")
    except Exception as exc:
        logger.warning(f"WebSocket session closed unexpectedly: {exc}")
    finally:
        pose_stack.close()

