import { SymbolView } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { JoinClassButton } from '@/components/classes/join-class-button';
import { DemoRatingModal } from '@/components/dashboard/demo-rating-modal';
import { Brand } from '@/constants/brand';
import { useAuth } from '@/features/auth/session';
import type { ClassItem } from '@/services/api';
import { formatClassDate } from '@/utils/format';
import { parseTimeTo24h } from '@/utils/time';

type UpcomingClassCardProps = {
  item: ClassItem | null;
  loading?: boolean;
  /** upcoming = future/live only; review = past demo awaiting rating */
  mode?: 'upcoming' | 'review';
  onRated?: () => void;
};

function formatDisplayTime(time: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!match) return time || '—';
  const hours = Number(match[1]);
  const minutes = match[2];
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const hour12 = hours % 12 || 12;
  return `${hour12}:${minutes} ${suffix}`;
}

function classStartMs(item: ClassItem): number {
  const time24 = parseTimeTo24h(item.time) || item.time;
  const ms = new Date(`${item.scheduledDate}T${time24}:00`).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function isOngoing(item: ClassItem): boolean {
  const start = classStartMs(item);
  if (!start) return false;
  const end = item.scheduledEndAt
    ? new Date(item.scheduledEndAt).getTime()
    : start + 60 * 60 * 1000;
  const now = Date.now();
  return now >= start && now <= end;
}

function displayStatus(item: ClassItem): { label: string; tone: 'neutral' | 'live' | 'action' | 'done' } {
  if (item.status === 'completed' || item.finalStatus === 'Completed') {
    return { label: 'Completed', tone: 'done' };
  }
  if (item.status === 'unresolved' && !item.isStarted) {
    return { label: 'Needs action', tone: 'action' };
  }
  if (item.isStarted || isOngoing(item)) {
    return { label: 'In Progress', tone: 'live' };
  }
  if (item.status === 'upcoming') {
    return { label: 'Upcoming', tone: 'neutral' };
  }
  return { label: item.studentFacingStatus || item.status, tone: 'neutral' };
}

export function UpcomingClassCard({
  item,
  loading = false,
  mode = 'upcoming',
  onRated,
}: UpcomingClassCardProps) {
  const { user } = useAuth();
  const [ratingOpen, setRatingOpen] = useState(false);
  const isReview = mode === 'review';

  const live = !isReview && item ? isOngoing(item) : false;
  const status = item ? displayStatus(item) : null;
  const isDemo = item?.type === 'Demo';
  // Review mode is always a past session; upcoming mode only receives future/live items from dashboard.
  const canRate = Boolean(
    item
    && isDemo
    && (isReview || item.status !== 'upcoming')
    && item.status !== 'cancelled'
    && item.status !== 'not_conducted'
    && !item.hasRated
    && user?.id,
  );
  const canJoin = Boolean(
    item
    && !isReview
    && !canRate
    && item.isActive !== false
    && (live || item.status === 'upcoming' || item.status === 'unresolved'),
  );
  const headerTitle = isReview
    ? 'RATE SESSION'
    : live
      ? 'LIVE CLASS'
      : 'UPCOMING CLASS';
  const subtitle = useMemo(() => {
    if (!item) return '';
    if (live) return 'Class is live now';
    if (isReview || canRate || item.status === 'completed') {
      return 'Session completed';
    }
    if (item.studentFacingMessage) return item.studentFacingMessage;
    return isDemo ? 'Demo session with your coach' : 'Next scheduled session';
  }, [canRate, isDemo, isReview, item, live]);

  if (loading) {
    return (
      <View style={styles.card}>
        <View style={styles.header}>
          <SymbolView
            name={{ ios: 'video', android: 'videocam', web: 'videocam' }}
            size={14}
            tintColor={Brand.gold}
          />
          <Text style={styles.headerText}>UPCOMING CLASS</Text>
        </View>
        <Text style={styles.muted}>Loading class…</Text>
      </View>
    );
  }

  if (!item) {
    if (isReview) return null;
    return (
      <View style={styles.card}>
        <View style={styles.header}>
          <SymbolView
            name={{ ios: 'video', android: 'videocam', web: 'videocam' }}
            size={14}
            tintColor={Brand.gold}
          />
          <Text style={styles.headerText}>UPCOMING CLASS</Text>
        </View>
        <Text style={styles.muted}>No upcoming class right now.</Text>
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <SymbolView
          name={{
            ios: isReview ? 'star.fill' : 'video.fill',
            android: isReview ? 'star' : 'videocam',
            web: isReview ? 'star' : 'videocam',
          }}
          size={14}
          tintColor={live ? '#F59E0B' : Brand.gold}
        />
        <Text style={styles.headerText}>{headerTitle}</Text>
        {live ? (
          <View style={styles.liveBadge}>
            <Text style={styles.liveBadgeText}>LIVE</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.badges}>
        <View style={[styles.badge, isDemo ? styles.demoBadge : styles.regularBadge]}>
          <Text style={[styles.badgeText, isDemo ? styles.demoBadgeText : styles.regularBadgeText]}>
            {isDemo ? 'Demo Session' : 'Regular Class'}
          </Text>
        </View>
        {status ? (
          <View
            style={[
              styles.badge,
              status.tone === 'live'
                ? styles.liveTone
                : status.tone === 'action'
                  ? styles.actionTone
                  : status.tone === 'done'
                    ? styles.doneTone
                    : styles.neutralTone,
            ]}>
            <Text style={styles.statusBadgeText}>{status.label}</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.identityRow}>
        <View style={styles.iconBubble}>
          <SymbolView
            name={{ ios: 'video', android: 'videocam', web: 'videocam' }}
            size={16}
            tintColor={Brand.navySoft}
          />
        </View>
        <View style={styles.identityCopy}>
          <Text style={styles.counterpart}>{item.coachName || 'Coach'}</Text>
          <Text style={styles.subtitle}>{subtitle}</Text>
        </View>
      </View>

      <View style={styles.metaRow}>
        <View style={styles.metaBox}>
          <View style={styles.metaLabelRow}>
            <SymbolView
              name={{ ios: 'calendar', android: 'calendar_today', web: 'calendar_today' }}
              size={12}
              tintColor={Brand.muted}
            />
            <Text style={styles.metaLabel}>DATE</Text>
          </View>
          <Text style={styles.metaValue}>{formatClassDate(item.scheduledDate)}</Text>
        </View>
        <View style={styles.metaBox}>
          <View style={styles.metaLabelRow}>
            <SymbolView
              name={{ ios: 'clock', android: 'schedule', web: 'schedule' }}
              size={12}
              tintColor={Brand.muted}
            />
            <Text style={styles.metaLabel}>TIME</Text>
          </View>
          <Text style={styles.metaValue}>{formatDisplayTime(item.time)}</Text>
        </View>
      </View>

      {canRate ? (
        <Pressable
          onPress={() => setRatingOpen(true)}
          style={({ pressed }) => [styles.rateBtn, pressed ? styles.pressed : null]}
          accessibilityRole="button"
          accessibilityLabel="Rate Session">
          <SymbolView
            name={{ ios: 'star', android: 'star_border', web: 'star_border' }}
            size={16}
            tintColor={Brand.gold}
          />
          <Text style={styles.rateBtnText}>Rate Session</Text>
        </Pressable>
      ) : canJoin ? (
        <JoinClassButton item={item} label={live ? 'Join Now' : 'Join Meeting'} />
      ) : item.hasRated ? (
        <View style={styles.ratedPill}>
          <Text style={styles.ratedPillText}>Rated ✓</Text>
        </View>
      ) : null}

      {user?.id && item.coachId ? (
        <DemoRatingModal
          visible={ratingOpen}
          coachId={item.coachId}
          coachName={item.coachName || 'Coach'}
          studentId={user.id}
          onClose={() => setRatingOpen(false)}
          onSuccess={() => onRated?.()}
        />
      ) : null}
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
    flex: 1,
  },
  liveBadge: {
    backgroundColor: '#EF4444',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  liveBadgeText: {
    color: Brand.white,
    fontSize: 10,
    fontWeight: '800',
  },
  muted: {
    color: Brand.subtitle,
    fontSize: 13,
  },
  badges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  badge: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  demoBadge: {
    borderColor: '#FDE68A',
    backgroundColor: '#FFFBEB',
  },
  regularBadge: {
    borderColor: '#BFDBFE',
    backgroundColor: '#EFF6FF',
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  demoBadgeText: {
    color: '#B45309',
  },
  regularBadgeText: {
    color: '#1D4ED8',
  },
  neutralTone: {
    borderColor: Brand.border,
    backgroundColor: Brand.inputBackground,
  },
  actionTone: {
    borderColor: Brand.border,
    backgroundColor: '#F1F5F9',
  },
  liveTone: {
    borderColor: '#BFDBFE',
    backgroundColor: '#EFF6FF',
  },
  doneTone: {
    borderColor: '#BBF7D0',
    backgroundColor: '#F0FDF4',
  },
  statusBadgeText: {
    color: Brand.label,
    fontSize: 11,
    fontWeight: '700',
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconBubble: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: Brand.inputBackground,
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityCopy: {
    flex: 1,
    gap: 2,
  },
  counterpart: {
    color: Brand.navy,
    fontSize: 16,
    fontWeight: '800',
  },
  subtitle: {
    color: Brand.subtitle,
    fontSize: 12,
  },
  metaRow: {
    flexDirection: 'row',
    gap: 8,
  },
  metaBox: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.inputBackground,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 4,
  },
  metaLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaLabel: {
    color: Brand.muted,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  metaValue: {
    color: Brand.navy,
    fontSize: 13,
    fontWeight: '800',
  },
  rateBtn: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Brand.gold,
    backgroundColor: Brand.white,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  rateBtnText: {
    color: Brand.gold,
    fontSize: 14,
    fontWeight: '800',
  },
  ratedPill: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.inputBackground,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  ratedPillText: {
    color: Brand.subtitle,
    fontSize: 12,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.88,
  },
});
