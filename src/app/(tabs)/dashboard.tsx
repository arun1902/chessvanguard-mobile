import { router, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useState } from 'react';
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
import { TrainingCoachCard } from '@/components/dashboard/training-coach-card';
import { UpcomingClassCard } from '@/components/dashboard/upcoming-class-card';
import { WelcomeBanner } from '@/components/dashboard/welcome-banner';
import {
  PendingDemoPaymentCard,
  type PendingDemoReservation,
} from '@/components/payments/pending-demo-payment';
import { useToast } from '@/components/ui/app-toast';
import { Brand } from '@/constants/brand';
import { STATION_ROUTES } from '@/constants/student-nav';
import { BottomTabInset } from '@/constants/theme';
import { useAuth } from '@/features/auth/session';
import { useMyClasses } from '@/hooks/use-my-classes';
import { api, type ClassItem } from '@/services/api';
import { formatClassDate } from '@/utils/format';
import { parseTimeTo24h } from '@/utils/time';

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

function parsePendingReservation(payload: unknown): PendingDemoReservation | null {
  const root = asRecord(payload);
  const reservation = asRecord(root?.reservation) ?? root;
  if (!reservation) return null;
  const id = readString(reservation.id);
  const timingId = readString(reservation.timingId);
  const holdExpiresAt = readString(reservation.holdExpiresAt);
  if (!id || !timingId || !holdExpiresAt) return null;
  return {
    id,
    timingId,
    coachName: readString(reservation.coachName) || undefined,
    scheduledDate: readString(reservation.scheduledDate) || undefined,
    classType: readString(reservation.classType) || undefined,
    payments_session_id: readString(reservation.payments_session_id) || undefined,
    amount: Number.isFinite(Number(reservation.amount)) ? Number(reservation.amount) : undefined,
    holdExpiresAt,
  };
}

function resolveTime24h(time: string): string {
  return parseTimeTo24h(time) || time;
}

function classStartMs(item: ClassItem): number {
  const ms = new Date(`${item.scheduledDate}T${resolveTime24h(item.time)}:00`).getTime();
  return Number.isFinite(ms) ? ms : Number.MAX_SAFE_INTEGER;
}

function classEndMs(item: ClassItem): number {
  if (item.scheduledEndAt) {
    const end = new Date(item.scheduledEndAt).getTime();
    if (Number.isFinite(end)) return end;
  }
  const start = classStartMs(item);
  if (!Number.isFinite(start) || start === Number.MAX_SAFE_INTEGER) return 0;
  return start + 60 * 60 * 1000;
}

function isFutureOrLiveClass(item: ClassItem): boolean {
  return classEndMs(item) >= Date.now();
}

function formatDisplayTime(time: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!match) return time;
  const hours = Number(match[1]);
  const minutes = match[2];
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const hour12 = hours % 12 || 12;
  return `${hour12}:${minutes} ${suffix}`;
}

export default function StudentDashboardScreen() {
  const { user } = useAuth();
  const { showSuccess, showError } = useToast();
  const { classes, loading: classesLoading, refresh: refreshClasses } = useMyClasses(
    'All classes',
    'All time',
  );
  const [streakLoading, setStreakLoading] = useState(true);
  const [currentStreak, setCurrentStreak] = useState(0);
  const [longestStreak, setLongestStreak] = useState(0);
  const [coachLoading, setCoachLoading] = useState(true);
  const [assignedCoachName, setAssignedCoachName] = useState<string | null>(null);
  const [coachSpecialization, setCoachSpecialization] = useState<string | null>(null);
  const [featuredCoach, setFeaturedCoach] = useState<FeaturedCoachCard | null>(null);
  const [pendingReservation, setPendingReservation] = useState<PendingDemoReservation | null>(null);
  const [studentPhone, setStudentPhone] = useState<string | null>(null);

  const loadPendingBooking = useCallback(async () => {
    try {
      const resp = await api.students.getMyPendingBooking();
      setPendingReservation(parsePendingReservation(resp));
    } catch {
      setPendingReservation(null);
    }
  }, []);

  const loadDashboard = useCallback(async () => {
    if (!user?.id) return;
    setStreakLoading(true);
    setCoachLoading(true);
    try {
      const [weekly, details, coaches] = await Promise.all([
        api.students.getWeeklyReport(user.id).catch(() => null),
        api.students.getDetails(user.id).catch(() => null),
        api.students.listAvailableCoaches({ page: 1, limit: 1 }).catch(() => null),
        loadPendingBooking(),
      ]);

      const weeklyRecord = asRecord(weekly);
      setCurrentStreak(readNumber(weeklyRecord?.current_streak));
      setLongestStreak(readNumber(weeklyRecord?.longest_streak));

      const detailsRecord = asRecord(details);
      const phone =
        readString(detailsRecord?.mobileNumber)
        || readString(detailsRecord?.phone)
        || readString(asRecord(detailsRecord?.parent)?.mobileNumber);
      setStudentPhone(phone || null);
      const coachObj = asRecord(detailsRecord?.coach) ?? asRecord(detailsRecord?.coachId);
      const assignedName =
        readString(coachObj?.name) ||
        readString(detailsRecord?.coachName) ||
        (typeof detailsRecord?.coachId === 'string' && detailsRecord.coachId ? 'Assigned coach' : '');
      setAssignedCoachName(assignedName || null);
      setCoachSpecialization(
        readString(coachObj?.specialization) || readString(detailsRecord?.specialization) || null,
      );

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
  }, [loadPendingBooking, user?.id]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadDashboard();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadDashboard]);

  useFocusEffect(
    useCallback(() => {
      void loadPendingBooking();
      void refreshClasses();
    }, [loadPendingBooking, refreshClasses]),
  );

  const regularClasses = useMemo(
    () => classes.filter((item) => item.type === 'Regular'),
    [classes],
  );
  const completedDemos = useMemo(
    () =>
      classes
        .filter((item) => item.type === 'Demo' && item.status === 'completed')
        .sort((a, b) => classStartMs(b) - classStartMs(a)),
    [classes],
  );
  const latestDemo = completedDemos[0] ?? null;
  const hasActiveEnrollment = Boolean(assignedCoachName || regularClasses.length > 0);
  const shouldShowPostDemoSubscription = !hasActiveEnrollment && completedDemos.length > 0;
  const shouldShowCoachSelection =
    !hasActiveEnrollment
    && !classes.some(
      (item) =>
        item.type === 'Demo'
        && (item.status === 'upcoming' || item.status === 'unresolved')
        && isFutureOrLiveClass(item),
    );

  const upcomingClass = useMemo(() => {
    const upcomingPool = shouldShowPostDemoSubscription
      ? classes.filter(
          (item) =>
            (item.status === 'upcoming' || item.status === 'unresolved')
            && item.type !== 'Demo'
            && isFutureOrLiveClass(item),
        )
      : classes.filter(
          (item) =>
            (item.status === 'upcoming' || item.status === 'unresolved')
            && isFutureOrLiveClass(item),
        );

    return [...upcomingPool].sort((a, b) => classStartMs(a) - classStartMs(b))[0] ?? null;
  }, [classes, shouldShowPostDemoSubscription]);

  const rateableDemo = useMemo(() => {
    const pastDemos = classes.filter(
      (item) =>
        item.type === 'Demo'
        && !item.hasRated
        && item.status !== 'cancelled'
        && item.status !== 'not_conducted'
        && item.status !== 'upcoming'
        && !isFutureOrLiveClass(item),
    );
    const fromCompleted = completedDemos.find((item) => !item.hasRated);
    return (
      [...pastDemos].sort((a, b) => classStartMs(b) - classStartMs(a))[0]
      ?? fromCompleted
      ?? null
    );
  }, [classes, completedDemos]);

  const latestDemoMeta = latestDemo
    ? `Last demo with ${latestDemo.coachName} on ${formatClassDate(latestDemo.scheduledDate)} at ${formatDisplayTime(latestDemo.time)}`
    : null;

  const trainingCoachName =
    assignedCoachName
    || regularClasses[0]?.coachName
    || (!shouldShowPostDemoSubscription
      ? upcomingClass?.coachName || rateableDemo?.coachName || latestDemo?.coachName || null
      : null);

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          bounces>
          <DashboardHeader onShopPress={() => router.push('/refill')} />

          {pendingReservation && user?.id ? (
            <PendingDemoPaymentCard
              reservation={pendingReservation}
              studentId={user.id}
              studentName={user.name}
              studentEmail={user.email}
              studentPhone={studentPhone}
              onRefresh={() => void loadPendingBooking()}
              onSuccess={showSuccess}
              onError={showError}
            />
          ) : null}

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

          <TrainingCoachCard
            coachName={trainingCoachName}
            specialization={coachSpecialization}
            loading={coachLoading}
            postDemo={shouldShowPostDemoSubscription}
            latestDemoCoachName={latestDemo?.coachName}
            latestDemoMeta={latestDemoMeta}
          />

          <UpcomingClassCard
            item={upcomingClass}
            loading={classesLoading}
            mode="upcoming"
            onRated={() => void refreshClasses()}
          />

          {rateableDemo ? (
            <UpcomingClassCard
              item={rateableDemo}
              mode="review"
              onRated={() => void refreshClasses()}
            />
          ) : null}

          {shouldShowCoachSelection ? (
            <FindCoachSection
              coach={featuredCoach}
              loading={coachLoading}
              assignedCoachName={null}
              onBookDemo={() => router.push('/coaches')}
              onBrowseCoaches={() => router.push('/coaches')}
            />
          ) : null}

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
