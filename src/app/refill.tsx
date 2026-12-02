import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { ZohoCheckoutModal } from '@/components/payments/zoho-checkout-modal';
import { PrimaryButton, StudentCard, StudentPage } from '@/components/student/student-page';
import { useToast } from '@/components/ui/app-toast';
import { Brand } from '@/constants/brand';
import { useAuth } from '@/features/auth/session';
import { useCvCoins } from '@/hooks/use-cv-coins';
import { api, ApiError, type PricingPlan } from '@/services/api';
import { initialsFromName } from '@/utils/format';
import {
  formatAmountForZoho,
  formatPhoneForZoho,
  isZohoConfigured,
  type ZohoCheckoutOptions,
} from '@/utils/zoho-payments';

function planPrice(plan: PricingPlan): number {
  return plan.effective_discounted_price ?? plan.original_price;
}

function formatOfferEnds(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export default function RefillScreen() {
  const { user } = useAuth();
  const { showSuccess, showError } = useToast();
  const { coins: cvCoinBalance, refresh: refreshCoins } = useCvCoins();
  const displayName = user?.name?.trim() || 'Student';
  const reconcileTriedRef = useRef(false);

  const [plans, setPlans] = useState<PricingPlan[]>([]);
  const [sessionBalance, setSessionBalance] = useState<number | null>(null);
  const [mobileNumber, setMobileNumber] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [redeemEnabled, setRedeemEnabled] = useState(false);
  const [paying, setPaying] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [lastSessionId, setLastSessionId] = useState<string | null>(null);
  const [checkoutOptions, setCheckoutOptions] = useState<ZohoCheckoutOptions | null>(null);
  const [restoredCredits, setRestoredCredits] = useState<number | null>(null);

  const selectedPlan = useMemo(
    () => plans.find((plan) => plan.id === selectedPlanId) ?? null,
    [plans, selectedPlanId],
  );

  const activeAmount = selectedPlan ? planPrice(selectedPlan) : 0;
  const maxRedeemableCoins = useMemo(
    () => Math.max(0, Math.min(cvCoinBalance, Math.floor(activeAmount))),
    [cvCoinBalance, activeAmount],
  );
  const canRedeem = maxRedeemableCoins > 0;
  const cvCoinsToRedeem = redeemEnabled && canRedeem ? maxRedeemableCoins : 0;
  const payableAmount = Math.max(0, activeAmount - cvCoinsToRedeem);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        if (!reconcileTriedRef.current) {
          reconcileTriedRef.current = true;
          try {
            const reconcile = await api.payments.reconcilePending();
            const restored = Array.isArray((reconcile as { reconciled?: unknown }).reconciled)
              ? ((reconcile as { reconciled: { credits?: number }[] }).reconciled)
              : [];
            if (restored.length > 0) {
              const total = restored.reduce((sum, row) => sum + Number(row.credits || 0), 0);
              if (active && total > 0) {
                setRestoredCredits(total);
                showSuccess(
                  `We found your earlier payment and added ${total} session${total === 1 ? '' : 's'}.`,
                );
              }
            }
          } catch {
            // Best-effort restore only.
          }
        }

        let isOneOnOne = false;
        try {
          const tokenResult = await api.payments.getSelfToken();
          const token = (tokenResult as { token?: string })?.token;
          if (token) {
            const details = await api.payments.verifyToken(token);
            if (!active) return;
            isOneOnOne = Boolean(details.isOneOnOne);
            if (typeof details.sessionBalance === 'number') {
              setSessionBalance(details.sessionBalance);
            }
            if (details.mobileNumber) setMobileNumber(details.mobileNumber);
          }
        } catch {
          // Class-mode filter is best-effort; still show plans if token lookup fails.
        }

        const result = await api.pricingPlans.list();
        if (!active) return;
        const next = (result.plans ?? []).filter((plan) => {
          if (!plan.class_mode || plan.class_mode === 'both') return true;
          return isOneOnOne
            ? plan.class_mode === 'one_on_one'
            : plan.class_mode === 'group';
        });
        setPlans(next);
        if (next.length > 0) setSelectedPlanId(next[0].id);
      } catch {
        if (active) setPlans([]);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [showSuccess]);

  const confirmRefillSession = useCallback(
    async (paymentsSessionId: string) => {
      setConfirming(true);
      try {
        const result = await api.payments.confirmRefill(paymentsSessionId);
        setLastSessionId(null);
        setCheckoutOptions(null);
        void refreshCoins();
        try {
          const tokenResult = await api.payments.getSelfToken();
          const token = (tokenResult as { token?: string })?.token;
          if (token) {
            const details = await api.payments.verifyToken(token);
            if (typeof details.sessionBalance === 'number') {
              setSessionBalance(details.sessionBalance);
            }
          }
        } catch {
          // Balance refresh is best-effort after confirm.
        }
        const credits = result.credits != null ? ` ${result.credits} sessions added.` : '';
        showSuccess(`Payment confirmed.${credits}`);
      } catch (error) {
        showError(
          error instanceof ApiError
            ? error.message
            : 'Payment received but confirmation failed. Use Retry Confirm.',
        );
      } finally {
        setConfirming(false);
        setPaying(false);
      }
    },
    [refreshCoins, showError, showSuccess],
  );

  const handlePay = useCallback(async () => {
    if (!selectedPlan || paying || confirming) return;

    setPaying(true);
    setLastSessionId(null);
    try {
      const session = await api.payments.createRefillSession({
        planId: selectedPlan.id,
        cvCoinsToRedeem: cvCoinsToRedeem > 0 ? cvCoinsToRedeem : 0,
      });

      if (!session?.payments_session_id) {
        throw new Error('Payment session unavailable. Please try again.');
      }

      setLastSessionId(session.payments_session_id);

      // Only skip Zoho for true zero-charge (full CV-coin cover). Never honor
      // backend development_bypass / skip_payment for a real payable amount.
      const isCoinOnlySession = session.payments_session_id.startsWith('cvcoin_refill_');
      const shouldSkipGateway = session.amount <= 0 || isCoinOnlySession;

      if (session.payments_session_id.startsWith('dev_refill_') || session.development_bypass) {
        showError(
          'Payment gateway bypass is enabled on the server. Disable SKIP_PAYMENT_GATEWAY and restart the API.',
        );
        setPaying(false);
        return;
      }

      if (!shouldSkipGateway) {
        if (!isZohoConfigured()) {
          showError('Zoho Payments is not configured. Set EXPO_PUBLIC_ZOHO_ACCOUNT_ID in .env.');
          setPaying(false);
          return;
        }
        setCheckoutOptions({
          payments_session_id: session.payments_session_id,
          amount: formatAmountForZoho(session.amount),
          currency_code: 'INR',
          currency_symbol: '₹',
          description: `Session Refill - ${displayName}`.slice(0, 120),
          business: 'ChessVanguard',
          invoice_number: `REFILL${Date.now()}`.slice(0, 50),
          address: {
            name: displayName,
            email: user?.email || undefined,
            phone: formatPhoneForZoho(mobileNumber),
          },
        });
        return;
      }

      await confirmRefillSession(session.payments_session_id);
    } catch (error) {
      setPaying(false);
      showError(error instanceof ApiError ? error.message : 'Unable to start payment.');
    }
  }, [
    confirming,
    confirmRefillSession,
    cvCoinsToRedeem,
    displayName,
    mobileNumber,
    paying,
    selectedPlan,
    showError,
    user,
  ]);

  const payLabel = paying || confirming
    ? 'Processing…'
    : payableAmount > 0
      ? `Confirm & Pay ₹${payableAmount.toLocaleString('en-IN')}`
      : 'Confirm with CV Coins';

  return (
    <StudentPage
      title="Refill Sessions"
      subtitle="Top up session credits to keep learning without interruption."
      overlay={
        <>
          <ZohoCheckoutModal
            visible={Boolean(checkoutOptions)}
            title="Pay for sessions"
            options={checkoutOptions}
            onSuccess={() => {
              const sessionId = lastSessionId || checkoutOptions?.payments_session_id;
              setCheckoutOptions(null);
              if (!sessionId) {
                setPaying(false);
                showError('Missing payment session. Please try again.');
                return;
              }
              void confirmRefillSession(sessionId);
            }}
            onCancel={() => {
              setCheckoutOptions(null);
              setPaying(false);
              showError('Payment cancelled.');
            }}
            onError={(message) => {
              setCheckoutOptions(null);
              setPaying(false);
              showError(message);
            }}
          />
          {confirming ? (
            <View style={styles.confirmingOverlay} pointerEvents="auto">
              <ActivityIndicator color={Brand.gold} size="large" />
              <Text style={styles.confirmingText}>Confirming payment…</Text>
            </View>
          ) : null}
        </>
      }>
      {restoredCredits != null && restoredCredits > 0 ? (
        <View style={styles.restoredBanner}>
          <View style={styles.restoredCopy}>
            <Text style={styles.restoredTitle}>
              We restored {restoredCredits} session{restoredCredits === 1 ? '' : 's'} from your earlier payment.
            </Text>
            <Text style={styles.restoredBody}>Your balance is updated — no need to pay again.</Text>
          </View>
          <Pressable onPress={() => setRestoredCredits(null)} hitSlop={8}>
            <Text style={styles.restoredDismiss}>Dismiss</Text>
          </Pressable>
        </View>
      ) : null}

      <StudentCard style={styles.balanceCard}>
        <View style={styles.balanceHeader}>
          <Text style={styles.balanceHeaderText}>CURRENT BALANCE</Text>
          <View style={styles.activeBadge}>
            <Text style={styles.activeBadgeText}>ACTIVE</Text>
          </View>
        </View>
        <Text style={styles.sessions}>
          {sessionBalance != null ? `${sessionBalance} Sessions` : 'Sessions'}
        </Text>
        <View style={styles.profileRow}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initialsFromName(displayName, 'S')}</Text>
          </View>
          <View>
            <Text style={styles.profileName}>{displayName}</Text>
            <Text style={styles.profileEmail}>{user?.email || '—'}</Text>
          </View>
        </View>
      </StudentCard>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={Brand.gold} />
        </View>
      ) : plans.length === 0 ? (
        <View style={styles.plansBox}>
          <Text style={styles.plansText}>
            No pricing plans are available right now. Please contact support.
          </Text>
        </View>
      ) : (
        <View style={styles.plansList}>
          {plans.map((plan) => {
            const price = planPrice(plan);
            const selected = plan.id === selectedPlanId;
            const perSession = plan.sessions_included > 0
              ? Math.round((price / plan.sessions_included) * 100) / 100
              : price;
            const offerEnds = formatOfferEnds(plan.discount_expires_at);
            const hasDiscount =
              plan.effective_discounted_price != null
              && plan.effective_discounted_price < plan.original_price;
            return (
              <Pressable key={plan.id} onPress={() => setSelectedPlanId(plan.id)}>
                <StudentCard style={[styles.planCard, selected ? styles.planCardSelected : null]}>
                  {plan.badge_label ? (
                    <View style={styles.planBadge}>
                      <Text style={styles.planBadgeText}>{plan.badge_label}</Text>
                    </View>
                  ) : null}
                  <Text style={styles.planName}>{plan.name}</Text>
                  <View style={styles.priceRow}>
                    {hasDiscount ? (
                      <Text style={styles.planOriginal}>₹{plan.original_price.toLocaleString('en-IN')}</Text>
                    ) : null}
                    <Text style={styles.planPrice}>₹{price.toLocaleString('en-IN')}</Text>
                  </View>
                  <Text style={styles.planMeta}>
                    {plan.sessions_included} sessions · ₹{perSession}/session
                  </Text>
                  {offerEnds ? <Text style={styles.planOffer}>Offer ends {offerEnds}</Text> : null}
                  {plan.description ? (
                    <Text style={styles.planDescription} numberOfLines={2}>
                      {plan.description}
                    </Text>
                  ) : null}
                </StudentCard>
              </Pressable>
            );
          })}
        </View>
      )}

      <StudentCard style={styles.checkoutCard}>
        <Text style={styles.checkoutTitle}>CHECKOUT SUMMARY</Text>
        <View style={styles.checkoutRow}>
          <Text style={styles.checkoutLabel}>Package</Text>
          <Text style={styles.checkoutValue}>{selectedPlan?.name || '—'}</Text>
        </View>
        <View style={styles.checkoutRow}>
          <Text style={styles.checkoutLabel}>Total Classes</Text>
          <Text style={styles.checkoutAccent}>
            {selectedPlan ? `${selectedPlan.sessions_included} sessions` : 'Select a plan'}
          </Text>
        </View>

        {cvCoinBalance > 0 ? (
          <View style={styles.coinsBox}>
            <View style={styles.coinsHeader}>
              <Text style={styles.coinsKicker}>CV COINS</Text>
              <Text style={styles.coinsBalance}>{cvCoinBalance.toLocaleString('en-IN')} available</Text>
            </View>
            <Pressable
              onPress={() => {
                if (paying || confirming || !canRedeem) return;
                setRedeemEnabled((prev) => !prev);
              }}
              disabled={paying || confirming || !canRedeem}
              style={({ pressed }) => [
                styles.coinsToggle,
                redeemEnabled && canRedeem ? styles.coinsToggleOn : null,
                (paying || confirming || !canRedeem) && styles.disabled,
                pressed && canRedeem ? styles.pressed : null,
              ]}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: redeemEnabled && canRedeem }}
              accessibilityLabel="Redeem CV Coins">
              <View style={[styles.checkbox, redeemEnabled && canRedeem ? styles.checkboxOn : null]}>
                {redeemEnabled && canRedeem ? <Text style={styles.checkboxMark}>✓</Text> : null}
              </View>
              <View style={styles.coinsToggleCopy}>
                <Text style={styles.coinsToggleTitle}>Redeem CV Coins</Text>
                <Text style={styles.coinsToggleHint}>
                  1 coin = ₹1 off · up to ₹{maxRedeemableCoins.toLocaleString('en-IN')} on this pack
                </Text>
              </View>
            </Pressable>
            {cvCoinsToRedeem > 0 ? (
              <View style={styles.checkoutRow}>
                <Text style={styles.checkoutLabel}>CV Coins applied</Text>
                <Text style={styles.coinsApplied}>-₹{cvCoinsToRedeem.toLocaleString('en-IN')}</Text>
              </View>
            ) : null}
          </View>
        ) : null}

        <Text style={styles.amountDueLabel}>Amount Due</Text>
        <Text style={styles.amountDue}>₹{payableAmount.toLocaleString('en-IN')}</Text>
        <PrimaryButton
          label={payLabel}
          disabled={!selectedPlan || paying || confirming || loading}
          onPress={() => void handlePay()}
        />
        {lastSessionId && !checkoutOptions && !confirming ? (
          <PrimaryButton
            label="Retry Confirm"
            tone="navy"
            onPress={() => void confirmRefillSession(lastSessionId)}
          />
        ) : null}
        <Text style={styles.secure}>SECURE PAYMENT VIA ZOHO GATEWAY</Text>
      </StudentCard>

      <View style={styles.notice}>
        <Text style={styles.noticeTitle}>Important Notice</Text>
        <Text style={styles.noticeText}>
          • Session credits will be updated instantly in your dashboard upon confirmation
        </Text>
        <Text style={styles.noticeText}>
          • Do not close the payment window until the transaction is fully authorized
        </Text>
      </View>
    </StudentPage>
  );
}

const styles = StyleSheet.create({
  restoredBanner: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    backgroundColor: '#F0FDF4',
    padding: 14,
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
  },
  restoredCopy: {
    flex: 1,
    gap: 4,
  },
  restoredTitle: {
    color: '#14532D',
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 18,
  },
  restoredBody: {
    color: '#15803D',
    fontSize: 12,
    lineHeight: 17,
  },
  restoredDismiss: {
    color: '#15803D',
    fontSize: 12,
    fontWeight: '800',
  },
  balanceCard: {
    padding: 0,
    overflow: 'hidden',
  },
  balanceHeader: {
    backgroundColor: Brand.gold,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  balanceHeaderText: {
    color: Brand.white,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  activeBadge: {
    backgroundColor: Brand.white,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  activeBadgeText: {
    color: Brand.navy,
    fontSize: 10,
    fontWeight: '800',
  },
  sessions: {
    color: Brand.navy,
    fontSize: 28,
    fontWeight: '800',
    paddingHorizontal: 16,
    paddingTop: 16,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 16,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Brand.navySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: Brand.white,
    fontWeight: '700',
  },
  profileName: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '700',
  },
  profileEmail: {
    color: Brand.subtitle,
    fontSize: 12,
  },
  center: {
    alignItems: 'center',
    paddingVertical: 16,
  },
  plansBox: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: Brand.border,
    borderRadius: 14,
    backgroundColor: Brand.white,
    padding: 16,
  },
  plansList: {
    gap: 10,
  },
  planCard: {
    gap: 4,
  },
  planCardSelected: {
    borderColor: Brand.gold,
    borderWidth: 2,
  },
  planBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFF8E7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginBottom: 2,
  },
  planBadgeText: {
    color: Brand.gold,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  planName: {
    color: Brand.navy,
    fontSize: 16,
    fontWeight: '800',
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  planOriginal: {
    color: Brand.muted,
    fontSize: 13,
    fontWeight: '600',
    textDecorationLine: 'line-through',
  },
  planPrice: {
    color: Brand.navy,
    fontSize: 20,
    fontWeight: '800',
  },
  planMeta: {
    color: Brand.subtitle,
    fontSize: 13,
  },
  planOffer: {
    color: '#B45309',
    fontSize: 12,
    fontWeight: '700',
  },
  planDescription: {
    color: Brand.muted,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  plansText: {
    color: Brand.subtitle,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  checkoutCard: {
    gap: 10,
  },
  checkoutTitle: {
    color: Brand.navy,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  checkoutRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  checkoutLabel: {
    color: Brand.subtitle,
    fontSize: 13,
  },
  checkoutValue: {
    color: Brand.navy,
    fontSize: 13,
    fontWeight: '600',
  },
  checkoutAccent: {
    color: Brand.gold,
    fontSize: 13,
    fontWeight: '700',
  },
  coinsBox: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#FDE68A',
    backgroundColor: '#FFFBEB',
    borderRadius: 14,
    padding: 12,
    gap: 10,
  },
  coinsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  coinsKicker: {
    color: '#92400E',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  coinsBalance: {
    color: Brand.navy,
    fontSize: 13,
    fontWeight: '800',
  },
  coinsToggle: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: Brand.white,
    borderWidth: 1,
    borderColor: Brand.border,
    borderRadius: 12,
    padding: 12,
  },
  coinsToggleOn: {
    borderColor: Brand.gold,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Brand.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
    backgroundColor: Brand.white,
  },
  checkboxOn: {
    borderColor: Brand.gold,
    backgroundColor: Brand.gold,
  },
  checkboxMark: {
    color: Brand.navy,
    fontSize: 12,
    fontWeight: '900',
    lineHeight: 14,
  },
  coinsToggleCopy: {
    flex: 1,
    gap: 2,
  },
  coinsToggleTitle: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '700',
  },
  coinsToggleHint: {
    color: Brand.subtitle,
    fontSize: 12,
    lineHeight: 16,
  },
  coinsApplied: {
    color: '#B45309',
    fontSize: 13,
    fontWeight: '700',
  },
  amountDueLabel: {
    color: Brand.subtitle,
    fontSize: 12,
    marginTop: 4,
  },
  amountDue: {
    color: Brand.navy,
    fontSize: 32,
    fontWeight: '800',
  },
  secure: {
    color: Brand.muted,
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
  },
  notice: {
    backgroundColor: Brand.navy,
    borderRadius: 16,
    padding: 16,
    gap: 8,
  },
  noticeTitle: {
    color: Brand.white,
    fontSize: 15,
    fontWeight: '800',
  },
  noticeText: {
    color: '#CBD5E1',
    fontSize: 13,
    lineHeight: 19,
  },
  confirmingOverlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 50,
    backgroundColor: 'rgba(11, 31, 58, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  confirmingText: {
    color: Brand.white,
    fontSize: 15,
    fontWeight: '600',
  },
  disabled: {
    opacity: 0.5,
  },
  pressed: {
    opacity: 0.88,
  },
});
