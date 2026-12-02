import { SymbolView } from 'expo-symbols';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Brand } from '@/constants/brand';
import { initialsFromName } from '@/utils/format';

type TrainingCoachCardProps = {
  coachName?: string | null;
  specialization?: string | null;
  loading?: boolean;
  postDemo?: boolean;
  latestDemoCoachName?: string | null;
  latestDemoMeta?: string | null;
};

export function TrainingCoachCard({
  coachName,
  specialization,
  loading = false,
  postDemo = false,
  latestDemoCoachName,
  latestDemoMeta,
}: TrainingCoachCardProps) {
  const name = coachName?.trim() || latestDemoCoachName?.trim() || '';
  const initial = initialsFromName(name || 'Coach', 'C');

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <SymbolView
          name={{ ios: 'person.fill', android: 'person', web: 'person' }}
          size={14}
          tintColor={Brand.gold}
        />
        <Text style={styles.headerText}>TRAINING COACH</Text>
      </View>

      {loading ? (
        <Text style={styles.muted}>Loading coach…</Text>
      ) : postDemo && !coachName ? (
        <View style={styles.postDemo}>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>Demo Completed</Text>
          </View>
          {latestDemoMeta ? <Text style={styles.meta}>{latestDemoMeta}</Text> : null}
          <Text style={styles.body}>We hope you enjoyed your demo class!</Text>
          <Text style={styles.body}>
            Ready to continue your chess journey? Subscribe now to unlock regular classes with{' '}
            <Text style={styles.emphasis}>{latestDemoCoachName || 'your coach'}</Text>.
          </Text>
          <Pressable
            onPress={() => router.push('/refill')}
            style={({ pressed }) => [styles.primaryBtn, pressed ? styles.pressed : null]}
            accessibilityRole="button"
            accessibilityLabel="Subscribe to Classes">
            <Text style={styles.primaryBtnText}>Subscribe to Classes →</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/support')}
            style={styles.linkBtn}
            accessibilityRole="button">
            <Text style={styles.linkText}>Facing an issue? Get Help</Text>
          </Pressable>
        </View>
      ) : name ? (
        <View style={styles.coachRow}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initial}</Text>
          </View>
          <View style={styles.coachCopy}>
            <Text style={styles.coachName}>{name}</Text>
            <Text style={styles.specialization}>
              {(specialization || 'General Chess').toUpperCase()}
            </Text>
          </View>
        </View>
      ) : (
        <View style={styles.empty}>
          <Text style={styles.body}>No training coach assigned yet.</Text>
          <Pressable
            onPress={() => router.push('/coaches')}
            style={({ pressed }) => [styles.primaryBtn, pressed ? styles.pressed : null]}
            accessibilityRole="button"
            accessibilityLabel="Find a coach">
            <Text style={styles.primaryBtnText}>Find a Coach</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Brand.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Brand.border,
    padding: 16,
    gap: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerText: {
    color: Brand.subtitle,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  muted: {
    color: Brand.subtitle,
    fontSize: 13,
  },
  coachRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: Brand.gold,
    fontSize: 20,
    fontWeight: '800',
  },
  coachCopy: {
    flex: 1,
    gap: 2,
  },
  coachName: {
    color: Brand.navy,
    fontSize: 20,
    fontWeight: '800',
  },
  specialization: {
    color: Brand.muted,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  postDemo: {
    gap: 10,
  },
  badge: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.inputBackground,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeText: {
    color: Brand.navy,
    fontSize: 11,
    fontWeight: '700',
  },
  meta: {
    color: Brand.subtitle,
    fontSize: 12,
    lineHeight: 17,
  },
  body: {
    color: Brand.subtitle,
    fontSize: 13,
    lineHeight: 19,
  },
  emphasis: {
    color: Brand.navy,
    fontWeight: '700',
  },
  primaryBtn: {
    marginTop: 4,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: Brand.navy,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  primaryBtnText: {
    color: Brand.white,
    fontSize: 14,
    fontWeight: '800',
  },
  linkBtn: {
    alignItems: 'center',
    paddingVertical: 4,
  },
  linkText: {
    color: Brand.subtitle,
    fontSize: 13,
    fontWeight: '600',
  },
  empty: {
    gap: 12,
  },
  pressed: {
    opacity: 0.88,
  },
});
