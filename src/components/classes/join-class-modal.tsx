import * as Clipboard from 'expo-clipboard';
import * as Linking from 'expo-linking';
import { SymbolView } from 'expo-symbols';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Brand } from '@/constants/brand';
import { api, type ClassItem } from '@/services/api';
import { parseTimeTo24h } from '@/utils/time';

const JOIN_WINDOW_MS = 60 * 60 * 1000; // Join opens 60 minutes before class
const POLL_INTERVAL_MS = 4000;

type Phase = 'waiting-window' | 'waiting-coach' | 'ready';

type JoinClassModalProps = {
  visible: boolean;
  item: ClassItem | null;
  onClose: () => void;
};

function resolveTime24h(time: string): string {
  const from12 = parseTimeTo24h(time);
  if (from12) return from12;
  const match = time.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!match) return '00:00';
  return `${String(Number(match[1])).padStart(2, '0')}:${match[2]}`;
}

function classStartMs(scheduledDate: string, time: string): number {
  return new Date(`${scheduledDate}T${resolveTime24h(time)}:00`).getTime();
}

function splitCountdown(ms: number) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return { days, hours, minutes, seconds };
}

function formatClassWhen(scheduledDate: string, time: string): string {
  const start = new Date(`${scheduledDate}T${resolveTime24h(time)}:00`);
  if (Number.isNaN(start.getTime())) return `${scheduledDate} · ${time}`;
  return start.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function CountdownUnit({ value, label }: { value: number; label: string }) {
  return (
    <View style={styles.countdownUnit}>
      <Text style={styles.countdownValue}>{String(value).padStart(2, '0')}</Text>
      <Text style={styles.countdownLabel}>{label}</Text>
    </View>
  );
}

export function JoinClassModal({ visible, item, onClose }: JoinClassModalProps) {
  const [phase, setPhase] = useState<Phase>('waiting-window');
  const [meetingLink, setMeetingLink] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(Date.now());

  const startAt = useMemo(
    () => (item ? classStartMs(item.scheduledDate, item.time) : 0),
    [item],
  );
  const joinOpensAt = startAt - JOIN_WINDOW_MS;

  useEffect(() => {
    if (!visible || !item) {
      setPhase('waiting-window');
      setMeetingLink(null);
      setJoining(false);
      setCopied(false);
      return;
    }

    let cancelled = false;
    let pollTimer: ReturnType<typeof setInterval> | null = null;

    const stopPoll = () => {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const poll = async () => {
      try {
        const bookingId = item.enrollmentId || item.id;
        const status = await api.meetings.getStatus(bookingId, item.scheduledDate);
        if (cancelled) return;
        const link = status.joinUrl || status.googleMeetLink || null;
        if (status.isStarted && link) {
          setMeetingLink(link);
          setPhase('ready');
          stopPoll();
        } else {
          setPhase('waiting-coach');
        }
      } catch {
        if (!cancelled) setPhase('waiting-coach');
      }
    };

    const startCoachWait = () => {
      setPhase('waiting-coach');
      void poll();
      pollTimer = setInterval(() => void poll(), POLL_INTERVAL_MS);
    };

    const tick = () => {
      const current = Date.now();
      setNow(current);
      if (startAt - current <= JOIN_WINDOW_MS) {
        clearInterval(clock);
        if (!pollTimer && !cancelled) startCoachWait();
      } else {
        setPhase('waiting-window');
      }
    };

    const clock = setInterval(tick, 1000);
    tick();
    if (startAt - Date.now() <= JOIN_WINDOW_MS) {
      clearInterval(clock);
      startCoachWait();
    }

    return () => {
      cancelled = true;
      clearInterval(clock);
      stopPoll();
    };
  }, [visible, item, startAt]);

  const openLink = async (link: string) => {
    try {
      await Linking.openURL(link);
    } catch {
      // Keep modal open for copy fallback.
    }
  };

  const handleJoin = async () => {
    if (!item || !meetingLink || joining) return;
    setJoining(true);
    try {
      const bookingId = item.enrollmentId || item.id;
      await api.meetings.markJoined(bookingId, item.scheduledDate).catch(() => undefined);
      await openLink(meetingLink);
    } finally {
      setJoining(false);
    }
  };

  const handleCopy = async () => {
    if (!meetingLink) return;
    try {
      await Clipboard.setStringAsync(meetingLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const msUntilOpen = Math.max(0, joinOpensAt - now);
  const countdown = splitCountdown(msUntilOpen);
  const classWhen = item ? formatClassWhen(item.scheduledDate, item.time) : '';
  const coachName = item?.coachName?.trim() || 'your coach';

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" />
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>Join Class</Text>
            <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
              <SymbolView
                name={{ ios: 'xmark', android: 'close', web: 'close' }}
                size={18}
                tintColor={Brand.muted}
              />
            </Pressable>
          </View>

          <View style={styles.body}>
            {phase === 'waiting-window' ? (
              <View style={styles.centerBlock}>
                <View style={[styles.statusCircle, styles.statusGold]}>
                  <SymbolView
                    name={{ ios: 'clock.fill', android: 'schedule', web: 'schedule' }}
                    size={22}
                    tintColor={Brand.gold}
                  />
                </View>

                <Text style={styles.waitingTitle}>Join opens soon</Text>
                <Text style={styles.statusText}>
                  You can join from 60 minutes before class starts.
                </Text>

                {classWhen ? (
                  <View style={styles.classMetaCard}>
                    <View style={styles.metaRow}>
                      <SymbolView
                        name={{ ios: 'calendar', android: 'calendar_today', web: 'calendar_today' }}
                        size={14}
                        tintColor={Brand.navySoft}
                      />
                      <Text style={styles.metaText}>{classWhen}</Text>
                    </View>
                    <View style={styles.metaRow}>
                      <SymbolView
                        name={{ ios: 'person.fill', android: 'person', web: 'person' }}
                        size={14}
                        tintColor={Brand.navySoft}
                      />
                      <Text style={styles.metaText}>with {coachName}</Text>
                    </View>
                  </View>
                ) : null}

                <Text style={styles.countdownCaption}>Time left until join opens</Text>
                <View style={styles.countdownRow}>
                  {countdown.days > 0 ? (
                    <>
                      <CountdownUnit value={countdown.days} label="Days" />
                      <Text style={styles.countdownSep}>:</Text>
                    </>
                  ) : null}
                  <CountdownUnit value={countdown.hours} label="Hours" />
                  <Text style={styles.countdownSep}>:</Text>
                  <CountdownUnit value={countdown.minutes} label="Mins" />
                  <Text style={styles.countdownSep}>:</Text>
                  <CountdownUnit value={countdown.seconds} label="Secs" />
                </View>
                <Text style={styles.hint}>We’ll unlock Join Meeting automatically when the window opens.</Text>
              </View>
            ) : null}

            {phase === 'waiting-coach' ? (
              <View style={styles.centerBlock}>
                <View style={[styles.statusCircle, styles.statusMuted]}>
                  <ActivityIndicator color={Brand.gold} />
                </View>
                <Text style={styles.statusText}>Waiting for your coach to start the class.</Text>
                <Text style={styles.hint}>{"You'll be let in automatically when it begins."}</Text>
              </View>
            ) : null}

            {phase === 'ready' ? (
              <View style={styles.centerBlock}>
                <View style={[styles.statusCircle, styles.statusReady]}>
                  <SymbolView
                    name={{ ios: 'checkmark.circle.fill', android: 'check_circle', web: 'check_circle' }}
                    size={28}
                    tintColor="#16A34A"
                  />
                </View>
                <Text style={styles.statusText}>Your coach has started the class.</Text>

                <Pressable
                  onPress={() => void handleJoin()}
                  disabled={!meetingLink || joining}
                  style={({ pressed }) => [
                    styles.joinBtn,
                    (!meetingLink || joining) && styles.joinDisabled,
                    pressed && meetingLink ? styles.pressed : null,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Join Class">
                  {joining ? (
                    <ActivityIndicator color={Brand.navy} />
                  ) : (
                    <>
                      <Text style={styles.joinText}>Join Class</Text>
                      <Text style={styles.joinArrow}>→</Text>
                    </>
                  )}
                </Pressable>

                {meetingLink ? (
                  <View style={styles.fallbackBox}>
                    <Text style={styles.fallbackHint}>
                      {"If the button doesn't work, please copy and paste this link into your browser, or click it directly."}
                    </Text>

                    <View style={styles.linkRow}>
                      <Pressable
                        onPress={() => void openLink(meetingLink)}
                        style={styles.linkBox}
                        accessibilityRole="link">
                        <Text style={styles.linkText} numberOfLines={3}>
                          {meetingLink}
                        </Text>
                        <SymbolView
                          name={{
                            ios: 'arrow.up.right.square',
                            android: 'open_in_new',
                            web: 'open_in_new',
                          }}
                          size={14}
                          tintColor="#2563EB"
                        />
                      </Pressable>

                      <Pressable
                        onPress={() => void handleCopy()}
                        style={styles.copyBtn}
                        accessibilityRole="button"
                        accessibilityLabel={copied ? 'Copied' : 'Copy link'}>
                        <SymbolView
                          name={{
                            ios: copied ? 'checkmark' : 'doc.on.doc',
                            android: copied ? 'check' : 'content_copy',
                            web: copied ? 'check' : 'content_copy',
                          }}
                          size={14}
                          tintColor={Brand.gold}
                        />
                        <Text style={styles.copyText}>{copied ? 'Copied' : 'Copy'}</Text>
                      </Pressable>
                    </View>

                    <Text style={styles.fallbackFooter}>
                      {"If clicking the link doesn't work, copy and paste it into the same window."}
                    </Text>
                  </View>
                ) : null}
              </View>
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 18,
    backgroundColor: 'rgba(7, 30, 49, 0.45)',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
  },
  sheet: {
    backgroundColor: Brand.white,
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Brand.border,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Brand.border,
  },
  title: {
    color: Brand.navy,
    fontSize: 16,
    fontWeight: '800',
  },
  body: {
    paddingHorizontal: 18,
    paddingVertical: 20,
  },
  centerBlock: {
    alignItems: 'center',
    gap: 12,
  },
  statusCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusMuted: {
    backgroundColor: Brand.inputBackground,
  },
  statusGold: {
    backgroundColor: '#FFF8E7',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  statusReady: {
    backgroundColor: '#F0FDF4',
  },
  waitingTitle: {
    color: Brand.navy,
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
  },
  statusText: {
    color: Brand.subtitle,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    paddingHorizontal: 4,
  },
  classMetaCard: {
    width: '100%',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.inputBackground,
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 8,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  metaText: {
    flex: 1,
    color: Brand.navySoft,
    fontSize: 13,
    fontWeight: '700',
  },
  countdownCaption: {
    marginTop: 4,
    color: Brand.navy,
    fontSize: 13,
    fontWeight: '800',
  },
  countdownRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  countdownUnit: {
    flex: 1,
    minHeight: 68,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.white,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    gap: 2,
  },
  countdownValue: {
    color: Brand.navy,
    fontSize: 22,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  countdownLabel: {
    color: Brand.muted,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  countdownSep: {
    color: Brand.muted,
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 12,
  },
  hint: {
    color: Brand.muted,
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 17,
  },
  joinBtn: {
    marginTop: 4,
    minHeight: 46,
    minWidth: 160,
    paddingHorizontal: 18,
    borderRadius: 999,
    backgroundColor: Brand.white,
    borderWidth: 1.5,
    borderColor: Brand.navy,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  joinDisabled: {
    opacity: 0.5,
  },
  pressed: {
    opacity: 0.88,
  },
  joinText: {
    color: Brand.navy,
    fontSize: 15,
    fontWeight: '800',
  },
  joinArrow: {
    color: Brand.navy,
    fontSize: 16,
    fontWeight: '700',
  },
  fallbackBox: {
    width: '100%',
    marginTop: 4,
    borderWidth: 1,
    borderColor: Brand.border,
    borderRadius: 14,
    backgroundColor: Brand.inputBackground,
    padding: 12,
    gap: 10,
  },
  fallbackHint: {
    color: Brand.subtitle,
    fontSize: 12,
    lineHeight: 17,
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
  },
  linkBox: {
    flex: 1,
    backgroundColor: Brand.white,
    borderWidth: 1,
    borderColor: Brand.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 10,
    gap: 6,
  },
  linkText: {
    color: '#2563EB',
    fontSize: 12,
    fontWeight: '600',
    textDecorationLine: 'underline',
    lineHeight: 17,
  },
  copyBtn: {
    minWidth: 72,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: Brand.gold,
    backgroundColor: Brand.white,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    gap: 4,
  },
  copyText: {
    color: Brand.gold,
    fontSize: 12,
    fontWeight: '800',
  },
  fallbackFooter: {
    color: Brand.muted,
    fontSize: 11,
    lineHeight: 15,
  },
});
