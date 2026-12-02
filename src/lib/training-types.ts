export type QuizChoiceForClient = {
  index: number;
  label: string;
};

export type QuizQuestionForClient = {
  questionId: string;
  moduleId: string;
  moduleTitle: string;
  prompt: string;
  choices: QuizChoiceForClient[];
};

export type ActiveQuizSession = {
  attemptId: string;
  startedAt: string;
  questions: QuizQuestionForClient[];
};

export type TrainingModuleResult = {
  moduleId: string;
  title: string;
  correct: number;
  total: number;
};

export type TrainingQuestionResult = {
  questionId: string;
  moduleId: string;
  moduleTitle: string;
  prompt: string;
  selectedAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
  explanation: string;
};

export type TrainingAttemptSummary = {
  id: string;
  courseId: string;
  courseVersion: string;
  repName: string;
  repEmail: string;
  startedAt: string;
  submittedAt: string;
  durationSeconds: number;
  attemptNumber: number;
  passCountToDate: number;
  scoreCorrect: number;
  scoreTotal: number;
  scorePercent: number;
  passPercent: number;
  passed: boolean;
  moduleResults: TrainingModuleResult[];
  questions: TrainingQuestionResult[];
};

export type CourseProgressState = {
  courseId: string;
  courseVersion: string;
  viewedModules: Record<string, boolean>;
  reviewModules: string[];
  attemptsCount: number;
  passesCount: number;
  bestScorePercent: number | null;
  latestAttempt: TrainingAttemptSummary | null;
  attempts: TrainingAttemptSummary[];
  activeQuiz: ActiveQuizSession | null;
};

export type MemberCourseTrainingStatus = {
  courseId: string;
  modulesCompleted: number;
  modulesTotal: number;
  reviewRequired: boolean;
  attemptsCount: number;
  passesCount: number;
  bestScorePercent: number | null;
  latestScorePercent: number | null;
  lastSubmittedAt: string | null;
  passed: boolean;
};

export type MemberTrainingSummary = {
  courses: Record<string, MemberCourseTrainingStatus>;
  certifiedCourses: number;
  totalCourses: number;
  totalAttempts: number;
  totalPasses: number;
  recentAttempts: TrainingAttemptSummary[];
};

export type CourseTopicStat = {
  courseId: string;
  moduleId: string;
  moduleTitle: string;
  correct: number;
  total: number;
  accuracyPercent: number;
};
