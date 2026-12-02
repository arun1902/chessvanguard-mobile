import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { ZohoCheckoutModal } from '@/components/payments/zoho-checkout-modal';
import { Brand } from '@/constants/brand';
import { api, ApiError } from '@/services/api';
import {
  formatAmountForZoho,
  formatPhoneForZoho,
  isZohoConfigured,
  type ZohoCheckoutOptions,
} from '@/utils/zoho-payments';

export type PendingDemoReservation = {
  id: string;
  timingId: string;
  coachName?: string;
  scheduledDate?: string;
  classType?: string;
  payments_session_id?: string;
  amount?: number;
  holdExpiresAt: string;
};

type PendingDemoPaymentProps = {
  reservation: PendingDemoReservation;
  studentId: string;
  studentName?: string;
  studentEmail?: string;
  studentPhone?: string | null;
  onRefresh: () => void;
  onConfirmed?: () => void;
  onError?: (message: string) => void;
  onSuccess?: (message: string) => void;
};

function parseHoldMs(holdExpiresAt: string): number {
  const ms = new Date(holdExpiresAt).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

export function PendingDemoPaymentCard({
  reservation,
  studentId,
  studentName,
  studentEmail,
  studentPhone,
  onRefresh,
  onConfirmed,
  onError,
  onSuccess,
}: PendingDemoPaymentProps) {
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [cancelling, setCancelling] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [checkoutOptions, setCheckoutOptions] = useState<ZohoCheckoutOptions | null>(null);

  const expiresAt = useMemo(() => parseHoldMs(reservation.holdExpiresAt), [reservation.holdExpiresAt]);
  const expired = secondsLeft <= 0;
  const minutes = Math.floor(secondsLeft / 60);
  const seconds = secondsLeft % 60;
  const coachName = reservation.coachName?.trim() || 'Coach';
  const amount = Number(reservation.amount);
  const canPay =
    Boolean(reservation.payments_session_id)
    && Number.isFinite(amount)
    && amount > 0
    && !expired
    && !confirming;

  useEffect(() => {
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    const tick = () => {
      const left = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left === 0 && !refreshTimer) {
        refreshTimer = setTimeout(() => onRefresh(), 800);
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => {
      clearInterval(timer);
      if (refreshTimer) clearTimeout(refreshTimer);
    };
  }, [expiresAt, onRefresh]);

  const confirmBooking = async () => {
    setConfirming(true);
    try {
      await api.students.verifyAndConfirmBooking(studentId, reservation.id);
      onSuccess?.(`Demo booked${reservation.scheduledDate ? ` for ${reservation.scheduledDate}` : ''}.`);
      onConfirmed?.();
      onRefresh();
    } catch (error) {
      onError?.(
        error instanceof ApiError
          ? error.message
          : 'Payment received but confirmation failed. Please retry.',
      );
    } finally {
      setConfirming(false);
    }
  };

  const handleCompletePayment = () => {
    if (!canPay || !reservation.payments_session_id) return;
    if (!isZohoConfigured()) {
      onError?.('Zoho Payments is not configured. Set EXPO_PUBLIC_ZOHO_ACCOUNT_ID in .env.');
      return;
    }
    setCheckoutOptions({
      payments_session_id: reservation.payments_session_id,
      amount: formatAmountForZoho(amount),
      currency_code: 'INR',
      currency_symbol: '₹',
      description: `Demo Booking with ${coachName}`,
      business: 'ChessVanguard',
      invoice_number: `DEMO${Date.now()}`.slice(0, 50),
      address: {
        name: studentName || 'Student',
        email: studentEmail || undefined,
        phone: formatPhoneForZoho(studentPhone),
      },
    });
  };

  const handleCancel = async () => {
    if (cancelling || expired) return;
    setCancelling(true);
    try {
      await api.students.cancelPendingBooking(reservation.timingId);
      onSuccess?.('Pending booking cancelled.');
      onRefresh();
    } catch (error) {
      onError?.(
        error instanceof ApiError ? error.message : 'Failed to cancel reservation. Please try again.',
      );
    } finally {
      setCancelling(false);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.kicker}>PENDING BOOKING</Text>
      <Text style={styles.title}>Complete Your Booking</Text>
      <Text style={styles.body}>
        You reserved a slot with <Text style={styles.emphasis}>{coachName}</Text>. Complete payment to
        confirm.
      </Text>

      {Number.isFinite(amount) && amount > 0 ? (
        <Text style={styles.amount}>₹{amount.toLocaleString('en-IN')}</Text>
      ) : null}

      <View style={styles.timerRow}>
        <Text style={styles.timerLabel}>Time left</Text>
        <Text style={[styles.timerValue, expired ? styles.timerExpired : null]}>
          {String(minutes).padStart(2, '0')}:{String(seconds).padStart(2, '0')}
        </Text>
      </View>
      {expired ? <Text style={styles.expiredHint}>Hold has expired. Please book again.</Text> : null}

      <View style={styles.actions}>
        <Pressable
          onPress={() => void handleCancel()}
          disabled={cancelling || expired}
          style={({ pressed }) => [
            styles.cancelBtn,
            (cancelling || expired) && styles.disabled,
            pressed && !cancelling && !expired ? styles.pressed : null,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Cancel pending booking">
          {cancelling ? (
            <ActivityIndicator color={Brand.navy} />
          ) : (
            <Text style={styles.cancelText}>Cancel</Text>
          )}
        </Pressable>

        <Pressable
          onPress={handleCompletePayment}
          disabled={!canPay}
          style={({ pressed }) => [
            styles.payBtn,
            !canPay && styles.disabled,
            pressed && canPay ? styles.pressed : null,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Complete payment">
          <Text style={styles.payText}>{confirming ? 'Confirming…' : 'Complete Payment'}</Text>
        </Pressable>
      </View>

      <ZohoCheckoutModal
        visible={Boolean(checkoutOptions)}
        title="Pay for demo"
        options={checkoutOptions}
        onSuccess={() => {
          setCheckoutOptions(null);
          void confirmBooking();
        }}
        onCancel={() => {
          setCheckoutOptions(null);
          onError?.('Payment cancelled. Your slot hold may still be active briefly.');
        }}
        onError={(message) => {
          setCheckoutOptions(null);
          onError?.(message);
        }}
      />

      {confirming ? (
        <View style={styles.confirmingOverlay} pointerEvents="auto">
          <ActivityIndicator color={Brand.gold} size="large" />
          <Text style={styles.confirmingText}>Confirming your booking…</Text>
        </View>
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
    gap: 10,
    overflow: 'hidden',
  },
  kicker: {
    color: Brand.muted,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  title: {
    color: Brand.navy,
    fontSize: 17,
    fontWeight: '800',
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
  amount: {
    color: Brand.navy,
    fontSize: 28,
    fontWeight: '800',
    marginTop: 2,
  },
  timerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Brand.inputBackground,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  timerLabel: {
    color: Brand.subtitle,
    fontSize: 12,
    fontWeight: '600',
  },
  timerValue: {
    color: Brand.gold,
    fontSize: 22,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  timerExpired: {
    color: '#DC2626',
  },
  expiredHint: {
    color: '#DC2626',
    fontSize: 12,
    fontWeight: '600',
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  cancelBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Brand.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.white,
  },
  cancelText: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '700',
  },
  payBtn: {
    flex: 1.4,
    minHeight: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.gold,
  },
  payText: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '800',
  },
  disabled: {
    opacity: 0.45,
  },
  pressed: {
    opacity: 0.88,
  },
  confirmingOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(11, 31, 58, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  confirmingText: {
    color: Brand.white,
    fontSize: 14,
    fontWeight: '600',
  },
});
