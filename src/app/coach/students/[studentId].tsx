import { SymbolView } from 'expo-symbols';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CoachCard, CoachPage, PrimaryButton } from '@/components/coach/coach-page';
import { useToast } from '@/components/ui/app-toast';
import { Brand } from '@/constants/brand';
import { parseWeeklyReport } from '@/features/puzzles/parsers';
import {
  api,
  ApiError,
  type AttendanceFeedback,
  type HomeworkStatus,
  type PerformanceTag,
  type Student,
} from '@/services/api';
import { initialsFromName } from '@/utils/format';

type LedgerEntry = {
  id?: string;
  date?: string;
  type?: string;
  amount?: number;
  reason?: string;
  newBalance?: number;
  previousBalance?: number;
};

type ClassHistoryItem = {
  classSessionId?: string;
  sessionDate?: string;
  finalStatus?: string;
  charged?: boolean;
  decision?: string;
  reasonCode?: string;
};

type AttendanceItem = {
  id?: string;
  date?: string;
  homework?: string;
  notes?: string;
  performanceTags?: string[];
};

type AssignmentItem = {
  batch_id: string;
  theme_name: string;
  status: string;
  total_puzzles: number;
  completed_puzzles: number;
  progress_percent: number;
  assigned_at?: string;
};

type TimingLike = {
  day?: string;
  time?: string;
  type?: string;
  isActive?: boolean;
  timing?: { day?: string; time?: string; type?: string };
  coach?: { name?: string };
};

const HOMEWORK_OPTIONS: { value: HomeworkStatus; label: string }[] = [
  { value: 'Done', label: 'Done' },
  { value: 'PartiallyDone', label: 'Partial' },
  { value: 'NotDone', label: 'Not done' },
];

const PERFORMANCE_TAGS: { id: PerformanceTag; label: string; emoji: string }[] = [
  { id: 'DeepFocus', label: 'Deep Focus', emoji: '🧠' },
  { id: 'TacticSpotter', label: 'Tactic Spotter', emoji: '🧩' },
  { id: 'SolidDefense', label: 'Solid Defense', emoji: '🛡️' },
  { id: 'OpeningMaster', label: 'Opening Master', emoji: '🏰' },
  { id: 'BraveAttacker', label: 'Brave Attacker', emoji: '🦁' },
  { id: 'Patience', label: 'Patience', emoji: '⏳' },
  { id: 'Sportsmanship', label: 'Sportsmanship', emoji: '🤝' },
  { id: 'CuriousMind', label: 'Curious Mind', emoji: '❓' },
];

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

function formatTime(time?: string) {
  if (!time) return '';
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!match) return time;
  const hours = Number(match[1]);
  const minutes = match[2];
  const suffix = hours >= 12 ? 'PM' : 'AM';
  return `${hours % 12 || 12}:${minutes} ${suffix}`;
}

function asArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (value && typeof value === 'object' && Array.isArray((value as { data?: unknown }).data)) {
    return (value as { data: T[] }).data;
  }
  return [];
}

function formatWeeklySchedule(timings: TimingLike[]) {
  const active = timings.filter((item) => {
    const type = item.type || item.timing?.type || 'Regular';
    const isActive = item.isActive !== false;
    return isActive && String(type).toLowerCase() !== 'demo';
  });
  if (!active.length) return [] as { day: string; times: string }[];

  const grouped = new Map<string, string[]>();
  for (const item of active) {
    const day = String(item.day || item.timing?.day || 'Weekly');
    const time = formatTime(item.time || item.timing?.time);
    if (!time) continue;
    const list = grouped.get(day) || [];
    list.push(time);
    grouped.set(day, list);
  }
  return Array.from(grouped.entries()).map(([day, times]) => ({
    day,
    times: times.join(', '),
  }));
}

function coachNameFromTimings(timings: TimingLike[]) {
  for (const item of timings) {
    const name = item.coach?.name?.trim();
    if (name) return name;
  }
  return null;
}

export default function CoachStudentDetailScreen() {
  const { studentId: rawId } = useLocalSearchParams<{ studentId: string | string[] }>();
  const studentId = Array.isArray(rawId) ? rawId[0] : rawId;
  const { showSuccess, showError } = useToast();

  const [student, setStudent] = useState<Student | null>(null);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [classHistory, setClassHistory] = useState<ClassHistoryItem[]>([]);
  const [attendance, setAttendance] = useState<AttendanceItem[]>([]);
  const [assignments, setAssignments] = useState<AssignmentItem[]>([]);
  const [weekly, setWeekly] = useState<Record<string, unknown> | null>(null);
  const [weeklyLoading, setWeeklyLoading] = useState(false);
  const [weeklyView, setWeeklyView] = useState<'Student' | 'Parent'>('Parent');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attendanceOpen, setAttendanceOpen] = useState(false);

  const loadAll = useCallback(async () => {
    if (!studentId) return;
    setLoading(true);
    setError(null);
    try {
      const [details, ledgerRaw, historyRaw, attendanceRaw, assignmentsRaw] = await Promise.all([
        api.students.getDetails(studentId),
        api.students.getLedger(studentId).catch(() => []),
        api.students.getClassHistory(studentId, { page: 1, limit: 20 }).catch(() => ({ data: [] })),
        api.students.getAttendance(studentId, { page: 1, limit: 20 }).catch(() => ({ data: [] })),
        api.students.getAssignments(studentId).catch(() => []),
      ]);

      setStudent(details);
      setLedger(asArray<LedgerEntry>(ledgerRaw).slice(0, 12));
      setClassHistory(asArray<ClassHistoryItem>(historyRaw).slice(0, 12));
      setAttendance(asArray<AttendanceItem>(attendanceRaw).slice(0, 12));

      const assignmentList: AssignmentItem[] = [];
      for (const item of asArray<Record<string, unknown>>(assignmentsRaw)) {
        const batchId = String(item.batch_id ?? item.batchId ?? '');
        if (!batchId) continue;
        assignmentList.push({
          batch_id: batchId,
          theme_name: String(item.theme_name ?? item.themeName ?? 'Puzzle set'),
          status: String(item.status ?? 'pending'),
          total_puzzles: Number(item.total_puzzles ?? item.totalPuzzles ?? 0),
          completed_puzzles: Number(item.completed_puzzles ?? item.completedPuzzles ?? 0),
          progress_percent: Number(item.progress_percent ?? item.progressPercent ?? 0),
          assigned_at: item.assigned_at ? String(item.assigned_at) : undefined,
        });
      }
      setAssignments(assignmentList);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load student details.');
      setStudent(null);
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  const loadWeekly = useCallback(async () => {
    if (!studentId) return;
    setWeeklyLoading(true);
    try {
      const weeklyRaw = await api.students.getWeeklyReport(studentId, {
        view: weeklyView === 'Parent' ? 'parent' : undefined,
      });
      setWeekly(parseWeeklyReport(weeklyRaw));
    } catch {
      setWeekly(null);
    } finally {
      setWeeklyLoading(false);
    }
  }, [studentId, weeklyView]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    void loadWeekly();
  }, [loadWeekly]);

  const timings = useMemo(() => {
    const raw = student?.assignedTimings;
    return Array.isArray(raw) ? (raw as TimingLike[]) : [];
  }, [student]);

  const schedule = useMemo(() => formatWeeklySchedule(timings), [timings]);
  const coachName = useMemo(() => coachNameFromTimings(timings), [timings]);
  const balance = typeof student?.sessionBalance === 'number' ? student.sessionBalance : 0;
  const threshold =
    typeof student?.lowBalanceThreshold === 'number' ? student.lowBalanceThreshold : 2;

  const balanceTone =
    balance < 0 ? 'red' : balance <= threshold ? 'amber' : 'green';

  const balanceMessage =
    balance < 0
      ? 'Student is overdue on session credits.'
      : balance <= threshold
        ? 'Low session balance — remind parent to refill soon.'
        : 'Student has sufficient credits for upcoming classes.';

  const isParentView = weeklyView === 'Parent';
  const currentStreak = Number(weekly?.current_streak ?? weekly?.streak_days ?? 0);
  const longestStreak = Number(weekly?.longest_streak ?? 0);
  const puzzlesConquered = Number(weekly?.puzzles_solved ?? weekly?.completed_this_week ?? 0);
  const activeDays = Number(weekly?.active_days ?? weekly?.days_practiced ?? 0);
  const assignedThisWeek = Number(weekly?.assigned_this_week ?? 0);
  const completedThisWeek = Number(weekly?.completed_this_week ?? 0);
  const completionPercent = Number(weekly?.completion_percent ?? 0);
  const daysPracticed = Number(weekly?.days_practiced ?? activeDays);
  const streakText = String(weekly?.streak_text ?? `${daysPracticed} of 7 days`);
  const strongest = String(weekly?.strongest_theme ?? '');
  const weakest = String(weekly?.weakest_theme ?? '');
  const coachFocus = String(weekly?.coach_focus_area || weakest || '');

  if (!studentId) {
    return (
      <CoachPage title="Student Details" subtitle="Missing student id.">
        <PrimaryButton label="Back to list" tone="navy" onPress={() => router.back()} />
      </CoachPage>
    );
  }

  return (
    <CoachPage title="Student Details" subtitle="Attendance, schedule, progress, and puzzles.">
      <Pressable onPress={() => router.back()} style={styles.backLink} accessibilityRole="button">
        <SymbolView
          name={{ ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' }}
          size={14}
          tintColor={Brand.gold}
        />
        <Text style={styles.backLinkText}>Back to List</Text>
      </Pressable>

      {loading ? (
        <CoachCard>
          <ActivityIndicator color={Brand.gold} />
        </CoachCard>
      ) : null}

      {!loading && error ? (
        <CoachCard style={styles.gap}>
          <Text style={styles.errorText}>{error}</Text>
          <PrimaryButton label="Retry" tone="navy" onPress={() => void loadAll()} />
        </CoachCard>
      ) : null}

      {!loading && student ? (
        <>
          <View style={styles.identity}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{initialsFromName(student.name || '', 'S')}</Text>
            </View>
            <View style={styles.identityCopy}>
              <Text style={styles.studentName}>{student.name || 'Student'}</Text>
              <Text style={styles.identityHint}>
                Joined {formatShortDate(student.joiningDate)}
                {coachName ? ` · Coach: ${coachName}` : ''}
              </Text>
            </View>
          </View>

          <CoachCard style={styles.gap}>
            <Text style={styles.cardTitle}>Session Balance</Text>
            <View
              style={[
                styles.balanceBadge,
                balanceTone === 'green'
                  ? styles.tone_green
                  : balanceTone === 'amber'
                    ? styles.tone_amber
                    : styles.tone_red,
              ]}>
              <Text
                style={[
                  styles.balanceBadgeText,
                  balanceTone === 'green'
                    ? styles.toneText_green
                    : balanceTone === 'amber'
                      ? styles.toneText_amber
                      : styles.toneText_red,
                ]}>
                {balance} Classes Remaining
              </Text>
            </View>
            <Text style={styles.cardHint}>{balanceMessage}</Text>
            <PrimaryButton
              label="Mark Attendance Report"
              onPress={() => setAttendanceOpen(true)}
            />
          </CoachCard>

          <CoachCard style={styles.gap}>
            <Text style={styles.cardTitle}>Class History</Text>
            {classHistory.length === 0 ? (
              <Text style={styles.emptyText}>No class history yet.</Text>
            ) : (
              classHistory.map((item, index) => (
                <View
                  key={`${item.classSessionId || index}-${item.sessionDate}`}
                  style={styles.historyRow}>
                  <View style={styles.historyBadges}>
                    <StatusChip
                      label={item.charged ? 'Charged' : item.decision || 'Logged'}
                      tone={item.charged ? 'green' : 'blue'}
                    />
                    {item.finalStatus ? (
                      <StatusChip label={item.finalStatus} tone="blue" />
                    ) : null}
                  </View>
                  <Text style={styles.historyDate}>{formatShortDate(item.sessionDate)}</Text>
                  <Text style={styles.historyMeta}>
                    Reason: {item.reasonCode || '—'} · Decision: {item.decision || '—'}
                  </Text>
                </View>
              ))
            )}
          </CoachCard>

          <CoachCard style={styles.gap}>
            <Text style={styles.cardTitle}>Usage History</Text>
            {ledger.length === 0 ? (
              <Text style={styles.emptyText}>No usage history yet.</Text>
            ) : (
              ledger.map((entry, index) => {
                const isCredit = String(entry.type || '').toUpperCase() === 'CREDIT';
                return (
                  <View key={`${entry.id || index}-${entry.date}`} style={styles.ledgerRow}>
                    <Text style={[styles.ledgerArrow, isCredit ? styles.credit : styles.debit]}>
                      {isCredit ? '▲' : '▼'}
                    </Text>
                    <View style={styles.ledgerCopy}>
                      <Text style={styles.ledgerDate}>{formatShortDate(entry.date)}</Text>
                      <Text style={styles.ledgerReason}>
                        {entry.reason || entry.type || 'Adjustment'}
                      </Text>
                    </View>
                    <Text style={styles.ledgerBal}>
                      Bal {typeof entry.newBalance === 'number' ? entry.newBalance : '—'}
                    </Text>
                  </View>
                );
              })
            )}
          </CoachCard>

          <CoachCard style={styles.gap}>
            <Text style={styles.cardTitle}>Student Information</Text>
            <InfoRow
              icon="mail"
              label="Email"
              value={student.parentEmail || student.email || '—'}
            />
            <InfoRow
              icon="call"
              label="Phone"
              value={student.mobileNumber || '—'}
            />
            <Text style={styles.cardHint}>
              Parent Contact: {student.parentName || student.name || '—'}
            </Text>
          </CoachCard>

          <CoachCard style={styles.gap}>
            <Text style={styles.cardTitle}>Training Schedule</Text>
            {schedule.length === 0 ? (
              <Text style={styles.emptyText}>No schedule set</Text>
            ) : (
              schedule.map((row) => (
                <View key={row.day} style={styles.scheduleRow}>
                  <Text style={styles.scheduleDay}>{row.day}</Text>
                  <Text style={styles.scheduleTimes}>{row.times}</Text>
                </View>
              ))
            )}
            <View style={styles.scheduleFooter}>
              <Text style={styles.cardHint}>Coach: {coachName || '—'}</Text>
              <Text style={styles.cardHint}>Joined: {formatShortDate(student.joiningDate)}</Text>
            </View>
          </CoachCard>

          <CoachCard style={styles.gap}>
            <Text style={styles.cardTitle}>Progress Report</Text>
            {attendance.length === 0 ? (
              <View style={styles.progressEmpty}>
                <Text style={styles.progressBubble}>
                  Your training log is empty! Mark attendance after the next session to start the
                  report.
                </Text>
                <Text style={styles.nelly}>♞ Knight Nelly</Text>
                <PrimaryButton
                  label="Mark Attendance"
                  onPress={() => setAttendanceOpen(true)}
                />
              </View>
            ) : (
              attendance.map((item, index) => (
                <View key={`${item.id || index}-${item.date}`} style={styles.historyRow}>
                  <Text style={styles.historyDate}>{formatShortDate(item.date)}</Text>
                  <Text style={styles.historyMeta}>
                    Homework: {item.homework || '—'}
                    {item.notes ? ` · ${item.notes}` : ''}
                  </Text>
                  {item.performanceTags?.length ? (
                    <Text style={styles.historyMeta}>{item.performanceTags.join(' · ')}</Text>
                  ) : null}
                </View>
              ))
            )}
          </CoachCard>

          <CoachCard style={[styles.gap, styles.battleCard]}>
            <View style={styles.weeklyHeader}>
              <Text style={styles.cardTitle}>Weekly Battle — Streaks</Text>
              <View style={styles.viewAsRow}>
                <Text style={styles.viewAsLabel}>View as</Text>
                <View style={styles.viewAsToggle}>
                  {(['Student', 'Parent'] as const).map((option) => {
                    const active = weeklyView === option;
                    return (
                      <Pressable
                        key={option}
                        onPress={() => setWeeklyView(option)}
                        style={[styles.viewAsChip, active ? styles.viewAsChipActive : null]}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}>
                        <Text
                          style={[
                            styles.viewAsChipText,
                            active ? styles.viewAsChipTextActive : null,
                          ]}>
                          {option}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </View>

            {weeklyLoading ? <ActivityIndicator color={Brand.gold} /> : null}

            {!weeklyLoading ? (
              <>
                <View style={styles.streakGrid}>
                  <View style={styles.streakCard}>
                    <Text style={styles.streakLabel}>Current Streak</Text>
                    <Text style={styles.streakValue}>{currentStreak} days</Text>
                    <Text style={styles.cardHint}>
                      {currentStreak > 0 ? 'Keep it going!' : 'Solve today to start!'}
                    </Text>
                  </View>
                  <View style={styles.streakCard}>
                    <Text style={styles.streakLabel}>Longest Streak</Text>
                    <Text style={styles.streakValue}>{longestStreak} days</Text>
                    <Text style={styles.cardHint}>Personal best</Text>
                  </View>
                </View>
                <Pressable
                  onPress={() =>
                    router.push({
                      pathname: '/coach/assign-puzzle',
                      params: {
                        studentId: studentId ?? '',
                        studentName: student?.name ?? '',
                      },
                    })
                  }
                  style={styles.promoCard}
                  accessibilityRole="button">
                  <Text style={styles.promoTitle}>Keep the streak alive</Text>
                  <Text style={styles.promoLink}>Assign Puzzle →</Text>
                </Pressable>

                <Text style={styles.sectionEyebrow}>This Week&apos;s Battle Report</Text>

                {isParentView ? (
                  <>
                    <View style={styles.reportGrid}>
                      <ReportStat label="Assigned" value={String(assignedThisWeek)} />
                      <ReportStat
                        label="Completed"
                        value={String(completedThisWeek)}
                        hint="Clean Success"
                      />
                      <ReportStat label="Completion" value={`${completionPercent}%`} />
                      <ReportStat label="Days Practiced" value={String(daysPracticed)} />
                    </View>
                    <View style={styles.reportGrid}>
                      <ReportStat
                        label="7-Day Streak"
                        value={streakText}
                        hint={`${daysPracticed} of 7 days`}
                      />
                      <ReportStat
                        label="Current Streak"
                        value={`${currentStreak} days`}
                        hint={
                          currentStreak > 0
                            ? 'Keep going!'
                            : 'Solve today to start streak!'
                        }
                      />
                      <ReportStat
                        label="Longest Streak"
                        value={`${longestStreak} days`}
                        hint="Personal best"
                      />
                    </View>
                    <View style={styles.focusBox}>
                      <Text style={styles.focusLabel}>Coach Focus Area</Text>
                      <Text style={styles.focusText}>
                        {coachFocus ||
                          'Not enough data (need 3+ puzzles in a theme this week)'}
                      </Text>
                    </View>
                  </>
                ) : (
                  <>
                    <View style={styles.reportGrid}>
                      <ReportStat label="Puzzles Conquered" value={String(puzzlesConquered)} />
                      <ReportStat label="Battle Days" value={`${activeDays} of 7 days`} />
                      <ReportStat label="Active Days" value={String(activeDays)} />
                      <ReportStat label="Current Streak" value={`${currentStreak} days`} />
                      <ReportStat label="Longest Streak" value={`${longestStreak} days`} />
                    </View>
                    <View style={styles.insightBox}>
                      <Text style={styles.insightLabel}>Strongest Power</Text>
                      <Text style={styles.insightText}>
                        {strongest ||
                          'Not enough data (need 3+ puzzles in a theme this week)'}
                      </Text>
                    </View>
                    <View style={styles.insightBox}>
                      <Text style={styles.insightLabel}>Training Focus</Text>
                      <Text style={styles.insightText}>
                        {weakest ||
                          'Not enough data (need 3+ puzzles in a theme this week)'}
                      </Text>
                    </View>
                  </>
                )}
              </>
            ) : null}
          </CoachCard>

          <CoachCard style={styles.gap}>
            <View style={styles.assignmentsHeader}>
              <Text style={styles.cardTitle}>Puzzle Assignments</Text>
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: '/coach/assign-puzzle',
                    params: {
                      studentId: studentId ?? '',
                      studentName: student?.name ?? '',
                    },
                  })
                }
                style={styles.assignButton}
                accessibilityRole="button">
                <Text style={styles.assignButtonText}>Assign Puzzle</Text>
              </Pressable>
            </View>
            {assignments.length === 0 ? (
              <Text style={styles.emptyText}>No puzzles assigned yet.</Text>
            ) : (
              assignments.map((item) => (
                <View key={item.batch_id} style={styles.assignmentRow}>
                  <Text style={styles.assignmentTitle}>{item.theme_name}</Text>
                  <Text style={styles.historyMeta}>
                    {item.completed_puzzles}/{item.total_puzzles} · {item.progress_percent}% ·{' '}
                    {item.status}
                  </Text>
                  <Text style={styles.historyMeta}>
                    Assigned {formatShortDate(item.assigned_at)}
                  </Text>
                </View>
              ))
            )}
          </CoachCard>
        </>
      ) : null}

      <MarkAttendanceModal
        visible={attendanceOpen}
        studentName={student?.name || 'Student'}
        submitting={false}
        onClose={() => setAttendanceOpen(false)}
        onSubmit={async (feedback) => {
          if (!studentId) return;
          try {
            await api.students.logAttendance(studentId, feedback);
            showSuccess('Attendance recorded with feedback.');
            setAttendanceOpen(false);
            await loadAll();
          } catch (err) {
            showError(err instanceof ApiError ? err.message : 'Failed to mark attendance.');
            throw err;
          }
        }}
      />
    </CoachPage>
  );
}

function StatusChip({ label, tone }: { label: string; tone: 'green' | 'blue' }) {
  return (
    <View style={[styles.chip, tone === 'green' ? styles.chipGreen : styles.chipBlue]}>
      <Text style={[styles.chipText, tone === 'green' ? styles.chipTextGreen : styles.chipTextBlue]}>
        {label}
      </Text>
    </View>
  );
}

function InfoRow({
  icon,
  label,
  value,
}: {
  icon: 'mail' | 'call';
  label: string;
  value: string;
}) {
  const symbol =
    icon === 'mail'
      ? ({ ios: 'envelope.fill', android: 'mail', web: 'mail' } as const)
      : ({ ios: 'phone.fill', android: 'call', web: 'call' } as const);
  return (
    <View style={styles.infoRow}>
      <SymbolView name={symbol} size={14} tintColor={Brand.gold} />
      <View style={styles.infoCopy}>
        <Text style={styles.infoLabel}>{label}</Text>
        <Text style={styles.infoValue}>{value}</Text>
      </View>
    </View>
  );
}

function ReportStat({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <View style={styles.reportStat}>
      <Text style={styles.reportLabel}>{label}</Text>
      <Text style={styles.reportValue}>{value}</Text>
      {hint ? <Text style={styles.reportHint}>{hint}</Text> : null}
    </View>
  );
}

function MarkAttendanceModal({
  visible,
  studentName,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  studentName: string;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (feedback: AttendanceFeedback) => Promise<void>;
}) {
  const [homework, setHomework] = useState<HomeworkStatus>('NotDone');
  const [tags, setTags] = useState<PerformanceTag[]>([]);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setHomework('NotDone');
    setTags([]);
    setNotes('');
    setBusy(false);
  }, [visible, studentName]);

  const toggleTag = (tag: PerformanceTag) => {
    setTags((prev) => (prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag]));
  };

  const handleSubmit = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onSubmit({
        date: new Date().toISOString(),
        homework,
        performanceTags: tags,
        notes: notes.trim() || undefined,
      });
    } catch {
      // parent shows toast
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <Pressable style={styles.modalBackdrop} onPress={onClose} />
        <SafeAreaView style={styles.modalSheet} edges={['bottom']}>
          <View style={styles.modalHandle} />
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Session Report: {studentName}</Text>
            <Pressable onPress={onClose} style={styles.modalClose} accessibilityRole="button">
              <SymbolView
                name={{ ios: 'xmark', android: 'close', web: 'close' }}
                size={16}
                tintColor={Brand.navy}
              />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
            <Text style={styles.fieldLabel}>Session Date</Text>
            <Text style={styles.fieldValue}>Today (coaches can only mark today)</Text>

            <Text style={styles.fieldLabel}>Homework Progress *</Text>
            <View style={styles.chipRow}>
              {HOMEWORK_OPTIONS.map((option) => {
                const active = homework === option.value;
                return (
                  <Pressable
                    key={option.value}
                    onPress={() => setHomework(option.value)}
                    style={[styles.selectChip, active ? styles.selectChipActive : null]}>
                    <Text style={[styles.selectChipText, active ? styles.selectChipTextActive : null]}>
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.fieldLabel}>Performance Tags</Text>
            <View style={styles.chipRow}>
              {PERFORMANCE_TAGS.map((tag) => {
                const active = tags.includes(tag.id);
                return (
                  <Pressable
                    key={tag.id}
                    onPress={() => toggleTag(tag.id)}
                    style={[styles.selectChip, active ? styles.selectChipActive : null]}>
                    <Text style={[styles.selectChipText, active ? styles.selectChipTextActive : null]}>
                      {tag.emoji} {tag.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.fieldLabel}>Notes</Text>
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="Optional session notes"
              placeholderTextColor={Brand.muted}
              style={styles.notesInput}
              multiline
            />

            <PrimaryButton
              label={busy ? 'Saving…' : 'Save Attendance'}
              disabled={busy}
              onPress={() => void handleSubmit()}
            />
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
  },
  backLinkText: {
    color: Brand.gold,
    fontSize: 13,
    fontWeight: '700',
  },
  gap: {
    gap: 10,
  },
  errorText: {
    color: '#DC2626',
    fontSize: 13,
    fontWeight: '600',
  },
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Brand.navySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: Brand.white,
    fontWeight: '800',
    fontSize: 16,
  },
  identityCopy: {
    flex: 1,
    gap: 2,
  },
  studentName: {
    color: Brand.navy,
    fontSize: 22,
    fontWeight: '800',
  },
  identityHint: {
    color: Brand.subtitle,
    fontSize: 12,
  },
  cardTitle: {
    color: Brand.navy,
    fontSize: 16,
    fontWeight: '800',
  },
  cardHint: {
    color: Brand.subtitle,
    fontSize: 12,
    lineHeight: 18,
  },
  balanceBadge: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  balanceBadgeText: {
    fontSize: 12,
    fontWeight: '800',
  },
  tone_green: { backgroundColor: '#DCFCE7' },
  tone_amber: { backgroundColor: '#FEF3C7' },
  tone_red: { backgroundColor: '#FEE2E2' },
  toneText_green: { color: '#166534' },
  toneText_amber: { color: '#92400E' },
  toneText_red: { color: '#991B1B' },
  emptyText: {
    color: Brand.muted,
    fontSize: 13,
  },
  historyRow: {
    gap: 4,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Brand.border,
  },
  historyBadges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  historyDate: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '700',
  },
  historyMeta: {
    color: Brand.subtitle,
    fontSize: 12,
  },
  chip: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  chipGreen: { backgroundColor: '#DCFCE7' },
  chipBlue: { backgroundColor: '#DBEAFE' },
  chipText: { fontSize: 10, fontWeight: '800' },
  chipTextGreen: { color: '#166534' },
  chipTextBlue: { color: '#1D4ED8' },
  ledgerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Brand.border,
  },
  ledgerArrow: {
    fontSize: 14,
    fontWeight: '800',
    width: 18,
  },
  credit: { color: '#16A34A' },
  debit: { color: '#DC2626' },
  ledgerCopy: { flex: 1, gap: 2 },
  ledgerDate: { color: Brand.navy, fontSize: 13, fontWeight: '700' },
  ledgerReason: { color: Brand.subtitle, fontSize: 12 },
  ledgerBal: { color: Brand.navy, fontSize: 13, fontWeight: '700' },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 6,
  },
  infoCopy: { flex: 1, gap: 2 },
  infoLabel: { color: Brand.muted, fontSize: 11, fontWeight: '700' },
  infoValue: { color: Brand.navy, fontSize: 14, fontWeight: '600' },
  scheduleRow: {
    backgroundColor: Brand.inputBackground,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 2,
  },
  scheduleDay: { color: Brand.navy, fontSize: 13, fontWeight: '800' },
  scheduleTimes: { color: Brand.subtitle, fontSize: 13 },
  scheduleFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  progressEmpty: {
    backgroundColor: '#F1F5F9',
    borderRadius: 14,
    padding: 16,
    gap: 12,
    alignItems: 'center',
  },
  progressBubble: {
    color: Brand.navy,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    fontWeight: '600',
  },
  nelly: {
    color: Brand.subtitle,
    fontSize: 12,
    fontWeight: '700',
  },
  battleCard: {
    backgroundColor: '#FFFBF5',
  },
  weeklyHeader: {
    gap: 10,
  },
  viewAsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  viewAsLabel: {
    color: Brand.subtitle,
    fontSize: 12,
    fontWeight: '700',
  },
  viewAsToggle: {
    flexDirection: 'row',
    backgroundColor: Brand.inputBackground,
    borderRadius: 999,
    padding: 3,
    gap: 2,
  },
  viewAsChip: {
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  viewAsChipActive: {
    backgroundColor: Brand.white,
    borderWidth: 1,
    borderColor: Brand.gold,
  },
  viewAsChipText: {
    color: Brand.subtitle,
    fontSize: 12,
    fontWeight: '600',
  },
  viewAsChipTextActive: {
    color: Brand.navy,
    fontWeight: '800',
  },
  streakGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  streakCard: {
    flex: 1,
    backgroundColor: Brand.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: 12,
    gap: 4,
  },
  streakLabel: { color: Brand.muted, fontSize: 11, fontWeight: '700' },
  streakValue: { color: Brand.navy, fontSize: 18, fontWeight: '800' },
  promoCard: {
    backgroundColor: '#FFF8E7',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: 12,
    gap: 4,
  },
  promoTitle: { color: Brand.navy, fontSize: 13, fontWeight: '700' },
  promoLink: { color: Brand.gold, fontSize: 13, fontWeight: '800' },
  sectionEyebrow: {
    color: Brand.navy,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  reportGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  reportStat: {
    width: '47%',
    backgroundColor: Brand.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: 12,
    gap: 4,
  },
  reportLabel: { color: Brand.muted, fontSize: 11, fontWeight: '700' },
  reportValue: { color: Brand.navy, fontSize: 18, fontWeight: '800' },
  reportHint: { color: Brand.subtitle, fontSize: 11 },
  insightBox: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Brand.border,
    padding: 12,
    gap: 4,
  },
  insightLabel: { color: Brand.navy, fontSize: 13, fontWeight: '800' },
  insightText: { color: Brand.subtitle, fontSize: 12, lineHeight: 18 },
  focusBox: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    backgroundColor: '#EFF6FF',
    padding: 14,
    gap: 4,
  },
  focusLabel: {
    color: Brand.muted,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  focusText: {
    color: Brand.navy,
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '600',
  },
  assignmentsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  assignButton: {
    backgroundColor: Brand.gold,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  assignButtonText: {
    color: Brand.white,
    fontSize: 12,
    fontWeight: '800',
  },
  assignmentRow: {
    gap: 3,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Brand.border,
  },
  assignmentTitle: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '800',
  },
  modalOverlay: { flex: 1, justifyContent: 'flex-end' },
  modalBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
  },
  modalSheet: {
    backgroundColor: Brand.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '90%',
  },
  modalHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 999,
    backgroundColor: Brand.border,
    marginTop: 8,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Brand.border,
  },
  modalTitle: {
    flex: 1,
    color: Brand.navy,
    fontSize: 16,
    fontWeight: '800',
  },
  modalClose: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Brand.inputBackground,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBody: {
    padding: 16,
    gap: 10,
  },
  fieldLabel: {
    color: Brand.navy,
    fontSize: 13,
    fontWeight: '800',
    marginTop: 4,
  },
  fieldValue: {
    color: Brand.subtitle,
    fontSize: 13,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  selectChip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.inputBackground,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  selectChipActive: {
    borderColor: Brand.gold,
    backgroundColor: '#FFF8E7',
  },
  selectChipText: {
    color: Brand.navy,
    fontSize: 12,
    fontWeight: '600',
  },
  selectChipTextActive: {
    fontWeight: '800',
  },
  notesInput: {
    minHeight: 90,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.inputBackground,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: Brand.navy,
    textAlignVertical: 'top',
  },
});
