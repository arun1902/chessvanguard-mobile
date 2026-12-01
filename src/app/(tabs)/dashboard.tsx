import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DashboardHeader } from '@/components/dashboard/dashboard-header';
import {
  FindCoachSection,
  type FeaturedCoachCard,
} from '@/components/dashboard/find-coach-section';
import { ParentsChest } from '@/components/dashboard/parents-chest';
import { StreakSection } from '@/components/dashboard/streak-section';
import { TacticianHq } from '@/components/dashboard/tactician-hq';
import { WelcomeBanner } from '@/components/dashboard/welcome-banner';
import { Brand } from '@/constants/brand';
import { STATION_ROUTES } from '@/constants/student-nav';
import { BottomTabInset } from '@/constants/theme';
import { useAuth } from '@/features/auth/session';
import { api } from '@/services/api';

function comingSoon(feature: string) {
  Alert.alert('Coming soon', `${feature} will connect to ChessVanguard next.`);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export default function StudentDashboardScreen() {
  const { user } = useAuth();
  const [streakLoading, setStreakLoading] = useState(true);
  const [currentStreak, setCurrentStreak] = useState(0);
  const [longestStreak, setLongestStreak] = useState(0);
  const [coachLoading, setCoachLoading] = useState(true);
  const [assignedCoachName, setAssignedCoachName] = useState<string | null>(null);
  const [featuredCoach, setFeaturedCoach] = useState<FeaturedCoachCard | null>(null);

  const loadDashboard = useCallback(async () => {
    if (!user?.id) return;
    setStreakLoading(true);
    setCoachLoading(true);
    try {
      const [weekly, details, coaches] = await Promise.all([
        api.students.getWeeklyReport(user.id).catch(() => null),
        api.students.getDetails(user.id).catch(() => null),
        api.students.listAvailableCoaches({ page: 1, limit: 1 }).catch(() => null),
      ]);

      const weeklyRecord = asRecord(weekly);
      setCurrentStreak(readNumber(weeklyRecord?.current_streak));
      setLongestStreak(readNumber(weeklyRecord?.longest_streak));

      const detailsRecord = asRecord(details);
      const coachObj = asRecord(detailsRecord?.coach) ?? asRecord(detailsRecord?.coachId);
      const assignedName =
        readString(coachObj?.name) ||
        readString(detailsRecord?.coachName) ||
        (typeof detailsRecord?.coachId === 'string' && detailsRecord.coachId ? 'Assigned coach' : '');
      setAssignedCoachName(assignedName || null);

      const coachesRecord = asRecord(coaches);
      const list = Array.isArray(coaches)
        ? coaches
        : Array.isArray(coachesRecord?.coaches)
          ? coachesRecord.coaches
          : Array.isArray(coachesRecord?.data)
            ? coachesRecord.data
            : [];
      const first = asRecord(list[0]);
      if (first) {
        const name = readString(first.name) || 'Coach';
        const languages = Array.isArray(first.languages)
          ? first.languages.filter((item): item is string => typeof item === 'string')
          : [];
        const price =
          readNumber(first.listingDemoPrice) ||
          readNumber(first.perDemoRate) ||
          readNumber(first.demoPrice);
        setFeaturedCoach({
          id: readString(first.id),
          name,
          initial: name.trim().charAt(0).toUpperCase() || 'C',
          languages,
          bio: readString(first.bio) || readString(first.specialization),
          priceLabel: price > 0 ? `Demo from ₹${price}` : 'Book a free/demo session',
        });
      } else {
        setFeaturedCoach(null);
      }
    } finally {
      setStreakLoading(false);
      setCoachLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          bounces>
          <DashboardHeader onShopPress={() => router.push('/refill')} />

          <WelcomeBanner onStartLearning={() => router.push('/coaches')} />

          <TacticianHq
            onStationPress={(id) => {
              const href = STATION_ROUTES[id];
              if (href) {
                router.push(href);
                return;
              }
              comingSoon(id);
            }}
          />

          <StreakSection
            currentStreak={currentStreak}
            longestStreak={longestStreak}
            loading={streakLoading}
            onOpenPuzzles={() => router.push('/puzzles')}
          />

          <FindCoachSection
            coach={featuredCoach}
            loading={coachLoading}
            assignedCoachName={assignedCoachName}
            onBookDemo={() => router.push('/coaches')}
            onBrowseCoaches={() => router.push('/coaches')}
          />

          <ParentsChest />
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Brand.page,
  },
  safeArea: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: (BottomTabInset ?? 0) + 28,
    gap: 18,
  },
});
