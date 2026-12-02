import { SymbolView } from 'expo-symbols';
import { useMemo, useState } from 'react';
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

import { useToast } from '@/components/ui/app-toast';
import { Brand } from '@/constants/brand';
import { api, ApiError, type WouldRecommend } from '@/services/api';

const CRITERIA = [
  { key: 'teachingStyle', label: 'Teaching Style' },
  { key: 'patience', label: 'Patience' },
  { key: 'communication', label: 'Communication' },
  { key: 'punctuality', label: 'Punctuality' },
] as const;

type CriteriaKey = (typeof CRITERIA)[number]['key'];

type DemoRatingModalProps = {
  visible: boolean;
  coachId: string;
  coachName: string;
  studentId: string;
  onClose: () => void;
  onSuccess: () => void;
};

export function DemoRatingModal({
  visible,
  coachId,
  coachName,
  studentId,
  onClose,
  onSuccess,
}: DemoRatingModalProps) {
  const { showSuccess, showError } = useToast();
  const [ratings, setRatings] = useState<Record<CriteriaKey, number>>({
    teachingStyle: 0,
    patience: 0,
    communication: 0,
    punctuality: 0,
  });
  const [wouldRecommend, setWouldRecommend] = useState<WouldRecommend | null>(null);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const canSubmit = useMemo(
    () => CRITERIA.every((item) => ratings[item.key] > 0) && wouldRecommend != null && !submitting,
    [ratings, submitting, wouldRecommend],
  );

  const reset = () => {
    setRatings({
      teachingStyle: 0,
      patience: 0,
      communication: 0,
      punctuality: 0,
    });
    setWouldRecommend(null);
    setComment('');
  };

  const handleSubmit = async () => {
    if (!canSubmit || !wouldRecommend) return;
    setSubmitting(true);
    try {
      await api.ratings.submit({
        studentId,
        coachId,
        teachingStyle: ratings.teachingStyle,
        patience: ratings.patience,
        communication: ratings.communication,
        punctuality: ratings.punctuality,
        wouldRecommend,
        comment: comment.trim() || undefined,
      });
      showSuccess('Thank you for your feedback.');
      reset();
      onSuccess();
      onClose();
    } catch (error) {
      showError(error instanceof ApiError ? error.message : 'Failed to submit rating.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <SafeAreaView style={styles.sheet} edges={['bottom']}>
          <View style={styles.header}>
            <Text style={styles.title}>Rate Your Demo Session</Text>
            <Text style={styles.subtitle}>
              How was your session with <Text style={styles.coachName}>{coachName}</Text>?
            </Text>
          </View>

          <ScrollView
            contentContainerStyle={styles.body}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled">
            {CRITERIA.map((criteria) => (
              <View key={criteria.key} style={styles.criteriaBlock}>
                <Text style={styles.criteriaLabel}>{criteria.label}</Text>
                <View style={styles.starsRow}>
                  {[1, 2, 3, 4, 5].map((value) => {
                    const filled = ratings[criteria.key] >= value;
                    return (
                      <Pressable
                        key={value}
                        onPress={() =>
                          setRatings((prev) => ({ ...prev, [criteria.key]: value }))
                        }
                        style={[styles.starBtn, filled ? styles.starBtnOn : null]}
                        accessibilityRole="button"
                        accessibilityLabel={`${criteria.label} ${value} stars`}>
                        <SymbolView
                          name={{
                            ios: filled ? 'star.fill' : 'star',
                            android: filled ? 'star' : 'star_border',
                            web: filled ? 'star' : 'star_border',
                          }}
                          size={18}
                          tintColor={filled ? Brand.navy : Brand.muted}
                        />
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ))}

            <View style={styles.criteriaBlock}>
              <Text style={styles.criteriaLabel}>
                Would you recommend {coachName} to other students?
              </Text>
              <View style={styles.recommendRow}>
                {(['Yes', 'Maybe', 'No'] as const).map((option) => {
                  const selected = wouldRecommend === option;
                  return (
                    <Pressable
                      key={option}
                      onPress={() => setWouldRecommend(option)}
                      style={[styles.recommendBtn, selected ? styles.recommendBtnOn : null]}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}>
                      <Text
                        style={[
                          styles.recommendText,
                          selected ? styles.recommendTextOn : null,
                        ]}>
                        {option}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={styles.criteriaBlock}>
              <View style={styles.commentLabelRow}>
                <SymbolView
                  name={{ ios: 'bubble.left', android: 'chat_bubble_outline', web: 'chat_bubble_outline' }}
                  size={14}
                  tintColor={Brand.subtitle}
                />
                <Text style={styles.criteriaLabel}>Any comments? (optional)</Text>
              </View>
              <TextInput
                value={comment}
                onChangeText={setComment}
                placeholder="Tell us more about your experience..."
                placeholderTextColor={Brand.muted}
                style={styles.commentInput}
                multiline
                textAlignVertical="top"
              />
            </View>
          </ScrollView>

          <View style={styles.footer}>
            <Pressable
              onPress={() => void handleSubmit()}
              disabled={!canSubmit}
              style={[styles.submitBtn, !canSubmit ? styles.submitDisabled : null]}
              accessibilityRole="button"
              accessibilityLabel="Submit rating">
              {submitting ? (
                <ActivityIndicator color={Brand.white} />
              ) : (
                <Text style={styles.submitText}>Submit</Text>
              )}
            </Pressable>
            <Pressable onPress={onClose} style={styles.closeLink} accessibilityRole="button">
              <Text style={styles.closeLinkText}>Close</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(7, 30, 49, 0.45)',
  },
  sheet: {
    maxHeight: '92%',
    backgroundColor: Brand.white,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    overflow: 'hidden',
  },
  header: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Brand.border,
    gap: 6,
  },
  title: {
    color: Brand.navy,
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
  },
  subtitle: {
    color: Brand.subtitle,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
  },
  coachName: {
    color: Brand.navy,
    fontWeight: '700',
  },
  body: {
    paddingHorizontal: 20,
    paddingVertical: 16,
    gap: 18,
  },
  criteriaBlock: {
    gap: 10,
  },
  criteriaLabel: {
    color: Brand.label,
    fontSize: 14,
    fontWeight: '700',
  },
  starsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
  },
  starBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Brand.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.white,
  },
  starBtnOn: {
    borderColor: '#94A3B8',
    backgroundColor: Brand.inputBackground,
  },
  recommendRow: {
    flexDirection: 'row',
    gap: 8,
  },
  recommendBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Brand.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.white,
  },
  recommendBtnOn: {
    borderColor: Brand.navy,
    backgroundColor: Brand.inputBackground,
  },
  recommendText: {
    color: Brand.subtitle,
    fontSize: 13,
    fontWeight: '700',
  },
  recommendTextOn: {
    color: Brand.navy,
  },
  commentLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  commentInput: {
    minHeight: 96,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.white,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: Brand.navy,
    fontSize: 14,
    lineHeight: 20,
  },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Brand.border,
    gap: 8,
  },
  submitBtn: {
    minHeight: 48,
    borderRadius: 999,
    backgroundColor: Brand.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitDisabled: {
    backgroundColor: '#94A3B8',
  },
  submitText: {
    color: Brand.white,
    fontSize: 15,
    fontWeight: '800',
  },
  closeLink: {
    alignItems: 'center',
    paddingVertical: 6,
  },
  closeLinkText: {
    color: Brand.subtitle,
    fontSize: 13,
    fontWeight: '700',
  },
});
