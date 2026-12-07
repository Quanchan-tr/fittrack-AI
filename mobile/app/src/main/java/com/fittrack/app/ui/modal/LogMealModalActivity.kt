package com.fittrack.app.ui.modal

import android.os.Bundle
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.fittrack.app.R
import com.fittrack.app.data.api.ApiClient
import com.fittrack.app.data.models.CreateNutritionLogRequest
import com.fittrack.app.data.models.FoodItemDto
import com.fittrack.app.data.repository.FoodRepository
import com.fittrack.app.data.session.SessionManager
import com.fittrack.app.databinding.ActivityModalLogMealBinding
import com.fittrack.app.databinding.ItemModalFoodRowBinding
import com.fittrack.app.ui.BaseActivity
import com.fittrack.app.util.ApiErrorParser
import com.google.android.material.button.MaterialButton
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.UUID
import kotlin.math.roundToInt

class LogMealModalActivity : BaseActivity() {

    private data class StagedMeal(
        val foodId: String,
        val idempotencyKey: String,
        val request: CreateNutritionLogRequest,
        var synced: Boolean = false
    )

    private lateinit var binding: ActivityModalLogMealBinding
    private lateinit var foodRepository: FoodRepository
    private lateinit var foodAdapter: FoodResultsAdapter

    private val stagedMeals = mutableListOf<StagedMeal>()
    private val selectedFoodIds = mutableSetOf<String>()
    private var lastOfflineWarningShown = false

    private var currentCategory = "ALL"
    private var currentItemType: String? = null // null (ALL), "DISH", "RAW"
    private var currentMealType = "lunch" // breakfast, lunch, dinner, snack
    private var currentQuery = ""
    private var searchJob: Job? = null

    private val loadedFoods = mutableListOf<FoodItemDto>()
    private var currentPage = 1
    private var lastPage = 1
    private var totalMatches = 0
    private var isLoadingPage = false
    private var searchGeneration = 0

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityModalLogMealBinding.inflate(layoutInflater)
        setContentView(binding.root)
        com.fittrack.app.util.WindowInsetsHelper.applyBottomSheetInsets(
            this,
            binding.rootContainer,
            binding.cardModal
        )

        foodRepository = FoodRepository.getInstance(this)

        initDefaultMealType()
        setupFoodRecycler()
        setupListeners()
        setupMealTypeChips()
        setupItemTypeTabs()
        setupCategoryChips()
        setupSearchInput()
        updateConfirmButtonText()

        loadFoodResults("", currentCategory, reset = true)
    }

    private fun updateConfirmButtonText() {
        val count = stagedMeals.size
        binding.btnConfirmAddMeal.text = if (count > 0) {
            "Lưu ($count) món vào thực đơn"
        } else {
            getString(R.string.modal_meal_btn_confirm)
        }
    }

    private fun roundMacro(value: Double): Double {
        return (((value * 10.0).roundToInt()) / 10.0).coerceIn(0.0, 1000.0)
    }

    private fun setupFoodRecycler() {
        val lm = LinearLayoutManager(this)
        foodAdapter = FoodResultsAdapter { food, isRaw ->
            if (selectedFoodIds.contains(food.id)) {
                val existing = stagedMeals.find { it.foodId == food.id }
                if (existing != null && !existing.synced) {
                    stagedMeals.removeAll { it.foodId == food.id }
                    selectedFoodIds.remove(food.id)
                    foodAdapter.notifyDataSetChanged()
                    updateConfirmButtonText()
                    Toast.makeText(this, "Đã bỏ chọn ${food.name}", Toast.LENGTH_SHORT).show()
                }
                return@FoodResultsAdapter
            }
            showPortionDialog(food, isRaw) { multiplier, portionDesc ->
                selectedFoodIds.add(food.id)
                val todayDate = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
                val cal = (food.calories * multiplier).toInt().coerceIn(0, 10000)
                val p = roundMacro(food.protein * multiplier)
                val c = roundMacro(food.carbs * multiplier)
                val f = roundMacro(food.fat * multiplier)
                val safeFoodName = "${food.name} ($portionDesc)".take(150)

                stagedMeals.add(
                    StagedMeal(
                        foodId = food.id,
                        idempotencyKey = UUID.randomUUID().toString(),
                        request = CreateNutritionLogRequest(
                            logDate = todayDate,
                            mealType = currentMealType,
                            foodName = safeFoodName,
                            calories = cal,
                            proteinGrams = p,
                            carbsGrams = c,
                            fatGrams = f
                        )
                    )
                )

                foodAdapter.notifyDataSetChanged()
                updateConfirmButtonText()
                Toast.makeText(
                    this,
                    "Đã chọn $portionDesc ${food.name} • Bấm 'Lưu (${stagedMeals.size}) món vào thực đơn' để lưu",
                    Toast.LENGTH_SHORT
                ).show()
            }
        }
        binding.rvFoodResults.layoutManager = lm
        binding.rvFoodResults.adapter = foodAdapter
        binding.rvFoodResults.addOnScrollListener(object : RecyclerView.OnScrollListener() {
            override fun onScrolled(recyclerView: RecyclerView, dx: Int, dy: Int) {
                if (dy <= 0) return
                val totalItemCount = lm.itemCount
                val lastVisible = lm.findLastVisibleItemPosition()
                if (!isLoadingPage && currentPage < lastPage && lastVisible >= totalItemCount - 8) {
                    loadFoodResults(currentQuery, currentCategory, reset = false)
                }
            }
        })
    }

    private fun initDefaultMealType() {
        val requested = intent.getStringExtra("MEAL_TYPE")?.lowercase(Locale.ROOT)
        if (requested in listOf("breakfast", "lunch", "dinner", "snack")) {
            currentMealType = requested!!
            updateMealTypeChipStyles()
            return
        }
        val hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
        currentMealType = when (hour) {
            in 5..10 -> "breakfast"
            in 11..14 -> "lunch"
            in 15..17 -> "snack"
            in 18..21 -> "dinner"
            else -> "snack"
        }
        updateMealTypeChipStyles()
    }

    private fun setupMealTypeChips() {
        binding.chipMealBreakfast.setOnClickListener {
            currentMealType = "breakfast"
            updateMealTypeChipStyles()
        }
        binding.chipMealLunch.setOnClickListener {
            currentMealType = "lunch"
            updateMealTypeChipStyles()
        }
        binding.chipMealDinner.setOnClickListener {
            currentMealType = "dinner"
            updateMealTypeChipStyles()
        }
        binding.chipMealSnack.setOnClickListener {
            currentMealType = "snack"
            updateMealTypeChipStyles()
        }
    }

    private fun updateMealTypeChipStyles() {
        val chips = listOf(
            binding.chipMealBreakfast to "breakfast",
            binding.chipMealLunch to "lunch",
            binding.chipMealDinner to "dinner",
            binding.chipMealSnack to "snack"
        )

        chips.forEach { (view, type) ->
            if (type == currentMealType) {
                view.background = ContextCompat.getDrawable(this, R.drawable.bg_subtab_pill_active)
                view.setTextColor(ContextCompat.getColor(this, R.color.white))
            } else {
                view.background = ContextCompat.getDrawable(this, R.drawable.bg_modal_food_item)
                view.setTextColor(ContextCompat.getColor(this, R.color.text_dark))
            }
        }
    }

    private fun setupItemTypeTabs() {
        val tabs = listOf(
            binding.tabFoodTypeAll to null,
            binding.tabFoodTypeDish to "DISH",
            binding.tabFoodTypeRaw to "RAW"
        )

        fun updateTypeTabStyles(activeTab: TextView) {
            tabs.forEach { (tab, _) ->
                if (tab == activeTab) {
                    tab.background = ContextCompat.getDrawable(this, R.drawable.bg_subtab_pill_active)
                    tab.setTextColor(ContextCompat.getColor(this, R.color.white))
                } else {
                    tab.background = null
                    tab.setTextColor(ContextCompat.getColor(this, R.color.text_dark))
                }
            }
        }

        tabs.forEach { (tab, type) ->
            tab.setOnClickListener {
                currentItemType = type
                updateTypeTabStyles(tab)
                loadFoodResults(binding.etSearchFood.text?.toString().orEmpty(), currentCategory, reset = true)
            }
        }
        updateTypeTabStyles(binding.tabFoodTypeAll)
    }

    private fun setupListeners() {
        binding.btnCloseMeal.setOnClickListener { finish() }
        binding.rootContainer.setOnClickListener { finish() }
        binding.cardModal.setOnClickListener { /* Prevent dismiss */ }

        binding.btnConfirmAddMeal.setOnClickListener {
            handleConfirmAddMeal()
        }
    }

    private fun setupSearchInput() {
        binding.etSearchFood.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(s: Editable?) {
                searchJob?.cancel()
                searchJob = lifecycleScope.launch {
                    delay(200)
                    loadFoodResults(s?.toString().orEmpty(), currentCategory, reset = true)
                }
            }
        })
    }

    private fun setupCategoryChips() {
        val chips = listOf(
            binding.chipMealAll to "ALL",
            binding.chipMealProtein to "PROTEIN",
            binding.chipMealCarb to "CARB",
            binding.chipMealVeggie to "VEGGIE",
            binding.chipMealWhey to "WHEY"
        )

        chips.forEach { (view, category) ->
            view.setOnClickListener {
                currentCategory = category
                updateChipStyles(view, chips.map { it.first })
                loadFoodResults(binding.etSearchFood.text?.toString().orEmpty(), currentCategory, reset = true)
            }
        }
    }

    private fun updateChipStyles(activeView: TextView, allViews: List<TextView>) {
        allViews.forEach { view ->
            if (view == activeView) {
                view.background = ContextCompat.getDrawable(this, R.drawable.bg_subtab_pill_active)
                view.setTextColor(ContextCompat.getColor(this, R.color.white))
            } else {
                view.background = ContextCompat.getDrawable(this, R.drawable.bg_modal_food_item)
                view.setTextColor(ContextCompat.getColor(this, R.color.text_dark))
            }
        }
    }

    private fun loadFoodResults(query: String, category: String, reset: Boolean) {
        if (reset) {
            searchGeneration++
            currentQuery = query
            currentPage = 1
            lastPage = 1
            isLoadingPage = false
        } else {
            if (isLoadingPage || currentPage >= lastPage) return
        }

        val gen = searchGeneration
        val pageToFetch = if (reset) 1 else (currentPage + 1)
        isLoadingPage = true
        updateStatusText(loadingMore = !reset)

        lifecycleScope.launch {
            try {
                val result = foodRepository.searchFoodsWithMeta(
                    query = query,
                    category = category,
                    limit = 40,
                    itemType = currentItemType,
                    page = pageToFetch
                )
                if (gen != searchGeneration) return@launch

                if (result.fromOfflineFallback && !lastOfflineWarningShown) {
                    lastOfflineWarningShown = true
                    Toast.makeText(
                        this@LogMealModalActivity,
                        "Mất kết nối máy chủ (${result.errorMessage ?: "offline"}). Đang tra cứu dữ liệu ngoại tuyến.",
                        Toast.LENGTH_SHORT
                    ).show()
                } else if (!result.fromOfflineFallback) {
                    lastOfflineWarningShown = false
                }

                currentPage = result.currentPage
                lastPage = result.lastPage
                totalMatches = result.total

                if (reset) {
                    loadedFoods.clear()
                    loadedFoods.addAll(result.items)
                    binding.rvFoodResults.scrollToPosition(0)
                } else {
                    val existingIds = loadedFoods.map { it.id }.toSet()
                    loadedFoods.addAll(result.items.filter { it.id !in existingIds })
                }

                foodAdapter.submitList(loadedFoods.toList())
                binding.tvFoodEmpty.visibility = if (loadedFoods.isEmpty()) View.VISIBLE else View.GONE
            } finally {
                if (gen == searchGeneration) {
                    isLoadingPage = false
                    updateStatusText(loadingMore = false)
                }
            }
        }
    }

    private fun updateStatusText(loadingMore: Boolean) {
        binding.tvFoodCountStatus.text = when {
            loadingMore -> "Đang tải thêm món (${loadedFoods.size}/$totalMatches)..."
            totalMatches == 0 -> ""
            loadedFoods.size < totalMatches -> "Hiển thị ${loadedFoods.size} / $totalMatches kết quả • Cuộn xuống để xem thêm"
            else -> "Tất cả ${loadedFoods.size} kết quả"
        }
    }

    private inner class FoodResultsAdapter(
        private val onAddClick: (FoodItemDto, Boolean) -> Unit
    ) : RecyclerView.Adapter<FoodResultsAdapter.FoodViewHolder>() {

        private var items: List<FoodItemDto> = emptyList()

        fun submitList(newItems: List<FoodItemDto>) {
            items = newItems
            notifyDataSetChanged()
        }

        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): FoodViewHolder {
            val rowBinding = ItemModalFoodRowBinding.inflate(
                LayoutInflater.from(parent.context), parent, false
            )
            return FoodViewHolder(rowBinding)
        }

        override fun onBindViewHolder(holder: FoodViewHolder, position: Int) {
            holder.bind(items[position])
        }

        override fun getItemCount(): Int = items.size

        inner class FoodViewHolder(
            private val rowBinding: ItemModalFoodRowBinding
        ) : RecyclerView.ViewHolder(rowBinding.root) {

            fun bind(food: FoodItemDto) {
                val isRaw = food.itemType.equals("RAW", ignoreCase = true) || food.id.startsWith("raw_")
                val serving = food.servingSize ?: food.baseServing ?: if (isRaw) "100g" else "1 phần"
                rowBinding.tvFoodName.text = food.name

                val macroText = "$serving • ${food.calories} kcal • P: ${food.protein}g • C: ${food.carbs}g • F: ${food.fat}g"
                rowBinding.tvFoodMacro.text = macroText

                val isSelected = selectedFoodIds.contains(food.id)
                if (isSelected) {
                    rowBinding.btnAddFood.text = getString(R.string.modal_meal_btn_added)
                    rowBinding.btnAddFood.background = ContextCompat.getDrawable(this@LogMealModalActivity, R.drawable.bg_modal_food_item)
                    rowBinding.btnAddFood.setTextColor(ContextCompat.getColor(this@LogMealModalActivity, R.color.modal_chip_gray_text))
                } else {
                    rowBinding.btnAddFood.text = getString(R.string.modal_meal_btn_add_item)
                    rowBinding.btnAddFood.background = ContextCompat.getDrawable(this@LogMealModalActivity, R.drawable.bg_primary_button)
                    rowBinding.btnAddFood.setTextColor(ContextCompat.getColor(this@LogMealModalActivity, R.color.white))
                }

                rowBinding.btnAddFood.setOnClickListener {
                    onAddClick(food, isRaw)
                }
            }
        }
    }

    private fun extractServingUnit(serving: String): String {
        val cleaned = serving.replace(Regex("\\([^)]*\\)"), "").trim()
        val match = Regex("^[\\d.,]+\\s*(.+)$").find(cleaned)
        return match?.groupValues?.getOrNull(1)?.trim()?.takeIf { it.isNotBlank() } ?: "phần"
    }

    private fun formatCompactNumber(v: Double): String {
        return if (v % 1.0 == 0.0) v.toInt().toString() else String.format(Locale.US, "%.1f", v)
    }

    private fun showPortionDialog(
        food: FoodItemDto,
        isRaw: Boolean,
        onSelected: (multiplier: Double, portionDesc: String) -> Unit
    ) {
        val mealLabel = when (currentMealType) {
            "breakfast" -> "Bữa sáng"
            "lunch" -> "Bữa trưa"
            "dinner" -> "Bữa tối"
            else -> "Bữa phụ"
        }

        val dialogView = layoutInflater.inflate(R.layout.dialog_meal_portion_edit, null, false)
        val tvName = dialogView.findViewById<TextView>(R.id.tv_edit_food_name)
        val tvMeal = dialogView.findViewById<TextView>(R.id.tv_edit_meal_label)
        val tvBaseServing = dialogView.findViewById<TextView>(R.id.tv_edit_base_serving)
        val tvInputLabel = dialogView.findViewById<TextView>(R.id.tv_portion_input_label)
        val btnMinus = dialogView.findViewById<TextView>(R.id.btn_portion_minus)
        val etPortionValue = dialogView.findViewById<EditText>(R.id.et_portion_value)
        val tvPortionUnit = dialogView.findViewById<TextView>(R.id.tv_portion_unit)
        val btnPlus = dialogView.findViewById<TextView>(R.id.btn_portion_plus)
        val llSliderSection = dialogView.findViewById<LinearLayout>(R.id.ll_portion_slider_section)
        val tvMacros = dialogView.findViewById<TextView>(R.id.tv_edit_macros)
        val tvPortionPercent = dialogView.findViewById<TextView>(R.id.tv_edit_portion_percent)
        val slider = dialogView.findViewById<SeekBar>(R.id.slider_edit_portion)
        val btnCancel = dialogView.findViewById<MaterialButton>(R.id.btn_edit_cancel)
        val btnSave = dialogView.findViewById<MaterialButton>(R.id.btn_edit_save)

        val baseServingText = food.servingSize ?: food.baseServing ?: if (isRaw) "100g" else "1 phần"
        val baseWeightG = (food.servingWeightG ?: 100.0).takeIf { it > 0 } ?: 100.0
        val unit = if (isRaw) "g" else extractServingUnit(baseServingText)

        tvName.text = food.name
        tvMeal.text = "Ghi nhận vào: $mealLabel"
        tvBaseServing.text = "Định lượng cơ bản: $baseServingText • ${food.calories} kcal"
        btnSave.text = "Chọn món này"

        var isSyncingPortion = false

        fun renderMacroSummary(totalRatio: Double) {
            val safeRatio = totalRatio.coerceAtLeast(0.01)
            val cal = (food.calories * safeRatio).toInt()
            val p = String.format(Locale.US, "%.1f", food.protein * safeRatio)
            val c = String.format(Locale.US, "%.1f", food.carbs * safeRatio)
            val f = String.format(Locale.US, "%.1f", food.fat * safeRatio)
            tvMacros.text = "⚡ $cal kcal  •  🍗 ${p}g Đạm  •  🍚 ${c}g Carb  •  🥑 ${f}g Béo"
        }

        var quantityInt = 1
        var portionPercent = 100

        fun updateDishSummary() {
            val sizeLabel = when {
                portionPercent < 100 -> "Nhỏ hơn"
                portionPercent == 100 -> "Tiêu chuẩn"
                else -> "Lớn hơn"
            }
            tvPortionPercent.text = "$portionPercent% ($sizeLabel) • Tổng: $quantityInt $unit × $portionPercent%"
            renderMacroSummary(quantityInt * (portionPercent / 100.0))
        }

        if (isRaw) {
            // RAW ingredients: direct numeric gram input ONLY, NO slider
            llSliderSection.visibility = View.GONE
            tvInputLabel.text = "Khối lượng (gram):"
            tvPortionUnit.text = "g"
            etPortionValue.inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL
            etPortionValue.setText(formatCompactNumber(baseWeightG))
            renderMacroSummary(1.0)

            etPortionValue.addTextChangedListener(object : TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
                override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
                override fun afterTextChanged(s: Editable?) {
                    if (isSyncingPortion) return
                    val g = s?.toString()?.trim()?.replace(',', '.')?.toDoubleOrNull()
                    if (g != null && g > 0) {
                        renderMacroSummary(g / baseWeightG)
                    }
                }
            })

            btnMinus.setOnClickListener {
                val cur = etPortionValue.text.toString().trim().replace(',', '.').toDoubleOrNull() ?: baseWeightG
                val next = (cur - 25.0).coerceAtLeast(5.0)
                isSyncingPortion = true
                etPortionValue.setText(formatCompactNumber(next))
                etPortionValue.setSelection(etPortionValue.text.length)
                isSyncingPortion = false
                renderMacroSummary(next / baseWeightG)
            }

            btnPlus.setOnClickListener {
                val cur = etPortionValue.text.toString().trim().replace(',', '.').toDoubleOrNull() ?: baseWeightG
                val next = (cur + 25.0).coerceAtMost(2000.0)
                isSyncingPortion = true
                etPortionValue.setText(formatCompactNumber(next))
                etPortionValue.setSelection(etPortionValue.text.length)
                isSyncingPortion = false
                renderMacroSummary(next / baseWeightG)
            }
        } else {
            // DISH: independent integer quantity (1, 2, 3...) × portion size slider (50%..150%)
            llSliderSection.visibility = View.VISIBLE
            tvInputLabel.text = "Số lượng (chẵn):"
            tvPortionUnit.text = unit
            etPortionValue.inputType = InputType.TYPE_CLASS_NUMBER
            etPortionValue.setText("1")
            slider.max = 100
            slider.progress = 50
            updateDishSummary()

            etPortionValue.addTextChangedListener(object : TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
                override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
                override fun afterTextChanged(s: Editable?) {
                    if (isSyncingPortion) return
                    val typed = s?.toString()?.trim()?.toIntOrNull()
                    if (typed != null && typed > 0) {
                        val clamped = typed.coerceIn(1, 20)
                        if (clamped != typed) {
                            isSyncingPortion = true
                            etPortionValue.setText(clamped.toString())
                            etPortionValue.setSelection(etPortionValue.text.length)
                            isSyncingPortion = false
                        }
                        quantityInt = clamped
                        updateDishSummary()
                    }
                }
            })

            slider.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(seekBar: SeekBar?, progress: Int, fromUser: Boolean) {
                    if (!fromUser) return
                    portionPercent = (50 + ((progress + 2) / 5) * 5).coerceIn(50, 150)
                    updateDishSummary()
                }
                override fun onStartTrackingTouch(seekBar: SeekBar?) {}
                override fun onStopTrackingTouch(seekBar: SeekBar?) {}
            })

            btnMinus.setOnClickListener {
                quantityInt = (quantityInt - 1).coerceIn(1, 20)
                isSyncingPortion = true
                etPortionValue.setText(quantityInt.toString())
                etPortionValue.setSelection(etPortionValue.text.length)
                isSyncingPortion = false
                updateDishSummary()
            }

            btnPlus.setOnClickListener {
                quantityInt = (quantityInt + 1).coerceIn(1, 20)
                isSyncingPortion = true
                etPortionValue.setText(quantityInt.toString())
                etPortionValue.setSelection(etPortionValue.text.length)
                isSyncingPortion = false
                updateDishSummary()
            }
        }

        val dialog = AlertDialog.Builder(this)
            .setView(dialogView)
            .create()

        dialog.window?.setBackgroundDrawableResource(android.R.color.transparent)

        btnCancel.setOnClickListener { dialog.dismiss() }
        btnSave.setOnClickListener {
            if (isRaw) {
                val typedG = etPortionValue.text.toString().trim().replace(',', '.').toDoubleOrNull()
                if (typedG == null || typedG <= 0.0) {
                    Toast.makeText(this, "Vui lòng nhập định lượng lớn hơn 0.", Toast.LENGTH_SHORT).show()
                    return@setOnClickListener
                }
                onSelected(typedG / baseWeightG, "${formatCompactNumber(typedG)}g")
            } else {
                val rawQty = etPortionValue.text.toString().trim().toIntOrNull()
                if (rawQty == null || rawQty < 1) {
                    Toast.makeText(this, "Vui lòng nhập số lượng nguyên từ 1 trở lên.", Toast.LENGTH_SHORT).show()
                    return@setOnClickListener
                }
                val qty = rawQty.coerceAtMost(20)
                val ratio = qty * (portionPercent / 100.0)
                val desc = if (portionPercent == 100) "$qty $unit" else "$qty $unit ($portionPercent%)"
                onSelected(ratio, desc)
            }
            dialog.dismiss()
        }

        dialog.show()
    }

    private fun handleConfirmAddMeal() {
        if (stagedMeals.isEmpty()) {
            Toast.makeText(this, "Vui lòng chọn ít nhất 1 món ăn", Toast.LENGTH_SHORT).show()
            return
        }

        val session = SessionManager.getInstance(this)
        if (!session.isLoggedIn) {
            Toast.makeText(
                this,
                "Vui lòng đăng nhập để ghi nhận bữa ăn lên máy chủ.",
                Toast.LENGTH_SHORT
            ).show()
            return
        }

        binding.btnConfirmAddMeal.isEnabled = false
        val api = ApiClient.getService(this)
        lifecycleScope.launch {
            var awardedXp = 0
            var lastErrorMessage: String? = null
            val allSucceeded = withContext(Dispatchers.IO) {
                var okAll = true
                stagedMeals.forEach { meal ->
                    if (meal.synced) return@forEach
                    try {
                        val res = api.createNutritionLog(
                            idempotencyKey = meal.idempotencyKey,
                            request = meal.request
                        )
                        if (res.isSuccessful && res.body()?.data != null) {
                            meal.synced = true
                            val dto = res.body()!!.data!!
                            awardedXp += dto.xpAwarded
                            dto.gamification?.let { gam ->
                                session.userXp = gam.xp
                                session.userLevel = gam.level
                                session.userStreak = gam.currentStreak
                            }
                        } else {
                            okAll = false
                            lastErrorMessage = ApiErrorParser.extractMessage(
                                res,
                                "Không thể lưu món ăn (HTTP ${res.code()})"
                            )
                        }
                    } catch (e: Exception) {
                        okAll = false
                        lastErrorMessage = "Lỗi kết nối máy chủ: ${e.localizedMessage ?: "vui lòng thử lại"}"
                    }
                }
                okAll
            }

            if (allSucceeded) {
                setResult(RESULT_OK)
                val xpSuffix = if (awardedXp > 0) " (+${awardedXp} XP)" else ""
                Toast.makeText(
                    this@LogMealModalActivity,
                    "✓ Đã ghi nhận ${stagedMeals.size} món ăn vào nhật ký dinh dưỡng!$xpSuffix",
                    Toast.LENGTH_SHORT
                ).show()
                finish()
            } else {
                binding.btnConfirmAddMeal.isEnabled = true
                Toast.makeText(
                    this@LogMealModalActivity,
                    lastErrorMessage ?: "Không thể lưu đầy đủ món ăn lên máy chủ. Vui lòng thử lại.",
                    Toast.LENGTH_LONG
                ).show()
            }
        }
    }
}
