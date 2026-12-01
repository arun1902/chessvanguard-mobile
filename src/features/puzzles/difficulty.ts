import type { DifficultyPreset } from '@/features/puzzles/types';

export function difficultyToRatings(difficulty: DifficultyPreset | null): {
  minRating?: number;
  maxRating?: number;
} {
  if (difficulty === 'Easy') return { maxRating: 1199 };
  if (difficulty === 'Medium') return { minRating: 1200, maxRating: 1800 };
  if (difficulty === 'Hard') return { minRating: 1801 };
  return {};
}

export function difficultyFromRating(rating: number | null | undefined): DifficultyPreset | null {
  if (rating == null || !Number.isFinite(rating)) return null;
  if (rating < 1200) return 'Easy';
  if (rating <= 1800) return 'Medium';
  return 'Hard';
}

export function formatThemeLabel(key: string): string {
  return key
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function themeEmoji(questName: string): string {
  const lower = questName.toLowerCase();
  if (/tactic|fork|pin|skewer|discovery|sacrifice|mate|attack/.test(lower)) return '🗡️';
  if (/endgame|king|pawn.?end|opposition|zugzwang/.test(lower)) return '🏰';
  if (/opening|debut/.test(lower)) return '📖';
  if (/defense|defend|hanging/.test(lower)) return '🛡️';
  return '♟️';
}
