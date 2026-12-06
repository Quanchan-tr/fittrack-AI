package com.fittrack.app.ui.aipose

import android.content.Intent
import android.graphics.Typeface
import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import android.view.Gravity
import android.view.View
import android.webkit.MimeTypeMap
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import com.fittrack.app.R
import com.fittrack.app.data.api.ApiClient
import com.fittrack.app.data.models.ExerciseDto
import com.fittrack.app.data.models.PoseSessionDto
import com.fittrack.app.data.session.SessionManager
import com.fittrack.app.databinding.ActivityAiPoseCoachBinding
import com.fittrack.app.ui.BaseActivity
import com.fittrack.app.ui.BottomNavTab
import com.fittrack.app.ui.setupBottomNav
import com.fittrack.app.util.WindowInsetsHelper
import com.fittrack.app.util.loadUrl
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.File
import java.util.Locale
import java.util.UUID
import kotlin.math.roundToInt

class AiPoseCoachActivity : BaseActivity() {

    private companion object {
        const val INITIAL_VISIBLE_EXERCISES = 3
        const val MAX_POSE_VIDEO_BYTES = 100L * 1024L * 1024L
        const val POLL_INTERVAL_MS = 2500L
        const val MAX_POLL_ATTEMPTS = 48
    }

    private data class ExerciseOptionView(
        val card: LinearLayout,
        val title: TextView,
        val checkIcon: ImageView,
        val key: String
    )

    private lateinit var binding: ActivityAiPoseCoachBinding
    private var selectedExerciseType = "squat"
    private var isExerciseListExpanded = false
    private var isGuideExpanded = true
    private val exerciseOptionViews = mutableListOf<ExerciseOptionView>()
    private val poseExerciseIds = mutableMapOf<String, String>()
    private val poseExerciseDetails = mutableMapOf<String, ExerciseDto>()
    private var videoUploadJob: Job? = null
    private var isUploadingVideo = false

    private val pickPoseVideoLauncher = registerForActivityResult(
        ActivityResultContracts.PickVisualMedia()
    ) { uri: Uri? ->
        if (uri != null) {
            uploadAndAnalyzeVideo(uri)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityAiPoseCoachBinding.inflate(layoutInflater)
        setContentView(binding.root)
        WindowInsetsHelper.applySystemInsets(
            this,
            binding.root,
            binding.layoutHeader,
            binding.bottomNavigation.root
        )

        setupInteractions()
        setupBottomNav()
        fetchSupportedPoseExercises()
        fetchPoseSessions()
    }

    override fun onResume() {
        super.onResume()
        fetchPoseSessions()
    }

    override fun onDestroy() {
        videoUploadJob?.cancel()
        super.onDestroy()
    }

    private fun fetchSupportedPoseExercises() {
        val session = SessionManager.getInstance(this)
        if (!session.isLoggedIn) return

        lifecycleScope.launch {
            resolveSupportedPoseExercises()
        }
    }

    private suspend fun resolveSupportedPoseExercises() {
        try {
            val api = ApiClient.getService(this@AiPoseCoachActivity)
            val initialItems = withContext(Dispatchers.IO) {
                val res = api.getExercises(perPage = 500, hasPoseCheck = true)
                if (res.isSuccessful) res.body()?.data.orEmpty() else emptyList()
            }
            var mapped = PoseExerciseCatalog.mapExercises(initialItems)

            // Fallback to full catalog if DB migration hasn't tagged all 13 pose rules yet
            if (mapped.size < PoseExerciseCatalog.ALL.size) {
                val fullItems = withContext(Dispatchers.IO) {
                    val res = api.getExercises(perPage = 2000)
                    if (res.isSuccessful) res.body()?.data.orEmpty() else emptyList()
                }
                if (fullItems.isNotEmpty()) {
                    mapped = PoseExerciseCatalog.mapExercises(initialItems + fullItems)
                }
            }

            if (mapped.isNotEmpty()) {
                poseExerciseDetails.putAll(mapped)
                poseExerciseIds.putAll(mapped.mapValues { it.value.id })
                renderSelectedExerciseGuide()
            }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
        }
    }

    private fun fetchPoseSessions() {
        val session = SessionManager.getInstance(this)
        if (!session.isLoggedIn) {
            renderPoseHistory(emptyList())
            return
        }

        lifecycleScope.launch {
            try {
                val res = withContext(Dispatchers.IO) {
                    ApiClient.getService(this@AiPoseCoachActivity).getPoseSessions()
                }
                if (res.isSuccessful) {
                    renderPoseHistory(res.body()?.data.orEmpty())
                }
            } catch (_: Exception) {
                Toast.makeText(
                    this@AiPoseCoachActivity,
                    "Không thể tải lịch sử Pose Check. Vui lòng thử lại.",
                    Toast.LENGTH_SHORT
                ).show()
            }
        }
    }

    private fun renderPoseHistory(sessions: List<PoseSessionDto>) {
        binding.llPoseHistory.removeAllViews()
        if (sessions.isEmpty()) {
            val emptyTv = TextView(this).apply {
                text = "Chưa có phiên Pose Check nào được ghi nhận."
                setTextColor(ContextCompat.getColor(this@AiPoseCoachActivity, R.color.text_secondary))
                textSize = 12.5f
            }
            binding.llPoseHistory.addView(emptyTv)
            return
        }

        sessions.take(5).forEachIndexed { index, s ->
            if (index > 0) {
                binding.llPoseHistory.addView(View(this).apply {
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT,
                        WindowInsetsHelper.dpToPx(this@AiPoseCoachActivity, 1f)
                    )
                    setBackgroundColor(ContextCompat.getColor(this@AiPoseCoachActivity, R.color.divider))
                })
            }

            val reps = s.repCount ?: 0
            val score = s.score?.roundToInt() ?: 0
            val modeLabel = if (s.mode == "upload") "Video tải lên" else "Camera trực tiếp"
            val dateLabel = s.createdAt?.take(10) ?: "Gần đây"
            val statusLabel = when (s.status?.lowercase()) {
                "completed" -> "Hoàn thành"
                "pending", "processing" -> "Đang xử lý"
                "failed" -> "Thất bại"
                else -> s.status ?: "Hoàn thành"
            }

            val row = LinearLayout(this).apply {
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                )
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                val padV = WindowInsetsHelper.dpToPx(this@AiPoseCoachActivity, 10f)
                setPadding(0, padV, 0, padV)
            }

            val infoCol = LinearLayout(this).apply {
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                orientation = LinearLayout.VERTICAL
            }

            val tvTitle = TextView(this).apply {
                text = "$modeLabel • $dateLabel"
                setTextColor(ContextCompat.getColor(this@AiPoseCoachActivity, R.color.text_dark))
                textSize = 13f
                setTypeface(null, Typeface.BOLD)
            }

            val tvMeta = TextView(this).apply {
                text = "$reps reps • $statusLabel"
                setTextColor(ContextCompat.getColor(this@AiPoseCoachActivity, R.color.text_secondary))
                textSize = 12f
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { topMargin = WindowInsetsHelper.dpToPx(this@AiPoseCoachActivity, 2f) }
            }

            infoCol.addView(tvTitle)
            infoCol.addView(tvMeta)

            val scoreColorRes = when {
                score >= 80 -> R.color.success
                score >= 50 -> R.color.warning
                else -> R.color.text_secondary
            }
            val tvScore = TextView(this).apply {
                text = "$score/100"
                background = ContextCompat.getDrawable(this@AiPoseCoachActivity, R.drawable.bg_tag_chip)
                setTextColor(ContextCompat.getColor(this@AiPoseCoachActivity, scoreColorRes))
                textSize = 12f
                setTypeface(null, Typeface.BOLD)
                val padH = WindowInsetsHelper.dpToPx(this@AiPoseCoachActivity, 10f)
                val padV = WindowInsetsHelper.dpToPx(this@AiPoseCoachActivity, 4f)
                setPadding(padH, padV, padH, padV)
            }

            row.addView(infoCol)
            row.addView(tvScore)
            binding.llPoseHistory.addView(row)
        }
    }

    private fun setupInteractions() {
        binding.btnBack.setOnClickListener {
            finish()
        }

        buildExercisePickerCards()

        binding.layoutGuideHeader.setOnClickListener {
            isGuideExpanded = !isGuideExpanded
            binding.layoutGuideBody.visibility = if (isGuideExpanded) View.VISIBLE else View.GONE
            binding.tvGuideToggle.text = if (isGuideExpanded) "Thu gọn ▴" else "Mở rộng ▾"
        }

        binding.btnToggleMorePoseExercises.setOnClickListener {
            isExerciseListExpanded = !isExerciseListExpanded
            applyExerciseListVisibility()
        }

        binding.btnStartAiPoseSession.setOnClickListener {
            val intent = Intent(this, AiPoseActiveSessionActivity::class.java).apply {
                putExtra("EXERCISE_TYPE", selectedExerciseType)
                poseExerciseIds[selectedExerciseType]?.let { putExtra("EXERCISE_ID", it) }
            }
            startActivity(intent)
        }

        binding.btnUploadPoseVideo.setOnClickListener {
            val session = SessionManager.getInstance(this)
            if (!session.isLoggedIn) {
                Toast.makeText(this, "Vui lòng đăng nhập để tải video kiểm tra.", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }
            if (isUploadingVideo) return@setOnClickListener
            pickPoseVideoLauncher.launch(
                PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.VideoOnly)
            )
        }
    }

    private fun buildExercisePickerCards() {
        binding.llPoseExerciseChips.removeAllViews()
        exerciseOptionViews.clear()

        val padPx = WindowInsetsHelper.dpToPx(this, 14f)
        val topMarginPx = WindowInsetsHelper.dpToPx(this, 10f)
        val titleMarginEndPx = WindowInsetsHelper.dpToPx(this, 12f)
        val iconSizePx = WindowInsetsHelper.dpToPx(this, 22f)

        PoseExerciseCatalog.ALL.forEachIndexed { idx, option ->
            val card = LinearLayout(this).apply {
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply {
                    if (idx > 0) topMargin = topMarginPx
                }
                background = ContextCompat.getDrawable(this@AiPoseCoachActivity, R.drawable.bg_card_selectable)
                isClickable = true
                isFocusable = true
                gravity = Gravity.CENTER_VERTICAL
                orientation = LinearLayout.HORIZONTAL
                setPadding(padPx, padPx, padPx, padPx)
            }

            val titleTv = TextView(this).apply {
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                    marginEnd = titleMarginEndPx
                }
                text = option.label
                setTextColor(ContextCompat.getColor(this@AiPoseCoachActivity, R.color.text_dark))
                textSize = 14.5f
            }

            val checkIv = ImageView(this).apply {
                layoutParams = LinearLayout.LayoutParams(iconSizePx, iconSizePx)
                importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
                setImageResource(R.drawable.ic_check_solid)
                setColorFilter(ContextCompat.getColor(this@AiPoseCoachActivity, R.color.primary))
                visibility = View.INVISIBLE
            }

            card.addView(titleTv)
            card.addView(checkIv)
            card.setOnClickListener { updateChipSelection(option.key) }

            binding.llPoseExerciseChips.addView(card)
            exerciseOptionViews.add(ExerciseOptionView(card, titleTv, checkIv, option.key))
        }

        updateChipSelection(selectedExerciseType)
    }

    private fun updateChipSelection(selectedKey: String) {
        selectedExerciseType = selectedKey
        exerciseOptionViews.forEach { opt ->
            val isSelected = opt.key == selectedKey
            opt.card.isSelected = isSelected
            opt.title.setTypeface(null, if (isSelected) Typeface.BOLD else Typeface.NORMAL)
            opt.title.setTextColor(
                ContextCompat.getColor(this, if (isSelected) R.color.primary else R.color.text_dark)
            )
            opt.checkIcon.visibility = if (isSelected) View.VISIBLE else View.INVISIBLE
        }
        applyExerciseListVisibility()
        renderSelectedExerciseGuide()
    }

    private fun renderSelectedExerciseGuide() {
        val option = PoseExerciseCatalog.findOption(selectedExerciseType)
        val detail = poseExerciseDetails[selectedExerciseType]

        binding.tvPoseGuideName.text = detail?.name?.takeIf { it.isNotBlank() } ?: option.label

        val mediaUrl = detail?.gifUrl?.takeIf { it.isNotBlank() }
            ?: detail?.thumbnailUrl?.takeIf { it.isNotBlank() }
        if (mediaUrl != null) {
            binding.ivPoseGuideMedia.visibility = View.VISIBLE
            binding.ivPoseGuideMedia.loadUrl(mediaUrl, R.drawable.ic_dumbbell_solid)
        } else {
            binding.ivPoseGuideMedia.visibility = View.GONE
        }

        // Metadata badges: Nhóm cơ / Dụng cụ / Độ khó
        binding.llPoseGuideBadges.removeAllViews()
        val badges = buildList {
            val muscle = detail?.targetMuscle?.takeIf { it.isNotBlank() }
                ?: detail?.bodyPart?.takeIf { it.isNotBlank() }
                ?: detail?.muscleGroup?.takeIf { it.isNotBlank() }
                ?: option.defaultMuscle
            add("Nhóm cơ: $muscle")
            val equip = detail?.equipment?.takeIf { it.isNotBlank() } ?: option.defaultEquipment
            add("Dụng cụ: $equip")
            detail?.difficulty?.takeIf { it.isNotBlank() }?.let { add("Độ khó: $it") }
        }
        if (badges.isEmpty()) {
            binding.hsvPoseGuideBadges.visibility = View.GONE
        } else {
            binding.hsvPoseGuideBadges.visibility = View.VISIBLE
            val padH = WindowInsetsHelper.dpToPx(this, 10f)
            val padV = WindowInsetsHelper.dpToPx(this, 4f)
            val marginEnd = WindowInsetsHelper.dpToPx(this, 8f)
            badges.forEachIndexed { idx, label ->
                val chip = TextView(this).apply {
                    text = label
                    background = ContextCompat.getDrawable(this@AiPoseCoachActivity, R.drawable.bg_tag_chip)
                    setTextColor(ContextCompat.getColor(this@AiPoseCoachActivity, R.color.text_dark))
                    textSize = 11.5f
                    setPadding(padH, padV, padH, padV)
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.WRAP_CONTENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT
                    ).apply {
                        if (idx < badges.lastIndex) rightMargin = marginEnd
                    }
                }
                binding.llPoseGuideBadges.addView(chip)
            }
        }

        // Camera angle guide box
        val density = resources.displayMetrics.density
        binding.tvPoseGuideCameraHint.background = android.graphics.drawable.GradientDrawable().apply {
            setColor(android.graphics.Color.parseColor("#FFFBEB"))
            setStroke((1 * density).toInt().coerceAtLeast(1), android.graphics.Color.parseColor("#FDE68A"))
            cornerRadius = 8f * density
        }
        binding.tvPoseGuideCameraHint.text = "Góc quay chuẩn: ${option.hint}"

        // Step-by-step instructions (up to 5 steps)
        binding.llPoseGuideSteps.removeAllViews()
        val steps = detail?.instructions.orEmpty()
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .ifEmpty { option.defaultSteps }
            .take(5)
        if (steps.isEmpty()) {
            binding.tvPoseGuideStepsTitle.visibility = View.GONE
            binding.llPoseGuideSteps.visibility = View.GONE
        } else {
            binding.tvPoseGuideStepsTitle.visibility = View.VISIBLE
            binding.llPoseGuideSteps.visibility = View.VISIBLE
            val badgeSize = WindowInsetsHelper.dpToPx(this, 20f)
            val badgeMarginEnd = WindowInsetsHelper.dpToPx(this, 8f)
            val rowTopMargin = WindowInsetsHelper.dpToPx(this, 6f)
            steps.forEachIndexed { idx, stepText ->
                val row = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.TOP
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT
                    ).apply {
                        if (idx > 0) topMargin = rowTopMargin
                    }
                }
                val numBadge = TextView(this).apply {
                    text = "${idx + 1}"
                    gravity = Gravity.CENTER
                    setTextColor(ContextCompat.getColor(this@AiPoseCoachActivity, R.color.white))
                    textSize = 10.5f
                    setTypeface(null, Typeface.BOLD)
                    background = android.graphics.drawable.GradientDrawable().apply {
                        shape = android.graphics.drawable.GradientDrawable.OVAL
                        setColor(ContextCompat.getColor(this@AiPoseCoachActivity, R.color.primary))
                    }
                    layoutParams = LinearLayout.LayoutParams(badgeSize, badgeSize).apply {
                        rightMargin = badgeMarginEnd
                        topMargin = WindowInsetsHelper.dpToPx(this@AiPoseCoachActivity, 2f)
                    }
                }
                val tvStep = TextView(this).apply {
                    text = stepText
                    textSize = 12.5f
                    setTextColor(ContextCompat.getColor(this@AiPoseCoachActivity, R.color.text_secondary))
                    setLineSpacing(0f, 1.2f)
                    layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                }
                row.addView(numBadge)
                row.addView(tvStep)
                binding.llPoseGuideSteps.addView(row)
            }
        }
    }

    private fun applyExerciseListVisibility() {
        val total = exerciseOptionViews.size
        if (total <= INITIAL_VISIBLE_EXERCISES) {
            exerciseOptionViews.forEach { it.card.visibility = View.VISIBLE }
            binding.btnToggleMorePoseExercises.visibility = View.GONE
            return
        }

        var hiddenCount = 0
        exerciseOptionViews.forEachIndexed { idx, opt ->
            val shouldShow = isExerciseListExpanded ||
                idx < INITIAL_VISIBLE_EXERCISES ||
                opt.key == selectedExerciseType
            opt.card.visibility = if (shouldShow) View.VISIBLE else View.GONE
            if (!shouldShow) hiddenCount++
        }

        binding.btnToggleMorePoseExercises.visibility = View.VISIBLE
        binding.btnToggleMorePoseExercises.text = if (isExerciseListExpanded) {
            "Thu gọn ▴"
        } else {
            "Xem thêm $hiddenCount bài tập ▾"
        }
    }

    private fun uploadAndAnalyzeVideo(uri: Uri) {
        videoUploadJob?.cancel()
        videoUploadJob = lifecycleScope.launch {
            isUploadingVideo = true
            binding.btnUploadPoseVideo.isEnabled = false
            showVideoStatusCard(
                loading = true,
                title = "Đang chuẩn bị video...",
                detail = "Đang kiểm tra định dạng và dung lượng tệp..."
            )

            try {
                val exerciseId = poseExerciseIds[selectedExerciseType] ?: run {
                    resolveSupportedPoseExercises()
                    poseExerciseIds[selectedExerciseType]
                }

                if (exerciseId.isNullOrBlank()) {
                    showVideoStatusCard(
                        loading = false,
                        title = "Không thể tải video",
                        detail = "Không tìm thấy bài tập hỗ trợ Pose Check trên máy chủ."
                    )
                    return@launch
                }

                showVideoStatusCard(
                    loading = true,
                    title = "Đang tải video lên máy chủ...",
                    detail = "Vui lòng giữ màn hình mở trong lúc gửi video."
                )

                val uploadResult = withContext(Dispatchers.IO) {
                    performPoseVideoUpload(uri, exerciseId)
                }

                if (isFinishing || isDestroyed) return@launch

                val sessionId = uploadResult.getOrElse { err ->
                    showVideoStatusCard(
                        loading = false,
                        title = "Tải video thất bại",
                        detail = err.message ?: "Không thể tải video lên máy chủ."
                    )
                    return@launch
                }

                isUploadingVideo = false
                binding.btnUploadPoseVideo.isEnabled = true

                showVideoStatusCard(
                    loading = true,
                    title = "Đang phân tích video...",
                    detail = "Máy chủ đang chấm tư thế bằng MediaPipe. Kết quả sẽ tự động cập nhật tại đây."
                )
                fetchPoseSessions()

                var settled = false
                for (attempt in 0 until MAX_POLL_ATTEMPTS) {
                    delay(POLL_INTERVAL_MS)
                    if (isFinishing || isDestroyed) return@launch

                    val detailRes = try {
                        withContext(Dispatchers.IO) {
                            ApiClient.getService(this@AiPoseCoachActivity).getPoseSessionDetail(sessionId)
                        }
                    } catch (e: CancellationException) {
                        throw e
                    } catch (_: Exception) {
                        null
                    }

                    val sessionDto = if (detailRes != null && detailRes.isSuccessful) {
                        detailRes.body()?.data
                    } else {
                        null
                    } ?: continue

                    when (sessionDto.status?.lowercase(Locale.US)) {
                        "completed" -> {
                            val scoreInt = sessionDto.score?.roundToInt() ?: 0
                            showVideoStatusCard(
                                loading = false,
                                title = "Hoàn tất • $scoreInt/100 điểm",
                                detail = formatCompletedVideoSummary(sessionDto)
                            )
                            fetchPoseSessions()
                            settled = true
                            break
                        }
                        "failed" -> {
                            showVideoStatusCard(
                                loading = false,
                                title = "Phân tích video thất bại",
                                detail = sessionDto.errorMessage?.takeIf { it.isNotBlank() }
                                    ?: "Vui lòng thử lại với video rõ toàn thân hơn."
                            )
                            fetchPoseSessions()
                            settled = true
                            break
                        }
                    }
                }

                if (!settled && !isFinishing && !isDestroyed) {
                    showVideoStatusCard(
                        loading = false,
                        title = "Đang tiếp tục xử lý trên máy chủ",
                        detail = "Video cần thêm thời gian xử lý. Mở lại màn hình sau ít phút để xem trong lịch sử."
                    )
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (!isFinishing && !isDestroyed) {
                    showVideoStatusCard(
                        loading = false,
                        title = "Lỗi kết nối máy chủ",
                        detail = e.message ?: "Không thể hoàn tất kiểm tra video. Vui lòng thử lại."
                    )
                }
            } finally {
                isUploadingVideo = false
                if (!isFinishing && !isDestroyed) {
                    binding.btnUploadPoseVideo.isEnabled = true
                }
            }
        }
    }

    private suspend fun performPoseVideoUpload(uri: Uri, exerciseId: String): Result<String> {
        var tempFile: File? = null
        return try {
            val mimeType = contentResolver.getType(uri)
            val displayName = queryDisplayName(uri)
            val extFromName = displayName?.substringAfterLast('.', "")?.lowercase(Locale.US)?.takeIf { it.isNotBlank() }
            val extFromMime = mimeType?.let { MimeTypeMap.getSingleton().getExtensionFromMimeType(it)?.lowercase(Locale.US) }
            val extCandidate = extFromName ?: extFromMime

            val unsupportedExts = setOf("webm", "mkv", "avi", "wmv", "flv", "3gp")
            if (extCandidate in unsupportedExts ||
                mimeType?.contains("webm", ignoreCase = true) == true ||
                mimeType?.contains("matroska", ignoreCase = true) == true ||
                mimeType?.contains("x-msvideo", ignoreCase = true) == true
            ) {
                return Result.failure(IllegalStateException("Chỉ hỗ trợ video định dạng MP4 hoặc MOV."))
            }

            val isMov = extCandidate in setOf("mov", "qt") ||
                mimeType?.contains("quicktime", ignoreCase = true) == true
            val ext = if (isMov) "mov" else "mp4"
            val uploadMime = if (isMov) "video/quicktime" else "video/mp4"

            tempFile = File.createTempFile("pose_upload_", ".$ext", cacheDir)
            val input = contentResolver.openInputStream(uri)
                ?: return Result.failure(IllegalStateException("Không thể đọc tệp video đã chọn."))

            var totalBytes = 0L
            input.use { src ->
                tempFile.outputStream().use { dst ->
                    val buffer = ByteArray(8192)
                    while (true) {
                        val read = src.read(buffer)
                        if (read < 0) break
                        totalBytes += read
                        if (totalBytes > MAX_POSE_VIDEO_BYTES) {
                            return Result.failure(IllegalStateException("Video vượt quá giới hạn 100 MB."))
                        }
                        dst.write(buffer, 0, read)
                    }
                }
            }

            if (totalBytes == 0L) {
                return Result.failure(IllegalStateException("Tệp video trống hoặc không hợp lệ."))
            }

            val exerciseIdBody = exerciseId.toRequestBody("text/plain".toMediaType())
            val videoPart = MultipartBody.Part.createFormData(
                "video",
                "pose_${System.currentTimeMillis()}.$ext",
                tempFile.asRequestBody(uploadMime.toMediaTypeOrNull())
            )

            val res = ApiClient.getService(this@AiPoseCoachActivity).uploadPoseVideo(
                idempotencyKey = UUID.randomUUID().toString(),
                exerciseId = exerciseIdBody,
                video = videoPart
            )
            val sessionId = res.body()?.data?.sessionId
            if (res.isSuccessful && !sessionId.isNullOrBlank()) {
                Result.success(sessionId)
            } else {
                val msg = when (res.code()) {
                    422 -> "Video không hợp lệ (chỉ hỗ trợ MP4/MOV tối đa 100 MB)."
                    else -> "Tải video thất bại (mã ${res.code()})."
                }
                Result.failure(IllegalStateException(msg))
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Result.failure(e)
        } finally {
            tempFile?.delete()
        }
    }

    private fun queryDisplayName(uri: Uri): String? {
        return try {
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0) cursor.getString(idx) else null
                } else {
                    null
                }
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun showVideoStatusCard(loading: Boolean, title: String, detail: String) {
        if (isFinishing || isDestroyed) return
        binding.cardVideoUploadResult.visibility = View.VISIBLE
        binding.pbVideoUpload.visibility = if (loading) View.VISIBLE else View.GONE
        binding.tvVideoUploadTitle.text = title
        binding.tvVideoUploadDetail.text = detail
    }

    private fun formatCompletedVideoSummary(session: PoseSessionDto): String {
        val reps = session.repCount ?: 0
        val root = session.feedbackJson?.takeIf { it.isJsonObject }?.asJsonObject
        val summary = root?.get("session_summary")?.takeIf { it.isJsonObject }?.asJsonObject
        val grade = summary?.get("overall_grade")?.takeIf { !it.isJsonNull }?.asString
        val goodReps = summary?.get("good_reps")?.takeIf { !it.isJsonNull }?.asInt
        val badReps = summary?.get("bad_form_reps")?.takeIf { !it.isJsonNull }?.asInt

        val lines = mutableListOf<String>()
        val headerStats = buildString {
            append("Số rep: $reps")
            if (goodReps != null && badReps != null) {
                append(" ($goodReps chuẩn, $badReps cần chỉnh)")
            }
            if (!grade.isNullOrBlank()) {
                append(" • Xếp loại: $grade")
            }
        }
        lines.add(headerStats)

        val notes = linkedSetOf<String>()
        summary?.get("improvement_areas")?.takeIf { it.isJsonArray }?.asJsonArray?.forEach { el ->
            el.takeIf { it.isJsonPrimitive }?.asString?.trim()?.takeIf { it.isNotBlank() }?.let { notes.add(it) }
        }
        if (notes.size < 3) {
            summary?.get("common_issues")?.takeIf { it.isJsonArray }?.asJsonArray?.forEach { el ->
                val msg = el.takeIf { it.isJsonObject }?.asJsonObject
                    ?.get("message")?.takeIf { !it.isJsonNull }?.asString?.trim()
                if (!msg.isNullOrBlank()) notes.add(msg)
            }
        }
        if (notes.isEmpty()) {
            summary?.get("strengths")?.takeIf { it.isJsonArray }?.asJsonArray?.forEach { el ->
                el.takeIf { it.isJsonPrimitive }?.asString?.trim()?.takeIf { it.isNotBlank() }?.let { notes.add(it) }
            }
        }
        if (notes.isEmpty()) {
            summary?.get("visibility_note")?.takeIf { !it.isJsonNull }?.asString?.trim()?.takeIf { it.isNotBlank() }
                ?.let { notes.add(it) }
        }

        notes.take(3).forEach { note ->
            lines.add("• $note")
        }

        return lines.joinToString("\n")
    }

    private fun setupBottomNav() {
        binding.bottomNavigation.setupBottomNav(this, BottomNavTab.WORKOUTS)
    }
}
