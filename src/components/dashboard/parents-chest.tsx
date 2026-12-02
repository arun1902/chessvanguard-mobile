import { SymbolView } from 'expo-symbols';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { useToast } from '@/components/ui/app-toast';
import { Brand } from '@/constants/brand';
import { useAuth } from '@/features/auth/session';
import { api, ApiError } from '@/services/api';
import { formatClassDate } from '@/utils/format';

function formatShortDate(value: string): string {
  const date = new Date(value.includes('T') ? value : `${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return formatClassDate(value);
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

const GUIDELINES = [
  {
    title: 'Homework',
    body: 'Complete puzzles on Lichess/Chess.com 24h before your next session.',
  },
  {
    title: 'Cancellation',
    body: 'Tell your coach 12 hours before class so your credit stays safe!',
  },
  {
    title: 'Need Help?',
    body: 'Ask your parents to message our support team!',
  },
] as const;

type PauseWindow = {
  id: string;
  startDate: string;
  endDate: string;
  status: string;
  notes?: string;
};

type LichessStatus = {
  connected: boolean;
  lichessId?: string;
  tokenExpired?: boolean;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function readNumber(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function toDateInputValue(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function parsePauseWindows(payload: unknown): PauseWindow[] {
  const root = asRecord(payload);
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(root?.windows)
      ? root.windows
      : Array.isArray(root?.data)
        ? root.data
        : [];
  const windows: PauseWindow[] = [];
  list.forEach((item, index) => {
    const row = asRecord(item);
    if (!row) return;
    const id = readString(row.id) || String(index);
    const startDate = readString(row.startDate);
    const endDate = readString(row.endDate);
    if (!startDate || !endDate) return;
    windows.push({
      id,
      startDate,
      endDate,
      status: readString(row.status) || 'Active',
      notes: readString(row.notes) || undefined,
    });
  });
  return windows;
}

export function ParentsChest() {
  const { user } = useAuth();
  const { showSuccess, showError } = useToast();
  const [open, setOpen] = useState(true);
  const [loading, setLoading] = useState(true);
  const [sessionBalance, setSessionBalance] = useState<number | null>(null);
  const [lowBalanceThreshold, setLowBalanceThreshold] = useState(2);
  const [lastPaymentDate, setLastPaymentDate] = useState<string | null>(null);
  const [joiningDate, setJoiningDate] = useState<string | null>(null);
  const [statusLabel, setStatusLabel] = useState('ACTIVE');
  const [windows, setWindows] = useState<PauseWindow[]>([]);
  const [lichess, setLichess] = useState<LichessStatus>({ connected: false });
  const [connectingLichess, setConnectingLichess] = useState(false);
  const [pauseOpen, setPauseOpen] = useState(false);
  const [pauseSaving, setPauseSaving] = useState(false);
  const [resumeSaving, setResumeSaving] = useState(false);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [notes, setNotes] = useState('');

  const studentId = user?.id;
  const activeWindow = useMemo(
    () => windows.find((window) => window.status.toLowerCase() === 'active') ?? null,
    [windows],
  );

  const minStartDate = useMemo(() => {
    const earliest = addDays(new Date(), 2);
    return toDateInputValue(earliest);
  }, []);

  const minEndDate = useMemo(() => {
    if (!startDate) return minStartDate;
    return toDateInputValue(addDays(new Date(`${startDate}T00:00:00`), 6));
  }, [minStartDate, startDate]);

  const balanceTone = useMemo(() => {
    if (sessionBalance == null) return 'good' as const;
    if (sessionBalance < 0) return 'overdue' as const;
    if (sessionBalance <= lowBalanceThreshold) return 'low' as const;
    return 'good' as const;
  }, [lowBalanceThreshold, sessionBalance]);

  const balanceStatus =
    balanceTone === 'overdue'
      ? 'Account is Overdue'
      : balanceTone === 'low'
        ? 'Refill Recommended'
        : 'Account in Good Standing';

  const load = useCallback(async () => {
    if (!studentId) return;
    setLoading(true);
    try {
      const [details, pauseRaw, lichessRaw] = await Promise.all([
        api.students.getDetails(studentId).catch(() => null),
        api.students.listPauseWindows(studentId).catch(() => null),
        api.students.getLichessStatus(studentId).catch(() => ({ connected: false })),
      ]);

      const detailsRecord = asRecord(details);
      if (detailsRecord) {
        setSessionBalance(readNumber(detailsRecord.sessionBalance));
        setLowBalanceThreshold(readNumber(detailsRecord.lowBalanceThreshold) ?? 2);
        setLastPaymentDate(readString(detailsRecord.lastPaymentDate) || null);
        setJoiningDate(readString(detailsRecord.joiningDate) || null);
        const status = readString(detailsRecord.status) || 'Active';
        setStatusLabel(status.toUpperCase());
      }

      setWindows(parsePauseWindows(pauseRaw));

      const lichessRecord = asRecord(lichessRaw) ?? {};
      setLichess({
        connected: Boolean(lichessRecord.connected),
        lichessId: readString(lichessRecord.lichessId) || undefined,
        tokenExpired: Boolean(lichessRecord.tokenExpired),
      });
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const handleCreatePause = async () => {
    if (!studentId || pauseSaving) return;
    if (!startDate || !endDate) {
      showError('Select start and end dates for the pause.');
      return;
    }
    if (startDate < minStartDate) {
      showError('Pause must start at least 24 hours in advance.');
      return;
    }
    if (endDate < minEndDate) {
      showError('Minimum pause is 7 days.');
      return;
    }

    setPauseSaving(true);
    try {
      await api.students.createPauseWindow(studentId, {
        startDate,
        endDate,
        notes: notes.trim() || undefined,
      });
      showSuccess('Class pause created.');
      setPauseOpen(false);
      setStartDate('');
      setEndDate('');
      setNotes('');
      await load();
    } catch (error) {
      showError(error instanceof ApiError ? error.message : 'Failed to create class pause.');
    } finally {
      setPauseSaving(false);
    }
  };

  const handleResume = async () => {
    if (!studentId || !activeWindow || resumeSaving) return;
    setResumeSaving(true);
    try {
      const result = await api.students.resumePauseWindow(studentId, activeWindow.id);
      const debited = Number(asRecord(result)?.debitedCredits ?? 0);
      showSuccess(
        debited > 0
          ? `Class pause resumed. ${debited} credit(s) deducted for used pause days.`
          : 'Class pause resumed.',
      );
      await load();
    } catch (error) {
      showError(error instanceof ApiError ? error.message : 'Failed to resume class pause.');
    } finally {
      setResumeSaving(false);
    }
  };

  const handleConnectLichess = async () => {
    if (!studentId || connectingLichess) return;
    setConnectingLichess(true);
    try {
      const { startLichessOAuth } = await import('@/features/lichess/oauth');
      const result = await startLichessOAuth();
      if (!result) {
        showError('Lichess connection was cancelled.');
        return;
      }
      await api.students.connectLichess(studentId, {
        code: result.code,
        codeVerifier: result.codeVerifier,
        redirectUri: result.redirectUri,
      });
      showSuccess('Lichess connected.');
      await load();
    } catch (error) {
      showError(error instanceof ApiError ? error.message : 'Unable to connect Lichess.');
    } finally {
      setConnectingLichess(false);
    }
  };

  return (
    <View style={styles.wrap}>
      <Pressable
        onPress={() => setOpen((value) => !value)}
        style={({ pressed }) => [styles.trigger, pressed ? styles.triggerPressed : null]}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel="Parent's Chest">
        <View style={styles.triggerLeft}>
          <SymbolView
            name={{ ios: 'gearshape', android: 'settings', web: 'settings' }}
            size={16}
            tintColor={Brand.navySoft}
          />
          <Text style={styles.triggerText}>PARENT&apos;S CHEST</Text>
        </View>
        <SymbolView
          name={{
            ios: open ? 'chevron.up' : 'chevron.down',
            android: open ? 'expand_less' : 'expand_more',
            web: open ? 'expand_less' : 'expand_more',
          }}
          size={16}
          tintColor={Brand.navySoft}
        />
      </Pressable>

      {open ? (
        <View style={styles.panel}>
          {loading ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator color={Brand.gold} />
            </View>
          ) : (
            <>
              <View
                style={[
                  styles.balanceCard,
                  balanceTone === 'overdue'
                    ? styles.balanceOverdue
                    : balanceTone === 'low'
                      ? styles.balanceLow
                      : styles.balanceGood,
                ]}>
                <View style={styles.balanceCopy}>
                  <Text style={styles.balanceKicker}>SESSION BALANCE</Text>
                  <Text style={styles.balanceValue}>
                    {sessionBalance != null ? sessionBalance : '—'}
                  </Text>
                  <View style={styles.balanceStatusRow}>
                    <SymbolView
                      name={{
                        ios: balanceTone === 'overdue' ? 'arrow.down.right' : 'arrow.up.right',
                        android: balanceTone === 'overdue' ? 'trending_down' : 'trending_up',
                        web: balanceTone === 'overdue' ? 'trending_down' : 'trending_up',
                      }}
                      size={14}
                      tintColor={Brand.white}
                    />
                    <Text style={styles.balanceStatus}>{balanceStatus}</Text>
                  </View>
                </View>
                <View style={styles.balanceWatermark} pointerEvents="none">
                  <SymbolView
                    name={{ ios: 'square.stack.3d.up.fill', android: 'layers', web: 'layers' }}
                    size={64}
                    tintColor="rgba(255,255,255,0.18)"
                  />
                </View>
              </View>

              <View style={styles.card}>
                <View style={styles.row}>
                  <Text style={styles.rowLabel}>Profile Verification</Text>
                  <View style={styles.activeBadge}>
                    <Text style={styles.activeBadgeText}>{statusLabel || 'ACTIVE'}</Text>
                  </View>
                </View>
                <View style={styles.row}>
                  <Text style={styles.rowLabel}>Last Payment</Text>
                  <Text style={styles.rowValue}>
                    {lastPaymentDate ? formatShortDate(lastPaymentDate) : 'N/A'}
                  </Text>
                </View>
                <View style={styles.divider} />
                <View style={styles.row}>
                  <Text style={styles.rowLabel}>Enrolled Since</Text>
                  <Text style={styles.rowValue}>
                    {joiningDate ? formatShortDate(joiningDate) : 'N/A'}
                  </Text>
                </View>
              </View>

              <View style={styles.card}>
                <View style={styles.cardHeader}>
                  <View style={styles.cardHeaderLeft}>
                    <SymbolView
                      name={{ ios: 'calendar', android: 'event', web: 'event' }}
                      size={15}
                      tintColor={Brand.navy}
                    />
                    <Text style={styles.cardTitle}>Pause Classes</Text>
                  </View>
                  {!activeWindow ? (
                    <Pressable
                      onPress={() => setPauseOpen(true)}
                      style={({ pressed }) => [
                        styles.pauseBtn,
                        pressed ? styles.pressed : null,
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Pause Classes">
                      <SymbolView
                        name={{ ios: 'pause.circle', android: 'pause_circle', web: 'pause_circle' }}
                        size={14}
                        tintColor={Brand.gold}
                      />
                      <Text style={styles.pauseBtnText}>Pause Classes</Text>
                    </Pressable>
                  ) : null}
                </View>

                {activeWindow ? (
                  <View style={styles.activePauseBox}>
                    <Text style={styles.activePauseTitle}>Active pause</Text>
                    <Text style={styles.activePauseMeta}>
                      {formatShortDate(activeWindow.startDate)} → {formatShortDate(activeWindow.endDate)}
                    </Text>
                    <Pressable
                      onPress={() => void handleResume()}
                      disabled={resumeSaving}
                      style={({ pressed }) => [
                        styles.resumeBtn,
                        resumeSaving ? styles.disabled : null,
                        pressed && !resumeSaving ? styles.pressed : null,
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Resume classes">
                      {resumeSaving ? (
                        <ActivityIndicator color={Brand.white} />
                      ) : (
                        <Text style={styles.resumeBtnText}>Resume Classes</Text>
                      )}
                    </Pressable>
                  </View>
                ) : (
                  <Text style={styles.muted}>No class pauses yet.</Text>
                )}
              </View>

              <View style={styles.card}>
                <View style={styles.cardHeaderLeft}>
                  <SymbolView
                    name={{ ios: 'link', android: 'link', web: 'link' }}
                    size={15}
                    tintColor={Brand.muted}
                  />
                  <Text style={styles.lichessKicker}>LICHESS ACCOUNT</Text>
                </View>

                {lichess.connected && !lichess.tokenExpired ? (
                  <View style={styles.lichessConnected}>
                    <View style={styles.lichessIdRow}>
                      <Text style={styles.lichessId}>@{lichess.lichessId || 'lichess'}</Text>
                      <View style={styles.connectedBadge}>
                        <Text style={styles.connectedBadgeText}>Connected</Text>
                      </View>
                    </View>
                    <Pressable
                      onPress={() => router.push('/tournaments')}
                      style={({ pressed }) => [
                        styles.secondaryBtn,
                        pressed ? styles.pressed : null,
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="View Tournament">
                      <Text style={styles.secondaryBtnText}>View Tournament</Text>
                    </Pressable>
                  </View>
                ) : (
                  <>
                    <Text style={styles.lichessBody}>
                      {lichess.tokenExpired
                        ? 'Your Lichess token expired. Reconnect to join tournaments.'
                        : 'Connect your Lichess account to join tournaments and track your performance.'}
                    </Text>
                    <Pressable
                      onPress={() => void handleConnectLichess()}
                      disabled={connectingLichess}
                      style={({ pressed }) => [
                        styles.primaryBtn,
                        connectingLichess ? styles.disabled : null,
                        pressed && !connectingLichess ? styles.pressed : null,
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Connect Lichess Account">
                      {connectingLichess ? (
                        <ActivityIndicator color={Brand.white} />
                      ) : (
                        <>
                          <SymbolView
                            name={{ ios: 'link', android: 'link', web: 'link' }}
                            size={14}
                            tintColor={Brand.white}
                          />
                          <Text style={styles.primaryBtnText}>Connect Lichess Account</Text>
                        </>
                      )}
                    </Pressable>
                  </>
                )}
              </View>

              <View style={styles.card}>
                <Text style={styles.guidelinesTitle}>📋 Guidelines</Text>
                {GUIDELINES.map((item) => (
                  <View key={item.title} style={styles.guidelineItem}>
                    <Text style={styles.guidelineText}>
                      <Text style={styles.guidelineBold}>{item.title}: </Text>
                      {item.body}
                    </Text>
                  </View>
                ))}
              </View>
            </>
          )}
        </View>
      ) : null}

      <Modal visible={pauseOpen} transparent animationType="fade" onRequestClose={() => setPauseOpen(false)}>
        <View style={styles.modalOverlay}>
          <Pressable style={styles.modalBackdrop} onPress={() => setPauseOpen(false)} />
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>Pause Classes</Text>
            <Text style={styles.modalHint}>
              Request at least 24 hours in advance. Minimum pause is 7 days.
            </Text>
            <Text style={styles.fieldLabel}>Start Date (YYYY-MM-DD)</Text>
            <TextInput
              value={startDate}
              onChangeText={(value) => {
                setStartDate(value);
                if (value) {
                  const nextMinEnd = toDateInputValue(addDays(new Date(`${value}T00:00:00`), 6));
                  if (!endDate || endDate < nextMinEnd) setEndDate(nextMinEnd);
                }
              }}
              placeholder={minStartDate}
              placeholderTextColor={Brand.muted}
              style={styles.input}
              keyboardType="numbers-and-punctuation"
            />
            <Text style={styles.fieldLabel}>End Date (YYYY-MM-DD)</Text>
            <TextInput
              value={endDate}
              onChangeText={setEndDate}
              placeholder={minEndDate}
              placeholderTextColor={Brand.muted}
              style={styles.input}
              keyboardType="numbers-and-punctuation"
            />
            <Text style={styles.fieldLabel}>Notes (optional)</Text>
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="Vacation, exams, etc."
              placeholderTextColor={Brand.muted}
              style={styles.input}
            />
            <Pressable
              onPress={() => void handleCreatePause()}
              disabled={pauseSaving}
              style={({ pressed }) => [
                styles.primaryBtn,
                pauseSaving ? styles.disabled : null,
                pressed && !pauseSaving ? styles.pressed : null,
              ]}>
              {pauseSaving ? (
                <ActivityIndicator color={Brand.white} />
              ) : (
                <Text style={styles.primaryBtnText}>Confirm Pause</Text>
              )}
            </Pressable>
            <Pressable onPress={() => setPauseOpen(false)} style={styles.cancelLink}>
              <Text style={styles.cancelLinkText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 8,
  },
  trigger: {
    minHeight: 44,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.card,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  triggerPressed: {
    backgroundColor: Brand.inputBackground,
  },
  triggerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  triggerText: {
    color: Brand.navy,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  panel: {
    gap: 12,
  },
  loadingBox: {
    minHeight: 80,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    backgroundColor: Brand.card,
    borderWidth: 1,
    borderColor: Brand.border,
  },
  balanceCard: {
    borderRadius: 18,
    padding: 18,
    minHeight: 126,
    overflow: 'hidden',
    position: 'relative',
  },
  balanceGood: {
    backgroundColor: Brand.navy,
  },
  balanceLow: {
    backgroundColor: '#D97706',
  },
  balanceOverdue: {
    backgroundColor: Brand.error,
  },
  balanceCopy: {
    gap: 4,
    zIndex: 1,
  },
  balanceKicker: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  balanceValue: {
    color: Brand.white,
    fontSize: 40,
    fontWeight: '900',
    lineHeight: 46,
  },
  balanceStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
  },
  balanceStatus: {
    color: Brand.white,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  balanceWatermark: {
    position: 'absolute',
    right: 12,
    top: 18,
    opacity: 0.9,
  },
  card: {
    backgroundColor: Brand.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Brand.border,
    padding: 16,
    gap: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  rowLabel: {
    color: Brand.subtitle,
    fontSize: 13,
    fontWeight: '600',
  },
  rowValue: {
    color: Brand.navy,
    fontSize: 12,
    fontWeight: '800',
  },
  activeBadge: {
    backgroundColor: '#DCFCE7',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  activeBadgeText: {
    color: '#15803D',
    fontSize: 11,
    fontWeight: '800',
  },
  divider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderStyle: 'dashed',
    borderColor: Brand.border,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cardTitle: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '800',
  },
  pauseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: Brand.gold,
    backgroundColor: Brand.white,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  pauseBtnText: {
    color: Brand.gold,
    fontSize: 12,
    fontWeight: '800',
  },
  muted: {
    color: Brand.subtitle,
    fontSize: 13,
  },
  activePauseBox: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.inputBackground,
    padding: 12,
    gap: 8,
  },
  activePauseTitle: {
    color: Brand.navy,
    fontSize: 13,
    fontWeight: '800',
  },
  activePauseMeta: {
    color: Brand.subtitle,
    fontSize: 12,
  },
  resumeBtn: {
    marginTop: 4,
    minHeight: 40,
    borderRadius: 10,
    backgroundColor: Brand.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resumeBtnText: {
    color: Brand.white,
    fontSize: 13,
    fontWeight: '800',
  },
  lichessKicker: {
    color: Brand.muted,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  lichessBody: {
    color: Brand.subtitle,
    fontSize: 13,
    lineHeight: 19,
  },
  lichessConnected: {
    gap: 10,
  },
  lichessIdRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  lichessId: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '700',
    flex: 1,
  },
  connectedBadge: {
    backgroundColor: '#DCFCE7',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  connectedBadgeText: {
    color: '#15803D',
    fontSize: 11,
    fontWeight: '800',
  },
  primaryBtn: {
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: Brand.navy,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 14,
  },
  primaryBtnText: {
    color: Brand.white,
    fontSize: 14,
    fontWeight: '800',
  },
  secondaryBtn: {
    minHeight: 40,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    color: Brand.navy,
    fontSize: 13,
    fontWeight: '700',
  },
  guidelinesTitle: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '800',
  },
  guidelineItem: {
    borderRadius: 12,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  guidelineText: {
    color: Brand.subtitle,
    fontSize: 12,
    lineHeight: 18,
  },
  guidelineBold: {
    color: Brand.navy,
    fontWeight: '700',
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 18,
    backgroundColor: 'rgba(7, 30, 49, 0.45)',
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFill,
  },
  modalSheet: {
    backgroundColor: Brand.white,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Brand.border,
    padding: 18,
    gap: 10,
  },
  modalTitle: {
    color: Brand.navy,
    fontSize: 17,
    fontWeight: '800',
  },
  modalHint: {
    color: Brand.subtitle,
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 4,
  },
  fieldLabel: {
    color: Brand.subtitle,
    fontSize: 12,
    fontWeight: '700',
  },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: Brand.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    color: Brand.navy,
    backgroundColor: Brand.inputBackground,
  },
  cancelLink: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  cancelLinkText: {
    color: Brand.subtitle,
    fontSize: 13,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.88,
  },
  disabled: {
    opacity: 0.5,
  },
});
