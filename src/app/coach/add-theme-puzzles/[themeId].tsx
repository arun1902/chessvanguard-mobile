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

import { OptionSheet, SelectField } from '@/components/student/option-sheet';
import { useToast } from '@/components/ui/app-toast';
import { Brand } from '@/constants/brand';
import { formatThemeLabel } from '@/features/puzzles/difficulty';
import { parseCoachThemes, parseThemeSelectionPage } from '@/features/puzzles/parsers';
import type { CoachPuzzleTheme, ThemeSelectionPuzzle } from '@/features/puzzles/types';
import { api, ApiError } from '@/services/api';

const PAGE_SIZE = 20;
const ALL_THEMES = 'All Themes';

function asParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

export default function AddThemePuzzlesScreen() {
  const params = useLocalSearchParams<{
    themeId: string;
    themeLabel?: string;
  }>();
  const themeId = asParam(params.themeId) ?? '';
  const themeLabelParam = asParam(params.themeLabel);

  const { showError, showSuccess } = useToast();

  const [theme, setTheme] = useState<CoachPuzzleTheme | null>(null);
  const [systemThemes, setSystemThemes] = useState<CoachPuzzleTheme[]>([]);
  const [booting, setBooting] = useState(true);

  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [puzzles, setPuzzles] = useState<ThemeSelectionPuzzle[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [filterLabel, setFilterLabel] = useState(ALL_THEMES);
  const [minRating, setMinRating] = useState('');
  const [maxRating, setMaxRating] = useState('');
  const [themeSheetOpen, setThemeSheetOpen] = useState(false);

  const themeOptions = useMemo(
    () => [ALL_THEMES, ...systemThemes.map((item) => item.label)],
    [systemThemes],
  );

  const filterKey = useMemo(() => {
    if (filterLabel === ALL_THEMES) return undefined;
    return systemThemes.find((item) => item.label === filterLabel)?.key;
  }, [filterLabel, systemThemes]);

  const displayTitle = theme?.label || themeLabelParam || 'Theme';

  const loadPuzzles = useCallback(
    async (nextPage: number) => {
      if (!themeId) return;
      setLoading(true);
      try {
        const raw = await api.themes.getPuzzlesForSelection(themeId, {
          systemTheme: filterKey,
          minRating: minRating.trim() ? Number(minRating.trim()) : undefined,
          maxRating: maxRating.trim() ? Number(maxRating.trim()) : undefined,
          page: nextPage,
          limit: PAGE_SIZE,
        });
        const parsed = parseThemeSelectionPage(raw);
        setPuzzles(parsed.puzzles);
        setHasMore(parsed.hasMore);
        setPage(parsed.page || nextPage);
      } catch {
        setPuzzles([]);
        setHasMore(false);
        showError('Unable to load puzzles for this theme.');
      } finally {
        setLoading(false);
      }
    },
    [themeId, filterKey, minRating, maxRating, showError],
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setBooting(true);
      try {
        const raw = await api.themes.list();
        if (cancelled) return;
        const parsed = parseCoachThemes(raw);
        const match = parsed.find((item) => String(item.id) === themeId) ?? null;
        setTheme(match);
        setSystemThemes(parsed.filter((item) => item.themeType === 'system'));
      } catch {
        if (!cancelled) {
          setTheme(null);
          setSystemThemes([]);
        }
      } finally {
        if (!cancelled) setBooting(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [themeId]);

  useEffect(() => {
    if (booting || !themeId) return;
    setSelectedIds(new Set());
    void loadPuzzles(1);
    // Initial / theme-ready load only; filters apply via Apply button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [booting, themeId]);

  const available = useMemo(
    () => puzzles.filter((puzzle) => !puzzle.alreadyInTheme),
    [puzzles],
  );

  const allVisibleSelected =
    available.length > 0 && available.every((puzzle) => selectedIds.has(puzzle.id));

  const toggleAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const puzzle of available) next.delete(puzzle.id);
      } else {
        for (const puzzle of available) next.add(puzzle.id);
      }
      return next;
    });
  };

  const togglePuzzle = (id: string, alreadyInTheme: boolean) => {
    if (alreadyInTheme) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const close = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/coach/puzzles');
  };

  const handleAdd = async () => {
    if (!themeId || selectedIds.size === 0 || submitting) return;
    setSubmitting(true);
    try {
      const result = (await api.themes.addPuzzles(themeId, {
        puzzle_ids: Array.from(selectedIds),
      })) as { added?: number; skipped_duplicates?: number };
      const added = Number(result.added ?? selectedIds.size);
      const skipped = Number(result.skipped_duplicates ?? 0);
      showSuccess(
        skipped > 0
          ? `${added} puzzle(s) added (${skipped} duplicates skipped).`
          : `${added} puzzle${added === 1 ? '' : 's'} added.`,
      );
      close();
    } catch (error) {
      showError(error instanceof ApiError ? error.message : 'Failed to add puzzles.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
        <View style={styles.header}>
          <View style={styles.headerCopy}>
            <Text style={styles.title} numberOfLines={2}>
              Add Puzzles to “{displayTitle}”
            </Text>
            <Text style={styles.subtitle}>
              Select puzzles to add to this theme. Puzzles already in the theme are shown as
              disabled.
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
          style={styles.scroll}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled">
          <View style={styles.filtersCard}>
            <SelectField
              label="Theme"
              value={filterLabel}
              onPress={() => setThemeSheetOpen(true)}
            />
            <View style={styles.ratingRow}>
              <TextInput
                value={minRating}
                onChangeText={setMinRating}
                placeholder="Min rating"
                placeholderTextColor={Brand.muted}
                keyboardType="number-pad"
                style={[styles.input, styles.ratingInput]}
              />
              <Text style={styles.dash}>–</Text>
              <TextInput
                value={maxRating}
                onChangeText={setMaxRating}
                placeholder="Max rating"
                placeholderTextColor={Brand.muted}
                keyboardType="number-pad"
                style={[styles.input, styles.ratingInput]}
              />
              <Pressable
                onPress={() => {
                  setSelectedIds(new Set());
                  void loadPuzzles(1);
                }}
                style={styles.applyBtn}
                accessibilityRole="button">
                <SymbolView
                  name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }}
                  size={15}
                  tintColor={Brand.navy}
                />
              </Pressable>
            </View>
          </View>

          <View style={styles.selectionBar}>
            <Pressable
              onPress={toggleAllVisible}
              disabled={available.length === 0}
              style={styles.selectAllHit}
              accessibilityRole="button">
              <View
                style={[
                  styles.checkbox,
                  allVisibleSelected ? styles.checkboxChecked : null,
                ]}>
                {allVisibleSelected ? (
                  <SymbolView
                    name={{ ios: 'checkmark', android: 'check', web: 'check' }}
                    size={12}
                    tintColor={Brand.white}
                  />
                ) : null}
              </View>
              <Text style={styles.selectAllText}>Select page</Text>
            </Pressable>
            <Text style={styles.selectedCount}>{selectedIds.size} selected</Text>
          </View>

          {booting || (loading && puzzles.length === 0) ? (
            <View style={styles.center}>
              <ActivityIndicator color={Brand.gold} />
            </View>
          ) : puzzles.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>No puzzles found.</Text>
            </View>
          ) : (
            <View style={styles.list}>
              <View style={styles.tableHeader}>
                <Text style={[styles.colHead, styles.colRating]}>Rating</Text>
                <Text style={[styles.colHead, styles.colThemes]}>Themes</Text>
                <Text style={[styles.colHead, styles.colStatus]}>Status</Text>
              </View>
              {puzzles.map((puzzle) => {
                const selected = selectedIds.has(puzzle.id);
                const disabled = puzzle.alreadyInTheme;
                return (
                  <Pressable
                    key={puzzle.id}
                    onPress={() => togglePuzzle(puzzle.id, puzzle.alreadyInTheme)}
                    disabled={disabled}
                    style={[
                      styles.row,
                      selected ? styles.rowSelected : null,
                      disabled ? styles.rowDisabled : null,
                    ]}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected, disabled }}>
                    <View
                      style={[
                        styles.checkbox,
                        selected ? styles.checkboxChecked : null,
                        disabled ? styles.checkboxDisabled : null,
                      ]}>
                      {selected ? (
                        <SymbolView
                          name={{ ios: 'checkmark', android: 'check', web: 'check' }}
                          size={12}
                          tintColor={Brand.white}
                        />
                      ) : null}
                    </View>
                    <Text style={styles.ratingCell}>{puzzle.rating ?? '—'}</Text>
                    <Text style={styles.themesCell} numberOfLines={2}>
                      {(puzzle.themes ?? []).map(formatThemeLabel).join(', ') || '—'}
                    </Text>
                    <Text style={styles.statusCell}>
                      {puzzle.alreadyInTheme ? 'In theme' : ''}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}

          <View style={styles.pagination}>
            <Pressable
              onPress={() => {
                if (page <= 1 || loading) return;
                void loadPuzzles(page - 1);
              }}
              disabled={page <= 1 || loading}
              style={[styles.pageBtn, page <= 1 || loading ? styles.pageBtnDisabled : null]}
              accessibilityRole="button"
              accessibilityLabel="Previous page">
              <SymbolView
                name={{ ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' }}
                size={18}
                tintColor={Brand.navy}
              />
            </Pressable>
            <Text style={styles.pageLabel}>Page {page}</Text>
            <Pressable
              onPress={() => {
                if (!hasMore || loading) return;
                void loadPuzzles(page + 1);
              }}
              disabled={!hasMore || loading}
              style={[styles.pageBtn, !hasMore || loading ? styles.pageBtnDisabled : null]}
              accessibilityRole="button"
              accessibilityLabel="Next page">
              <SymbolView
                name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                size={18}
                tintColor={Brand.navy}
              />
            </Pressable>
          </View>
        </ScrollView>

        <View style={styles.footer}>
          <Pressable onPress={close} style={styles.cancelBtn} accessibilityRole="button">
            <Text style={styles.cancelText}>Cancel</Text>
          </Pressable>
          <Pressable
            onPress={() => void handleAdd()}
            disabled={selectedIds.size === 0 || submitting}
            style={[
              styles.addBtn,
              selectedIds.size === 0 || submitting ? styles.addBtnDisabled : null,
            ]}
            accessibilityRole="button">
            <Text style={styles.addText}>
              {submitting
                ? 'Adding…'
                : `Add ${selectedIds.size} Puzzle${selectedIds.size === 1 ? '' : 's'}`}
            </Text>
          </Pressable>
        </View>
      </SafeAreaView>

      <OptionSheet
        visible={themeSheetOpen}
        title="All Themes"
        options={themeOptions}
        selected={filterLabel}
        onSelect={setFilterLabel}
        onClose={() => setThemeSheetOpen(false)}
        searchable
        searchPlaceholder="Search themes…"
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
    paddingTop: 8,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Brand.border,
  },
  headerCopy: {
    flex: 1,
    gap: 4,
    minWidth: 0,
  },
  title: {
    color: Brand.navy,
    fontSize: 18,
    fontWeight: '800',
    lineHeight: 24,
  },
  subtitle: {
    color: Brand.subtitle,
    fontSize: 13,
    lineHeight: 18,
  },
  close: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.inputBackground,
  },
  scroll: {
    flex: 1,
  },
  content: {
    padding: 16,
    gap: 12,
    paddingBottom: 24,
  },
  filtersCard: {
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.page,
    padding: 12,
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  input: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.white,
    paddingHorizontal: 12,
    color: Brand.navy,
    fontSize: 14,
  },
  ratingInput: {
    flex: 1,
  },
  dash: {
    color: Brand.muted,
    fontWeight: '700',
  },
  applyBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: Brand.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Brand.white,
    paddingVertical: 4,
  },
  selectAllHit: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  selectAllText: {
    color: Brand.navy,
    fontWeight: '700',
    fontSize: 13,
  },
  selectedCount: {
    color: Brand.subtitle,
    fontSize: 13,
    fontWeight: '600',
  },
  center: {
    paddingVertical: 40,
    alignItems: 'center',
  },
  emptyBox: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Brand.border,
    paddingVertical: 36,
    alignItems: 'center',
  },
  emptyText: {
    color: Brand.subtitle,
    fontSize: 14,
  },
  list: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Brand.border,
    overflow: 'hidden',
    backgroundColor: Brand.white,
  },
  tableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    paddingLeft: 42,
    backgroundColor: Brand.page,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Brand.border,
  },
  colHead: {
    color: Brand.label,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
  colRating: {
    width: 52,
  },
  colThemes: {
    flex: 1,
  },
  colStatus: {
    width: 64,
    textAlign: 'right',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Brand.border,
    minHeight: 56,
  },
  rowSelected: {
    backgroundColor: '#FFFCF3',
  },
  rowDisabled: {
    opacity: 0.55,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: Brand.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.white,
  },
  checkboxChecked: {
    backgroundColor: Brand.navy,
    borderColor: Brand.navy,
  },
  checkboxDisabled: {
    backgroundColor: Brand.inputBackground,
  },
  ratingCell: {
    width: 52,
    color: Brand.navy,
    fontWeight: '800',
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  themesCell: {
    flex: 1,
    color: Brand.navySoft,
    fontSize: 12,
    lineHeight: 16,
  },
  statusCell: {
    width: 64,
    color: Brand.muted,
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'right',
  },
  pagination: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    paddingTop: 4,
  },
  pageBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Brand.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.white,
  },
  pageBtnDisabled: {
    opacity: 0.35,
  },
  pageLabel: {
    color: Brand.navy,
    fontWeight: '700',
    fontSize: 14,
    minWidth: 72,
    textAlign: 'center',
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Brand.border,
    backgroundColor: Brand.white,
  },
  cancelBtn: {
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Brand.gold,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    color: Brand.gold,
    fontWeight: '800',
    fontSize: 14,
  },
  addBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: Brand.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addBtnDisabled: {
    opacity: 0.45,
  },
  addText: {
    color: Brand.navy,
    fontWeight: '800',
    fontSize: 14,
  },
});
