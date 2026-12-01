import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { PuzzleListCard } from '@/components/puzzles/puzzle-list-card';
import { PrimaryButton, StudentCard, StudentPage } from '@/components/student/student-page';
import { Brand } from '@/constants/brand';
import { themeEmoji } from '@/features/puzzles/difficulty';
import { parseAssignmentBatch } from '@/features/puzzles/parsers';
import { setPlayQueue } from '@/features/puzzles/play-queue';
import type { AssignmentBatchDetail } from '@/features/puzzles/types';
import { ApiError } from '@/features/auth/types';
import { api } from '@/services/api';

function asParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

export default function QuestDetailScreen() {
  const params = useLocalSearchParams<{ batchId: string }>();
  const batchId = asParam(params.batchId) ?? '';

  const [batch, setBatch] = useState<AssignmentBatchDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!batchId) {
      setError('Missing quest id.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const raw = await api.assignments.getBatch(batchId);
      const parsed = parseAssignmentBatch(raw);
      if (!parsed) throw new ApiError('Quest data is incomplete.', 500);
      setBatch(parsed);
    } catch (err) {
      setBatch(null);
      setError(err instanceof ApiError ? err.message : 'Unable to load this quest.');
    } finally {
      setLoading(false);
    }
  }, [batchId]);

  useEffect(() => {
    void load();
  }, [load]);

  const questName = useMemo(() => {
    if (!batch) return 'Quest';
    return batch.theme_name === 'Individual Puzzles' ? 'Puzzle Practice' : batch.theme_name;
  }, [batch]);

  const activePuzzles = useMemo(
    () => (batch?.puzzles ?? []).filter((p) => p.status !== 'unassigned'),
    [batch]
  );

  const percent =
    batch && batch.total_puzzles > 0
      ? Math.round((batch.completed_puzzles / batch.total_puzzles) * 100)
      : 0;

  return (
    <StudentPage title={questName} subtitle="Complete each puzzle in this quest">
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={Brand.gold} />
        </View>
      ) : error || !batch ? (
        <StudentCard style={styles.card}>
          <Text style={styles.error}>{error ?? 'Quest not found.'}</Text>
          <PrimaryButton label="Retry" onPress={() => void load()} />
          <PrimaryButton label="Back to puzzles" onPress={() => router.replace('/puzzles')} />
        </StudentCard>
      ) : (
        <>
          <StudentCard style={styles.header}>
            <Text style={styles.emoji}>{themeEmoji(questName)}</Text>
            <Text style={styles.progress}>
              {batch.completed_puzzles}/{batch.total_puzzles} puzzles conquered
            </Text>
            <View style={styles.barTrack}>
              <View style={[styles.barFill, { width: `${percent}%` }]} />
            </View>
            <Text style={styles.status}>{batch.status.replace('_', ' ')}</Text>
          </StudentCard>

          <View style={styles.list}>
            {activePuzzles.map((puzzle, index) => (
              <PuzzleListCard
                key={puzzle.assignment_id}
                title={`Puzzle ${index + 1}`}
                rating={puzzle.rating}
                themes={puzzle.themes}
                isSolved={puzzle.is_solved}
                attempts={puzzle.attempts}
                onPress={() => {
                  setPlayQueue(
                    activePuzzles.map((item) => ({
                      puzzleId: item.puzzle_id,
                      assignmentRowId: item.assignment_id,
                      isSolved: item.is_solved,
                    })),
                    index,
                    batch.batch_id
                  );
                  router.push(
                    `/puzzles/play/${puzzle.puzzle_id}?assignmentRowId=${encodeURIComponent(puzzle.assignment_id)}&batchId=${encodeURIComponent(batch.batch_id)}` as Href
                  );
                }}
              />
            ))}
          </View>
        </>
      )}
    </StudentPage>
  );
}

const styles = StyleSheet.create({
  center: {
    paddingVertical: 40,
    alignItems: 'center',
  },
  card: {
    gap: 12,
  },
  error: {
    color: Brand.error,
    fontWeight: '600',
  },
  header: {
    gap: 8,
    alignItems: 'flex-start',
  },
  emoji: {
    fontSize: 28,
  },
  progress: {
    color: Brand.navy,
    fontSize: 15,
    fontWeight: '700',
  },
  barTrack: {
    width: '100%',
    height: 8,
    borderRadius: 999,
    backgroundColor: Brand.pageAlt,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    backgroundColor: Brand.gold,
  },
  status: {
    color: Brand.subtitle,
    fontSize: 12,
    textTransform: 'capitalize',
  },
  list: {
    gap: 10,
  },
});
