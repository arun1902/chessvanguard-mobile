import { router, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { PuzzleListCard } from '@/components/puzzles/puzzle-list-card';
import { OptionSheet, SelectField } from '@/components/student/option-sheet';
import { PrimaryButton, StudentCard, StudentPage } from '@/components/student/student-page';
import { Brand } from '@/constants/brand';
import { useAuth } from '@/features/auth/session';
import { difficultyToRatings, themeEmoji } from '@/features/puzzles/difficulty';
import {
  parseCount,
  parsePuzzleListPage,
  parseQuestSummaries,
  parseThemeOptions,
  parseWeeklyReport,
} from '@/features/puzzles/parsers';
import type {
  DifficultyPreset,
  PracticePuzzle,
  PuzzleThemeOption,
  StudentQuestSummary,
} from '@/features/puzzles/types';
import { api } from '@/services/api';

const TABS = ['My Quests', 'Practice Grounds'] as const;
const VIEW_OPTIONS = ['Student', 'Parent'] as const;
const DIFFICULTIES: DifficultyPreset[] = ['Easy', 'Medium', 'Hard'];

function tabFromParam(value: string | string[] | undefined): (typeof TABS)[number] {
  const raw = Array.isArray(value) ? value[0] : value;
  const normalized = (raw ?? '').toLowerCase();
  if (normalized === 'practice' || normalized === 'practice-grounds') return 'Practice Grounds';
  return 'My Quests';
}

export default function PuzzlesScreen() {
  const { user } = useAuth();
  const params = useLocalSearchParams<{ tab?: string }>();
  const studentId = user?.id;
  // Website-style sync: /puzzles?tab=practice | quests
  const activeTab = tabFromParam(params.tab);
  const [viewAs, setViewAs] = useState<(typeof VIEW_OPTIONS)[number]>('Student');

  const [quests, setQuests] = useState<StudentQuestSummary[]>([]);
  const [questsLoading, setQuestsLoading] = useState(true);
  const [questsError, setQuestsError] = useState<string | null>(null);

  const [weekly, setWeekly] = useState<Record<string, unknown> | null>(null);
  const [weeklyLoading, setWeeklyLoading] = useState(true);

  const [themes, setThemes] = useState<PuzzleThemeOption[]>([]);
  const [skill, setSkill] = useState('All skills');
  const [skillKey, setSkillKey] = useState<string | null>(null);
  const [difficulty, setDifficulty] = useState<DifficultyPreset | null>(null);
  const [skillSheetOpen, setSkillSheetOpen] = useState(false);

  const [practicePuzzles, setPracticePuzzles] = useState<PracticePuzzle[]>([]);
  const [practiceLoading, setPracticeLoading] = useState(false);
  const [practiceError, setPracticeError] = useState<string | null>(null);
  const [practicePage, setPracticePage] = useState(1);
  const [practiceHasMore, setPracticeHasMore] = useState(false);
  const [trainingCount, setTrainingCount] = useState(0);
  const [searched, setSearched] = useState(false);

  const isPractice = activeTab === 'Practice Grounds';
  const isParentView = viewAs === 'Parent';

  const hasLoadedRef = useRef(false);

  const loadQuests = useCallback(async (soft = false) => {
    if (!studentId) return;
    if (!soft) {
      setQuestsLoading(true);
      setQuestsError(null);
    }
    try {
      const raw = await api.students.getQuests(studentId);
      setQuests(parseQuestSummaries(raw));
    } catch {
      if (!soft) {
        setQuests([]);
        setQuestsError('Unable to load quests right now.');
      }
    } finally {
      setQuestsLoading(false);
    }
  }, [studentId]);

  const loadWeekly = useCallback(async (soft = false) => {
    if (!studentId) return;
    if (!soft) setWeeklyLoading(true);
    try {
      const raw = await api.students.getWeeklyReport(studentId, {
        view: viewAs === 'Parent' ? 'parent' : undefined,
      });
      setWeekly(parseWeeklyReport(raw));
    } catch {
      if (!soft) setWeekly(null);
    } finally {
      setWeeklyLoading(false);
    }
  }, [studentId, viewAs]);

  const loadThemesAndCount = useCallback(async () => {
    try {
      const [themeRaw, countRaw] = await Promise.all([
        api.themes.list(),
        api.puzzles.getTrainingCount(),
      ]);
      setThemes(parseThemeOptions(themeRaw));
      setTrainingCount(parseCount(countRaw));
    } catch {
      setThemes([]);
    }
  }, []);

  // Refresh progress whenever this screen is shown (e.g. after solving puzzles).
  useFocusEffect(
    useCallback(() => {
      void (async () => {
        const soft = hasLoadedRef.current;
        await Promise.all([
          loadQuests(soft),
          loadWeekly(soft),
          soft ? Promise.resolve() : loadThemesAndCount(),
        ]);
        hasLoadedRef.current = true;
      })();
    }, [loadQuests, loadWeekly, loadThemesAndCount])
  );

  const selectTab = useCallback((tab: (typeof TABS)[number]) => {
    router.setParams({
      tab: tab === 'Practice Grounds' ? 'practice' : 'quests',
    });
  }, []);

  const searchPractice = useCallback(
    async (page = 1, append = false) => {
      setPracticeLoading(true);
      setPracticeError(null);
      setSearched(true);
      try {
        const ratings = difficultyToRatings(difficulty);
        const raw = await api.puzzles.list({
          theme: skillKey ?? undefined,
          minRating: ratings.minRating,
          maxRating: ratings.maxRating,
          page,
          limit: 24,
        });
        const parsed = parsePuzzleListPage(raw);
        setPracticePuzzles((prev) => (append ? [...prev, ...parsed.puzzles] : parsed.puzzles));
        setPracticeHasMore(parsed.hasMore);
        setPracticePage(parsed.page);
      } catch {
        if (!append) setPracticePuzzles([]);
        setPracticeError('Unable to load practice puzzles.');
      } finally {
        setPracticeLoading(false);
      }
    },
    [difficulty, skillKey]
  );

  const skillOptions = useMemo(
    () => ['All skills', ...themes.map((theme) => theme.label)],
    [themes]
  );

  const parentStats = useMemo(() => {
    const assigned = Number(weekly?.assigned_this_week ?? 0);
    const completed = Number(weekly?.completed_this_week ?? 0);
    const completion = Number(weekly?.completion_percent ?? 0);
    const days = Number(weekly?.days_practiced ?? 0);
    return [
      { label: 'Assigned', value: String(assigned) },
      {
        label: 'Completed',
        value: String(completed),
        hint: `${completion}% Success`,
      },
      { label: 'Completion', value: `${completion}%` },
      { label: 'Days Practiced', value: String(days) },
    ];
  }, [weekly]);

  return (
    <StudentPage title="Puzzle Quests" subtitle="Conquer your quests and level up your tactics!">
      <View style={styles.tabs}>
        {TABS.map((tab) => {
          const active = tab === activeTab;
          return (
            <Pressable
              key={tab}
              onPress={() => selectTab(tab)}
              style={[styles.tab, active ? styles.tabActive : null]}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}>
              <Text style={[styles.tabText, active ? styles.tabTextActive : null]}>{tab}</Text>
            </Pressable>
          );
        })}
      </View>

      {!isPractice ? (
        <View style={styles.viewAsRow}>
          <Text style={styles.viewAsLabel}>View as</Text>
          <View style={styles.viewAsToggle}>
            {VIEW_OPTIONS.map((option) => {
              const active = option === viewAs;
              return (
                <Pressable
                  key={option}
                  onPress={() => setViewAs(option)}
                  style={[styles.viewAsChip, active ? styles.viewAsChipActive : null]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}>
                  <Text style={[styles.viewAsChipText, active ? styles.viewAsChipTextActive : null]}>
                    {option}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {isPractice ? (
        <>
          <StudentCard style={styles.practiceHeader}>
            <Text style={styles.practiceTitle}>
              Practice Grounds – Sharpen your skills, solve any puzzle, anytime!
            </Text>
            <View style={styles.solvedChip}>
              <Text style={styles.solvedText}>Training Puzzles Solved: {trainingCount}</Text>
            </View>
          </StudentCard>

          <StudentCard style={styles.filterCard}>
            <SelectField label="Skill" value={skill} onPress={() => setSkillSheetOpen(true)} />
            <View style={styles.difficultyRow}>
              {DIFFICULTIES.map((level) => {
                const active = difficulty === level;
                return (
                  <Pressable
                    key={level}
                    onPress={() => setDifficulty(active ? null : level)}
                    style={[styles.diffChip, active ? styles.diffChipActive : null]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}>
                    <Text style={[styles.diffText, active ? styles.diffTextActive : null]}>
                      {level}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <PrimaryButton
              label={practiceLoading ? 'Searching…' : 'Search'}
              onPress={() => void searchPractice(1, false)}
            />
          </StudentCard>

          {practiceLoading && practicePuzzles.length === 0 ? (
            <ActivityIndicator color={Brand.gold} style={{ marginTop: 16 }} />
          ) : null}
          {practiceError ? <Text style={styles.error}>{practiceError}</Text> : null}
          {!practiceLoading && searched && practicePuzzles.length === 0 ? (
            <Text style={styles.emptyPractice}>
              No puzzles match those filters – try another skill or difficulty!
            </Text>
          ) : null}

          <View style={styles.list}>
            {practicePuzzles.map((puzzle) => (
              <PuzzleListCard
                key={puzzle.id}
                rating={puzzle.rating}
                themes={puzzle.themes}
                isSolved={puzzle.isSolved}
                onPress={() =>
                  router.push(`/puzzles/play/${puzzle.id}?mode=practice` as Href)
                }
              />
            ))}
          </View>

          {practiceHasMore ? (
            <PrimaryButton
              label={practiceLoading ? 'Loading…' : 'Load more'}
              onPress={() => void searchPractice(practicePage + 1, true)}
            />
          ) : null}
        </>
      ) : (
        <>
          <StudentCard style={styles.reportCard}>
            <Text style={styles.reportTitle}>🔥 THIS WEEK&apos;S BATTLE REPORT</Text>
            {weeklyLoading ? (
              <ActivityIndicator color={Brand.gold} />
            ) : isParentView ? (
              <View style={styles.statsGrid}>
                {parentStats.map((stat) => (
                  <View key={stat.label} style={styles.stat}>
                    <Text style={styles.statLabel}>{stat.label}</Text>
                    <Text style={styles.statValue}>{stat.value}</Text>
                    {stat.hint ? <Text style={styles.statHint}>{stat.hint}</Text> : null}
                  </View>
                ))}
              </View>
            ) : (
              <View style={styles.statsGrid}>
                <View style={styles.stat}>
                  <Text style={styles.statLabel}>Puzzles Conquered</Text>
                  <Text style={styles.statValue}>{String(weekly?.puzzles_solved ?? 0)}</Text>
                </View>
                <View style={styles.stat}>
                  <Text style={styles.statLabel}>Active Days</Text>
                  <Text style={styles.statValue}>{String(weekly?.active_days ?? 0)}</Text>
                </View>
                <View style={styles.stat}>
                  <Text style={styles.statLabel}>Current Streak</Text>
                  <Text style={styles.statValue}>{String(weekly?.current_streak ?? 0)} days</Text>
                </View>
                <View style={styles.stat}>
                  <Text style={styles.statLabel}>Longest Streak</Text>
                  <Text style={styles.statValue}>{String(weekly?.longest_streak ?? 0)} days</Text>
                </View>
              </View>
            )}
          </StudentCard>

          {questsLoading ? (
            <ActivityIndicator color={Brand.gold} style={{ marginTop: 20 }} />
          ) : questsError ? (
            <StudentCard style={styles.questCard}>
              <Text style={styles.error}>{questsError}</Text>
              <PrimaryButton label="Retry" onPress={() => void loadQuests()} />
            </StudentCard>
          ) : quests.length === 0 ? (
            <StudentCard style={styles.questCard}>
              <Text style={styles.pawn}>♟</Text>
              <Text style={styles.pawnName}>Pawn Pete</Text>
              <Text style={styles.questBubble}>
                No active quests right now — check back after your next class!
              </Text>
              <PrimaryButton label="Back to Dashboard" onPress={() => router.replace('/dashboard')} />
            </StudentCard>
          ) : (
            <View style={styles.list}>
              {quests.map((quest) => {
                const percent =
                  quest.total_puzzles > 0
                    ? Math.round((quest.solved_puzzles / quest.total_puzzles) * 100)
                    : 0;
                const done = quest.total_puzzles > 0 && quest.solved_puzzles >= quest.total_puzzles;
                const overdue = quest.status === 'overdue' || quest.days_left < 0;
                return (
                  <Pressable
                    key={quest.batch_id}
                    onPress={() => router.push(`/puzzles/quest/${quest.batch_id}` as Href)}
                    style={({ pressed }) => [
                      styles.questPressable,
                      pressed ? styles.questPressed : null,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={`Open quest ${quest.quest_name}`}>
                    <StudentCard style={styles.questItem}>
                      <View style={styles.questTop}>
                        <View style={styles.questEmojiWrap}>
                          <Text style={styles.questEmoji}>{themeEmoji(quest.quest_name)}</Text>
                        </View>
                        <View style={styles.questCopy}>
                          <Text style={styles.questName} numberOfLines={2}>
                            {quest.quest_name}
                          </Text>
                          <Text style={styles.questMeta}>
                            {quest.solved_puzzles}/{quest.total_puzzles} puzzles
                            {done
                              ? ' · Complete'
                              : overdue
                                ? ' · Overdue'
                                : ` · ${quest.days_left} day${quest.days_left === 1 ? '' : 's'} left`}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.questPercent,
                            done ? styles.questPercentDone : null,
                            overdue && !done ? styles.questPercentOverdue : null,
                          ]}>
                          <Text style={styles.questPercentText}>{percent}%</Text>
                        </View>
                      </View>
                      <View style={styles.barTrack}>
                        <View
                          style={[
                            styles.barFill,
                            { width: `${percent}%` },
                            done ? styles.barFillDone : null,
                            overdue && !done ? styles.barFillOverdue : null,
                          ]}
                        />
                      </View>
                      <Text style={styles.questAction}>
                        {done ? 'Review quest' : quest.solved_puzzles > 0 ? 'Continue' : 'Start'}
                      </Text>
                    </StudentCard>
                  </Pressable>
                );
              })}
            </View>
          )}
        </>
      )}

      <OptionSheet
        visible={skillSheetOpen}
        title="Skill"
        options={skillOptions}
        selected={skill}
        onSelect={(label) => {
          setSkill(label);
          if (label === 'All skills') {
            setSkillKey(null);
            return;
          }
          const match = themes.find((theme) => theme.label === label);
          setSkillKey(match?.key ?? null);
        }}
        onClose={() => setSkillSheetOpen(false)}
      />
    </StudentPage>
  );
}

const styles = StyleSheet.create({
  tabs: {
    flexDirection: 'row',
    gap: 8,
  },
  tab: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.white,
    borderWidth: 1,
    borderColor: Brand.border,
  },
  tabActive: {
    backgroundColor: '#FFF8E7',
    borderColor: Brand.gold,
  },
  tabText: {
    color: Brand.subtitle,
    fontSize: 13,
    fontWeight: '600',
  },
  tabTextActive: {
    color: Brand.navy,
  },
  viewAsRow: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  viewAsLabel: {
    color: Brand.subtitle,
    fontSize: 12,
    fontWeight: '600',
  },
  viewAsToggle: {
    flexDirection: 'row',
    gap: 6,
  },
  viewAsChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.white,
  },
  viewAsChipActive: {
    backgroundColor: Brand.navy,
    borderColor: Brand.navy,
  },
  viewAsChipText: {
    color: Brand.subtitle,
    fontSize: 12,
    fontWeight: '600',
  },
  viewAsChipTextActive: {
    color: Brand.white,
  },
  practiceHeader: {
    marginTop: 12,
    gap: 10,
  },
  practiceTitle: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 20,
  },
  solvedChip: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFF8E7',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#FCD34D',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  solvedText: {
    color: Brand.navy,
    fontSize: 12,
    fontWeight: '700',
  },
  filterCard: {
    gap: 12,
  },
  difficultyRow: {
    flexDirection: 'row',
    gap: 8,
  },
  diffChip: {
    flex: 1,
    minHeight: 40,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Brand.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.white,
  },
  diffChipActive: {
    backgroundColor: Brand.navy,
    borderColor: Brand.navy,
  },
  diffText: {
    color: Brand.subtitle,
    fontWeight: '600',
    fontSize: 13,
  },
  diffTextActive: {
    color: Brand.white,
  },
  emptyPractice: {
    color: Brand.subtitle,
    textAlign: 'center',
    marginTop: 8,
  },
  error: {
    color: Brand.error,
    fontWeight: '600',
    marginTop: 8,
  },
  reportCard: {
    marginTop: 12,
    gap: 12,
  },
  reportTitle: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '800',
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  stat: {
    width: '47%',
    backgroundColor: Brand.pageAlt,
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  statLabel: {
    color: Brand.subtitle,
    fontSize: 11,
    fontWeight: '600',
  },
  statValue: {
    color: Brand.navy,
    fontSize: 18,
    fontWeight: '800',
  },
  statHint: {
    color: Brand.muted,
    fontSize: 11,
  },
  questCard: {
    marginTop: 12,
    alignItems: 'center',
    gap: 8,
  },
  pawn: {
    fontSize: 34,
  },
  pawnName: {
    color: Brand.navy,
    fontWeight: '800',
    fontSize: 16,
  },
  questBubble: {
    color: Brand.subtitle,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 4,
  },
  list: {
    gap: 10,
    marginTop: 12,
  },
  questPressable: {
    borderRadius: 16,
  },
  questPressed: {
    opacity: 0.94,
  },
  questItem: {
    gap: 12,
  },
  questTop: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
  },
  questEmojiWrap: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFF8E7',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  questEmoji: {
    fontSize: 22,
  },
  questCopy: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  questName: {
    color: Brand.navy,
    fontSize: 16,
    fontWeight: '800',
  },
  questMeta: {
    color: Brand.subtitle,
    fontSize: 12,
  },
  questPercent: {
    minWidth: 46,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.navy,
  },
  questPercentDone: {
    backgroundColor: '#15803D',
  },
  questPercentOverdue: {
    backgroundColor: Brand.error,
  },
  questPercentText: {
    color: Brand.white,
    fontSize: 12,
    fontWeight: '800',
  },
  barTrack: {
    height: 8,
    borderRadius: 999,
    backgroundColor: Brand.pageAlt,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: Brand.gold,
  },
  barFillDone: {
    backgroundColor: '#22C55E',
  },
  barFillOverdue: {
    backgroundColor: Brand.error,
  },
  questAction: {
    color: Brand.navySoft,
    fontSize: 12,
    fontWeight: '800',
  },
});
