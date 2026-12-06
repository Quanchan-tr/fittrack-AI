package com.fittrack.app.data.models

import com.google.gson.JsonElement
import com.google.gson.annotations.SerializedName

// ── Exercises ───────────────────────────────────────────────
data class ExerciseDto(
    @SerializedName("id") val id: String,
    @SerializedName("name") val name: String,
    @SerializedName("category") val category: String? = null,
    @SerializedName("body_part") val bodyPart: String? = null,
    @SerializedName("muscle_group") val muscleGroup: String? = null,
    @SerializedName("target_muscle") val targetMuscle: String? = null,
    @SerializedName("secondary_muscles") val secondaryMuscles: List<String>? = null,
    @SerializedName("equipment") val equipment: String? = null,
    @SerializedName("difficulty") val difficulty: String? = null,
    @SerializedName("gif_url") val gifUrl: String? = null,
    @SerializedName("thumbnail_url") val thumbnailUrl: String? = null,
    @SerializedName("has_ai_check") val hasAiCheck: Boolean = false,
    @SerializedName("has_pose_check") val hasPoseCheck: Boolean = false,
    @SerializedName("pose_rules_key") val poseRulesKey: String? = null,
    @SerializedName("description") val description: String? = null,
    @SerializedName("instructions") val rawInstructions: JsonElement? = null
) {
    val instructions: List<String>
        get() {
            if (rawInstructions == null || rawInstructions.isJsonNull) {
                return splitDescriptionToSteps(description)
            }
            if (rawInstructions.isJsonArray) {
                return rawInstructions.asJsonArray.mapNotNull { if (it.isJsonPrimitive) it.asString else null }
            }
            if (rawInstructions.isJsonObject) {
                val obj = rawInstructions.asJsonObject
                val text = when {
                    obj.has("vi") && obj.get("vi").isJsonPrimitive -> obj.get("vi").asString
                    obj.has("en") && obj.get("en").isJsonPrimitive -> obj.get("en").asString
                    else -> obj.entrySet().firstOrNull()?.value?.let { if (it.isJsonPrimitive) it.asString else null }
                }
                return splitDescriptionToSteps(text ?: description)
            }
            if (rawInstructions.isJsonPrimitive) {
                return splitDescriptionToSteps(rawInstructions.asString)
            }
            return splitDescriptionToSteps(description)
        }

    private fun splitDescriptionToSteps(text: String?): List<String> {
        if (text.isNullOrBlank()) return emptyList()
        val steps = text.split(Regex("(?<=[.!?])\\s+"))
            .map { it.trim() }
            .filter { it.length > 5 }
        return if (steps.isNotEmpty()) steps else listOf(text.trim())
    }
}

data class CreateExerciseRequest(
    @SerializedName("name") val name: String,
    @SerializedName("description") val description: String,
    @SerializedName("muscle_group") val muscleGroup: String,
    @SerializedName("equipment") val equipment: String,
    @SerializedName("difficulty") val difficulty: String = "beginner"
)

// ── Workout Routines & Logs ─────────────────────────────────
data class WorkoutRoutineDto(
    @SerializedName("id") val id: String,
    @SerializedName("title") val title: String,
    @SerializedName("description") val description: String? = null,
    @SerializedName("target_split") val targetSplit: String? = null,
    @SerializedName("estimated_minutes") val estimatedMinutes: Int = 45,
    @SerializedName("is_active") val isActive: Boolean = false,
    @SerializedName("routine_data") val routineData: Map<String, Any>? = null,
    @SerializedName("schedule_days") val scheduleDays: List<String>? = null
)

data class CreateRoutineRequest(
    @SerializedName("title") val title: String,
    @SerializedName("description") val description: String? = null,
    @SerializedName("target_split") val targetSplit: String? = "full_body",
    @SerializedName("schedule_days") val scheduleDays: List<String> = listOf("monday", "wednesday", "friday"),
    @SerializedName("routine_data") val routineData: Map<String, Any>? = null,
    @SerializedName("is_active") val isActive: Boolean = true
)

data class RoutineSetLocal(
    var setNumber: Int,
    var weightKg: Float? = null,
    var reps: Int? = null
)

data class RoutineExerciseLocal(
    val exerciseId: String,
    val name: String,
    val targetMuscle: String = "Toàn thân",
    val equipment: String = "Tự do",
    val gifUrl: String? = null,
    val instructions: List<String> = emptyList(),
    var setsCount: Int = 3,
    var reps: Int = 10,
    var weightKg: Float = 20f,
    var restSeconds: Int = 60,
    var note: String = "",
    var sets: MutableList<RoutineSetLocal> = mutableListOf()
)

data class CreateWorkoutLogRequest(
    @SerializedName("log_date") val logDate: String,
    @SerializedName("notes") val notes: String? = null,
    @SerializedName("routine_id") val routineId: String? = null,
    @SerializedName("duration_sec") val durationSec: Int? = null
)

data class CompleteWorkoutLogRequest(
    @SerializedName("routine_id") val routineId: String? = null,
    @SerializedName("duration_sec") val durationSec: Int? = null,
    @SerializedName("notes") val notes: String? = null
)

data class CompleteWorkoutLogData(
    @SerializedName("log") val log: WorkoutLogDto? = null,
    @SerializedName("gamification") val gamification: GamificationDto? = null,
    @SerializedName("message") val message: String? = null
)

data class ApplyAiScheduleRoutineItem(
    @SerializedName("title") val title: String,
    @SerializedName("description") val description: String? = null,
    @SerializedName("target_split") val targetSplit: String? = "full_body",
    @SerializedName("schedule_days") val scheduleDays: List<String>,
    @SerializedName("routine_data") val routineData: Map<String, Any>? = null,
    @SerializedName("is_active") val isActive: Boolean = true
)

data class ApplyAiScheduleRequest(
    @SerializedName("conflict_strategy") val conflictStrategy: String = "overwrite",
    @SerializedName("routines") val routines: List<ApplyAiScheduleRoutineItem>
)

data class ApplyAiScheduleData(
    @SerializedName("created") val created: List<WorkoutRoutineDto> = emptyList(),
    @SerializedName("updated") val updated: List<WorkoutRoutineDto> = emptyList(),
    @SerializedName("deleted_ids") val deletedIds: List<String> = emptyList()
)

data class AddWorkoutSetRequest(
    @SerializedName("exercise_id") val exerciseId: String,
    @SerializedName("set_number") val setNumber: Int,
    @SerializedName("reps") val reps: Int,
    @SerializedName("weight_kg") val weightKg: Double,
    @SerializedName("duration_sec") val durationSec: Int? = null
)

data class WorkoutLogDto(
    @SerializedName("id") val id: String,
    @SerializedName("user_id") val userId: String,
    @SerializedName("routine_id") val routineId: String? = null,
    @SerializedName("log_date") val logDate: String,
    @SerializedName("notes") val notes: String? = null,
    @SerializedName("duration_sec") val durationSec: Int? = null,
    @SerializedName("completed_at") val completedAt: String? = null,
    @SerializedName("status") val status: String? = null,
    @SerializedName("total_xp_earned") val totalXpEarned: Int = 0,
    @SerializedName("sets") val sets: List<WorkoutLogSetDto>? = null
)

data class WorkoutLogSetDto(
    @SerializedName("id") val id: String? = null,
    @SerializedName("workout_log_id") val workoutLogId: String? = null,
    @SerializedName("exercise_id") val exerciseId: String? = null,
    @SerializedName("set_number") val setNumber: Int = 1,
    @SerializedName("reps") val reps: Int = 0,
    @SerializedName("weight_kg") val weightKg: Double? = 0.0,
    @SerializedName("duration_sec") val durationSec: Int? = 0,
    @SerializedName("exercise") val exercise: ExerciseDto? = null
)

// ── Nutrition Logs ──────────────────────────────────────────
data class NutritionLogDto(
    @SerializedName("id") val id: String,
    @SerializedName("meal_type") val mealType: String,
    @SerializedName("food_name") val foodName: String,
    @SerializedName("calories") val calories: Int,
    @SerializedName("protein_g") val proteinGrams: Double = 0.0,
    @SerializedName("carbs_g") val carbsGrams: Double = 0.0,
    @SerializedName("fat_g") val fatGrams: Double = 0.0,
    @SerializedName("log_date") val logDate: String? = null,
    @SerializedName("xp_awarded") val xpAwarded: Int = 0,
    @SerializedName("gamification") val gamification: GamificationDto? = null
)

data class CreateNutritionLogRequest(
    @SerializedName("log_date") val logDate: String,
    @SerializedName("meal_type") val mealType: String,
    @SerializedName("food_name") val foodName: String,
    @SerializedName("calories") val calories: Int,
    @SerializedName("protein_g") val proteinGrams: Double = 0.0,
    @SerializedName("carbs_g") val carbsGrams: Double = 0.0,
    @SerializedName("fat_g") val fatGrams: Double = 0.0
)

data class FoodItemDto(
    @SerializedName("id") val id: String,
    @SerializedName("name") val name: String,
    @SerializedName("category") val category: String,
    @SerializedName("item_type") val itemType: String? = "DISH",
    @SerializedName("base_serving") val baseServing: String? = null,
    @SerializedName("serving_size") val servingSize: String? = null,
    @SerializedName("serving_weight_g") val servingWeightG: Double? = 100.0,
    @SerializedName("base_calories") val baseCalories: Int = 0,
    @SerializedName("calories") val calories: Int = 0,
    @SerializedName("protein") val protein: Double = 0.0,
    @SerializedName("carbs") val carbs: Double = 0.0,
    @SerializedName("fat") val fat: Double = 0.0,
    @SerializedName("fiber") val fiber: Double? = 0.0,
    @SerializedName("description") val description: String? = null,
    @SerializedName("tags") val tags: List<String>? = null,
    @SerializedName("name_en") val nameEn: String? = null
)

// ── Body Metrics ────────────────────────────────────────────
data class BodyMetricDto(
    @SerializedName("id") val id: String,
    @SerializedName("weight_kg") val weightKg: Double,
    @SerializedName("body_fat_pct") val bodyFatPct: Double? = null,
    @SerializedName("height_cm") val heightCm: Double? = null,
    @SerializedName("chest_cm") val chestCm: Double? = null,
    @SerializedName("waist_cm") val waistCm: Double? = null,
    @SerializedName("arm_cm") val armCm: Double? = null,
    @SerializedName("thigh_cm") val thighCm: Double? = null,
    @SerializedName("hip_cm") val hipCm: Double? = null,
    @SerializedName("log_date") val logDate: String? = null
)

data class CreateBodyMetricRequest(
    @SerializedName("log_date") val logDate: String,
    @SerializedName("weight_kg") val weightKg: Double? = null,
    @SerializedName("body_fat_pct") val bodyFatPct: Double? = null,
    @SerializedName("height_cm") val heightCm: Double? = null,
    @SerializedName("chest_cm") val chestCm: Double? = null,
    @SerializedName("waist_cm") val waistCm: Double? = null,
    @SerializedName("arm_cm") val armCm: Double? = null,
    @SerializedName("thigh_cm") val thighCm: Double? = null,
    @SerializedName("hip_cm") val hipCm: Double? = null
)

data class SavedComboLocal(
    val id: String,
    val name: String,
    val calories: Int,
    val protein: Int,
    val carbs: Int,
    val fat: Int,
    val itemsText: String
)

// ── AI Planner ──────────────────────────────────────────────
data class GenerateAiPlanRequest(
    @SerializedName("goal") val goal: String = "gain_muscle",
    @SerializedName("split_type") val splitType: String = "auto",
    @SerializedName("days_per_week") val daysPerWeek: Int = 4,
    @SerializedName("duration_minutes") val durationMinutes: Int = 60,
    @SerializedName("equipment") val equipment: String = "all",
    @SerializedName("injuries") val injuries: List<String> = emptyList(),
    @SerializedName("experience") val experience: String? = null,
    @SerializedName("focus_muscles") val focusMuscles: List<String> = emptyList(),
    @SerializedName("target_days") val targetDays: List<String>? = null,
    @SerializedName("auto_save") val autoSave: Boolean = false
)

data class AiPlanJobDto(
    @SerializedName("job_id") val jobId: String? = null,
    @SerializedName("status") val status: String? = null,
    @SerializedName("plan") val plan: Any? = null,
    @SerializedName("fallback_reason") val fallbackReason: String? = null
)

// ── Community ───────────────────────────────────────────────
data class CommunityMediaItemDto(
    @SerializedName("url") val url: String,
    @SerializedName("type") val type: String = "image"
)

data class CommunityWorkoutSetDto(
    @SerializedName("set_number") val setNumber: Int = 1,
    @SerializedName("weight_kg") val weightKg: Double? = null,
    @SerializedName("reps") val reps: Int? = null,
    @SerializedName("duration_sec") val durationSec: Int? = null
)

data class CommunityWorkoutExerciseDto(
    @SerializedName("exercise_id") val exerciseId: String? = null,
    @SerializedName("name") val name: String,
    @SerializedName("target_muscle") val targetMuscle: String? = null,
    @SerializedName("equipment") val equipment: String? = null,
    @SerializedName("sets") val sets: List<CommunityWorkoutSetDto> = emptyList()
)

data class CommunityWorkoutSnapshotDto(
    @SerializedName("source") val source: String? = "routine",
    @SerializedName("id") val id: String? = null,
    @SerializedName("title") val title: String,
    @SerializedName("date") val date: String? = null,
    @SerializedName("duration_min") val durationMin: Int? = null,
    @SerializedName("total_volume_kg") val totalVolumeKg: Double? = null,
    @SerializedName("exercises") val exercises: List<CommunityWorkoutExerciseDto> = emptyList()
)

data class CommunityMealItemDto(
    @SerializedName("id") val id: String? = null,
    @SerializedName("food_name") val foodName: String,
    @SerializedName("meal_type") val mealType: String? = null,
    @SerializedName("log_date") val logDate: String? = null,
    @SerializedName("calories") val calories: Int = 0,
    @SerializedName("protein_grams") val proteinGrams: Double = 0.0,
    @SerializedName("carbs_grams") val carbsGrams: Double = 0.0,
    @SerializedName("fat_grams") val fatGrams: Double = 0.0
)

data class CommunityMealSnapshotDto(
    @SerializedName("title") val title: String? = null,
    @SerializedName("total_calories") val totalCalories: Int = 0,
    @SerializedName("total_protein") val totalProtein: Double = 0.0,
    @SerializedName("total_carbs") val totalCarbs: Double = 0.0,
    @SerializedName("total_fat") val totalFat: Double = 0.0,
    @SerializedName("items") val items: List<CommunityMealItemDto> = emptyList()
)

data class CommunityPostDto(
    @SerializedName("id") val id: String,
    @SerializedName("user_id") val userId: String,
    @SerializedName("user_name") val userName: String? = null,
    @SerializedName("user") val user: CommentUserDto? = null,
    @SerializedName("content") val content: String = "",
    @SerializedName("media_url") val mediaUrl: String? = null,
    @SerializedName("media_type") val mediaType: String? = null,
    @SerializedName("media_items") val mediaItems: List<CommunityMediaItemDto>? = null,
    @SerializedName("workout_log_id") val workoutLogId: String? = null,
    @SerializedName("workout_snapshot") val workoutSnapshot: CommunityWorkoutSnapshotDto? = null,
    @SerializedName("meal_snapshot") val mealSnapshot: CommunityMealSnapshotDto? = null,
    @SerializedName("likes_count") val likesCount: Int = 0,
    @SerializedName("comments_count") val commentsCount: Int = 0,
    @SerializedName("is_liked") val isLiked: Boolean = false,
    @SerializedName("preview_comments") val previewComments: List<PostCommentDto>? = emptyList(),
    @SerializedName("created_at") val createdAt: String? = null
) {
    val displayAuthor: String
        get() = user?.name?.takeIf { it.isNotBlank() }
            ?: userName?.takeIf { it.isNotBlank() }
            ?: "Người dùng FitTrack"

    val safePreviewComments: List<PostCommentDto>
        get() = previewComments.orEmpty()

    val isVideoMedia: Boolean
        get() {
            if (mediaType.equals("video", ignoreCase = true)) return true
            val firstMedia = resolvedMediaItems.firstOrNull()
            if (firstMedia?.type.equals("video", ignoreCase = true)) return true
            val clean = (firstMedia?.url ?: mediaUrl)?.substringBefore('?')?.lowercase().orEmpty()
            return clean.endsWith(".mp4") || clean.endsWith(".mov") ||
                clean.endsWith(".webm") || clean.endsWith(".mkv")
        }

    val resolvedMediaItems: List<CommunityMediaItemDto>
        get() {
            val explicit = mediaItems?.filter { it.url.isNotBlank() }.orEmpty()
            if (explicit.isNotEmpty()) return explicit
            val fallbackUrl = mediaUrl?.takeIf { it.isNotBlank() } ?: return emptyList()
            val fallbackType = if (mediaType.equals("video", ignoreCase = true)) "video" else "image"
            return listOf(CommunityMediaItemDto(url = fallbackUrl, type = fallbackType))
        }
}

data class CreatePostRequest(
    @SerializedName("content") val content: String,
    @SerializedName("media_url") val mediaUrl: String? = null,
    @SerializedName("media_type") val mediaType: String? = null,
    @SerializedName("media_items") val mediaItems: List<CommunityMediaItemDto>? = null,
    @SerializedName("workout_log_id") val workoutLogId: String? = null,
    @SerializedName("workout_snapshot") val workoutSnapshot: CommunityWorkoutSnapshotDto? = null,
    @SerializedName("meal_snapshot") val mealSnapshot: CommunityMealSnapshotDto? = null,
    @SerializedName("pose_check_session_id") val poseCheckSessionId: String? = null
)

data class CommentUserDto(
    @SerializedName("id") val id: String,
    @SerializedName("name") val name: String,
    @SerializedName("avatar_url") val avatarUrl: String? = null,
    @SerializedName("level") val level: Int = 1
)

data class PostCommentDto(
    @SerializedName("id") val id: String,
    @SerializedName("post_id") val postId: String? = null,
    @SerializedName("parent_id") val parentId: String? = null,
    @SerializedName("user_id") val userId: String? = null,
    @SerializedName("content") val content: String,
    @SerializedName("likes_count") val likesCount: Int = 0,
    @SerializedName("is_liked") val isLiked: Boolean = false,
    @SerializedName("created_at") val createdAt: String? = null,
    @SerializedName("user") val user: CommentUserDto? = null
)

data class CreateCommentRequest(
    @SerializedName("content") val content: String,
    @SerializedName("parent_id") val parentId: String? = null
)

data class PostLikeUserDto(
    @SerializedName("id") val id: String,
    @SerializedName("name") val name: String,
    @SerializedName("avatar_url") val avatarUrl: String? = null,
    @SerializedName("level") val level: Int = 1,
    @SerializedName("is_following") val isFollowing: Boolean = false,
    @SerializedName("is_self") val isSelf: Boolean = false
)

data class CommunityMediaUploadDto(
    @SerializedName("url") val url: String,
    @SerializedName("path") val path: String? = null,
    @SerializedName("media_type") val mediaType: String
)

data class CommentLikeToggleDto(
    @SerializedName("comment_id") val commentId: String,
    @SerializedName("liked") val liked: Boolean,
    @SerializedName("likes_count") val likesCount: Int
)

data class SuggestedAthleteDto(
    @SerializedName("id") val id: String,
    @SerializedName("name") val name: String,
    @SerializedName("avatar_url") val avatarUrl: String? = null,
    @SerializedName("level") val level: Int = 1,
    @SerializedName("current_streak") val currentStreak: Int = 0,
    @SerializedName("goal") val goal: String? = null,
    @SerializedName("badge") val badge: String? = null,
    @SerializedName("followers_count") val followersCount: Int = 0,
    @SerializedName("is_following") val isFollowing: Boolean = false
)

data class FollowToggleResponse(
    @SerializedName("user_id") val userId: String,
    @SerializedName("following") val following: Boolean,
    @SerializedName("followers_count") val followersCount: Int
)

// ── 3D Avatar & Wardrobe ────────────────────────────────────
data class AvatarData(
    @SerializedName("gender") val gender: String = "male",
    @SerializedName("config") val config: AvatarConfigDto? = null,
    @SerializedName("equipped") val equipped: Map<String, AvatarItemDto?> = emptyMap(),
    @SerializedName("inventory") val inventory: List<AvatarItemDto>? = emptyList(),
    @SerializedName("catalog") val catalog: List<AvatarItemDto>? = emptyList()
)

data class AvatarEquipResponseData(
    @SerializedName("gender") val gender: String = "male",
    @SerializedName("equipped") val equipped: Map<String, AvatarItemDto?> = emptyMap()
)

data class AvatarConfigDto(
    @SerializedName("gender") val gender: String = "male",
    @SerializedName("skin_tone") val skinTone: String = "#F5D0C5",
    @SerializedName("equipped_shirt") val equippedShirt: String? = "shirt_basic_gray",
    @SerializedName("equipped_pants") val equippedPants: String? = "pants_basic_dark",
    @SerializedName("equipped_head") val equippedHead: String? = "head_none",
    @SerializedName("equipped_shoes") val equippedShoes: String? = "shoes_basic_white",
    @SerializedName("equipped_weapon") val equippedWeapon: String? = "weapon_none",
    @SerializedName("equipped_aura") val equippedAura: String? = "aura_none",
    @SerializedName("equipped_jewelry") val equippedJewelry: String? = "jewelry_none"
)

data class AvatarColorsDto(
    @SerializedName("primary") val primary: String? = null,
    @SerializedName("secondary") val secondary: String? = null
)

data class AvatarItemDto(
    @SerializedName("id") val id: String,
    @SerializedName("item_code") val itemCode: String? = null,
    @SerializedName("slot") val slot: String,
    @SerializedName("name") val name: String,
    @SerializedName("gender") val gender: String? = null,
    @SerializedName("rarity") val rarity: String = "common",
    @SerializedName("model_id") val modelId: String? = null,
    @SerializedName("color_hex") val colorHex: String? = null,
    @SerializedName("colors") val colors: AvatarColorsDto? = null,
    @SerializedName("unlock_type") val unlockType: String = "DEFAULT",
    @SerializedName("unlock_value") val unlockValue: Int = 0,
    @SerializedName("unlock_level") val unlockLevel: Int = 0,
    @SerializedName("hides_hair") val hidesHair: Boolean = false,
    @SerializedName("theme") val theme: String? = null
) {
    val resolvedPrimaryColor: String
        get() = colors?.primary?.takeIf { it.isNotBlank() }
            ?: colorHex?.takeIf { it.isNotBlank() }
            ?: "#FF5722"

    val resolvedSecondaryColor: String
        get() = colors?.secondary?.takeIf { it.isNotBlank() }
            ?: resolvedPrimaryColor

    val resolvedCode: String
        get() = itemCode?.takeIf { it.isNotBlank() }
            ?: modelId?.takeIf { it.isNotBlank() }
            ?: id
}

// ── Pose Check ──────────────────────────────────────────────
data class PoseRealtimeResultRequest(
    @SerializedName("exercise_id") val exerciseId: String,
    @SerializedName("rep_count") val repCount: Int,
    @SerializedName("score") val score: Int,
    @SerializedName("feedback_json") val feedbackJson: Map<String, Any> = emptyMap()
)

data class PoseUploadResponseDto(
    @SerializedName("session_id") val sessionId: String,
    @SerializedName("status") val status: String? = null
)

data class PoseSessionDto(
    @SerializedName("id") val id: String,
    @SerializedName("exercise_id") val exerciseId: String? = null,
    @SerializedName("mode") val mode: String? = null,
    @SerializedName("status") val status: String? = null,
    @SerializedName("rep_count") val repCount: Int? = null,
    @SerializedName("score") val score: Double? = null,
    @SerializedName("feedback_json") val feedbackJson: com.google.gson.JsonElement? = null,
    @SerializedName("error_message") val errorMessage: String? = null,
    @SerializedName("created_at") val createdAt: String? = null,
    @SerializedName("xp_awarded") val xpAwarded: Int = 0,
    @SerializedName("gamification") val gamification: GamificationDto? = null
)

data class EquipAvatarRequest(
    @SerializedName("gender") val gender: String = "male",
    @SerializedName("headwear_id") val headwearId: String? = null,
    @SerializedName("hair_id") val hairId: String? = null,
    @SerializedName("top_id") val topId: String? = null,
    @SerializedName("bottom_id") val bottomId: String? = null,
    @SerializedName("shoes_id") val shoesId: String? = null,
    @SerializedName("accessory_id") val accessoryId: String? = null,
    @SerializedName("special_id") val specialId: String? = null
)

private fun parseRoutineExerciseObject(obj: com.google.gson.JsonObject): RoutineExerciseLocal? {
    val nestedEx = obj.getAsJsonObject("exercise")
    val name = nestedEx?.get("name")?.takeIf { !it.isJsonNull }?.asString
        ?: obj.get("name")?.takeIf { !it.isJsonNull }?.asString
        ?: obj.get("exercise_name")?.takeIf { !it.isJsonNull }?.asString
        ?: return null
    val exId = nestedEx?.get("id")?.takeIf { !it.isJsonNull }?.asString
        ?: obj.get("exerciseId")?.takeIf { !it.isJsonNull }?.asString
        ?: obj.get("exercise_id")?.takeIf { !it.isJsonNull }?.asString
        ?: "ex-${name.hashCode()}"
    val targetMuscle = nestedEx?.get("target_muscle")?.takeIf { !it.isJsonNull }?.asString
        ?: obj.get("targetMuscle")?.takeIf { !it.isJsonNull }?.asString
        ?: obj.get("muscle_group")?.takeIf { !it.isJsonNull }?.asString
        ?: "Toàn thân"
    val equipment = nestedEx?.get("equipment")?.takeIf { !it.isJsonNull }?.asString
        ?: obj.get("equipment")?.takeIf { !it.isJsonNull }?.asString
        ?: "Tự do"
    val gifUrl = nestedEx?.get("gif_url")?.takeIf { !it.isJsonNull }?.asString
        ?: nestedEx?.get("gifPlaceholderUrl")?.takeIf { !it.isJsonNull }?.asString
        ?: obj.get("gifUrl")?.takeIf { !it.isJsonNull }?.asString
        ?: obj.get("gif_url")?.takeIf { !it.isJsonNull }?.asString

    val setsList = mutableListOf<RoutineSetLocal>()
    val setsElem = obj.get("sets")
    if (setsElem != null && setsElem.isJsonArray) {
        setsElem.asJsonArray.forEachIndexed { idx, sElem ->
            if (sElem.isJsonObject) {
                val sObj = sElem.asJsonObject
                val num = sObj.get("setNumber")?.takeIf { !it.isJsonNull }?.asInt
                    ?: sObj.get("set_number")?.takeIf { !it.isJsonNull }?.asInt
                    ?: (idx + 1)
                val wt = sObj.get("weightKg")?.takeIf { !it.isJsonNull }?.asFloat
                    ?: sObj.get("weight_kg")?.takeIf { !it.isJsonNull }?.asFloat
                val rp = sObj.get("reps")?.takeIf { !it.isJsonNull }?.asInt
                setsList.add(RoutineSetLocal(setNumber = num, weightKg = wt, reps = rp))
            }
        }
    }

    val rawSetsCount = obj.get("setsCount")?.takeIf { !it.isJsonNull }?.asInt
        ?: if (setsElem != null && setsElem.isJsonPrimitive) setsElem.asInt else null
    val setsCount = (if (setsList.isNotEmpty()) setsList.size else rawSetsCount ?: 1).coerceAtLeast(1)
    val repsStr = obj.get("reps")?.takeIf { !it.isJsonNull }?.asString
    val defaultReps: Int? = repsStr?.let { Regex("\\d+").find(it)?.value?.toIntOrNull() }
        ?: setsList.firstOrNull()?.reps
    val defaultWeight: Float? = obj.get("weightKg")?.takeIf { !it.isJsonNull }?.asFloat
        ?: obj.get("weight_kg")?.takeIf { !it.isJsonNull }?.asFloat
        ?: setsList.firstOrNull()?.weightKg
    val restSeconds = obj.get("restSeconds")?.takeIf { !it.isJsonNull }?.asInt
        ?: obj.get("rest_seconds")?.takeIf { !it.isJsonNull }?.asInt
        ?: 60
    val noteText = obj.get("note")?.takeIf { !it.isJsonNull }?.asString
        ?: obj.get("notes")?.takeIf { !it.isJsonNull }?.asString
        ?: ""

    if (setsList.isEmpty()) {
        for (i in 1..setsCount) {
            setsList.add(RoutineSetLocal(setNumber = i, weightKg = defaultWeight, reps = defaultReps))
        }
    }

    return RoutineExerciseLocal(
        exerciseId = exId,
        name = name,
        targetMuscle = targetMuscle,
        equipment = equipment,
        gifUrl = gifUrl,
        setsCount = setsCount,
        reps = defaultReps ?: 0,
        weightKg = defaultWeight ?: 0f,
        restSeconds = restSeconds,
        note = noteText,
        sets = setsList
    )
}

fun extractRoutineExercises(routineData: Map<String, Any>?): List<RoutineExerciseLocal> {
    if (routineData.isNullOrEmpty()) return emptyList()
    return try {
        val gson = com.google.gson.Gson()
        val root = com.google.gson.JsonParser.parseString(gson.toJson(routineData)).asJsonObject
        val out = mutableListOf<RoutineExerciseLocal>()
        val directExercises = root.getAsJsonArray("exercises")
        if (directExercises != null) {
            directExercises.forEach { elem ->
                if (elem.isJsonObject) {
                    parseRoutineExerciseObject(elem.asJsonObject)?.let { out.add(it) }
                }
            }
            return out
        }
        val sessions = root.getAsJsonArray("sessions")
        sessions?.forEach { sessElem ->
            if (sessElem.isJsonObject) {
                val sessObj = sessElem.asJsonObject
                val isRest = sessObj.get("is_rest")?.takeIf { !it.isJsonNull }?.asBoolean ?: false
                if (!isRest) {
                    sessObj.getAsJsonArray("exercises")?.forEach { exElem ->
                        if (exElem.isJsonObject) {
                            parseRoutineExerciseObject(exElem.asJsonObject)?.let { out.add(it) }
                        }
                    }
                }
            }
        }
        out
    } catch (_: Exception) {
        emptyList()
    }
}
