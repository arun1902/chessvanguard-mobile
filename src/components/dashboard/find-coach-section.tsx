import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Brand } from '@/constants/brand';

export type FeaturedCoachCard = {
  id: string;
  name: string;
  initial: string;
  languages: string[];
  bio: string;
  priceLabel: string;
};

type FindCoachSectionProps = {
  coach?: FeaturedCoachCard | null;
  loading?: boolean;
  assignedCoachName?: string | null;
  onBookDemo?: () => void;
  onBrowseCoaches?: () => void;
};

export function FindCoachSection({
  coach,
  loading = false,
  assignedCoachName,
  onBookDemo,
  onBrowseCoaches,
}: FindCoachSectionProps) {
  if (assignedCoachName) {
    return (
      <View style={styles.section}>
        <View style={styles.header}>
          <Text style={styles.title}>Your Coach</Text>
          <Text style={styles.subtitle}>You&apos;re training with {assignedCoachName}.</Text>
        </View>
        <View style={styles.card}>
          <Text style={styles.bio}>
            Open Classes to join sessions, or browse more coaches anytime.
          </Text>
          <Pressable
            onPress={onBrowseCoaches}
            style={({ pressed }) => [styles.button, pressed ? styles.buttonPressed : null]}
            accessibilityRole="button">
            <Text style={styles.buttonText}>Browse Coaches</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={styles.title}>Find Your Coach</Text>
        <Text style={styles.subtitle}>Browse coaches, compare fit, and book a demo in one place.</Text>
      </View>

      <View style={styles.card}>
        {loading ? (
          <Text style={styles.bio}>Loading coaches…</Text>
        ) : coach ? (
          <>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{coach.initial}</Text>
            </View>
            <View style={styles.body}>
              <Text style={styles.coachName}>{coach.name}</Text>
              <View style={styles.tags}>
                {coach.languages.slice(0, 4).map((language) => (
                  <View key={language} style={styles.tag}>
                    <Text style={styles.tagText}>{language}</Text>
                  </View>
                ))}
              </View>
              {coach.bio ? (
                <Text style={styles.bio} numberOfLines={2}>
                  {coach.bio}
                </Text>
              ) : null}
              {coach.priceLabel ? <Text style={styles.price}>{coach.priceLabel}</Text> : null}
            </View>
            <Pressable
              onPress={onBookDemo}
              style={({ pressed }) => [styles.button, pressed ? styles.buttonPressed : null]}
              accessibilityRole="button"
              accessibilityLabel="Book Demo">
              <Text style={styles.buttonText}>Book Demo</Text>
            </Pressable>
          </>
        ) : (
          <>
            <Text style={styles.bio}>No featured coach right now. Browse the full list to book a demo.</Text>
            <Pressable
              onPress={onBrowseCoaches}
              style={({ pressed }) => [styles.button, pressed ? styles.buttonPressed : null]}
              accessibilityRole="button">
              <Text style={styles.buttonText}>Browse Coaches</Text>
            </Pressable>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 12,
  },
  header: {
    gap: 4,
  },
  title: {
    color: Brand.navy,
    fontSize: 17,
    fontWeight: '800',
  },
  subtitle: {
    color: Brand.subtitle,
    fontSize: 13,
    lineHeight: 18,
  },
  card: {
    backgroundColor: Brand.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Brand.border,
    padding: 14,
    gap: 12,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: Brand.navy,
    fontSize: 18,
    fontWeight: '800',
  },
  body: {
    gap: 8,
  },
  coachName: {
    color: Brand.navy,
    fontSize: 16,
    fontWeight: '800',
  },
  tags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  tag: {
    backgroundColor: Brand.inputBackground,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Brand.border,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  tagText: {
    color: Brand.label,
    fontSize: 11,
    fontWeight: '600',
  },
  bio: {
    color: Brand.subtitle,
    fontSize: 13,
    lineHeight: 18,
  },
  price: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '800',
  },
  button: {
    height: 42,
    borderRadius: 12,
    backgroundColor: Brand.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonPressed: {
    opacity: 0.9,
  },
  buttonText: {
    color: Brand.white,
    fontSize: 14,
    fontWeight: '700',
  },
});
