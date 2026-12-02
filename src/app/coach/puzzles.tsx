import { SymbolView } from 'expo-symbols';
import { router, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { CreateThemeModal } from '@/components/coach/create-theme-modal';
import { CoachCard, CoachPage, PrimaryButton } from '@/components/coach/coach-page';
import { OptionSheet, SelectField } from '@/components/student/option-sheet';
import { useToast } from '@/components/ui/app-toast';
import { Brand } from '@/constants/brand';
import { formatThemeLabel } from '@/features/puzzles/difficulty';
import { parseCoachThemes, parsePuzzleListPage } from '@/features/puzzles/parsers';
import type { CoachPuzzleTheme, PracticePuzzle } from '@/features/puzzles/types';
import { api, ApiError } from '@/services/api';

const TABS = ['Puzzles', 'Themes'] as const;
const ALL_THEMES = 'All Themes';
const PAGE_SIZE = 20;
const MAX_SELECT = 40;

function formatOpening(tags: string[] | null | undefined) {
  if (!tags?.length) return null;
  return tags[0]!.replace(/^opening:/i, '').replace(/_/g, ' ');
}

export default function CoachPuzzlesScreen() {
  const { showError, showSuccess } = useToast();

  const [tab, setTab] = useState<(typeof TABS)[number]>('Puzzles');
  const [themes, setThemes] = useState<CoachPuzzleTheme[]>([]);
  const [themeLabel, setThemeLabel] = useState(ALL_THEMES);
  const [minRating, setMinRating] = useState('');
  const [maxRating, setMaxRating] = useState('');
  const [puzzleIdQuery, setPuzzleIdQuery] = useState('');
  const [themeSheetOpen, setThemeSheetOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [creatingTheme, setCreatingTheme] = useState(false);
  const [themesLoading, setThemesLoading] = useState(true);

  const [puzzles, setPuzzles] = useState<PracticePuzzle[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const themeOptions = useMemo(
    () => [ALL_THEMES, ...themes.map((theme) => theme.label)],
    [themes],
  );

  const filterThemeKey = useMemo(() => {
    if (themeLabel === ALL_THEMES) return undefined;
    return themes.find((theme) => theme.label === themeLabel)?.key;
  }, [themeLabel, themes]);

  const selectedTheme = useMemo(
    () => (themeLabel === ALL_THEMES ? null : themes.find((t) => t.label === themeLabel) ?? null),
    [themeLabel, themes],
  );

  const systemThemes = useMemo(
    () => themes.filter((theme) => theme.themeType === 'system'),
    [themes],
  );
  const customThemes = useMemo(
    () => themes.filter((theme) => theme.themeType === 'custom'),
    [themes],
  );

  const refreshThemes = useCallback(async () => {
    setThemesLoading(true);
    try {
      const raw = await api.themes.list();
      setThemes(parseCoachThemes(raw));
    } catch {
      setThemes([]);
    } finally {
      setThemesLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshThemes();
  }, [refreshThemes]);

  const searchPuzzles = useCallback(
    async (nextPage = 1, append = false) => {
      setLoading(true);
      setSearched(true);
      try {
        const raw = await api.puzzles.list({
          theme: filterThemeKey,
          minRating: minRating.trim() ? Number(minRating.trim()) : undefined,
          maxRating: maxRating.trim() ? Number(maxRating.trim()) : undefined,
          puzzleId: puzzleIdQuery.trim() || undefined,
          page: nextPage,
          limit: PAGE_SIZE,
        });
        const parsed = parsePuzzleListPage(raw);
        setPuzzles((prev) => (append ? [...prev, ...parsed.puzzles] : parsed.puzzles));
        setHasMore(parsed.hasMore);
        setPage(parsed.page);
        if (!append) setSelectedIds(new Set());
      } catch {
        if (!append) setPuzzles([]);
        setHasMore(false);
        showError('Unable to load puzzles.');
      } finally {
        setLoading(false);
      }
    },
    [filterThemeKey, maxRating, minRating, puzzleIdQuery, showError],
  );

  useEffect(() => {
    void searchPuzzles(1, false);
    // Initial browse load once themes are ready enough; empty theme = all.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional first load
  }, []);

  const togglePuzzle = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        return next;
      }
      if (next.size >= MAX_SELECT) {
        showError(`Maximum ${MAX_SELECT} puzzles per assignment.`);
        return prev;
      }
      next.add(id);
      return next;
    });
  };

  const handleCreateTheme = async (name: string, description: string) => {
    if (creatingTheme) return;
    setCreatingTheme(true);
    try {
      await api.themes.create({
        name: name.trim(),
        description: description.trim() || undefined,
      });
      showSuccess('Custom theme created.');
      setCreateOpen(false);
      await refreshThemes();
      setTab('Themes');
    } catch (error) {
      showError(error instanceof ApiError ? error.message : 'Unable to create theme.');
    } finally {
      setCreatingTheme(false);
    }
  };

  const goAssignSelected = () => {
    if (selectedIds.size === 0) {
      showError('Select at least one puzzle.');
      return;
    }
    router.push({
      pathname: '/coach/assign-puzzle',
      params: { puzzleIds: Array.from(selectedIds).join(',') },
    } as Href);
  };

  const goAssignTheme = (theme: CoachPuzzleTheme) => {
    router.push({
      pathname: '/coach/assign-puzzle',
      params: { themeId: String(theme.id), themeLabel: theme.label },
    } as Href);
  };

  const openPuzzle = (puzzle: PracticePuzzle) => {
    router.push(`/coach/puzzle/${puzzle.id}` as Href);
  };

  const browseTheme = (theme: CoachPuzzleTheme) => {
    setThemeLabel(theme.label);
    setTab('Puzzles');
    setFiltersOpen(true);
    setLoading(true);
    setSearched(true);
    void (async () => {
      try {
        const raw = await api.puzzles.list({
          theme: theme.key,
          page: 1,
          limit: PAGE_SIZE,
        });
        const parsed = parsePuzzleListPage(raw);
        setPuzzles(parsed.puzzles);
        setHasMore(parsed.hasMore);
        setPage(parsed.page);
        setSelectedIds(new Set());
      } catch {
        setPuzzles([]);
        setHasMore(false);
        showError('Unable to load puzzles.');
      } finally {
        setLoading(false);
      }
    })();
  };

  return (
    <CoachPage
      title="Puzzles"
      subtitle="Browse puzzles, manage themes, and assign them to your students."
      contentStyle={selectedIds.size > 0 ? styles.contentWithBar : undefined}>
      <View style={styles.tabs}>
        {TABS.map((item) => {
          const active = item === tab;
          return (
            <Pressable
              key={item}
              onPress={() => setTab(item)}
              style={[styles.tab, active ? styles.tabActive : null]}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}>
              <Text style={[styles.tabText, active ? styles.tabTextActive : null]}>{item}</Text>
            </Pressable>
          );
        })}
      </View>

      {tab === 'Puzzles' ? (
        <>
          <CoachCard style={styles.filtersCard}>
            <Pressable
              onPress={() => setFiltersOpen((open) => !open)}
              style={styles.filtersHeader}
              accessibilityRole="button">
              <Text style={styles.filtersTitle}>Search filters</Text>
              <SymbolView
                name={{
                  ios: filtersOpen ? 'chevron.up' : 'chevron.down',
                  android: filtersOpen ? 'expand_less' : 'expand_more',
                  web: filtersOpen ? 'expand_less' : 'expand_more',
                }}
                size={16}
                tintColor={Brand.navy}
              />
            </Pressable>

            {filtersOpen ? (
              <View style={styles.filtersBody}>
                <SelectField
                  label="Theme"
                  value={themeLabel}
                  onPress={() => setThemeSheetOpen(true)}
                />
                <View style={styles.row}>
                  <View style={styles.half}>
                    <Text style={styles.label}>Min Rating</Text>
                    <TextInput
                      value={minRating}
                      onChangeText={setMinRating}
                      placeholder="e.g. 800"
                      placeholderTextColor={Brand.muted}
                      keyboardType="number-pad"
                      style={styles.input}
                    />
                  </View>
                  <View style={styles.half}>
                    <Text style={styles.label}>Max Rating</Text>
                    <TextInput
                      value={maxRating}
                      onChangeText={setMaxRating}
                      placeholder="e.g. 1600"
                      placeholderTextColor={Brand.muted}
                      keyboardType="number-pad"
                      style={styles.input}
                    />
                  </View>
                </View>
                <View>
                  <Text style={styles.label}>Puzzle ID</Text>
                  <TextInput
                    value={puzzleIdQuery}
                    onChangeText={setPuzzleIdQuery}
                    placeholder="Lichess / internal ID"
                    placeholderTextColor={Brand.muted}
                    autoCapitalize="none"
                    style={styles.input}
                  />
                </View>
                <View style={styles.filterActions}>
                  <Pressable
                    onPress={() => void searchPuzzles(1, false)}
                    style={styles.searchButton}
                    accessibilityRole="button">
                    {loading && puzzles.length === 0 ? (
                      <ActivityIndicator color={Brand.navy} />
                    ) : (
                      <>
                        <SymbolView
                          name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }}
                          size={15}
                          tintColor={Brand.navy}
                        />
                        <Text style={styles.searchButtonText}>Search</Text>
                      </>
                    )}
                  </Pressable>
                  <Pressable
                    onPress={() => setCreateOpen(true)}
                    style={styles.outlineButton}
                    accessibilityRole="button">
                    <Text style={styles.outlineText}>+ Theme</Text>
                  </Pressable>
                </View>
                {selectedTheme ? (
                  <Pressable
                    onPress={() => goAssignTheme(selectedTheme)}
                    style={styles.assignThemeButton}
                    accessibilityRole="button">
                    <Text style={styles.assignThemeText}>
                      Assign “{selectedTheme.label}” theme
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : (
              <Text style={styles.filtersSummary} numberOfLines={1}>
                {themeLabel}
                {minRating || maxRating
                  ? ` · ${minRating || '…'}–${maxRating || '…'}`
                  : ''}
                {puzzleIdQuery.trim() ? ` · ${puzzleIdQuery.trim()}` : ''}
              </Text>
            )}
          </CoachCard>

          <View style={styles.listHeader}>
            <Text style={styles.listCount}>
              {searched
                ? `${puzzles.length}${hasMore ? '+' : ''} puzzle${puzzles.length === 1 ? '' : 's'}`
                : 'Puzzles'}
            </Text>
            {selectedIds.size > 0 ? (
              <Text style={styles.selectedCount}>{selectedIds.size} selected</Text>
            ) : null}
          </View>

          {loading && puzzles.length === 0 ? (
            <View style={styles.emptyBox}>
              <ActivityIndicator color={Brand.gold} />
            </View>
          ) : puzzles.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyIcon}>🧩</Text>
              <Text style={styles.emptyText}>
                {searched
                  ? 'No puzzles found matching your criteria.'
                  : 'Search to browse puzzles.'}
              </Text>
            </View>
          ) : (
            <View style={styles.puzzleList}>
              {puzzles.map((puzzle) => {
                const selected = selectedIds.has(puzzle.id);
                const opening = formatOpening(puzzle.openingTags);
                const themeChips = (puzzle.themes ?? []).slice(0, 3);
                return (
                  <View
                    key={puzzle.id}
                    style={[styles.puzzleCard, selected ? styles.puzzleCardSelected : null]}>
                    <Pressable
                      onPress={() => togglePuzzle(puzzle.id)}
                      style={styles.puzzleMain}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: selected }}>
                      <View
                        style={[styles.checkbox, selected ? styles.checkboxChecked : null]}>
                        {selected ? (
                          <SymbolView
                            name={{ ios: 'checkmark', android: 'check', web: 'check' }}
                            size={12}
                            tintColor={Brand.white}
                          />
                        ) : null}
                      </View>
                      <View style={styles.puzzleBody}>
                        <View style={styles.puzzleTop}>
                          <Text style={styles.puzzleId} numberOfLines={1}>
                            {puzzle.lichessId || puzzle.id}
                          </Text>
                          <View style={styles.ratingChip}>
                            <Text style={styles.ratingText}>{puzzle.rating ?? '—'}</Text>
                          </View>
                        </View>
                        {themeChips.length ? (
                          <View style={styles.chipRow}>
                            {themeChips.map((theme) => (
                              <View key={`${puzzle.id}-${theme}`} style={styles.themeChip}>
                                <Text style={styles.themeChipText} numberOfLines={1}>
                                  {formatThemeLabel(theme)}
                                </Text>
                              </View>
                            ))}
                            {(puzzle.themes?.length ?? 0) > 3 ? (
                              <Text style={styles.moreThemes}>
                                +{(puzzle.themes?.length ?? 0) - 3}
                              </Text>
                            ) : null}
                          </View>
                        ) : (
                          <Text style={styles.metaMuted}>No themes tagged</Text>
                        )}
                        <View style={styles.metaRow}>
                          {puzzle.popularity != null ? (
                            <Text style={styles.metaMuted}>Pop {puzzle.popularity}</Text>
                          ) : null}
                          {opening ? (
                            <Text style={styles.metaMuted} numberOfLines={1}>
                              {opening}
                            </Text>
                          ) : null}
                        </View>
                      </View>
                    </Pressable>
                    <Pressable
                      onPress={() => openPuzzle(puzzle)}
                      style={styles.viewButton}
                      accessibilityRole="button"
                      accessibilityLabel="View puzzle">
                      <SymbolView
                        name={{ ios: 'eye', android: 'visibility', web: 'visibility' }}
                        size={16}
                        tintColor={Brand.navy}
                      />
                      <Text style={styles.viewText}>View</Text>
                    </Pressable>
                  </View>
                );
              })}

              {hasMore ? (
                <Pressable
                  onPress={() => void searchPuzzles(page + 1, true)}
                  disabled={loading}
                  style={styles.loadMore}
                  accessibilityRole="button">
                  <Text style={styles.loadMoreText}>{loading ? 'Loading…' : 'Load more'}</Text>
                </Pressable>
              ) : null}
            </View>
          )}
        </>
      ) : themesLoading ? (
        <View style={styles.emptyBox}>
          <ActivityIndicator color={Brand.gold} />
        </View>
      ) : (
        <>
          <View style={styles.themeSectionBlock}>
            <View style={styles.sectionHeading}>
              <SymbolView
                name={{ ios: 'lock.fill', android: 'lock', web: 'lock' }}
                size={16}
                tintColor={Brand.subtitle}
              />
              <Text style={styles.sectionTitle}>System Themes</Text>
            </View>
            <Text style={styles.sectionBody}>
              Built-in Lichess themes. Use these when browsing or assigning puzzles.
            </Text>
            {systemThemes.length === 0 ? (
              <View style={styles.systemEmpty}>
                <Text style={styles.emptyText}>No system themes found.</Text>
              </View>
            ) : (
              <View style={styles.themeList}>
                {systemThemes.map((theme) => (
                  <Pressable
                    key={theme.id}
                    onPress={() => browseTheme(theme)}
                    style={styles.systemThemeCard}
                    accessibilityRole="button">
                    <View style={styles.themeCardCopy}>
                      <Text style={styles.themeCardTitle} numberOfLines={1}>
                        {theme.label}
                      </Text>
                      <Text style={styles.themeCardMeta}>
                        {theme.puzzleCount} puzzle{theme.puzzleCount === 1 ? '' : 's'}
                      </Text>
                    </View>
                    <Text style={styles.themeCardAction}>Browse</Text>
                  </Pressable>
                ))}
              </View>
            )}
          </View>

          <View style={styles.themeSectionBlock}>
            <View style={styles.customHeader}>
              <View style={styles.customCopy}>
                <View style={styles.sectionHeading}>
                  <SymbolView
                    name={{ ios: 'lock.open.fill', android: 'lock_open', web: 'lock_open' }}
                    size={16}
                    tintColor={Brand.subtitle}
                  />
                  <Text style={styles.sectionTitle}>Custom Themes</Text>
                </View>
                <Text style={styles.sectionBody}>
                  Create your own themes and add puzzles to them.
                </Text>
              </View>
              <Pressable
                onPress={() => setCreateOpen(true)}
                style={styles.createThemeBtn}
                accessibilityRole="button">
                <SymbolView
                  name={{ ios: 'plus', android: 'add', web: 'add' }}
                  size={14}
                  tintColor={Brand.navy}
                />
                <Text style={styles.createThemeText}>Create Theme</Text>
              </Pressable>
            </View>

            {customThemes.length === 0 ? (
              <View style={styles.dashedBox}>
                <Text style={styles.emptyIcon}>🧩</Text>
                <Text style={styles.emptyText}>No custom themes yet</Text>
                <PrimaryButton label="+ Create Theme" onPress={() => setCreateOpen(true)} />
              </View>
            ) : (
              <View style={styles.themeList}>
                {customThemes.map((theme) => (
                  <View key={theme.id} style={styles.customThemeCard}>
                    <View style={styles.customThemeTop}>
                      <View style={styles.customTitleRow}>
                        <Text style={styles.themeCardTitle} numberOfLines={1}>
                          {theme.label}
                        </Text>
                        {theme.isOwn ? (
                          <View style={styles.mineBadge}>
                            <Text style={styles.mineBadgeText}>Mine</Text>
                          </View>
                        ) : null}
                      </View>
                      {theme.description ? (
                        <Text style={styles.themeDescription} numberOfLines={2}>
                          {theme.description}
                        </Text>
                      ) : null}
                      <Text style={styles.themeCardMeta}>
                        {theme.puzzleCount} puzzle{theme.puzzleCount === 1 ? '' : 's'}
                      </Text>
                    </View>

                    {theme.isOwn ? (
                      <Pressable
                        onPress={() =>
                          router.push({
                            pathname: '/coach/add-theme-puzzles/[themeId]',
                            params: {
                              themeId: String(theme.id),
                              themeLabel: theme.label,
                            },
                          } as Href)
                        }
                        style={styles.addPuzzlesBtn}
                        accessibilityRole="button">
                        <SymbolView
                          name={{
                            ios: 'puzzlepiece.extension.fill',
                            android: 'extension',
                            web: 'extension',
                          }}
                          size={15}
                          tintColor={Brand.gold}
                        />
                        <Text style={styles.addPuzzlesText}>Add Puzzles</Text>
                      </Pressable>
                    ) : (
                      <Text style={styles.viewOnlyNote}>Admin theme — view only</Text>
                    )}
                  </View>
                ))}
              </View>
            )}
          </View>
        </>
      )}

      {tab === 'Puzzles' && selectedIds.size > 0 ? (
        <View style={styles.assignBar}>
          <Text style={styles.assignBarCopy}>
            {selectedIds.size} puzzle{selectedIds.size === 1 ? '' : 's'} selected
          </Text>
          <Pressable
            onPress={goAssignSelected}
            style={styles.assignBarButton}
            accessibilityRole="button">
            <Text style={styles.assignBarButtonText}>Assign Selected</Text>
          </Pressable>
        </View>
      ) : null}

      <OptionSheet
        visible={themeSheetOpen}
        title="All Themes"
        options={themeOptions}
        selected={themeLabel}
        onSelect={setThemeLabel}
        onClose={() => setThemeSheetOpen(false)}
        searchable
        searchPlaceholder="Search themes…"
      />
      <CreateThemeModal
        visible={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreate={(name, description) => {
          void handleCreateTheme(name, description);
        }}
      />
    </CoachPage>
  );
}

const styles = StyleSheet.create({
  contentWithBar: {
    paddingBottom: 88,
  },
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
    fontWeight: '600',
  },
  tabTextActive: {
    color: Brand.navy,
    fontWeight: '800',
  },
  filtersCard: {
    gap: 10,
  },
  filtersHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  filtersTitle: {
    color: Brand.navy,
    fontSize: 15,
    fontWeight: '800',
  },
  filtersBody: {
    gap: 10,
  },
  filtersSummary: {
    color: Brand.subtitle,
    fontSize: 13,
  },
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  half: {
    flex: 1,
    gap: 6,
  },
  label: {
    color: Brand.label,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  input: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.inputBackground,
    paddingHorizontal: 12,
    color: Brand.navy,
    fontSize: 14,
  },
  filterActions: {
    flexDirection: 'row',
    gap: 8,
  },
  searchButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: Brand.gold,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  searchButtonText: {
    color: Brand.navy,
    fontWeight: '800',
    fontSize: 14,
  },
  outlineButton: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Brand.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outlineText: {
    color: Brand.navy,
    fontWeight: '700',
  },
  assignThemeButton: {
    minHeight: 42,
    borderRadius: 12,
    backgroundColor: Brand.navy,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  assignThemeText: {
    color: Brand.white,
    fontWeight: '700',
    fontSize: 13,
  },
  listHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  listCount: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '800',
  },
  selectedCount: {
    color: Brand.gold,
    fontSize: 13,
    fontWeight: '700',
  },
  puzzleList: {
    gap: 10,
  },
  puzzleCard: {
    backgroundColor: Brand.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Brand.border,
    overflow: 'hidden',
  },
  puzzleCardSelected: {
    borderColor: Brand.gold,
    backgroundColor: '#FFFCF3',
  },
  puzzleMain: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Brand.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
    backgroundColor: Brand.white,
  },
  checkboxChecked: {
    backgroundColor: Brand.navy,
    borderColor: Brand.navy,
  },
  puzzleBody: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  puzzleTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  puzzleId: {
    flex: 1,
    color: Brand.navy,
    fontSize: 15,
    fontWeight: '800',
  },
  ratingChip: {
    borderRadius: 999,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  ratingText: {
    color: Brand.navy,
    fontSize: 12,
    fontWeight: '800',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    alignItems: 'center',
  },
  themeChip: {
    borderRadius: 999,
    backgroundColor: Brand.page,
    borderWidth: 1,
    borderColor: Brand.border,
    paddingHorizontal: 8,
    paddingVertical: 3,
    maxWidth: '48%',
  },
  themeChipText: {
    color: Brand.subtitle,
    fontSize: 11,
    fontWeight: '600',
  },
  moreThemes: {
    color: Brand.muted,
    fontSize: 11,
    fontWeight: '700',
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  metaMuted: {
    color: Brand.muted,
    fontSize: 12,
  },
  viewButton: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Brand.border,
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: Brand.page,
  },
  viewText: {
    color: Brand.navy,
    fontWeight: '700',
    fontSize: 13,
  },
  loadMore: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadMoreText: {
    color: Brand.navy,
    fontWeight: '700',
  },
  emptyBox: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.white,
    padding: 24,
    alignItems: 'center',
    gap: 8,
  },
  dashedBox: {
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: Brand.border,
    padding: 20,
    alignItems: 'center',
    gap: 10,
  },
  emptyIcon: {
    fontSize: 28,
  },
  emptyText: {
    color: Brand.subtitle,
    fontSize: 14,
    textAlign: 'center',
  },
  themeSectionBlock: {
    gap: 10,
  },
  sectionHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitle: {
    color: Brand.navy,
    fontSize: 16,
    fontWeight: '800',
  },
  sectionBody: {
    color: Brand.subtitle,
    fontSize: 13,
    lineHeight: 18,
  },
  systemEmpty: {
    borderRadius: 14,
    backgroundColor: Brand.inputBackground,
    paddingVertical: 28,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  customHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  customCopy: {
    flex: 1,
    gap: 4,
    minWidth: 0,
  },
  createThemeBtn: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: Brand.gold,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  createThemeText: {
    color: Brand.navy,
    fontWeight: '800',
    fontSize: 12,
  },
  themeList: {
    gap: 10,
  },
  systemThemeCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.white,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  customThemeCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.white,
    padding: 14,
    gap: 12,
  },
  customThemeTop: {
    gap: 6,
  },
  customTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  themeCardCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  themeCardTitle: {
    color: Brand.navy,
    fontSize: 15,
    fontWeight: '800',
    flexShrink: 1,
  },
  mineBadge: {
    borderRadius: 999,
    backgroundColor: '#DBEAFE',
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  mineBadgeText: {
    color: '#1D4ED8',
    fontSize: 10,
    fontWeight: '800',
  },
  themeDescription: {
    color: Brand.subtitle,
    fontSize: 13,
    lineHeight: 18,
  },
  themeCardMeta: {
    color: Brand.subtitle,
    fontSize: 12,
  },
  addPuzzlesBtn: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Brand.gold,
    backgroundColor: Brand.white,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  addPuzzlesText: {
    color: Brand.navy,
    fontWeight: '800',
    fontSize: 14,
  },
  viewOnlyNote: {
    color: Brand.muted,
    fontSize: 12,
    fontWeight: '600',
  },
  themeCardAction: {
    color: Brand.navySoft,
    fontWeight: '700',
    fontSize: 13,
  },
  assignBar: {
    marginTop: 4,
    borderRadius: 14,
    backgroundColor: Brand.navy,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  assignBarCopy: {
    color: Brand.white,
    fontWeight: '600',
    fontSize: 13,
    flex: 1,
  },
  assignBarButton: {
    backgroundColor: Brand.gold,
    borderRadius: 10,
    paddingHorizontal: 14,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  assignBarButtonText: {
    color: Brand.navy,
    fontWeight: '800',
    fontSize: 13,
  },
});
