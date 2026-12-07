package com.fittrack.app.ui.aipose

import com.fittrack.app.data.models.ExerciseDto

data class PoseExerciseOption(
    val key: String,
    val label: String,
    val hint: String,
    val keywords: List<String>,
    val defaultMuscle: String,
    val defaultEquipment: String,
    val defaultSteps: List<String>,
    val preferredNames: List<String> = emptyList()
)

object PoseExerciseCatalog {
    val ALL: List<PoseExerciseOption> = listOf(
        PoseExerciseOption(
            key = "squat",
            label = "Squat",
            hint = "Đứng thẳng trước camera, thấy toàn thân trong khung hình.",
            keywords = listOf("squat"),
            defaultMuscle = "Cơ đùi trước & Cơ mông",
            defaultEquipment = "Trọng lượng cơ thể",
            defaultSteps = listOf(
                "Đứng hai chân rộng bằng vai, mũi chân hơi xoay nhẹ ra ngoài.",
                "Giữ lưng thẳng, đẩy hông ra sau và hạ người xuống cho đến khi đùi song song sàn.",
                "Đẩy gót chân đứng thẳng lên về vị trí ban đầu."
            ),
            preferredNames = listOf(
                "bodyweight squat",
                "air squat",
                "dumbbell squat",
                "barbell back squat",
                "barbell full squat (side pov)"
            )
        ),
        PoseExerciseOption(
            key = "pushup",
            label = "Push-up",
            hint = "Đặt camera nhìn từ bên cạnh để thấy rõ tay, vai và hông.",
            keywords = listOf("push up", "push-up", "pushup"),
            defaultMuscle = "Cơ ngực, vai & tay sau",
            defaultEquipment = "Trọng lượng cơ thể",
            defaultSteps = listOf(
                "Chống hai tay rộng hơn vai, giữ đầu, lưng và gót chân thành một đường thẳng.",
                "Gập khuỷu tay hạ ngực xuống gần sàn, giữ khuỷu khép khoảng 45°.",
                "Đẩy tay nâng thân người trở lại vị trí ban đầu."
            ),
            preferredNames = listOf("push-up", "push up")
        ),
        PoseExerciseOption(
            key = "plank",
            label = "Plank",
            hint = "Đặt camera ngang tầm người từ bên hông.",
            keywords = listOf("plank"),
            defaultMuscle = "Cơ bụng & Core",
            defaultEquipment = "Trọng lượng cơ thể",
            defaultSteps = listOf(
                "Chống cẳng tay vuông góc dưới vai, mũi chân chống xuống sàn.",
                "Siết chặt cơ bụng và mông để giữ lưng thẳng, tránh võng thắt lưng.",
                "Giữ tư thế ổn định và hít thở đều."
            ),
            preferredNames = listOf(
                "front plank",
                "plank",
                "weighted front plank",
                "front plank with twist"
            )
        ),
        PoseExerciseOption(
            key = "lunge",
            label = "Lunge",
            hint = "Quay nghiêng 45°–90°, thấy rõ hai chân và thân trên.",
            keywords = listOf("lunge"),
            defaultMuscle = "Cơ đùi & Cơ mông",
            defaultEquipment = "Trọng lượng cơ thể",
            defaultSteps = listOf(
                "Đứng thẳng, bước một chân lên trước với khoảng cách thoải mái.",
                "Hạ thẳng thân người cho đến khi cả hai gối gập khoảng 90°, gối trước không vượt quá mũi chân.",
                "Đạp chân trước đứng dậy trở về tư thế ban đầu."
            ),
            preferredNames = listOf(
                "forward lunge (male)",
                "walking lunge",
                "dumbbell lunge",
                "barbell lunge"
            )
        ),
        PoseExerciseOption(
            key = "glute_bridge",
            label = "Glute Bridge",
            hint = "Nằm ngửa ngang camera, thấy rõ vai, hông và gối.",
            keywords = listOf("glute bridge", "hip thrust"),
            defaultMuscle = "Cơ mông & Cơ đùi sau",
            defaultEquipment = "Trọng lượng cơ thể",
            defaultSteps = listOf(
                "Nằm ngửa trên thảm, gập gối và đặt hai bàn chân phẳng trên sàn.",
                "Siết chặt cơ mông và cơ bụng, nhấc hông lên tạo đường thẳng từ vai đến gối.",
                "Giữ 1 nhịp ở đỉnh rồi từ từ hạ hông xuống vị trí ban đầu."
            ),
            preferredNames = listOf(
                "low glute bridge on floor",
                "glute bridge",
                "barbell glute bridge"
            )
        ),
        PoseExerciseOption(
            key = "jumping_jack",
            label = "Jumping Jack",
            hint = "Đứng chính diện và lùi xa để thấy cả tay giơ cao và chân.",
            keywords = listOf("jumping jack", "jack jump"),
            defaultMuscle = "Toàn thân & Tim mạch",
            defaultEquipment = "Trọng lượng cơ thể",
            defaultSteps = listOf(
                "Đứng thẳng, hai chân khép và hai tay xuôi theo thân.",
                "Bật nhảy tách rộng hai chân đồng thời vung hai tay lên cao qua đầu.",
                "Bật nhảy thu chân và hạ tay về tư thế ban đầu theo nhịp đều."
            ),
            preferredNames = listOf("jumping jack", "jack jump (male)")
        ),
        PoseExerciseOption(
            key = "mountain_climber",
            label = "Mountain Climber",
            hint = "Quay ngang camera ở tư thế plank cao, thấy toàn thân.",
            keywords = listOf("mountain climber"),
            defaultMuscle = "Cơ bụng, Vai & Tim mạch",
            defaultEquipment = "Trọng lượng cơ thể",
            defaultSteps = listOf(
                "Vào tư thế plank cao, hai tay chống thẳng ngay dưới vai.",
                "Co nhanh một đầu gối về phía ngực trong khi giữ lưng và hông ổn định.",
                "Đổi chân liên tục theo nhịp kiểm soát."
            ),
            preferredNames = listOf("mountain climber")
        ),
        PoseExerciseOption(
            key = "wall_sit",
            label = "Wall Sit",
            hint = "Quay ngang khi dựa lưng vào tường, thấy rõ hông, gối, cổ chân.",
            keywords = listOf("wall sit", "wall-sit", "march sit (wall)"),
            defaultMuscle = "Cơ đùi trước",
            defaultEquipment = "Trọng lượng cơ thể",
            defaultSteps = listOf(
                "Đứng tựa lưng phẳng vào tường, hai chân bước lên trước rộng bằng vai.",
                "Trượt lưng xuống tường cho đến khi đùi song song sàn và gối gập 90°.",
                "Giữ lưng áp sát tường và duy trì tư thế."
            ),
            preferredNames = listOf("wall sit", "wall-sit", "march sit (wall)")
        ),
        PoseExerciseOption(
            key = "bicep_curl",
            label = "Bicep Curl",
            hint = "Đứng hơi nghiêng hoặc chính diện, thấy rõ vai, khuỷu, cổ tay.",
            keywords = listOf("bicep curl", "hammer curl", "barbell curl", "dumbbell curl"),
            defaultMuscle = "Cơ tay trước (Biceps)",
            defaultEquipment = "Tạ đơn / Tạ đòn",
            defaultSteps = listOf(
                "Đứng thẳng, hai tay cầm tạ buông xuôi, khuỷu tay khép sát thân người.",
                "Cuốn tạ lên về phía vai bằng cơ tay trước, giữ cố định phần khuỷu tay.",
                "Hạ tạ xuống chậm có kiểm soát về vị trí ban đầu."
            ),
            preferredNames = listOf(
                "dumbbell biceps curl",
                "dumbbell standing biceps curl",
                "barbell curl",
                "dumbbell alternate biceps curl"
            )
        ),
        PoseExerciseOption(
            key = "shoulder_press",
            label = "Shoulder Press",
            hint = "Đứng chính diện, chừa khoảng trống phía trên đầu.",
            keywords = listOf("shoulder press", "overhead press", "military press"),
            defaultMuscle = "Cơ vai & Tay sau",
            defaultEquipment = "Tạ đơn / Tạ đòn",
            defaultSteps = listOf(
                "Giữ tạ ngang tầm vai, lưng thẳng và siết nhẹ cơ bụng.",
                "Đẩy tạ thẳng lên cao qua đầu nhưng không khóa cứng khớp khuỷu.",
                "Hạ tạ có kiểm soát trở về ngang vai."
            ),
            preferredNames = listOf(
                "dumbbell standing overhead press",
                "dumbbell seated shoulder press",
                "barbell seated overhead press",
                "barbell standing wide military press"
            )
        ),
        PoseExerciseOption(
            key = "deadlift",
            label = "Deadlift",
            hint = "Đứng ngang 90° so với camera để kiểm tra trục lưng.",
            keywords = listOf("deadlift"),
            defaultMuscle = "Cơ đùi sau, Mông & Lưng dưới",
            defaultEquipment = "Tạ đòn / Tạ đơn",
            defaultSteps = listOf(
                "Đứng rộng bằng hông, giữ lưng thẳng tự nhiên và đẩy hông ra sau để gập người.",
                "Nắm thanh tạ sát ống chân, siết chặt cơ lưng và cơ cốt lõi.",
                "Đạp sàn đẩy hông về trước để đứng thẳng lên, sau đó hạ tạ theo quỹ đạo ngược lại."
            ),
            preferredNames = listOf("barbell deadlift", "dumbbell deadlift")
        ),
        PoseExerciseOption(
            key = "situp",
            label = "Sit-up",
            hint = "Nằm nghiêng ngang camera, thấy đầu, vai, hông và gối.",
            keywords = listOf("sit up", "sit-up", "situp", "crunch"),
            defaultMuscle = "Cơ bụng",
            defaultEquipment = "Trọng lượng cơ thể",
            defaultSteps = listOf(
                "Nằm ngửa trên thảm, gập gối và đặt hai bàn chân trên sàn.",
                "Đặt nhẹ tay sau đầu hoặc trước ngực, gập thân trên lên bằng cơ bụng.",
                "Từ từ hạ lưng xuống có kiểm soát về vị trí ban đầu."
            ),
            preferredNames = listOf(
                "sit-up with arms on chest",
                "sit-up v. 2",
                "arms overhead full sit-up (male)"
            )
        ),
        PoseExerciseOption(
            key = "lateral_raise",
            label = "Lateral Raise",
            hint = "Đứng chính diện, đảm bảo đủ chiều ngang hai sải tay.",
            keywords = listOf("lateral raise", "side raise"),
            defaultMuscle = "Cơ vai giữa",
            defaultEquipment = "Tạ đơn",
            defaultSteps = listOf(
                "Đứng thẳng, hai tay cầm tạ đặt hai bên hông, khuỷu tay hơi gập nhẹ.",
                "Nâng hai tay sang ngang lên tới tầm vai, tránh nhún cầu vai.",
                "Hạ tạ xuống chậm có kiểm soát."
            ),
            preferredNames = listOf("dumbbell lateral raise")
        )
    )

    private val byKey = ALL.associateBy { it.key }
    private val exoticModifiers = listOf(
        "band", "bosu", "archer", "one arm", "single arm", "single leg",
        "swiss ball", "stability ball", "cable", "smith", "kettlebell", "suspended",
        "decline", "cross body", "lever", "leverage", "jump", "plyo", "clap",
        "march", "power point", "concentration", "arnold", "3/4", "quarter", "half",
        "split", "sissy", "potty", "curtsey", "curtsy", "side", "reverse",
        "kneeling", "jackknife", "jack knife", "twisting", "incline", "rear",
        "landmine", "assisted", "leg", "wrist", "stork", "waiter"
    )

    fun findOption(key: String): PoseExerciseOption =
        byKey[key] ?: ALL.first()

    private fun scoreCandidate(optKey: String, ex: ExerciseDto): Int {
        var score = 0
        if (!ex.gifUrl.isNullOrBlank() || !ex.thumbnailUrl.isNullOrBlank()) score += 100
        if (ex.instructions.isNotEmpty() || !ex.description.isNullOrBlank()) score += 20
        val rule = ex.poseRulesKey?.lowercase()?.removeSuffix("_v1")
        if (rule == optKey) score += 15

        val name = ex.name.lowercase().trim()
        val equip = ex.equipment.orEmpty().lowercase()
        val opt = byKey[optKey]
        val prefIdx = opt?.preferredNames?.indexOf(name) ?: -1
        if (prefIdx >= 0) {
            score += 80 - prefIdx * 10
        }
        if (equip.contains("body weight") || equip.contains("trọng lượng cơ thể")) {
            score += 4
        }
        if (prefIdx < 0) {
            for (mod in exoticModifiers) {
                if (name.contains(mod)) score -= 14
            }
        }
        if (name == optKey.replace('_', ' ') || name == optKey.replace('_', '-')) score += 15
        score -= (name.length / 4).coerceAtMost(20)
        return score
    }

    fun mapExercises(items: List<ExerciseDto>): Map<String, ExerciseDto> {
        val map = mutableMapOf<String, ExerciseDto>()
        val bestScores = mutableMapOf<String, Int>()

        fun consider(key: String, ex: ExerciseDto) {
            val sc = scoreCandidate(key, ex)
            val prev = bestScores[key]
            if (prev == null || sc > prev) {
                bestScores[key] = sc
                map[key] = ex
            }
        }

        for (ex in items) {
            val key = ex.poseRulesKey?.lowercase()?.removeSuffix("_v1")
            if (key != null && byKey.containsKey(key)) {
                consider(key, ex)
            }
            val name = ex.name.lowercase()
            for (opt in ALL) {
                if (opt.keywords.any { name.contains(it) }) {
                    consider(opt.key, ex)
                    break
                }
            }
        }
        return map
    }

    fun mapExerciseIds(items: List<ExerciseDto>): Map<String, String> =
        mapExercises(items).mapValues { it.value.id }
}
