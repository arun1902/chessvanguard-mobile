import { SymbolView } from 'expo-symbols';
import { router, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { PuzzleListCard } from '@/components/puzzles/puzzle-list-card';
import { PrimaryButton, StudentCard, StudentPage } from '@/components/student/student-page';
import { Brand } from '@/constants/brand';
import { ApiError } from '@/features/auth/types';
import { themeEmoji } from '@/features/puzzles/difficulty';
import { parseAssignmentBatch } from '@/features/puzzles/parsers';
import { setPlayQueue } from '@/features/puzzles/play-queue';
import type { AssignmentBatchDetail, AssignmentBatchPuzzle } from '@/features/puzzles/types';
import { api } from '@/services/api';

function asParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function formatDueDate(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function statusLabel(status: string): string {
  return status.replace(/_/g, ' ');
}

export default function QuestDetailScreen() {
  const params = useLocalSearchParams<{ batchId: string }>();
  const batchId = asParam(params.batchId) ?? '';

  const [batch, setBatch] = useState<AssignmentBatchDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasLoadedRef = useRef(false);

  const load = useCallback(async (soft = false) => {
    if (!batchId) {
      setError('Missing quest id.');
      setLoading(false);
      return;
    }
    if (soft) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const raw = await api.assignments.getBatch(batchId);
      const parsed = parseAssignmentBatch(raw);
      if (!parsed) throw new ApiError('Quest data is incomplete.', 500);
      setBatch(parsed);
      hasLoadedRef.current = true;
    } catch (err) {
      setBatch(null);
      setError(err instanceof ApiError ? err.message : 'Unable to load this quest.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [batchId]);

  useFocusEffect(
    useCallback(() => {
      void (async () => {
        await load(hasLoadedRef.current);
      })();
    }, [load])
  );

  const questName = useMemo(() => {
    if (!batch) return 'Quest';
    return batch.theme_name === 'Individual Puzzles' ? 'Puzzle Practice' : batch.theme_name;
  }, [batch]);

  const activePuzzles = useMemo(
    () => (batch?.puzzles ?? []).filter((p) => p.status !== 'unassigned'),
    [batch]
  );

  const nextIndex = useMemo(
    () => activePuzzles.findIndex((puzzle) => !puzzle.is_solved),
    [activePuzzles]
  );

  const percent =
    batch && batch.total_puzzles > 0
      ? Math.min(100, Math.round((batch.completed_puzzles / batch.total_puzzles) * 100))
      : 0;

  const dueLabel = formatDueDate(batch?.due_date ?? '');
  const allDone = Boolean(batch && activePuzzles.length > 0 && nextIndex < 0);

  const openPuzzle = useCallback(
    (puzzle: AssignmentBatchPuzzle, index: number) => {
      if (!batch) return;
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
        (`/puzzles/play/${puzzle.puzzle_id}?assignmentRowId=${encodeURIComponent(
          puzzle.assignment_id
        )}&batchId=${encodeURIComponent(batch.batch_id)}`) as Href
      );
    },
    [activePuzzles, batch]
  );

  const continueQuest = useCallback(() => {
    if (nextIndex < 0 || !activePuzzles[nextIndex]) return;
    openPuzzle(activePuzzles[nextIndex], nextIndex);
  }, [activePuzzles, nextIndex, openPuzzle]);

  return (
    <StudentPage title={questName} subtitle="Complete each puzzle in this quest">
      {loading && !batch ? (
        <View style={styles.center}>
          <ActivityIndicator color={Brand.gold} />
          <Text style={styles.muted}>Loading quest…</Text>
        </View>
      ) : error || !batch ? (
        <StudentCard style={styles.card}>
          <Text style={styles.error}>{error ?? 'Quest not found.'}</Text>
          <PrimaryButton label="Retry" onPress={() => void load(false)} />
          <PrimaryButton label="Back to puzzles" onPress={() => router.replace('/puzzles')} />
        </StudentCard>
      ) : (
        <>
          <StudentCard style={styles.hero}>
            <View style={styles.heroTop}>
              <View style={styles.heroIcon}>
                <Text style={styles.emoji}>{themeEmoji(questName)}</Text>
              </View>
              <View style={styles.heroCopy}>
                <Text style={styles.heroTitle} numberOfLines={2}>
                  {questName}
                </Text>
                <Text style={styles.heroSubtitle}>
                  {batch.completed_puzzles} of {batch.total_puzzles} puzzles conquered
                </Text>
              </View>
              <View style={styles.percentBadge}>
                <Text style={styles.percentValue}>{percent}%</Text>
              </View>
            </View>

            <View style={styles.barTrack}>
              <View style={[styles.barFill, { width: `${percent}%` }]} />
            </View>

            <View style={styles.metaRow}>
              <View style={styles.metaChip}>
                <SymbolView
                  name={{ ios: 'flag.fill', android: 'flag', web: 'flag' }}
                  size={13}
                  tintColor={Brand.navySoft}
                />
                <Text style={styles.metaChipText}>{statusLabel(batch.status)}</Text>
              </View>
              {dueLabel ? (
                <View style={styles.metaChip}>
                  <SymbolView
                    name={{ ios: 'calendar', android: 'calendar_today', web: 'calendar_today' }}
                    size={13}
                    tintColor={Brand.navySoft}
                  />
                  <Text style={styles.metaChipText}>Due {dueLabel}</Text>
                </View>
              ) : null}
              {refreshing ? <ActivityIndicator color={Brand.gold} size="small" /> : null}
            </View>

            {allDone ? (
              <View style={styles.doneBanner}>
                <SymbolView
                  name={{ ios: 'checkmark.seal.fill', android: 'verified', web: 'verified' }}
                  size={18}
                  tintColor="#15803D"
                />
                <Text style={styles.doneText}>Quest complete — great work!</Text>
              </View>
            ) : (
              <Pressable
                onPress={continueQuest}
                style={({ pressed }) => [styles.continueBtn, pressed ? styles.continuePressed : null]}
                accessibilityRole="button"
                accessibilityLabel="Continue quest">
                <Text style={styles.continueText}>
                  {nextIndex === 0 ? 'Start quest' : 'Continue quest'}
                </Text>
                <SymbolView
                  name={{ ios: 'play.fill', android: 'play_arrow', web: 'play_arrow' }}
                  size={16}
                  tintColor={Brand.white}
                />
              </Pressable>
            )}
          </StudentCard>

          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Puzzles</Text>
            <Text style={styles.sectionCount}>{activePuzzles.length}</Text>
          </View>

          {activePuzzles.length === 0 ? (
            <StudentCard style={styles.card}>
              <Text style={styles.muted}>No puzzles in this quest yet.</Text>
              <PrimaryButton label="Back to puzzles" onPress={() => router.replace('/puzzles')} />
            </StudentCard>
          ) : (
            <View style={styles.list}>
              {activePuzzles.map((puzzle, index) => (
                <PuzzleListCard
                  key={puzzle.assignment_id}
                  index={index + 1}
                  title={`Puzzle ${index + 1}`}
                  rating={puzzle.rating}
                  themes={puzzle.themes}
                  isSolved={puzzle.is_solved}
                  attempts={puzzle.attempts}
                  isNext={index === nextIndex}
                  onPress={() => openPuzzle(puzzle, index)}
                />
              ))}
            </View>
          )}

          <Pressable
            onPress={() => router.replace('/puzzles')}
            style={styles.backLink}
            accessibilityRole="button"
            accessibilityLabel="Back to all quests">
            <SymbolView
              name={{ ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' }}
              size={14}
              tintColor={Brand.subtitle}
            />
            <Text style={styles.backLinkText}>All quests</Text>
          </Pressable>
        </>
      )}
    </StudentPage>
  );
}

const styles = StyleSheet.create({
  center: {
    paddingVertical: 48,
    alignItems: 'center',
    gap: 10,
  },
  muted: {
    color: Brand.subtitle,
    fontSize: 13,
  },
  card: {
    gap: 12,
  },
  error: {
    color: Brand.error,
    fontWeight: '700',
  },
  hero: {
    gap: 14,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  heroIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFF8E7',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  emoji: {
    fontSize: 24,
  },
  heroCopy: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  heroTitle: {
    color: Brand.navy,
    fontSize: 17,
    fontWeight: '800',
  },
  heroSubtitle: {
    color: Brand.subtitle,
    fontSize: 13,
  },
  percentBadge: {
    minWidth: 52,
    height: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.navy,
  },
  percentValue: {
    color: Brand.white,
    fontSize: 15,
    fontWeight: '800',
  },
  barTrack: {
    width: '100%',
    height: 10,
    borderRadius: 999,
    backgroundColor: Brand.pageAlt,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: Brand.gold,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    alignItems: 'center',
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.inputBackground,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  metaChipText: {
    color: Brand.navySoft,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'capitalize',
  },
  continueBtn: {
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: Brand.gold,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  continuePressed: {
    opacity: 0.92,
  },
  continueText: {
    color: Brand.white,
    fontSize: 15,
    fontWeight: '800',
  },
  doneBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#86EFAC',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  doneText: {
    color: '#15803D',
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  sectionTitle: {
    color: Brand.navy,
    fontSize: 16,
    fontWeight: '800',
  },
  sectionCount: {
    color: Brand.subtitle,
    fontSize: 13,
    fontWeight: '700',
  },
  list: {
    gap: 10,
  },
  backLink: {
    marginTop: 8,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 8,
  },
  backLinkText: {
    color: Brand.subtitle,
    fontSize: 13,
    fontWeight: '700',
  },
});
