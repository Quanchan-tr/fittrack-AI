<?php

declare(strict_types=1);

namespace Database\Seeders;

use App\Models\Exercise;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;

class ExerciseDatasetSeeder extends Seeder
{
    private const DEV_CDN_PREFIX = 'https://raw.githubusercontent.com/Quanchan-tr/fitness-leveling/dev/media/exercises/';

    private function cdnBaseUrl(): string
    {
        $configured = (string) config(
            'services.exercise_media.cdn_url',
            'https://raw.githubusercontent.com/Quanchan-tr/fitness-leveling/main/media/exercises/'
        );

        return rtrim($configured, '/') . '/';
    }

    private function normalizeMediaUrl(?string $url, string $cdnBase): ?string
    {
        if (empty($url)) {
            return null;
        }

        if (str_starts_with($url, self::DEV_CDN_PREFIX)) {
            return $cdnBase . ltrim(substr($url, strlen(self::DEV_CDN_PREFIX)), '/');
        }

        if (str_starts_with($url, 'http') || str_starts_with($url, '/')) {
            return $url;
        }

        if (str_starts_with($url, 'exercises/')) {
            return '/' . $url;
        }

        return $cdnBase . ltrim($url, '/');
    }

    public function run(): void
    {
        $cdnBase = $this->cdnBaseUrl();
        $enrichedPath = database_path('data/master_exercises_enriched.json');
        $rawPath = database_path('data/exercises.json');
        $filePath = File::exists($enrichedPath) ? $enrichedPath : $rawPath;

        if (!File::exists($filePath)) {
            $this->command?->error("File not found: {$filePath}");
            return;
        }

        $jsonContent = File::get($filePath);
        $dataset = json_decode($jsonContent, true);

        if (!is_array($dataset)) {
            $this->command?->error("Invalid JSON content in {$filePath}");
            return;
        }

        $total = count($dataset);
        $this->command?->info("Upserting {$total} exercises from " . basename($filePath) . '...');

        $existingByExternalId = Exercise::withTrashed()
            ->whereNotNull('external_id')
            ->get(['id', 'external_id'])
            ->keyBy('external_id');

        $chunks = array_chunk($dataset, 150);
        $insertedCount = 0;
        $updatedCount = 0;
        $now = now()->toDateTimeString();

        DB::transaction(function () use ($chunks, $cdnBase, $existingByExternalId, $now, &$insertedCount, &$updatedCount): void {
            foreach ($chunks as $chunk) {
                $toInsert = [];

                foreach ($chunk as $item) {
                    $externalId = (string) ($item['id'] ?? Str::random(8));
                    $name = trim((string) ($item['canonical_name'] ?? $item['name'] ?? 'Unknown Exercise'));
                    $poseRulesKey = self::resolvePoseRulesKey($name);
                    $hasAi = $poseRulesKey !== null;

                    $gifUrl = $this->normalizeMediaUrl($item['gif_url'] ?? null, $cdnBase);

                    if (!empty($item['thumbnail_url'])) {
                        $thumbUrl = $this->normalizeMediaUrl($item['thumbnail_url'], $cdnBase);
                    } elseif (!empty($item['image'])) {
                        $thumbUrl = $this->normalizeMediaUrl($item['image'], $cdnBase);
                    } else {
                        $thumbUrl = $gifUrl;
                    }

                    // Format description prioritizing Vietnamese instructions if available
                    if (isset($item['instruction_steps']['vi']) && is_array($item['instruction_steps']['vi']) && count($item['instruction_steps']['vi']) > 0) {
                        $desc = implode(' ', $item['instruction_steps']['vi']);
                    } elseif (isset($item['instructions']['vi']) && is_string($item['instructions']['vi'])) {
                        $desc = $item['instructions']['vi'];
                    } elseif (isset($item['instructions']['en']) && is_string($item['instructions']['en'])) {
                        $desc = $item['instructions']['en'];
                    } elseif (isset($item['instruction_steps']['en']) && is_array($item['instruction_steps']['en'])) {
                        $desc = implode(' ', $item['instruction_steps']['en']);
                    } else {
                        $desc = "Exercise: {$name}";
                    }

                    $instructions = $item['instructions'] ?? $item['instruction_steps'] ?? null;
                    $secondaryMuscles = $item['secondary_muscles'] ?? $item['secondaryMuscles'] ?? null;

                    $targetMuscle = $item['target_vi'] ?? $item['target'] ?? $item['target_muscle'] ?? null;
                    $equipment = $item['equipment_vi'] ?? $item['equipment'] ?? 'body weight';
                    $bodyPart = $item['body_part_vi'] ?? $item['body_part'] ?? $item['bodyPart'] ?? null;

                    $payload = [
                        'external_id' => $externalId,
                        'created_by' => null,
                        'name' => $name,
                        'aliases' => isset($item['aliases']) ? json_encode($item['aliases']) : null,
                        'description' => $desc,
                        'category' => $item['category'] ?? null,
                        'movement_pattern' => $item['movement_pattern'] ?? null,
                        'body_part' => $bodyPart,
                        'target_muscle' => $targetMuscle,
                        'primary_muscles' => isset($item['primary_muscles']) ? json_encode($item['primary_muscles']) : null,
                        'secondary_muscles' => $secondaryMuscles !== null ? json_encode($secondaryMuscles) : null,
                        'sub_muscle_targets' => isset($item['sub_muscle_targets']) ? json_encode($item['sub_muscle_targets']) : null,
                        'muscle_group' => $bodyPart ?? $item['category'] ?? $item['muscle_group'] ?? 'general',
                        'equipment' => $equipment,
                        'equipment_slug' => $item['equipment_slug'] ?? null,
                        'difficulty' => $item['difficulty'] ?? 'beginner',
                        'injury_exclusion_tags' => isset($item['injury_exclusion_tags']) ? json_encode($item['injury_exclusion_tags']) : null,
                        'rep_range_guidance' => isset($item['rep_range_guidance']) ? json_encode($item['rep_range_guidance']) : null,
                        'source_ids' => isset($item['source_ids']) ? json_encode($item['source_ids']) : null,
                        'enrichment_meta' => isset($item['enrichment_meta']) ? json_encode($item['enrichment_meta']) : null,
                        'video_url' => null,
                        'thumbnail_url' => $thumbUrl,
                        'gif_url' => $gifUrl,
                        'instructions' => $instructions ? json_encode($instructions) : null,
                        'has_pose_check' => $hasAi,
                        'has_ai_check' => $hasAi,
                        'pose_rules_key' => $poseRulesKey,
                        'verified' => true,
                        'taxonomy_verified' => (bool) ($item['taxonomy_verified'] ?? false),
                        'status' => 'active',
                        'deleted_at' => null,
                        'updated_at' => $now,
                    ];

                    $existing = $existingByExternalId->get($externalId);
                    if ($existing !== null) {
                        DB::table('exercises')->where('id', $existing->id)->update($payload);
                        $updatedCount++;
                    } else {
                        $payload['id'] = (string) Str::uuid();
                        $payload['avg_rating'] = 0.00;
                        $payload['rating_count'] = 0;
                        $payload['created_at'] = $now;
                        $toInsert[] = $payload;
                        $insertedCount++;
                    }
                }

                if ($toInsert !== []) {
                    Exercise::insert($toInsert);
                }
            }
        });

        $this->command?->info("Upsert complete: {$insertedCount} inserted, {$updatedCount} updated (UUIDs preserved).");
    }

    /**
     * Map an exercise name to one of the 13 supported pose-worker rule keys.
     * Specific multi-word patterns come before generic ones (e.g. wall sit before situp).
     */
    public static function resolvePoseRulesKey(string $exerciseName): ?string
    {
        $nameLower = strtolower(trim($exerciseName));
        if ($nameLower === '') {
            return null;
        }

        $patterns = [
            'wall_sit' => ['wall sit', 'wall-sit', 'march sit (wall)'],
            'glute_bridge' => ['glute bridge', 'hip thrust'],
            'jumping_jack' => ['jumping jack', 'jack jump'],
            'mountain_climber' => ['mountain climber'],
            'lunge' => ['lunge'],
            'bicep_curl' => ['bicep curl', 'hammer curl', 'barbell curl', 'dumbbell curl', 'preacher curl', 'concentration curl'],
            'shoulder_press' => ['shoulder press', 'overhead press', 'military press', 'arnold press'],
            'lateral_raise' => ['lateral raise', 'side raise'],
            'deadlift' => ['deadlift'],
            'situp' => ['sit up', 'sit-up', 'situp', 'crunch'],
            'pushup' => ['push up', 'push-up', 'pushup'],
            'plank' => ['plank'],
            'squat' => ['squat'],
        ];

        foreach ($patterns as $ruleKey => $keywords) {
            foreach ($keywords as $keyword) {
                if (str_contains($nameLower, $keyword)) {
                    return $ruleKey;
                }
            }
        }

        return null;
    }
}
