import { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  EmptyState,
  PrimaryButton,
  StudentCard,
  StudentPage,
} from '@/components/student/student-page';
import { Brand } from '@/constants/brand';
import { useCvCoins } from '@/hooks/use-cv-coins';
import { api, ApiError } from '@/services/api';
import type { Referral } from '@/services/api/types';

type CoinHistoryItem = {
  id: string;
  type: string;
  amount: number;
  description: string;
  createdAt: string;
  status: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function parseHistory(raw: unknown): CoinHistoryItem[] {
  const record = asRecord(raw);
  const list = Array.isArray(record?.history)
    ? record.history
    : Array.isArray(record?.data)
      ? record.data
      : [];
  return list
    .map((item, index) => {
      const row = asRecord(item);
      if (!row) return null;
      return {
        id: String(row.id ?? index),
        type: String(row.type ?? ''),
        amount: Number(row.amount ?? 0) || 0,
        description: String(row.description ?? row.reason ?? row.type ?? 'Coin activity'),
        createdAt: String(row.createdAt ?? row.created_at ?? ''),
        status: String(row.status ?? ''),
      } satisfies CoinHistoryItem;
    })
    .filter((item): item is CoinHistoryItem => item != null);
}

export default function ReferScreen() {
  const { coins, refresh: refreshCoins } = useCvCoins();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [sending, setSending] = useState(false);
  const [invites, setInvites] = useState<Referral[]>([]);
  const [history, setHistory] = useState<CoinHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [mine, coinsRaw] = await Promise.all([
        api.referrals.listMine().catch(() => ({ data: [] as Referral[] })),
        api.referrals.getMyCoins().catch(() => ({})),
      ]);
      setInvites(Array.isArray(mine?.data) ? mine.data : []);
      setHistory(parseHistory(coinsRaw));
      await refreshCoins();
    } finally {
      setLoading(false);
    }
  }, [refreshCoins]);

  useEffect(() => {
    void load();
  }, [load]);

  const sendInvite = async () => {
    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();
    const phone = whatsapp.replace(/\D/g, '').slice(-10);
    if (!trimmedName || !trimmedEmail || phone.length !== 10) {
      Alert.alert('Missing details', 'Enter name, email, and a 10-digit WhatsApp number.');
      return;
    }
    setSending(true);
    try {
      await api.referrals.create({
        name: trimmedName,
        email: trimmedEmail,
        whatsappNumber: phone,
      });
      setName('');
      setEmail('');
      setWhatsapp('');
      Alert.alert('Invite sent', 'Your friend will get a registration link.');
      await load();
    } catch (err) {
      Alert.alert('Invite failed', err instanceof ApiError ? err.message : 'Could not send invite.');
    } finally {
      setSending(false);
    }
  };

  return (
    <StudentPage
      title="Refer a Friend"
      subtitle="Invite friends to ChessVanguard. You earn CV Coins after their first pack payment, and can redeem them when you refill sessions.">
      <StudentCard style={styles.balanceCard}>
        <Text style={styles.balanceLabel}>Your CV Coins</Text>
        <Text style={styles.balanceValue}>{coins}</Text>
      </StudentCard>

      <StudentCard style={styles.inviteCard}>
        <Text style={styles.sectionTitle}>Send an invite</Text>
        <Text style={styles.sectionBody}>
          We&apos;ll email them a registration link. You earn 400 CV Coins after their first pack
          payment.
        </Text>

        <Field label="Friend's name" value={name} onChangeText={setName} placeholder="Full name" />
        <Field
          label="Friend's email"
          value={email}
          onChangeText={setEmail}
          placeholder="name@example.com"
          keyboardType="email-address"
        />
        <Field
          label="WhatsApp number"
          value={whatsapp}
          onChangeText={setWhatsapp}
          placeholder="10-digit mobile number"
          keyboardType="phone-pad"
        />

        <PrimaryButton
          label={sending ? 'Sending…' : 'Send Invite'}
          onPress={() => void sendInvite()}
          disabled={sending}
        />
      </StudentCard>

      <StudentCard style={styles.historyCard}>
        <Text style={styles.sectionTitle}>Your invites</Text>
        {loading ? (
          <Text style={styles.sectionBody}>Loading…</Text>
        ) : invites.length === 0 ? (
          <EmptyState iconLabel="📨" message="No invites yet." />
        ) : (
          invites.map((invite) => (
            <View key={invite.id} style={styles.row}>
              <View style={styles.rowCopy}>
                <Text style={styles.rowTitle}>{invite.referredName}</Text>
                <Text style={styles.rowMeta}>{invite.referredEmail}</Text>
              </View>
              <Text style={styles.badge}>{invite.status}</Text>
            </View>
          ))
        )}
      </StudentCard>

      <StudentCard style={styles.historyCard}>
        <Text style={styles.sectionTitle}>Coin history</Text>
        <Text style={styles.sectionBody}>Credits, redemptions, and expiry.</Text>
        {loading ? (
          <Text style={styles.sectionBody}>Loading…</Text>
        ) : history.length === 0 ? (
          <EmptyState iconLabel="🪙" message="No coin activity yet." />
        ) : (
          history.map((item) => (
            <View key={item.id} style={styles.row}>
              <View style={styles.rowCopy}>
                <Text style={styles.rowTitle}>{item.description}</Text>
                <Text style={styles.rowMeta}>
                  {[item.status, item.createdAt ? item.createdAt.slice(0, 10) : '']
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
              <Text
                style={[
                  styles.amount,
                  item.type.toUpperCase().includes('CREDIT') || item.amount > 0
                    ? styles.credit
                    : styles.debit,
                ]}>
                {item.amount > 0 ? `+${item.amount}` : String(item.amount)}
              </Text>
            </View>
          ))
        )}
      </StudentCard>
    </StudentPage>
  );
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  keyboardType?: 'default' | 'email-address' | 'phone-pad';
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={Brand.muted}
        keyboardType={keyboardType}
        autoCapitalize="none"
        style={styles.input}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  balanceCard: {
    gap: 4,
  },
  balanceLabel: {
    color: Brand.muted,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  balanceValue: {
    color: Brand.navy,
    fontSize: 28,
    fontWeight: '800',
  },
  inviteCard: {
    gap: 12,
  },
  historyCard: {
    gap: 10,
  },
  sectionTitle: {
    color: Brand.navy,
    fontSize: 17,
    fontWeight: '800',
  },
  sectionBody: {
    color: Brand.subtitle,
    fontSize: 13,
    lineHeight: 19,
  },
  field: {
    gap: 6,
  },
  label: {
    color: Brand.label,
    fontSize: 12,
    fontWeight: '700',
  },
  input: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.inputBackground,
    paddingHorizontal: 12,
    color: Brand.navy,
    fontSize: 14,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: Brand.border,
  },
  rowCopy: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '700',
  },
  rowMeta: {
    color: Brand.subtitle,
    fontSize: 12,
  },
  badge: {
    color: Brand.navy,
    fontSize: 11,
    fontWeight: '700',
    backgroundColor: '#FFF8E7',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
    overflow: 'hidden',
  },
  amount: {
    fontSize: 14,
    fontWeight: '800',
  },
  credit: {
    color: '#15803D',
  },
  debit: {
    color: Brand.error,
  },
});
