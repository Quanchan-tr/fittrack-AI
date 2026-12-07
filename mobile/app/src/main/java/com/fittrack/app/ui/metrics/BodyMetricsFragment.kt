package com.fittrack.app.ui.metrics

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.os.Bundle
import android.text.Editable
import android.text.TextWatcher
import android.view.Gravity
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.EditText
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.core.content.ContextCompat
import androidx.fragment.app.Fragment
import androidx.lifecycle.lifecycleScope
import com.fittrack.app.R
import com.fittrack.app.data.api.ApiClient
import com.fittrack.app.data.models.BodyMetricDto
import com.fittrack.app.data.models.CreateBodyMetricRequest
import com.fittrack.app.data.models.CreateNutritionLogRequest
import com.fittrack.app.data.models.FoodItemDto
import com.fittrack.app.data.models.NutritionLogDto
import com.fittrack.app.data.models.SavedComboLocal
import com.fittrack.app.data.repository.FoodRepository
import com.fittrack.app.data.session.SessionManager
import com.fittrack.app.databinding.ActivityBodyMetricsBinding
import com.fittrack.app.ui.MainHubActivity
import com.fittrack.app.ui.modal.LogMealModalActivity
import com.fittrack.app.ui.modal.LogMetricsModalActivity
import com.fittrack.app.util.ApiErrorParser
import com.fittrack.app.util.FitTrackDialogHelper
import com.fittrack.app.util.MetricFormatHelper
import com.fittrack.app.util.MotionHelper
import com.fittrack.app.util.NutritionCalculator
import com.fittrack.app.util.WindowInsetsHelper
import com.google.android.material.button.MaterialButton
import com.google.android.material.slider.Slider
import com.google.android.material.snackbar.Snackbar
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID
import kotlin.math.roundToInt

class BodyMetricsFragment : Fragment() {

    private var _binding: ActivityBodyMetricsBinding? = null
    private val binding get() = _binding!!

    private lateinit var session: SessionManager
    private lateinit var foodRepository: FoodRepository

    private var isNutritionActive = true
    private var isBodyFatChart = false
    private var cachedMetrics = listOf<BodyMetricDto>()
    private var cachedNutritionLogs = listOf<NutritionLogDto>()
    private var lastSyncMs = 0L

    private var isMealSelectionMode = false
    private val selectedMealLogIds = mutableSetOf<String>()
    private var isComboSelectionMode = false
    private val selectedComboIds = mutableSetOf<String>()

    private val refreshLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK) {
            fetchMetricsAndNutritionFromBackend()
        }
    }

    override fun onCreateView(
        inflater: LayoutInflater,
        container: ViewGroup?,
        savedInstanceState: Bundle?
    ): View {
        _binding = ActivityBodyMetricsBinding.inflate(inflater, container, false)
        return binding.root
    }

    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)

        binding.bottomNavigation.root.visibility = View.GONE
        WindowInsetsHelper.applyTopHeaderInsets(binding.layoutHeader)

        session = SessionManager.getInstance(requireContext())
        foodRepository = FoodRepository.getInstance(requireContext())

        setupSubTabs()
        setupMetricsActions()
        setupNutritionActions()
        setupRefresh()
        renderCircumferencesFromSession()
        renderSavedCombos()
        updateMacroProgressDisplay(emptyList())

        val requestedSubTab = (activity as? MainHubActivity)?.consumePendingMetricsSubTab()
        if (!requestedSubTab.isNullOrBlank()) {
            applyRequestedSubTab(requestedSubTab)
        } else {
            switchToTab(isNutrition = true)
        }

        fetchMetricsAndNutritionFromBackend()
    }

    override fun onResume() {
        super.onResume()
        if (_binding == null || !isAdded) return
        val requestedSubTab = (activity as? MainHubActivity)?.consumePendingMetricsSubTab()
        if (!requestedSubTab.isNullOrBlank()) {
            applyRequestedSubTab(requestedSubTab)
        }
        if (System.currentTimeMillis() - lastSyncMs > 20_000L) {
            fetchMetricsAndNutritionFromBackend()
        }
    }

    override fun onDestroyView() {
        _binding = null
        super.onDestroyView()
    }

    fun applyRequestedSubTab(subTab: String) {
        if (_binding == null) return
        val openMetrics = subTab.equals("BODY_METRICS", ignoreCase = true) ||
            subTab.equals("METRICS", ignoreCase = true)
        switchToTab(!openMetrics)
    }

    private fun fetchMetricsAndNutritionFromBackend() {
        val b = _binding ?: return
        val ctx = context ?: return
        if (!session.isLoggedIn) {
            renderEmptyMetricsState()
            renderNutritionLogsFromApi(emptyList())
            b.swipeRefreshMetrics.isRefreshing = false
            return
        }

        lastSyncMs = System.currentTimeMillis()
        val api = ApiClient.getService(ctx)
        viewLifecycleOwner.lifecycleScope.launch {
            try {
                val (metricsRes, nutritionRes) = withContext(Dispatchers.IO) {
                    val m = api.getBodyMetrics(perPage = 100)
                    val n = api.getNutritionLogs(perPage = 100)
                    Pair(m, n)
                }
                if (!isAdded || _binding == null) return@launch

                if (metricsRes.isSuccessful && metricsRes.body()?.data != null) {
                    val hiddenIds = session.getHiddenMetricIds()
                    val visibleMetrics = metricsRes.body()?.data.orEmpty()
                        .filter { it.id !in hiddenIds }

                    val dedupedByDate = LinkedHashMap<String, BodyMetricDto>()
                    visibleMetrics.forEach { item ->
                        val dateKey = (item.logDate ?: item.id).take(10)
                        dedupedByDate.putIfAbsent(dateKey, item)
                    }
                    cachedMetrics = dedupedByDate.values.sortedBy { it.logDate ?: "" }
                    rebindMetricsSummaryAndChart()
                } else if (cachedMetrics.isEmpty()) {
                    renderEmptyMetricsState()
                }

                if (nutritionRes.isSuccessful && nutritionRes.body()?.data != null) {
                    cachedNutritionLogs = nutritionRes.body()?.data.orEmpty()
                    renderNutritionLogsFromApi(cachedNutritionLogs)
                } else {
                    renderNutritionLogsFromApi(emptyList())
                }
            } catch (_: Exception) {
                if (!isAdded || _binding == null) return@launch
                if (cachedMetrics.isEmpty()) renderEmptyMetricsState()
                renderNutritionLogsFromApi(cachedNutritionLogs)
            } finally {
                _binding?.swipeRefreshMetrics?.isRefreshing = false
            }
        }
    }

    private fun rebindMetricsSummaryAndChart() {
        val b = _binding ?: return
        val ctx = context ?: return
        if (cachedMetrics.isNotEmpty()) {
            val latest = cachedMetrics.last()
            val previous = if (cachedMetrics.size >= 2) cachedMetrics[cachedMetrics.size - 2] else null
            val bmi = computeBmi(latest.weightKg, latest.heightCm)
            val bodyFat = latest.bodyFatPct ?: estimateBodyFat(bmi)

            b.tvMetricWeightVal.text = String.format(Locale.US, "%.1f kg", latest.weightKg)
            b.tvMetricWeightDiff.text = compactDeltaLabel(
                MetricFormatHelper.formatMetricDelta(
                    latest.weightKg,
                    previous?.weightKg,
                    "kg"
                )
            )
            val positiveWeight = MetricFormatHelper.isDeltaPositiveOrNeutral(latest.weightKg, previous?.weightKg)
            b.tvMetricWeightDiff.setTextColor(
                ContextCompat.getColor(
                    ctx,
                    if (positiveWeight) R.color.live_green else R.color.error
                )
            )

            b.tvMetricBmiVal.text = String.format(Locale.US, "%.1f", bmi)
            b.tvMetricBmiDesc.text = classifyBmi(bmi)

            b.tvMetricFatVal.text = String.format(Locale.US, "%.1f%%", bodyFat)
            val prevFat = previous?.let { it.bodyFatPct ?: estimateBodyFat(computeBmi(it.weightKg, it.heightCm)) }
            b.tvMetricFatDiff.text = compactDeltaLabel(
                MetricFormatHelper.formatMetricDelta(
                    bodyFat,
                    prevFat,
                    "%"
                )
            )

            session.userWeightKg = latest.weightKg
            updateMetricsChart()
            renderMetricHistory()
            renderCircumferencesFromMetrics(cachedMetrics)
        } else {
            renderEmptyMetricsState()
            renderCircumferencesFromSession()
        }
    }

    private fun compactDeltaLabel(raw: String): String = when {
        raw == "Chưa có dữ liệu" -> "Chưa đo"
        raw.startsWith("Ổn định") -> "Ổn định"
        else -> raw
    }

    private fun renderEmptyMetricsState() {
        val b = _binding ?: return
        cachedMetrics = emptyList()
        val weightFallback = session.userWeight.toDouble()
        if (weightFallback > 0.0) {
            val bmi = computeBmi(weightFallback)
            b.tvMetricWeightVal.text = String.format(Locale.US, "%.1f kg", weightFallback)
            b.tvMetricWeightDiff.text = "Chưa đo"
            b.tvMetricBmiVal.text = String.format(Locale.US, "%.1f", bmi)
            b.tvMetricBmiDesc.text = classifyBmi(bmi)
        } else {
            b.tvMetricWeightVal.text = "-- kg"
            b.tvMetricWeightDiff.text = "Chưa đo"
            b.tvMetricBmiVal.text = "--"
            b.tvMetricBmiDesc.text = "Chưa đo"
        }
        b.tvMetricFatVal.text = "-- %"
        b.tvMetricFatDiff.text = "Chưa đo"
        b.chartWeightTrend.setData(emptyList(), unit = if (isBodyFatChart) "%" else "kg")
        b.tvTrendChartDesc.text = "Chưa có dữ liệu biểu đồ xu hướng."
        renderMetricHistory()
    }

    private fun computeBmi(weightKg: Double, heightOverrideCm: Double? = null): Double {
        val hCm = heightOverrideCm?.takeIf { it > 50.0 }
            ?: (session.userHeight.takeIf { it > 50f }?.toDouble() ?: 170.0)
        val hM = hCm / 100.0
        return weightKg / (hM * hM)
    }

    private fun estimateBodyFat(bmi: Double): Double =
        (1.20 * bmi + 0.23 * 25.0 - 16.2).coerceIn(5.0, 50.0)

    private fun classifyBmi(bmi: Double): String = when {
        bmi < 18.5 -> "Thiếu cân"
        bmi < 25.0 -> "Bình thường"
        bmi < 30.0 -> "Thừa cân"
        else -> "Béo phì"
    }

    private fun setupMetricsActions() {
        binding.btnLogMetrics.setOnClickListener {
            refreshLauncher.launch(Intent(requireContext(), LogMetricsModalActivity::class.java))
        }

        binding.btnEditCircumferences.setOnClickListener {
            showCircumferenceInputDialog()
        }

        binding.btnToggleChartView.setOnClickListener {
            isBodyFatChart = !isBodyFatChart
            binding.btnToggleChartView.text = if (isBodyFatChart) "Xem Cân nặng" else "Xem % Mỡ"
            binding.tvChartTitle.text = if (isBodyFatChart) "Xu hướng tỷ lệ mỡ (%)" else "Xu hướng cân nặng"
            updateMetricsChart()
        }
    }

    private fun updateMetricsChart() {
        val b = _binding ?: return
        if (cachedMetrics.isEmpty()) {
            b.chartWeightTrend.setData(emptyList(), unit = if (isBodyFatChart) "%" else "kg")
            b.tvTrendChartDesc.text = "Chưa có dữ liệu đo."
            return
        }

        val chartPoints = cachedMetrics.map { item ->
            val label = item.logDate?.take(10)?.takeLast(5) ?: "--"
            val value = if (isBodyFatChart) {
                (item.bodyFatPct ?: estimateBodyFat(computeBmi(item.weightKg, item.heightCm))).toFloat()
            } else {
                item.weightKg.toFloat()
            }
            Pair(label, value)
        }
        b.chartWeightTrend.setData(chartPoints, unit = if (isBodyFatChart) "%" else "kg")
        val first = chartPoints.first()
        val last = chartPoints.last()
        val unit = if (isBodyFatChart) "%" else "kg"
        b.tvTrendChartDesc.text = if (chartPoints.size >= 2) {
            String.format(Locale.US, "Từ %.1f%s (%s) đến %.1f%s (%s)", first.second, unit, first.first, last.second, unit, last.first)
        } else {
            String.format(Locale.US, "Bản ghi gần nhất: %.1f%s (%s)", last.second, unit, last.first)
        }
    }

    private fun renderCircumferencesFromMetrics(metrics: List<BodyMetricDto>) {
        val b = _binding ?: return
        val withCirc = metrics.lastOrNull {
            it.chestCm != null || it.waistCm != null || it.armCm != null || it.thighCm != null || it.hipCm != null
        }
        if (withCirc == null) {
            renderCircumferencesFromSession()
            return
        }
        b.tvCircumferenceEmpty.visibility = View.GONE
        b.llCircumferenceRows.visibility = View.VISIBLE
        b.tvCircChest.text = "Ngực: ${withCirc.chestCm?.let { String.format(Locale.US, "%.1f cm", it) } ?: "--"}"
        b.tvCircWaist.text = "Eo: ${withCirc.waistCm?.let { String.format(Locale.US, "%.1f cm", it) } ?: "--"}"
        b.tvCircArm.text = "Bắp tay: ${withCirc.armCm?.let { String.format(Locale.US, "%.1f cm", it) } ?: "--"}"
        b.tvCircThigh.text = "Đùi: ${withCirc.thighCm?.let { String.format(Locale.US, "%.1f cm", it) } ?: "--"}"
        val dateStr = withCirc.logDate?.take(10).orEmpty()
        b.tvCircNote.text = if (dateStr.isNotBlank()) "Cập nhật gần nhất: $dateStr" else ""

        session.saveBodyCircumferences(
            chestCm = withCirc.chestCm?.toFloat(),
            waistCm = withCirc.waistCm?.toFloat(),
            armCm = withCirc.armCm?.toFloat(),
            thighCm = withCirc.thighCm?.toFloat(),
            updatedDate = dateStr
        )
    }

    private fun renderCircumferencesFromSession() {
        val b = _binding ?: return
        val map = session.getBodyCircumferences()
        val chest = map["chest"]
        val waist = map["waist"]
        val arm = map["arm"]
        val thigh = map["thigh"]
        val date = map["date"].orEmpty()

        if (chest == null && waist == null && arm == null && thigh == null) {
            b.tvCircumferenceEmpty.visibility = View.VISIBLE
            b.llCircumferenceRows.visibility = View.GONE
        } else {
            b.tvCircumferenceEmpty.visibility = View.GONE
            b.llCircumferenceRows.visibility = View.VISIBLE
            b.tvCircChest.text = "Ngực: ${chest?.let { "$it cm" } ?: "--"}"
            b.tvCircWaist.text = "Eo: ${waist?.let { "$it cm" } ?: "--"}"
            b.tvCircArm.text = "Bắp tay: ${arm?.let { "$it cm" } ?: "--"}"
            b.tvCircThigh.text = "Đùi: ${thigh?.let { "$it cm" } ?: "--"}"
            b.tvCircNote.text = if (date.isNotBlank()) "Cập nhật gần nhất: $date" else ""
        }
    }

    private fun showCircumferenceInputDialog() {
        val ctx = context ?: return
        val dialogView = LayoutInflater.from(ctx).inflate(R.layout.dialog_circumference_input, null, false)
        val etChest = dialogView.findViewById<EditText>(R.id.et_circ_chest)
        val etWaist = dialogView.findViewById<EditText>(R.id.et_circ_waist)
        val etArm = dialogView.findViewById<EditText>(R.id.et_circ_arm)
        val etThigh = dialogView.findViewById<EditText>(R.id.et_circ_thigh)
        val btnCancel = dialogView.findViewById<MaterialButton>(R.id.btn_circ_cancel)
        val btnSave = dialogView.findViewById<MaterialButton>(R.id.btn_circ_save)

        val current = session.getBodyCircumferences()
        etChest.setText(current["chest"] ?: "")
        etWaist.setText(current["waist"] ?: "")
        etArm.setText(current["arm"] ?: "")
        etThigh.setText(current["thigh"] ?: "")

        val dialog = AlertDialog.Builder(ctx)
            .setView(dialogView)
            .create()
        dialog.window?.setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))

        btnCancel.setOnClickListener { dialog.dismiss() }
        btnSave.setOnClickListener {
            fun parseCm(raw: String, min: Float, max: Float, label: String): Pair<Boolean, Float?> {
                val clean = raw.trim().replace(",", ".")
                if (clean.isEmpty()) return Pair(true, null)
                val v = clean.toFloatOrNull()
                if (v == null || v < min || v > max) {
                    Toast.makeText(ctx, "$label phải nằm trong khoảng $min..$max cm", Toast.LENGTH_SHORT).show()
                    return Pair(false, null)
                }
                return Pair(true, ((v * 10f).roundToInt() / 10f))
            }

            val (okC, chest) = parseCm(etChest.text.toString(), 40f, 200f, "Vòng ngực")
            if (!okC) return@setOnClickListener
            val (okW, waist) = parseCm(etWaist.text.toString(), 40f, 200f, "Vòng eo")
            if (!okW) return@setOnClickListener
            val (okA, arm) = parseCm(etArm.text.toString(), 15f, 80f, "Vòng bắp tay")
            if (!okA) return@setOnClickListener
            val (okT, thigh) = parseCm(etThigh.text.toString(), 25f, 120f, "Vòng đùi")
            if (!okT) return@setOnClickListener

            if (chest == null && waist == null && arm == null && thigh == null) {
                Toast.makeText(ctx, "Vui lòng nhập ít nhất 1 số đo vòng.", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }

            if (!session.isLoggedIn) {
                Toast.makeText(ctx, "Vui lòng đăng nhập để đồng bộ số đo vòng lên máy chủ.", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }

            btnSave.isEnabled = false
            val todayIso = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
            val reqWeight = cachedMetrics.lastOrNull()?.weightKg ?: session.userWeightKg.takeIf { it in 20.0..300.0 }
            viewLifecycleOwner.lifecycleScope.launch {
                try {
                    val res = withContext(Dispatchers.IO) {
                        ApiClient.getService(ctx).createBodyMetric(
                            CreateBodyMetricRequest(
                                logDate = todayIso,
                                weightKg = reqWeight,
                                chestCm = chest?.toDouble(),
                                waistCm = waist?.toDouble(),
                                armCm = arm?.toDouble(),
                                thighCm = thigh?.toDouble()
                            )
                        )
                    }
                    if (!isAdded || _binding == null) return@launch
                    if (res.isSuccessful && res.body()?.data != null) {
                        session.saveBodyCircumferences(chest, waist, arm, thigh, todayIso)
                        dialog.dismiss()
                        Toast.makeText(ctx, "Đã lưu số đo vòng lên máy chủ.", Toast.LENGTH_SHORT).show()
                        fetchMetricsAndNutritionFromBackend()
                    } else {
                        btnSave.isEnabled = true
                        val errMsg = ApiErrorParser.extractMessage(
                            res,
                            "Không thể lưu số đo vòng (${res.code()})."
                        )
                        Toast.makeText(ctx, errMsg, Toast.LENGTH_LONG).show()
                    }
                } catch (_: Exception) {
                    if (isAdded) {
                        btnSave.isEnabled = true
                        Toast.makeText(ctx, "Lỗi kết nối máy chủ khi lưu số đo.", Toast.LENGTH_LONG).show()
                    }
                }
            }
        }

        dialog.show()
    }

    private fun renderMetricHistory() {
        val b = _binding ?: return
        val ctx = context ?: return
        val container = b.llMetricHistoryContainer
        container.removeAllViews()

        if (cachedMetrics.isEmpty()) {
            b.tvMetricHistoryEmpty.visibility = View.VISIBLE
            return
        }
        b.tvMetricHistoryEmpty.visibility = View.GONE

        val reversed = cachedMetrics.asReversed()
        reversed.forEachIndexed { idx, item ->
            val card = LinearLayout(ctx).apply {
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { topMargin = if (idx == 0) 0 else dpToPx(8) }
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                background = ContextCompat.getDrawable(ctx, R.drawable.bg_tag_chip)
                setPadding(dpToPx(12), dpToPx(10), dpToPx(10), dpToPx(10))
            }

            val infoCol = LinearLayout(ctx).apply {
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                orientation = LinearLayout.VERTICAL
            }

            val dateStr = item.logDate?.take(10) ?: "Gần đây"
            val bmi = computeBmi(item.weightKg, item.heightCm)
            val fatStr = item.bodyFatPct?.let { String.format(Locale.US, " • %.1f%% mỡ", it) } ?: ""

            val tvDate = TextView(ctx).apply {
                text = dateStr
                setTextColor(ContextCompat.getColor(ctx, R.color.text_dark))
                textSize = 12.5f
                setTypeface(null, Typeface.BOLD)
            }
            val tvVal = TextView(ctx).apply {
                text = String.format(Locale.US, "Cân nặng: %.1f kg • BMI: %.1f%s", item.weightKg, bmi, fatStr)
                setTextColor(ContextCompat.getColor(ctx, R.color.text_slate))
                textSize = 11.5f
            }

            infoCol.addView(tvDate)
            infoCol.addView(tvVal)
            card.addView(infoCol)

            val btnDelete = ImageButton(ctx).apply {
                layoutParams = LinearLayout.LayoutParams(dpToPx(32), dpToPx(32))
                setImageResource(R.drawable.ic_close)
                setColorFilter(ContextCompat.getColor(ctx, R.color.text_slate))
                setBackgroundColor(Color.TRANSPARENT)
                contentDescription = "Xóa bản ghi"
                setOnClickListener {
                    FitTrackDialogHelper.showConfirmDialog(
                        context = ctx,
                        title = "Xóa bản ghi ngày $dateStr?",
                        message = "Bản ghi chỉ số cơ thể này sẽ bị xóa khỏi hệ thống.",
                        positiveText = "Xóa",
                        negativeText = "Hủy",
                        isDestructive = true
                    ) {
                        viewLifecycleOwner.lifecycleScope.launch {
                            try {
                                val delRes = withContext(Dispatchers.IO) {
                                    ApiClient.getService(ctx).deleteBodyMetric(item.id)
                                }
                                if (!isAdded || _binding == null) return@launch
                                if (delRes.isSuccessful) {
                                    cachedMetrics = cachedMetrics.filter { it.id != item.id }
                                    rebindMetricsSummaryAndChart()
                                    Toast.makeText(ctx, "Đã xóa bản ghi ngày $dateStr.", Toast.LENGTH_SHORT).show()
                                } else {
                                    val errMsg = ApiErrorParser.extractMessage(
                                        delRes,
                                        "Không thể xóa bản ghi (${delRes.code()})."
                                    )
                                    Toast.makeText(ctx, errMsg, Toast.LENGTH_SHORT).show()
                                }
                            } catch (_: Exception) {
                                if (isAdded) {
                                    Toast.makeText(ctx, "Lỗi kết nối máy chủ khi xóa bản ghi.", Toast.LENGTH_SHORT).show()
                                }
                            }
                        }
                    }
                }
            }
            card.addView(btnDelete)
            container.addView(card)
        }
    }

    private fun renderNutritionLogsFromApi(logs: List<NutritionLogDto>) {
        val b = _binding ?: return
        val ctx = context ?: return
        val todayStr = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
        val todayLogs = logs.filter { it.logDate.isNullOrBlank() || it.logDate.startsWith(todayStr) }

        updateMacroProgressDisplay(todayLogs)

        val breakfastLogs = todayLogs.filter { it.mealType.equals("breakfast", true) }
        val lunchLogs = todayLogs.filter { it.mealType.equals("lunch", true) }
        val dinnerLogs = todayLogs.filter { it.mealType.equals("dinner", true) }
        val snackLogs = todayLogs.filter {
            !it.mealType.equals("breakfast", true) &&
                !it.mealType.equals("lunch", true) &&
                !it.mealType.equals("dinner", true)
        }

        fun bindMealKcal(tv: TextView, items: List<NutritionLogDto>) {
            val sum = items.sumOf { it.calories }
            tv.text = if (items.isEmpty()) "0 kcal" else "$sum kcal (${items.size})"
            tv.setTextColor(
                ContextCompat.getColor(
                    ctx,
                    if (sum > 0) R.color.primary else R.color.text_muted
                )
            )
        }

        bindMealKcal(b.tvBreakfastKcal, breakfastLogs)
        bindMealKcal(b.tvLunchKcal, lunchLogs)
        bindMealKcal(b.tvDinnerKcal, dinnerLogs)
        bindMealKcal(b.tvSnackKcal, snackLogs)

        renderMealSection(b.llContainerBreakfast, breakfastLogs, "Chạm + để thêm")
        renderMealSection(b.llContainerLunch, lunchLogs, "Chạm + để thêm")
        renderMealSection(b.llContainerDinner, dinnerLogs, "Chạm + để thêm")
        renderMealSection(b.llContainerSnack, snackLogs, "Chạm + để thêm")
        renderNutritionHistory(logs)
    }

    private fun updateMacroProgressDisplay(todayLogs: List<NutritionLogDto>) {
        val b = _binding ?: return
        val w = session.userWeight.takeIf { it > 20f }?.toDouble() ?: 65.0
        val h = session.userHeight.takeIf { it > 80f }?.toDouble() ?: 170.0
        val age = NutritionCalculator.parseAgeYears(session.userBirthDate)
        val targets = NutritionCalculator.calculateDailyTargets(
            weightKg = w,
            heightCm = h,
            ageYears = age,
            gender = session.userGender.ifBlank { session.obGender },
            goal = session.userGoal
        )

        val cal = todayLogs.sumOf { it.calories }
        val p = todayLogs.sumOf { it.proteinGrams }.roundToInt()
        val c = todayLogs.sumOf { it.carbsGrams }.roundToInt()
        val f = todayLogs.sumOf { it.fatGrams }.roundToInt()

        session.loggedCalories = cal
        session.loggedProtein = p
        session.loggedCarbs = c
        session.loggedFat = f

        val calPct = ((cal * 100f) / targets.calories.coerceAtLeast(1)).roundToInt()
        val pPct = ((p * 100f) / targets.proteinGrams.coerceAtLeast(1)).roundToInt()
        val cPct = ((c * 100f) / targets.carbsGrams.coerceAtLeast(1)).roundToInt()
        val fPct = ((f * 100f) / targets.fatGrams.coerceAtLeast(1)).roundToInt()

        b.tvCalorieGoal.text = "$cal / ${targets.calories} kcal ($calPct%)"
        b.pbCalorie.max = targets.calories.coerceAtLeast(1)
        MotionHelper.animateProgress(b.pbCalorie, cal.coerceAtMost(b.pbCalorie.max))

        b.tvProteinMacro.text = "Đạm: $p / ${targets.proteinGrams} g ($pPct%)"
        b.pbProtein.max = targets.proteinGrams.coerceAtLeast(1)
        MotionHelper.animateProgress(b.pbProtein, p.coerceAtMost(b.pbProtein.max))

        b.tvCarbMacro.text = "Tinh bột: $c / ${targets.carbsGrams} g ($cPct%)"
        b.pbCarb.max = targets.carbsGrams.coerceAtLeast(1)
        MotionHelper.animateProgress(b.pbCarb, c.coerceAtMost(b.pbCarb.max))

        b.tvFatMacro.text = "Chất béo: $f / ${targets.fatGrams} g ($fPct%)"
        b.pbFat.max = targets.fatGrams.coerceAtLeast(1)
        MotionHelper.animateProgress(b.pbFat, f.coerceAtMost(b.pbFat.max))
    }

    private fun renderMealSection(
        container: LinearLayout,
        items: List<NutritionLogDto>,
        emptyText: String
    ) {
        val ctx = context ?: return
        container.removeAllViews()
        if (items.isEmpty()) {
            val tvEmpty = TextView(ctx).apply {
                text = emptyText
                setTextColor(ContextCompat.getColor(ctx, R.color.text_muted))
                textSize = 11.5f
                setPadding(0, dpToPx(6), 0, dpToPx(4))
            }
            container.addView(tvEmpty)
            return
        }

        items.forEachIndexed { idx, log ->
            if (idx > 0) {
                container.addView(View(ctx).apply {
                    layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dpToPx(1))
                    setBackgroundColor(ContextCompat.getColor(ctx, R.color.divider))
                })
            }

            val isSelected = selectedMealLogIds.contains(log.id)
            val row = LinearLayout(ctx).apply {
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                )
                orientation = LinearLayout.VERTICAL
                if (isSelected) {
                    setBackgroundColor(ContextCompat.getColor(ctx, R.color.primary_light))
                } else {
                    val outValue = android.util.TypedValue()
                    ctx.theme.resolveAttribute(android.R.attr.selectableItemBackground, outValue, true)
                    setBackgroundResource(outValue.resourceId)
                }
                setPadding(dpToPx(4), dpToPx(7), dpToPx(4), dpToPx(7))
                isClickable = true
                isFocusable = true
                isLongClickable = true
            }

            val tvName = TextView(ctx).apply {
                text = log.foodName
                setTextColor(ContextCompat.getColor(ctx, if (isSelected) R.color.primary else R.color.text_dark))
                textSize = 12.5f
                maxLines = 1
                ellipsize = android.text.TextUtils.TruncateAt.END
                setTypeface(null, Typeface.BOLD)
            }

            val tvMacro = TextView(ctx).apply {
                text = "${log.calories} kcal • ${log.proteinGrams.toInt()}g P"
                setTextColor(ContextCompat.getColor(ctx, if (isSelected) R.color.primary else R.color.text_secondary))
                textSize = 11f
                maxLines = 1
                ellipsize = android.text.TextUtils.TruncateAt.END
                setPadding(0, dpToPx(1), 0, 0)
            }

            row.addView(tvName)
            row.addView(tvMacro)

            row.setOnClickListener {
                if (isMealSelectionMode) {
                    toggleMealLogSelection(log.id)
                }
            }

            row.setOnLongClickListener {
                if (!isMealSelectionMode) {
                    isMealSelectionMode = true
                }
                toggleMealLogSelection(log.id)
                true
            }

            container.addView(row)
        }
    }

    private fun toggleMealLogSelection(id: String) {
        if (selectedMealLogIds.contains(id)) {
            selectedMealLogIds.remove(id)
        } else {
            selectedMealLogIds.add(id)
        }
        if (selectedMealLogIds.isEmpty()) {
            isMealSelectionMode = false
        }
        updateMealDeleteBarUi()
        renderNutritionLogsFromApi(cachedNutritionLogs)
    }

    private fun updateMealDeleteBarUi() {
        val b = _binding ?: return
        if (isMealSelectionMode && selectedMealLogIds.isNotEmpty()) {
            b.layoutMealDeleteBar.visibility = View.VISIBLE
            b.tvMealDeleteCount.text = "Đã chọn ${selectedMealLogIds.size} món"
        } else {
            b.layoutMealDeleteBar.visibility = View.GONE
        }
    }

    private fun deleteSelectedMealLogs() {
        val ctx = context ?: return
        val ids = selectedMealLogIds.toList()
        if (ids.isEmpty()) return
        if (!session.isLoggedIn) {
            Toast.makeText(ctx, "Vui lòng đăng nhập để xóa món.", Toast.LENGTH_SHORT).show()
            return
        }

        binding.btnMealDeleteConfirm.isEnabled = false
        val api = ApiClient.getService(ctx)
        viewLifecycleOwner.lifecycleScope.launch {
            val allOk = withContext(Dispatchers.IO) {
                try {
                    ids.all { id -> api.deleteNutritionLog(id).isSuccessful }
                } catch (_: Exception) {
                    false
                }
            }
            if (!isAdded || _binding == null) return@launch
            binding.btnMealDeleteConfirm.isEnabled = true
            isMealSelectionMode = false
            selectedMealLogIds.clear()
            updateMealDeleteBarUi()
            if (allOk) {
                Toast.makeText(ctx, "Đã xóa ${ids.size} món ăn.", Toast.LENGTH_SHORT).show()
            } else {
                Toast.makeText(ctx, "Không thể xóa toàn bộ món đã chọn.", Toast.LENGTH_SHORT).show()
            }
            fetchMetricsAndNutritionFromBackend()
        }
    }

    private fun renderNutritionHistory(logs: List<NutritionLogDto>) {
        val b = _binding ?: return
        val ctx = context ?: return
        val container = b.llNutritionHistoryList
        container.removeAllViews()

        if (logs.isEmpty()) {
            container.addView(TextView(ctx).apply {
                text = "Chưa có lịch sử dinh dưỡng."
                setTextColor(ContextCompat.getColor(ctx, R.color.text_muted))
                textSize = 12.5f
                setPadding(dpToPx(16), dpToPx(12), dpToPx(16), dpToPx(12))
            })
            return
        }

        val grouped = logs.groupBy { (it.logDate ?: "Gần đây").take(10) }
            .entries
            .sortedByDescending { it.key }
            .take(14)

        grouped.forEachIndexed { idx, (date, dayLogs) ->
            if (idx > 0) {
                container.addView(View(ctx).apply {
                    layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dpToPx(1))
                    setBackgroundColor(ContextCompat.getColor(ctx, R.color.divider))
                })
            }
            val cal = dayLogs.sumOf { it.calories }
            val p = dayLogs.sumOf { it.proteinGrams }.roundToInt()
            val c = dayLogs.sumOf { it.carbsGrams }.roundToInt()
            val f = dayLogs.sumOf { it.fatGrams }.roundToInt()

            val row = LinearLayout(ctx).apply {
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                )
                orientation = LinearLayout.VERTICAL
                val outValue = android.util.TypedValue()
                ctx.theme.resolveAttribute(android.R.attr.selectableItemBackground, outValue, true)
                setBackgroundResource(outValue.resourceId)
                setPadding(dpToPx(16), dpToPx(12), dpToPx(16), dpToPx(12))
                isClickable = true
                isFocusable = true
            }
            row.addView(TextView(ctx).apply {
                text = date
                setTextColor(ContextCompat.getColor(ctx, R.color.text_dark))
                textSize = 13.5f
                maxLines = 1
                ellipsize = android.text.TextUtils.TruncateAt.END
                setTypeface(null, Typeface.BOLD)
            })
            row.addView(TextView(ctx).apply {
                text = "$cal kcal • Đạm: ${p}g • Carb: ${c}g • Béo: ${f}g (${dayLogs.size} món)"
                setTextColor(ContextCompat.getColor(ctx, R.color.text_secondary))
                textSize = 12f
                setPadding(0, dpToPx(2), 0, 0)
            })
            row.setOnClickListener {
                showDayNutritionDetailDialog(date, "$cal kcal", "${p}g", "${c}g", "${f}g")
            }
            container.addView(row)
        }
    }

    private fun showDayNutritionDetailDialog(date: String, cal: String, p: String, c: String, f: String) {
        val ctx = context ?: return
        FitTrackDialogHelper.showConfirmDialog(
            context = ctx,
            title = "Chi tiết ngày $date",
            message = "Tổng năng lượng: $cal\n• Đạm: $p\n• Tinh bột: $c\n• Chất béo: $f",
            positiveText = "Đóng",
            negativeText = "Xong"
        ) {}
    }

    private fun setupNutritionActions() {
        val openAddMeal: (String?) -> Unit = { mealType ->
            val intent = Intent(requireContext(), LogMealModalActivity::class.java).apply {
                if (!mealType.isNullOrBlank()) putExtra("MEAL_TYPE", mealType)
            }
            refreshLauncher.launch(intent)
        }

        binding.btnAddMeal.setOnClickListener { openAddMeal(null) }
        binding.btnAddBreakfast.setOnClickListener { openAddMeal("breakfast") }
        binding.btnAddLunch.setOnClickListener { openAddMeal("lunch") }
        binding.btnAddDinner.setOnClickListener { openAddMeal("dinner") }
        binding.btnAddSnack.setOnClickListener { openAddMeal("snack") }

        binding.btnMealDeleteCancel.setOnClickListener {
            isMealSelectionMode = false
            selectedMealLogIds.clear()
            updateMealDeleteBarUi()
            renderNutritionLogsFromApi(cachedNutritionLogs)
        }
        binding.btnMealDeleteConfirm.setOnClickListener {
            deleteSelectedMealLogs()
        }

        binding.btnComboDeleteCancel.setOnClickListener {
            isComboSelectionMode = false
            selectedComboIds.clear()
            updateComboDeleteBarUi()
            renderSavedCombos()
        }
        binding.btnComboDeleteConfirm.setOnClickListener {
            deleteSelectedCombos()
        }

        binding.btnCreateCombo.setOnClickListener {
            showCreateComboDialog()
        }

        binding.btnViewHistoryDetail.setOnClickListener {
            val ctx = context ?: return@setOnClickListener
            if (cachedNutritionLogs.isEmpty()) {
                Toast.makeText(ctx, "Chưa có nhật ký bữa ăn để hiển thị.", Toast.LENGTH_SHORT).show()
            } else {
                val totalCal = cachedNutritionLogs.sumOf { it.calories }
                FitTrackDialogHelper.showConfirmDialog(
                    context = ctx,
                    title = "Tổng hợp nhật ký",
                    message = "Tổng cộng ${cachedNutritionLogs.size} bữa đã ghi nhận ($totalCal kcal).",
                    positiveText = "Đóng",
                    negativeText = "Xong"
                ) {}
            }
        }
    }

    private fun showCreateComboDialog() {
        val ctx = context ?: return
        val view = LayoutInflater.from(ctx).inflate(R.layout.dialog_create_combo, null, false)
        val etName = view.findViewById<EditText>(R.id.et_new_combo_name)
        val tabDataset = view.findViewById<TextView>(R.id.tab_combo_dataset)
        val tabManual = view.findViewById<TextView>(R.id.tab_combo_manual)
        val layoutDataset = view.findViewById<LinearLayout>(R.id.layout_dataset_picker)
        val layoutManual = view.findViewById<LinearLayout>(R.id.layout_manual_input)

        val etSearch = view.findViewById<EditText>(R.id.et_combo_food_search)
        val chipAll = view.findViewById<TextView>(R.id.chip_combo_type_all)
        val chipDish = view.findViewById<TextView>(R.id.chip_combo_type_dish)
        val chipRaw = view.findViewById<TextView>(R.id.chip_combo_type_raw)
        val llFoodResults = view.findViewById<LinearLayout>(R.id.ll_combo_food_results)

        val tvMultVal = view.findViewById<TextView>(R.id.tv_combo_multiplier_val)
        val sliderMult = view.findViewById<Slider>(R.id.slider_combo_multiplier)
        val llMacroTable = view.findViewById<LinearLayout>(R.id.ll_combo_macro_table)
        val tvSummary = view.findViewById<TextView>(R.id.tv_combo_calculated_summary)

        val etManualItems = view.findViewById<EditText>(R.id.et_new_combo_items)
        val etManualCal = view.findViewById<EditText>(R.id.et_new_combo_cal)
        val etManualP = view.findViewById<EditText>(R.id.et_new_combo_protein)
        val etManualC = view.findViewById<EditText>(R.id.et_new_combo_carb)
        val etManualF = view.findViewById<EditText>(R.id.et_new_combo_fat)

        val btnCancel = view.findViewById<MaterialButton>(R.id.btn_create_combo_cancel)
        val btnSave = view.findViewById<MaterialButton>(R.id.btn_create_combo_save)

        var isDatasetMode = true
        var activeItemType: String? = null
        var multiplier = 1.0
        val selectedFoods = LinkedHashMap<String, FoodItemDto>()
        val itemMultipliers = LinkedHashMap<String, Double>()
        var searchJob: Job? = null

        fun effectiveMult(foodId: String): Double =
            ((itemMultipliers[foodId] ?: 1.0) * multiplier).coerceIn(0.5, 4.0)

        fun updateMacroPreview() {
            llMacroTable.removeAllViews()
            if (isDatasetMode) {
                val multText = String.format(Locale.US, "%.1fx", multiplier)
                tvMultVal.text = multText

                val header = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL }
                listOf("Món/Nguyên liệu" to 2.2f, "Kcal" to 0.9f, "P" to 0.65f, "C" to 0.65f, "F" to 0.65f).forEach { (hTitle, w) ->
                    header.addView(TextView(ctx).apply {
                        layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, w)
                        text = hTitle
                        textSize = 10.5f
                        setTypeface(null, Typeface.BOLD)
                        setTextColor(ContextCompat.getColor(ctx, R.color.text_slate))
                    })
                }
                llMacroTable.addView(header)

                if (selectedFoods.isEmpty()) {
                    llMacroTable.addView(TextView(ctx).apply {
                        text = "Chưa chọn món ăn hoặc nguyên liệu nào."
                        textSize = 11f
                        setTextColor(ContextCompat.getColor(ctx, R.color.text_muted))
                        setPadding(0, dpToPx(4), 0, 0)
                    })
                    tvSummary.text = "Tổng: 0 kcal • 0g Đạm • 0g Carb • 0g Béo"
                    return
                }

                var totCal = 0
                var totP = 0.0
                var totC = 0.0
                var totF = 0.0

                selectedFoods.values.forEach { food ->
                    val ratio = effectiveMult(food.id)
                    val scaled = NutritionCalculator.scaleMacros(food.calories, food.protein, food.carbs, food.fat, ratio)
                    totCal += scaled.calories
                    totP += scaled.proteinGrams
                    totC += scaled.carbsGrams
                    totF += scaled.fatGrams

                    val row = LinearLayout(ctx).apply {
                        orientation = LinearLayout.HORIZONTAL
                        setPadding(0, dpToPx(4), 0, 0)
                    }
                    val calCell = TextView(ctx)
                    val pCell = TextView(ctx)
                    val cCell = TextView(ctx)
                    val fCell = TextView(ctx)
                    listOf(
                        TextView(ctx).apply { text = food.name } to 2.2f,
                        calCell.apply { text = "${scaled.calories}" } to 0.9f,
                        pCell.apply { text = "${scaled.proteinGrams.roundToInt()}" } to 0.65f,
                        cCell.apply { text = "${scaled.carbsGrams.roundToInt()}" } to 0.65f,
                        fCell.apply { text = "${scaled.fatGrams.roundToInt()}" } to 0.65f
                    ).forEach { (tv, w) ->
                        tv.layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, w)
                        tv.textSize = 11f
                        tv.maxLines = 1
                        tv.setTextColor(ContextCompat.getColor(ctx, R.color.text_dark))
                        row.addView(tv)
                    }
                    llMacroTable.addView(row)

                    val sliderRow = LinearLayout(ctx).apply {
                        orientation = LinearLayout.HORIZONTAL
                        gravity = Gravity.CENTER_VERTICAL
                        setPadding(0, dpToPx(2), 0, dpToPx(4))
                    }
                    val tvItemRatio = TextView(ctx).apply {
                        val r = itemMultipliers[food.id] ?: 1.0
                        text = String.format(Locale.US, "%.1fx", r)
                        textSize = 11f
                        setTypeface(null, Typeface.BOLD)
                        setTextColor(ContextCompat.getColor(ctx, R.color.primary))
                        layoutParams = LinearLayout.LayoutParams(dpToPx(38), LinearLayout.LayoutParams.WRAP_CONTENT)
                    }
                    val sb = SeekBar(ctx).apply {
                        max = 15 // 0.5x (0) .. 2.0x (15)
                        progress = (((itemMultipliers[food.id] ?: 1.0) * 10.0).roundToInt() - 5).coerceIn(0, 15)
                        progressTintList = ContextCompat.getColorStateList(ctx, R.color.primary)
                        thumbTintList = ContextCompat.getColorStateList(ctx, R.color.primary)
                        layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                        setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                            override fun onProgressChanged(seekBar: SeekBar?, pVal: Int, fromUser: Boolean) {
                                val nextRatio = (pVal + 5) / 10.0
                                itemMultipliers[food.id] = nextRatio
                                tvItemRatio.text = String.format(Locale.US, "%.1fx", nextRatio)
                                val eff = effectiveMult(food.id)
                                val sc = NutritionCalculator.scaleMacros(food.calories, food.protein, food.carbs, food.fat, eff)
                                calCell.text = "${sc.calories}"
                                pCell.text = "${sc.proteinGrams.roundToInt()}"
                                cCell.text = "${sc.carbsGrams.roundToInt()}"
                                fCell.text = "${sc.fatGrams.roundToInt()}"

                                var sCal = 0; var sP = 0.0; var sC = 0.0; var sF = 0.0
                                selectedFoods.values.forEach { fd ->
                                    val sd = NutritionCalculator.scaleMacros(fd.calories, fd.protein, fd.carbs, fd.fat, effectiveMult(fd.id))
                                    sCal += sd.calories; sP += sd.proteinGrams; sC += sd.carbsGrams; sF += sd.fatGrams
                                }
                                tvSummary.text = String.format(
                                    Locale.US,
                                    "Tổng (%s): %d kcal • %.0fg Đạm • %.0fg Carb • %.0fg Béo",
                                    multText, sCal, sP, sC, sF
                                )
                            }
                            override fun onStartTrackingTouch(seekBar: SeekBar?) {}
                            override fun onStopTrackingTouch(seekBar: SeekBar?) {}
                        })
                    }
                    sliderRow.addView(tvItemRatio)
                    sliderRow.addView(sb)
                    llMacroTable.addView(sliderRow)
                }

                tvSummary.text = String.format(
                    Locale.US,
                    "Tổng (%s): %d kcal • %.0fg Đạm • %.0fg Carb • %.0fg Béo",
                    multText, totCal, totP, totC, totF
                )
            } else {
                llMacroTable.visibility = View.GONE
                val cal = etManualCal.text.toString().toIntOrNull() ?: 0
                val p = etManualP.text.toString().toDoubleOrNull()?.roundToInt() ?: 0
                val c = etManualC.text.toString().toDoubleOrNull()?.roundToInt() ?: 0
                val f = etManualF.text.toString().toDoubleOrNull()?.roundToInt() ?: 0
                tvSummary.text = "Tổng (Tự nhập): $cal kcal • ${p}g Đạm • ${c}g Carb • ${f}g Béo"
            }
        }

        var pickerPage = 1
        var pickerLastPage = 1
        val pickerFoods = mutableListOf<FoodItemDto>()
        lateinit var runFoodSearch: (String, Boolean) -> Unit

        fun renderPickerFoods(foods: List<FoodItemDto>) {
            llFoodResults.removeAllViews()
            if (foods.isEmpty()) {
                llFoodResults.addView(TextView(ctx).apply {
                    text = "Không tìm thấy món ăn hoặc nguyên liệu phù hợp."
                    textSize = 11.5f
                    setTextColor(ContextCompat.getColor(ctx, R.color.text_muted))
                    setPadding(dpToPx(8), dpToPx(12), dpToPx(8), dpToPx(12))
                })
                return
            }

            foods.forEach { food ->
                val row = LinearLayout(ctx).apply {
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT
                    ).apply { bottomMargin = dpToPx(4) }
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    setPadding(dpToPx(8), dpToPx(7), dpToPx(8), dpToPx(7))
                    isClickable = true
                    isFocusable = true
                }
                val dot = ImageView(ctx).apply {
                    layoutParams = LinearLayout.LayoutParams(dpToPx(22), dpToPx(22)).apply {
                        marginEnd = dpToPx(8)
                    }
                    setPadding(dpToPx(4), dpToPx(4), dpToPx(4), dpToPx(4))
                }
                val label = TextView(ctx).apply {
                    layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                    text = "${food.name} (${food.calories} kcal • ${food.protein.roundToInt()}g P)"
                    textSize = 11.5f
                }

                fun bindRowState(checked: Boolean) {
                    row.background = ContextCompat.getDrawable(
                        ctx,
                        if (checked) R.drawable.bg_card_selected_orange else android.R.color.transparent
                    )
                    label.setTextColor(
                        ContextCompat.getColor(ctx, if (checked) R.color.on_primary else R.color.text_dark)
                    )
                    if (checked) {
                        dot.background = ContextCompat.getDrawable(ctx, R.drawable.bg_modal_circle_white_outline)
                        dot.setImageResource(R.drawable.ic_check_solid)
                        dot.setColorFilter(ContextCompat.getColor(ctx, R.color.on_primary))
                    } else {
                        dot.background = ContextCompat.getDrawable(ctx, R.drawable.bg_modal_circle_primary)
                        dot.setImageDrawable(null)
                    }
                }

                bindRowState(selectedFoods.containsKey(food.id))
                row.setOnClickListener {
                    val next = !selectedFoods.containsKey(food.id)
                    if (next) {
                        selectedFoods[food.id] = food
                        itemMultipliers.putIfAbsent(food.id, 1.0)
                    } else {
                        selectedFoods.remove(food.id)
                        itemMultipliers.remove(food.id)
                    }
                    bindRowState(next)
                    updateMacroPreview()
                }
                row.addView(dot)
                row.addView(label)
                llFoodResults.addView(row)
            }

            if (pickerPage < pickerLastPage) {
                llFoodResults.addView(TextView(ctx).apply {
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT
                    ).apply { topMargin = dpToPx(4) }
                    gravity = Gravity.CENTER
                    setPadding(dpToPx(8), dpToPx(10), dpToPx(8), dpToPx(10))
                    text = "Tải thêm món (${foods.size} đang hiển thị)..."
                    textSize = 12f
                    typeface = Typeface.DEFAULT_BOLD
                    setTextColor(ContextCompat.getColor(ctx, R.color.primary))
                    isClickable = true
                    isFocusable = true
                    setOnClickListener {
                        runFoodSearch(etSearch.text?.toString().orEmpty(), false)
                    }
                })
            }
        }

        runFoodSearch = { q, reset ->
            searchJob?.cancel()
            searchJob = viewLifecycleOwner.lifecycleScope.launch {
                val targetPage = if (reset) 1 else (pickerPage + 1)
                val res = foodRepository.searchFoodsWithMeta(q, category = "ALL", limit = 40, itemType = activeItemType, page = targetPage)
                pickerPage = res.currentPage
                pickerLastPage = res.lastPage
                if (reset) {
                    pickerFoods.clear()
                    pickerFoods.addAll(res.items)
                } else {
                    val existing = pickerFoods.map { it.id }.toSet()
                    pickerFoods.addAll(res.items.filter { it.id !in existing })
                }
                if (isAdded) renderPickerFoods(pickerFoods)
            }
        }

        val typeChips = listOf(chipAll to null, chipDish to "DISH", chipRaw to "RAW")
        typeChips.forEach { (chip, typeVal) ->
            chip.setOnClickListener {
                activeItemType = typeVal
                typeChips.forEach { (v, _) ->
                    val active = v == chip
                    v.background = ContextCompat.getDrawable(
                        ctx,
                        if (active) R.drawable.bg_subtab_pill_active else R.drawable.bg_subtab_pill_inactive
                    )
                    v.setTextColor(ContextCompat.getColor(ctx, if (active) R.color.on_primary else R.color.text_dark))
                }
                runFoodSearch(etSearch.text?.toString().orEmpty(), true)
            }
        }

        var debounceJob: Job? = null
        etSearch.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(s: Editable?) {
                debounceJob?.cancel()
                debounceJob = viewLifecycleOwner.lifecycleScope.launch {
                    delay(200)
                    runFoodSearch(s?.toString().orEmpty(), true)
                }
            }
        })

        sliderMult.addOnChangeListener { _, value, _ ->
            multiplier = (value.roundToInt() / 10.0)
            updateMacroPreview()
        }

        tabDataset.setOnClickListener {
            isDatasetMode = true
            tabDataset.background = ContextCompat.getDrawable(ctx, R.drawable.bg_subtab_pill_active)
            tabDataset.setTextColor(ContextCompat.getColor(ctx, R.color.on_primary))
            tabManual.setBackgroundColor(Color.TRANSPARENT)
            tabManual.setTextColor(ContextCompat.getColor(ctx, R.color.text_dark))
            layoutDataset.visibility = View.VISIBLE
            layoutManual.visibility = View.GONE
            llMacroTable.visibility = View.VISIBLE
            updateMacroPreview()
        }

        tabManual.setOnClickListener {
            isDatasetMode = false
            tabManual.background = ContextCompat.getDrawable(ctx, R.drawable.bg_subtab_pill_active)
            tabManual.setTextColor(ContextCompat.getColor(ctx, R.color.on_primary))
            tabDataset.setBackgroundColor(Color.TRANSPARENT)
            tabDataset.setTextColor(ContextCompat.getColor(ctx, R.color.text_dark))
            layoutDataset.visibility = View.GONE
            layoutManual.visibility = View.VISIBLE
            updateMacroPreview()
        }

        val manualWatcher = object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(s: Editable?) {
                if (!isDatasetMode) updateMacroPreview()
            }
        }
        etManualCal.addTextChangedListener(manualWatcher)
        etManualP.addTextChangedListener(manualWatcher)
        etManualC.addTextChangedListener(manualWatcher)
        etManualF.addTextChangedListener(manualWatcher)

        val dialog = AlertDialog.Builder(ctx)
            .setView(view)
            .create()
        dialog.window?.setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))

        btnCancel.setOnClickListener { dialog.dismiss() }
        btnSave.setOnClickListener {
            val comboName = etName.text.toString().trim()
            if (comboName.isEmpty()) {
                Toast.makeText(ctx, "Vui lòng nhập tên combo món ăn!", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }

            val finalCal: Int
            val finalP: Double
            val finalC: Double
            val finalF: Double
            val finalItemsText: String

            if (isDatasetMode) {
                if (selectedFoods.isEmpty()) {
                    Toast.makeText(ctx, "Vui lòng chọn ít nhất 1 món ăn hoặc nguyên liệu!", Toast.LENGTH_SHORT).show()
                    return@setOnClickListener
                }
                var sumCal = 0
                var sumP = 0.0
                var sumC = 0.0
                var sumF = 0.0
                val names = mutableListOf<String>()
                selectedFoods.values.forEach { food ->
                    val ratio = effectiveMult(food.id)
                    val scaled = NutritionCalculator.scaleMacros(food.calories, food.protein, food.carbs, food.fat, ratio)
                    sumCal += scaled.calories
                    sumP += scaled.proteinGrams
                    sumC += scaled.carbsGrams
                    sumF += scaled.fatGrams
                    val multTag = String.format(Locale.US, "%.1fx", ratio)
                    names.add("• $multTag ${food.name}")
                }
                finalCal = sumCal
                finalP = sumP
                finalC = sumC
                finalF = sumF
                finalItemsText = names.joinToString("\n")
            } else {
                val itemsText = etManualItems.text.toString().trim()
                val calVal = etManualCal.text.toString().toIntOrNull()
                if (itemsText.isEmpty() || calVal == null || calVal <= 0) {
                    Toast.makeText(ctx, "Vui lòng nhập thành phần và mức Kcal hợp lệ!", Toast.LENGTH_SHORT).show()
                    return@setOnClickListener
                }
                finalCal = calVal
                finalP = etManualP.text.toString().toDoubleOrNull() ?: 0.0
                finalC = etManualC.text.toString().toDoubleOrNull() ?: 0.0
                finalF = etManualF.text.toString().toDoubleOrNull() ?: 0.0
                finalItemsText = itemsText
            }

            val savedCombos = session.getSavedCombos()
            savedCombos.add(
                SavedComboLocal(
                    id = "combo-${System.currentTimeMillis()}",
                    name = comboName,
                    calories = finalCal,
                    protein = finalP.roundToInt(),
                    carbs = finalC.roundToInt(),
                    fat = finalF.roundToInt(),
                    itemsText = finalItemsText
                )
            )
            session.saveSavedCombos(savedCombos)
            renderSavedCombos()
            dialog.dismiss()
            Toast.makeText(ctx, "Đã lưu mẫu combo \"$comboName\"!", Toast.LENGTH_SHORT).show()
        }

        updateMacroPreview()
        runFoodSearch("", true)
        dialog.show()
    }

    private fun updateComboDeleteBarUi() {
        val b = _binding ?: return
        if (isComboSelectionMode && selectedComboIds.isNotEmpty()) {
            b.layoutComboDeleteBar.visibility = View.VISIBLE
            b.tvComboDeleteCount.text = "Đã chọn ${selectedComboIds.size} combo"
        } else {
            b.layoutComboDeleteBar.visibility = View.GONE
        }
    }

    private fun deleteSelectedCombos() {
        val ctx = context ?: return
        val ids = selectedComboIds.toSet()
        if (ids.isEmpty()) return
        FitTrackDialogHelper.showConfirmDialog(
            context = ctx,
            title = "Xóa ${ids.size} combo món ăn?",
            message = "Các combo đã chọn sẽ bị xóa khỏi thư mục món ăn.",
            positiveText = "Xóa",
            negativeText = "Hủy",
            isDestructive = true
        ) {
            val remaining = session.getSavedCombos().filter { it.id !in ids }
            session.saveSavedCombos(remaining)
            isComboSelectionMode = false
            selectedComboIds.clear()
            updateComboDeleteBarUi()
            renderSavedCombos()
            Toast.makeText(ctx, "Đã xóa ${ids.size} combo món ăn", Toast.LENGTH_SHORT).show()
        }
    }

    private fun renderSavedCombos() {
        val b = _binding ?: return
        val ctx = context ?: return
        val container = b.llSavedCombosContainer
        container.removeAllViews()
        val combos = session.getSavedCombos()

        if (combos.isEmpty()) {
            isComboSelectionMode = false
            selectedComboIds.clear()
            updateComboDeleteBarUi()
            b.tvCombosEmpty.visibility = View.VISIBLE
            return
        }
        b.tvCombosEmpty.visibility = View.GONE

        combos.forEachIndexed { idx, combo ->
            if (idx > 0) {
                container.addView(View(ctx).apply {
                    layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dpToPx(1))
                    setBackgroundColor(ContextCompat.getColor(ctx, R.color.divider))
                })
            }
            val isSelected = selectedComboIds.contains(combo.id)
            val card = LinearLayout(ctx).apply {
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                )
                if (isSelected) {
                    setBackgroundColor(ContextCompat.getColor(ctx, R.color.primary_light))
                } else {
                    val outValue = android.util.TypedValue()
                    ctx.theme.resolveAttribute(android.R.attr.selectableItemBackground, outValue, true)
                    setBackgroundResource(outValue.resourceId)
                }
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(dpToPx(16), dpToPx(12), dpToPx(16), dpToPx(12))
                isClickable = true
                isFocusable = true
                isLongClickable = true
            }

            val textContainer = LinearLayout(ctx).apply {
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                orientation = LinearLayout.VERTICAL
            }

            textContainer.addView(TextView(ctx).apply {
                text = "${combo.name} (${combo.calories} kcal • ${combo.protein}g P)"
                setTextColor(ContextCompat.getColor(ctx, if (isSelected) R.color.primary else R.color.text_dark))
                textSize = 13.5f
                maxLines = 1
                ellipsize = android.text.TextUtils.TruncateAt.END
                setTypeface(null, Typeface.BOLD)
            })
            textContainer.addView(TextView(ctx).apply {
                text = combo.itemsText
                setTextColor(ContextCompat.getColor(ctx, if (isSelected) R.color.primary else R.color.text_secondary))
                textSize = 12f
                maxLines = 2
                ellipsize = android.text.TextUtils.TruncateAt.END
                setPadding(0, dpToPx(2), 0, 0)
            })

            card.addView(textContainer)
            card.setOnClickListener {
                if (isComboSelectionMode) {
                    if (selectedComboIds.contains(combo.id)) {
                        selectedComboIds.remove(combo.id)
                    } else {
                        selectedComboIds.add(combo.id)
                    }
                    if (selectedComboIds.isEmpty()) {
                        isComboSelectionMode = false
                    }
                    updateComboDeleteBarUi()
                    renderSavedCombos()
                } else {
                    showComboDetailDialog(combo)
                }
            }
            card.setOnLongClickListener {
                isComboSelectionMode = true
                selectedComboIds.add(combo.id)
                updateComboDeleteBarUi()
                renderSavedCombos()
                true
            }
            container.addView(card)
        }
    }

    private fun showComboDetailDialog(combo: SavedComboLocal) {
        val ctx = context ?: return
        val view = LayoutInflater.from(ctx).inflate(R.layout.dialog_combo_detail, null, false)
        val tvName = view.findViewById<TextView>(R.id.tv_dialog_combo_name)
        val tvItems = view.findViewById<TextView>(R.id.tv_dialog_combo_items)
        val tvMacros = view.findViewById<TextView>(R.id.tv_dialog_macros)
        val chipBreakfast = view.findViewById<TextView>(R.id.chip_combo_breakfast)
        val chipLunch = view.findViewById<TextView>(R.id.chip_combo_lunch)
        val chipDinner = view.findViewById<TextView>(R.id.chip_combo_dinner)
        val chipSnack = view.findViewById<TextView>(R.id.chip_combo_snack)
        val btnClose = view.findViewById<MaterialButton>(R.id.btn_dialog_close)
        val btnAdd = view.findViewById<MaterialButton>(R.id.btn_dialog_add_meal)

        tvName.text = combo.name
        tvItems.text = combo.itemsText
        tvMacros.text = "${combo.calories} kcal • ${combo.protein}g Đạm • ${combo.carbs}g Carb • ${combo.fat}g Béo"

        var selectedMealType = "lunch"
        val chips = listOf(
            chipBreakfast to "breakfast",
            chipLunch to "lunch",
            chipDinner to "dinner",
            chipSnack to "snack"
        )
        chips.forEach { (chip, mealType) ->
            chip.setOnClickListener {
                selectedMealType = mealType
                chips.forEach { (c, _) ->
                    val active = c == chip
                    c.background = ContextCompat.getDrawable(
                        ctx,
                        if (active) R.drawable.bg_subtab_pill_active else R.drawable.bg_subtab_pill_inactive
                    )
                    c.setTextColor(
                        ContextCompat.getColor(
                            ctx,
                            if (active) R.color.on_primary else R.color.subtab_pill_inactive_text
                        )
                    )
                }
            }
        }

        val dialog = AlertDialog.Builder(ctx)
            .setView(view)
            .create()
        dialog.window?.setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))

        btnClose.setOnClickListener { dialog.dismiss() }
        btnAdd.setOnClickListener {
            if (!session.isLoggedIn) {
                Toast.makeText(ctx, "Vui lòng đăng nhập để ghi nhận combo vào nhật ký.", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }

            btnAdd.isEnabled = false
            val todayStr = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
            viewLifecycleOwner.lifecycleScope.launch {
                val (ok, errorMsg) = withContext(Dispatchers.IO) {
                    try {
                        val res = ApiClient.getService(ctx).createNutritionLog(
                            idempotencyKey = UUID.randomUUID().toString(),
                            request = CreateNutritionLogRequest(
                                logDate = todayStr,
                                mealType = selectedMealType,
                                foodName = combo.name.take(150),
                                calories = combo.calories.coerceIn(0, 10000),
                                proteinGrams = combo.protein.toDouble().coerceIn(0.0, 1000.0),
                                carbsGrams = combo.carbs.toDouble().coerceIn(0.0, 1000.0),
                                fatGrams = combo.fat.toDouble().coerceIn(0.0, 1000.0)
                            )
                        )
                        if (res.isSuccessful) {
                            true to null
                        } else {
                            false to ApiErrorParser.extractMessage(
                                res,
                                "Lỗi máy chủ (${res.code()}): không thể ghi nhận combo."
                            )
                        }
                    } catch (e: Exception) {
                        false to "Lỗi kết nối máy chủ: ${e.localizedMessage ?: "vui lòng thử lại"}"
                    }
                }
                if (!isAdded || _binding == null) return@launch
                btnAdd.isEnabled = true
                if (ok) {
                    dialog.dismiss()
                    Snackbar.make(binding.root, "Đã ghi nhận ${combo.name} vào nhật ký!", Snackbar.LENGTH_SHORT).show()
                    fetchMetricsAndNutritionFromBackend()
                } else {
                    Toast.makeText(ctx, errorMsg ?: "Lỗi máy chủ: không thể ghi nhận combo.", Toast.LENGTH_LONG).show()
                }
            }
        }

        dialog.show()
    }

    private fun setupSubTabs() {
        binding.btnToNutrition.setOnClickListener {
            switchToTab(isNutrition = true)
        }
        binding.tabBodyMetrics.setOnClickListener {
            switchToTab(isNutrition = false)
        }
    }

    private fun switchToTab(isNutrition: Boolean) {
        val b = _binding ?: return
        val ctx = context ?: return
        isNutritionActive = isNutrition
        b.btnLogMetrics.visibility = if (isNutrition) View.GONE else View.VISIBLE
        if (isNutrition) {
            b.scrollNutrition.visibility = View.VISIBLE
            b.scrollBodyMetrics.visibility = View.GONE
            b.btnToNutrition.background = ContextCompat.getDrawable(ctx, R.drawable.bg_subtab_underline_active)
            b.btnToNutrition.setTextColor(ContextCompat.getColor(ctx, R.color.primary))
            b.btnToNutrition.setTypeface(null, Typeface.BOLD)
            b.tabBodyMetrics.background = ContextCompat.getDrawable(ctx, R.drawable.bg_subtab_underline_inactive)
            b.tabBodyMetrics.setTextColor(ContextCompat.getColor(ctx, R.color.text_secondary))
            b.tabBodyMetrics.setTypeface(null, Typeface.NORMAL)
        } else {
            b.scrollNutrition.visibility = View.GONE
            b.scrollBodyMetrics.visibility = View.VISIBLE
            b.tabBodyMetrics.background = ContextCompat.getDrawable(ctx, R.drawable.bg_subtab_underline_active)
            b.tabBodyMetrics.setTextColor(ContextCompat.getColor(ctx, R.color.primary))
            b.tabBodyMetrics.setTypeface(null, Typeface.BOLD)
            b.btnToNutrition.background = ContextCompat.getDrawable(ctx, R.drawable.bg_subtab_underline_inactive)
            b.btnToNutrition.setTextColor(ContextCompat.getColor(ctx, R.color.text_secondary))
            b.btnToNutrition.setTypeface(null, Typeface.NORMAL)
        }
    }

    private fun setupRefresh() {
        binding.swipeRefreshMetrics.setColorSchemeResources(R.color.primary)
        binding.swipeRefreshMetrics.setOnRefreshListener {
            fetchMetricsAndNutritionFromBackend()
        }
    }

    private fun dpToPx(dp: Int): Int = (dp * resources.displayMetrics.density).toInt()
}
