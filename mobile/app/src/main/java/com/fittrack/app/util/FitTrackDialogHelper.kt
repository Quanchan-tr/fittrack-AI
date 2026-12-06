package com.fittrack.app.util

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.text.InputType
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.PopupWindow
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AlertDialog
import androidx.core.content.ContextCompat
import com.fittrack.app.R
import com.google.android.material.bottomsheet.BottomSheetDialog
import com.google.android.material.button.MaterialButton

/**
 * Standardized popup system:
 * - Center Box Dialogs (confirm, input, single/multi choice) with right-aligned wrap_content buttons.
 * - Bottom Sheets (action menus) with drag handle, flat 52dp rows, 1dp dividers, no giant bottom button.
 */
object FitTrackDialogHelper {

    fun showConfirmDialog(
        context: Context,
        title: String,
        message: String,
        positiveText: String = "Xác nhận",
        negativeText: String = "Hủy",
        isDestructive: Boolean = false,
        onConfirm: () -> Unit
    ) {
        val root = createCardRoot(context)
        root.addView(createTitleView(context, title))
        root.addView(createMessageView(context, message))

        val dialog = buildTransparentDialog(context, root)
        val btnRow = createButtonRow(context)

        val btnCancel = createSecondaryButton(context, negativeText).apply {
            layoutParams = createWrapButtonParams()
            setOnClickListener { dialog.dismiss() }
        }
        val btnOk = createPrimaryButton(context, positiveText, isDestructive).apply {
            layoutParams = createWrapButtonParams(marginStartPx = WindowInsetsHelper.dpToPx(context, 8f))
            setOnClickListener {
                dialog.dismiss()
                onConfirm()
            }
        }

        btnRow.addView(btnCancel)
        btnRow.addView(btnOk)
        root.addView(btnRow)
        dialog.show()
    }

    fun showGuideDialog(
        context: Context,
        title: String,
        intro: String,
        sections: List<Pair<String, String>>,
        footnote: String? = null,
        buttonText: String = "Đã hiểu",
        onDismiss: (() -> Unit)? = null
    ) {
        val root = createCardRoot(context)
        root.addView(createTitleView(context, title))

        val maxScrollHeight = (context.resources.displayMetrics.heightPixels * 0.56f).toInt()
        val scrollView = ScrollView(context).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = WindowInsetsHelper.dpToPx(context, 8f) }
            isVerticalScrollBarEnabled = false
        }

        val body = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
        }

        body.addView(createMessageView(context, intro, topDp = 0f))

        val cardPad = WindowInsetsHelper.dpToPx(context, 12f)
        val cardTopMargin = WindowInsetsHelper.dpToPx(context, 10f)
        sections.forEach { (sectionTitle, sectionBody) ->
            val card = LinearLayout(context).apply {
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { topMargin = cardTopMargin }
                background = ContextCompat.getDrawable(context, R.drawable.bg_tag_chip)
                orientation = LinearLayout.VERTICAL
                setPadding(cardPad, cardPad, cardPad, cardPad)
            }

            val tvHeader = TextView(context).apply {
                text = sectionTitle
                textSize = 13f
                typeface = Typeface.DEFAULT_BOLD
                setTextColor(ContextCompat.getColor(context, R.color.text_dark))
            }

            val tvDesc = TextView(context).apply {
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { topMargin = WindowInsetsHelper.dpToPx(context, 4f) }
                text = sectionBody
                textSize = 12.5f
                setLineSpacing(0f, 1.25f)
                setTextColor(ContextCompat.getColor(context, R.color.text_secondary))
            }

            card.addView(tvHeader)
            card.addView(tvDesc)
            body.addView(card)
        }

        if (!footnote.isNullOrBlank()) {
            val tvFootnote = TextView(context).apply {
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { topMargin = WindowInsetsHelper.dpToPx(context, 10f) }
                text = footnote
                textSize = 11.5f
                setTypeface(null, Typeface.ITALIC)
                setLineSpacing(0f, 1.2f)
                setTextColor(ContextCompat.getColor(context, R.color.text_muted))
            }
            body.addView(tvFootnote)
        }

        scrollView.addView(body)
        scrollView.post {
            if (scrollView.height > maxScrollHeight) {
                scrollView.layoutParams = (scrollView.layoutParams as LinearLayout.LayoutParams).apply {
                    height = maxScrollHeight
                }
            }
        }
        root.addView(scrollView)

        val dialog = buildTransparentDialog(context, root)
        if (onDismiss != null) {
            dialog.setOnDismissListener { onDismiss() }
        }

        val btnRow = createButtonRow(context)
        val btnOk = createPrimaryButton(context, buttonText).apply {
            layoutParams = createWrapButtonParams()
            setOnClickListener { dialog.dismiss() }
        }
        btnRow.addView(btnOk)
        root.addView(btnRow)
        dialog.show()
    }

    fun showInputDialog(
        context: Context,
        title: String,
        hint: String = "",
        initialValue: String = "",
        inputType: Int = InputType.TYPE_CLASS_TEXT,
        positiveText: String = "Lưu",
        negativeText: String = "Hủy",
        onConfirm: (String) -> Unit
    ) {
        val root = createCardRoot(context)
        root.addView(createTitleView(context, title))

        val input = EditText(context).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = WindowInsetsHelper.dpToPx(context, 14f) }
            background = ContextCompat.getDrawable(context, R.drawable.bg_tag_chip)
            val padH = WindowInsetsHelper.dpToPx(context, 14f)
            val padV = WindowInsetsHelper.dpToPx(context, 12f)
            setPadding(padH, padV, padH, padV)
            this.hint = hint
            this.inputType = inputType
            setTextColor(ContextCompat.getColor(context, R.color.text_dark))
            setHintTextColor(ContextCompat.getColor(context, R.color.text_muted))
            textSize = 14f
            if (initialValue.isNotEmpty()) {
                setText(initialValue)
                setSelection(initialValue.length)
            }
        }
        root.addView(input)

        val dialog = buildTransparentDialog(context, root)
        val btnRow = createButtonRow(context)

        val btnCancel = createSecondaryButton(context, negativeText).apply {
            layoutParams = createWrapButtonParams()
            setOnClickListener { dialog.dismiss() }
        }
        val btnOk = createPrimaryButton(context, positiveText).apply {
            layoutParams = createWrapButtonParams(marginStartPx = WindowInsetsHelper.dpToPx(context, 8f))
            setOnClickListener {
                val value = input.text?.toString().orEmpty()
                dialog.dismiss()
                onConfirm(value)
            }
        }

        btnRow.addView(btnCancel)
        btnRow.addView(btnOk)
        root.addView(btnRow)
        dialog.show()
    }

    fun showSingleChoiceDialog(
        context: Context,
        title: String,
        items: List<String>,
        selectedIndex: Int = -1,
        neutralText: String? = null,
        onNeutral: (() -> Unit)? = null,
        closeText: String = "Đóng",
        onSelected: (Int) -> Unit
    ) {
        val root = createCardRoot(context)
        root.addView(createTitleView(context, title))
        root.addView(createDivider(context).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                WindowInsetsHelper.dpToPx(context, 1f)
            ).apply { topMargin = WindowInsetsHelper.dpToPx(context, 12f) }
        })

        val dialog = buildTransparentDialog(context, root)
        val listContainer = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
        }

        val selectableBgRes = resolveSelectableItemBackground(context)
        val minRowHeight = WindowInsetsHelper.dpToPx(context, 48f)
        val pH = WindowInsetsHelper.dpToPx(context, 12f)
        val pV = WindowInsetsHelper.dpToPx(context, 12f)

        items.forEachIndexed { index, label ->
            if (index > 0) {
                listContainer.addView(createDivider(context))
            }
            val isSelected = index == selectedIndex
            val row = TextView(context).apply {
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                )
                minHeight = minRowHeight
                gravity = Gravity.CENTER_VERTICAL
                text = label
                textSize = 14f
                maxLines = 2
                ellipsize = TextUtils.TruncateAt.END
                typeface = if (isSelected) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
                if (isSelected) {
                    setBackgroundColor(ContextCompat.getColor(context, R.color.primary_soft))
                } else {
                    setBackgroundResource(selectableBgRes)
                }
                setTextColor(
                    ContextCompat.getColor(
                        context,
                        if (isSelected) R.color.primary else R.color.text_dark
                    )
                )
                setPadding(pH, pV, pH, pV)
                isClickable = true
                isFocusable = true
                setOnClickListener {
                    dialog.dismiss()
                    onSelected(index)
                }
            }
            listContainer.addView(row)
        }

        val maxHeightPx = WindowInsetsHelper.dpToPx(context, 320f)
        val scroll = object : ScrollView(context) {
            override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
                super.onMeasure(
                    widthMeasureSpec,
                    MeasureSpec.makeMeasureSpec(maxHeightPx, MeasureSpec.AT_MOST)
                )
            }
        }.apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = WindowInsetsHelper.dpToPx(context, 4f) }
            addView(listContainer)
        }
        root.addView(scroll)

        val btnRow = createButtonRow(context)
        if (!neutralText.isNullOrBlank() && onNeutral != null) {
            val btnClose = createSecondaryButton(context, closeText).apply {
                layoutParams = createWrapButtonParams()
                setOnClickListener { dialog.dismiss() }
            }
            val btnNeutral = createPrimaryButton(context, neutralText).apply {
                layoutParams = createWrapButtonParams(marginStartPx = WindowInsetsHelper.dpToPx(context, 8f))
                setOnClickListener {
                    dialog.dismiss()
                    onNeutral()
                }
            }
            btnRow.addView(btnClose)
            btnRow.addView(btnNeutral)
        } else {
            val btnClose = createSecondaryButton(context, closeText).apply {
                layoutParams = createWrapButtonParams()
                setOnClickListener { dialog.dismiss() }
            }
            btnRow.addView(btnClose)
        }
        root.addView(btnRow)
        dialog.show()
    }

    fun showMultiChoiceDialog(
        context: Context,
        title: String,
        items: List<String>,
        initiallySelected: Set<Int>,
        positiveText: String = "Áp dụng",
        clearText: String? = "Bỏ chọn hết",
        negativeText: String = "Hủy",
        onConfirm: (Set<Int>) -> Unit
    ) {
        val root = createCardRoot(context)
        root.addView(createTitleView(context, title))
        root.addView(createDivider(context).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                WindowInsetsHelper.dpToPx(context, 1f)
            ).apply { topMargin = WindowInsetsHelper.dpToPx(context, 12f) }
        })

        val pending = initiallySelected.toMutableSet()
        val listContainer = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
        }

        val selectableBgRes = resolveSelectableItemBackground(context)
        val minRowHeight = WindowInsetsHelper.dpToPx(context, 48f)
        val pH = WindowInsetsHelper.dpToPx(context, 12f)
        val pV = WindowInsetsHelper.dpToPx(context, 12f)
        val rowPairs = mutableListOf<Triple<LinearLayout, TextView, CheckBox>>()

        fun syncRow(row: LinearLayout, tv: TextView, cb: CheckBox, checked: Boolean) {
            cb.isChecked = checked
            if (checked) {
                row.setBackgroundColor(ContextCompat.getColor(context, R.color.primary_soft))
            } else {
                row.setBackgroundResource(selectableBgRes)
            }
            tv.setTextColor(ContextCompat.getColor(context, if (checked) R.color.primary else R.color.text_dark))
            tv.typeface = if (checked) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
            cb.buttonTintList = null
        }

        items.forEachIndexed { idx, label ->
            if (idx > 0) {
                listContainer.addView(createDivider(context))
            }
            val checked = idx in pending
            val row = LinearLayout(context).apply {
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                )
                minimumHeight = minRowHeight
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(pH, pV, pH, pV)
                isClickable = true
                isFocusable = true
            }
            val tv = TextView(context).apply {
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                text = label
                textSize = 13.5f
                maxLines = 2
                ellipsize = TextUtils.TruncateAt.END
            }
            val cb = CheckBox(context).apply {
                isClickable = false
                isFocusable = false
            }
            syncRow(row, tv, cb, checked)
            row.setOnClickListener {
                val next = !(idx in pending)
                if (next) pending.add(idx) else pending.remove(idx)
                syncRow(row, tv, cb, next)
            }
            row.addView(tv)
            row.addView(cb)
            listContainer.addView(row)
            rowPairs.add(Triple(row, tv, cb))
        }

        val maxHeightPx = WindowInsetsHelper.dpToPx(context, 340f)
        val scroll = object : ScrollView(context) {
            override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
                super.onMeasure(
                    widthMeasureSpec,
                    MeasureSpec.makeMeasureSpec(maxHeightPx, MeasureSpec.AT_MOST)
                )
            }
        }.apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = WindowInsetsHelper.dpToPx(context, 4f) }
            addView(listContainer)
        }
        root.addView(scroll)

        val dialog = buildTransparentDialog(context, root)
        val btnRow = createButtonRow(context)

        if (!clearText.isNullOrBlank()) {
            val btnClear = createSecondaryButton(context, clearText).apply {
                layoutParams = createWrapButtonParams()
                textSize = 12.5f
                setOnClickListener {
                    pending.clear()
                    rowPairs.forEach { (r, t, c) -> syncRow(r, t, c, false) }
                }
            }
            btnRow.addView(btnClear)
        }

        val btnCancel = createSecondaryButton(context, negativeText).apply {
            layoutParams = createWrapButtonParams(
                marginStartPx = if (!clearText.isNullOrBlank()) WindowInsetsHelper.dpToPx(context, 8f) else 0
            )
            textSize = 12.5f
            setOnClickListener { dialog.dismiss() }
        }
        val btnApply = createPrimaryButton(context, positiveText).apply {
            layoutParams = createWrapButtonParams(marginStartPx = WindowInsetsHelper.dpToPx(context, 8f))
            textSize = 12.5f
            setOnClickListener {
                dialog.dismiss()
                onConfirm(pending.toSet())
            }
        }

        btnRow.addView(btnCancel)
        btnRow.addView(btnApply)
        root.addView(btnRow)
        dialog.show()
    }

    fun showActionSheetDialog(
        context: Context,
        title: String,
        subtitle: String? = null,
        actions: List<Pair<String, () -> Unit>>,
        destructiveIndices: Set<Int> = emptySet(),
        @Suppress("UNUSED_PARAMETER") closeText: String = "Đóng"
    ) {
        val sheet = BottomSheetDialog(context, R.style.ThemeOverlay_FitTrack_BottomSheet)
        val root = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            background = ContextCompat.getDrawable(context, R.drawable.bg_bottom_sheet_surface)
            setPadding(0, WindowInsetsHelper.dpToPx(context, 12f), 0, WindowInsetsHelper.dpToPx(context, 16f))
        }

        // Drag handle
        val handle = View(context).apply {
            layoutParams = LinearLayout.LayoutParams(
                WindowInsetsHelper.dpToPx(context, 36f),
                WindowInsetsHelper.dpToPx(context, 4f)
            ).apply {
                gravity = Gravity.CENTER_HORIZONTAL
            }
            background = ContextCompat.getDrawable(context, R.drawable.bg_drag_handle)
        }
        root.addView(handle)

        val hPad = WindowInsetsHelper.dpToPx(context, 16f)
        val tvTitle = createTitleView(context, title).apply {
            setPadding(hPad, WindowInsetsHelper.dpToPx(context, 14f), hPad, 0)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
        }
        root.addView(tvTitle)

        if (!subtitle.isNullOrBlank()) {
            val tvSub = createMessageView(context, subtitle, topDp = 2f).apply {
                setPadding(hPad, 0, hPad, 0)
                maxLines = 1
                ellipsize = TextUtils.TruncateAt.END
            }
            root.addView(tvSub)
        }

        root.addView(createDivider(context).apply {
            (layoutParams as LinearLayout.LayoutParams).topMargin = WindowInsetsHelper.dpToPx(context, 12f)
        })

        val selectableBgRes = resolveSelectableItemBackground(context)
        val rowHeight = WindowInsetsHelper.dpToPx(context, 52f)

        actions.forEachIndexed { idx, (label, onClick) ->
            if (idx > 0) {
                root.addView(createDivider(context))
            }
            val isDestructive = idx in destructiveIndices
            val row = TextView(context).apply {
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                )
                minHeight = rowHeight
                gravity = Gravity.START or Gravity.CENTER_VERTICAL
                setPadding(hPad, WindowInsetsHelper.dpToPx(context, 12f), hPad, WindowInsetsHelper.dpToPx(context, 12f))
                setBackgroundResource(selectableBgRes)
                text = label
                textSize = 14f
                maxLines = 1
                ellipsize = TextUtils.TruncateAt.END
                setTextColor(
                    ContextCompat.getColor(
                        context,
                        if (isDestructive) R.color.error else R.color.text_dark
                    )
                )
                isClickable = true
                isFocusable = true
                setOnClickListener {
                    sheet.dismiss()
                    onClick()
                }
            }
            root.addView(row)
        }

        sheet.setContentView(root)
        sheet.show()
    }

    fun showAnchoredPopupMenu(
        context: Context,
        anchor: View,
        actions: List<Pair<String, () -> Unit>>,
        destructiveIndices: Set<Int> = emptySet()
    ) {
        if (actions.isEmpty()) return

        val padV = WindowInsetsHelper.dpToPx(context, 2f)
        val hPad = WindowInsetsHelper.dpToPx(context, 14f)
        val rowPadV = WindowInsetsHelper.dpToPx(context, 8f)
        val rowMinHeight = WindowInsetsHelper.dpToPx(context, 38f)
        val selectableBgRes = resolveSelectableItemBackground(context)

        val root = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            background = ContextCompat.getDrawable(context, R.drawable.bg_modal_card_white)
            setPadding(0, padV, 0, padV)
        }

        val unspecified = View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED)
        var maxRowWidth = 0
        var popup: PopupWindow? = null

        actions.forEachIndexed { idx, (label, onClick) ->
            if (idx > 0) {
                root.addView(createDivider(context))
            }
            val isDestructive = idx in destructiveIndices
            val row = TextView(context).apply {
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                )
                minHeight = rowMinHeight
                gravity = Gravity.START or Gravity.CENTER_VERTICAL
                setPadding(hPad, rowPadV, hPad, rowPadV)
                setBackgroundResource(selectableBgRes)
                text = label
                textSize = 13.5f
                maxLines = 1
                ellipsize = TextUtils.TruncateAt.END
                setTextColor(
                    ContextCompat.getColor(
                        context,
                        if (isDestructive) R.color.error else R.color.text_dark
                    )
                )
                isClickable = true
                isFocusable = true
                setOnClickListener {
                    popup?.dismiss()
                    onClick()
                }
            }
            row.measure(unspecified, unspecified)
            if (row.measuredWidth > maxRowWidth) {
                maxRowWidth = row.measuredWidth
            }
            root.addView(row)
        }

        val dm = context.resources.displayMetrics
        val marginPx = WindowInsetsHelper.dpToPx(context, 8f)
        val minWidth = WindowInsetsHelper.dpToPx(context, 120f)
        val maxWidth = (dm.widthPixels - 2 * marginPx).coerceAtLeast(minWidth)
        val popupWidth = (maxRowWidth + WindowInsetsHelper.dpToPx(context, 2f))
            .coerceIn(minWidth, maxWidth)

        root.measure(
            View.MeasureSpec.makeMeasureSpec(popupWidth, View.MeasureSpec.EXACTLY),
            unspecified
        )
        val popupHeight = root.measuredHeight

        popup = PopupWindow(
            root,
            popupWidth,
            LinearLayout.LayoutParams.WRAP_CONTENT,
            true
        ).apply {
            isOutsideTouchable = true
            setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
            elevation = WindowInsetsHelper.dpToPx(context, 8f).toFloat()
        }

        val gapPx = WindowInsetsHelper.dpToPx(context, 4f)
        val location = IntArray(2)
        anchor.getLocationOnScreen(location)
        val anchorX = location[0]
        val anchorY = location[1]

        // Right-align with anchor while keeping popup within screen horizontal margins.
        val desiredScreenX = (anchorX + anchor.width - popupWidth)
            .coerceIn(marginPx, (dm.widthPixels - marginPx - popupWidth).coerceAtLeast(marginPx))
        val xOff = desiredScreenX - anchorX

        val spaceBelow = dm.heightPixels - (anchorY + anchor.height) - marginPx
        val yOff = if (spaceBelow >= popupHeight + gapPx) {
            gapPx
        } else {
            -(anchor.height + popupHeight + gapPx)
        }

        popup.showAsDropDown(anchor, xOff, yOff)
    }

    private fun createCardRoot(context: Context): LinearLayout {
        val pad = WindowInsetsHelper.dpToPx(context, 20f)
        return LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            background = ContextCompat.getDrawable(context, R.drawable.bg_modal_card_white)
            setPadding(pad, pad, pad, pad)
        }
    }

    private fun createTitleView(context: Context, title: String): TextView {
        return TextView(context).apply {
            text = title
            textSize = 17f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(ContextCompat.getColor(context, R.color.text_dark))
        }
    }

    private fun createMessageView(context: Context, message: String, topDp: Float = 8f): TextView {
        return TextView(context).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = WindowInsetsHelper.dpToPx(context, topDp) }
            text = message
            textSize = 13.5f
            setLineSpacing(0f, 1.2f)
            setTextColor(ContextCompat.getColor(context, R.color.text_secondary))
        }
    }

    private fun createButtonRow(context: Context): LinearLayout {
        return LinearLayout(context).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = WindowInsetsHelper.dpToPx(context, 18f) }
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.END or Gravity.CENTER_VERTICAL
        }
    }

    private fun createWrapButtonParams(marginStartPx: Int = 0): LinearLayout.LayoutParams {
        return LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply {
            if (marginStartPx > 0) marginStart = marginStartPx
        }
    }

    private fun createPrimaryButton(
        context: Context,
        label: String,
        isDestructive: Boolean = false
    ): MaterialButton {
        val padH = WindowInsetsHelper.dpToPx(context, 18f)
        val padV = WindowInsetsHelper.dpToPx(context, 8f)
        return MaterialButton(context).apply {
            text = label
            isAllCaps = false
            textSize = 13.5f
            typeface = Typeface.DEFAULT_BOLD
            minWidth = 0
            minimumWidth = 0
            minHeight = WindowInsetsHelper.dpToPx(context, 40f)
            minimumHeight = minHeight
            insetTop = 0
            insetBottom = 0
            setPadding(padH, padV, padH, padV)
            setTextColor(ContextCompat.getColor(context, R.color.on_primary))
            backgroundTintList = ContextCompat.getColorStateList(
                context,
                if (isDestructive) R.color.error else R.color.primary
            )
            cornerRadius = WindowInsetsHelper.dpToPx(context, 8f)
            elevation = 0f
            stateListAnimator = null
        }
    }

    private fun createSecondaryButton(context: Context, label: String): MaterialButton {
        val padH = WindowInsetsHelper.dpToPx(context, 16f)
        val padV = WindowInsetsHelper.dpToPx(context, 8f)
        return MaterialButton(
            context,
            null,
            com.google.android.material.R.attr.materialButtonOutlinedStyle
        ).apply {
            text = label
            isAllCaps = false
            textSize = 13.5f
            typeface = Typeface.DEFAULT_BOLD
            minWidth = 0
            minimumWidth = 0
            minHeight = WindowInsetsHelper.dpToPx(context, 40f)
            minimumHeight = minHeight
            insetTop = 0
            insetBottom = 0
            setPadding(padH, padV, padH, padV)
            setTextColor(ContextCompat.getColor(context, R.color.text_dark))
            strokeColor = ContextCompat.getColorStateList(context, R.color.border_card)
            cornerRadius = WindowInsetsHelper.dpToPx(context, 8f)
            elevation = 0f
            stateListAnimator = null
        }
    }

    private fun createDivider(context: Context): View {
        return View(context).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                WindowInsetsHelper.dpToPx(context, 1f)
            )
            setBackgroundColor(ContextCompat.getColor(context, R.color.divider))
        }
    }

    private fun resolveSelectableItemBackground(context: Context): Int {
        val outValue = TypedValue()
        context.theme.resolveAttribute(android.R.attr.selectableItemBackground, outValue, true)
        return outValue.resourceId
    }

    private fun buildTransparentDialog(context: Context, view: View): AlertDialog {
        return AlertDialog.Builder(context)
            .setView(view)
            .create()
            .apply {
                window?.setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
            }
    }
}
