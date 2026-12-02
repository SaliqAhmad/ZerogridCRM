import { describe, expect, it } from "vitest";
import { TRAINING_COURSES } from "./training-courses";
import { drawQuizQuestions, getCourseQuestionPool, gradeQuizAttempt } from "./training-bank.server";

describe("training question banks and grading", () => {
  it("matches expected pool sizes and per-module draw distributions", () => {
    for (const course of TRAINING_COURSES) {
      const pool = getCourseQuestionPool(course.id);
      expect(pool).toHaveLength(course.poolSize);

      const totalDraw = course.modules.reduce((sum, mod) => sum + mod.draw, 0);
      expect(totalDraw).toBe(course.questionsPerAttempt);

      for (const mod of course.modules) {
        const modQuestions = pool.filter((q) => q.moduleId === mod.id);
        expect(modQuestions.length).toBeGreaterThanOrEqual(mod.draw);
      }
    }
  });

  it("draws the exact module distribution and grades pass/fail accurately", () => {
    const course = TRAINING_COURSES[0]!;
    const pool = getCourseQuestionPool(course.id);
    const byId = new Map(pool.map((q) => [q.id, q]));

    const assigned = drawQuizQuestions(course.id);
    expect(assigned).toHaveLength(20);

    // All correct -> 100%, passed
    const allCorrectAnswers: Record<string, number> = {};
    for (const item of assigned) {
      allCorrectAnswers[item.questionId] = byId.get(item.questionId)!.correctIndex;
    }
    const passed = gradeQuizAttempt(course.id, assigned, allCorrectAnswers);
    expect(passed.correct).toBe(20);
    expect(passed.percent).toBe(100);
    expect(passed.passed).toBe(true);
    expect(passed.reviewModules).toEqual([]);

    // 15/20 -> 75%, failed, reviewModules populated
    const failingAnswers = { ...allCorrectAnswers };
    for (const item of assigned.slice(0, 5)) {
      const q = byId.get(item.questionId)!;
      failingAnswers[item.questionId] = (q.correctIndex + 1) % 4;
    }
    const failed = gradeQuizAttempt(course.id, assigned, failingAnswers);
    expect(failed.correct).toBe(15);
    expect(failed.percent).toBe(75);
    expect(failed.passed).toBe(false);
    expect(failed.reviewModules.length).toBeGreaterThan(0);
  });
});
