package com.fittrack.app

import com.fittrack.app.data.models.ExerciseDto
import com.fittrack.app.ui.aipose.PoseExerciseCatalog
import org.junit.Assert.assertEquals
import org.junit.Test

class PoseExerciseCatalogTest {

    private fun ex(
        id: String,
        name: String,
        equipment: String = "body weight",
        poseRulesKey: String? = null
    ) = ExerciseDto(
        id = id,
        name = name,
        equipment = equipment,
        gifUrl = "https://example.com/$id.gif",
        poseRulesKey = poseRulesKey,
        description = "Canonical test exercise"
    )

    @Test
    fun `mapExercises prefers canonical exercises over machine or plyometric variants`() {
        val items = listOf(
            ex("1", "lever deadlift", equipment = "leverage machine", poseRulesKey = "deadlift"),
            ex("2", "barbell deadlift", equipment = "barbell", poseRulesKey = "deadlift"),
            ex("3", "lever lateral raise", equipment = "leverage machine", poseRulesKey = "lateral_raise"),
            ex("4", "dumbbell lateral raise", equipment = "dumbbell", poseRulesKey = "lateral_raise"),
            ex("5", "biceps leg concentration curl", equipment = "body weight", poseRulesKey = "bicep_curl"),
            ex("6", "dumbbell biceps curl", equipment = "dumbbell", poseRulesKey = "bicep_curl"),
            ex("7", "jump squat", equipment = "body weight", poseRulesKey = "squat"),
            ex("8", "dumbbell squat", equipment = "dumbbell", poseRulesKey = "squat"),
            ex("9", "lunge with jump", equipment = "body weight", poseRulesKey = "lunge"),
            ex("10", "forward lunge (male)", equipment = "body weight", poseRulesKey = "lunge"),
            ex("11", "glute bridge march", equipment = "body weight", poseRulesKey = "glute_bridge"),
            ex("12", "low glute bridge on floor", equipment = "body weight", poseRulesKey = "glute_bridge"),
            ex("13", "power point plank", equipment = "body weight", poseRulesKey = "plank"),
            ex("14", "weighted front plank", equipment = "weighted", poseRulesKey = "plank"),
            ex("15", "3/4 sit-up", equipment = "body weight", poseRulesKey = "situp"),
            ex("16", "sit-up with arms on chest", equipment = "body weight", poseRulesKey = "situp")
        )

        val mapped = PoseExerciseCatalog.mapExercises(items)

        assertEquals("barbell deadlift", mapped["deadlift"]?.name)
        assertEquals("dumbbell lateral raise", mapped["lateral_raise"]?.name)
        assertEquals("dumbbell biceps curl", mapped["bicep_curl"]?.name)
        assertEquals("dumbbell squat", mapped["squat"]?.name)
        assertEquals("forward lunge (male)", mapped["lunge"]?.name)
        assertEquals("low glute bridge on floor", mapped["glute_bridge"]?.name)
        assertEquals("weighted front plank", mapped["plank"]?.name)
        assertEquals("sit-up with arms on chest", mapped["situp"]?.name)
    }
}
