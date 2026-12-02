import { SymbolView } from 'expo-symbols';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';

import { CreateThemeModal } from '@/components/coach/create-theme-modal';
import { DueDateCalendarSheet } from '@/components/coach/due-date-calendar-sheet';
import { OptionSheet } from '@/components/student/option-sheet';
import { useToast } from '@/components/ui/app-toast';
import { Brand } from '@/constants/brand';
import { parseCoachThemes, parsePuzzleListPage } from '@/features/puzzles/parsers';
import type { CoachPuzzleTheme, PracticePuzzle } from '@/features/puzzles/types';
import { api, ApiError, type Student } from '@/services/api';

const ITEMS_PER_PAGE = 20;
const MAX_PUZZLES = 40;
const ALL_THEMES = 'All Themes';

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

function toYmd(date: Date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function parseYmd(ymd: string) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y ?? 0, (m ?? 1) - 1, d ?? 1);
}

function formatMdY(ymd: string) {
  const date = parseYmd(ymd);
  return `${pad2(date.getMonth() + 1)}/${pad2(date.getDate())}/${date.getFullYear()}`;
}

function formatLongDate(ymd: string) {
  return parseYmd(ymd).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function getDueDateBounds() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const options: { value: string; label: string; mdY: string }[] = [];
  for (let i = 1; i <= 7; i += 1) {
    const d = new Date(today);
    d.setDate(today.getDate() + i);
    const value = toYmd(d);
    options.push({
      value,
      mdY: formatMdY(value),
      label: d.toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      }),
    });
  }
  return {
    min: options[0]?.value ?? toYmd(today),
    max: options[options.length - 1]?.value ?? toYmd(today),
    default: options[0]?.value ?? toYmd(today),
    options,
  };
}

function formatThemes(themes: string[] | null | undefined) {
  if (!themes?.length) return '—';
  return themes.slice(0, 3).join(', ') + (themes.length > 3 ? ` +${themes.length - 3}` : '');
}

function formatOpening(tags: string[] | null | undefined) {
  if (!tags?.length) return '—';
  return tags[0]!.replace(/^opening:/i, '').replace(/_/g, ' ');
}

type ActiveCheck = {
  studentId: string;
  studentName: string;
  has_active: boolean;
  batch?: {
    completed_puzzles?: number;
    total_puzzles?: number;
    days_until_due?: number;
  };
};

export default function AssignPuzzleScreen() {
  const params = useLocalSearchParams<{
    studentId?: string | string[];
    studentName?: string | string[];
    puzzleIds?: string | string[];
    themeId?: string | string[];
    themeLabel?: string | string[];
  }>();
  const preSelectedStudentId = Array.isArray(params.studentId)
    ? params.studentId[0]
    : params.studentId;
  const preSelectedStudentName = Array.isArray(params.studentName)
    ? params.studentName[0]
    : params.studentName;
  const preselectedPuzzleIds = useMemo(() => {
    const raw = Array.isArray(params.puzzleIds) ? params.puzzleIds[0] : params.puzzleIds;
    if (!raw?.trim()) return [] as string[];
    return raw
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean)
      .slice(0, MAX_PUZZLES);
  }, [params.puzzleIds]);
  const preselectedThemeIdRaw = Array.isArray(params.themeId) ? params.themeId[0] : params.themeId;
  const preselectedThemeLabel = Array.isArray(params.themeLabel)
    ? params.themeLabel[0]
    : params.themeLabel;

  const { showSuccess, showError } = useToast();
  const bounds = useMemo(() => getDueDateBounds(), []);

  const [step, setStep] = useState<'pick' | 'confirm'>('pick');
  const [themes, setThemes] = useState<CoachPuzzleTheme[]>([]);
  const [filterThemeLabel, setFilterThemeLabel] = useState(ALL_THEMES);
  const [minRating, setMinRating] = useState('');
  const [maxRating, setMaxRating] = useState('');
  const [puzzleIdSearch, setPuzzleIdSearch] = useState('');
  const [themeSheetOpen, setThemeSheetOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [creatingTheme, setCreatingTheme] = useState(false);

  const [puzzles, setPuzzles] = useState<PracticePuzzle[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingPuzzles, setLoadingPuzzles] = useState(false);
  const [searched, setSearched] = useState(false);
  const [selectedPuzzleIds, setSelectedPuzzleIds] = useState<Set<string>>(
    () => new Set(preselectedPuzzleIds),
  );

  const [assignThemeId, setAssignThemeId] = useState<number | null>(null);
  const [assignThemeName, setAssignThemeName] = useState('');
  const [assignPuzzleIds, setAssignPuzzleIds] = useState<string[]>([]);

  const [dueDate, setDueDate] = useState(bounds.default);
  const [dateSheetOpen, setDateSheetOpen] = useState(false);
  const [selectedStudentIds, setSelectedStudentIds] = useState<Set<string>>(
    () => new Set(preSelectedStudentId ? [preSelectedStudentId] : [])
  );
  const [students, setStudents] = useState<Student[]>([]);
  const [studentSearch, setStudentSearch] = useState('');
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [activeChecks, setActiveChecks] = useState<ActiveCheck[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const themeOptions = useMemo(
    () => [ALL_THEMES, ...themes.map((t) => t.label)],
    [themes]
  );

  const filterThemeKey = useMemo(() => {
    if (filterThemeLabel === ALL_THEMES) return '__all__';
    return themes.find((t) => t.label === filterThemeLabel)?.key ?? '__all__';
  }, [filterThemeLabel, themes]);

  const refreshThemes = useCallback(async () => {
    try {
      const raw = await api.themes.list();
      setThemes(parseCoachThemes(raw));
    } catch {
      setThemes([]);
    }
  }, []);

  const searchPuzzles = useCallback(
    async (nextPage = 1, append = false) => {
      setLoadingPuzzles(true);
      setSearched(true);
      try {
        const raw = await api.puzzles.list({
          theme: filterThemeKey === '__all__' ? undefined : filterThemeKey,
          minRating: minRating.trim() ? Number(minRating.trim()) : undefined,
          maxRating: maxRating.trim() ? Number(maxRating.trim()) : undefined,
          puzzleId: puzzleIdSearch.trim() || undefined,
          page: nextPage,
          limit: ITEMS_PER_PAGE,
        });
        const parsed = parsePuzzleListPage(raw);
        setPuzzles((prev) => (append ? [...prev, ...parsed.puzzles] : parsed.puzzles));
        setHasMore(parsed.hasMore);
        setPage(parsed.page);
      } catch {
        if (!append) setPuzzles([]);
        setHasMore(false);
        showError('Unable to load puzzles.');
      } finally {
        setLoadingPuzzles(false);
      }
    },
    [filterThemeKey, maxRating, minRating, puzzleIdSearch, showError]
  );

  const loadStudents = useCallback(async () => {
    if (preSelectedStudentId) return;
    setLoadingStudents(true);
    try {
      const res = await api.students.list({ page: 1, limit: 200 });
      setStudents(res.data ?? []);
    } catch {
      setStudents([]);
    } finally {
      setLoadingStudents(false);
    }
  }, [preSelectedStudentId]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let parsedThemes: CoachPuzzleTheme[] = [];
      try {
        const raw = await api.themes.list();
        if (cancelled) return;
        parsedThemes = parseCoachThemes(raw);
        setThemes(parsedThemes);
        if (preselectedThemeLabel) {
          setFilterThemeLabel(preselectedThemeLabel);
        } else if (preselectedThemeIdRaw) {
          const match = parsedThemes.find((theme) => String(theme.id) === preselectedThemeIdRaw);
          if (match) setFilterThemeLabel(match.label);
        }
      } catch {
        if (!cancelled) setThemes([]);
      }
      if (cancelled) return;

      const nextLabel = preselectedThemeLabel
        || parsedThemes.find((theme) => String(theme.id) === preselectedThemeIdRaw)?.label
        || ALL_THEMES;
      const themeKey =
        nextLabel === ALL_THEMES
          ? undefined
          : parsedThemes.find((theme) => theme.label === nextLabel)?.key;

      setLoadingPuzzles(true);
      setSearched(true);
      try {
        const listRaw = await api.puzzles.list({
          theme: themeKey,
          page: 1,
          limit: ITEMS_PER_PAGE,
        });
        if (cancelled) return;
        const parsedList = parsePuzzleListPage(listRaw);
        setPuzzles(parsedList.puzzles);
        setHasMore(parsedList.hasMore);
        setPage(parsedList.page);
      } catch {
        if (!cancelled) {
          setPuzzles([]);
          setHasMore(false);
          showError('Unable to load puzzles.');
        }
      } finally {
        if (!cancelled) setLoadingPuzzles(false);
      }
      if (!cancelled && preselectedPuzzleIds.length > 0) {
        setSelectedPuzzleIds(new Set(preselectedPuzzleIds));
      }
    })();
    return () => {
      cancelled = true;
    };
    // Initial load only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return students;
    return students.filter((s) => (s.name ?? '').toLowerCase().includes(q));
  }, [studentSearch, students]);

  const studentIdList = useMemo(() => Array.from(selectedStudentIds), [selectedStudentIds]);

  useEffect(() => {
    if (step !== 'confirm' || studentIdList.length === 0) return;
    let cancelled = false;
    void (async () => {
      try {
        const results = await Promise.all(
          studentIdList.map(async (id) => {
            const check = (await api.students.checkActiveAssignment(id)) as Record<
              string,
              unknown
            >;
            const student =
              preSelectedStudentId === id
                ? { name: preSelectedStudentName }
                : students.find((s) => s.id === id);
            const batch = (check.batch ?? null) as ActiveCheck['batch'] | null;
            return {
              studentId: id,
              studentName: student?.name?.trim() || 'Student',
              has_active: Boolean(check.has_active ?? check.hasActive),
              batch: batch ?? undefined,
            } satisfies ActiveCheck;
          })
        );
        if (!cancelled) setActiveChecks(results.filter((r) => r.has_active));
      } catch {
        if (!cancelled) setActiveChecks([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    preSelectedStudentId,
    preSelectedStudentName,
    step,
    studentIdList,
    students,
  ]);

  const puzzleCount = assignThemeId
    ? themes.find((t) => t.id === assignThemeId)?.puzzleCount ?? 0
    : assignPuzzleIds.length || selectedPuzzleIds.size;

  const summaryLabel = assignThemeId
    ? `Theme: ${assignThemeName}`
    : `${puzzleCount} puzzle${puzzleCount !== 1 ? 's' : ''}`;

  const canAssign =
    !submitting &&
    studentIdList.length > 0 &&
    puzzleCount > 0 &&
    puzzleCount <= MAX_PUZZLES;

  const goBackToPick = () => {
    setActiveChecks([]);
    setSubmitError('');
    setStep('pick');
  };

  const togglePuzzle = (id: string) => {
    setSelectedPuzzleIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else {
        if (next.size >= MAX_PUZZLES) {
          showError(`Maximum ${MAX_PUZZLES} puzzles per assignment.`);
          return prev;
        }
        next.add(id);
      }
      return next;
    });
  };

  const allVisibleSelected =
    puzzles.length > 0 && puzzles.every((puzzle) => selectedPuzzleIds.has(puzzle.id));

  const toggleSelectAllVisible = () => {
    setSelectedPuzzleIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const puzzle of puzzles) next.delete(puzzle.id);
        return next;
      }
      for (const puzzle of puzzles) {
        if (next.size >= MAX_PUZZLES) {
          showError(`Maximum ${MAX_PUZZLES} puzzles per assignment.`);
          break;
        }
        next.add(puzzle.id);
      }
      return next;
    });
  };

  const emptyMessage =
    searched &&
    filterThemeKey === '__all__' &&
    !minRating.trim() &&
    !maxRating.trim() &&
    !puzzleIdSearch.trim()
      ? 'No puzzles in the database yet. An admin must import the Lichess puzzle CSV first.'
      : 'No puzzles found matching your criteria.';

  const goToConfirm = () => {
    setSubmitError('');
    setActiveChecks([]);
    setStep('confirm');
    void loadStudents();
  };

  const handleProceed = () => {
    if (selectedPuzzleIds.size > 0) {
      setAssignThemeId(null);
      setAssignThemeName('');
      setAssignPuzzleIds(Array.from(selectedPuzzleIds));
      goToConfirm();
      return;
    }
    if (filterThemeKey !== '__all__') {
      const theme = themes.find((t) => t.key === filterThemeKey);
      if (theme) {
        setAssignThemeId(theme.id);
        setAssignThemeName(theme.label);
        setAssignPuzzleIds([]);
        setSelectedPuzzleIds(new Set());
        goToConfirm();
        return;
      }
    }
    showError('Select a theme or at least one puzzle');
  };

  const handleAssign = async () => {
    if (studentIdList.length === 0) {
      setSubmitError('Select at least one student');
      return;
    }
    if (puzzleCount === 0 || puzzleCount > MAX_PUZZLES) {
      setSubmitError(
        puzzleCount > MAX_PUZZLES
          ? `Maximum ${MAX_PUZZLES} puzzles allowed per assignment.`
          : 'Nothing selected to assign'
      );
      return;
    }
    setSubmitting(true);
    setSubmitError('');
    try {
      await api.assignments.create({
        student_ids: studentIdList,
        theme_id: assignThemeId,
        puzzle_ids: assignThemeId
          ? null
          : assignPuzzleIds.length
            ? assignPuzzleIds
            : Array.from(selectedPuzzleIds),
        due_date: dueDate,
      });
      showSuccess('Puzzles assigned successfully');
      if (router.canGoBack()) router.back();
      else router.replace('/coach/students');
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Failed to assign puzzles';
      setSubmitError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateTheme = async (name: string, description: string) => {
    setCreatingTheme(true);
    try {
      await api.themes.create({
        name,
        description: description || undefined,
      });
      showSuccess('Theme created');
      await refreshThemes();
    } catch (err) {
      showError(err instanceof ApiError ? err.message : 'Failed to create theme');
    } finally {
      setCreatingTheme(false);
    }
  };

  const close = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/coach/dashboard');
  };

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
        <View style={styles.header}>
          <View style={styles.headerCopy}>
            <Text style={styles.title}>
              {step === 'pick' ? 'Select Puzzles to Assign' : 'Assign Puzzles'}
            </Text>
            <Text style={styles.subtitle}>
              {step === 'pick'
                ? 'Choose a theme or select individual puzzles.'
                : 'Set a due date and confirm the assignment.'}
            </Text>
          </View>
          <Pressable
            onPress={close}
            style={styles.close}
            accessibilityRole="button"
            accessibilityLabel="Close">
            <SymbolView
              name={{ ios: 'xmark', android: 'close', web: 'close' }}
              size={16}
              tintColor={Brand.navy}
            />
          </Pressable>
        </View>

        <ScrollView
          style={[styles.scroll, step === 'confirm' ? styles.scrollConfirm : null]}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          {step === 'pick' ? (
            <>
              <View style={styles.panel}>
                <Pressable
                  onPress={() => setThemeSheetOpen(true)}
                  style={styles.themeSelect}
                  accessibilityRole="button"
                  accessibilityLabel={`Theme: ${filterThemeLabel}`}>
                  <Text style={styles.themeSelectText} numberOfLines={1}>
                    {filterThemeLabel}
                  </Text>
                  <SymbolView
                    name={{
                      ios: 'chevron.down',
                      android: 'arrow_drop_down',
                      web: 'arrow_drop_down',
                    }}
                    size={18}
                    tintColor={Brand.muted}
                  />
                </Pressable>

                <View style={styles.ratingRow}>
                  <TextInput
                    value={minRating}
                    onChangeText={setMinRating}
                    placeholder="Min Rating"
                    placeholderTextColor={Brand.muted}
                    keyboardType="number-pad"
                    style={[styles.input, styles.ratingInput]}
                  />
                  <TextInput
                    value={maxRating}
                    onChangeText={setMaxRating}
                    placeholder="Max Rating"
                    placeholderTextColor={Brand.muted}
                    keyboardType="number-pad"
                    style={[styles.input, styles.ratingInput]}
                  />
                </View>

                <TextInput
                  value={puzzleIdSearch}
                  onChangeText={setPuzzleIdSearch}
                  placeholder="Puzzle ID"
                  placeholderTextColor={Brand.muted}
                  style={styles.input}
                  autoCapitalize="none"
                  autoCorrect={false}
                />

                <View style={styles.filterActions}>
                  <Pressable
                    onPress={() => void searchPuzzles(1, false)}
                    disabled={loadingPuzzles}
                    style={[styles.searchBtn, loadingPuzzles ? styles.btnDisabled : null]}
                    accessibilityRole="button"
                    accessibilityLabel="Search">
                    <SymbolView
                      name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }}
                      size={16}
                      tintColor={Brand.white}
                    />
                    <Text style={styles.searchBtnText}>
                      {loadingPuzzles ? 'Searching…' : 'Search'}
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => setCreateOpen(true)}
                    style={styles.createThemeBtn}
                    accessibilityRole="button"
                    disabled={creatingTheme}>
                    <SymbolView
                      name={{ ios: 'plus', android: 'add', web: 'add' }}
                      size={16}
                      tintColor={Brand.gold}
                    />
                    <Text style={styles.createThemeText}>Create Custom Theme</Text>
                  </Pressable>
                </View>
              </View>

              {selectedPuzzleIds.size > 0 ? (
                <View style={styles.selectionBanner}>
                  <Text style={styles.selectionText}>
                    {selectedPuzzleIds.size} selected
                  </Text>
                  <Pressable
                    onPress={() => setSelectedPuzzleIds(new Set())}
                    accessibilityRole="button">
                    <Text style={styles.clearText}>Clear</Text>
                  </Pressable>
                </View>
              ) : null}

              <View style={styles.resultsPanel}>
                <View style={styles.resultsHeader}>
                  <Pressable
                    onPress={toggleSelectAllVisible}
                    disabled={puzzles.length === 0}
                    style={[
                      styles.checkbox,
                      styles.checkboxRound,
                      allVisibleSelected ? styles.checkboxChecked : null,
                      puzzles.length === 0 ? styles.checkboxMuted : null,
                    ]}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: allVisibleSelected }}
                    accessibilityLabel="Select all visible puzzles"
                  />
                  <Text style={[styles.colLabel, styles.colId]}>Puzzle ID</Text>
                  <Text style={[styles.colLabel, styles.colThemes]}>Themes</Text>
                  <Text style={[styles.colLabel, styles.colRating]}>Rating</Text>
                </View>

                {loadingPuzzles && puzzles.length === 0 ? (
                  <View style={styles.emptyBox}>
                    <ActivityIndicator color={Brand.gold} />
                  </View>
                ) : puzzles.length === 0 ? (
                  <View style={styles.emptyBox}>
                    <Text style={styles.emptyIcon}>🧩</Text>
                    <Text style={styles.emptyText}>
                      {searched ? emptyMessage : 'Search to find puzzles.'}
                    </Text>
                  </View>
                ) : (
                  <View style={styles.puzzleList}>
                    {puzzles.map((puzzle) => {
                      const selected = selectedPuzzleIds.has(puzzle.id);
                      return (
                        <Pressable
                          key={puzzle.id}
                          onPress={() => togglePuzzle(puzzle.id)}
                          style={[
                            styles.puzzleCard,
                            selected ? styles.puzzleCardSelected : null,
                          ]}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: selected }}>
                          <View
                            style={[
                              styles.checkbox,
                              styles.checkboxRound,
                              selected ? styles.checkboxChecked : null,
                            ]}>
                            {selected ? (
                              <SymbolView
                                name={{
                                  ios: 'checkmark',
                                  android: 'check',
                                  web: 'check',
                                }}
                                size={12}
                                tintColor={Brand.white}
                              />
                            ) : null}
                          </View>
                          <View style={styles.puzzleBody}>
                            <View style={styles.puzzleTop}>
                              <Text style={styles.puzzleId} numberOfLines={1}>
                                {puzzle.id}
                              </Text>
                              <View style={styles.ratingChip}>
                                <Text style={styles.ratingText}>
                                  {puzzle.rating ?? '—'}
                                </Text>
                              </View>
                            </View>
                            <Text style={styles.puzzleMeta} numberOfLines={2}>
                              {formatThemes(puzzle.themes)}
                            </Text>
                            <Text style={styles.puzzleOpening} numberOfLines={1}>
                              Opening · {formatOpening(puzzle.openingTags)}
                            </Text>
                          </View>
                        </Pressable>
                      );
                    })}
                    {hasMore ? (
                      <Pressable
                        onPress={() => void searchPuzzles(page + 1, true)}
                        disabled={loadingPuzzles}
                        style={styles.loadMore}
                        accessibilityRole="button">
                        <Text style={styles.loadMoreText}>
                          {loadingPuzzles ? 'Loading…' : 'Load more'}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                )}
              </View>
            </>
          ) : (
            <View style={styles.confirmBody}>
              {!preSelectedStudentId ? (
                <View style={styles.confirmBlock}>
                  <Text style={styles.fieldTitle}>Select Students</Text>
                  <TextInput
                    value={studentSearch}
                    onChangeText={setStudentSearch}
                    placeholder="Search students…"
                    placeholderTextColor={Brand.muted}
                    style={styles.input}
                  />
                  {loadingStudents ? (
                    <ActivityIndicator color={Brand.gold} style={{ marginTop: 12 }} />
                  ) : (
                    <View style={styles.studentList}>
                      {filteredStudents.map((student) => {
                        const selected = selectedStudentIds.has(student.id);
                        return (
                          <Pressable
                            key={student.id}
                            onPress={() => {
                              setSelectedStudentIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(student.id)) next.delete(student.id);
                                else next.add(student.id);
                                return next;
                              });
                            }}
                            style={styles.studentRow}
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked: selected }}>
                            <View
                              style={[
                                styles.checkbox,
                                selected ? styles.checkboxChecked : null,
                              ]}>
                              {selected ? (
                                <SymbolView
                                  name={{
                                    ios: 'checkmark',
                                    android: 'check',
                                    web: 'check',
                                  }}
                                  size={12}
                                  tintColor={Brand.white}
                                />
                              ) : null}
                            </View>
                            <Text style={styles.studentName}>
                              {student.name?.trim() || 'Unnamed Student'}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  )}
                </View>
              ) : null}

              <View style={styles.confirmBlock}>
                <Text style={styles.fieldTitle}>Due Date</Text>
                <Pressable
                  onPress={() => setDateSheetOpen(true)}
                  style={styles.dateField}
                  accessibilityRole="button"
                  accessibilityLabel={`Due date ${formatMdY(dueDate)}`}>
                  <Text style={styles.dateFieldText}>{formatMdY(dueDate)}</Text>
                  <SymbolView
                    name={{
                      ios: 'calendar',
                      android: 'calendar_today',
                      web: 'calendar_today',
                    }}
                    size={18}
                    tintColor={Brand.muted}
                  />
                </Pressable>
                <Text style={styles.dateHint}>Maximum 7 days from today</Text>
              </View>

              <Text style={styles.summary}>
                Assigning <Text style={styles.summaryStrong}>{summaryLabel}</Text> to{' '}
                <Text style={styles.summaryStrong}>
                  {studentIdList.length} student
                  {studentIdList.length !== 1 ? 's' : ''}
                </Text>
                , due <Text style={styles.summaryStrong}>{formatLongDate(dueDate)}</Text>
              </Text>

              {puzzleCount > MAX_PUZZLES ? (
                <Text style={styles.errorText}>
                  Maximum {MAX_PUZZLES} puzzles allowed per assignment. Please narrow your
                  selection.
                </Text>
              ) : null}

              {activeChecks.map((check) => (
                <View key={check.studentId} style={styles.warning}>
                  <Text style={styles.warningText}>
                    {check.studentName} has an active assignment (
                    {check.batch?.completed_puzzles ?? 0}/{check.batch?.total_puzzles ?? 0}{' '}
                    done
                    {check.batch?.days_until_due != null
                      ? `, due in ${check.batch.days_until_due} day${
                          check.batch.days_until_due !== 1 ? 's' : ''
                        }`
                      : ''}
                    ). This will add a new one alongside it.
                  </Text>
                </View>
              ))}

              {submitError ? <Text style={styles.errorText}>{submitError}</Text> : null}
            </View>
          )}
        </ScrollView>

        <View style={styles.footer}>
          {step === 'pick' ? (
            <>
              <Pressable
                onPress={close}
                style={styles.footerOutline}
                accessibilityRole="button">
                <Text style={styles.footerOutlineText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleProceed}
                style={styles.footerSolid}
                accessibilityRole="button">
                <Text style={styles.footerSolidText}>Next: Set Due Date</Text>
              </Pressable>
            </>
          ) : (
            <View style={styles.confirmFooter}>
              <Pressable
                onPress={goBackToPick}
                style={styles.footerOutline}
                accessibilityRole="button">
                <Text style={styles.footerOutlineText}>Back</Text>
              </Pressable>
              <Pressable
                onPress={close}
                style={styles.footerOutline}
                accessibilityRole="button">
                <Text style={styles.footerOutlineText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={() => void handleAssign()}
                disabled={!canAssign}
                style={[styles.footerSolid, !canAssign ? styles.btnDisabled : null]}
                accessibilityRole="button">
                <Text style={styles.footerSolidText}>
                  {submitting ? 'Assigning…' : 'Assign'}
                </Text>
              </Pressable>
            </View>
          )}
        </View>
      </SafeAreaView>

      <OptionSheet
        visible={themeSheetOpen}
        title="Theme"
        options={themeOptions}
        selected={filterThemeLabel}
        onSelect={setFilterThemeLabel}
        onClose={() => setThemeSheetOpen(false)}
        searchable
        searchPlaceholder="Search themes…"
      />

      <DueDateCalendarSheet
        visible={dateSheetOpen}
        value={dueDate}
        minDate={bounds.min}
        maxDate={bounds.max}
        onChange={setDueDate}
        onClose={() => setDateSheetOpen(false)}
      />

      <CreateThemeModal
        visible={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreate={(name, description) => {
          void handleCreateTheme(name, description);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Brand.white,
  },
  safe: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Brand.border,
    backgroundColor: Brand.white,
  },
  headerCopy: {
    flex: 1,
    gap: 4,
  },
  title: {
    color: Brand.navy,
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  subtitle: {
    color: Brand.subtitle,
    fontSize: 13,
    lineHeight: 18,
  },
  close: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.inputBackground,
    borderWidth: 1,
    borderColor: Brand.border,
  },
  scroll: {
    flex: 1,
    backgroundColor: Brand.page,
  },
  scrollConfirm: {
    backgroundColor: Brand.white,
  },
  scrollContent: {
    padding: 14,
    gap: 12,
    paddingBottom: 28,
  },
  confirmBody: {
    gap: 22,
    paddingTop: 8,
    paddingHorizontal: 2,
  },
  confirmBlock: {
    gap: 8,
  },
  fieldTitle: {
    color: Brand.navy,
    fontSize: 15,
    fontWeight: '700',
  },
  dateField: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.inputBackground,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  dateFieldText: {
    color: Brand.navy,
    fontSize: 15,
    fontWeight: '600',
  },
  dateHint: {
    color: Brand.muted,
    fontSize: 12,
    marginTop: 2,
  },
  confirmFooter: {
    flex: 1,
    flexDirection: 'row',
    gap: 8,
  },
  panel: {
    backgroundColor: Brand.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Brand.border,
    padding: 12,
    gap: 10,
  },
  themeSelect: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.white,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  themeSelectText: {
    flex: 1,
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '600',
  },
  ratingRow: {
    flexDirection: 'row',
    gap: 10,
  },
  ratingInput: {
    flex: 1,
  },
  label: {
    color: Brand.label,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  input: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.white,
    paddingHorizontal: 12,
    color: Brand.navy,
    fontSize: 14,
  },
  filterActions: {
    gap: 10,
  },
  searchBtn: {
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: Brand.gold,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  searchBtnText: {
    color: Brand.white,
    fontSize: 15,
    fontWeight: '800',
  },
  createThemeBtn: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Brand.gold,
    backgroundColor: Brand.white,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
  },
  createThemeText: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '700',
  },
  btnDisabled: {
    opacity: 0.55,
  },
  selectionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFF8E7',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Brand.gold,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  selectionText: {
    color: Brand.navy,
    fontWeight: '700',
    fontSize: 13,
  },
  clearText: {
    color: Brand.gold,
    fontWeight: '700',
    fontSize: 13,
  },
  resultsPanel: {
    backgroundColor: Brand.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Brand.border,
    overflow: 'hidden',
  },
  resultsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
    backgroundColor: Brand.inputBackground,
    borderBottomWidth: 1,
    borderBottomColor: Brand.border,
  },
  colLabel: {
    color: Brand.subtitle,
    fontSize: 12,
    fontWeight: '700',
  },
  colId: {
    flex: 1.1,
  },
  colThemes: {
    flex: 1.2,
  },
  colRating: {
    width: 52,
    textAlign: 'right',
  },
  emptyBox: {
    minHeight: 180,
    paddingHorizontal: 24,
    paddingVertical: 36,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  emptyIcon: {
    fontSize: 28,
  },
  emptyText: {
    color: Brand.subtitle,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    fontStyle: 'italic',
  },
  puzzleList: {
    padding: 10,
    gap: 8,
  },
  puzzleCard: {
    flexDirection: 'row',
    gap: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.white,
  },
  puzzleCardSelected: {
    borderColor: Brand.gold,
    backgroundColor: '#FFFCF3',
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
    backgroundColor: Brand.white,
  },
  checkboxRound: {
    borderRadius: 11,
  },
  checkboxChecked: {
    backgroundColor: Brand.gold,
    borderColor: Brand.gold,
  },
  checkboxMuted: {
    opacity: 0.45,
  },
  puzzleBody: {
    flex: 1,
    gap: 4,
    minWidth: 0,
  },
  puzzleTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  puzzleId: {
    flex: 1,
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '800',
  },
  ratingChip: {
    backgroundColor: Brand.inputBackground,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  ratingText: {
    color: Brand.navySoft,
    fontSize: 12,
    fontWeight: '700',
  },
  puzzleMeta: {
    color: Brand.subtitle,
    fontSize: 12,
    lineHeight: 16,
  },
  puzzleOpening: {
    color: Brand.muted,
    fontSize: 11,
  },
  loadMore: {
    minHeight: 42,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Brand.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadMoreText: {
    color: Brand.navy,
    fontWeight: '700',
  },
  studentList: {
    gap: 4,
    maxHeight: 280,
    marginTop: 4,
  },
  studentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    paddingVertical: 6,
  },
  studentName: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '600',
    flex: 1,
  },
  summary: {
    color: Brand.subtitle,
    fontSize: 14,
    lineHeight: 22,
  },
  summaryStrong: {
    color: Brand.navy,
    fontWeight: '700',
  },
  warning: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FCD34D',
    backgroundColor: '#FFFBEB',
    padding: 12,
  },
  warningText: {
    color: '#92400E',
    fontSize: 13,
    lineHeight: 18,
  },
  errorText: {
    color: Brand.error,
    fontSize: 13,
    lineHeight: 18,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Brand.border,
    backgroundColor: Brand.white,
  },
  footerOutline: {
    minHeight: 48,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: Brand.gold,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.white,
  },
  footerOutlineText: {
    color: Brand.gold,
    fontWeight: '700',
    fontSize: 14,
  },
  footerSolid: {
    flex: 1,
    minHeight: 48,
    borderRadius: 999,
    backgroundColor: Brand.gold,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  footerSolidText: {
    color: Brand.white,
    fontWeight: '800',
    fontSize: 15,
  },
});
