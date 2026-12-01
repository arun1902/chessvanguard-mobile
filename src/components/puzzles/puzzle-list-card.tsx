import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Brand } from '@/constants/brand';
import { difficultyFromRating, formatThemeLabel } from '@/features/puzzles/difficulty';

type PuzzleListCardProps = {
  title?: string;
  rating?: number | null;
  themes?: string[] | null;
  isSolved?: boolean;
  attempts?: number;
  onPress: () => void;
};

export function PuzzleListCard({
  title,
  rating,
  themes,
  isSolved = false,
  attempts = 0,
  onPress,
}: PuzzleListCardProps) {
  const difficulty = difficultyFromRating(rating);
  const themeLabel = themes?.[0] ? formatThemeLabel(themes[0]) : null;
  const state = isSolved ? 'solved' : attempts > 0 ? 'retry' : 'fresh';

  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.card,
        state === 'solved' ? styles.solved : null,
        state === 'retry' ? styles.retry : null,
      ]}
      accessibilityRole="button"
      accessibilityLabel={title ?? 'Open puzzle'}>
      <Text style={styles.icon}>{isSolved ? '⭐' : attempts > 0 ? '🔁' : '♟️'}</Text>
      <View style={styles.copy}>
        <Text style={styles.title}>{title ?? (isSolved ? 'Conquered!' : 'Tap to play')}</Text>
        <Text style={styles.meta}>
          {[difficulty, rating != null ? `Rating ${rating}` : null, themeLabel]
            .filter(Boolean)
            .join(' · ') || 'Puzzle'}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.white,
  },
  solved: {
    backgroundColor: '#ECFDF5',
    borderColor: '#86EFAC',
  },
  retry: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FCD34D',
  },
  icon: {
    fontSize: 22,
  },
  copy: {
    flex: 1,
    gap: 2,
  },
  title: {
    color: Brand.navy,
    fontSize: 15,
    fontWeight: '700',
  },
  meta: {
    color: Brand.subtitle,
    fontSize: 12,
  },
});
