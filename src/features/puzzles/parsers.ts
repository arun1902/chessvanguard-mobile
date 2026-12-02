import type {
  AssignmentBatchDetail,
  AssignmentBatchPuzzle,
  AssignmentStatus,
  CoachPuzzleTheme,
  PracticePuzzle,
  PuzzleListPage,
  PuzzleThemeOption,
  SharedPuzzleDetail,
  StudentQuestSummary,
  ThemeSelectionPage,
  ThemeSelectionPuzzle,
} from '@/features/puzzles/types';

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

function asBoolean(value: unknown): boolean {
  return value === true || value === 'true' || value === 1;
}

function asStringArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const items = value.filter((item): item is string => typeof item === 'string');
  return items.length ? items : [];
}

function asStatus(value: unknown): AssignmentStatus {
  const allowed: AssignmentStatus[] = [
    'pending',
    'in_progress',
    'completed',
    'overdue',
    'unassigned',
  ];
  return allowed.includes(value as AssignmentStatus)
    ? (value as AssignmentStatus)
    : 'pending';
}

export function parseSharedPuzzle(raw: unknown): SharedPuzzleDetail | null {
  const record = asRecord(raw);
  if (!record) return null;
  const id = asString(record.id);
  const fen = asString(record.fen);
  const moves = asString(record.moves);
  if (!id || !fen || !moves) return null;
  return {
    id,
    lichessId: asString(record.lichess_id ?? record.lichessId),
    fen,
    moves,
    rating: asNumber(record.rating),
    themes: asStringArray(record.themes),
  };
}

export function parseQuestSummaries(raw: unknown): StudentQuestSummary[] {
  const list = Array.isArray(raw) ? raw : asRecord(raw)?.quests;
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => {
      const record = asRecord(item);
      if (!record) return null;
      const batchId = asString(record.batch_id ?? record.batchId);
      if (!batchId) return null;
      return {
        batch_id: batchId,
        quest_name: asString(record.quest_name ?? record.questName, 'Puzzle Quest'),
        total_puzzles: asNumber(record.total_puzzles ?? record.totalPuzzles) ?? 0,
        solved_puzzles: asNumber(record.solved_puzzles ?? record.solvedPuzzles) ?? 0,
        due_date: asString(record.due_date ?? record.dueDate),
        days_left: asNumber(record.days_left ?? record.daysLeft) ?? 0,
        status: asStatus(record.status),
      } satisfies StudentQuestSummary;
    })
    .filter((item): item is StudentQuestSummary => item != null);
}

export function parseAssignmentBatch(raw: unknown): AssignmentBatchDetail | null {
  const record = asRecord(raw);
  if (!record) return null;
  const batchId = asString(record.batch_id ?? record.batchId);
  if (!batchId) return null;

  const puzzlesRaw = Array.isArray(record.puzzles) ? record.puzzles : [];
  const puzzles: AssignmentBatchPuzzle[] = puzzlesRaw
    .map((item) => {
      const puzzle = asRecord(item);
      if (!puzzle) return null;
      const assignmentId = asString(puzzle.assignment_id ?? puzzle.assignmentId);
      const puzzleId = asString(puzzle.puzzle_id ?? puzzle.puzzleId);
      if (!assignmentId || !puzzleId) return null;
      return {
        assignment_id: assignmentId,
        puzzle_id: puzzleId,
        rating: asNumber(puzzle.rating),
        themes: asStringArray(puzzle.themes),
        is_solved: asBoolean(puzzle.is_solved ?? puzzle.isSolved),
        attempts: asNumber(puzzle.attempts) ?? 0,
        status: asStatus(puzzle.status),
      } satisfies AssignmentBatchPuzzle;
    })
    .filter((item): item is AssignmentBatchPuzzle => item != null);

  return {
    batch_id: batchId,
    theme_name: asString(record.theme_name ?? record.themeName, 'Puzzle Practice'),
    due_date: asString(record.due_date ?? record.dueDate),
    total_puzzles: asNumber(record.total_puzzles ?? record.totalPuzzles) ?? puzzles.length,
    completed_puzzles:
      asNumber(record.completed_puzzles ?? record.completedPuzzles) ??
      puzzles.filter((p) => p.is_solved).length,
    status: asStatus(record.status),
    puzzles,
  };
}

export function parsePuzzleListPage(raw: unknown): PuzzleListPage {
  const record = asRecord(raw);
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray(record?.puzzles)
      ? record.puzzles
      : [];

  const puzzles: PracticePuzzle[] = list
    .map((item) => {
      const puzzle = asRecord(item);
      if (!puzzle) return null;
      const id = asString(puzzle.id);
      if (!id) return null;
      return {
        id,
        lichessId: asString(puzzle.lichessId ?? puzzle.lichess_id, id),
        rating: asNumber(puzzle.rating),
        popularity: asNumber(puzzle.popularity),
        themes: asStringArray(puzzle.themes),
        openingTags: asStringArray(puzzle.openingTags ?? puzzle.opening_tags),
        isSolved: asBoolean(puzzle.is_solved ?? puzzle.isSolved),
      } satisfies PracticePuzzle;
    })
    .filter((item): item is PracticePuzzle => item != null);

  return {
    puzzles,
    hasMore: asBoolean(record?.hasMore ?? record?.has_more),
    page: asNumber(record?.page) ?? 1,
  };
}

export function parseThemeOptions(raw: unknown): PuzzleThemeOption[] {
  const list = Array.isArray(raw) ? raw : asRecord(raw)?.themes;
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => {
      const theme = asRecord(item);
      if (!theme) return null;
      const key = asString(theme.key);
      const label = asString(theme.label ?? theme.name ?? key);
      if (!key || !label) return null;
      const themeType = asString(theme.themeType ?? theme.theme_type);
      if (themeType && themeType !== 'system') return null;
      return { key, label } satisfies PuzzleThemeOption;
    })
    .filter((item): item is PuzzleThemeOption => item != null);
}

export function parseCoachThemes(raw: unknown): CoachPuzzleTheme[] {
  const list = Array.isArray(raw) ? raw : asRecord(raw)?.themes;
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => {
      const theme = asRecord(item);
      if (!theme) return null;
      const id = asNumber(theme.id);
      const key = asString(theme.key);
      const label = asString(theme.label ?? theme.name ?? key);
      if (id == null || !key || !label) return null;
      const rawType = asString(theme.themeType ?? theme.theme_type, 'system');
      const themeType: CoachPuzzleTheme['themeType'] =
        rawType === 'custom' ? 'custom' : 'system';
      const ownFlag = theme.is_own ?? theme.isOwn;
      const isOwn =
        typeof ownFlag === 'boolean' ? ownFlag : themeType === 'custom';
      return {
        id,
        key,
        label,
        description: asString(theme.description) || null,
        themeType,
        puzzleCount: asNumber(theme.puzzleCount ?? theme.puzzle_count) ?? 0,
        isOwn,
      } satisfies CoachPuzzleTheme;
    })
    .filter((item): item is CoachPuzzleTheme => item != null);
}

export function parseThemeSelectionPage(raw: unknown): ThemeSelectionPage {
  const record = asRecord(raw);
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray(record?.puzzles)
      ? record.puzzles
      : [];

  const puzzles: ThemeSelectionPuzzle[] = list
    .map((item) => {
      const puzzle = asRecord(item);
      if (!puzzle) return null;
      const id = asString(puzzle.id);
      if (!id) return null;
      return {
        id,
        lichessId: asString(puzzle.lichessId ?? puzzle.lichess_id, id),
        rating: asNumber(puzzle.rating),
        themes: asStringArray(puzzle.themes),
        alreadyInTheme: asBoolean(
          puzzle.alreadyInTheme ?? puzzle.already_in_theme ?? puzzle.inTheme,
        ),
      } satisfies ThemeSelectionPuzzle;
    })
    .filter((item): item is ThemeSelectionPuzzle => item != null);

  return {
    puzzles,
    hasMore: asBoolean(record?.hasMore ?? record?.has_more),
    page: asNumber(record?.page) ?? 1,
  };
}

export function parseCount(raw: unknown): number {
  const record = asRecord(raw);
  return asNumber(record?.count) ?? 0;
}

export function parseWeeklyReport(raw: unknown): Record<string, unknown> | null {
  return asRecord(raw);
}
