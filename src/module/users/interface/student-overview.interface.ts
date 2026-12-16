export interface LiveContestBanner {
    contestId: string;
    title: string;
    status: 'LIVE' | 'UPCOMING';
    timeLabel: string;
    durationMinutes: number;
    totalQuestions: number;
    negativeMarking: number;
  }
  
  export interface StudentKpis {
    orgRank: number | null;
    totalStudents: number;
    topPercentile: number;
    avgAccuracy: number;
    accuracyDelta: number;
    completedSets: number;
    totalAvailableSets: number;
    activeTestsCount: number;
    planName: string;
    quotaUsed: number;
    quotaLimit: number | null;
  }
  
  export interface ActiveTestProgress {
    testId: string;
    testTitle: string;
    completedSets: number;
    totalSets: number;
    avgAccuracy?: number;
    nextSetTitle?: string;
  }
  
  export interface RecommendedTestSet {
    testId: string;
    testTitle: string;
    setId: string;
    setName: string;
    durationMinutes: number;
    totalQuestions: number;
  }
  
  export interface TestAccuracyStat {
    testId: string;
    testTitle: string;
    accuracy: number;
    attemptsCount: number;
  }
  
  export interface RecentResultSummary {
    attemptId: string;
    testId?: string;
    testTitle?: string;
    setId?: string;
    setName: string;
    mode?: 'PRACTICE' | 'CONTEST';
    score: number;
    maxScore: number;
    accuracy: number;
    attemptNumber: number;
    officialRank?: string | null;
    date: string;
  }
  
  export interface StudentOverviewData {
    liveTest: LiveContestBanner | null;
    kpis: StudentKpis;
    tests: ActiveTestProgress[];
    recommendedSets: RecommendedTestSet[];
    testAccuracies: TestAccuracyStat[];
    recentResults: RecentResultSummary[];
  }