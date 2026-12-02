import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Brand } from '@/constants/brand';
import { difficultyFromRating, formatThemeLabel } from '@/features/puzzles/difficulty';

type PuzzleListCardProps = {
  title?: string;
  rating?: number | null;
  themes?: string[] | null;
  isSolved?: boolean;
  attempts?: number;
  index?: number;
  isNext?: boolean;
  onPress: () => void;
};

export function PuzzleListCard({
  title,
  rating,
  themes,
  isSolved = false,
  attempts = 0,
  index,
  isNext = false,
  onPress,
}: PuzzleListCardProps) {
  const difficulty = difficultyFromRating(rating);
  const themeLabel = themes?.[0] ? formatThemeLabel(themes[0]) : null;
  const state = isSolved ? 'solved' : attempts > 0 ? 'retry' : isNext ? 'next' : 'fresh';
  const statusLabel =
    state === 'solved' ? 'Solved' : state === 'retry' ? 'Try again' : state === 'next' ? 'Up next' : 'Ready';

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        state === 'solved' ? styles.solved : null,
        state === 'retry' ? styles.retry : null,
        state === 'next' ? styles.next : null,
        pressed ? styles.pressed : null,
      ]}
      accessibilityRole="button"
      accessibilityLabel={title ?? 'Open puzzle'}>
      <View
        style={[
          styles.badge,
          state === 'solved' ? styles.badgeSolved : null,
          state === 'retry' ? styles.badgeRetry : null,
          state === 'next' ? styles.badgeNext : null,
        ]}>
        {typeof index === 'number' ? (
          <Text
            style={[
              styles.badgeText,
              state === 'solved' || state === 'next' ? styles.badgeTextOnDark : null,
            ]}>
            {index}
          </Text>
        ) : (
          <SymbolView
            name={{
              ios: isSolved ? 'star.fill' : 'puzzlepiece.extension',
              android: isSolved ? 'star' : 'extension',
              web: isSolved ? 'star' : 'extension',
            }}
            size={16}
            tintColor={state === 'solved' || state === 'next' ? Brand.white : Brand.navy}
          />
        )}
      </View>

      <View style={styles.copy}>
        <View style={styles.titleRow}>
          <Text style={styles.title} numberOfLines={1}>
            {title ?? (isSolved ? 'Conquered!' : 'Tap to play')}
          </Text>
          <View
            style={[
              styles.statusPill,
              state === 'solved' ? styles.statusSolved : null,
              state === 'retry' ? styles.statusRetry : null,
              state === 'next' ? styles.statusNext : null,
            ]}>
            <Text
              style={[
                styles.statusText,
                state === 'solved' || state === 'next' ? styles.statusTextOnDark : null,
              ]}>
              {statusLabel}
            </Text>
          </View>
        </View>
        <Text style={styles.meta} numberOfLines={1}>
          {[difficulty, rating != null ? `Rating ${rating}` : null, themeLabel]
            .filter(Boolean)
            .join(' · ') || 'Puzzle'}
          {attempts > 0 && !isSolved ? ` · ${attempts} attempt${attempts === 1 ? '' : 's'}` : ''}
        </Text>
      </View>

      <SymbolView
        name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
        size={16}
        tintColor={Brand.muted}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.white,
  },
  pressed: {
    opacity: 0.92,
    transform: [{ scale: 0.995 }],
  },
  solved: {
    backgroundColor: '#ECFDF5',
    borderColor: '#86EFAC',
  },
  retry: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FCD34D',
  },
  next: {
    backgroundColor: '#FFF8E7',
    borderColor: Brand.gold,
  },
  badge: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.inputBackground,
    borderWidth: 1,
    borderColor: Brand.border,
  },
  badgeSolved: {
    backgroundColor: '#15803D',
    borderColor: '#15803D',
  },
  badgeRetry: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
  },
  badgeNext: {
    backgroundColor: Brand.navy,
    borderColor: Brand.navy,
  },
  badgeText: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '800',
  },
  badgeTextOnDark: {
    color: Brand.white,
  },
  copy: {
    flex: 1,
    gap: 4,
    minWidth: 0,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    flex: 1,
    color: Brand.navy,
    fontSize: 15,
    fontWeight: '800',
  },
  meta: {
    color: Brand.subtitle,
    fontSize: 12,
    lineHeight: 16,
  },
  statusPill: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    backgroundColor: Brand.inputBackground,
    borderWidth: 1,
    borderColor: Brand.border,
  },
  statusSolved: {
    backgroundColor: '#15803D',
    borderColor: '#15803D',
  },
  statusRetry: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
  },
  statusNext: {
    backgroundColor: Brand.gold,
    borderColor: Brand.gold,
  },
  statusText: {
    color: Brand.navySoft,
    fontSize: 10,
    fontWeight: '800',
  },
  statusTextOnDark: {
    color: Brand.white,
  },
});
