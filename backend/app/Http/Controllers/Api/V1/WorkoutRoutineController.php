<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Models\WorkoutRoutine;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class WorkoutRoutineController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $routines = WorkoutRoutine::query()
            ->where('user_id', $request->user()->id)
            ->orderBy('created_at', 'desc')
            ->get();

        return response()->json([
            'data' => $routines,
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'title' => 'required|string|max:150',
            'description' => 'nullable|string',
            'target_split' => 'nullable|string|max:50',
            'schedule_days' => 'nullable|array',
            'schedule_days.*' => 'string|in:monday,tuesday,wednesday,thursday,friday,saturday,sunday',
            'routine_data' => 'nullable|array',
            'is_active' => 'nullable|boolean',
        ]);

        $routine = WorkoutRoutine::create([
            'user_id' => $request->user()->id,
            'title' => $validated['title'],
            'description' => $validated['description'] ?? null,
            'target_split' => $validated['target_split'] ?? 'full_body',
            'schedule_days' => array_values(array_unique($validated['schedule_days'] ?? [])),
            'routine_data' => $validated['routine_data'] ?? null,
            'is_active' => $validated['is_active'] ?? true,
        ]);

        return response()->json([
            'data' => $routine,
        ], 201);
    }

    public function show(Request $request, string $id): JsonResponse
    {
        $routine = WorkoutRoutine::query()
            ->where('user_id', $request->user()->id)
            ->findOrFail($id);

        return response()->json([
            'data' => $routine,
        ]);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $routine = WorkoutRoutine::query()
            ->where('user_id', $request->user()->id)
            ->findOrFail($id);

        $validated = $request->validate([
            'title' => 'sometimes|required|string|max:150',
            'description' => 'nullable|string',
            'target_split' => 'nullable|string|max:50',
            'schedule_days' => 'sometimes|nullable|array',
            'schedule_days.*' => 'string|in:monday,tuesday,wednesday,thursday,friday,saturday,sunday',
            'routine_data' => 'nullable|array',
            'is_active' => 'nullable|boolean',
        ]);

        if (array_key_exists('schedule_days', $validated)) {
            $validated['schedule_days'] = array_values(array_unique($validated['schedule_days'] ?? []));
        }

        $routine->update($validated);

        return response()->json([
            'data' => $routine->fresh(),
        ]);
    }

    public function applyAiSchedule(Request $request): JsonResponse
    {
        $user = $request->user();

        $validated = $request->validate([
            'conflict_strategy' => 'sometimes|string|in:overwrite,reject',
            'routines' => 'required|array|min:1|max:7',
            'routines.*.title' => 'required|string|max:150',
            'routines.*.description' => 'nullable|string',
            'routines.*.target_split' => 'nullable|string|max:50',
            'routines.*.schedule_days' => 'required|array|min:1',
            'routines.*.schedule_days.*' => 'string|in:monday,tuesday,wednesday,thursday,friday,saturday,sunday',
            'routines.*.routine_data' => 'nullable|array',
            'routines.*.is_active' => 'nullable|boolean',
        ]);

        $strategy = $validated['conflict_strategy'] ?? 'overwrite';
        $incomingDays = [];
        foreach ($validated['routines'] as $item) {
            foreach (array_unique($item['schedule_days']) as $day) {
                if (in_array($day, $incomingDays, true)) {
                    throw ValidationException::withMessages([
                        'routines' => ["Duplicate day '{$day}' across incoming AI schedule routines."],
                    ]);
                }
                $incomingDays[] = $day;
            }
        }

        $outcome = DB::transaction(function () use ($user, $validated, $strategy, $incomingDays): array {
            $existingRoutines = WorkoutRoutine::query()
                ->where('user_id', $user->id)
                ->where('is_active', true)
                ->lockForUpdate()
                ->get();

            $conflictingDays = [];
            $updated = [];
            $deletedIds = [];

            foreach ($existingRoutines as $existing) {
                $existingDays = is_array($existing->schedule_days) ? $existing->schedule_days : [];
                $overlap = array_values(array_intersect($existingDays, $incomingDays));
                if ($overlap === []) {
                    continue;
                }

                $conflictingDays = array_values(array_unique(array_merge($conflictingDays, $overlap)));

                if ($strategy === 'overwrite') {
                    $remaining = array_values(array_diff($existingDays, $incomingDays));
                    if ($remaining === []) {
                        $deletedIds[] = $existing->id;
                        $existing->delete();
                    } else {
                        $existing->update(['schedule_days' => $remaining]);
                        $updated[] = $existing->fresh();
                    }
                }
            }

            if ($strategy === 'reject' && $conflictingDays !== []) {
                return [
                    'conflict' => true,
                    'conflicting_days' => $conflictingDays,
                ];
            }

            $created = [];
            foreach ($validated['routines'] as $item) {
                $created[] = WorkoutRoutine::create([
                    'user_id' => $user->id,
                    'title' => $item['title'],
                    'description' => $item['description'] ?? null,
                    'target_split' => $item['target_split'] ?? 'full_body',
                    'schedule_days' => array_values(array_unique($item['schedule_days'])),
                    'routine_data' => $item['routine_data'] ?? null,
                    'is_active' => $item['is_active'] ?? true,
                ]);
            }

            return [
                'conflict' => false,
                'created' => $created,
                'updated' => $updated,
                'deleted_ids' => $deletedIds,
            ];
        });

        if (!empty($outcome['conflict'])) {
            return response()->json([
                'error' => [
                    'code' => 'SCHEDULE_CONFLICT',
                    'message' => 'Existing routines overlap with selected AI schedule days.',
                    'details' => [
                        'conflicting_days' => $outcome['conflicting_days'],
                    ],
                ],
            ], 409);
        }

        return response()->json([
            'data' => [
                'created' => $outcome['created'],
                'updated' => $outcome['updated'],
                'deleted_ids' => $outcome['deleted_ids'],
            ],
        ], 201);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $routine = WorkoutRoutine::query()
            ->where('user_id', $request->user()->id)
            ->findOrFail($id);

        $routine->delete();

        return response()->json([
            'data' => [
                'message' => 'Routine deleted successfully.',
            ],
        ]);
    }
}

