import * as Linking from 'expo-linking';
import { router, type Href } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { PrimaryButton, StudentCard, StudentPage } from '@/components/student/student-page';
import { Brand } from '@/constants/brand';
import { useAuth } from '@/features/auth/session';
import { api, ApiError } from '@/services/api';

const TABS = ['Online Tournaments', 'Offline Tournaments'] as const;

type LichessStatus = {
  connected: boolean;
  lichessId?: string;
  tokenExpired?: boolean;
};

type UpcomingTournament = {
  id: string;
  name: string;
  scheduledDate?: string;
  time?: string;
  coachName?: string;
  joinUrl?: string;
  eventId?: string;
};

type OfflineTournament = {
  id: string;
  title: string;
  status: string;
  startDate?: string;
  categories?: string[];
};

type HistoryEntry = {
  id: string;
  name: string;
  rank?: string | number | null;
  score?: string | number | null;
  startAt?: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readString(value: unknown) {
  return typeof value === 'string' ? value : '';
}

export default function TournamentsScreen() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<(typeof TABS)[number]>('Online Tournaments');
  const [showHistory, setShowHistory] = useState(false);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [joining, setJoining] = useState(false);
  const [lichess, setLichess] = useState<LichessStatus>({ connected: false });
  const [upcoming, setUpcoming] = useState<UpcomingTournament[]>([]);
  const [offline, setOffline] = useState<OfflineTournament[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);

  const isOnline = activeTab === 'Online Tournaments';

  const load = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const [statusRaw, upcomingRaw, offlineRaw, historyRaw] = await Promise.all([
        api.students.getLichessStatus(user.id).catch(() => ({ connected: false })),
        api.students.getTournamentUpcoming(user.id).catch(() => ({})),
        api.registrationTournaments.list().catch(() => ({})),
        api.students.getTournamentHistory(user.id, 20).catch(() => ({})),
      ]);

      const status = asRecord(statusRaw) ?? {};
      setLichess({
        connected: Boolean(status.connected),
        lichessId: readString(status.lichessId) || undefined,
        tokenExpired: Boolean(status.tokenExpired),
      });

      const upcomingRecord = asRecord(upcomingRaw);
      const upcomingList = Array.isArray(upcomingRaw)
        ? upcomingRaw
        : Array.isArray(upcomingRecord?.upcoming)
          ? upcomingRecord.upcoming
          : Array.isArray(upcomingRecord?.tournaments)
            ? upcomingRecord.tournaments
            : [];
      const nextUpcoming: UpcomingTournament[] = [];
      upcomingList.forEach((item, index) => {
        const row = asRecord(item);
        if (!row) return;
        nextUpcoming.push({
          id: readString(row.id ?? row.eventId) || String(index),
          name: readString(row.name ?? row.eventName) || 'Tournament',
          scheduledDate: readString(row.scheduledDate ?? row.startAt) || undefined,
          time: readString(row.time) || undefined,
          coachName: readString(row.coachName) || undefined,
          joinUrl: readString(row.joinUrl ?? row.tournamentUrl) || undefined,
          eventId: readString(row.eventId ?? row.id) || undefined,
        });
      });
      setUpcoming(nextUpcoming);

      const offlineRecord = asRecord(offlineRaw);
      const offlineList = Array.isArray(offlineRaw)
        ? offlineRaw
        : Array.isArray(offlineRecord?.tournaments)
          ? offlineRecord.tournaments
          : Array.isArray(offlineRecord?.data)
            ? offlineRecord.data
            : [];
      const nextOffline: OfflineTournament[] = [];
      offlineList.forEach((item, index) => {
        const row = asRecord(item);
        if (!row) return;
        nextOffline.push({
          id: readString(row.id) || String(index),
          title: readString(row.title ?? row.name) || 'Championship',
          status: readString(row.status) || 'OPEN',
          startDate: readString(row.startDate) || undefined,
          categories: Array.isArray(row.categories)
            ? row.categories.filter((c): c is string => typeof c === 'string')
            : [],
        });
      });
      setOffline(nextOffline);

      const historyRecord = asRecord(historyRaw);
      const historyList = Array.isArray(historyRaw)
        ? historyRaw
        : Array.isArray(historyRecord?.history)
          ? historyRecord.history
          : Array.isArray(historyRecord?.tournaments)
            ? historyRecord.tournaments
            : Array.isArray(historyRecord?.data)
              ? historyRecord.data
              : [];
      const nextHistory: HistoryEntry[] = [];
      historyList.forEach((item, index) => {
        const row = asRecord(item);
        if (!row) return;
        nextHistory.push({
          id: readString(row.participantId ?? row.id) || String(index),
          name: readString(row.eventName ?? row.name) || 'Tournament',
          rank: (row.rank as string | number | null | undefined) ?? null,
          score: (row.score as string | number | null | undefined) ?? null,
          startAt: readString(row.startAt) || undefined,
        });
      });
      setHistory(nextHistory);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  const connectLichess = async () => {
    if (!user?.id) return;
    setConnecting(true);
    try {
      // Lazy-load so a missing native crypto module cannot crash the route on open.
      const { startLichessOAuth } = await import('@/features/lichess/oauth');
      const oauth = await startLichessOAuth();
      if (!oauth) {
        Alert.alert('Cancelled', 'Lichess connection was cancelled.');
        return;
      }
      await api.students.connectLichess(user.id, {
        code: oauth.code,
        codeVerifier: oauth.codeVerifier,
        redirectUri: oauth.redirectUri,
      });
      Alert.alert('Connected', 'Your Lichess account is linked.');
      await load();
    } catch (err) {
      Alert.alert(
        'Connection failed',
        err instanceof ApiError ? err.message : 'Could not connect Lichess.'
      );
    } finally {
      setConnecting(false);
    }
  };

  const disconnectLichess = async () => {
    if (!user?.id) return;
    try {
      await api.students.disconnectLichess(user.id);
      await load();
    } catch (err) {
      Alert.alert(
        'Disconnect failed',
        err instanceof ApiError ? err.message : 'Could not disconnect Lichess.'
      );
    }
  };

  const joinOnline = async (item: UpcomingTournament) => {
    if (!user?.id) return;
    if (!lichess.connected || lichess.tokenExpired) {
      Alert.alert('Connect Lichess', 'Connect your Lichess account before joining.');
      return;
    }
    setJoining(true);
    try {
      let joinUrl = item.joinUrl;
      if (item.eventId) {
        const result = await api.tournaments.join(item.eventId);
        joinUrl = readString(asRecord(result)?.joinUrl) || joinUrl;
      } else {
        const result = await api.students.joinTournament(user.id);
        joinUrl = readString(asRecord(result)?.joinUrl) || joinUrl;
      }
      if (joinUrl) await Linking.openURL(joinUrl);
      else Alert.alert('Unavailable', 'No join link returned for this tournament.');
    } catch (err) {
      Alert.alert('Join failed', err instanceof ApiError ? err.message : 'Could not join tournament.');
    } finally {
      setJoining(false);
    }
  };

  return (
    <StudentPage
      title="Tournament"
      subtitle="Join weekly online battles or register for offline championships.">
      <View style={styles.headerRow}>
        <Text style={styles.heading}>Tournament Hub</Text>
        <Pressable
          style={styles.historyButton}
          onPress={() => setShowHistory((value) => !value)}
          accessibilityRole="button">
          <Text style={styles.historyText}>{showHistory ? 'Hide History' : 'My History'}</Text>
        </Pressable>
      </View>

      {showHistory ? (
        <StudentCard style={styles.hubCard}>
          <Text style={styles.sectionTitle}>My History</Text>
          {loading ? (
            <Text style={styles.helpText}>Loading…</Text>
          ) : history.length === 0 ? (
            <Text style={styles.statusText}>No tournament history yet.</Text>
          ) : (
            history.map((item) => (
              <View key={item.id} style={styles.listRow}>
                <View style={styles.listCopy}>
                  <Text style={styles.listTitle}>{item.name}</Text>
                  <Text style={styles.listMeta}>
                    {[item.startAt?.slice(0, 10), item.rank != null ? `Rank ${item.rank}` : null]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                </View>
                {item.score != null ? <Text style={styles.badge}>{String(item.score)}</Text> : null}
              </View>
            ))
          )}
        </StudentCard>
      ) : null}

      <View style={styles.tabs}>
        {TABS.map((tab) => {
          const active = tab === activeTab;
          return (
            <Pressable
              key={tab}
              onPress={() => setActiveTab(tab)}
              style={[styles.tab, active ? styles.tabActive : null]}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}>
              <Text style={[styles.tabText, active ? styles.tabTextActive : null]}>{tab}</Text>
            </Pressable>
          );
        })}
      </View>

      <StudentCard style={[styles.hubCard, !isOnline ? styles.offlineCard : null]}>
        {isOnline ? (
          <>
            <Text style={styles.helpText}>
              Play our weekly Saturday online battles. Connect Lichess once to join.
            </Text>

            <View style={styles.lichessBox}>
              {lichess.connected && !lichess.tokenExpired ? (
                <>
                  <Text style={styles.lichessTitle}>Connected as @{lichess.lichessId || 'lichess'}</Text>
                  <PrimaryButton label="Disconnect Lichess" onPress={() => void disconnectLichess()} />
                </>
              ) : (
                <>
                  <Text style={styles.lichessTitle}>
                    {lichess.tokenExpired
                      ? 'Your Lichess token expired. Reconnect to join tournaments.'
                      : 'Connect your Lichess account to join online tournaments.'}
                  </Text>
                  <Text style={styles.lichessBody}>
                    Don&apos;t have a Lichess account? You can create one for free on the Lichess page.
                  </Text>
                  <PrimaryButton
                    label={connecting ? 'Connecting…' : 'Connect Lichess Account'}
                    onPress={() => void connectLichess()}
                    disabled={connecting}
                  />
                </>
              )}
            </View>

            {loading ? (
              <Text style={styles.helpText}>Loading upcoming tournaments…</Text>
            ) : upcoming.length === 0 ? (
              <View style={styles.statusBox}>
                <Text style={styles.statusText}>
                  No upcoming Saturday tournament available right now. Please check again shortly.
                </Text>
              </View>
            ) : (
              upcoming.map((item) => (
                <View key={item.id} style={styles.listRow}>
                  <View style={styles.listCopy}>
                    <Text style={styles.listTitle}>{item.name}</Text>
                    <Text style={styles.listMeta}>
                      {[item.scheduledDate, item.time, item.coachName].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  <PrimaryButton
                    label={joining ? 'Joining…' : 'Join Tournament'}
                    onPress={() => void joinOnline(item)}
                    disabled={joining}
                  />
                </View>
              ))
            )}
          </>
        ) : (
          <>
            <Text style={styles.helpText}>
              Browse and register for upcoming physical championships and age-group events.
            </Text>
            {loading ? (
              <Text style={styles.helpText}>Loading championships…</Text>
            ) : offline.length === 0 ? (
              <View style={styles.statusBox}>
                <Text style={styles.statusText}>
                  No open championships right now. Check back soon for upcoming events.
                </Text>
              </View>
            ) : (
              offline.map((item) => (
                <View key={item.id} style={styles.listRow}>
                  <View style={styles.listCopy}>
                    <Text style={styles.listTitle}>{item.title}</Text>
                    <Text style={styles.listMeta}>
                      {[item.status, item.startDate, item.categories?.slice(0, 2).join(', ')]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                  <PrimaryButton
                    label="Register"
                    onPress={() =>
                      router.push(`/tournament-register/${item.id}` as Href)
                    }
                  />
                </View>
              ))
            )}
          </>
        )}
      </StudentCard>
    </StudentPage>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  heading: {
    color: Brand.navy,
    fontSize: 22,
    fontWeight: '800',
    flex: 1,
  },
  historyButton: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Brand.gold,
    backgroundColor: Brand.white,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  historyText: {
    color: Brand.navy,
    fontSize: 12,
    fontWeight: '700',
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
    paddingHorizontal: 8,
  },
  tabActive: {
    borderColor: Brand.gold,
    backgroundColor: '#FFF8E7',
  },
  tabText: {
    color: Brand.subtitle,
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  tabTextActive: {
    color: Brand.navy,
    fontWeight: '800',
  },
  hubCard: {
    gap: 14,
  },
  offlineCard: {
    borderColor: Brand.gold,
  },
  helpText: {
    color: Brand.subtitle,
    fontSize: 14,
    lineHeight: 20,
  },
  sectionTitle: {
    color: Brand.navy,
    fontSize: 16,
    fontWeight: '800',
  },
  lichessBox: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#FDE68A',
    backgroundColor: '#FFFBEB',
    padding: 12,
    gap: 10,
  },
  lichessTitle: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '700',
  },
  lichessBody: {
    color: Brand.subtitle,
    fontSize: 12,
    lineHeight: 18,
  },
  statusBox: {
    borderRadius: 12,
    backgroundColor: Brand.pageAlt,
    padding: 12,
  },
  statusText: {
    color: Brand.subtitle,
    fontSize: 13,
    lineHeight: 18,
  },
  listRow: {
    gap: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: Brand.border,
  },
  listCopy: {
    gap: 2,
  },
  listTitle: {
    color: Brand.navy,
    fontSize: 15,
    fontWeight: '700',
  },
  listMeta: {
    color: Brand.subtitle,
    fontSize: 12,
  },
  badge: {
    alignSelf: 'flex-start',
    color: Brand.navy,
    fontWeight: '800',
    fontSize: 12,
  },
});
