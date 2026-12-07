<?php

declare(strict_types=1);

namespace Database\Seeders;

use App\Models\AiPlanAuditLog;
use App\Models\AiRecommendation;
use App\Models\AvatarItem;
use App\Models\BodyMetric;
use App\Models\CommunityPost;
use App\Models\Exercise;
use App\Models\ExerciseReport;
use App\Models\NutritionLog;
use App\Models\PoseCheckSession;
use App\Models\PostComment;
use App\Models\PostLike;
use App\Models\User;
use App\Models\UserAvatarConfig;
use App\Models\UserFollow;
use App\Models\UserInventory;
use App\Models\WorkoutLog;
use App\Models\WorkoutLogSet;
use App\Models\WorkoutRoutine;
use App\Models\XpEvent;
use Carbon\Carbon;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Seeder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

/**
 * Seeds 90 days of realistic showcase data across Admin & User dashboards.
 *
 * All generated records use deterministic UUIDs in the dedicated range
 * `11111111-2222-4333-8444-*` so re-seeding is idempotent and `app:clear-showcase-data`
 * removes every showcase row without touching real user or production data.
 */
class ShowcaseDataSeeder extends Seeder
{
    public const UUID_PREFIX = '11111111-2222-4333-8444-';
    public const UUID_MIN = '11111111-2222-4333-8444-000000000000';
    public const UUID_MAX = '11111111-2222-4333-8444-ffffffffffff';
    public const SHOWCASE_EMAIL_DOMAIN = '@seed.fittrack.local';
    public const DEMO_EMAIL = 'demo@fittrack.vn';
    public const DEMO_PASSWORD = '123123123';

    /**
     * Remove all showcase rows in FK-safe order without touching production data.
     *
     * @return array<string, int> Deleted counts keyed by table name.
     */
    public static function clear(): array
    {
        return DB::transaction(function (): array {
            $counts = [];

            $counts['post_likes'] = PostLike::whereBetween('post_id', [self::UUID_MIN, self::UUID_MAX])
                ->delete();

            $counts['user_follows'] = UserFollow::whereBetween('follower_id', [self::UUID_MIN, self::UUID_MAX])
                ->orWhereBetween('following_id', [self::UUID_MIN, self::UUID_MAX])
                ->delete();

            $counts['post_comments'] = PostComment::withTrashed()
                ->whereBetween('id', [self::UUID_MIN, self::UUID_MAX])
                ->forceDelete();

            $counts['community_posts'] = CommunityPost::withTrashed()
                ->whereBetween('id', [self::UUID_MIN, self::UUID_MAX])
                ->forceDelete();

            $counts['exercise_reports'] = ExerciseReport::whereBetween('id', [self::UUID_MIN, self::UUID_MAX])
                ->delete();

            $counts['pose_check_sessions'] = PoseCheckSession::whereBetween('id', [self::UUID_MIN, self::UUID_MAX])
                ->delete();

            $counts['ai_plan_audit_logs'] = AiPlanAuditLog::whereBetween('id', [self::UUID_MIN, self::UUID_MAX])
                ->delete();

            $counts['ai_recommendations'] = AiRecommendation::whereBetween('id', [self::UUID_MIN, self::UUID_MAX])
                ->delete();

            $counts['xp_events'] = XpEvent::whereBetween('id', [self::UUID_MIN, self::UUID_MAX])
                ->delete();

            $counts['workout_log_sets'] = WorkoutLogSet::whereBetween('id', [self::UUID_MIN, self::UUID_MAX])
                ->delete();

            $counts['workout_logs'] = WorkoutLog::withTrashed()
                ->whereBetween('id', [self::UUID_MIN, self::UUID_MAX])
                ->forceDelete();

            $counts['workout_routines'] = WorkoutRoutine::withTrashed()
                ->whereBetween('id', [self::UUID_MIN, self::UUID_MAX])
                ->forceDelete();

            $counts['nutrition_logs'] = NutritionLog::withTrashed()
                ->whereBetween('id', [self::UUID_MIN, self::UUID_MAX])
                ->forceDelete();

            $counts['body_metrics'] = BodyMetric::whereBetween('id', [self::UUID_MIN, self::UUID_MAX])
                ->delete();

            $counts['exercises'] = Exercise::withTrashed()
                ->whereBetween('id', [self::UUID_MIN, self::UUID_MAX])
                ->whereNotIn('id', DB::table('workout_log_sets')->select('exercise_id'))
                ->whereNotIn('id', DB::table('pose_check_sessions')->select('exercise_id'))
                ->forceDelete();

            $counts['users'] = User::withTrashed()
                ->whereBetween('id', [self::UUID_MIN, self::UUID_MAX])
                ->where('email', 'like', '%' . self::SHOWCASE_EMAIL_DOMAIN)
                ->forceDelete();

            return $counts;
        });
    }

    public function run(): void
    {
        $adminEmail = strtolower(trim((string) env('ADMIN_EMAIL', '')));
        $adminPassword = (string) env('ADMIN_PASSWORD', '');

        if (app()->isProduction() && ($adminEmail === '' || $adminPassword === '')) {
            $this->command?->warn('ShowcaseDataSeeder skipped in production: set ADMIN_EMAIL and ADMIN_PASSWORD to seed demo data.');
            return;
        }

        // Idempotent: wipe previous showcase records before re-inserting.
        self::clear();

        $now = Carbon::now();
        $demoUser = $this->ensureDemoUser($now);
        $activeExercises = $this->loadOrSeedActiveExercises($now);

        $showcaseUsers = $this->seedUsers($now);
        $this->seedDemoUserBodyMetrics($demoUser, $now);
        $this->seedDemoUserNutritionLogs($demoUser, $now);

        $workoutLogs = $this->seedWorkouts($demoUser, $showcaseUsers, $activeExercises, $now);
        $this->seedWorkoutRoutines($demoUser, $activeExercises, $now);
        $this->seedXpEvents($demoUser, $workoutLogs, $now);

        $aiRecommendations = $this->seedAiRecommendations($demoUser, $showcaseUsers, $now);
        $this->seedAiPlanAuditLogs($aiRecommendations, $now);
        $this->seedPoseCheckSessions($demoUser, $showcaseUsers, $activeExercises, $now);

        $this->seedPendingExercises($showcaseUsers, $now);
        $this->seedExerciseReports($showcaseUsers, $activeExercises, $now);
        $posts = $this->seedCommunity($demoUser, $showcaseUsers, $workoutLogs, $now);
        $this->seedSocialGraph($demoUser, $showcaseUsers, $posts, $now);

        $this->command?->info('ShowcaseDataSeeder: Đã tạo đầy đủ dữ liệu mẫu 90 ngày (User & Admin: ' . $demoUser->email . ').');
    }

    private function showcaseUuid(int $seq): string
    {
        return self::UUID_PREFIX . str_pad(dechex($seq), 12, '0', STR_PAD_LEFT);
    }

    private function saveWithTimestamps(
        Model $model,
        int $seq,
        Carbon $createdAt,
        ?Carbon $updatedAt = null
    ): Model {
        $model->forceFill([
            'id' => $this->showcaseUuid($seq),
            'created_at' => $createdAt,
            'updated_at' => $updatedAt ?? $createdAt,
        ]);
        $previousTimestamps = $model->timestamps;
        $model->timestamps = false;
        $model->save();
        $model->timestamps = $previousTimestamps;

        return $model;
    }

    private function ensureDemoUser(Carbon $now): User
    {
        $adminEmail = strtolower(trim((string) env('ADMIN_EMAIL', '')));
        $adminPassword = (string) env('ADMIN_PASSWORD', '');
        $useAdmin = $adminEmail !== '' && $adminPassword !== '';

        $email = $useAdmin ? $adminEmail : self::DEMO_EMAIL;
        $password = $useAdmin ? $adminPassword : self::DEMO_PASSWORD;
        $name = $useAdmin ? 'FitTrack Admin' : 'Demo Athlete';

        $user = User::updateOrCreate(
            ['email' => $email],
            [
                'name' => $name,
                'password' => Hash::make($password),
                'role' => 'admin',
                'goal' => 'muscle_gain',
                'gender' => 'male',
                'weight_kg' => 72.4,
                'height_cm' => 176.0,
                'birth_date' => '1998-05-15',
                'activity_level' => 'active',
                'email_verified_at' => $now,
                'workout_preferences' => [
                    'days_per_week' => 4,
                    'session_duration_min' => 60,
                    'equipment' => ['barbell', 'dumbbell', 'cable', 'body weight'],
                    'experience_level' => 'intermediate',
                ],
            ]
        );

        if ((int) $user->xp === 0) {
            $user->forceFill([
                'xp' => 3850,
                'level' => 12,
                'current_streak' => 6,
                'last_active_date' => $now->toDateString(),
            ])->save();
        }

        $items = AvatarItem::all();
        if ($items->isNotEmpty()) {
            foreach ($items as $item) {
                UserInventory::firstOrCreate([
                    'user_id' => $user->id,
                    'item_id' => $item->id,
                ], [
                    'unlocked_at' => $now,
                ]);
            }

            $pickSlot = fn (string $slot): ?string => $items
                ->first(fn (AvatarItem $i) => $i->slot === $slot && in_array($i->gender, ['male', 'unisex'], true))
                ?->id
                ?? $items->first(fn (AvatarItem $i) => $i->slot === $slot)?->id;

            UserAvatarConfig::updateOrCreate(
                ['user_id' => $user->id],
                [
                    'character_gender' => 'male',
                    'hair_id' => $pickSlot('HAIR'),
                    'top_id' => $pickSlot('TOP'),
                    'bottom_id' => $pickSlot('BOTTOM'),
                    'shoes_id' => $pickSlot('SHOES'),
                ]
            );
        }

        return $user;
    }

    private function loadOrSeedActiveExercises(Carbon $now): Collection
    {
        $exercises = Exercise::where('status', 'active')
            ->whereNull('deleted_at')
            ->limit(10)
            ->get();

        if ($exercises->isEmpty() && file_exists(database_path('data/exercises.json'))) {
            $this->call(ExerciseDatasetSeeder::class);
            $exercises = Exercise::where('status', 'active')
                ->whereNull('deleted_at')
                ->limit(10)
                ->get();
        }

        if ($exercises->isNotEmpty()) {
            return $exercises;
        }

        // Fallback when exercises.json is absent (e.g. minimal test environment).
        $fallbacks = [
            ['name' => 'Barbell Squat', 'muscle_group' => 'Legs', 'target_muscle' => 'quads', 'equipment' => 'barbell', 'has_pose' => true, 'rules' => 'squat'],
            ['name' => 'Push Up', 'muscle_group' => 'Chest', 'target_muscle' => 'pectorals', 'equipment' => 'body weight', 'has_pose' => true, 'rules' => 'pushup'],
            ['name' => 'Forearm Plank', 'muscle_group' => 'Core', 'target_muscle' => 'abs', 'equipment' => 'body weight', 'has_pose' => true, 'rules' => 'plank'],
            ['name' => 'Dumbbell Bench Press', 'muscle_group' => 'Chest', 'target_muscle' => 'pectorals', 'equipment' => 'dumbbell', 'has_pose' => false, 'rules' => null],
            ['name' => 'Lat Pulldown', 'muscle_group' => 'Back', 'target_muscle' => 'lats', 'equipment' => 'cable', 'has_pose' => false, 'rules' => null],
        ];

        $created = collect();
        foreach ($fallbacks as $idx => $item) {
            $exercise = new Exercise([
                'name' => $item['name'],
                'description' => "Bài tập nền tảng cho nhóm cơ {$item['muscle_group']}.",
                'muscle_group' => $item['muscle_group'],
                'category' => 'strength',
                'body_part' => strtolower($item['muscle_group']),
                'target_muscle' => $item['target_muscle'],
                'equipment' => $item['equipment'],
                'difficulty' => 'intermediate',
                'has_pose_check' => $item['has_pose'],
                'has_ai_check' => $item['has_pose'],
                'pose_rules_key' => $item['rules'],
                'verified' => true,
                'status' => 'active',
            ]);
            $this->saveWithTimestamps($exercise, 1501 + $idx, $now->copy()->subDays(90));
            $created->push($exercise);
        }

        return $created;
    }

    /**
     * @return Collection<int, User>
     */
    private function seedUsers(Carbon $now): Collection
    {
        $passwordHash = Hash::make('Showcase@123');
        $profiles = [
            ['name' => 'Nguyễn Minh Khôi', 'days_ago' => 86, 'goal' => 'muscle_gain', 'gender' => 'male', 'xp' => 5400, 'level' => 15, 'streak' => 12, 'active_days_ago' => 0],
            ['name' => 'Trần Thảo Vy', 'days_ago' => 80, 'goal' => 'fat_loss', 'gender' => 'female', 'xp' => 4200, 'level' => 13, 'streak' => 7, 'active_days_ago' => 1],
            ['name' => 'Lê Hoàng Nam', 'days_ago' => 73, 'goal' => 'muscle_gain', 'gender' => 'male', 'xp' => 3150, 'level' => 10, 'streak' => 4, 'active_days_ago' => 2],
            ['name' => 'Phạm Ngọc Anh', 'days_ago' => 64, 'goal' => 'maintain', 'gender' => 'female', 'xp' => 2700, 'level' => 9, 'streak' => 5, 'active_days_ago' => 0],
            ['name' => 'Đặng Quốc Bảo', 'days_ago' => 55, 'goal' => 'fat_loss', 'gender' => 'male', 'xp' => 1950, 'level' => 7, 'streak' => 0, 'active_days_ago' => 14, 'banned_days_ago' => 5],
            ['name' => 'Vũ Khánh Linh', 'days_ago' => 47, 'goal' => 'fat_loss', 'gender' => 'female', 'xp' => 3420, 'level' => 11, 'streak' => 9, 'active_days_ago' => 1],
            ['name' => 'Bùi Đức Thịnh', 'days_ago' => 39, 'goal' => 'muscle_gain', 'gender' => 'male', 'xp' => 2280, 'level' => 8, 'streak' => 3, 'active_days_ago' => 3],
            ['name' => 'Đỗ Hải Yến', 'days_ago' => 28, 'goal' => 'maintain', 'gender' => 'female', 'xp' => 1840, 'level' => 7, 'streak' => 4, 'active_days_ago' => 2],
            ['name' => 'Hoàng Gia Huy', 'days_ago' => 24, 'goal' => 'muscle_gain', 'gender' => 'male', 'xp' => 2510, 'level' => 9, 'streak' => 6, 'active_days_ago' => 0],
            ['name' => 'Ngô Thanh Trúc', 'days_ago' => 20, 'goal' => 'fat_loss', 'gender' => 'female', 'xp' => 1620, 'level' => 6, 'streak' => 2, 'active_days_ago' => 1],
            ['name' => 'Phan Tuấn Kiệt', 'days_ago' => 16, 'goal' => 'muscle_gain', 'gender' => 'male', 'xp' => 1290, 'level' => 5, 'streak' => 0, 'active_days_ago' => 9, 'banned_days_ago' => 2],
            ['name' => 'Tô Bảo Ngọc', 'days_ago' => 12, 'goal' => 'fat_loss', 'gender' => 'female', 'xp' => 1100, 'level' => 5, 'streak' => 4, 'active_days_ago' => 0],
            ['name' => 'Dương Quang Vinh', 'days_ago' => 9, 'goal' => 'maintain', 'gender' => 'male', 'xp' => 950, 'level' => 4, 'streak' => 0, 'active_days_ago' => 6, 'deleted_days_ago' => 4],
            ['name' => 'Lý Mỹ Duyên', 'days_ago' => 6, 'goal' => 'fat_loss', 'gender' => 'female', 'xp' => 780, 'level' => 4, 'streak' => 5, 'active_days_ago' => 0],
            ['name' => 'Trịnh Công Sơn', 'days_ago' => 5, 'goal' => 'muscle_gain', 'gender' => 'male', 'xp' => 640, 'level' => 3, 'streak' => 3, 'active_days_ago' => 1],
            ['name' => 'Huỳnh Lan Phương', 'days_ago' => 3, 'goal' => 'maintain', 'gender' => 'female', 'xp' => 520, 'level' => 3, 'streak' => 3, 'active_days_ago' => 0],
            ['name' => 'Mai Tiến Dũng', 'days_ago' => 2, 'goal' => 'muscle_gain', 'gender' => 'male', 'xp' => 390, 'level' => 2, 'streak' => 2, 'active_days_ago' => 0],
            ['name' => 'Võ Nhật Hạ', 'days_ago' => 1, 'goal' => 'fat_loss', 'gender' => 'female', 'xp' => 240, 'level' => 2, 'streak' => 1, 'active_days_ago' => 0],
        ];

        $users = collect();
        foreach ($profiles as $i => $p) {
            $createdAt = $now->copy()->subDays($p['days_ago'])->setTime(9 + ($i % 10), ($i * 7) % 60);
            $user = new User([
                'name' => $p['name'],
                'email' => sprintf('athlete%02d%s', $i + 1, self::SHOWCASE_EMAIL_DOMAIN),
                'password' => $passwordHash,
                'role' => 'user',
                'goal' => $p['goal'],
                'weight_kg' => $p['gender'] === 'male' ? 70.0 + ($i % 8) : 53.0 + ($i % 7),
                'height_cm' => $p['gender'] === 'male' ? 172.0 + ($i % 7) : 158.0 + ($i % 6),
                'birth_date' => '1997-06-15',
                'gender' => $p['gender'],
                'activity_level' => 'moderate',
                'email_verified_at' => $createdAt,
                'xp' => $p['xp'],
                'level' => $p['level'],
                'current_streak' => $p['streak'],
                'last_active_date' => $now->copy()->subDays($p['active_days_ago'])->toDateString(),
                'banned_at' => isset($p['banned_days_ago']) ? $now->copy()->subDays($p['banned_days_ago']) : null,
            ]);

            if (isset($p['deleted_days_ago'])) {
                $user->forceFill(['deleted_at' => $now->copy()->subDays($p['deleted_days_ago'])]);
            }

            $this->saveWithTimestamps($user, 1001 + $i, $createdAt);
            $users->push($user);
        }

        return $users;
    }

    private function seedDemoUserBodyMetrics(User $demoUser, Carbon $now): void
    {
        $existingDates = BodyMetric::where('user_id', $demoUser->id)
            ->pluck('log_date')
            ->map(fn ($d) => Carbon::parse($d)->toDateString())
            ->flip()
            ->all();

        // 14 points over the last 84 days showing lean recomp from 74.8kg -> 72.4kg
        $points = [
            [84, 74.8, 19.6], [77, 74.5, 19.3], [70, 74.2, 19.0], [63, 74.0, 18.7],
            [56, 73.7, 18.4], [49, 73.5, 18.1], [42, 73.3, 17.8], [35, 73.1, 17.5],
            [28, 72.9, 17.2], [21, 72.8, 16.9], [14, 72.6, 16.7], [7, 72.5, 16.5],
            [3, 72.4, 16.3], [0, 72.4, 16.2],
        ];

        $seq = 3001;
        foreach ($points as [$daysAgo, $weight, $fat]) {
            $date = $now->copy()->subDays($daysAgo)->setTime(7, 30);
            if (isset($existingDates[$date->toDateString()])) {
                continue;
            }

            $metric = new BodyMetric([
                'user_id' => $demoUser->id,
                'log_date' => $date->toDateString(),
                'weight_kg' => $weight,
                'body_fat_pct' => $fat,
                'height_cm' => 176.0,
            ]);
            $this->saveWithTimestamps($metric, $seq++, $date);
        }
    }

    private function seedDemoUserNutritionLogs(User $demoUser, Carbon $now): void
    {
        $menus = [
            'breakfast' => [
                ['Phở bò tái chín', 460, 28.0, 55.0, 12.0],
                ['Yến mạch sữa chua Hy Lạp & chuối', 380, 24.0, 52.0, 8.0],
                ['Bánh mì ốp la 2 trứng & dưa leo', 420, 22.0, 44.0, 16.0],
            ],
            'lunch' => [
                ['Cơm gạo lứt ức gà áp chảo & bông cải', 560, 46.0, 58.0, 14.0],
                ['Cơm tấm sườn nướng (ít mỡ)', 640, 38.0, 68.0, 21.0],
                ['Bún thịt nướng & rau sống', 540, 32.0, 62.0, 16.0],
            ],
            'dinner' => [
                ['Cá hồi áp chảo, khoai lang & salad', 520, 40.0, 42.0, 19.0],
                ['Thịt bò xào đậu cô ve & cơm trắng', 580, 39.0, 56.0, 20.0],
                ['Salad ức gà nướng mật ong', 410, 36.0, 28.0, 14.0],
            ],
        ];

        $seq = 4001;
        for ($daysAgo = 13; $daysAgo >= 0; $daysAgo--) {
            $day = $now->copy()->subDays($daysAgo);
            foreach (['breakfast' => 8, 'lunch' => 12, 'dinner' => 19] as $meal => $hour) {
                $item = $menus[$meal][$daysAgo % count($menus[$meal])];
                $ts = $day->copy()->setTime($hour, 15);
                $log = new NutritionLog([
                    'user_id' => $demoUser->id,
                    'log_date' => $day->toDateString(),
                    'meal_type' => $meal,
                    'food_name' => $item[0],
                    'calories' => $item[1],
                    'protein_g' => $item[2],
                    'carbs_g' => $item[3],
                    'fat_g' => $item[4],
                ]);
                $this->saveWithTimestamps($log, $seq++, $ts);
            }
        }
    }

    /**
     * @return Collection<int, WorkoutLog>
     */
    private function seedWorkouts(
        User $demoUser,
        Collection $showcaseUsers,
        Collection $exercises,
        Carbon $now
    ): Collection {
        $activeShowcaseUsers = $showcaseUsers->filter(fn (User $u) => !$u->trashed())->values();
        $notesPool = [
            'Buổi tập sức mạnh toàn thân, form ổn định.',
            'Tăng tạ nhẹ ở hiệp cuối, cảm nhận cơ tốt.',
            'Cardio kết hợp thân trên 45 phút.',
            'Tập thân dưới & core, nghỉ 60 giây giữa hiệp.',
        ];

        // 24 sessions for demo@fittrack.vn across 84 days + 70 across showcase users = 94 workouts
        $offsets = [
            // demo@fittrack.vn offsets (24 sessions, including 4 within 7d)
            0, 1, 3, 5, 8, 10, 13, 16, 19, 22, 25, 29, 33, 37, 41, 46, 51, 56, 61, 66, 71, 75, 79, 83,
        ];

        $workoutSeq = 5001;
        $setSeq = 6001;
        $createdWorkouts = collect();
        $exerciseList = $exercises->values();
        $exCount = $exerciseList->count();

        $createWorkoutWithSets = function (User $owner, int $daysAgo, int $index) use (
            &$workoutSeq,
            &$setSeq,
            $createdWorkouts,
            $exerciseList,
            $exCount,
            $notesPool,
            $now
        ): void {
            $ts = $now->copy()->subDays($daysAgo)->setTime(17 + ($index % 4), (10 + $index * 9) % 60);
            $workout = new WorkoutLog([
                'user_id' => $owner->id,
                'log_date' => $ts->toDateString(),
                'notes' => $notesPool[$index % count($notesPool)],
            ]);
            $this->saveWithTimestamps($workout, $workoutSeq++, $ts);
            $createdWorkouts->push($workout);

            // Skew exercise selection slightly toward first 5 exercises so Top 5 has a clear curve
            $setsForWorkout = 3 + ($index % 2);
            for ($s = 0; $s < $setsForWorkout; $s++) {
                $poolIdx = ($s < 2)
                    ? (($index + $s) % min(5, $exCount))
                    : (($index * 3 + $s) % $exCount);
                $exercise = $exerciseList[$poolIdx];

                $set = new WorkoutLogSet([
                    'workout_log_id' => $workout->id,
                    'exercise_id' => $exercise->id,
                    'set_number' => $s + 1,
                    'reps' => 8 + (($index + $s) % 7),
                    'weight_kg' => 20.0 + (($poolIdx + $s) * 5.0),
                    'duration_sec' => 45 + ($s * 10),
                ]);
                $this->saveWithTimestamps($set, $setSeq++, $ts);
            }
        };

        foreach ($offsets as $idx => $daysAgo) {
            $createWorkoutWithSets($demoUser, $daysAgo, $idx);
        }

        // 70 additional sessions across showcase users spanning 88 days (weighted toward recent 30d/7d)
        for ($i = 0; $i < 70; $i++) {
            $owner = $activeShowcaseUsers[$i % $activeShowcaseUsers->count()];
            if ($i < 16) {
                $daysAgo = $i % 7;
            } elseif ($i < 42) {
                $daysAgo = 7 + ($i % 23);
            } else {
                $daysAgo = 30 + (($i * 3) % 58);
            }
            $createWorkoutWithSets($owner, $daysAgo, $i + 24);
        }

        return $createdWorkouts;
    }

    /**
     * @return Collection<int, AiRecommendation>
     */
    private function seedAiRecommendations(User $demoUser, Collection $showcaseUsers, Carbon $now): Collection
    {
        $pool = $showcaseUsers->filter(fn (User $u) => !$u->trashed())->values()->prepend($demoUser);
        $goals = ['muscle_gain', 'fat_loss', 'maintain'];
        $seq = 7001;
        $created = collect();

        for ($i = 0; $i < 32; $i++) {
            if ($i < 7) {
                $daysAgo = $i;
            } elseif ($i < 19) {
                $daysAgo = 7 + (($i * 2) % 23);
            } else {
                $daysAgo = 30 + (($i * 5) % 58);
            }

            $ts = $now->copy()->subDays($daysAgo)->setTime(10 + ($i % 10), (15 + $i * 7) % 60);
            $isFallback = ($i % 6 === 5); // 5 fallback_used, 27 success
            $owner = $pool[$i % $pool->count()];

            $rec = new AiRecommendation([
                'user_id' => $owner->id,
                'type' => 'exercise_plan',
                'input_context_json' => [
                    'goal' => $goals[$i % count($goals)],
                    'days_per_week' => 3 + ($i % 3),
                    'equipment' => ['dumbbell', 'barbell', 'body weight'],
                ],
                'output_json' => [
                    'split' => $i % 2 === 0 ? 'Upper / Lower' : 'Push / Pull / Legs',
                    'sessions_count' => 4,
                    'summary' => 'Lịch tập tối ưu theo mục tiêu cá nhân và khả năng phục hồi.',
                ],
                'model_used' => $isFallback ? 'rule-based-fallback' : 'gemini-2.5-flash',
                'prompt_tokens' => $isFallback ? null : 780 + ($i * 21) % 650,
                'completion_tokens' => $isFallback ? null : 520 + ($i * 19) % 580,
                'latency_ms' => $isFallback ? (55 + $i * 4) : (1250 + ($i * 173) % 2100),
                'status' => $isFallback ? 'fallback_used' : 'success',
                'fallback_reason' => $isFallback ? 'llm_timeout' : null,
            ]);
            $this->saveWithTimestamps($rec, $seq++, $ts);
            $created->push($rec);
        }

        return $created;
    }

    /**
     * @param Collection<int, AiRecommendation> $recommendations
     */
    private function seedAiPlanAuditLogs(Collection $recommendations, Carbon $now): void
    {
        $seq = 10001;
        $goalModes = ['hypertrophy', 'fat_loss', 'hybrid'];
        $levels = ['beginner', 'intermediate', 'advanced'];

        foreach ($recommendations as $i => $rec) {
            $requestId = $this->showcaseUuid(20001 + $i);
            $loggedAt = $rec->created_at ? $rec->created_at->copy() : $now->copy();
            $goalMode = $goalModes[$i % count($goalModes)];
            $userLevel = $levels[$i % count($levels)];

            if ($rec->status === 'fallback_used') {
                // Attempt 1 failed LLM call -> RETRY, Attempt 2 failed -> FALLBACK
                $firstErr = ($i % 2 === 0) ? 'LLM_TIMEOUT' : 'INVALID_JSON';
                $attempts = [
                    [
                        'attempt_number' => 1,
                        'logged_at' => $loggedAt,
                        'safety_status' => 'FAIL',
                        'data_integrity_status' => 'PASS',
                        'action_taken' => 'RETRY',
                        'stage_failed' => 'LLM_CALL',
                        'error_code' => $firstErr,
                        'failed_reasons' => [$firstErr === 'LLM_TIMEOUT' ? 'LLM request exceeded 15s timeout.' : 'Malformed JSON returned by planner LLM.'],
                        'llm_latency_ms' => 4200,
                        'raw_response_excerpt' => '{"error":"upstream timeout or truncated json"}',
                    ],
                    [
                        'attempt_number' => 2,
                        'logged_at' => $loggedAt->copy()->addSeconds(3),
                        'safety_status' => 'FAIL',
                        'data_integrity_status' => 'FAIL',
                        'action_taken' => 'FALLBACK',
                        'stage_failed' => 'LLM_CALL',
                        'error_code' => 'LLM_TIMEOUT',
                        'failed_reasons' => ['Retry exhausted; switched to deterministic expert fallback template.'],
                        'llm_latency_ms' => 4500,
                        'raw_response_excerpt' => '{"error":"fallback_triggered"}',
                    ],
                ];
            } elseif ($i % 4 === 1) {
                // Attempt 1 rejected by judge/safety -> RETRY, Attempt 2 PASS
                $isJudgeFail = ($i % 8 === 1);
                $v1 = $isJudgeFail ? 82.0 : 88.0;
                $s1 = $isJudgeFail ? 78.0 : 85.0;
                $r1 = $isJudgeFail ? 84.0 : 89.0;
                $total1 = round($v1 * 0.4 + $s1 * 0.3 + $r1 * 0.3, 1);

                $attempts = [
                    [
                        'attempt_number' => 1,
                        'logged_at' => $loggedAt,
                        'safety_status' => $isJudgeFail ? 'PASS' : 'FAIL',
                        'data_integrity_status' => 'PASS',
                        'action_taken' => 'RETRY',
                        'stage_failed' => $isJudgeFail ? 'LLM_JUDGE' : 'LAYER1_SAFETY',
                        'error_code' => $isJudgeFail ? 'JUDGE_SCORE_LOW' : 'SAFETY_VIOLATION',
                        'failed_reasons' => [$isJudgeFail ? 'Judge weighted score below 90.0 acceptance threshold.' : 'Excessive weekly volume for beginner recovery profile.'],
                        'program_quality_score' => $total1,
                        'score_breakdown' => [
                            'volume_and_track_alignment' => $v1,
                            'structure_and_sub_muscle_coverage' => $s1,
                            'recovery_and_time' => $r1,
                        ],
                        'judge_model' => 'gemini-2.5-flash',
                        'judge_latency_ms' => 610,
                        'judge_score_json' => [
                            'volume_and_track_alignment' => [
                                'score' => $v1,
                                'rationale' => 'Tổng set nhóm cơ ngực/lưng mới đạt 9 set/tuần, thấp hơn ngưỡng MEV tối thiểu 10 set cho intermediate.',
                                'rules_applied' => ['RULE_VOLUME_WEEKLY_MEV (10-16 set/tuần)', 'RULE_TRACK_REP_RANGE'],
                            ],
                            'structure_and_sub_muscle_coverage' => [
                                'score' => $s1,
                                'rationale' => 'Thiếu biến thể góc nghiêng cho ngực trên và cơ đùi sau.',
                                'rules_applied' => ['RULE_COMPOUND_FIRST', 'RULE_SUB_MUSCLE_VARIETY'],
                            ],
                            'recovery_and_time' => [
                                'score' => $r1,
                                'rationale' => 'Thời lượng buổi tập đạt 54/60 phút, đảm bảo giãn cách 48h.',
                                'rules_applied' => ['RULE_SESSION_TIME_LIMIT (<= 60 phút)', 'RULE_RECOVERY_48H_GAP'],
                            ],
                        ],
                        'judge_rationale' => 'Phân bổ volume giữa nhóm cơ chính và phụ chưa đạt chuẩn MEV; yêu cầu sinh lại.',
                        'llm_latency_ms' => 1480,
                        'prompt_tokens' => 790,
                        'completion_tokens' => 520,
                        'raw_response_excerpt' => '{"sessions":[{"day":1,"exercises":["Squat"]}]}',
                    ],
                    [
                        'attempt_number' => 2,
                        'logged_at' => $loggedAt->copy()->addSeconds(2),
                        'safety_status' => 'PASS',
                        'data_integrity_status' => 'PASS',
                        'action_taken' => 'ACCEPT',
                        'program_quality_score' => 93.4,
                        'score_breakdown' => [
                            'volume_and_track_alignment' => 94.0,
                            'structure_and_sub_muscle_coverage' => 92.0,
                            'recovery_and_time' => 94.0,
                        ],
                        'judge_model' => 'gemini-2.5-flash',
                        'judge_latency_ms' => 560,
                        'judge_score_json' => [
                            'volume_and_track_alignment' => [
                                'score' => 94.0,
                                'rationale' => 'Đạt đủ 12-14 set/tuần cho từng nhóm cơ lớn và giữ đúng dải rep 6-12.',
                                'rules_applied' => ['RULE_VOLUME_WEEKLY_MEV (10-16 set/tuần)', 'RULE_TRACK_REP_RANGE'],
                            ],
                            'structure_and_sub_muscle_coverage' => [
                                'score' => 92.0,
                                'rationale' => 'Bài Compound đặt đầu buổi, kết hợp đủ bài cô lập cho vai/tay.',
                                'rules_applied' => ['RULE_COMPOUND_FIRST', 'RULE_SUB_MUSCLE_VARIETY'],
                            ],
                            'recovery_and_time' => [
                                'score' => 94.0,
                                'rationale' => 'Mỗi buổi ~52 phút (< trần 60 phút), các ngày tập luân phiên Upper/Lower hợp lý.',
                                'rules_applied' => ['RULE_SESSION_TIME_LIMIT (<= 60 phút)', 'RULE_RECOVERY_48H_GAP'],
                            ],
                        ],
                        'judge_rationale' => 'Lịch tập đạt chuẩn an toàn, cân bằng các nhóm cơ và thời gian phục hồi.',
                        'llm_latency_ms' => $rec->latency_ms,
                        'prompt_tokens' => $rec->prompt_tokens,
                        'completion_tokens' => $rec->completion_tokens,
                    ],
                ];
            } else {
                // Clean ACCEPT on attempt 1
                $v = round(91.0 + ($i % 6) * 1.2, 1);
                $s = round(90.5 + (($i + 2) % 6) * 1.1, 1);
                $r = round(91.5 + (($i + 4) % 5) * 1.2, 1);
                $total = round($v * 0.4 + $s * 0.3 + $r * 0.3, 1);

                $attempts = [
                    [
                        'attempt_number' => 1,
                        'logged_at' => $loggedAt,
                        'safety_status' => 'PASS',
                        'data_integrity_status' => 'PASS',
                        'action_taken' => 'ACCEPT',
                        'program_quality_score' => $total,
                        'score_breakdown' => [
                            'volume_and_track_alignment' => $v,
                            'structure_and_sub_muscle_coverage' => $s,
                            'recovery_and_time' => $r,
                        ],
                        'judge_model' => 'gemini-2.5-flash',
                        'judge_latency_ms' => 480 + ($i * 29) % 340,
                        'judge_score_json' => [
                            'volume_and_track_alignment' => [
                                'score' => $v,
                                'rationale' => 'Số set hàng tuần nằm trong vùng MEV-MAV mục tiêu và bám sát dải rep track đã chọn.',
                                'rules_applied' => ['RULE_VOLUME_WEEKLY_MEV', 'RULE_TRACK_REP_RANGE'],
                            ],
                            'structure_and_sub_muscle_coverage' => [
                                'score' => $s,
                                'rationale' => 'Sắp xếp Compound trước Isolation, phủ đa góc cơ ngực, lưng, đùi và tránh vùng chấn thương.',
                                'rules_applied' => ['RULE_COMPOUND_FIRST', 'RULE_INJURY_EQUIPMENT_SAFE'],
                            ],
                            'recovery_and_time' => [
                                'score' => $r,
                                'rationale' => 'Tổng thời gian ước tính trong giới hạn buổi tập và đảm bảo 48h phục hồi giữa các nhóm cơ trùng lặp.',
                                'rules_applied' => ['RULE_SESSION_TIME_LIMIT', 'RULE_RECOVERY_48H_GAP', 'RULE_INDIRECT_ARM_CAP_18'],
                            ],
                        ],
                        'judge_rationale' => 'Đáp ứng tốt mục tiêu tập luyện, cấu trúc buổi hợp lý và đủ thời gian phục hồi.',
                        'llm_latency_ms' => $rec->latency_ms,
                        'prompt_tokens' => $rec->prompt_tokens,
                        'completion_tokens' => $rec->completion_tokens,
                    ],
                ];
            }

            foreach ($attempts as $row) {
                $audit = new AiPlanAuditLog(array_merge([
                    'request_id' => $requestId,
                    'user_id' => $rec->user_id,
                    'ai_recommendation_id' => $rec->id,
                    'user_level' => $userLevel,
                    'assessment_confidence' => 'medium',
                    'goal_mode' => $goalMode,
                    'prompt_version' => 'v2.0.1',
                    'baseline_version' => '2.0.1-ready-for-testing',
                    'failed_reasons' => [],
                    'recovery_warnings' => [],
                    'hallucinated_exercises' => [],
                    'auto_substituted' => [],
                    'needs_review' => [],
                ], $row));
                $this->saveWithTimestamps($audit, $seq++, $row['logged_at']);
            }
        }
    }

    private function seedPoseCheckSessions(
        User $demoUser,
        Collection $showcaseUsers,
        Collection $exercises,
        Carbon $now
    ): void {
        $pool = $showcaseUsers->filter(fn (User $u) => !$u->trashed())->values()->prepend($demoUser);
        $poseExercises = $exercises->filter(fn (Exercise $e) => (bool) $e->has_pose_check)->values();
        if ($poseExercises->isEmpty()) {
            $poseExercises = $exercises->values();
        }

        $issueTemplates = [
            [
                'issue_code' => 'SHALLOW_SQUAT',
                'severity' => 'medium',
                'message' => 'Góc gối đáy rep chưa đạt độ sâu tiêu chuẩn.',
                'detail' => 'Góc gối đáy rep đạt 112.4° (> ngưỡng 105°), cần hạ sâu hơn.',
                'evidence' => ['measured' => 112.4, 'threshold' => 105.0, 'comparator' => '<=', 'unit' => '°'],
            ],
            [
                'issue_code' => 'FORWARD_LEAN',
                'severity' => 'medium',
                'message' => 'Thân người gập về trước hơi quá mức.',
                'detail' => 'Thân người gập về trước 48.2° vượt ngưỡng cho phép 42°.',
                'evidence' => ['measured' => 48.2, 'threshold' => 42.0, 'comparator' => '<=', 'unit' => '°'],
            ],
            [
                'issue_code' => 'KNEE_VALGUS',
                'severity' => 'high',
                'message' => 'Đầu gối chụm vào trong (Knee Valgus). Đẩy gối ra ngoài!',
                'detail' => 'Đầu gối có xu hướng chụm vào trong (tỷ lệ độ rộng gối/hông 0.71 < 0.78).',
                'evidence' => ['measured' => 0.71, 'threshold' => 0.78, 'comparator' => '>=', 'unit' => 'x'],
            ],
            [
                'issue_code' => 'HIP_SAG',
                'severity' => 'high',
                'message' => 'Hông bị võng xuống khi giữ tư thế.',
                'detail' => 'Hông bị võng xuống 151.0° (< ngưỡng 162°), cần siết chặt core.',
                'evidence' => ['measured' => 151.0, 'threshold' => 162.0, 'comparator' => '>=', 'unit' => '°'],
            ],
            [
                'issue_code' => 'ELBOW_FLARE',
                'severity' => 'low',
                'message' => 'Khuỷu tay mở hơi rộng so với thân người.',
                'detail' => 'Khuỷu tay mở rộng 76.5° (> ngưỡng 70°), tăng áp lực khớp vai.',
                'evidence' => ['measured' => 76.5, 'threshold' => 70.0, 'comparator' => '<=', 'unit' => '°'],
            ],
        ];

        $uploadDurations = [11.5, 24.0, 44.5, 68.0];
        $seq = 8001;

        for ($i = 0; $i < 26; $i++) {
            if ($i < 6) {
                $daysAgo = $i;
            } elseif ($i < 16) {
                $daysAgo = 7 + (($i * 2) % 22);
            } else {
                $daysAgo = 30 + (($i * 5) % 57);
            }

            $started = $now->copy()->subDays($daysAgo)->setTime(18, (5 + $i * 11) % 60);
            $mode = ($i % 3 === 0) ? 'upload' : 'realtime';
            $durationSec = $mode === 'upload' ? $uploadDurations[intdiv($i, 3) % count($uploadDurations)] : null;
            $processingSec = $mode === 'upload' ? (9 + (intdiv($i, 3) % 4) * 8) : 2;
            $completed = $started->copy()->addSeconds($processingSec);
            $isFailed = ($i % 9 === 8); // 3 failed, 23 completed
            $repCount = $isFailed ? null : (10 + ($i % 7));

            $feedbackJson = null;
            if (!$isFailed) {
                $repFeedback = [];
                for ($r = 1; $r <= $repCount; $r++) {
                    $t = round($r * 2.4, 1);
                    if ($r % 5 === 0) {
                        $tpl = $issueTemplates[($i + $r) % count($issueTemplates)];
                        $repFeedback[] = [
                            'rep_number' => $r,
                            'score' => 74,
                            'status' => 'BAD_FORM',
                            'is_rep_valid' => false,
                            'timestamp_sec' => $t,
                            'issues' => [$tpl],
                        ];
                    } elseif ($r === $repCount && $i % 4 === 2) {
                        $tpl = $issueTemplates[0];
                        $repFeedback[] = [
                            'rep_number' => $r,
                            'score' => 58,
                            'status' => 'NO_REP',
                            'is_rep_valid' => false,
                            'timestamp_sec' => $t,
                            'issues' => [$tpl],
                        ];
                    } else {
                        $repFeedback[] = [
                            'rep_number' => $r,
                            'score' => 96,
                            'status' => 'GOOD_REP',
                            'is_rep_valid' => true,
                            'timestamp_sec' => $t,
                            'issues' => [],
                        ];
                    }
                }

                $feedbackJson = [
                    'summary' => 'Biên độ chuyển động tốt, giữ lưng trung tính ở pha hạ người.',
                    'cues' => ['Giữ đầu gối thẳng hàng với mũi chân', 'Hít sâu trước khi hạ tạ'],
                    'rep_feedback' => $repFeedback,
                ];
            }

            $session = new PoseCheckSession([
                'user_id' => $pool[$i % $pool->count()]->id,
                'exercise_id' => $poseExercises[$i % $poseExercises->count()]->id,
                'mode' => $mode,
                'video_duration_sec' => $durationSec,
                'status' => $isFailed ? 'failed' : 'completed',
                'rep_count' => $repCount,
                'score' => $isFailed ? null : round(74.5 + (($i * 3.7) % 21.5), 1),
                'feedback_json' => $feedbackJson,
                'worker_version' => 'mediapipe-0.10.14',
                'error_code' => $isFailed ? 'LOW_LIGHT' : null,
                'error_message' => $isFailed ? 'Ánh sáng khung hình quá tối, không nhận diện đủ 33 điểm khớp.' : null,
                'processing_started_at' => $started,
                'completed_at' => $completed,
            ]);
            $this->saveWithTimestamps($session, $seq++, $started, $completed);
        }
    }

    private function seedWorkoutRoutines(User $demoUser, Collection $exercises, Carbon $now): void
    {
        $exList = $exercises->values();
        $ex = fn (int $idx) => $exList[$idx % $exList->count()];

        $routines = [
            [
                'title' => 'Upper / Lower Tăng Cơ 4 Buổi',
                'description' => 'Lịch tập cân bằng sức mạnh và phì đại cơ bắp 4 ngày/tuần.',
                'target_split' => 'upper_lower',
                'schedule_days' => ['monday', 'tuesday', 'thursday', 'friday'],
                'is_active' => true,
                'routine_data' => [
                    'days' => [
                        ['day' => 'monday', 'focus' => 'Upper A', 'exercises' => [['exercise_id' => $ex(1)->id, 'name' => $ex(1)->name, 'sets' => 4, 'reps' => '8-10']]],
                        ['day' => 'tuesday', 'focus' => 'Lower A', 'exercises' => [['exercise_id' => $ex(0)->id, 'name' => $ex(0)->name, 'sets' => 4, 'reps' => '6-8']]],
                    ],
                ],
                'days_ago' => 21,
            ],
            [
                'title' => 'Push / Pull / Legs Cơ Bản',
                'description' => 'Lịch tập 3 buổi linh hoạt cho tuần bận rộn.',
                'target_split' => 'ppl',
                'schedule_days' => ['monday', 'wednesday', 'friday'],
                'is_active' => false,
                'routine_data' => [
                    'days' => [
                        ['day' => 'monday', 'focus' => 'Push', 'exercises' => [['exercise_id' => $ex(3)->id, 'name' => $ex(3)->name, 'sets' => 3, 'reps' => '10-12']]],
                    ],
                ],
                'days_ago' => 45,
            ],
        ];

        $seq = 11001;
        foreach ($routines as $r) {
            $ts = $now->copy()->subDays($r['days_ago']);
            $routine = new WorkoutRoutine([
                'user_id' => $demoUser->id,
                'title' => $r['title'],
                'description' => $r['description'],
                'target_split' => $r['target_split'],
                'schedule_days' => $r['schedule_days'],
                'routine_data' => $r['routine_data'],
                'is_active' => $r['is_active'],
            ]);
            $this->saveWithTimestamps($routine, $seq++, $ts);
        }
    }

    /**
     * @param Collection<int, WorkoutLog> $workoutLogs
     */
    private function seedXpEvents(User $demoUser, Collection $workoutLogs, Carbon $now): void
    {
        $demoWorkouts = $workoutLogs->where('user_id', $demoUser->id)->values();
        $sources = ['workout_completed', 'nutrition_logged', 'pose_check_completed'];

        $seq = 12001;
        for ($i = 0; $i < 15; $i++) {
            $ts = $now->copy()->subDays($i * 2)->setTime(20, 0);
            $sourceType = $sources[$i % count($sources)];
            $event = new XpEvent([
                'user_id' => $demoUser->id,
                'event_key' => sprintf('showcase:xp:%03d', $i + 1),
                'source_type' => $sourceType,
                'source_id' => $sourceType === 'workout_completed' ? $demoWorkouts->get($i)?->id : null,
                'xp_delta' => 50 + ($i % 4) * 25,
                'created_at' => $ts,
            ]);
            $event->forceFill(['id' => $this->showcaseUuid($seq++)]);
            $event->save();
        }
    }

    private function seedPendingExercises(Collection $showcaseUsers, Carbon $now): void
    {
        $authors = $showcaseUsers->filter(fn (User $u) => !$u->trashed())->values();
        $items = [
            [
                'name' => 'Bulgarian Split Squat Với Tạ Đơn',
                'muscle_group' => 'Legs',
                'target_muscle' => 'quads',
                'equipment' => 'dumbbell',
                'difficulty' => 'intermediate',
                'description' => 'Bài tập đơn chân giúp tăng sức mạnh cơ đùi trước, cơ mông và cải thiện thăng bằng.',
                'instructions' => ['Đặt mu bàn chân sau lên ghế băng.', 'Hạ gối sau xuống gần chạm sàn, giữ thân người hơi nghiêng.', 'Đạp gót chân trước đứng lên vị trí ban đầu.'],
            ],
            [
                'name' => 'Incline Dumbbell Fly',
                'muscle_group' => 'Chest',
                'target_muscle' => 'pectorals',
                'equipment' => 'dumbbell',
                'difficulty' => 'beginner',
                'description' => 'Mở rộng lồng ngực trên ghế dốc 30 độ, tập trung vào phần ngực trên.',
                'instructions' => ['Nằm trên ghế dốc 30 độ, giữ hai tạ tay phía trên ngực.', 'Hơi cong khuỷu tay và mở rộng hai tay sang ngang.', 'Ép ngực kéo tạ về vị trí ban đầu.'],
            ],
            [
                'name' => 'Hollow Body Hold',
                'muscle_group' => 'Core',
                'target_muscle' => 'abs',
                'equipment' => 'body weight',
                'difficulty' => 'intermediate',
                'description' => 'Bài tập isometric siết chặt toàn bộ thành bụng và lưng dưới.',
                'instructions' => ['Nằm ngửa, ép sát thắt lưng xuống sàn.', 'Nâng vai và hai chân duỗi thẳng cách mặt đất 15cm.', 'Giữ tư thế trong 30–45 giây.'],
            ],
        ];

        foreach ($items as $i => $item) {
            $ts = $now->copy()->subDays(2 - ($i % 2))->setTime(14 + $i, 20);
            $exercise = new Exercise([
                'created_by' => $authors[$i % $authors->count()]->id,
                'name' => $item['name'],
                'description' => $item['description'],
                'muscle_group' => $item['muscle_group'],
                'category' => 'strength',
                'body_part' => strtolower($item['muscle_group']),
                'target_muscle' => $item['target_muscle'],
                'equipment' => $item['equipment'],
                'difficulty' => $item['difficulty'],
                'instructions' => $item['instructions'],
                'has_pose_check' => false,
                'has_ai_check' => false,
                'verified' => false,
                'status' => 'under_review',
            ]);
            $this->saveWithTimestamps($exercise, 2001 + $i, $ts);
        }
    }

    private function seedExerciseReports(
        Collection $showcaseUsers,
        Collection $exercises,
        Carbon $now
    ): void {
        $reporters = $showcaseUsers->filter(fn (User $u) => !$u->trashed())->values();
        $exList = $exercises->values();

        $reports = [
            ['reason' => 'incorrect_form', 'detail' => 'Ảnh minh hoạ đang bị lệch góc lưng dưới ở pha hạ tạ.'],
            ['reason' => 'misleading_tags', 'detail' => 'Bài này tác động chính vào vai sau nhưng đang gắn tag ngực.'],
            ['reason' => 'other', 'detail' => 'Video hướng dẫn hiện tải hơi chậm trên mạng di động.'],
            ['reason' => 'incorrect_form', 'detail' => 'Mô tả nhịp thở bị ngược giữa pha hít vào và thở ra.'],
        ];

        foreach ($reports as $i => $r) {
            $ts = $now->copy()->subDays(4 - $i)->setTime(16, 10 + $i * 5);
            $report = new ExerciseReport([
                'exercise_id' => $exList[$i % $exList->count()]->id,
                'reporter_id' => $reporters[$i % $reporters->count()]->id,
                'reason' => $r['reason'],
                'detail' => $r['detail'],
                'status' => 'pending',
            ]);
            $this->saveWithTimestamps($report, 2501 + $i, $ts);
        }
    }

    /**
     * @return Collection<int, CommunityPost>
     */
    private function seedCommunity(
        User $demoUser,
        Collection $showcaseUsers,
        Collection $workoutLogs,
        Carbon $now
    ): Collection {
        $authors = $showcaseUsers->filter(fn (User $u) => !$u->trashed())->values()->prepend($demoUser);
        $postsData = [
            ['content' => 'Hoàn thành mốc streak 6 ngày liên tiếp! Cảm giác form squat hôm nay ổn hơn tuần trước rất nhiều.', 'days_ago' => 0, 'likes' => 14],
            ['content' => 'Vừa test tính năng AI Pose cho Push-up đạt 92.4 điểm, máy nhắc giữ hông cao rất kịp lúc.', 'days_ago' => 1, 'likes' => 21],
            ['content' => 'Thực đơn hôm nay: ức gà áp chảo khoai lang + cá hồi buổi tối, đủ 125g protein mà vẫn nhẹ bụng.', 'days_ago' => 2, 'likes' => 9],
            ['content' => 'Ai đang tập lịch Upper/Lower 4 buổi/tuần chia sẻ kinh nghiệm sắp xếp ngày tập chân với mình nhé!', 'days_ago' => 4, 'likes' => 18],
            ['content' => 'Cán mốc Level 12 rồi anh em ơi! Mục tiêu tháng tới là chinh phục 100kg Deadlift chuẩn kỹ thuật.', 'days_ago' => 6, 'likes' => 27],
            ['content' => 'Chiều nay phòng gym đông quá nên ở nhà tập chuỗi bodyweight 30 phút vẫn ướt đẫm áo.', 'days_ago' => 9, 'likes' => 11],
            ['content' => 'AI Đề xuất bài tập gợi ý chuyển sang Superset cho nhóm tay sau khá ổn, tiết kiệm hẳn 15 phút.', 'days_ago' => 12, 'likes' => 16],
            ['content' => 'Cân sáng nay giảm thêm 0.6kg mỡ thừa sau 3 tuần giữ thâm hụt nhẹ 300 kcal/ngày.', 'days_ago' => 15, 'likes' => 23],
            ['content' => 'Nhắc nhẹ mọi người nhớ khởi động kỹ khớp vai trước khi vào bài đẩy ngực nhé.', 'days_ago' => 20, 'likes' => 12],
            ['content' => 'Bài đăng test kiểm duyệt nội dung cộng đồng (đã được ẩn để kiểm tra bộ lọc Admin).', 'days_ago' => 5, 'likes' => 0, 'deleted' => true],
        ];

        $commentTexts = [
            'Tuyệt vời quá bạn ơi, giữ vững phong độ nhé!',
            'Mình cũng đang theo lịch này, thấy phục hồi rất ổn.',
            'Chuẩn form luôn, chúc bạn sớm đạt PR mới!',
            'Cảm ơn bạn đã chia sẻ thực đơn rất chi tiết.',
        ];

        $postSeq = 9001;
        $commentSeq = 9501;
        $createdPosts = collect();

        foreach ($postsData as $i => $p) {
            $ts = $now->copy()->subDays($p['days_ago'])->setTime(19, 10 + $i);
            $post = new CommunityPost([
                'user_id' => $authors[$i % $authors->count()]->id,
                'content' => $p['content'],
                'workout_log_id' => $workoutLogs->get($i)?->id,
                'likes_count' => $p['likes'],
                'comments_count' => 0,
            ]);

            if (!empty($p['deleted'])) {
                $post->forceFill(['deleted_at' => $ts->copy()->addHour()]);
            }

            $this->saveWithTimestamps($post, $postSeq++, $ts);
            $createdPosts->push($post);

            if (!empty($p['deleted'])) {
                continue;
            }

            $numComments = ($i % 3) + 2; // 2..4 comments per visible post -> ~25 comments
            $activeCommentsCount = 0;

            for ($c = 0; $c < $numComments; $c++) {
                $cTs = $ts->copy()->addMinutes(20 + $c * 15);
                $isHiddenComment = ($i === 3 && $c === 1) || ($i === 6 && $c === 0);

                $comment = new PostComment([
                    'user_id' => $authors[($i + $c + 1) % $authors->count()]->id,
                    'post_id' => $post->id,
                    'content' => $isHiddenComment
                        ? 'Bình luận thử nghiệm đã bị ẩn để kiểm tra chức năng khôi phục.'
                        : $commentTexts[($i + $c) % count($commentTexts)],
                ]);

                if ($isHiddenComment) {
                    $comment->forceFill(['deleted_at' => $cTs->copy()->addMinutes(30)]);
                } else {
                    $activeCommentsCount++;
                }

                $this->saveWithTimestamps($comment, $commentSeq++, $cTs);
            }

            $previousPostTimestamps = $post->timestamps;
            $post->timestamps = false;
            $post->forceFill(['comments_count' => $activeCommentsCount])->save();
            $post->timestamps = $previousPostTimestamps;
        }

        return $createdPosts;
    }

    /**
     * @param Collection<int, CommunityPost> $posts
     */
    private function seedSocialGraph(
        User $demoUser,
        Collection $showcaseUsers,
        Collection $posts,
        Carbon $now
    ): void {
        $activeShowcaseUsers = $showcaseUsers->filter(fn (User $u) => !$u->trashed())->values();

        $followRows = [];
        foreach ($activeShowcaseUsers->take(5) as $idx => $target) {
            $ts = $now->copy()->subDays(10 - $idx);
            $followRows[] = [
                'follower_id' => $demoUser->id,
                'following_id' => $target->id,
                'created_at' => $ts,
                'updated_at' => $ts,
            ];
        }
        foreach ($activeShowcaseUsers->take(6) as $idx => $follower) {
            $ts = $now->copy()->subDays(8 - ($idx % 6));
            $followRows[] = [
                'follower_id' => $follower->id,
                'following_id' => $demoUser->id,
                'created_at' => $ts,
                'updated_at' => $ts,
            ];
        }
        if ($followRows !== []) {
            DB::table('user_follows')->insertOrIgnore($followRows);
        }

        $likeRows = [];
        $visiblePosts = $posts->filter(fn (CommunityPost $p) => !$p->trashed())->values();
        foreach ($visiblePosts as $pIdx => $post) {
            foreach ($activeShowcaseUsers->slice($pIdx % 3, 4) as $u) {
                $likeRows[] = [
                    'user_id' => $u->id,
                    'post_id' => $post->id,
                    'created_at' => $post->created_at ?? $now,
                    'updated_at' => $post->created_at ?? $now,
                ];
            }
            if ($pIdx % 2 === 0) {
                $likeRows[] = [
                    'user_id' => $demoUser->id,
                    'post_id' => $post->id,
                    'created_at' => $post->created_at ?? $now,
                    'updated_at' => $post->created_at ?? $now,
                ];
            }
        }
        if ($likeRows !== []) {
            DB::table('post_likes')->insertOrIgnore($likeRows);
        }
    }
}
