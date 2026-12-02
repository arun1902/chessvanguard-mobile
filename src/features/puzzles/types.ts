export type AssignmentStatus = 'pending' | 'in_progress' | 'completed' | 'overdue' | 'unassigned';

export type SharedPuzzleDetail = {
  id: string;
  lichessId: string;
  fen: string;
  moves: string;
  rating: number | null;
  themes: string[] | null;
};

export type StudentQuestSummary = {
  batch_id: string;
  quest_name: string;
  total_puzzles: number;
  solved_puzzles: number;
  due_date: string;
  days_left: number;
  status: AssignmentStatus;
};

export type AssignmentBatchPuzzle = {
  assignment_id: string;
  puzzle_id: string;
  rating: number | null;
  themes: string[] | null;
  is_solved: boolean;
  attempts: number;
  status: AssignmentStatus;
};

export type AssignmentBatchDetail = {
  batch_id: string;
  theme_name: string;
  due_date: string;
  total_puzzles: number;
  completed_puzzles: number;
  status: AssignmentStatus;
  puzzles: AssignmentBatchPuzzle[];
};

export type PracticePuzzle = {
  id: string;
  lichessId: string;
  rating: number | null;
  popularity: number | null;
  themes: string[] | null;
  openingTags: string[] | null;
  isSolved: boolean;
};

export type PuzzleListPage = {
  puzzles: PracticePuzzle[];
  hasMore: boolean;
  page: number;
};

export type PuzzleThemeOption = {
  key: string;
  label: string;
};

export type CoachPuzzleTheme = {
  id: number;
  key: string;
  label: string;
  description: string | null;
  themeType: 'system' | 'custom';
  puzzleCount: number;
  isOwn: boolean;
};

export type ThemeSelectionPuzzle = {
  id: string;
  lichessId: string;
  rating: number | null;
  themes: string[] | null;
  alreadyInTheme: boolean;
};

export type ThemeSelectionPage = {
  puzzles: ThemeSelectionPuzzle[];
  hasMore: boolean;
  page: number;
};

export type PuzzleQueueItem = {
  puzzleId: string;
  assignmentRowId?: string;
  isSolved?: boolean;
};

export type DifficultyPreset = 'Easy' | 'Medium' | 'Hard';
