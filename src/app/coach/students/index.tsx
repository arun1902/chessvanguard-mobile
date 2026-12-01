import { SymbolView } from 'expo-symbols';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { CoachCard, CoachPage, EmptyState, PrimaryButton } from '@/components/coach/coach-page';
import { Brand } from '@/constants/brand';
import { api, ApiError, type Student } from '@/services/api';
import { initialsFromName } from '@/utils/format';

function formatShortDate(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function statusLabel(student: Student) {
  const raw = String(student.displayStatus || student.status || 'active').toLowerCase();
  if (raw === 'active') return 'ACTIVE';
  if (raw === 'paused') return 'PAUSED';
  if (raw === 'low_balance') return 'LOW BALANCE';
  if (raw === 'negative_balance' || raw === 'overdue' || raw === 'overdue_fees') return 'OVERDUE';
  if (raw === 'inactive') return 'INACTIVE';
  if (raw === 'coach_not_assigned') return 'UNASSIGNED';
  return raw.replace(/_/g, ' ').toUpperCase();
}

type StatusTone = 'green' | 'amber' | 'red' | 'slate';

function statusTone(label: string): StatusTone {
  if (label === 'ACTIVE') return 'green';
  if (label === 'LOW BALANCE' || label === 'PAUSED') return 'amber';
  if (label === 'OVERDUE') return 'red';
  return 'slate';
}

const BADGE_STYLES: Record<StatusTone, { wrap: object; text: object }> = {
  green: { wrap: { backgroundColor: '#DCFCE7' }, text: { color: '#166534' } },
  amber: { wrap: { backgroundColor: '#FEF3C7' }, text: { color: '#92400E' } },
  red: { wrap: { backgroundColor: '#FEE2E2' }, text: { color: '#991B1B' } },
  slate: { wrap: { backgroundColor: '#E2E8F0' }, text: { color: '#334155' } },
};

export default function CoachStudentsScreen() {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const loadStudents = useCallback(async (opts?: { soft?: boolean }) => {
    if (opts?.soft) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const result = await api.students.list({
        page: 1,
        limit: 100,
        search: debouncedQuery || undefined,
      });
      setStudents(Array.isArray(result?.data) ? result.data : []);
    } catch (err) {
      setStudents([]);
      setError(err instanceof ApiError ? err.message : 'Unable to load students.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [debouncedQuery]);

  useEffect(() => {
    void loadStudents();
  }, [loadStudents]);

  const countLabel = useMemo(() => {
    if (loading) return 'Loading…';
    if (students.length === 1) return '1 student';
    return `${students.length} students`;
  }, [loading, students.length]);

  return (
    <CoachPage
      title="Students"
      subtitle="Track attendance and progress for your students.">
      <View style={styles.headingRow}>
        <Text style={styles.heading}>My Assigned Students</Text>
        <Text style={styles.count}>{countLabel}</Text>
      </View>

      <CoachCard style={styles.searchCard}>
        <View style={styles.searchRow}>
          <SymbolView
            name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }}
            size={16}
            tintColor={Brand.muted}
          />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search by student name, phone or parent email..."
            placeholderTextColor={Brand.muted}
            style={styles.search}
            autoCapitalize="none"
            autoCorrect={false}
            clearButtonMode="while-editing"
          />
        </View>
      </CoachCard>

      {loading ? (
        <CoachCard>
          <ActivityIndicator color={Brand.gold} />
        </CoachCard>
      ) : null}

      {!loading && error ? (
        <CoachCard style={styles.errorCard}>
          <Text style={styles.errorText}>{error}</Text>
          <PrimaryButton label="Retry" tone="navy" onPress={() => void loadStudents()} />
        </CoachCard>
      ) : null}

      {!loading && !error && students.length === 0 ? (
        <EmptyState iconLabel="👥" message="No students found." />
      ) : null}

      {!loading && !error
        ? students.map((student) => {
            const label = statusLabel(student);
            const tone = statusTone(label);
            const sessions = typeof student.sessionBalance === 'number' ? student.sessionBalance : 0;
            const openDetail = () =>
              router.push({
                pathname: '/coach/students/[studentId]',
                params: { studentId: student.id },
              });
            return (
              <Pressable
                key={student.id}
                onPress={openDetail}
                accessibilityRole="button"
                accessibilityLabel={`View ${student.name || 'student'}`}>
              <CoachCard style={styles.studentCard}>
                <View style={styles.studentTop}>
                  <View style={styles.avatar}>
                    <Text style={styles.avatarText}>{initialsFromName(student.name || '', 'S')}</Text>
                  </View>
                  <View style={styles.studentCopy}>
                    <Text style={styles.studentName} numberOfLines={1}>
                      {student.name || 'Student'}
                    </Text>
                    <View style={[styles.badge, BADGE_STYLES[tone].wrap]}>
                      <Text style={[styles.badgeText, BADGE_STYLES[tone].text]}>{label}</Text>
                    </View>
                  </View>
                  <View style={styles.viewButton}>
                    <SymbolView
                      name={{ ios: 'eye.fill', android: 'visibility', web: 'visibility' }}
                      size={18}
                      tintColor={Brand.gold}
                    />
                  </View>
                </View>

                <View style={styles.metaGrid}>
                  <View style={styles.metaItem}>
                    <Text style={styles.metaLabel}>Sessions Remaining</Text>
                    <View style={styles.sessionsRow}>
                      <SymbolView
                        name={{ ios: 'square.stack.3d.up.fill', android: 'layers', web: 'layers' }}
                        size={14}
                        tintColor={Brand.gold}
                      />
                      <Text style={styles.metaValue}>{sessions}</Text>
                    </View>
                  </View>
                  <View style={styles.metaItem}>
                    <Text style={styles.metaLabel}>Joining Date</Text>
                    <Text style={styles.metaValue}>{formatShortDate(student.joiningDate)}</Text>
                  </View>
                  <View style={styles.metaItem}>
                    <Text style={styles.metaLabel}>Last Payment</Text>
                    <Text style={styles.metaValue}>{formatShortDate(student.lastPaymentDate)}</Text>
                  </View>
                </View>
              </CoachCard>
              </Pressable>
            );
          })
        : null}

      {refreshing ? (
        <Text style={styles.refreshing}>Updating…</Text>
      ) : null}
    </CoachPage>
  );
}

const styles = StyleSheet.create({
  headingRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
  },
  heading: {
    color: Brand.navy,
    fontSize: 20,
    fontWeight: '800',
    flex: 1,
  },
  count: {
    color: Brand.subtitle,
    fontSize: 13,
    fontWeight: '600',
  },
  searchCard: {
    paddingVertical: 10,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.inputBackground,
    paddingHorizontal: 12,
  },
  search: {
    flex: 1,
    color: Brand.navy,
    fontSize: 14,
    paddingVertical: 10,
  },
  errorCard: {
    gap: 12,
  },
  errorText: {
    color: '#DC2626',
    fontSize: 13,
    fontWeight: '600',
  },
  studentCard: {
    gap: 14,
  },
  studentTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Brand.navySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: Brand.white,
    fontSize: 15,
    fontWeight: '800',
  },
  studentCopy: {
    flex: 1,
    gap: 6,
    minWidth: 0,
  },
  studentName: {
    color: Brand.navy,
    fontSize: 16,
    fontWeight: '800',
  },
  badge: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  viewButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#FFF8E7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  metaItem: {
    width: '47%',
    gap: 4,
    backgroundColor: Brand.inputBackground,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  metaLabel: {
    color: Brand.muted,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  metaValue: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '700',
  },
  sessionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  refreshing: {
    textAlign: 'center',
    color: Brand.muted,
    fontSize: 12,
  },
});
