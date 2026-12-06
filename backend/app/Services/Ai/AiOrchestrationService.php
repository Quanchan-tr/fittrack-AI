<?php

declare(strict_types=1);

namespace App\Services\Ai;

use App\Models\AiPlanAuditLog;
use App\Models\AiRecommendation;
use App\Models\Exercise;
use App\Models\User;
use App\Models\WorkoutRoutine;
use App\Services\Ai\Baseline\BaselineConfigLoader;
use App\Services\Ai\Baseline\EntityResolver;
use App\Services\Ai\Baseline\TrainingLevelAssessor;
use App\Services\Ai\Baseline\VerifiedFallbackTemplateProvider;
use App\Services\Ai\Baseline\VolumeAndTimeCalculator;
use App\Services\Ai\Baseline\WorkoutPlanValidator;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response as HttpResponse;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Opis\JsonSchema\Errors\ErrorFormatter;
use Opis\JsonSchema\Validator as JsonSchemaValidator;

class AiOrchestrationService
{
    private const PROMPT_VERSION = 'v2.0.1-scaler';

    private const DAY_MAP = [
        'thứ 2' => 'monday',
        'thu 2' => 'monday',
        'monday' => 'monday',
        'thứ 3' => 'tuesday',
        'thu 3' => 'tuesday',
        'tuesday' => 'tuesday',
        'thứ 4' => 'wednesday',
        'thu 4' => 'wednesday',
        'wednesday' => 'wednesday',
        'thứ 5' => 'thursday',
        'thu 5' => 'thursday',
        'thursday' => 'thursday',
        'thứ 6' => 'friday',
        'thu 6' => 'friday',
        'friday' => 'friday',
        'thứ 7' => 'saturday',
        'thu 7' => 'saturday',
        'saturday' => 'saturday',
        'chủ nhật' => 'sunday',
        'chu nhat' => 'sunday',
        'sunday' => 'sunday',
    ];

    private BaselineConfigLoader $config;
    private TrainingLevelAssessor $levelAssessor;
    private VolumeAndTimeCalculator $calculator;
    private WorkoutPlanValidator $validator;
    private VerifiedFallbackTemplateProvider $fallbackProvider;

    public function __construct(
        ?BaselineConfigLoader $config = null,
        ?TrainingLevelAssessor $levelAssessor = null,
        ?WorkoutPlanValidator $validator = null,
        ?VolumeAndTimeCalculator $calculator = null,
        ?VerifiedFallbackTemplateProvider $fallbackProvider = null
    ) {
        $this->config = $config ?? new BaselineConfigLoader();
        $this->levelAssessor = $levelAssessor ?? new TrainingLevelAssessor();
        $this->calculator = $calculator ?? new VolumeAndTimeCalculator($this->config);
        $this->validator = $validator ?? new WorkoutPlanValidator($this->config, $this->calculator);
        $this->fallbackProvider = $fallbackProvider ?? new VerifiedFallbackTemplateProvider($this->config, $this->calculator);
    }

    /**
     * Generate a 7-day workout plan via Baseline v2.0.1 LLM Scaler with 3-layer validation,
     * feedback-injected retry (max 2), per-attempt audit logging, and verified static fallback.
     */
    public function generateWorkoutPlan(
        User $user,
        array $options = [],
        ?string $idempotencyKey = null,
        ?string $existingRecommendationId = null
    ): array {
        $startTime = microtime(true);
        $requestId = (string) Str::uuid();
        $prefs = is_array($user->workout_preferences) ? $user->workout_preferences : [];
        $mergedOptions = array_merge($prefs, array_filter($options, fn ($v) => $v !== null));

        $levelInfo = $this->levelAssessor->assess($user, $mergedOptions);
        $userLevel = $levelInfo['user_level'];
        $confidence = $levelInfo['assessment_confidence'];

        $goalMode = $this->resolveGoalMode($mergedOptions);
        $availableEquipment = $this->resolveAvailableEquipment($mergedOptions);
        $injuryExclusions = WorkoutPlanRuleEngine::normalizeInjuries(
            (array) ($mergedOptions['injury_exclusions'] ?? $mergedOptions['injuries'] ?? [])
        );
        $hardTimeLimitMin = (int) ($mergedOptions['hard_session_time_limit_min'] ?? $mergedOptions['duration_minutes'] ?? 60);
        $medicalDisclaimer = $this->buildMedicalDisclaimer($injuryExclusions);

        $context = [
            'age' => $user->birth_date ? (int) $user->birth_date->diffInYears(now()) : 25,
            'gender' => $user->gender ?? 'male',
            'goal' => $mergedOptions['goal'] ?? $user->goal ?? 'gain_muscle',
            'goal_mode' => $goalMode,
            'activity_level' => $user->activity_level ?? 'moderate',
            'weight_kg' => (float) ($user->weight_kg ?? 70.0),
            'height_cm' => (float) ($user->height_cm ?? 175.0),
            'experience' => $userLevel,
            'user_level' => $userLevel,
            'assessment_confidence' => $confidence,
            'split_type' => $mergedOptions['split_type'] ?? 'auto',
            'days_per_week' => (int) ($mergedOptions['days_per_week'] ?? 4),
            'duration_minutes' => $hardTimeLimitMin,
            'hard_session_time_limit_min' => $hardTimeLimitMin,
            'equipment' => $mergedOptions['equipment'] ?? 'all',
            'available_equipment' => $availableEquipment,
            'focus_muscles' => $mergedOptions['focus_muscles'] ?? [],
            'injuries' => $injuryExclusions,
            'injury_exclusions' => $injuryExclusions,
            'target_days' => $mergedOptions['target_days'] ?? null,
        ];

        $v2UserProfile = [
            'user_level' => $userLevel,
            'assessment_confidence' => $confidence,
            'goal_mode' => $goalMode,
            'available_equipment' => $availableEquipment,
            'injury_exclusions' => $injuryExclusions,
            'hard_session_time_limit_min' => $hardTimeLimitMin,
        ];

        $autoSave = filter_var($options['auto_save'] ?? false, FILTER_VALIDATE_BOOLEAN);
        $safePool = $this->selectVerifiedSafePool($v2UserProfile);
        $catalog = $safePool->map(fn (Exercise $ex) => $ex->toBaselineCatalogItem())->all();

        $apiKey = (string) config('ai.api_key', '');
        $baseUrl = rtrim((string) config('ai.base_url', 'https://api.openai.com/v1'), '/');
        $model = (string) config('ai.model', 'gpt-4o-mini');

        if ($apiKey === '' || $safePool->isEmpty()) {
            $reason = $apiKey === '' ? 'AI_KEY_NOT_CONFIGURED' : 'NO_SAFE_VERIFIED_EXERCISES';

            return $this->fallbackAndRecord(
                user: $user,
                context: $context,
                v2UserProfile: $v2UserProfile,
                safePool: $safePool,
                catalog: $catalog,
                requestId: $requestId,
                attemptNumber: 1,
                idempotencyKey: $idempotencyKey,
                startTime: $startTime,
                reason: $reason,
                medicalDisclaimer: $medicalDisclaimer,
                autoSave: $autoSave,
                existingRecommendationId: $existingRecommendationId
            );
        }

        $endpoint = str_ends_with($baseUrl, '/chat/completions') ? $baseUrl : "{$baseUrl}/chat/completions";
        $maxRetries = (int) $this->config->get('retry_policy.max_retries', 2);
        $maxAttempts = $maxRetries + 1;
        $injectFeedback = (bool) $this->config->get('retry_policy.inject_failed_reasons_into_prompt', true);
        $timeoutSec = (int) config('ai.timeout', 30);
        $reasoningEffort = trim((string) config('ai.reasoning_effort', ''));

        $lastFailedReasons = [];
        $lastRecoveryWarnings = [];
        $lastErrorReason = 'RETRY_EXHAUSTED';
        $lastErrorCode = 'RETRY_EXHAUSTED';
        $totalPromptTokens = 0;
        $totalCompletionTokens = 0;
        $lastAttempt = 0;

        for ($attempt = 1; $attempt <= $maxAttempts; $attempt++) {
            $lastAttempt = $attempt;
            $attemptPromptTokens = 0;
            $attemptCompletionTokens = 0;
            $llmLatencyMs = null;
            $judgeLatencyMs = null;
            $rawContentString = null;
            $llmStart = microtime(true);

            $retryFeedback = ($attempt > 1 && $injectFeedback)
                ? ['failed_reasons' => $lastFailedReasons, 'recovery_warnings' => $lastRecoveryWarnings]
                : [];

            $llmPayload = [
                'model' => $model,
                'temperature' => 0.2,
                'response_format' => ['type' => 'json_object'],
                'messages' => [
                    ['role' => 'system', 'content' => $this->buildSystemPrompt($goalMode, $userLevel, $hardTimeLimitMin)],
                    ['role' => 'user', 'content' => $this->buildUserPrompt($context, $safePool, $retryFeedback)],
                ],
            ];
            if ($reasoningEffort !== '') {
                $llmPayload['reasoning_effort'] = $reasoningEffort;
            }

            try {
                $response = $this->postLlmWithTransientRetry(
                    endpoint: $endpoint,
                    apiKey: $apiKey,
                    payload: $llmPayload,
                    timeoutSec: $timeoutSec,
                    startTime: $startTime
                );
                $llmLatencyMs = (int) round((microtime(true) - $llmStart) * 1000);

                if (!$response->successful()) {
                    $apiErr = $response->json('error.message') ?? $response->json('0.error.message');
                    $detail = is_string($apiErr) && $apiErr !== ''
                        ? Str::limit(trim($apiErr), 180)
                        : Str::limit(trim((string) $response->body()), 180);
                    $lastErrorCode = 'LLM_HTTP_' . $response->status();
                    $lastErrorReason = $lastErrorCode . ($detail !== '' ? ': ' . $detail : '');
                    Log::warning('LLM API HTTP failure', ['attempt' => $attempt, 'status' => $response->status()]);
                    $lastFailedReasons = [$lastErrorReason];
                    $this->persistErrorAttemptLog(
                        requestId: $requestId,
                        userId: $user->id,
                        v2UserProfile: $v2UserProfile,
                        attempt: $attempt,
                        reasons: [$lastErrorReason],
                        stageFailed: 'LLM_CALL',
                        errorCode: $lastErrorCode,
                        llmLatencyMs: $llmLatencyMs,
                        rawExcerpt: $this->truncateExcerpt((string) $response->body())
                    );
                    continue;
                }

                $pTok = $response->json('usage.prompt_tokens');
                $cTok = $response->json('usage.completion_tokens');
                $pTokInt = is_numeric($pTok) ? (int) $pTok : 0;
                $cTokInt = is_numeric($cTok) ? (int) $cTok : 0;
                $attemptPromptTokens += $pTokInt;
                $attemptCompletionTokens += $cTokInt;
                $totalPromptTokens += $pTokInt;
                $totalCompletionTokens += $cTokInt;

                $rawContent = $response->json('choices.0.message.content');
                $rawContentString = is_string($rawContent) ? $rawContent : (string) $response->body();
                $repairedJson = $this->repairJson(is_string($rawContent) ? $rawContent : null);
                $schemaErrors = $this->validateAgainstOpisSchema($repairedJson);

                if ($schemaErrors !== []) {
                    $lastErrorCode = 'LLM_JSON_SCHEMA_FAILED';
                    $lastErrorReason = 'LLM_JSON_SCHEMA_FAILED: ' . implode('; ', array_slice($schemaErrors, 0, 3));
                    $lastFailedReasons = $schemaErrors;
                    $this->persistErrorAttemptLog(
                        requestId: $requestId,
                        userId: $user->id,
                        v2UserProfile: $v2UserProfile,
                        attempt: $attempt,
                        reasons: $schemaErrors,
                        stageFailed: 'JSON_PARSE',
                        errorCode: $lastErrorCode,
                        llmLatencyMs: $llmLatencyMs,
                        promptTokens: $attemptPromptTokens > 0 ? $attemptPromptTokens : null,
                        completionTokens: $attemptCompletionTokens > 0 ? $attemptCompletionTokens : null,
                        rawExcerpt: $this->truncateExcerpt($rawContentString)
                    );
                    continue;
                }

                $parsed = json_decode($repairedJson, true);
                if (!is_array($parsed)) {
                    $lastErrorCode = 'LLM_JSON_DECODE_FAILED';
                    $lastErrorReason = $lastErrorCode;
                    $lastFailedReasons = [$lastErrorReason];
                    $this->persistErrorAttemptLog(
                        requestId: $requestId,
                        userId: $user->id,
                        v2UserProfile: $v2UserProfile,
                        attempt: $attempt,
                        reasons: $lastFailedReasons,
                        stageFailed: 'JSON_PARSE',
                        errorCode: $lastErrorCode,
                        llmLatencyMs: $llmLatencyMs,
                        promptTokens: $attemptPromptTokens > 0 ? $attemptPromptTokens : null,
                        completionTokens: $attemptCompletionTokens > 0 ? $attemptCompletionTokens : null,
                        rawExcerpt: $this->truncateExcerpt($rawContentString)
                    );
                    continue;
                }

                $validatorPayload = $this->buildValidatorPayload($parsed);
                $validation = $this->validator->validate(
                    $v2UserProfile,
                    $validatorPayload,
                    $catalog,
                    [
                        'request_id' => $requestId,
                        'attempt_number' => $attempt,
                        'retry_exhausted' => $attempt > $maxRetries,
                        'prompt_version' => self::PROMPT_VERSION,
                        'skip_quality_scoring' => true,
                    ]
                );

                if ($validation['action_taken'] !== 'HARD_GATES_PASS') {
                    $errCode = $validation['data_integrity_status'] === 'FAIL'
                        ? 'DATA_INTEGRITY_FAIL'
                        : 'SAFETY_FAIL';
                    $validation['stage_failed'] = 'SAFETY';
                    $validation['error_code'] = $errCode;
                    $validation['llm_latency_ms'] = $llmLatencyMs;
                    $validation['prompt_tokens'] = $attemptPromptTokens > 0 ? $attemptPromptTokens : null;
                    $validation['completion_tokens'] = $attemptCompletionTokens > 0 ? $attemptCompletionTokens : null;
                    $validation['raw_response_excerpt'] = $this->truncateExcerpt($rawContentString);

                    AiPlanAuditLog::fromValidationResult($validation, $user->id);

                    $lastFailedReasons = (array) ($validation['failed_reasons'] ?? []);
                    $lastRecoveryWarnings = (array) ($validation['recovery_warnings'] ?? []);
                    $lastErrorCode = $errCode;
                    $lastErrorReason = $validation['action_taken'] . ': ' . implode('; ', array_slice($lastFailedReasons, 0, 3));
                    continue;
                }

                // Layer 1 + Data Integrity passed -> invoke LLM-as-Judge
                $judgeModel = (string) config('ai.judge_model', $model);
                $judgeResult = $this->callLlmJudgeWithRetry(
                    endpoint: $endpoint,
                    apiKey: $apiKey,
                    judgeModel: $judgeModel,
                    timeoutSec: $timeoutSec,
                    reasoningEffort: $reasoningEffort,
                    userProfile: $v2UserProfile,
                    validatorPayload: $validatorPayload,
                    metrics: (array) ($validation['metrics'] ?? [])
                );

                $attemptPromptTokens += $judgeResult['prompt_tokens'];
                $attemptCompletionTokens += $judgeResult['completion_tokens'];
                $totalPromptTokens += $judgeResult['prompt_tokens'];
                $totalCompletionTokens += $judgeResult['completion_tokens'];
                $judgeLatencyMs = $judgeResult['latency_ms'];

                if (!$judgeResult['ok']) {
                    $lastErrorCode = $judgeResult['error_code'];
                    $lastErrorReason = $lastErrorCode . ': ' . $judgeResult['error_message'];
                    $lastFailedReasons = [$lastErrorReason];
                    $lastRecoveryWarnings = [];

                    $validation['action_taken'] = $attempt <= $maxRetries ? 'RETRY' : 'FALLBACK';
                    $validation['stage_failed'] = 'JUDGE';
                    $validation['error_code'] = $lastErrorCode;
                    $validation['failed_reasons'] = [$lastErrorReason];
                    $validation['llm_latency_ms'] = $llmLatencyMs;
                    $validation['judge_latency_ms'] = $judgeLatencyMs;
                    $validation['prompt_tokens'] = $attemptPromptTokens > 0 ? $attemptPromptTokens : null;
                    $validation['completion_tokens'] = $attemptCompletionTokens > 0 ? $attemptCompletionTokens : null;
                    $validation['judge_model'] = $judgeModel;
                    $validation['raw_response_excerpt'] = $this->truncateExcerpt($judgeResult['raw_excerpt'] ?? $rawContentString);

                    AiPlanAuditLog::fromValidationResult($validation, $user->id);
                    continue;
                }

                $weights = $this->config->qualityWeights();
                $w1 = (float) ($weights['volume_and_track_alignment'] ?? 0.4);
                $w2 = (float) ($weights['structure_and_sub_muscle_coverage'] ?? 0.3);
                $w3 = (float) ($weights['recovery_and_time'] ?? 0.3);
                $scores = $judgeResult['scores'];
                $s1 = (float) $scores['volume_and_track_alignment']['score'];
                $s2 = (float) $scores['structure_and_sub_muscle_coverage']['score'];
                $s3 = (float) $scores['recovery_and_time']['score'];
                $totalScore = round(($w1 * $s1) + ($w2 * $s2) + ($w3 * $s3), 2);
                $scoreBreakdown = [
                    'volume_and_track_alignment' => round($s1, 2),
                    'structure_and_sub_muscle_coverage' => round($s2, 2),
                    'recovery_and_time' => round($s3, 2),
                ];

                $threshold = $this->config->calibratedAcceptThreshold() ?? 90.0;
                $validation['program_quality_score'] = $totalScore;
                $validation['score_breakdown'] = $scoreBreakdown;
                $validation['llm_latency_ms'] = $llmLatencyMs;
                $validation['judge_latency_ms'] = $judgeLatencyMs;
                $validation['prompt_tokens'] = $attemptPromptTokens > 0 ? $attemptPromptTokens : null;
                $validation['completion_tokens'] = $attemptCompletionTokens > 0 ? $attemptCompletionTokens : null;
                $validation['judge_model'] = $judgeModel;
                $validation['judge_score_json'] = $scores;
                $validation['judge_rationale'] = $judgeResult['overall_rationale'];

                if ($totalScore >= $threshold) {
                    $validation['action_taken'] = 'ACCEPT';
                    $validation['stage_failed'] = null;
                    $validation['error_code'] = null;
                    $validation['raw_response_excerpt'] = null;

                    AiPlanAuditLog::fromValidationResult($validation, $user->id);

                    $adaptedPlan = $this->adaptValidatedPlanToApiResponse(
                        parsed: $parsed,
                        safePool: $safePool,
                        validation: $validation,
                        goalMode: $goalMode,
                        medicalDisclaimer: $medicalDisclaimer,
                        attempts: $attempt,
                        usedFallback: false
                    );

                    $latencyMs = (int) round((microtime(true) - $startTime) * 1000);
                    $recommendation = $this->persistRecommendation($existingRecommendationId, [
                        'user_id' => $user->id,
                        'type' => 'exercise_plan',
                        'input_context_json' => $context,
                        'output_json' => $adaptedPlan,
                        'model_used' => $model,
                        'prompt_tokens' => $totalPromptTokens > 0 ? $totalPromptTokens : null,
                        'completion_tokens' => $totalCompletionTokens > 0 ? $totalCompletionTokens : null,
                        'latency_ms' => $latencyMs,
                        'status' => 'success',
                        'fallback_reason' => null,
                        'idempotency_key' => $idempotencyKey,
                    ]);

                    AiPlanAuditLog::where('request_id', $requestId)
                        ->update(['ai_recommendation_id' => $recommendation->id]);

                    return $autoSave ? $this->attachSavedRoutine($user, $adaptedPlan) : $adaptedPlan;
                }

                $penalties = [
                    "volume_and_track_alignment ({$s1}): {$scores['volume_and_track_alignment']['rationale']}",
                    "structure_and_sub_muscle_coverage ({$s2}): {$scores['structure_and_sub_muscle_coverage']['rationale']}",
                    "recovery_and_time ({$s3}): {$scores['recovery_and_time']['rationale']}",
                ];
                $validation['action_taken'] = $attempt <= $maxRetries ? 'RETRY' : 'FALLBACK';
                $validation['stage_failed'] = 'THRESHOLD';
                $validation['error_code'] = 'QUALITY_BELOW_THRESHOLD';
                $validation['failed_reasons'] = $penalties;
                $validation['raw_response_excerpt'] = $this->truncateExcerpt($rawContentString);

                AiPlanAuditLog::fromValidationResult($validation, $user->id);

                $lastFailedReasons = $penalties;
                $lastRecoveryWarnings = [];
                $lastErrorCode = 'QUALITY_BELOW_THRESHOLD';
                $lastErrorReason = "QUALITY_BELOW_THRESHOLD ({$totalScore} < {$threshold})";
            } catch (\Throwable $e) {
                $llmLatencyMs = $llmLatencyMs ?? (int) round((microtime(true) - $llmStart) * 1000);
                Log::warning('AI Generation Error: ' . $e->getMessage(), ['attempt' => $attempt]);
                $detail = Str::limit(trim($e->getMessage()), 180);
                $lastErrorCode = $this->isTimeoutException($e) ? 'LLM_TIMEOUT' : 'LLM_EXCEPTION';
                $lastErrorReason = $lastErrorCode . ': ' . ($detail !== '' ? $detail : class_basename($e));
                $lastFailedReasons = [$lastErrorReason];
                $this->persistErrorAttemptLog(
                    requestId: $requestId,
                    userId: $user->id,
                    v2UserProfile: $v2UserProfile,
                    attempt: $attempt,
                    reasons: [$lastErrorReason],
                    stageFailed: 'LLM_CALL',
                    errorCode: $lastErrorCode,
                    llmLatencyMs: $llmLatencyMs,
                    promptTokens: $attemptPromptTokens > 0 ? $attemptPromptTokens : null,
                    completionTokens: $attemptCompletionTokens > 0 ? $attemptCompletionTokens : null,
                    rawExcerpt: $this->truncateExcerpt($rawContentString)
                );
            }
        }

        return $this->fallbackAndRecord(
            user: $user,
            context: $context,
            v2UserProfile: $v2UserProfile,
            safePool: $safePool,
            catalog: $catalog,
            requestId: $requestId,
            attemptNumber: max(1, $lastAttempt),
            idempotencyKey: $idempotencyKey,
            startTime: $startTime,
            reason: $lastErrorReason,
            medicalDisclaimer: $medicalDisclaimer,
            autoSave: $autoSave,
            promptTokens: $totalPromptTokens > 0 ? $totalPromptTokens : null,
            completionTokens: $totalCompletionTokens > 0 ? $totalCompletionTokens : null,
            errorCode: $lastErrorCode,
            existingRecommendationId: $existingRecommendationId
        );
    }

    /**
     * Load ONLY taxonomy_verified exercises (unless none exist in a minimal test DB) and apply
     * strict hard constraints with ZERO bypass.
     *
     * @param array<string, mixed> $v2UserProfile
     * @return Collection<int, Exercise>
     */
    private function selectVerifiedSafePool(array $v2UserProfile): Collection
    {
        $query = Exercise::query()->where('status', 'active');
        $hasCurated = (clone $query)->where('taxonomy_verified', true)->exists();
        if ($hasCurated) {
            $query->where('taxonomy_verified', true);
        }

        $pool = $query
            ->orderByDesc('has_pose_check')
            ->orderBy('external_id')
            ->get();

        $resolver = new EntityResolver([]);

        return $pool->filter(function (Exercise $ex) use ($resolver, $v2UserProfile): bool {
            return $resolver->checkHardConstraints($ex->toBaselineCatalogItem(), $v2UserProfile) === null;
        })->values();
    }

    /**
     * Validate decoded JSON object against strict Baseline v2.0.1 schema via opis/json-schema.
     *
     * @return list<string>
     */
    private function validateAgainstOpisSchema(string $repairedJson): array
    {
        $decodedObj = json_decode($repairedJson, false);
        if (!is_object($decodedObj)) {
            return ['schema_error: root payload must be a JSON object'];
        }

        $schema = json_decode((string) json_encode([
            'type' => 'object',
            'required' => ['plan_name', 'split_type', 'split_label', 'rationale', 'days_per_week', 'sessions'],
            'properties' => [
                'plan_name' => ['type' => 'string', 'minLength' => 1, 'maxLength' => 150],
                'split_type' => ['type' => 'string', 'minLength' => 1, 'maxLength' => 50],
                'split_label' => ['type' => 'string', 'minLength' => 1, 'maxLength' => 100],
                'rationale' => ['type' => 'string', 'minLength' => 1],
                'duration_weeks' => ['type' => 'integer', 'minimum' => 1, 'maximum' => 16],
                'days_per_week' => ['type' => 'integer', 'minimum' => 1, 'maximum' => 7],
                'sessions' => [
                    'type' => 'array',
                    'minItems' => 7,
                    'maxItems' => 7,
                    'items' => [
                        'type' => 'object',
                        'required' => ['day_of_week', 'is_rest', 'session_title', 'focus_area', 'estimated_duration_min', 'exercises'],
                        'properties' => [
                            'day_of_week' => ['type' => 'string', 'minLength' => 1],
                            'is_rest' => ['type' => 'boolean'],
                            'session_title' => ['type' => 'string', 'minLength' => 1],
                            'focus_area' => ['type' => 'string', 'minLength' => 1],
                            'estimated_duration_min' => ['type' => 'integer', 'minimum' => 0, 'maximum' => 240],
                            'exercises' => [
                                'type' => 'array',
                                'items' => [
                                    'type' => 'object',
                                    'required' => ['exercise_id', 'exercise_name', 'goal_track', 'sets', 'rep_range', 'target_rir', 'rest_seconds'],
                                    'properties' => [
                                        'exercise_id' => ['type' => ['string', 'null']],
                                        'exercise_name' => ['type' => 'string', 'minLength' => 1],
                                        'goal_track' => ['type' => 'string', 'enum' => ['hypertrophy', 'strength']],
                                        'sets' => ['type' => 'integer', 'minimum' => 1, 'maximum' => 20],
                                        'rep_range' => [
                                            'type' => 'array',
                                            'minItems' => 2,
                                            'maxItems' => 2,
                                            'items' => ['type' => 'integer', 'minimum' => 1, 'maximum' => 50],
                                        ],
                                        'target_rir' => ['type' => 'number', 'minimum' => 0, 'maximum' => 6],
                                        'rest_seconds' => ['type' => 'integer', 'minimum' => 15, 'maximum' => 600],
                                        'load_percent_1rm' => ['type' => ['number', 'null']],
                                        'notes' => ['type' => ['string', 'null']],
                                    ],
                                ],
                            ],
                        ],
                    ],
                ],
            ],
        ]), false);

        $validator = new JsonSchemaValidator();
        $result = $validator->validate($decodedObj, $schema);

        if ($result->isValid()) {
            return [];
        }

        $formatted = (new ErrorFormatter())->format($result->error());
        $errors = [];
        foreach ($formatted as $path => $messages) {
            foreach ((array) $messages as $msg) {
                $errors[] = "schema_error ({$path}): {$msg}";
            }
        }

        return $errors !== [] ? $errors : ['schema_error: invalid LLM JSON structure'];
    }

    /**
     * Convert 7-day LLM JSON into WorkoutPlanValidator's active-session payload.
     *
     * @param array<string, mixed> $parsed
     * @return array<string, mixed>
     */
    private function buildValidatorPayload(array $parsed): array
    {
        $activeSessions = [];
        foreach ((array) ($parsed['sessions'] ?? []) as $idx => $session) {
            if (!empty($session['is_rest'])) {
                continue;
            }
            $activeSessions[] = [
                'day' => $idx + 1,
                'focus' => (string) ($session['focus_area'] ?? $session['session_title'] ?? 'Session'),
                'exercises' => (array) ($session['exercises'] ?? []),
            ];
        }

        return ['sessions' => $activeSessions];
    }

    /**
     * Adapt validated v2 plan to backward-compatible 7-day API response with v2 fields attached.
     *
     * @param array<string, mixed> $parsed
     * @param Collection<int, Exercise> $safePool
     * @param array<string, mixed> $validation
     * @return array<string, mixed>
     */
    private function adaptValidatedPlanToApiResponse(
        array $parsed,
        Collection $safePool,
        array $validation,
        string $goalMode,
        ?string $medicalDisclaimer,
        int $attempts,
        bool $usedFallback
    ): array {
        $byExternalId = $safePool->keyBy(fn (Exercise $ex) => (string) ($ex->external_id ?: $ex->id));
        $byUuid = $safePool->keyBy('id');
        $byName = $safePool->keyBy(fn (Exercise $ex) => EntityResolver::normalizeText((string) $ex->name));
        $sessionTimes = (array) ($validation['metrics']['session_times'] ?? []);
        $activeTimeCursor = 0;

        $defaults = $this->config->estimatedTimeDefaults();
        $setDuration = (int) ($defaults['working_set_duration_seconds'] ?? 45);

        $sessions = [];
        foreach ((array) ($parsed['sessions'] ?? []) as $session) {
            $isRest = (bool) ($session['is_rest'] ?? false);
            if ($isRest) {
                $sessions[] = [
                    'day_of_week' => (string) $session['day_of_week'],
                    'is_rest' => true,
                    'session_title' => (string) $session['session_title'],
                    'focus_area' => (string) $session['focus_area'],
                    'estimated_duration_min' => 0,
                    'exercises' => [],
                ];
                continue;
            }

            $calcTime = $sessionTimes[$activeTimeCursor] ?? null;
            $activeTimeCursor++;

            $exercises = [];
            foreach ((array) ($session['exercises'] ?? []) as $item) {
                $matched = $this->matchPoolExercise($item, $byExternalId, $byUuid, $byName);
                $hasAi = (bool) ($matched?->has_pose_check ?? $matched?->has_ai_check ?? false);

                $repRange = (array) ($item['rep_range'] ?? [8, 12]);
                $minRep = (int) ($repRange[0] ?? 8);
                $maxRep = (int) ($repRange[1] ?? 12);
                $targetRir = isset($item['target_rir']) ? (float) $item['target_rir'] : 2.0;
                $sets = (int) ($item['sets'] ?? 3);
                $restSeconds = (int) ($item['rest_seconds'] ?? 90);

                $exercises[] = [
                    // Legacy client fields (UUID exercise_id, string reps, rpe)
                    'exercise_id' => $matched?->id ?? $item['exercise_id'],
                    'exercise_name' => $matched?->name ?? trim((string) $item['exercise_name']),
                    'target_muscle' => $matched?->primary_muscles[0] ?? $matched?->target_muscle ?? $matched?->muscle_group,
                    'equipment' => $matched?->equipment_slug ?? $matched?->equipment,
                    'gif_url' => $matched?->gif_url,
                    'has_pose_check' => $hasAi,
                    'has_ai_check' => $hasAi,
                    'sets' => $sets,
                    'reps' => $minRep === $maxRep ? "{$minRep} reps" : "{$minRep}-{$maxRep} reps",
                    'rpe' => round(10.0 - $targetRir, 1),
                    'rest_seconds' => $restSeconds,
                    'notes' => isset($item['notes']) ? (string) $item['notes'] : null,
                    // Baseline v2.0.1 fields
                    'external_id' => $matched?->external_id ?: ($item['external_id'] ?? $item['exercise_id']),
                    'goal_track' => (string) ($item['goal_track'] ?? 'hypertrophy'),
                    'rep_range' => [$minRep, $maxRep],
                    'target_rir' => $targetRir,
                    'load_percent_1rm' => $item['load_percent_1rm'] ?? null,
                    'estimated_duration_seconds' => $sets * ($setDuration + $restSeconds),
                ];
            }

            $estMin = is_array($calcTime) && isset($calcTime['total_minutes'])
                ? (int) round((float) $calcTime['total_minutes'])
                : (int) ($session['estimated_duration_min'] ?? 60);

            $sessions[] = [
                'day_of_week' => (string) $session['day_of_week'],
                'is_rest' => false,
                'session_title' => (string) $session['session_title'],
                'focus_area' => (string) $session['focus_area'],
                'estimated_duration_min' => $estMin,
                'exercises' => $exercises,
            ];
        }

        return [
            'plan_id' => 'ai-plan-' . time(),
            'plan_name' => Str::limit((string) $parsed['plan_name'], 150, ''),
            'split_type' => Str::limit((string) $parsed['split_type'], 50, ''),
            'split_label' => Str::limit((string) $parsed['split_label'], 100, ''),
            'rationale' => (string) $parsed['rationale'],
            'duration_weeks' => (int) ($parsed['duration_weeks'] ?? 4),
            'days_per_week' => (int) $parsed['days_per_week'],
            'goal_mode' => $goalMode,
            'sessions' => $sessions,
            'medical_disclaimer' => $medicalDisclaimer,
            'validation_summary' => [
                'request_id' => $validation['request_id'],
                'baseline_version' => $validation['baseline_version'],
                'action_taken' => $usedFallback ? 'FALLBACK' : $validation['action_taken'],
                'safety_status' => $validation['safety_status'],
                'data_integrity_status' => $validation['data_integrity_status'],
                'program_quality_score' => $validation['program_quality_score'],
                'score_breakdown' => $validation['score_breakdown'],
                'attempts' => $attempts,
                'used_fallback' => $usedFallback,
                'recovery_warnings' => $validation['recovery_warnings'],
                'needs_review' => $validation['needs_review'],
            ],
        ];
    }

    private function matchPoolExercise(
        array $item,
        Collection $byExternalId,
        Collection $byUuid,
        Collection $byName
    ): ?Exercise {
        $rawId = isset($item['exercise_id']) ? trim((string) $item['exercise_id']) : '';
        if ($rawId !== '') {
            if ($byExternalId->has($rawId)) {
                return $byExternalId->get($rawId);
            }
            if (ctype_digit($rawId) && strlen($rawId) < 4) {
                $padded = str_pad($rawId, 4, '0', STR_PAD_LEFT);
                if ($byExternalId->has($padded)) {
                    return $byExternalId->get($padded);
                }
            }
            if ($byUuid->has($rawId)) {
                return $byUuid->get($rawId);
            }
        }

        $normName = EntityResolver::normalizeText((string) ($item['exercise_name'] ?? ''));
        if ($normName !== '' && $byName->has($normName)) {
            return $byName->get($normName);
        }

        return null;
    }

    /**
     * Send LLM HTTP POST and absorb a single transient 429/503 without consuming a validation retry.
     *
     * @param array<string, mixed> $payload
     */
    private function postLlmWithTransientRetry(
        string $endpoint,
        string $apiKey,
        array $payload,
        int $timeoutSec,
        float $startTime
    ): HttpResponse {
        $response = Http::timeout($timeoutSec)
            ->withToken($apiKey)
            ->post($endpoint, $payload);

        if (in_array($response->status(), [429, 503], true) && (microtime(true) - $startTime) < max(45.0, $timeoutSec * 2.0)) {
            Log::warning('LLM transient HTTP error, performing single backoff retry', [
                'status' => $response->status(),
                'elapsed_sec' => round(microtime(true) - $startTime, 2),
            ]);

            if (!app()->runningUnitTests()) {
                usleep(1_500_000);
            }

            $response = Http::timeout($timeoutSec)
                ->withToken($apiKey)
                ->post($endpoint, $payload);
        }

        return $response;
    }

    /**
     * Compute realistic per-session exercise/set/rest budget matching VolumeAndTimeCalculator math.
     *
     * @return array{hard_limit_min: int, recommended_exercises: int, max_total_sets_per_session: int, recommended_rest_hypertrophy_sec: int, recommended_rest_strength_sec: int}
     */
    private function computeSessionTimeBudget(int $hardTimeLimitMin): array
    {
        $defaults = $this->config->estimatedTimeDefaults();
        $warmupSec = (int) ($defaults['warmup_seconds'] ?? 600);
        $setDurationSec = (int) ($defaults['working_set_duration_seconds'] ?? 45);
        $transitionSec = (int) ($defaults['transition_seconds_per_exercise'] ?? 90);

        $recommendedExercises = $hardTimeLimitMin <= 45 ? 4 : ($hardTimeLimitMin <= 65 ? 5 : 6);
        $restStrength = $hardTimeLimitMin <= 60 ? 150 : 180;
        $restHypertrophy = $hardTimeLimitMin <= 60 ? 75 : 90;
        // Conservative mix (~25% strength sets @ 150-180s + ~75% hypertrophy sets @ 90s ceiling)
        $avgSetSec = (int) round($setDurationSec + (0.25 * max($restStrength, 165)) + (0.75 * max($restHypertrophy, 90)));

        $budgetSec = max(600, ($hardTimeLimitMin * 60) - $warmupSec - ($recommendedExercises * $transitionSec));
        $maxSets = max(6, (int) floor($budgetSec / max(90, $avgSetSec)));

        return [
            'hard_limit_min' => $hardTimeLimitMin,
            'recommended_exercises' => $recommendedExercises,
            'max_total_sets_per_session' => $maxSets,
            'recommended_rest_hypertrophy_sec' => $restHypertrophy,
            'recommended_rest_strength_sec' => $restStrength,
        ];
    }

    /**
     * Compute effective weekly MEV/MRV bounds (scaled for <= tight session time limits).
     *
     * @return array<string, array{mev: int, mrv: int}>
     */
    private function effectiveMevTable(string $userLevel, int $hardTimeLimitMin): array
    {
        $landmarks = $this->config->volumeLandmarksForLevel($userLevel);
        $rubric = $this->config->qualityRubric();
        $c1Cfg = (array) ($rubric['volume_and_track_alignment'] ?? []);
        $tightThreshold = (int) ($c1Cfg['tight_session_time_threshold_min'] ?? 60);
        $tightScale = (float) ($c1Cfg['tight_session_mev_scale_factor'] ?? 0.75);
        $isTightSession = $hardTimeLimitMin <= $tightThreshold;

        $table = [];
        foreach ($landmarks as $muscle => $lm) {
            $mev = (int) ($lm['mev'] ?? 0);
            $effectiveMev = $isTightSession ? max(3, (int) round($mev * $tightScale)) : $mev;
            $table[(string) $muscle] = [
                'mev' => $effectiveMev,
                'mrv' => (int) ($lm['mrv'] ?? 99),
            ];
        }

        return $table;
    }

    private function buildSystemPrompt(string $goalMode, string $userLevel, int $hardTimeLimitMin = 60): string
    {
        $levelProfile = $this->config->levelProfile($userLevel);
        $mevTable = $this->effectiveMevTable($userLevel, $hardTimeLimitMin);

        $mevSummary = [];
        foreach ($mevTable as $muscle => $bounds) {
            $mevSummary[] = "{$muscle}: MEV={$bounds['mev']}, MRV={$bounds['mrv']}";
        }
        $mevText = implode('; ', $mevSummary);
        $maxSessionSets = (int) ($levelProfile['max_sets_per_muscle_per_session'] ?? 10);
        $strRir = (array) ($levelProfile['default_rir_strength'] ?? [2, 4]);
        $hypRir = (array) ($levelProfile['default_rir_hypertrophy'] ?? [2, 3]);
        $budget = $this->computeSessionTimeBudget($hardTimeLimitMin);

        return "You are the FitTrack AI Workout Scaler (Baseline v2.0.1).
ROLE: You are a SCALER, NOT a creator. You MUST select exercises ONLY from the provided Verified Exercise Catalog and copy their exact 4-digit exercise_id (preserving leading zeros like \"0025\", NOT \"25\" or \"582\") and exact exercise_name.
GOAL MODE: {$goalMode} | USER LEVEL: {$userLevel} | MAX SETS/MUSCLE/SESSION: {$maxSessionSets}
WEEKLY VOLUME TARGETS ({$userLevel}): {$mevText}
SESSION TIME & SET BUDGET ({$budget['hard_limit_min']} min HARD LIMIT): Target ~{$budget['recommended_exercises']} exercises and NEVER exceed {$budget['max_total_sets_per_session']} total sets per active session (rest_seconds ~{$budget['recommended_rest_strength_sec']}s for strength, {$budget['recommended_rest_hypertrophy_sec']}-90s for hypertrophy). Validator computes: 600s + sum(sets * (45s + rest_seconds)) + 90s * exercises.

PROGRAMMING RULES:
- For 'hybrid' mode: place 1-2 heavy 'strength' compound lifts FIRST in each active session (rep_range [3,5] or [4,6], target_rir {$strRir[0]}-{$strRir[1]}, rest_seconds {$budget['recommended_rest_strength_sec']}-180), followed by 'hypertrophy' accessory exercises (rep_range [8,12] or [10,15], target_rir {$hypRir[0]}-{$hypRir[1]}, rest_seconds {$budget['recommended_rest_hypertrophy_sec']}-90).
- Direct sets for trained muscle groups must meet or exceed weekly MEV without exceeding MRV. Avoid exceeding 18 combined (direct+indirect) weekly sets for front_delts, biceps, or triceps.
- Never exceed the user's hard_session_time_limit_min ({$budget['hard_limit_min']} min) or {$budget['max_total_sets_per_session']} total sets per session.
- Respond ONLY with a valid JSON object matching this exact schema:
{
  \"plan_name\": \"string (max 150 chars)\",
  \"split_type\": \"full_body | upper_lower | ppl | bro_split | strength\",
  \"split_label\": \"string\",
  \"rationale\": \"string\",
  \"duration_weeks\": 4,
  \"days_per_week\": 4,
  \"sessions\": [
    {
      \"day_of_week\": \"Thứ 2 | Thứ 3 | Thứ 4 | Thứ 5 | Thứ 6 | Thứ 7 | Chủ nhật\",
      \"is_rest\": false,
      \"session_title\": \"string\",
      \"focus_area\": \"string\",
      \"estimated_duration_min\": 60,
      \"exercises\": [
        {
          \"exercise_id\": \"exact 4-digit external_id from catalog e.g. 0025\",
          \"exercise_name\": \"exact canonical name from catalog\",
          \"goal_track\": \"strength | hypertrophy\",
          \"sets\": 3,
          \"rep_range\": [8, 12],
          \"target_rir\": 2,
          \"rest_seconds\": 90,
          \"notes\": \"short cue\"
        }
      ]
    }
  ]
}
- 'sessions' MUST contain exactly 7 items from 'Thứ 2' to 'Chủ nhật', with exactly days_per_week sessions having is_rest=false and rest days having exercises=[].";
    }

    /**
     * @param array<string, mixed> $context
     * @param Collection<int, Exercise> $safePool
     * @param array<string, mixed> $retryFeedback
     */
    private function buildUserPrompt(array $context, Collection $safePool, array $retryFeedback = []): string
    {
        $hardTimeLimitMin = (int) ($context['hard_session_time_limit_min'] ?? 60);
        $userLevel = (string) ($context['user_level'] ?? 'intermediate');
        $budget = $this->computeSessionTimeBudget($hardTimeLimitMin);
        $mevTable = $this->effectiveMevTable($userLevel, $hardTimeLimitMin);

        $mevChecklistLines = [];
        foreach ($mevTable as $muscle => $bounds) {
            $mevChecklistLines[] = "  * {$muscle}: effective_mev={$bounds['mev']}..mrv={$bounds['mrv']} direct weekly sets";
        }

        $catalogLines = $safePool->map(function (Exercise $ex): string {
            $id = (string) ($ex->external_id ?: $ex->id);
            $primaries = implode(',', (array) ($ex->primary_muscles ?? [$ex->target_muscle ?? $ex->muscle_group]));
            $secondaries = implode(',', (array) ($ex->secondary_muscles ?? []));
            $pattern = (string) ($ex->movement_pattern ?? 'compound');
            $eq = (string) ($ex->equipment_slug ?? $ex->equipment);

            return "- {$id} | {$ex->name} | {$pattern} | primary:{$primaries} | secondary:{$secondaries} | {$eq}";
        })->implode("\n");

        $prompt = "User Profile & Constraints:\n" . json_encode([
            'user_level' => $userLevel,
            'assessment_confidence' => $context['assessment_confidence'],
            'goal_mode' => $context['goal_mode'],
            'days_per_week' => $context['days_per_week'],
            'split_type' => $context['split_type'],
            'hard_session_time_limit_min' => $hardTimeLimitMin,
            'session_budget' => $budget,
            'available_equipment' => $context['available_equipment'],
            'injury_exclusions' => $context['injury_exclusions'],
            'target_days' => $context['target_days'],
        ], JSON_UNESCAPED_UNICODE);

        if (!empty($retryFeedback['failed_reasons']) || !empty($retryFeedback['recovery_warnings'])) {
            $prompt .= "\n\nPREVIOUS ATTEMPT FAILED VALIDATION — YOU MUST FIX ALL ISSUES BELOW:\n"
                . json_encode($retryFeedback, JSON_UNESCAPED_UNICODE);
        }

        $maxLimitSec = $hardTimeLimitMin * 60;
        $prompt .= "\n\nMANDATORY PRE-OUTPUT SELF-CHECKLIST (Verify mathematically BEFORE outputting JSON):\n"
            . "Effective Weekly Direct-Set Targets ({$userLevel}, {$hardTimeLimitMin}m limit):\n"
            . implode("\n", $mevChecklistLines) . "\n"
            . "- Rule 1 (Weekly MEV Sum — CRITICAL): Every muscle that appears as primary in ANY session MUST reach total weekly direct sets >= its effective_mev and <= mrv (example: if biceps effective_mev=5, schedule 3 sets on Upper A + 3 sets on Upper B = 6 >= 5; NEVER leave biceps/triceps/shoulders/chest at 3 or 4 sets if effective_mev >= 5). If time is tight, omit optional accessory muscles (e.g. calves, core) instead of leaving them under effective_mev.\n"
            . "- Rule 2 (Strict Track Rep Ranges): Every exercise with goal_track=\"strength\" MUST use rep_range inside [1, 6] (prefer [3, 5] or [4, 6]; NEVER [5, 8], [6, 8], or [8, 12]). Every exercise with goal_track=\"hypertrophy\" MUST use rep_range inside [6, 15] (prefer [8, 12] or [10, 15]).\n"
            . "- Rule 3 (Hybrid Structure & Sub-muscle Variety): Place 1-2 'compound' exercises with goal_track=\"strength\" FIRST in every active session, followed by 'hypertrophy' exercises. Use at least 2 distinct exercises/angles across the week for chest, back, and quads.\n"
            . "- Rule 4 (Time & Indirect Cap): Keep every active session <= {$budget['max_total_sets_per_session']} total sets and total calculated duration <= {$maxLimitSec}s; keep combined direct+indirect weekly sets <= 18 for front_delts, biceps, and triceps.\n"
            . "- Rule 5 (Exact Catalog IDs): Copy the exact 4-digit exercise_id (preserving leading zeros, e.g. \"0025\") and exact exercise_name from the catalog below.\n\n"
            . "Verified Safe Exercise Catalog ({$safePool->count()} exercises: id | name | pattern | primary | secondary | equipment):\n"
            . ($catalogLines !== '' ? $catalogLines : '(No eligible safe exercises available)');

        return $prompt;
    }

    private function fallbackAndRecord(
        User $user,
        array $context,
        array $v2UserProfile,
        Collection $safePool,
        array $catalog,
        string $requestId,
        int $attemptNumber,
        ?string $idempotencyKey,
        float $startTime,
        string $reason,
        ?string $medicalDisclaimer,
        bool $autoSave,
        ?int $promptTokens = null,
        ?int $completionTokens = null,
        ?string $errorCode = null,
        ?string $existingRecommendationId = null
    ): array {
        $fallback = $this->fallbackProvider->generate($user, $context, $safePool);
        $hasEmptyActive = (bool) ($fallback['has_empty_active_session'] ?? false);
        unset($fallback['has_empty_active_session']);

        $validatorPayload = $this->buildValidatorPayload($fallback);
        // Translate UUID exercise_id back to external_id for WorkoutPlanValidator catalog matching
        foreach ($validatorPayload['sessions'] as &$s) {
            foreach ($s['exercises'] as &$ex) {
                $ex['exercise_id'] = (string) ($ex['external_id'] ?? $ex['exercise_id']);
            }
            unset($ex);
        }
        unset($s);

        $fallbackAuditAttempt = $attemptNumber + ($reason === 'AI_KEY_NOT_CONFIGURED' || $reason === 'NO_SAFE_VERIFIED_EXERCISES' ? 0 : 1);

        if ($hasEmptyActive || $safePool->isEmpty()) {
            $validation = [
                'timestamp' => gmdate('c'),
                'request_id' => $requestId,
                'user_level' => $v2UserProfile['user_level'],
                'assessment_confidence' => $v2UserProfile['assessment_confidence'],
                'goal_mode' => $v2UserProfile['goal_mode'],
                'prompt_version' => self::PROMPT_VERSION,
                'baseline_version' => $this->config->version(),
                'attempt_number' => $fallbackAuditAttempt,
                'safety_status' => 'PASS',
                'data_integrity_status' => 'PASS',
                'program_quality_score' => null,
                'score_breakdown' => [
                    'volume_and_track_alignment' => null,
                    'structure_and_sub_muscle_coverage' => null,
                    'recovery_and_time' => null,
                ],
                'action_taken' => 'NEEDS_REVIEW',
                'failed_reasons' => [$reason],
                'recovery_warnings' => [],
                'hallucinated_exercises' => [],
                'auto_substituted' => [],
                'needs_review' => [
                    [
                        'original' => 'safe_exercise_pool',
                        'reason' => 'Không đủ bài tập an toàn phù hợp đồng thời với thiết bị và giới hạn chấn thương đã khai báo.',
                    ],
                ],
                'error_code' => $errorCode ?? $reason,
            ];
            AiPlanAuditLog::fromValidationResult($validation, $user->id);
            $actionSummary = 'NEEDS_REVIEW';
        } else {
            $validation = $this->validator->validate(
                $v2UserProfile,
                $validatorPayload,
                $catalog,
                [
                    'request_id' => $requestId,
                    'attempt_number' => $fallbackAuditAttempt,
                    'retry_exhausted' => true,
                    'prompt_version' => self::PROMPT_VERSION,
                ]
            );
            $auditPayload = $validation;
            $auditPayload['action_taken'] = $validation['safety_status'] === 'FAIL' ? 'REJECT' : 'FALLBACK';
            $auditPayload['error_code'] = $errorCode ?? $reason;
            AiPlanAuditLog::fromValidationResult($auditPayload, $user->id);
            $actionSummary = $auditPayload['action_taken'];
        }

        $fallback['medical_disclaimer'] = $medicalDisclaimer;
        $fallback['validation_summary'] = [
            'request_id' => $requestId,
            'baseline_version' => $this->config->version(),
            'action_taken' => $actionSummary,
            'safety_status' => $validation['safety_status'],
            'data_integrity_status' => $validation['data_integrity_status'],
            'program_quality_score' => $validation['program_quality_score'],
            'score_breakdown' => $validation['score_breakdown'],
            'attempts' => $attemptNumber,
            'used_fallback' => true,
            'fallback_reason' => $reason,
            'recovery_warnings' => $validation['recovery_warnings'],
            'needs_review' => $validation['needs_review'],
        ];

        $latencyMs = (int) round((microtime(true) - $startTime) * 1000);

        $recommendation = $this->persistRecommendation($existingRecommendationId, [
            'user_id' => $user->id,
            'type' => 'exercise_plan',
            'input_context_json' => $context,
            'output_json' => $fallback,
            'model_used' => 'verified-static-fallback',
            'prompt_tokens' => $promptTokens,
            'completion_tokens' => $completionTokens,
            'latency_ms' => $latencyMs,
            'status' => 'fallback_used',
            'fallback_reason' => $reason,
            'idempotency_key' => $idempotencyKey,
        ]);

        AiPlanAuditLog::where('request_id', $requestId)
            ->update(['ai_recommendation_id' => $recommendation->id]);

        return $autoSave ? $this->attachSavedRoutine($user, $fallback) : $fallback;
    }

    /**
     * Create or update a recommendation row (supports both sync calls and async job placeholders).
     *
     * @param array<string, mixed> $attributes
     */
    private function persistRecommendation(?string $existingId, array $attributes): AiRecommendation
    {
        if ($existingId !== null) {
            $existing = AiRecommendation::find($existingId);
            if ($existing !== null) {
                $existing->update($attributes);
                return $existing;
            }
        }

        return AiRecommendation::create($attributes);
    }

    /**
     * @param array<string, mixed> $v2UserProfile
     * @param list<string> $reasons
     */
    private function persistErrorAttemptLog(
        string $requestId,
        string $userId,
        array $v2UserProfile,
        int $attempt,
        array $reasons,
        ?string $stageFailed = null,
        ?string $errorCode = null,
        ?int $llmLatencyMs = null,
        ?int $judgeLatencyMs = null,
        ?int $promptTokens = null,
        ?int $completionTokens = null,
        ?string $rawExcerpt = null
    ): void {
        AiPlanAuditLog::fromValidationResult([
            'timestamp' => gmdate('c'),
            'request_id' => $requestId,
            'user_level' => $v2UserProfile['user_level'],
            'assessment_confidence' => $v2UserProfile['assessment_confidence'],
            'goal_mode' => $v2UserProfile['goal_mode'],
            'prompt_version' => self::PROMPT_VERSION,
            'baseline_version' => $this->config->version(),
            'attempt_number' => $attempt,
            'safety_status' => 'PASS',
            'data_integrity_status' => 'PASS',
            'program_quality_score' => null,
            'score_breakdown' => [
                'volume_and_track_alignment' => null,
                'structure_and_sub_muscle_coverage' => null,
                'recovery_and_time' => null,
            ],
            'action_taken' => 'VALIDATION_ERROR',
            'failed_reasons' => $reasons,
            'recovery_warnings' => [],
            'hallucinated_exercises' => [],
            'auto_substituted' => [],
            'needs_review' => [],
            'stage_failed' => $stageFailed,
            'error_code' => $errorCode,
            'llm_latency_ms' => $llmLatencyMs,
            'judge_latency_ms' => $judgeLatencyMs,
            'prompt_tokens' => $promptTokens,
            'completion_tokens' => $completionTokens,
            'raw_response_excerpt' => $rawExcerpt,
        ], $userId);
    }

    /**
     * Call LLM-as-Judge to score a Layer-1-passing plan across 3 rubric criteria,
     * retrying once on the same plan if the judge call itself fails.
     *
     * @param array<string, mixed> $userProfile
     * @param array<string, mixed> $validatorPayload
     * @param array<string, mixed> $metrics
     * @return array<string, mixed>
     */
    private function callLlmJudgeWithRetry(
        string $endpoint,
        string $apiKey,
        string $judgeModel,
        int $timeoutSec,
        string $reasoningEffort,
        array $userProfile,
        array $validatorPayload,
        array $metrics
    ): array {
        $totalLatencyMs = 0;
        $promptTokens = 0;
        $completionTokens = 0;
        $lastResult = null;

        for ($try = 1; $try <= 2; $try++) {
            $lastResult = $this->callLlmJudgeOnce(
                endpoint: $endpoint,
                apiKey: $apiKey,
                judgeModel: $judgeModel,
                timeoutSec: $timeoutSec,
                reasoningEffort: $reasoningEffort,
                userProfile: $userProfile,
                validatorPayload: $validatorPayload,
                metrics: $metrics
            );
            $totalLatencyMs += $lastResult['latency_ms'];
            $promptTokens += $lastResult['prompt_tokens'];
            $completionTokens += $lastResult['completion_tokens'];

            if ($lastResult['ok']) {
                $lastResult['latency_ms'] = $totalLatencyMs;
                $lastResult['prompt_tokens'] = $promptTokens;
                $lastResult['completion_tokens'] = $completionTokens;
                return $lastResult;
            }
        }

        return [
            'ok' => false,
            'error_code' => $lastResult['error_code'] ?? 'JUDGE_JSON_INVALID',
            'error_message' => $lastResult['error_message'] ?? 'Judge failed after retry',
            'latency_ms' => $totalLatencyMs,
            'prompt_tokens' => $promptTokens,
            'completion_tokens' => $completionTokens,
            'raw_excerpt' => $lastResult['raw_excerpt'] ?? null,
        ];
    }

    private function callLlmJudgeOnce(
        string $endpoint,
        string $apiKey,
        string $judgeModel,
        int $timeoutSec,
        string $reasoningEffort,
        array $userProfile,
        array $validatorPayload,
        array $metrics
    ): array {
        $judgeStart = microtime(true);
        $userLevel = (string) ($userProfile['user_level'] ?? 'intermediate');
        $goalMode = (string) ($userProfile['goal_mode'] ?? 'hybrid');
        $hardLimitMin = (int) ($userProfile['hard_session_time_limit_min'] ?? 60);

        $systemRules = [
            'accept_threshold' => $this->config->calibratedAcceptThreshold() ?? 90.0,
            'volume_and_track_alignment' => [
                'weight' => '40%',
                'rule_codes' => ['RULE_VOLUME_WEEKLY_MEV', 'RULE_TRACK_REP_RANGE'],
                'weekly_mev_mrv' => $this->config->volumeLandmarksForLevel($userLevel),
                'goal_track' => $goalMode,
                'rep_ranges' => [
                    'strength' => '1-6 reps (compound chính)',
                    'hypertrophy' => '6-15 reps',
                    'hybrid' => '1-2 compound strength đầu buổi + các bài hypertrophy',
                ],
            ],
            'structure_and_sub_muscle_coverage' => [
                'weight' => '30%',
                'rule_codes' => ['RULE_COMPOUND_FIRST', 'RULE_SUB_MUSCLE_VARIETY'],
                'rules' => [
                    'RULE_COMPOUND_FIRST: Compound trước Isolation trong mỗi buổi tập',
                    'RULE_SUB_MUSCLE_VARIETY: Phủ đủ nhóm cơ phụ & đa góc tác động cho chest/back/quads; loại trừ tuyệt đối bài tập xung đột injury_exclusions hoặc thiếu thiết bị',
                ],
            ],
            'recovery_and_time' => [
                'weight' => '30%',
                'rule_codes' => ['RULE_SESSION_TIME_LIMIT', 'RULE_RECOVERY_48H_GAP'],
                'rules' => [
                    "RULE_SESSION_TIME_LIMIT: Thời lượng ước tính mỗi buổi <= {$hardLimitMin} phút",
                    'RULE_RECOVERY_48H_GAP: Giãn cách tối thiểu 48h trước khi lặp lại cùng nhóm cơ chính; tổng set trực tiếp + gián tiếp <= 18 set/tuần cho tay trước, tay sau, vai trước',
                ],
            ],
        ];

        $payload = [
            'model' => $judgeModel,
            'temperature' => 0.1,
            'response_format' => ['type' => 'json_object'],
            'messages' => [
                [
                    'role' => 'system',
                    'content' => 'Bạn là chuyên gia Strength & Conditioning đóng vai trò giám khảo đánh giá khách quan chất lượng giáo án tập luyện. Hãy chấm điểm giáo án từ 0–100 dựa nghiêm ngặt trên `system_rules`, `user_profile` và `computed_metrics` theo 3 tiêu chí: `volume_and_track_alignment`, `structure_and_sub_muscle_coverage`, `recovery_and_time`. BẮT BUỘC: toàn bộ `rationale`, `overall_rationale` và `rule_checks[].note` phải viết 100% bằng TIẾNG VIỆT CÓ DẤU tự nhiên, giải thích rõ vì sao đạt điểm đó (điểm mạnh/điểm bị trừ) và tuyệt đối không viết câu tiếng Anh. Với mỗi tiêu chí, trả về thêm `rule_checks` đánh giá từng mã rule trong `rule_codes` với `status` thuộc `"pass"` (Đạt), `"partial"` (Đạt một phần) hoặc `"fail"` (Chưa đạt), kèm `note` ngắn bằng tiếng Việt. Chỉ trả về JSON hợp lệ theo đúng cấu trúc: {"volume_and_track_alignment":{"score":number,"rationale":string,"rules_applied":[string],"rule_checks":[{"rule":string,"status":"pass"|"partial"|"fail","note":string}]},"structure_and_sub_muscle_coverage":{"score":number,"rationale":string,"rules_applied":[string],"rule_checks":[{"rule":string,"status":"pass"|"partial"|"fail","note":string}]},"recovery_and_time":{"score":number,"rationale":string,"rules_applied":[string],"rule_checks":[{"rule":string,"status":"pass"|"partial"|"fail","note":string}]},"overall_rationale":string}.',
                ],
                [
                    'role' => 'user',
                    'content' => json_encode([
                        'system_rules' => $systemRules,
                        'user_profile' => $userProfile,
                        'plan' => $validatorPayload,
                        'computed_metrics' => $metrics,
                    ], JSON_UNESCAPED_UNICODE),
                ],
            ],
        ];
        if ($reasoningEffort !== '') {
            $payload['reasoning_effort'] = $reasoningEffort;
        }

        try {
            $response = Http::timeout($timeoutSec)
                ->withToken($apiKey)
                ->post($endpoint, $payload);
            $latencyMs = (int) round((microtime(true) - $judgeStart) * 1000);

            if (!$response->successful()) {
                $detail = Str::limit(trim((string) ($response->json('error.message') ?? $response->body())), 180);
                return [
                    'ok' => false,
                    'error_code' => 'JUDGE_HTTP_' . $response->status(),
                    'error_message' => $detail,
                    'latency_ms' => $latencyMs,
                    'prompt_tokens' => 0,
                    'completion_tokens' => 0,
                    'raw_excerpt' => $this->truncateExcerpt((string) $response->body()),
                ];
            }

            $pTok = $response->json('usage.prompt_tokens');
            $cTok = $response->json('usage.completion_tokens');
            $promptTokens = is_numeric($pTok) ? (int) $pTok : 0;
            $completionTokens = is_numeric($cTok) ? (int) $cTok : 0;

            $raw = $response->json('choices.0.message.content');
            $rawStr = is_string($raw) ? $raw : (string) $response->body();
            $repaired = $this->repairJson(is_string($raw) ? $raw : null);
            $schemaErrors = $this->validateJudgeSchema($repaired);
            $decoded = json_decode($repaired, true);

            if ($schemaErrors !== [] || !is_array($decoded)) {
                return [
                    'ok' => false,
                    'error_code' => 'JUDGE_JSON_INVALID',
                    'error_message' => $schemaErrors !== [] ? implode('; ', array_slice($schemaErrors, 0, 3)) : 'Invalid judge JSON',
                    'latency_ms' => $latencyMs,
                    'prompt_tokens' => $promptTokens,
                    'completion_tokens' => $completionTokens,
                    'raw_excerpt' => $this->truncateExcerpt($rawStr),
                ];
            }

            $normalizeRules = static fn (mixed $rawRules): array => is_array($rawRules)
                ? array_values(array_filter(array_map('strval', $rawRules), fn (string $r) => trim($r) !== ''))
                : [];
            $normalizeChecks = static function (mixed $rawChecks): array {
                if (!is_array($rawChecks)) {
                    return [];
                }
                $out = [];
                foreach ($rawChecks as $item) {
                    if (!is_array($item) || trim((string) ($item['rule'] ?? '')) === '') {
                        continue;
                    }
                    $st = strtolower(trim((string) ($item['status'] ?? 'pass')));
                    if (!in_array($st, ['pass', 'partial', 'fail'], true)) {
                        $st = 'pass';
                    }
                    $out[] = [
                        'rule' => trim((string) $item['rule']),
                        'status' => $st,
                        'note' => trim((string) ($item['note'] ?? '')),
                    ];
                }
                return $out;
            };

            return [
                'ok' => true,
                'latency_ms' => $latencyMs,
                'prompt_tokens' => $promptTokens,
                'completion_tokens' => $completionTokens,
                'scores' => [
                    'volume_and_track_alignment' => [
                        'score' => (float) $decoded['volume_and_track_alignment']['score'],
                        'rationale' => (string) $decoded['volume_and_track_alignment']['rationale'],
                        'rules_applied' => $normalizeRules($decoded['volume_and_track_alignment']['rules_applied'] ?? []),
                        'rule_checks' => $normalizeChecks($decoded['volume_and_track_alignment']['rule_checks'] ?? []),
                    ],
                    'structure_and_sub_muscle_coverage' => [
                        'score' => (float) $decoded['structure_and_sub_muscle_coverage']['score'],
                        'rationale' => (string) $decoded['structure_and_sub_muscle_coverage']['rationale'],
                        'rules_applied' => $normalizeRules($decoded['structure_and_sub_muscle_coverage']['rules_applied'] ?? []),
                        'rule_checks' => $normalizeChecks($decoded['structure_and_sub_muscle_coverage']['rule_checks'] ?? []),
                    ],
                    'recovery_and_time' => [
                        'score' => (float) $decoded['recovery_and_time']['score'],
                        'rationale' => (string) $decoded['recovery_and_time']['rationale'],
                        'rules_applied' => $normalizeRules($decoded['recovery_and_time']['rules_applied'] ?? []),
                        'rule_checks' => $normalizeChecks($decoded['recovery_and_time']['rule_checks'] ?? []),
                    ],
                ],
                'overall_rationale' => (string) $decoded['overall_rationale'],
            ];
        } catch (\Throwable $e) {
            $latencyMs = (int) round((microtime(true) - $judgeStart) * 1000);
            return [
                'ok' => false,
                'error_code' => $this->isTimeoutException($e) ? 'JUDGE_TIMEOUT' : 'JUDGE_JSON_INVALID',
                'error_message' => Str::limit(trim($e->getMessage()), 180),
                'latency_ms' => $latencyMs,
                'prompt_tokens' => 0,
                'completion_tokens' => 0,
                'raw_excerpt' => null,
            ];
        }
    }

    /**
     * @return list<string>
     */
    private function validateJudgeSchema(string $repairedJson): array
    {
        $decodedObj = json_decode($repairedJson, false);
        if (!is_object($decodedObj)) {
            return ['judge_schema_error: root payload must be a JSON object'];
        }

        $criterion = [
            'type' => 'object',
            'required' => ['score', 'rationale'],
            'properties' => [
                'score' => ['type' => 'number', 'minimum' => 0, 'maximum' => 100],
                'rationale' => ['type' => 'string', 'minLength' => 1],
                'rules_applied' => [
                    'type' => 'array',
                    'items' => ['type' => 'string'],
                ],
                'rule_checks' => [
                    'type' => 'array',
                    'items' => [
                        'type' => 'object',
                        'required' => ['rule', 'status'],
                        'properties' => [
                            'rule' => ['type' => 'string'],
                            'status' => ['type' => 'string', 'enum' => ['pass', 'partial', 'fail']],
                            'note' => ['type' => 'string'],
                        ],
                    ],
                ],
            ],
        ];
        $schema = json_decode((string) json_encode([
            'type' => 'object',
            'required' => [
                'volume_and_track_alignment',
                'structure_and_sub_muscle_coverage',
                'recovery_and_time',
                'overall_rationale',
            ],
            'properties' => [
                'volume_and_track_alignment' => $criterion,
                'structure_and_sub_muscle_coverage' => $criterion,
                'recovery_and_time' => $criterion,
                'overall_rationale' => ['type' => 'string', 'minLength' => 1],
            ],
        ]), false);

        $validator = new JsonSchemaValidator();
        $result = $validator->validate($decodedObj, $schema);
        if ($result->isValid()) {
            return [];
        }

        $formatted = (new ErrorFormatter())->format($result->error());
        $errors = [];
        foreach ($formatted as $path => $messages) {
            foreach ((array) $messages as $msg) {
                $errors[] = "judge_schema_error ({$path}): {$msg}";
            }
        }

        return $errors !== [] ? $errors : ['judge_schema_error: invalid judge JSON structure'];
    }

    private function truncateExcerpt(?string $raw): ?string
    {
        if ($raw === null || $raw === '') {
            return null;
        }

        return mb_strcut($raw, 0, 8192, 'UTF-8');
    }

    private function isTimeoutException(\Throwable $e): bool
    {
        if ($e instanceof ConnectionException) {
            return true;
        }
        $msg = strtolower($e->getMessage());

        return str_contains($msg, 'timed out') || str_contains($msg, 'timeout');
    }

    private function resolveGoalMode(array $mergedOptions): string
    {
        $raw = strtolower(trim((string) ($mergedOptions['goal_mode'] ?? '')));
        if (in_array($raw, ['hypertrophy', 'strength', 'hybrid'], true)) {
            return $raw;
        }

        $legacyGoal = strtolower(trim((string) ($mergedOptions['goal'] ?? '')));

        return match ($legacyGoal) {
            'strength' => 'strength',
            'hypertrophy' => 'hypertrophy',
            default => 'hybrid',
        };
    }

    /**
     * @return list<string>
     */
    private function resolveAvailableEquipment(array $mergedOptions): array
    {
        if (is_array($mergedOptions['available_equipment'] ?? null) && $mergedOptions['available_equipment'] !== []) {
            return array_values(array_map(
                fn ($eq) => EntityResolver::normalizeEquipment((string) $eq),
                $mergedOptions['available_equipment']
            ));
        }

        return WorkoutPlanRuleEngine::expandEquipment($mergedOptions['equipment'] ?? 'all');
    }

    /**
     * @param list<string> $injuryExclusions
     */
    private function buildMedicalDisclaimer(array $injuryExclusions): ?string
    {
        if ($injuryExclusions === []) {
            return null;
        }

        $labelMap = [
            'knee' => 'khớp gối',
            'knee_pain' => 'khớp gối',
            'lower_back' => 'cột sống thắt lưng',
            'lower_back_pain' => 'cột sống thắt lưng',
            'back' => 'vùng lưng',
            'shoulder' => 'khớp vai',
            'shoulder_pain' => 'khớp vai',
            'wrist' => 'cổ tay',
            'elbow' => 'khuỷu tay',
            'ankle' => 'cổ chân',
        ];
        $labels = [];
        foreach ($injuryExclusions as $item) {
            $norm = strtolower(trim((string) $item));
            $label = $labelMap[$norm] ?? $item;
            if (!in_array($label, $labels, true)) {
                $labels[] = $label;
            }
        }
        $regions = implode(', ', $labels);

        return "Lưu ý an toàn y tế: Hệ thống chỉ thực hiện lọc loại trừ các bài tập tạo áp lực lên vùng đã khai báo ({$regions}), KHÔNG chẩn đoán hay kê bài tập phục hồi chức năng. Vui lòng tham khảo ý kiến bác sĩ hoặc chuyên gia vật lý trị liệu nếu xuất hiện cơn đau.";
    }

    private function attachSavedRoutine(User $user, array $plan): array
    {
        $scheduleDays = [];
        foreach ($plan['sessions'] ?? [] as $session) {
            if (!empty($session['is_rest'])) {
                continue;
            }
            $dayKey = strtolower(trim((string) ($session['day_of_week'] ?? '')));
            if (isset(self::DAY_MAP[$dayKey])) {
                $scheduleDays[] = self::DAY_MAP[$dayKey];
            }
        }

        $scheduleDays = array_values(array_unique($scheduleDays));
        if ($scheduleDays === []) {
            $scheduleDays = ['monday', 'wednesday', 'friday'];
        }

        $routine = DB::transaction(function () use ($user, $plan, $scheduleDays): WorkoutRoutine {
            WorkoutRoutine::query()
                ->where('user_id', $user->id)
                ->where('is_active', true)
                ->lockForUpdate()
                ->update(['is_active' => false]);

            return WorkoutRoutine::create([
                'user_id' => $user->id,
                'title' => Str::limit((string) ($plan['plan_name'] ?? 'AI Workout Plan'), 150, ''),
                'description' => $plan['rationale'] ?? null,
                'target_split' => Str::limit((string) ($plan['split_type'] ?? 'full_body'), 50, ''),
                'schedule_days' => $scheduleDays,
                'routine_data' => $plan,
                'is_active' => true,
            ]);
        });

        $plan['saved_routine_id'] = $routine->id;
        $plan['saved_routine'] = $routine->toArray();

        return $plan;
    }

    private function repairJson(?string $raw): string
    {
        if (!$raw) {
            return '{}';
        }
        $cleaned = preg_replace('/^```(?:json)?\s*/i', '', trim($raw));
        $cleaned = preg_replace('/\s*```$/', '', trim((string) $cleaned));
        $cleaned = preg_replace('/,\s*([\}\]])/', '$1', (string) $cleaned);

        return trim((string) $cleaned);
    }
}
