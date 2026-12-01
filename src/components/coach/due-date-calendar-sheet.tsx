import { SymbolView } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Brand } from '@/constants/brand';

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

function toYmd(date: Date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function parseYmd(ymd: string) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y ?? 0, (m ?? 1) - 1, d ?? 1);
}

function startOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function addMonths(date: Date, amount: number) {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}

type DueDateCalendarSheetProps = {
  visible: boolean;
  value: string;
  minDate: string;
  maxDate: string;
  onChange: (ymd: string) => void;
  onClose: () => void;
};

function DueDateCalendarCard({
  value,
  minDate,
  maxDate,
  onChange,
  onClose,
}: Omit<DueDateCalendarSheetProps, 'visible'>) {
  const min = useMemo(() => parseYmd(minDate), [minDate]);
  const max = useMemo(() => parseYmd(maxDate), [maxDate]);
  const [month, setMonth] = useState(() => startOfMonth(parseYmd(value)));

  const monthLabel = month.toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  });

  const minMonth = startOfMonth(min);
  const maxMonth = startOfMonth(max);
  const canGoPrev = month.getTime() > minMonth.getTime();
  const canGoNext = month.getTime() < maxMonth.getTime();

  const cells = useMemo(() => {
    const first = startOfMonth(month);
    const startOffset = first.getDay();
    const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    const items: ({ kind: 'empty' } | { kind: 'day'; day: number; ymd: string })[] = [];

    for (let i = 0; i < startOffset; i += 1) items.push({ kind: 'empty' });
    for (let day = 1; day <= daysInMonth; day += 1) {
      const date = new Date(month.getFullYear(), month.getMonth(), day);
      items.push({ kind: 'day', day, ymd: toYmd(date) });
    }
    while (items.length % 7 !== 0) items.push({ kind: 'empty' });
    return items;
  }, [month]);

  const isAllowed = (ymd: string) => ymd >= minDate && ymd <= maxDate;

  return (
    <View style={styles.card}>
      <View style={styles.monthRow}>
        <Pressable
          onPress={() => canGoPrev && setMonth((m) => addMonths(m, -1))}
          disabled={!canGoPrev}
          style={[styles.navBtn, !canGoPrev ? styles.navDisabled : null]}
          accessibilityRole="button"
          accessibilityLabel="Previous month">
          <SymbolView
            name={{ ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' }}
            size={18}
            tintColor={canGoPrev ? Brand.navy : Brand.muted}
          />
        </Pressable>
        <Text style={styles.monthLabel}>{monthLabel}</Text>
        <Pressable
          onPress={() => canGoNext && setMonth((m) => addMonths(m, 1))}
          disabled={!canGoNext}
          style={[styles.navBtn, !canGoNext ? styles.navDisabled : null]}
          accessibilityRole="button"
          accessibilityLabel="Next month">
          <SymbolView
            name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
            size={18}
            tintColor={canGoNext ? Brand.navy : Brand.muted}
          />
        </Pressable>
      </View>

      <View style={styles.weekRow}>
        {WEEKDAYS.map((day) => (
          <Text key={day} style={styles.weekday}>
            {day}
          </Text>
        ))}
      </View>

      <View style={styles.grid}>
        {cells.map((cell, index) => {
          if (cell.kind === 'empty') {
            return <View key={`e-${index}`} style={styles.dayCell} />;
          }
          const allowed = isAllowed(cell.ymd);
          const active = cell.ymd === value;
          return (
            <Pressable
              key={cell.ymd}
              disabled={!allowed}
              onPress={() => {
                onChange(cell.ymd);
                onClose();
              }}
              style={styles.dayCell}
              accessibilityRole="button"
              accessibilityState={{ selected: active, disabled: !allowed }}
              accessibilityLabel={cell.ymd}>
              <View
                style={[
                  styles.dayInner,
                  active ? styles.daySelected : null,
                  !allowed ? styles.dayDisabled : null,
                ]}>
                <Text
                  style={[
                    styles.dayText,
                    active ? styles.dayTextSelected : null,
                    !allowed ? styles.dayTextDisabled : null,
                  ]}>
                  {cell.day}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.footerRow}>
        <Pressable
          onPress={() => {
            onChange(minDate);
            onClose();
          }}
          accessibilityRole="button">
          <Text style={styles.footerAction}>Clear</Text>
        </Pressable>
        <Pressable
          onPress={() => {
            onChange(minDate);
            setMonth(startOfMonth(min));
          }}
          accessibilityRole="button">
          <Text style={styles.footerAction}>Tomorrow</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function DueDateCalendarSheet({
  visible,
  value,
  minDate,
  maxDate,
  onChange,
  onClose,
}: DueDateCalendarSheetProps) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" />
        <SafeAreaView style={styles.sheet} edges={['bottom']}>
          {visible ? (
            <DueDateCalendarCard
              key={value}
              value={value}
              minDate={minDate}
              maxDate={maxDate}
              onChange={onChange}
              onClose={onClose}
            />
          ) : null}
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(15, 23, 42, 0.4)',
  },
  sheet: {
    width: '100%',
  },
  card: {
    backgroundColor: Brand.white,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 10,
    borderWidth: 1,
    borderColor: Brand.border,
    shadowColor: '#0F172A',
    shadowOpacity: 0.12,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
    gap: 10,
  },
  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  navBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.inputBackground,
  },
  navDisabled: {
    opacity: 0.45,
  },
  monthLabel: {
    color: Brand.navy,
    fontSize: 16,
    fontWeight: '800',
  },
  weekRow: {
    flexDirection: 'row',
  },
  weekday: {
    flex: 1,
    textAlign: 'center',
    color: Brand.muted,
    fontSize: 12,
    fontWeight: '700',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: '14.2857%',
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 2,
  },
  dayInner: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  daySelected: {
    backgroundColor: '#2563EB',
  },
  dayDisabled: {
    opacity: 0.35,
  },
  dayText: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '600',
  },
  dayTextSelected: {
    color: Brand.white,
    fontWeight: '800',
  },
  dayTextDisabled: {
    color: Brand.muted,
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingTop: 4,
    paddingBottom: 4,
  },
  footerAction: {
    color: '#2563EB',
    fontSize: 14,
    fontWeight: '700',
  },
});
