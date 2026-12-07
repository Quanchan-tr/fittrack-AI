package com.fittrack.app.ui.admin

import com.fittrack.app.ui.BaseActivity
import android.graphics.Typeface
import android.net.Uri
import android.os.Bundle
import android.text.Editable
import android.text.TextWatcher
import android.view.View
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import com.fittrack.app.R
import com.fittrack.app.data.api.ApiClient
import com.fittrack.app.data.models.AdminFoodDto
import com.fittrack.app.data.models.AdminUpsertFoodRequest
import com.fittrack.app.data.repository.FoodRepository
import com.fittrack.app.data.session.SessionManager
import com.fittrack.app.databinding.ActivityAdminListBinding
import com.fittrack.app.util.loadUrl
import com.google.android.material.card.MaterialCardView
import com.google.android.material.slider.Slider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.Locale
import kotlin.math.roundToInt

class AdminFoodsActivity : BaseActivity() {

    private lateinit var binding: ActivityAdminListBinding
    private lateinit var session: SessionManager
    private val adapter = AdminRecordAdapter()

    private var activeFilter = "ALL"
    private var searchQuery = ""
    private var pendingMediaUri: Uri? = null
    private var onMediaPicked: ((Uri) -> Unit)? = null

    private val pickMediaLauncher = registerForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            pendingMediaUri = uri
            onMediaPicked?.invoke(uri)
        }
    }

    private val foodCategoryOptions = listOf(
        "Món mặn",
        "Món nước",
        "Cơm",
        "Món canh",
        "Món chay",
        "Món cuốn & gỏi",
        "Món ăn kèm",
        "Bánh mì",
        "Thịt",
        "Thủy hải sản",
        "Trứng",
        "Rau củ",
        "Khoai củ",
        "Ngũ cốc & Hạt",
        "Đậu đỗ & Hạt",
        "Trái cây",
        "Sữa & chế phẩm",
        "Dầu mỡ & Bơ",
        "Gia vị",
        "Đồ uống",
        "Tráng miệng",
        "Đồ ngọt",
        "Đồ hộp"
    )

    private val servingPresets = listOf("1 phần", "100g", "1 chén", "1 tô", "1 ly", "1 cái")

    private val filterOptions = listOf(
        "ALL" to "Tất cả",
        "DISH" to "Món chế biến",
        "RAW" to "Nguyên liệu",
        "TRASHED" to "Đã xóa"
    )

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        session = SessionManager.getInstance(this)
        if (!session.isAdmin) {
            finish()
            return
        }

        binding = ActivityAdminListBinding.inflate(layoutInflater)
        setContentView(binding.root)

        binding.initAdminListScreen(
            activity = this,
            tab = AdminNavTab.FOODS,
            title = "Kho Món ăn",
            subtitle = "Thêm/sửa món ăn đồng bộ ngay với mục Dinh dưỡng",
            searchHint = "Tìm món ăn (có/không dấu)...",
            showAddButton = true,
            adapter = adapter,
            onSearchChanged = { q ->
                searchQuery = q
                loadFoods()
            },
            onAddClicked = { showFoodDialog(null) }
        )

        renderFilters()
        loadFoods()
        if (intent.getBooleanExtra("OPEN_ADD_MODAL", false)) {
            showFoodDialog(null)
        }
    }

    private fun renderFilters() {
        binding.renderFilterPills(this, filterOptions, activeFilter) { selected ->
            activeFilter = selected
            renderFilters()
            loadFoods()
        }
    }

    private fun loadFoods() {
        binding.pbLoading.visibility = View.VISIBLE
        binding.tvEmpty.visibility = View.GONE

        lifecycleScope.launch {
            try {
                val res = withContext(Dispatchers.IO) {
                    ApiClient.getService(this@AdminFoodsActivity).getAdminFoods(
                        q = searchQuery.ifBlank { null },
                        itemType = if (activeFilter == "DISH" || activeFilter == "RAW") activeFilter else "ALL",
                        trashed = if (activeFilter == "TRASHED") "only" else null,
                        perPage = 50
                    )
                }
                if (res.isSuccessful) {
                    bindFoods(res.body()?.data.orEmpty())
                } else {
                    Toast.makeText(this@AdminFoodsActivity, "Lỗi tải món ăn (${res.code()})", Toast.LENGTH_SHORT).show()
                }
            } catch (e: Exception) {
                Toast.makeText(this@AdminFoodsActivity, "Lỗi mạng: ${e.localizedMessage}", Toast.LENGTH_SHORT).show()
            } finally {
                binding.pbLoading.visibility = View.GONE
            }
        }
    }

    private fun bindFoods(list: List<AdminFoodDto>) {
        binding.tvEmpty.visibility = if (list.isEmpty()) View.VISIBLE else View.GONE
        val blue = ContextCompat.getColor(this, R.color.primary_blue)
        val blueSoft = ContextCompat.getColor(this, R.color.primary_blue_soft)
        val errorColor = ContextCompat.getColor(this, R.color.error)
        val secondary = ContextCompat.getColor(this, R.color.admin_text_secondary)
        val surface = ContextCompat.getColor(this, R.color.admin_surface)
        val white = ContextCompat.getColor(this, R.color.white)

        val cards = list.map { food ->
            val isTrashed = !food.deletedAt.isNullOrBlank()
            val actions = if (isTrashed) {
                listOf(
                    AdminCardAction("Khôi phục", R.drawable.bg_admin_pill_active, white) {
                        runMutation { ApiClient.getService(this).restoreAdminFood(food.id) }
                    }
                )
            } else {
                listOf(
                    AdminCardAction("Sửa", R.drawable.bg_admin_badge_blue, blue) {
                        showFoodDialog(food)
                    },
                    AdminCardAction("Xóa", R.drawable.bg_admin_pill_inactive, errorColor) {
                        confirmAdminAction(this, "Xóa mềm món ăn", "Xóa mềm \"${food.name}\"?") {
                            runMutation { ApiClient.getService(this).deleteAdminFood(food.id) }
                        }
                    }
                )
            }

            AdminCardItem(
                id = food.id,
                title = food.name,
                badgeText = if (isTrashed) "Đã xóa" else food.itemType,
                badgeBgColor = if (isTrashed) surface else blueSoft,
                badgeTextColor = if (isTrashed) secondary else blue,
                subtitle = "${food.category} • ${food.servingSize}",
                meta = "${food.calories} kcal • P ${food.protein}g • C ${food.carbs}g • F ${food.fat}g",
                thumbnailUrl = food.imageUrl?.takeIf { it.isNotBlank() },
                placeholderRes = if (!food.imageUrl.isNullOrBlank()) R.drawable.ic_utensils_solid else null,
                actions = actions
            )
        }
        adapter.submitList(cards)
    }

    private fun showFoodDialog(existing: AdminFoodDto?) {
        val (dialog, view) = createAdminBottomSheet(this, R.layout.bottom_sheet_admin_food)
        val tvTitle = view.findViewById<TextView>(R.id.tv_sheet_title)
        val btnClose = view.findViewById<ImageView>(R.id.btn_close_sheet)
        val edtName = view.findViewById<EditText>(R.id.et_food_name)
        val pillDish = view.findViewById<TextView>(R.id.pill_food_dish)
        val pillRaw = view.findViewById<TextView>(R.id.pill_food_raw)
        val pickerCategory = view.findViewById<LinearLayout>(R.id.picker_food_category)
        val tvCategory = view.findViewById<TextView>(R.id.tv_food_category_value)
        val containerServingChips = view.findViewById<LinearLayout>(R.id.container_serving_chips)
        val edtServing = view.findViewById<EditText>(R.id.et_food_serving)
        val edtCalories = view.findViewById<EditText>(R.id.et_food_calories)
        val sliderCalories = view.findViewById<Slider>(R.id.slider_food_calories)
        val edtProtein = view.findViewById<EditText>(R.id.et_food_protein)
        val sliderProtein = view.findViewById<Slider>(R.id.slider_food_protein)
        val edtCarbs = view.findViewById<EditText>(R.id.et_food_carbs)
        val sliderCarbs = view.findViewById<Slider>(R.id.slider_food_carbs)
        val edtFat = view.findViewById<EditText>(R.id.et_food_fat)
        val sliderFat = view.findViewById<Slider>(R.id.slider_food_fat)
        val btnPickMedia = view.findViewById<LinearLayout>(R.id.btn_pick_food_media)
        val cardPreview = view.findViewById<MaterialCardView>(R.id.card_food_preview)
        val ivPreview = view.findViewById<ImageView>(R.id.iv_food_preview)
        val ivUploadIcon = view.findViewById<ImageView>(R.id.iv_food_upload_icon)
        val tvUploadTitle = view.findViewById<TextView>(R.id.tv_food_upload_title)
        val tvUploadSub = view.findViewById<TextView>(R.id.tv_food_upload_sub)
        val btnCancel = view.findViewById<TextView>(R.id.btn_cancel)
        val btnSave = view.findViewById<TextView>(R.id.btn_save)

        pendingMediaUri = null
        tvTitle.text = if (existing == null) "Thêm món ăn" else "Cập nhật món ăn"
        val saveIdleText = if (existing == null) "Thêm món ăn" else "Lưu thay đổi"
        btnSave.text = saveIdleText

        edtName.setText(existing?.name.orEmpty())
        var selectedItemType = if (existing?.itemType == "RAW") "RAW" else "DISH"
        val typePills = listOf(pillDish, pillRaw)
        updateAdminSegmentedPills(this, typePills, if (selectedItemType == "RAW") 1 else 0)
        pillDish.setOnClickListener {
            selectedItemType = "DISH"
            updateAdminSegmentedPills(this, typePills, 0)
        }
        pillRaw.setOnClickListener {
            selectedItemType = "RAW"
            updateAdminSegmentedPills(this, typePills, 1)
        }

        var selectedCategory = existing?.category?.takeIf { it.isNotBlank() } ?: foodCategoryOptions.first()
        tvCategory.text = selectedCategory
        pickerCategory.setOnClickListener {
            showAdminSelectionDialog(this, "Chọn danh mục món ăn", foodCategoryOptions, selectedCategory) { chosen ->
                selectedCategory = chosen
                tvCategory.text = chosen
            }
        }

        val initialServing = existing?.servingSize?.takeIf { it.isNotBlank() } ?: "1 phần"
        edtServing.setText(initialServing)
        renderServingChips(containerServingChips, edtServing)

        bindSliderAndEditText(sliderCalories, edtCalories, (existing?.calories ?: 250).toDouble(), isInt = true)
        bindSliderAndEditText(sliderProtein, edtProtein, existing?.protein ?: 20.0, isInt = false)
        bindSliderAndEditText(sliderCarbs, edtCarbs, existing?.carbs ?: 25.0, isInt = false)
        bindSliderAndEditText(sliderFat, edtFat, existing?.fat ?: 8.0, isInt = false)

        val existingImageUrl = existing?.imageUrl?.takeIf { it.isNotBlank() }
        if (!existingImageUrl.isNullOrBlank()) {
            cardPreview.visibility = View.VISIBLE
            ivUploadIcon.visibility = View.GONE
            ivPreview.loadUrl(existingImageUrl, R.drawable.ic_utensils_solid)
            tvUploadTitle.text = "Đổi ảnh món ăn"
            tvUploadSub.text = "Chạm để tải ảnh mới thay thế"
        }

        onMediaPicked = { uri ->
            cardPreview.visibility = View.VISIBLE
            ivUploadIcon.visibility = View.GONE
            ivPreview.setImageURI(uri)
            tvUploadTitle.text = "Đã chọn ảnh mới từ thiết bị"
            tvUploadSub.text = "Chạm để đổi ảnh khác"
        }

        btnPickMedia.setOnClickListener { pickMediaLauncher.launch("image/*") }
        dialog.setOnDismissListener { onMediaPicked = null }
        btnClose.setOnClickListener { dialog.dismiss() }
        btnCancel.setOnClickListener { dialog.dismiss() }

        btnSave.setOnClickListener {
            val name = edtName.text.toString().trim()
            val serving = edtServing.text.toString().trim()
            if (name.isBlank() || selectedCategory.isBlank() || serving.isBlank()) {
                Toast.makeText(this, "Vui lòng nhập tên món, danh mục và khẩu phần.", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }

            btnSave.isEnabled = false
            btnCancel.isEnabled = false
            val pickedUri = pendingMediaUri
            btnSave.text = if (pickedUri != null) "Đang tải ảnh..." else "Đang lưu..."

            lifecycleScope.launch {
                var finalImageUrl = existingImageUrl
                if (pickedUri != null) {
                    val uploadRes = uploadUriToAdminMedia(this@AdminFoodsActivity, pickedUri, "foods")
                    if (uploadRes.isFailure) {
                        btnSave.isEnabled = true
                        btnCancel.isEnabled = true
                        btnSave.text = saveIdleText
                        Toast.makeText(
                            this@AdminFoodsActivity,
                            uploadRes.exceptionOrNull()?.message ?: "Không thể tải ảnh lên.",
                            Toast.LENGTH_SHORT
                        ).show()
                        return@launch
                    }
                    finalImageUrl = uploadRes.getOrNull()
                }

                btnSave.text = "Đang lưu..."
                val req = AdminUpsertFoodRequest(
                    name = name,
                    category = selectedCategory,
                    itemType = selectedItemType,
                    servingSize = serving,
                    calories = edtCalories.text.toString().toDoubleOrNull()?.roundToInt() ?: 0,
                    protein = edtProtein.text.toString().toDoubleOrNull() ?: 0.0,
                    carbs = edtCarbs.text.toString().toDoubleOrNull() ?: 0.0,
                    fat = edtFat.text.toString().toDoubleOrNull() ?: 0.0,
                    imageUrl = finalImageUrl,
                    description = existing?.description
                )

                try {
                    val res = withContext(Dispatchers.IO) {
                        val api = ApiClient.getService(this@AdminFoodsActivity)
                        if (existing == null) api.createAdminFood(req) else api.updateAdminFood(existing.id, req)
                    }
                    if (res.isSuccessful) {
                        FoodRepository.getInstance(this@AdminFoodsActivity).invalidateCache()
                        dialog.dismiss()
                        loadFoods()
                    } else {
                        btnSave.isEnabled = true
                        btnCancel.isEnabled = true
                        btnSave.text = saveIdleText
                        Toast.makeText(
                            this@AdminFoodsActivity,
                            com.fittrack.app.util.ApiErrorParser.extractMessage(
                                res,
                                "Thao tác thất bại (${res.code()})"
                            ),
                            Toast.LENGTH_LONG
                        ).show()
                    }
                } catch (e: Exception) {
                    btnSave.isEnabled = true
                    btnCancel.isEnabled = true
                    btnSave.text = saveIdleText
                    Toast.makeText(
                        this@AdminFoodsActivity,
                        "Lỗi: ${e.localizedMessage}",
                        Toast.LENGTH_SHORT
                    ).show()
                }
            }
        }

        dialog.show()
    }

    private fun renderServingChips(container: LinearLayout, edtServing: EditText) {
        val density = resources.displayMetrics.density
        val chipViews = mutableListOf<TextView>()

        fun refreshChipStyles(currentText: String) {
            updateAdminSegmentedPills(
                this,
                chipViews,
                servingPresets.indexOfFirst { it.equals(currentText.trim(), ignoreCase = true) }
            )
        }

        container.removeAllViews()
        servingPresets.forEachIndexed { idx, label ->
            val chip = TextView(this).apply {
                text = label
                textSize = 12f
                setTypeface(typeface, Typeface.BOLD)
                setPadding((12 * density).toInt(), (7 * density).toInt(), (12 * density).toInt(), (7 * density).toInt())
                isClickable = true
                isFocusable = true
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { if (idx > 0) marginStart = (8 * density).toInt() }
                setOnClickListener {
                    edtServing.setText(label)
                    edtServing.setSelection(label.length)
                }
            }
            chipViews.add(chip)
            container.addView(chip)
        }
        refreshChipStyles(edtServing.text.toString())

        edtServing.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(s: Editable?) {
                refreshChipStyles(s?.toString().orEmpty())
            }
        })
    }

    private fun bindSliderAndEditText(
        slider: Slider,
        editText: EditText,
        initialValue: Double,
        isInt: Boolean
    ) {
        fun formatNumber(v: Double): String = if (isInt) {
            v.roundToInt().toString()
        } else if (v % 1.0 == 0.0) {
            v.toInt().toString()
        } else {
            String.format(Locale.US, "%.1f", v)
        }

        fun snapToSlider(raw: Float): Float {
            val clamped = raw.coerceIn(slider.valueFrom, slider.valueTo)
            val step = slider.stepSize
            if (step <= 0f) return clamped
            val steps = ((clamped - slider.valueFrom) / step).roundToInt()
            return (slider.valueFrom + steps * step).coerceIn(slider.valueFrom, slider.valueTo)
        }

        var isSyncing = true
        editText.setText(formatNumber(initialValue))
        slider.value = snapToSlider(initialValue.toFloat())
        isSyncing = false

        slider.addOnChangeListener { _, value, fromUser ->
            if (!fromUser || isSyncing) return@addOnChangeListener
            isSyncing = true
            val formatted = formatNumber(value.toDouble())
            editText.setText(formatted)
            editText.setSelection(formatted.length)
            isSyncing = false
        }

        editText.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(s: Editable?) {
                if (isSyncing) return
                val parsed = s?.toString()?.toFloatOrNull() ?: return
                isSyncing = true
                slider.value = snapToSlider(parsed)
                isSyncing = false
            }
        })
    }

    private fun runMutation(call: suspend () -> retrofit2.Response<*>) {
        binding.pbLoading.visibility = View.VISIBLE
        lifecycleScope.launch {
            try {
                val res = withContext(Dispatchers.IO) { call() }
                if (res.isSuccessful) {
                    FoodRepository.getInstance(this@AdminFoodsActivity).invalidateCache()
                    loadFoods()
                } else {
                    Toast.makeText(this@AdminFoodsActivity, "Thao tác thất bại (${res.code()})", Toast.LENGTH_SHORT).show()
                    binding.pbLoading.visibility = View.GONE
                }
            } catch (e: Exception) {
                Toast.makeText(this@AdminFoodsActivity, "Lỗi: ${e.localizedMessage}", Toast.LENGTH_SHORT).show()
                binding.pbLoading.visibility = View.GONE
            }
        }
    }
}
