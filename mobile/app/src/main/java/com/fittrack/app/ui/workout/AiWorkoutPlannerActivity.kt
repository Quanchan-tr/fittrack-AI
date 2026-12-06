package com.fittrack.app.ui.workout

import com.fittrack.app.ui.BaseActivity
import android.os.Bundle
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import com.fittrack.app.R
import com.fittrack.app.data.api.ApiClient
import com.fittrack.app.data.models.ApplyAiScheduleRequest
import com.fittrack.app.data.models.ApplyAiScheduleRoutineItem
import com.fittrack.app.data.models.ExerciseDto
import com.fittrack.app.data.models.GenerateAiPlanRequest
import com.fittrack.app.data.models.RoutineExerciseLocal
import com.fittrack.app.data.models.RoutineSetLocal
import com.fittrack.app.data.models.WorkoutRoutineDto
import com.fittrack.app.data.session.SessionManager
import com.fittrack.app.databinding.ActivityAiWorkoutPlannerBinding
import com.fittrack.app.util.AiScheduleHelper
import com.fittrack.app.util.ApiErrorParser
import com.fittrack.app.util.FitTrackDialogHelper
import com.google.gson.Gson
import com.google.gson.reflect.TypeToken
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.UUID

class AiWorkoutPlannerActivity : BaseActivity() {

    private lateinit var binding: ActivityAiWorkoutPlannerBinding
    private lateinit var session: SessionManager

    // Split state: "PPL", "UL", "FB"
    private var selectedSplit = "PPL"
    // PPL sessions: 3 or 6
    private var selectedPplSessions = 3
    private var selectedDuration = 60
    private val selectedInjuries = mutableSetOf<String>()
    private var isApplyingSchedule = false
    private var pendingApplyIdempotencyKey: String? = null

    // Calendar Days
    private val allDays = listOf("T2", "T3", "T4", "T5", "T6", "T7", "CN")
    private val dayNames = mapOf(
        "T2" to "Thứ 2",
        "T3" to "Thứ 3",
        "T4" to "Thứ 4",
        "T5" to "Thứ 5",
        "T6" to "Thứ 6",
        "T7" to "Thứ 7",
        "CN" to "Chủ Nhật"
    )

    // User's selected days of the week (e.g. T2, T4, T6)
    private val selectedDays = sortedSetOf<String>(Comparator { a, b ->
        allDays.indexOf(a).compareTo(allDays.indexOf(b))
    })

    private data class AiPlannedExercise(
        val rawName: String,
        val sets: Int,
        val repsText: String,
        val restSec: Int,
        val matched: ExerciseDto?
    )

    private data class AiSessionPlanned(
        val title: String,
        val exercises: List<AiPlannedExercise>
    )

    // Generated schedule map: DayKey ("T2".."CN") -> AiSessionPlanned
    private val generatedScheduleMap = mutableMapOf<String, AiSessionPlanned>()
    private var exerciseCatalog: List<ExerciseDto> = emptyList()
    private var pollingJob: Job? = null
    private var activeJobId: String? = null

    private val plannerPrefs by lazy {
        getSharedPreferences("ai_planner_prefs", MODE_PRIVATE)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityAiWorkoutPlannerBinding.inflate(layoutInflater)
        setContentView(binding.root)
        com.fittrack.app.util.WindowInsetsHelper.applySystemInsets(
            this,
            binding.root,
            binding.layoutHeader,
            includeIme = true
        )

        session = SessionManager.getInstance(this)

        setDefaultDaysForSplit()
        setupListeners()
        updateDayChipsUi()

        if (!plannerPrefs.getBoolean(weightGuideSeenKey(), false)) {
            plannerPrefs.edit().putBoolean(weightGuideSeenKey(), true).apply()
            binding.root.post {
                if (!isFinishing && !isDestroyed) {
                    showWeightGuideDialog()
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        syncLatestPlanJob()
    }

    override fun onPause() {
        super.onPause()
        pollingJob?.cancel()
        pollingJob = null
    }

    private fun getRequiredDaysCount(): Int {
        return when (selectedSplit) {
            "PPL" -> selectedPplSessions // 3 or 6
            "UL" -> 4                    // Fixed 4
            "FB" -> 3                    // Fixed 3
            else -> 3
        }
    }

    private fun setDefaultDaysForSplit() {
        selectedDays.clear()
        when (selectedSplit) {
            "PPL" -> {
                if (selectedPplSessions == 6) {
                    selectedDays.addAll(listOf("T2", "T3", "T4", "T5", "T6", "T7"))
                } else {
                    selectedDays.addAll(listOf("T2", "T4", "T6"))
                }
            }
            "UL" -> {
                selectedDays.addAll(listOf("T2", "T3", "T5", "T6"))
            }
            "FB" -> {
                selectedDays.addAll(listOf("T2", "T4", "T6"))
            }
        }
    }

    private fun getDayChipViews(): Map<String, TextView> {
        return mapOf(
            "T2" to binding.chipDayMon,
            "T3" to binding.chipDayTue,
            "T4" to binding.chipDayWed,
            "T5" to binding.chipDayThu,
            "T6" to binding.chipDayFri,
            "T7" to binding.chipDaySat,
            "CN" to binding.chipDaySun
        )
    }

    private fun updateDayChipsUi() {
        val chipViews = getDayChipViews()
        val target = getRequiredDaysCount()

        chipViews.forEach { (key, chip) ->
            if (selectedDays.contains(key)) {
                chip.background = ContextCompat.getDrawable(this, R.drawable.bg_subtab_pill_active)
                chip.setTextColor(ContextCompat.getColor(this, R.color.white))
            } else {
                chip.background = ContextCompat.getDrawable(this, R.drawable.bg_subtab_pill_inactive)
                chip.setTextColor(ContextCompat.getColor(this, R.color.text_dark))
            }
        }

        if (selectedDays.size == target) {
            binding.tvSelectedDaysBadge.text = "Đã chọn: $target / $target ngày"
            binding.tvSelectedDaysBadge.background = ContextCompat.getDrawable(this, R.drawable.bg_badge_streak)
            binding.tvSelectedDaysBadge.setTextColor(ContextCompat.getColor(this, R.color.badge_streak_text))
        } else {
            val diff = target - selectedDays.size
            val hint = if (diff > 0) "Thiếu $diff ngày" else "Thừa ${-diff} ngày"
            binding.tvSelectedDaysBadge.text = "Cần $target ngày • $hint (${selectedDays.size}/$target)"
            binding.tvSelectedDaysBadge.background = ContextCompat.getDrawable(this, R.drawable.bg_card_selectable)
            binding.tvSelectedDaysBadge.setTextColor(ContextCompat.getColor(this, R.color.primary))
        }
    }

    private fun weightGuideSeenKey(): String =
        "weight_guide_seen_${session.userId?.takeIf { it.isNotBlank() } ?: "guest"}"

    private fun showWeightGuideDialog() {
        plannerPrefs.edit().putBoolean(weightGuideSeenKey(), true).apply()
        FitTrackDialogHelper.showGuideDialog(
            context = this,
            title = "Hướng dẫn chọn & tăng mức tạ",
            intro = "Lịch AI đề xuất số hiệp và số lần tập — mức tạ bạn tự điều chỉnh theo sức mình theo 3 nguyên tắc sau:",
            sections = listOf(
                "Chọn mức tạ" to "Tập thử 1–2 buổi đầu để biết sức mình. Chọn mức tạ sao cho khi làm đủ số lần yêu cầu, cơ thấy mỏi nhưng vẫn còn sức làm thêm 2–3 lần nữa đúng tư thế.",
                "Chỉnh tạ theo hiệp" to "Các hiệp đầu tập nặng nhất trong tầm kiểm soát. Các hiệp cuối nếu đã mỏi, giảm nhẹ 5–10% tạ để tập đủ số lần thay vì gồng sai kỹ thuật.",
                "Khi nào tăng tạ" to "Khi hoàn thành hết các hiệp khá thoải mái (hiệp cuối vẫn dư sức làm thêm trên 3 lần), hãy tăng nhẹ 1–2.5 kg vào tuần sau."
            ),
            footnote = "* Với bài tập không tạ (Bodyweight như Push-up, Plank): tăng dần số lần lặp, thời gian giữ hoặc độ khó biến thể.",
            buttonText = "Đã hiểu"
        )
    }

    private fun setupListeners() {
        binding.btnBack.setOnClickListener { finish() }
        binding.btnWeightGuide.setOnClickListener { showWeightGuideDialog() }

        // Split strategy selection
        binding.optSplitPpl.setOnClickListener {
            selectedSplit = "PPL"
            binding.layoutPplFreqToggle.visibility = View.VISIBLE
            highlightSplit(binding.optSplitPpl, binding.tvSplitPplTitle, binding.tvSplitPplDesc)
            resetSplit(binding.optSplitUpperLower, binding.tvSplitUlTitle, binding.tvSplitUlDesc)
            resetSplit(binding.optSplitFullbody, binding.tvSplitFbTitle, binding.tvSplitFbDesc)
            setDefaultDaysForSplit()
            updateDayChipsUi()
        }

        binding.optSplitUpperLower.setOnClickListener {
            selectedSplit = "UL"
            binding.layoutPplFreqToggle.visibility = View.GONE
            highlightSplit(binding.optSplitUpperLower, binding.tvSplitUlTitle, binding.tvSplitUlDesc)
            resetSplit(binding.optSplitPpl, binding.tvSplitPplTitle, binding.tvSplitPplDesc)
            resetSplit(binding.optSplitFullbody, binding.tvSplitFbTitle, binding.tvSplitFbDesc)
            setDefaultDaysForSplit()
            updateDayChipsUi()
        }

        binding.optSplitFullbody.setOnClickListener {
            selectedSplit = "FB"
            binding.layoutPplFreqToggle.visibility = View.GONE
            highlightSplit(binding.optSplitFullbody, binding.tvSplitFbTitle, binding.tvSplitFbDesc)
            resetSplit(binding.optSplitPpl, binding.tvSplitPplTitle, binding.tvSplitPplDesc)
            resetSplit(binding.optSplitUpperLower, binding.tvSplitUlTitle, binding.tvSplitUlDesc)
            setDefaultDaysForSplit()
            updateDayChipsUi()
        }

        // PPL 3 vs 6 sessions sub-toggle
        binding.chipPpl3Sessions.setOnClickListener {
            selectedPplSessions = 3
            binding.chipPpl3Sessions.background = ContextCompat.getDrawable(this, R.drawable.bg_subtab_pill_active)
            binding.chipPpl3Sessions.setTextColor(ContextCompat.getColor(this, R.color.white))
            binding.chipPpl6Sessions.background = ContextCompat.getDrawable(this, R.drawable.bg_subtab_pill_inactive)
            binding.chipPpl6Sessions.setTextColor(ContextCompat.getColor(this, R.color.text_dark))
            setDefaultDaysForSplit()
            updateDayChipsUi()
        }

        binding.chipPpl6Sessions.setOnClickListener {
            selectedPplSessions = 6
            binding.chipPpl6Sessions.background = ContextCompat.getDrawable(this, R.drawable.bg_subtab_pill_active)
            binding.chipPpl6Sessions.setTextColor(ContextCompat.getColor(this, R.color.white))
            binding.chipPpl3Sessions.background = ContextCompat.getDrawable(this, R.drawable.bg_subtab_pill_inactive)
            binding.chipPpl3Sessions.setTextColor(ContextCompat.getColor(this, R.color.text_dark))
            setDefaultDaysForSplit()
            updateDayChipsUi()
        }

        // 7 Day of Week selection chips
        val chipViews = getDayChipViews()
        chipViews.forEach { (dayKey, chip) ->
            chip.setOnClickListener {
                val target = getRequiredDaysCount()
                if (selectedDays.contains(dayKey)) {
                    selectedDays.remove(dayKey)
                    updateDayChipsUi()
                } else {
                    if (selectedDays.size < target) {
                        selectedDays.add(dayKey)
                        updateDayChipsUi()
                    } else {
                        val name = dayNames[dayKey] ?: dayKey
                        Toast.makeText(this, "Đã chọn đủ $target ngày! Bỏ chọn một thứ khác để đổi sang $name.", Toast.LENGTH_SHORT).show()
                    }
                }
            }
        }

        // Duration chips (30, 45, 60, 75, 90 mins)
        val durChips = listOf(
            binding.chipDur30 to 30,
            binding.chipDur45 to 45,
            binding.chipDur60 to 60,
            binding.chipDur75 to 75,
            binding.chipDur90 to 90
        )
        durChips.forEach { (chip, dur) ->
            chip.setOnClickListener {
                selectedDuration = dur
                durChips.forEach { (c, d) ->
                    if (d == selectedDuration) {
                        c.background = ContextCompat.getDrawable(this, R.drawable.bg_subtab_pill_active)
                        c.setTextColor(ContextCompat.getColor(this, R.color.white))
                    } else {
                        c.background = ContextCompat.getDrawable(this, R.drawable.bg_subtab_pill_inactive)
                        c.setTextColor(ContextCompat.getColor(this, R.color.text_dark))
                    }
                }
            }
        }

        // Injury exclusion toggles
        setupInjuryToggle(binding.chipInjKnee, "knee")
        setupInjuryToggle(binding.chipInjShoulder, "shoulder")
        setupInjuryToggle(binding.chipInjBack, "lower_back")

        // Generate Plan CTA via Persistent Background Job
        binding.btnGeneratePlan.setOnClickListener {
            val target = getRequiredDaysCount()
            if (selectedDays.size != target) {
                Toast.makeText(
                    this,
                    "Vui lòng chọn đúng $target thứ trong tuần để tập (hiện có ${selectedDays.size} ngày)!",
                    Toast.LENGTH_SHORT
                ).show()
                return@setOnClickListener
            }

            pollingJob?.cancel()
            plannerPrefs.edit().remove("dismissed_job_id").apply()
            binding.layoutAiLoading.visibility = View.VISIBLE
            binding.layoutPlanResult.visibility = View.GONE
            binding.btnGeneratePlan.isEnabled = false

            lifecycleScope.launch {
                try {
                    val api = ApiClient.getService(this@AiWorkoutPlannerActivity)
                    val resolvedEquipment = when (session.obEquipment.lowercase()) {
                        "full_gym", "" -> "all"
                        else -> session.obEquipment
                    }

                    val (jobResponse, catalog) = withContext(Dispatchers.IO) {
                        val exercisesList = ensureExerciseCatalog(api)
                        val jobRes = api.startExercisePlanAsync(
                            idempotencyKey = UUID.randomUUID().toString(),
                            request = GenerateAiPlanRequest(
                                goal = session.userGoal,
                                splitType = when (selectedSplit) {
                                    "UL" -> "upper_lower"
                                    "FB" -> "full_body"
                                    else -> "ppl"
                                },
                                daysPerWeek = target,
                                durationMinutes = selectedDuration,
                                equipment = resolvedEquipment,
                                injuries = selectedInjuries.toList(),
                                targetDays = selectedDays.map { dayNames[it] ?: it }
                            )
                        )
                        Pair(jobRes, exercisesList)
                    }
                    if (catalog.isNotEmpty()) {
                        exerciseCatalog = catalog
                    }

                    val job = jobResponse.body()?.data
                    if (jobResponse.isSuccessful && job != null) {
                        handlePlanJobSnapshot(job, fromPolling = true)
                    } else {
                        binding.layoutAiLoading.visibility = View.GONE
                        binding.btnGeneratePlan.isEnabled = true
                        Toast.makeText(
                            this@AiWorkoutPlannerActivity,
                            "Không thể tạo lịch tập (${jobResponse.code()}). Vui lòng thử lại.",
                            Toast.LENGTH_SHORT
                        ).show()
                    }
                } catch (_: Exception) {
                    binding.layoutAiLoading.visibility = View.GONE
                    binding.btnGeneratePlan.isEnabled = true
                    Toast.makeText(
                        this@AiWorkoutPlannerActivity,
                        "Không thể kết nối máy chủ AI. Vui lòng thử lại sau.",
                        Toast.LENGTH_SHORT
                    ).show()
                }
            }
        }

        // Apply Schedule & Save 1 routine per day atomically to Weekly Calendar
        binding.btnApplySchedule.setOnClickListener {
            if (isApplyingSchedule) return@setOnClickListener
            val target = getRequiredDaysCount()
            if (selectedDays.size != target) {
                Toast.makeText(
                    this,
                    "Vui lòng chọn đúng $target ngày trước khi áp dụng!",
                    Toast.LENGTH_SHORT
                ).show()
                return@setOnClickListener
            }
            if (generatedScheduleMap.isEmpty()) {
                Toast.makeText(
                    this,
                    "Chưa có lịch tập AI để áp dụng.",
                    Toast.LENGTH_SHORT
                ).show()
                return@setOnClickListener
            }

            isApplyingSchedule = true
            binding.btnApplySchedule.isEnabled = false
            pendingApplyIdempotencyKey = pendingApplyIdempotencyKey ?: UUID.randomUUID().toString()
            lifecycleScope.launch {
                try {
                    val api = ApiClient.getService(this@AiWorkoutPlannerActivity)
                    val routinesRes = withContext(Dispatchers.IO) { api.getRoutines() }
                    val existingRoutines = if (routinesRes.isSuccessful && routinesRes.body()?.data != null) {
                        routinesRes.body()?.data.orEmpty()
                    } else {
                        session.getUserRoutinesList()
                    }

                    val targetServerDays = generatedScheduleMap.keys.map { dayKeyToIso(it) }.toSet()
                    val conflictingRoutines = existingRoutines.filter { routine ->
                        val days = routine.scheduleDays.orEmpty().mapNotNull { normalizeDayToIso(it) }.toSet()
                        days.any { it in targetServerDays }
                    }

                    if (conflictingRoutines.isNotEmpty()) {
                        isApplyingSchedule = false
                        binding.btnApplySchedule.isEnabled = true
                        showConflictConfirmDialog(conflictingRoutines, targetServerDays)
                    } else {
                        executeApplySchedule()
                    }
                } catch (e: Exception) {
                    isApplyingSchedule = false
                    binding.btnApplySchedule.isEnabled = true
                    Toast.makeText(
                        this@AiWorkoutPlannerActivity,
                        "Không thể kiểm tra lịch hiện tại: ${e.message ?: "lỗi mạng"}",
                        Toast.LENGTH_LONG
                    ).show()
                }
            }
        }
    }

    private fun showConflictConfirmDialog(
        conflictingRoutines: List<WorkoutRoutineDto>,
        targetServerDays: Set<String>
    ) {
        val conflictLines = conflictingRoutines.joinToString("\n") { r ->
            val overlapDays = r.scheduleDays.orEmpty()
                .mapNotNull { normalizeDayToIso(it) }
                .filter { it in targetServerDays }
                .distinct()
                .joinToString(", ") { isoToVietnameseLabel(it) }
            "• ${r.title} ($overlapDays)"
        }

        FitTrackDialogHelper.showConfirmDialog(
            context = this,
            title = "Phát hiện trùng lịch tập",
            message = "Các ngày mới trùng với lịch hiện có:\n\n$conflictLines\n\nBạn có muốn thay thế các ngày trùng bằng lịch tập AI mới không?",
            positiveText = "Ghi đè lịch trùng",
            negativeText = "Hủy",
            isDestructive = true
        ) {
            if (isApplyingSchedule) return@showConfirmDialog
            isApplyingSchedule = true
            binding.btnApplySchedule.isEnabled = false
            lifecycleScope.launch {
                executeApplySchedule()
            }
        }
    }

    private suspend fun executeApplySchedule() {
        val api = ApiClient.getService(this)
        val idempotencyKey = pendingApplyIdempotencyKey ?: UUID.randomUUID().toString().also {
            pendingApplyIdempotencyKey = it
        }
        try {
            val routineItems = generatedScheduleMap.entries.map { (dayKey, sessionPlan) ->
                val serverDay = dayKeyToIso(dayKey)
                val exercisesPayload = sessionPlan.exercises.map { ex ->
                    val repsInt = parseFirstRepsInt(ex.repsText)
                    val setsMaps = (1..ex.sets.coerceAtLeast(1)).map { setIdx ->
                        mapOf(
                            "setNumber" to setIdx,
                            "weightKg" to null,
                            "reps" to repsInt
                        )
                    }
                    mapOf(
                        "exerciseId" to (ex.matched?.id ?: ""),
                        "name" to (ex.matched?.name ?: ex.rawName),
                        "targetMuscle" to (ex.matched?.targetMuscle
                            ?: ex.matched?.muscleGroup ?: ""),
                        "gifUrl" to (ex.matched?.gifUrl ?: ex.matched?.thumbnailUrl),
                        "instructions" to (ex.matched?.instructions ?: emptyList<String>()),
                        "restSeconds" to ex.restSec,
                        "sets" to setsMaps
                    )
                }

                val routineData = mapOf<String, Any>(
                    "source" to "ai_planner",
                    "split" to selectedSplit.lowercase(),
                    "duration_minutes" to selectedDuration,
                    "is_rest_day" to false,
                    "exercises" to exercisesPayload
                )

                ApplyAiScheduleRoutineItem(
                    title = sessionPlan.title,
                    description = "Lịch tập AI (${selectedDuration} phút)",
                    targetSplit = selectedSplit.lowercase(),
                    scheduleDays = listOf(serverDay),
                    routineData = routineData,
                    isActive = true
                )
            }

            val applyResult = withContext(Dispatchers.IO) {
                api.applyAiSchedule(
                    idempotencyKey = idempotencyKey,
                    request = ApplyAiScheduleRequest(
                        conflictStrategy = "overwrite",
                        routines = routineItems
                    )
                )
            }

            if (applyResult.isSuccessful && applyResult.body()?.data != null) {
                pendingApplyIdempotencyKey = null
                activeJobId?.let { id ->
                    plannerPrefs.edit().putString("dismissed_job_id", id).apply()
                }
                val created = applyResult.body()!!.data!!.created
                created.forEach { routine ->
                    val parsed = com.fittrack.app.data.models.extractRoutineExercises(routine.routineData)
                    if (parsed.isNotEmpty()) {
                        session.saveRoutineExercises(routine.id, parsed)
                    }
                }

                withContext(Dispatchers.IO) {
                    val freshRes = api.getRoutines()
                    if (freshRes.isSuccessful && freshRes.body()?.data != null) {
                        session.saveUserRoutines(freshRes.body()?.data.orEmpty())
                    }
                }

                isApplyingSchedule = false
                binding.btnApplySchedule.isEnabled = true
                val chosenDayLabels = generatedScheduleMap.keys
                    .sortedBy { allDays.indexOf(it) }
                    .joinToString(", ") { dayNames[it] ?: it }
                Toast.makeText(
                    this,
                    "Đã lưu ${created.size} buổi tập AI ($chosenDayLabels)!",
                    Toast.LENGTH_LONG
                ).show()
                setResult(RESULT_OK)
                finish()
            } else {
                isApplyingSchedule = false
                binding.btnApplySchedule.isEnabled = true
                val errMsg = ApiErrorParser.extractMessage(
                    applyResult,
                    "Không thể lưu lịch tập lên máy chủ (${applyResult.code()}). Lịch cũ của bạn vẫn được giữ nguyên."
                )
                Toast.makeText(this, errMsg, Toast.LENGTH_LONG).show()
            }
        } catch (e: Exception) {
            isApplyingSchedule = false
            binding.btnApplySchedule.isEnabled = true
            Toast.makeText(
                this,
                "Lỗi đồng bộ máy chủ: ${e.message ?: "không xác định"}. Lịch cũ không bị thay đổi.",
                Toast.LENGTH_LONG
            ).show()
        }
    }

    private suspend fun ensureExerciseCatalog(api: com.fittrack.app.data.api.ApiService): List<ExerciseDto> {
        if (exerciseCatalog.isNotEmpty()) return exerciseCatalog
        return try {
            val exRes = api.getExercises(perPage = 2000)
            exRes.body()?.data.orEmpty()
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun syncLatestPlanJob() {
        lifecycleScope.launch {
            try {
                val api = ApiClient.getService(this@AiWorkoutPlannerActivity)
                val (latestRes, catalog) = withContext(Dispatchers.IO) {
                    val res = api.getLatestExercisePlan()
                    val job = res.body()?.data
                    val ex = if (job?.plan != null) ensureExerciseCatalog(api) else exerciseCatalog
                    Pair(res, ex)
                }
                if (catalog.isNotEmpty()) {
                    exerciseCatalog = catalog
                }
                if (latestRes.isSuccessful) {
                    handlePlanJobSnapshot(latestRes.body()?.data, fromPolling = false)
                }
            } catch (_: Exception) {
                // Non-blocking on resume
            }
        }
    }

    private fun handlePlanJobSnapshot(job: com.fittrack.app.data.models.AiPlanJobDto?, fromPolling: Boolean) {
        if (job == null) return
        val jobId = job.jobId
        val wasTrackingThisJob = (activeJobId != null && activeJobId == jobId)
        activeJobId = jobId

        when (job.status) {
            "processing" -> {
                binding.layoutAiLoading.visibility = View.VISIBLE
                binding.layoutPlanResult.visibility = View.GONE
                binding.btnGeneratePlan.isEnabled = false
                startPollingLatestPlan()
            }
            "success", "fallback_used" -> {
                pollingJob?.cancel()
                pollingJob = null
                binding.layoutAiLoading.visibility = View.GONE
                binding.btnGeneratePlan.isEnabled = true

                val dismissedId = plannerPrefs.getString("dismissed_job_id", null)
                if (!fromPolling && jobId != null && jobId == dismissedId) {
                    return
                }
                val planData = job.plan ?: return
                if (!fromPolling && generatedScheduleMap.isNotEmpty() && !wasTrackingThisJob) {
                    return
                }
                binding.layoutPlanResult.visibility = View.VISIBLE
                renderPlanResults(planData)
                if (fromPolling || wasTrackingThisJob) {
                    Toast.makeText(
                        this,
                        "Đã tạo lịch tập từ AI!",
                        Toast.LENGTH_SHORT
                    ).show()
                }
            }
            "failed" -> {
                pollingJob?.cancel()
                pollingJob = null
                binding.layoutAiLoading.visibility = View.GONE
                binding.btnGeneratePlan.isEnabled = true
                if (fromPolling || wasTrackingThisJob) {
                    Toast.makeText(
                        this,
                        job.fallbackReason ?: "Không thể hoàn tất tạo lịch tập AI. Vui lòng thử lại.",
                        Toast.LENGTH_SHORT
                    ).show()
                }
            }
        }
    }

    private fun startPollingLatestPlan() {
        if (pollingJob?.isActive == true) return
        pollingJob = lifecycleScope.launch {
            while (isActive) {
                delay(2500L)
                try {
                    val api = ApiClient.getService(this@AiWorkoutPlannerActivity)
                    val (latestRes, catalog) = withContext(Dispatchers.IO) {
                        val res = api.getLatestExercisePlan()
                        val job = res.body()?.data
                        val ex = if (job?.plan != null) ensureExerciseCatalog(api) else exerciseCatalog
                        Pair(res, ex)
                    }
                    if (catalog.isNotEmpty()) {
                        exerciseCatalog = catalog
                    }
                    if (latestRes.isSuccessful) {
                        handlePlanJobSnapshot(latestRes.body()?.data, fromPolling = true)
                        val st = latestRes.body()?.data?.status
                        if (st != "processing") break
                    }
                } catch (_: Exception) {
                    // Continue polling across brief connectivity blips
                }
            }
        }
    }

    private fun highlightSplit(layout: View, title: TextView, desc: TextView) {
        layout.background = ContextCompat.getDrawable(this, R.drawable.bg_subtab_pill_active)
        title.setTextColor(ContextCompat.getColor(this, R.color.white))
        desc.setTextColor(ContextCompat.getColor(this, R.color.slate_200))
    }

    private fun resetSplit(layout: View, title: TextView, desc: TextView) {
        layout.background = ContextCompat.getDrawable(this, R.drawable.bg_card_selectable)
        title.setTextColor(ContextCompat.getColor(this, R.color.text_dark))
        desc.setTextColor(ContextCompat.getColor(this, R.color.text_slate))
    }

    private fun setupInjuryToggle(chip: TextView, key: String) {
        chip.setOnClickListener {
            if (selectedInjuries.contains(key)) {
                selectedInjuries.remove(key)
                chip.background = ContextCompat.getDrawable(this, R.drawable.bg_card_selectable)
                chip.setTextColor(ContextCompat.getColor(this, R.color.text_dark))
            } else {
                selectedInjuries.add(key)
                chip.background = ContextCompat.getDrawable(this, R.drawable.bg_badge_streak)
                chip.setTextColor(ContextCompat.getColor(this, R.color.badge_streak_text))
            }
        }
    }

    private fun renderPlanResults(data: Any?) {
        binding.llGeneratedSessionsContainer.removeAllViews()

        val gson = Gson()
        val jsonObj = try {
            com.google.gson.JsonParser.parseString(gson.toJson(data)).asJsonObject
        } catch (_: Exception) {
            null
        }

        val planName = jsonObj?.get("plan_name")?.takeIf { !it.isJsonNull }?.asString
        val splitName = planName ?: when (selectedSplit) {
            "PPL" -> "Push / Pull / Legs ($selectedPplSessions buổi/tuần)"
            "UL" -> "Upper / Lower (4 buổi/tuần)"
            else -> "Full Body Toàn thân (3 buổi/tuần)"
        }
        binding.tvResultSummary.text = "$splitName • $selectedDuration phút/buổi"

        val apiSessions = mutableListOf<AiSessionPlanned>()
        val sessionsJson = jsonObj?.getAsJsonArray("sessions")
        sessionsJson?.forEach { elem ->
            val obj = elem.asJsonObject
            val isRest = obj.get("is_rest")?.takeIf { !it.isJsonNull }?.asBoolean ?: false
            if (!isRest) {
                val title = obj.get("session_title")?.takeIf { !it.isJsonNull }?.asString ?: "Buổi tập"
                val exList = mutableListOf<AiPlannedExercise>()
                obj.getAsJsonArray("exercises")?.forEach { exElem ->
                    val exObj = exElem.asJsonObject
                    val exName = exObj.get("name")?.takeIf { !it.isJsonNull }?.asString
                        ?: exObj.get("exercise_name")?.takeIf { !it.isJsonNull }?.asString
                        ?: "Bài tập"
                    val sets = exObj.get("sets")?.takeIf { !it.isJsonNull }?.asInt ?: 3
                    val reps = exObj.get("reps")?.takeIf { !it.isJsonNull }?.asString ?: "10-12"
                    val restSec = exObj.get("rest_seconds")?.takeIf { !it.isJsonNull }?.asInt ?: 60
                    val matched = findCatalogMatch(exName)
                    exList.add(AiPlannedExercise(exName, sets, reps, restSec, matched))
                }
                apiSessions.add(AiSessionPlanned(title, exList))
            }
        }

        // Map parsed AI sessions directly to chosen days in chronological order
        val sortedDays = allDays.filter { selectedDays.contains(it) }
        generatedScheduleMap.clear()
        for (i in sortedDays.indices) {
            if (i < apiSessions.size) {
                generatedScheduleMap[sortedDays[i]] = apiSessions[i]
            }
        }

        // Render medical safety disclaimer (User Planner)
        val density = resources.displayMetrics.density
        val pad = (14 * density).toInt()
        val gap = (10 * density).toInt()

        val rawDisclaimer = jsonObj?.get("medical_disclaimer")
            ?.takeIf { !it.isJsonNull }
            ?.asString
            ?.trim()
            ?.takeIf { it.isNotEmpty() }
        val fallbackDisclaimer = if (rawDisclaimer == null && selectedInjuries.isNotEmpty()) {
            val injuryLabels = selectedInjuries.map { key ->
                when (key) {
                    "knee", "knee_pain" -> "khớp gối"
                    "lower_back", "lower_back_pain" -> "cột sống thắt lưng"
                    "shoulder", "shoulder_pain" -> "khớp vai"
                    else -> key
                }
            }.distinct().joinToString(", ")
            "Lưu ý an toàn y tế: Hệ thống chỉ thực hiện lọc loại trừ các bài tập tạo áp lực lên vùng đã khai báo ($injuryLabels), KHÔNG chẩn đoán hay kê bài tập phục hồi chức năng. Vui lòng tham khảo ý kiến bác sĩ hoặc chuyên gia vật lý trị liệu nếu xuất hiện cơn đau."
        } else {
            rawDisclaimer
        }

        if (!fallbackDisclaimer.isNullOrBlank()) {
            val disclaimerBg = android.graphics.drawable.GradientDrawable().apply {
                setColor(android.graphics.Color.parseColor("#FFFBEB"))
                setStroke((1 * density).toInt().coerceAtLeast(1), android.graphics.Color.parseColor("#FDE68A"))
                cornerRadius = 10f * density
            }
            val tvDisclaimer = TextView(this).apply {
                text = "⚠ $fallbackDisclaimer"
                textSize = 11.5f
                setTextColor(android.graphics.Color.parseColor("#92400E"))
                background = disclaimerBg
                val hPad = (12 * density).toInt()
                val vPad = (10 * density).toInt()
                setPadding(hPad, vPad, hPad, vPad)
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { topMargin = (8 * density).toInt() }
            }
            binding.llGeneratedSessionsContainer.addView(tvDisclaimer)
        }

        // Render each day in its own clear rounded card

        allDays.forEach { dayKey ->
            val dayName = dayNames[dayKey] ?: dayKey
            val sessionPlan = generatedScheduleMap[dayKey]
            val isRest = sessionPlan == null

            val card = LinearLayout(this).apply {
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { topMargin = gap }
                orientation = LinearLayout.VERTICAL
                background = ContextCompat.getDrawable(this@AiWorkoutPlannerActivity, R.drawable.bg_card_selectable)
                setPadding(pad, pad, pad, pad)
            }

            val tvBadge = TextView(this).apply {
                text = if (isRest) "$dayName • Ngày nghỉ" else "$dayName • ${sessionPlan!!.title}"
                textSize = 12.5f
                typeface = android.graphics.Typeface.DEFAULT_BOLD
                setPadding((10 * density).toInt(), (4 * density).toInt(), (10 * density).toInt(), (4 * density).toInt())
                if (isRest) {
                    background = ContextCompat.getDrawable(this@AiWorkoutPlannerActivity, R.drawable.bg_tag_chip)
                    setTextColor(ContextCompat.getColor(this@AiWorkoutPlannerActivity, R.color.text_slate))
                } else {
                    background = ContextCompat.getDrawable(this@AiWorkoutPlannerActivity, R.drawable.bg_subtab_pill_active)
                    setTextColor(ContextCompat.getColor(this@AiWorkoutPlannerActivity, R.color.white))
                }
            }
            card.addView(tvBadge)

            if (isRest) {
                card.addView(TextView(this).apply {
                    text = "Nghỉ ngơi & phục hồi cơ bắp"
                    textSize = 11.5f
                    setTextColor(ContextCompat.getColor(this@AiWorkoutPlannerActivity, R.color.text_muted))
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.WRAP_CONTENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT
                    ).apply { topMargin = (6 * density).toInt() }
                })
            } else {
                sessionPlan!!.exercises.forEach { ex ->
                    val statusTag = if (ex.matched == null) " [Chưa khớp thư viện]" else ""
                    val tvEx = TextView(this).apply {
                        text = "• ${ex.rawName} (${ex.sets} hiệp × ${ex.repsText} reps • Nghỉ ${ex.restSec}s)$statusTag"
                        setTextColor(
                            ContextCompat.getColor(
                                this@AiWorkoutPlannerActivity,
                                if (ex.matched == null) R.color.error else R.color.text_dark
                            )
                        )
                        textSize = 11.5f
                        layoutParams = LinearLayout.LayoutParams(
                            LinearLayout.LayoutParams.WRAP_CONTENT,
                            LinearLayout.LayoutParams.WRAP_CONTENT
                        ).apply { topMargin = (5 * density).toInt() }
                    }
                    card.addView(tvEx)
                }
            }

            binding.llGeneratedSessionsContainer.addView(card)
        }
    }

    private fun findCatalogMatch(rawName: String): ExerciseDto? {
        if (exerciseCatalog.isEmpty()) return null
        val target = normalizeName(rawName)
        if (target.isBlank()) return null

        // 1. Exact normalized match
        exerciseCatalog.firstOrNull { normalizeName(it.name) == target }?.let { return it }
        // 2. Contains match (preferring shortest name diff)
        val candidates = exerciseCatalog.filter {
            val norm = normalizeName(it.name)
            norm.contains(target) || target.contains(norm)
        }
        if (candidates.isNotEmpty()) {
            return candidates.minByOrNull { kotlin.math.abs(it.name.length - rawName.length) }
        }
        // 3. Token overlap >= 60%
        val tokens = target.split(" ").filter { it.length >= 3 }.toSet()
        if (tokens.isNotEmpty()) {
            return exerciseCatalog.maxByOrNull { dto ->
                val dtoTokens = normalizeName(dto.name).split(" ").filter { it.length >= 3 }.toSet()
                tokens.intersect(dtoTokens).size
            }?.takeIf { dto ->
                val dtoTokens = normalizeName(dto.name).split(" ").filter { it.length >= 3 }.toSet()
                tokens.intersect(dtoTokens).size >= kotlin.math.max(1, (tokens.size * 2) / 3)
            }
        }
        return null
    }

    private fun normalizeName(s: String): String =
        s.lowercase(java.util.Locale.ROOT)
            .replace(Regex("[^a-z0-9\\s]"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()

    private fun parseFirstRepsInt(repsText: String): Int {
        val m = Regex("\\d+").find(repsText)
        return m?.value?.toIntOrNull()?.coerceIn(1, 200) ?: 10
    }

    private fun dayKeyToIso(dayKey: String): String = AiScheduleHelper.dayKeyToServerDay(dayKey)

    private fun normalizeDayToIso(raw: String): String? = AiScheduleHelper.normalizeToServerDay(raw)

    private fun isoToVietnameseLabel(iso: String): String = AiScheduleHelper.serverDayToVietnameseLabel(iso)
}
