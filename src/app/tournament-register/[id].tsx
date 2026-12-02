import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { ZohoCheckoutModal } from '@/components/payments/zoho-checkout-modal';
import { PrimaryButton, StudentCard, StudentPage } from '@/components/student/student-page';
import { useToast } from '@/components/ui/app-toast';
import { Brand } from '@/constants/brand';
import { useAuth } from '@/features/auth/session';
import { api, ApiError, type RegistrationSubmissionPayload } from '@/services/api';
import {
  formatAmountForZoho,
  formatPhoneForZoho,
  isZohoConfigured,
  type ZohoCheckoutOptions,
} from '@/utils/zoho-payments';

type TournamentCategory = {
  id: string;
  name: string;
  fee?: number;
};

type TournamentDetails = {
  id: string;
  title: string;
  categories: TournamentCategory[];
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function parseTournament(payload: unknown, fallbackId: string): TournamentDetails {
  const root = asRecord(payload);
  const tournament = asRecord(root?.tournament) ?? root;
  const categoriesRaw = Array.isArray(tournament?.categories)
    ? tournament.categories
    : Array.isArray(root?.categories)
      ? root.categories
      : [];
  const categories: TournamentCategory[] = [];
  categoriesRaw.forEach((item, index) => {
    const row = asRecord(item);
    if (!row) return;
    const id = readString(row.id) || String(index);
    const name = readString(row.name ?? row.title) || `Category ${index + 1}`;
    const fee = Number(row.fee ?? row.amount ?? row.price);
    categories.push({
      id,
      name,
      fee: Number.isFinite(fee) ? fee : undefined,
    });
  });
  return {
    id: readString(tournament?.id) || fallbackId,
    title: readString(tournament?.title ?? tournament?.name) || 'Tournament',
    categories,
  };
}

export default function TournamentRegisterScreen() {
  const { id: rawId } = useLocalSearchParams<{ id: string }>();
  const tournamentId = Array.isArray(rawId) ? rawId[0] : rawId;
  const { user } = useAuth();
  const { showSuccess, showError } = useToast();

  const [loading, setLoading] = useState(true);
  const [tournament, setTournament] = useState<TournamentDetails | null>(null);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [previewAmount, setPreviewAmount] = useState<number | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [paying, setPaying] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [checkoutOptions, setCheckoutOptions] = useState<ZohoCheckoutOptions | null>(null);
  const [lastSessionId, setLastSessionId] = useState<string | null>(null);

  const [studentName, setStudentName] = useState(user?.name || '');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [gender, setGender] = useState('Male');
  const [mobileNumber, setMobileNumber] = useState('');
  const [email, setEmail] = useState(user?.email || '');
  const [parentName, setParentName] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [upiId, setUpiId] = useState('');
  const [fideId, setFideId] = useState('');

  useEffect(() => {
    if (!tournamentId) return;
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const result = await api.registrationTournaments.getById(tournamentId);
        if (!active) return;
        const parsed = parseTournament(result, tournamentId);
        setTournament(parsed);
        if (parsed.categories[0]) setSelectedCategoryIds([parsed.categories[0].id]);
      } catch (error) {
        if (active) {
          setTournament(null);
          showError(error instanceof ApiError ? error.message : 'Unable to load tournament.');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [showError, tournamentId]);

  useEffect(() => {
    if (!tournamentId || selectedCategoryIds.length === 0) {
      return;
    }
    let active = true;
    void (async () => {
      setPreviewing(true);
      try {
        const result = await api.registrationTournaments.previewPrice(tournamentId, {
          categoryIds: selectedCategoryIds,
        });
        if (!active) return;
        const record = asRecord(result);
        const amount = Number(
          record?.totalPayable
          ?? record?.amount
          ?? record?.payableAmount
          ?? record?.total,
        );
        setPreviewAmount(Number.isFinite(amount) ? amount : null);
      } catch {
        if (active) setPreviewAmount(null);
      } finally {
        if (active) setPreviewing(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [selectedCategoryIds, tournamentId]);

  const payload = useMemo<RegistrationSubmissionPayload | null>(() => {
    if (!studentName.trim() || !dateOfBirth.trim() || !mobileNumber.trim() || !email.trim()) {
      return null;
    }
    if (!parentName.trim() || !emergencyContact.trim() || !upiId.trim()) return null;
    if (selectedCategoryIds.length === 0) return null;
    return {
      studentName: studentName.trim(),
      dateOfBirth: dateOfBirth.trim(),
      gender,
      mobileNumber: mobileNumber.trim(),
      email: email.trim(),
      parentName: parentName.trim(),
      emergencyContact: emergencyContact.trim(),
      upiId: upiId.trim(),
      ...(fideId.trim() ? { fideId: fideId.trim() } : {}),
      categoryIds: selectedCategoryIds,
    };
  }, [
    dateOfBirth,
    email,
    emergencyContact,
    fideId,
    gender,
    mobileNumber,
    parentName,
    selectedCategoryIds,
    studentName,
    upiId,
  ]);

  const confirmRegistration = useCallback(
    async (paymentsSessionId: string) => {
      if (!tournamentId) return;
      setConfirming(true);
      try {
        await api.registrationTournaments.confirmPayment(tournamentId, paymentsSessionId);
        setLastSessionId(null);
        setCheckoutOptions(null);
        showSuccess('Tournament registration confirmed.');
        router.replace('/tournaments');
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
    [showError, showSuccess, tournamentId],
  );

  const handlePay = useCallback(async () => {
    if (!tournamentId || !payload || paying || confirming) return;
    setPaying(true);
    setLastSessionId(null);
    try {
      const session = await api.registrationTournaments.createPaymentSession(
        tournamentId,
        payload,
      );
      const sessionId = readString(session.payments_session_id);
      if (!sessionId) throw new Error('Payment session unavailable. Please try again.');
      setLastSessionId(sessionId);

      const amount = Number(session.amount ?? previewAmount ?? 0);
      const serverBypass =
        Boolean((session as { bypass?: boolean }).bypass)
        || sessionId.startsWith('bypass_tournament_');

      if (serverBypass && amount > 0) {
        showError(
          'Payment gateway bypass is enabled on the server. Disable SKIP_PAYMENT_GATEWAY and restart the API.',
        );
        setPaying(false);
        return;
      }

      if (amount > 0) {
        if (!isZohoConfigured()) {
          showError('Zoho Payments is not configured. Set EXPO_PUBLIC_ZOHO_ACCOUNT_ID in .env.');
          setPaying(false);
          return;
        }
        setCheckoutOptions({
          payments_session_id: sessionId,
          amount: formatAmountForZoho(amount),
          currency_code: 'INR',
          currency_symbol: '₹',
          description: `Tournament registration: ${tournament?.title || 'Chess event'}`,
          business: 'ChessVanguard',
          invoice_number: `TRN${Date.now()}`.slice(0, 50),
          address: {
            name: payload.studentName,
            email: payload.email,
            phone: formatPhoneForZoho(payload.mobileNumber),
          },
        });
        return;
      }

      await confirmRegistration(sessionId);
    } catch (error) {
      setPaying(false);
      showError(error instanceof ApiError ? error.message : 'Unable to start registration payment.');
    }
  }, [
    confirming,
    confirmRegistration,
    payload,
    paying,
    previewAmount,
    showError,
    tournament,
    tournamentId,
  ]);

  const toggleCategory = (categoryId: string) => {
    setSelectedCategoryIds((prev) =>
      prev.includes(categoryId)
        ? prev.filter((id) => id !== categoryId)
        : [...prev, categoryId],
    );
  };

  return (
    <StudentPage
      title="Register"
      subtitle={tournament?.title || 'Tournament registration'}
      overlay={
        <>
          <ZohoCheckoutModal
            visible={Boolean(checkoutOptions)}
            title="Pay for tournament"
            options={checkoutOptions}
            onSuccess={() => {
              const sessionId = lastSessionId || checkoutOptions?.payments_session_id;
              setCheckoutOptions(null);
              if (!sessionId) {
                setPaying(false);
                showError('Missing payment session. Please try again.');
                return;
              }
              void confirmRegistration(sessionId);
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
              <Text style={styles.confirmingText}>Confirming registration…</Text>
            </View>
          ) : null}
        </>
      }>
      {loading ? (
        <StudentCard>
          <ActivityIndicator color={Brand.gold} />
        </StudentCard>
      ) : !tournament ? (
        <StudentCard>
          <Text style={styles.help}>Tournament not found.</Text>
          <PrimaryButton label="Back" tone="navy" onPress={() => router.back()} />
        </StudentCard>
      ) : (
        <>
          <StudentCard style={styles.section}>
            <Text style={styles.sectionTitle}>Categories</Text>
            {tournament.categories.map((category) => {
              const selected = selectedCategoryIds.includes(category.id);
              return (
                <Pressable
                  key={category.id}
                  onPress={() => toggleCategory(category.id)}
                  style={[styles.categoryRow, selected ? styles.categorySelected : null]}>
                  <View style={[styles.checkbox, selected ? styles.checkboxOn : null]}>
                    {selected ? <Text style={styles.checkMark}>✓</Text> : null}
                  </View>
                  <View style={styles.categoryCopy}>
                    <Text style={styles.categoryName}>{category.name}</Text>
                    {category.fee != null ? (
                      <Text style={styles.categoryFee}>₹{category.fee.toLocaleString('en-IN')}</Text>
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
          </StudentCard>

          <StudentCard style={styles.section}>
            <Text style={styles.sectionTitle}>Player details</Text>
            <Field label="Student name" value={studentName} onChangeText={setStudentName} />
            <Field
              label="Date of birth (YYYY-MM-DD)"
              value={dateOfBirth}
              onChangeText={setDateOfBirth}
              keyboardType="numbers-and-punctuation"
            />
            <View style={styles.genderRow}>
              {['Male', 'Female', 'Other'].map((option) => (
                <Pressable
                  key={option}
                  onPress={() => setGender(option)}
                  style={[styles.genderChip, gender === option ? styles.genderChipOn : null]}>
                  <Text style={[styles.genderText, gender === option ? styles.genderTextOn : null]}>
                    {option}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Field
              label="Mobile number"
              value={mobileNumber}
              onChangeText={setMobileNumber}
              keyboardType="phone-pad"
            />
            <Field
              label="Email"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
            />
            <Field label="Parent name" value={parentName} onChangeText={setParentName} />
            <Field
              label="Emergency contact"
              value={emergencyContact}
              onChangeText={setEmergencyContact}
              keyboardType="phone-pad"
            />
            <Field label="UPI ID" value={upiId} onChangeText={setUpiId} autoCapitalize="none" />
            <Field label="FIDE ID (optional)" value={fideId} onChangeText={setFideId} />
          </StudentCard>

          <StudentCard style={styles.section}>
            <Text style={styles.sectionTitle}>Payment</Text>
            <Text style={styles.amountLabel}>Amount due</Text>
            <Text style={styles.amount}>
              {previewing
                ? 'Calculating…'
                : previewAmount != null
                  ? `₹${previewAmount.toLocaleString('en-IN')}`
                  : 'Select a category'}
            </Text>
            <PrimaryButton
              label={
                paying || confirming
                  ? 'Processing…'
                  : previewAmount != null && previewAmount > 0
                    ? `Pay ₹${previewAmount.toLocaleString('en-IN')}`
                    : 'Confirm registration'
              }
              disabled={!payload || paying || confirming || previewing}
              onPress={() => void handlePay()}
            />
            {lastSessionId && !checkoutOptions && !confirming ? (
              <PrimaryButton
                label="Retry Confirm"
                tone="navy"
                onPress={() => void confirmRegistration(lastSessionId)}
              />
            ) : null}
            <Text style={styles.secure}>SECURE PAYMENT VIA ZOHO GATEWAY</Text>
          </StudentCard>
        </>
      )}
    </StudentPage>
  );
}

function Field({
  label,
  value,
  onChangeText,
  keyboardType,
  autoCapitalize,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  keyboardType?: 'default' | 'email-address' | 'phone-pad' | 'numbers-and-punctuation';
  autoCapitalize?: 'none' | 'sentences' | 'words';
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={label}
        placeholderTextColor={Brand.muted}
        style={styles.input}
        keyboardType={keyboardType}
        autoCapitalize={autoCapitalize}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 10,
  },
  sectionTitle: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  help: {
    color: Brand.subtitle,
    fontSize: 14,
    marginBottom: 10,
  },
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: Brand.border,
    borderRadius: 12,
    padding: 12,
    backgroundColor: Brand.white,
  },
  categorySelected: {
    borderColor: Brand.gold,
    backgroundColor: '#FFF8E7',
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Brand.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOn: {
    borderColor: Brand.gold,
    backgroundColor: Brand.gold,
  },
  checkMark: {
    color: Brand.navy,
    fontSize: 12,
    fontWeight: '900',
  },
  categoryCopy: {
    flex: 1,
    gap: 2,
  },
  categoryName: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '700',
  },
  categoryFee: {
    color: Brand.subtitle,
    fontSize: 12,
  },
  field: {
    gap: 6,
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
  genderRow: {
    flexDirection: 'row',
    gap: 8,
  },
  genderChip: {
    flex: 1,
    minHeight: 40,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Brand.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.white,
  },
  genderChipOn: {
    borderColor: Brand.gold,
    backgroundColor: '#FFF8E7',
  },
  genderText: {
    color: Brand.subtitle,
    fontSize: 13,
    fontWeight: '600',
  },
  genderTextOn: {
    color: Brand.navy,
    fontWeight: '800',
  },
  amountLabel: {
    color: Brand.subtitle,
    fontSize: 12,
  },
  amount: {
    color: Brand.navy,
    fontSize: 28,
    fontWeight: '800',
  },
  secure: {
    color: Brand.muted,
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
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
});
