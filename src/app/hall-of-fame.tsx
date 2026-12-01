import { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { EmptyState, StudentCard, StudentPage } from '@/components/student/student-page';
import { Brand } from '@/constants/brand';
import { useAuth } from '@/features/auth/session';
import { api } from '@/services/api';

type CertificateRow = {
  participantId: string;
  studentName: string;
  eventName: string;
  category: string;
  score: string;
  rank: string;
  startAt: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readString(value: unknown) {
  return typeof value === 'string' ? value : value == null ? '' : String(value);
}

export default function HallOfFameScreen() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<CertificateRow[]>([]);

  const load = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const raw = await api.students.getTournamentHistory(user.id, 50);
      const record = asRecord(raw);
      const list = Array.isArray(raw)
        ? raw
        : Array.isArray(record?.history)
          ? record.history
          : Array.isArray(record?.tournaments)
            ? record.tournaments
            : Array.isArray(record?.data)
              ? record.data
              : [];

      const certificates = list
        .map((item) => {
          const row = asRecord(item);
          if (!row) return null;
          const joined = row.joined === true || row.joined === 'true';
          const hasResult =
            Boolean(row.resultsSyncedAt) || row.score != null || row.rank != null;
          const eventType = readString(row.eventType);
          if (!joined || !hasResult || eventType === 'Online') return null;
          return {
            participantId: readString(row.participantId ?? row.id),
            studentName: readString(row.studentName) || user.name || 'Student',
            eventName: readString(row.eventName ?? row.name) || 'Tournament',
            category: readString(row.category) || 'Open',
            score: readString(row.score) || '—',
            rank: readString(row.rank) || '—',
            startAt: readString(row.startAt).slice(0, 10),
          } satisfies CertificateRow;
        })
        .filter((item): item is CertificateRow => Boolean(item?.participantId));

      setRows(certificates);
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [user?.id, user?.name]);

  useEffect(() => {
    void load();
  }, [load]);

  const emptyMessage = useMemo(
    () =>
      'No certificates found for this account. Participate in an upcoming physical tournament to earn your first badge of honor!',
    []
  );

  return (
    <StudentPage
      title="Hall of Fame"
      subtitle="View and download your verified certificates from past ChessVanguard tournaments.">
      <Text style={styles.heading}>Certificate Vault</Text>

      <StudentCard style={styles.vaultCard}>
        <Text style={styles.sectionTitle}>MY CERTIFICATES</Text>
        {loading ? (
          <Text style={styles.loading}>Loading certificates…</Text>
        ) : rows.length === 0 ? (
          <EmptyState iconLabel="🏅" message={emptyMessage} />
        ) : (
          rows.map((row) => (
            <View key={row.participantId} style={styles.row}>
              <Text style={styles.event}>{row.eventName}</Text>
              <Text style={styles.meta}>
                {[row.category, row.startAt, `Rank ${row.rank}`, `Score ${row.score}`]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
              <Text style={styles.student}>{row.studentName}</Text>
            </View>
          ))
        )}
      </StudentCard>
    </StudentPage>
  );
}

const styles = StyleSheet.create({
  heading: {
    color: Brand.navy,
    fontSize: 24,
    fontWeight: '800',
  },
  vaultCard: {
    gap: 14,
  },
  sectionTitle: {
    color: Brand.muted,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  loading: {
    color: Brand.subtitle,
    fontSize: 13,
  },
  row: {
    gap: 4,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: Brand.border,
  },
  event: {
    color: Brand.navy,
    fontSize: 15,
    fontWeight: '800',
  },
  meta: {
    color: Brand.subtitle,
    fontSize: 12,
  },
  student: {
    color: Brand.label,
    fontSize: 12,
    fontWeight: '600',
  },
});
