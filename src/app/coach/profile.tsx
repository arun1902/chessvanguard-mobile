import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { SymbolView } from 'expo-symbols';
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CoachCard, CoachPage, PrimaryButton } from '@/components/coach/coach-page';
import { OptionSheet } from '@/components/student/option-sheet';
import { useToast } from '@/components/ui/app-toast';
import { Brand } from '@/constants/brand';
import {
  COACH_DAYS,
  DEMO_COACH_USER,
  DEMO_TIME_OPTIONS,
} from '@/constants/coach';
import { useAuth } from '@/features/auth/session';
import { api, ApiError, type CoachTiming, type DayOfWeek, type TimingType } from '@/services/api';
import {
  cacheCoachProfilePhoto,
  clearCachedCoachProfilePhoto,
  coachProfilePhotoCachePath,
  hasStoredProfilePictureKey,
  isDisplayableImageUri,
  readCachedCoachProfilePhoto,
  resolveRemoteProfilePictureUrl,
  uploadLocalFileToUrl,
} from '@/utils/coach-profile-photo';
import { initialsFromName } from '@/utils/format';
import { formatTime12h, parseTimeTo24h, sortTimeLabels12h } from '@/utils/time';

const MAX_PROFILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

function guessMimeFromUri(uri: string, fallback = 'image/jpeg') {
  const lower = uri.toLowerCase();
  if (lower.includes('.png')) return 'image/png';
  if (lower.includes('.webp')) return 'image/webp';
  if (lower.includes('.jpg') || lower.includes('.jpeg')) return 'image/jpeg';
  return fallback;
}

type PrefKey = 'email' | 'whatsapp' | 'inApp';
type EditSection = 'profile' | 'personal' | 'teaching' | 'credentials' | null;
type TeachingTab = 'regular' | 'demo';
type SlotMap = Record<string, string[]>;

const LANGUAGE_OPTIONS = ['English', 'Hindi', 'Punjabi', 'Tamil', 'Telugu'] as const;

function emptySlotMap(): SlotMap {
  return Object.fromEntries(COACH_DAYS.map((day) => [day, []])) as SlotMap;
}

function normalizeMobile(value: string) {
  return value.replace(/\D/g, '');
}

function isValidMobile(digits: string) {
  return /^\d{10,15}$/.test(digits);
}

function timingsToSlotMaps(timings: CoachTiming[]): { regular: SlotMap; demo: SlotMap } {
  const regular = emptySlotMap();
  const demo = emptySlotMap();
  for (const timing of timings) {
    const day = timing.day;
    const label = formatTime12h(timing.time);
    if (!day || !label) continue;
    const target = timing.type === 'Demo' ? demo : regular;
    if (!target[day]) target[day] = [];
    if (!target[day].includes(label)) target[day].push(label);
  }
  for (const day of COACH_DAYS) {
    regular[day] = sortTimeLabels12h(regular[day] ?? []);
    demo[day] = sortTimeLabels12h(demo[day] ?? []);
  }
  return { regular, demo };
}

function slotMapsToTimings(regular: SlotMap, demo: SlotMap): CoachTiming[] {
  const timings: CoachTiming[] = [];
  const pushSlots = (map: SlotMap, type: TimingType) => {
    for (const weekday of COACH_DAYS) {
      for (const label of sortTimeLabels12h(map[weekday] ?? [])) {
        const time24 = parseTimeTo24h(label);
        if (!time24) continue;
        timings.push({
          id: '',
          day: weekday as DayOfWeek,
          time: time24,
          type,
        });
      }
    }
  };
  pushSlots(regular, 'Regular');
  pushSlots(demo, 'Demo');
  return timings;
}

export default function CoachProfileScreen() {
  const { user, updateUser } = useAuth();
  const { showSuccess, showError } = useToast();
  const [editSection, setEditSection] = useState<EditSection>(null);
  const [saving, setSaving] = useState(false);
  const [slotBusy, setSlotBusy] = useState(false);
  const [name, setName] = useState(user?.name?.trim() || '');
  const [specialization, setSpecialization] = useState('');
  const [mobile, setMobile] = useState('');
  const [savedMobile, setSavedMobile] = useState('');
  const [experience, setExperience] = useState('0');
  const [about, setAbout] = useState('');
  const [education, setEducation] = useState('');
  const [languages, setLanguages] = useState<string[]>([]);
  const [languageSheetOpen, setLanguageSheetOpen] = useState(false);
  const [fideId, setFideId] = useState('');
  const [lichess, setLichess] = useState('');
  const [chessCom, setChessCom] = useState('');
  const [teachingTab, setTeachingTab] = useState<TeachingTab>('regular');
  const [day, setDay] = useState<string>(COACH_DAYS[0]);
  const [time, setTime] = useState<string>(DEMO_TIME_OPTIONS[0]);
  const [daySheetOpen, setDaySheetOpen] = useState(false);
  const [timeSheetOpen, setTimeSheetOpen] = useState(false);
  const [regularSlots, setRegularSlots] = useState<SlotMap>(emptySlotMap);
  const [demoSlots, setDemoSlots] = useState<SlotMap>(emptySlotMap);
  const [weeklyTimings, setWeeklyTimings] = useState<CoachTiming[]>([]);
  const [prefs, setPrefs] = useState<Record<PrefKey, boolean>>({
    email: true,
    whatsapp: true,
    inApp: true,
  });
  const [profilePictureUrl, setProfilePictureUrl] = useState<string | null>(null);
  const [localPreviewUri, setLocalPreviewUri] = useState<string | null>(null);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoSheetOpen, setPhotoSheetOpen] = useState(false);
  const [imageLoadFailed, setImageLoadFailed] = useState(false);
  const [photoReady, setPhotoReady] = useState(false);

  const avatarInitials = initialsFromName(name || user?.name || '', 'S');
  const email = user?.email?.trim() || '';
  const experienceYears = Number(experience) || 0;

  const loadProfile = useCallback(async () => {
    if (!user?.id) return;
    try {
      const [profile, timingsResult] = await Promise.all([
        api.coaches.getDetails(user.id),
        api.coaches.getMyTimings().catch(() => ({ timings: [] as CoachTiming[] })),
      ]);

      const nextName = String(profile.name || user.name || '').trim();
      const nextMobile = normalizeMobile(String(profile.mobileNumber || ''));
      setName(nextName);
      setSpecialization(String(profile.specialization || ''));
      setMobile(nextMobile);
      setSavedMobile(nextMobile);
      setExperience(String(profile.experienceYears ?? 0));
      setAbout(String(profile.bio || ''));
      setEducation(String(profile.education || ''));
      setLanguages(Array.isArray(profile.languages) ? profile.languages.map(String) : []);
      setFideId(String(profile.fideId || ''));
      setLichess(String(profile.lichessId || ''));
      setChessCom(String(profile.chessComId || ''));

      const hasKey = hasStoredProfilePictureKey(profile.profilePicture);
      // Only real http(s) URLs — never treat storage keys as image URIs.
      const remoteUrl = resolveRemoteProfilePictureUrl(
        profile.profilePictureSignedUrl,
        profile.profilePicture,
      );
      // Auth user id and coach entity id can differ — check both cache keys.
      const coachEntityId = String(profile.id || '').trim();
      const cached =
        (await readCachedCoachProfilePhoto(user.id)) ||
        (coachEntityId && coachEntityId !== user.id
          ? await readCachedCoachProfilePhoto(coachEntityId)
          : null);

      setImageLoadFailed(false);

      if (!hasKey && !cached) {
        setProfilePictureUrl(null);
        setLocalPreviewUri(null);
        await clearCachedCoachProfilePhoto(user.id);
        if (coachEntityId && coachEntityId !== user.id) {
          await clearCachedCoachProfilePhoto(coachEntityId);
        }
      } else if (cached || remoteUrl) {
        setProfilePictureUrl(remoteUrl);
        setLocalPreviewUri(cached);
      } else {
        // DB key exists (e.g. mock GCS) with nothing displayable yet.
        setProfilePictureUrl(null);
        setLocalPreviewUri(null);
      }

      if (nextName && nextName !== user.name) {
        void updateUser({ name: nextName });
      }

      const timings =
        (timingsResult as { timings?: CoachTiming[] }).timings ??
        profile.weekly_timings ??
        [];
      setWeeklyTimings(timings);
      const maps = timingsToSlotMaps(timings);
      setRegularSlots(maps.regular);
      setDemoSlots(maps.demo);
    } catch {
      if (user.name?.trim()) setName(user.name.trim());
    } finally {
      setPhotoReady(true);
    }
  }, [updateUser, user]);

  useFocusEffect(
    useCallback(() => {
      void loadProfile();
    }, [loadProfile]),
  );

  const buildCoachUpdatePayload = useCallback(
    (profilePicture: string | null) => {
      const timingsForUpdate =
        weeklyTimings.length > 0
          ? weeklyTimings.map(({ id, day: timingDay, time: timingTime, type, label }) => ({
              ...(id ? { id } : {}),
              day: timingDay,
              time: timingTime,
              type,
              ...(label ? { label } : {}),
            }))
          : slotMapsToTimings(regularSlots, demoSlots).map(
              ({ day: timingDay, time: timingTime, type }) => ({
                day: timingDay,
                time: timingTime,
                type,
              }),
            );

      return {
        name: (name || user?.name || 'Coach').trim(),
        email: email || user?.email || '',
        specialization: specialization.trim() || 'General Chess',
        mobileNumber: savedMobile || undefined,
        weekly_timings: timingsForUpdate,
        languages,
        bio: about.trim() || undefined,
        education: education.trim() || undefined,
        experienceYears: Number(experience) || 0,
        profilePicture,
      };
    },
    [
      weeklyTimings,
      regularSlots,
      demoSlots,
      name,
      user?.name,
      user?.email,
      email,
      specialization,
      savedMobile,
      languages,
      about,
      education,
      experience,
    ],
  );

  const uploadProfilePicture = useCallback(
    async (asset: ImagePicker.ImagePickerAsset) => {
      if (!user?.id) return;
      const mime = (asset.mimeType || guessMimeFromUri(asset.uri)).toLowerCase();
      if (!ALLOWED_IMAGE_TYPES.has(mime)) {
        showError('Please choose a JPG, PNG, or WEBP image.');
        return;
      }
      if ((asset.fileSize ?? 0) > MAX_PROFILE_BYTES) {
        showError('Image must be under 5 MB.');
        return;
      }

      setPhotoUploading(true);
      setImageLoadFailed(false);
      const cachedUri = await cacheCoachProfilePhoto(user.id, asset.uri, asset.base64);
      const previewUri = cachedUri || asset.uri;
      setLocalPreviewUri(previewUri);
      setProfilePictureUrl(null);
      setPhotoReady(true);

      try {
        const uploadInfo = await api.coaches.getProfilePictureUploadUrl({
          coachId: user.id,
          contentType: mime,
        });
        const uploadUrl = String(uploadInfo.uploadUrl || uploadInfo.url || '');
        const fileName = String(uploadInfo.fileName || uploadInfo.key || '');
        const isMock = Boolean(uploadInfo.isMock);
        if (!fileName) {
          throw new Error('Upload URL unavailable.');
        }

        if (!isMock) {
          if (!uploadUrl) throw new Error('Upload URL unavailable.');
          // Upload the on-disk cache file (not a data: preview URI).
          const diskPath = coachProfilePhotoCachePath(user.id) || asset.uri;
          await uploadLocalFileToUrl(diskPath, uploadUrl, mime);
        }

        await api.coaches.update(user.id, buildCoachUpdatePayload(fileName));
        showSuccess('Profile picture updated!');
        await loadProfile();
        // If mock/local storage has no signed URL, keep showing the cached preview.
        setLocalPreviewUri((current) => current || previewUri);
      } catch (error) {
        showError(
          error instanceof ApiError
            ? error.message
            : error instanceof Error
              ? error.message
              : 'Failed to upload profile picture.',
        );
        // Keep local cache preview so the user still sees the chosen photo.
      } finally {
        setPhotoUploading(false);
      }
    },
    [user, showError, showSuccess, loadProfile, buildCoachUpdatePayload],
  );

  const removeProfilePicture = useCallback(async () => {
    if (!user?.id || photoUploading) return;
    setPhotoSheetOpen(false);
    setPhotoUploading(true);
    try {
      await api.coaches.update(user.id, buildCoachUpdatePayload(null));
      await clearCachedCoachProfilePhoto(user.id);
      setLocalPreviewUri(null);
      setProfilePictureUrl(null);
      setImageLoadFailed(false);
      showSuccess('Profile picture removed.');
      await loadProfile();
    } catch (error) {
      showError(
        error instanceof ApiError
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Failed to remove profile picture.',
      );
    } finally {
      setPhotoUploading(false);
    }
  }, [user, photoUploading, buildCoachUpdatePayload, showSuccess, showError, loadProfile]);

  const confirmRemoveProfilePicture = useCallback(() => {
    Alert.alert('Remove photo?', 'Your profile will show initials instead.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => void removeProfilePicture(),
      },
    ]);
  }, [removeProfilePicture]);

  const pickFromLibrary = useCallback(async () => {
    setPhotoSheetOpen(false);
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      showError('Photo library permission is required to update your picture.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.85,
      exif: false,
      base64: true,
    });
    if (result.canceled || !result.assets?.[0]) return;
    await uploadProfilePicture(result.assets[0]);
  }, [showError, uploadProfilePicture]);

  const pickFromCamera = useCallback(async () => {
    setPhotoSheetOpen(false);
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      showError('Camera permission is required to take a profile picture.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.85,
      exif: false,
      base64: true,
    });
    if (result.canceled || !result.assets?.[0]) return;
    await uploadProfilePicture(result.assets[0]);
  }, [showError, uploadProfilePicture]);

  const remotePictureUrl = isDisplayableImageUri(profilePictureUrl) ? profilePictureUrl.trim() : null;
  const localPictureUrl = isDisplayableImageUri(localPreviewUri) ? localPreviewUri.trim() : null;
  // Prefer local file (stable) over remote signed URL (can 403 / flicker on mock).
  const displayedPictureUrl =
    localPictureUrl || (!imageLoadFailed && remotePictureUrl) || null;
  const canShowImage = Boolean(displayedPictureUrl);
  // Bottom sheet Remove Photo — enabled once profile hydrate finishes.
  const canRemovePhoto = photoReady && !photoUploading;

  const openPhotoOptions = useCallback(() => {
    if (photoUploading) return;
    if (Platform.OS === 'ios') {
      Alert.alert('Update profile photo', 'Choose an option', [
        { text: 'Take Photo', onPress: () => void pickFromCamera() },
        { text: 'Choose from Library', onPress: () => void pickFromLibrary() },
        {
          text: 'Remove Photo',
          style: 'destructive' as const,
          onPress: confirmRemoveProfilePicture,
        },
        { text: 'Cancel', style: 'cancel' },
      ]);
      return;
    }
    setPhotoSheetOpen(true);
  }, [photoUploading, pickFromCamera, pickFromLibrary, confirmRemoveProfilePicture]);

  const activeSlots = teachingTab === 'regular' ? regularSlots : demoSlots;
  const regularCount = useMemo(
    () => Object.values(regularSlots).reduce((sum, slots) => sum + slots.length, 0),
    [regularSlots]
  );
  const demoCount = useMemo(
    () => Object.values(demoSlots).reduce((sum, slots) => sum + slots.length, 0),
    [demoSlots]
  );

  const cancelEdit = () => {
    setMobile(savedMobile);
    setEditSection(null);
  };

  const assertUniqueMobile = async (digits: string) => {
    if (!digits || digits === savedMobile) return;
    try {
      const result = await api.coaches.list({ page: 1, limit: 200 });
      const coaches = Array.isArray((result as { data?: unknown[] }).data)
        ? ((result as { data: Record<string, unknown>[] }).data)
        : Array.isArray(result)
          ? (result as Record<string, unknown>[])
          : [];
      const taken = coaches.some((coach) => {
        const coachId = String(coach.id || coach.userId || '');
        const coachMobile = normalizeMobile(String(coach.mobileNumber || ''));
        if (!coachMobile || coachMobile !== digits) return false;
        return coachId !== user?.id;
      });
      if (taken) {
        throw new Error('This mobile number is already used by another coach.');
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('already used')) throw err;
      // If list is restricted, continue and let the update API respond.
    }
  };

  const saveProfile = async () => {
    if (!user?.id) return;
    const nextName = name.trim();
    const nextMobile = normalizeMobile(mobile);
    if (!nextName) {
      Alert.alert('Name required', 'Please enter your coach name.');
      return;
    }
    if (nextMobile && !isValidMobile(nextMobile)) {
      Alert.alert('Invalid mobile number', 'Enter a valid mobile number with 10 to 15 digits.');
      return;
    }
    if (!email) {
      Alert.alert('Email missing', 'Your account email is required and cannot be changed.');
      return;
    }

    setSaving(true);
    try {
      await assertUniqueMobile(nextMobile);

      const timingsForUpdate =
        weeklyTimings.length > 0
          ? weeklyTimings.map(({ id, day: timingDay, time: timingTime, type, label }) => ({
              ...(id ? { id } : {}),
              day: timingDay,
              time: timingTime,
              type,
              ...(label ? { label } : {}),
            }))
          : slotMapsToTimings(regularSlots, demoSlots).map(({ day: timingDay, time: timingTime, type }) => ({
              day: timingDay,
              time: timingTime,
              type,
            }));

      // Bio endpoint cannot persist mobile — use full coach update.
      await api.coaches.update(user.id, {
        name: nextName,
        email,
        specialization: specialization.trim() || 'General Chess',
        mobileNumber: nextMobile || undefined,
        weekly_timings: timingsForUpdate,
        languages,
        bio: about.trim() || undefined,
        education: education.trim() || undefined,
        experienceYears: Number(experience) || 0,
      });

      await api.coaches.updateMyBio({
        name: nextName,
        specialization: specialization.trim() || undefined,
        bio: about.trim() || undefined,
        education: education.trim() || undefined,
        languages,
        experienceYears: Number(experience) || 0,
        fideId: fideId.trim() || undefined,
        lichessId: lichess.trim() || undefined,
        chessComId: chessCom.trim() || undefined,
      });

      setMobile(nextMobile);
      setSavedMobile(nextMobile);
      await updateUser({ name: nextName });
      setEditSection(null);
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Could not update profile.';
      const lower = message.toLowerCase();
      if (lower.includes('email') && lower.includes('already')) {
        Alert.alert('Email already used', 'This email is already registered to another account.');
      } else if (lower.includes('mobile') && lower.includes('already')) {
        Alert.alert('Mobile already used', 'This mobile number is already registered to another account.');
      } else {
        Alert.alert('Update failed', message);
      }
    } finally {
      setSaving(false);
    }
  };

  const syncSlotMaps = (timings: CoachTiming[]) => {
    const maps = timingsToSlotMaps(timings);
    setRegularSlots(maps.regular);
    setDemoSlots(maps.demo);
  };

  const addSlot = async () => {
    if (slotBusy) return;
    const type: TimingType = teachingTab === 'regular' ? 'Regular' : 'Demo';
    const existing = (teachingTab === 'regular' ? regularSlots : demoSlots)[day] ?? [];
    if (existing.includes(time)) {
      Alert.alert('Already added', `${time} is already on ${day}.`);
      return;
    }
    const time24 = parseTimeTo24h(time);
    if (!time24) {
      Alert.alert('Invalid time', 'Please pick a valid slot time.');
      return;
    }

    setSlotBusy(true);
    try {
      const result = await api.coaches.addMyTiming({
        day: day as DayOfWeek,
        time: time24,
        type,
      });
      const timing = (result.timing || result) as CoachTiming;
      const next = [
        ...weeklyTimings,
        {
          id: String(timing.id || ''),
          day: (timing.day || day) as DayOfWeek,
          time: timing.time || time24,
          type: (timing.type || type) as TimingType,
          label: timing.label,
        },
      ];
      setWeeklyTimings(next);
      syncSlotMaps(next);
      showSuccess(`${time} saved on ${day}.`);
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'Could not save this slot.';
      showError(message);
      Alert.alert('Save failed', message);
    } finally {
      setSlotBusy(false);
    }
  };

  const removeSlot = async (weekday: string, slot: string) => {
    if (slotBusy) return;
    const type: TimingType = teachingTab === 'regular' ? 'Regular' : 'Demo';
    const time24 = parseTimeTo24h(slot);
    const match = weeklyTimings.find((timing) => {
      const sameDay = timing.day === weekday;
      const sameType = timing.type === type;
      const sameTime =
        timing.time === time24 || formatTime12h(timing.time) === slot || timing.label === slot;
      return sameDay && sameType && sameTime;
    });

    if (!match?.id) {
      Alert.alert(
        'Cannot delete',
        'This slot is not linked to a saved timing yet. Reload the profile and try again.'
      );
      return;
    }

    setSlotBusy(true);
    try {
      await api.coaches.deleteMyTiming(match.id);
      const next = weeklyTimings.filter((timing) => timing.id !== match.id);
      setWeeklyTimings(next);
      syncSlotMaps(next);
      showSuccess(`${slot} removed from ${weekday}.`);
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'Could not delete this slot.';
      showError(message);
      Alert.alert('Delete failed', message);
    } finally {
      setSlotBusy(false);
    }
  };

  const finishTeachingEdit = () => {
    setEditSection(null);
    showSuccess('Teaching slots are saved.');
  };

  return (
    <CoachPage title="My Profile" subtitle="Manage your profile and teaching settings.">
      {/* Profile */}
      <CoachCard style={styles.card}>
        <SectionHeader
          title="Profile"
          editing={editSection === 'profile'}
          onEdit={() => setEditSection('profile')}
          onCancel={cancelEdit}
        />
        {editSection === 'profile' ? (
          <View style={styles.form}>
            <Field label="Coach Name" value={name} onChangeText={setName} />
            <Field label="Specialization" value={specialization} onChangeText={setSpecialization} />
            <Field
              label="Mobile Number"
              value={mobile}
              onChangeText={(value) => setMobile(normalizeMobile(value).slice(0, 15))}
              keyboardType="phone-pad"
            />
            <Text style={styles.helperText}>Use a unique number (10–15 digits). Already-registered numbers are blocked.</Text>
            <Field
              label="Years of Experience"
              value={experience}
              onChangeText={setExperience}
              keyboardType="number-pad"
            />
            <PrimaryButton
              label={saving ? 'Updating…' : 'Update Coach'}
              onPress={() => void saveProfile()}
              disabled={saving}
            />
          </View>
        ) : (
          <View style={styles.profileView}>
            <Pressable
              onPress={openPhotoOptions}
              disabled={photoUploading}
              style={styles.avatarWrap}
              accessibilityRole="button"
              accessibilityLabel="Change profile photo">
              <View style={styles.avatar}>
                {canShowImage && displayedPictureUrl ? (
                  <Image
                    source={{ uri: displayedPictureUrl }}
                    style={styles.avatarImage}
                    contentFit="cover"
                    transition={0}
                    cachePolicy="none"
                    onError={() => {
                      // If local was showing and failed, drop it; otherwise fall back local ← remote.
                      if (localPictureUrl && displayedPictureUrl === localPictureUrl) {
                        setLocalPreviewUri(null);
                        if (remotePictureUrl) {
                          setImageLoadFailed(false);
                        } else {
                          setImageLoadFailed(true);
                        }
                        return;
                      }
                      // Remote failed — keep/use local cache.
                      setImageLoadFailed(true);
                      void (async () => {
                        if (!user?.id) return;
                        const cached = await readCachedCoachProfilePhoto(user.id);
                        if (cached) setLocalPreviewUri(cached);
                      })();
                    }}
                  />
                ) : (
                  <Text style={styles.avatarText}>{avatarInitials}</Text>
                )}
                {photoUploading ? (
                  <View style={styles.avatarOverlay}>
                    <ActivityIndicator color={Brand.white} />
                  </View>
                ) : null}
              </View>
              <View style={styles.cameraBadge} pointerEvents="none">
                <SymbolView
                  name={{ ios: 'camera.fill', android: 'photo_camera', web: 'photo_camera' }}
                  size={14}
                  tintColor={Brand.white}
                />
              </View>
            </Pressable>
            <View style={styles.profileCopy}>
              <Text style={styles.coachName}>{name || 'Coach'}</Text>
              <Text style={styles.spec}>{specialization || 'General Chess'}</Text>
              {experienceYears > 0 ? (
                <View style={styles.expBadge}>
                  <Text style={styles.expBadgeText}>
                    {experienceYears} year{experienceYears === 1 ? '' : 's'} experience
                  </Text>
                </View>
              ) : (
                <Text style={styles.expPlain}>No experience listed</Text>
              )}
              <Text style={styles.photoHint}>Tap photo to update</Text>
            </View>
          </View>
        )}
      </CoachCard>

      {/* Personal Info */}
      <CoachCard style={styles.card}>
        <SectionHeader
          title="Personal Info"
          editing={editSection === 'personal'}
          onEdit={() => setEditSection('personal')}
          onCancel={cancelEdit}
        />
        {editSection === 'personal' ? (
          <View style={styles.form}>
            <Field
              label="Mobile Number"
              value={mobile}
              onChangeText={(value) => setMobile(normalizeMobile(value).slice(0, 15))}
              keyboardType="phone-pad"
            />
            <Text style={styles.helperText}>This number can only be used by one account.</Text>
            <View style={styles.readOnlyBlock}>
              <Text style={styles.fieldLabel}>Email</Text>
              <Text style={styles.readOnlyValue}>{email || '—'}</Text>
              <Text style={styles.helperText}>Email is unique and cannot be changed here.</Text>
            </View>
            <Field label="Bio / About Me" value={about} onChangeText={setAbout} multiline />
            <Field label="Education / Certifications" value={education} onChangeText={setEducation} />
            <Text style={styles.fieldLabel}>Languages</Text>
            <Pressable
              onPress={() => setLanguageSheetOpen(true)}
              style={styles.languageBox}
              accessibilityRole="button">
              <View style={styles.langTags}>
                {languages.map((lang) => (
                  <Pressable
                    key={lang}
                    onPress={() => setLanguages((current) => current.filter((item) => item !== lang))}
                    style={styles.langTag}>
                    <Text style={styles.langTagText}>{lang} ×</Text>
                  </Pressable>
                ))}
              </View>
            </Pressable>
            <PrimaryButton
              label={saving ? 'Updating…' : 'Update Coach'}
              onPress={() => void saveProfile()}
              disabled={saving}
            />
          </View>
        ) : (
          <View style={styles.infoList}>
            <View style={styles.infoGrid}>
              <View style={styles.infoGridItem}>
                <Info label="Mobile Number" value={savedMobile || 'Not set'} />
              </View>
              <View style={styles.infoGridItem}>
                <Info label="Email" value={email || DEMO_COACH_USER.email} />
              </View>
            </View>
            <View style={styles.meetBox}>
              <View style={styles.meetTitleRow}>
                <SymbolView
                  name={{ ios: 'video.fill', android: 'videocam', web: 'videocam' }}
                  size={16}
                  tintColor={Brand.navy}
                />
                <Text style={styles.meetTitle}>Google Meet</Text>
              </View>
              <Text style={styles.meetBody}>
                Unique Meet links are created automatically for each class.
              </Text>
              <Text style={styles.meetNote}>
                No fallback link configured — contact admin to set up your meeting link.
              </Text>
            </View>
          </View>
        )}
      </CoachCard>

      {/* Teaching */}
      <CoachCard style={styles.card}>
        <SectionHeader
          title="Teaching"
          editing={editSection === 'teaching'}
          onEdit={() => setEditSection('teaching')}
          onCancel={cancelEdit}
        />
        {editSection === 'teaching' ? (
          <View style={styles.form}>
            <View style={styles.slotCounts}>
              <Text style={styles.slotCount}>✓ Regular: {regularCount} slots</Text>
              <Text style={styles.slotCount}>✓ Demo: {demoCount} slots</Text>
            </View>
            <View style={styles.tabs}>
              <Pressable
                onPress={() => setTeachingTab('regular')}
                style={[styles.tab, teachingTab === 'regular' ? styles.tabActive : null]}>
                <Text style={[styles.tabText, teachingTab === 'regular' ? styles.tabTextActive : null]}>
                  Regular ({regularCount})
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setTeachingTab('demo')}
                style={[styles.tab, teachingTab === 'demo' ? styles.tabActive : null]}>
                <Text style={[styles.tabText, teachingTab === 'demo' ? styles.tabTextActive : null]}>
                  Demo ({demoCount})
                </Text>
              </Pressable>
            </View>
            <Text style={styles.helper}>
              {teachingTab === 'regular'
                ? 'Recurring weekly slots for enrolled students. Slots must be ≥10 minutes apart on the same day.'
                : 'Trial session slots that prospective students can book. Slots must be ≥10 minutes apart on the same day.'}
            </Text>
            <Pressable style={styles.select} onPress={() => setDaySheetOpen(true)}>
              <Text style={styles.selectLabel}>DAY</Text>
              <Text style={styles.selectValue}>{day}</Text>
            </Pressable>
            <Pressable style={styles.select} onPress={() => setTimeSheetOpen(true)}>
              <Text style={styles.selectLabel}>TIME</Text>
              <Text style={styles.selectValue}>{time}</Text>
            </Pressable>
            <Text style={styles.helperText}>
              Tap + Add to save the slot immediately. Trash deletes it from your account.
            </Text>
            <PrimaryButton
              label={slotBusy ? 'Saving…' : '+ Add'}
              onPress={() => void addSlot()}
              disabled={slotBusy}
            />
            {COACH_DAYS.map((weekday) => {
              const ordered = sortTimeLabels12h(activeSlots[weekday] ?? []);
              if (!ordered.length) return null;
              return (
                <View key={weekday} style={styles.dayBlock}>
                  <Text style={styles.dayLabel}>{weekday.toUpperCase()}</Text>
                  <View style={styles.slotWrap}>
                    {ordered.map((slot) => (
                      <View key={`${weekday}-${slot}`} style={styles.slotCell}>
                        <Pressable
                          onPress={() => void removeSlot(weekday, slot)}
                          disabled={slotBusy}
                          style={({ pressed }) => [
                            styles.slotChip,
                            pressed ? styles.slotChipPressed : null,
                          ]}
                          accessibilityRole="button"
                          accessibilityLabel={`Delete ${slot} on ${weekday}`}>
                          <Text style={styles.slotText} numberOfLines={1}>
                            {slot}
                          </Text>
                          <Text style={styles.slotDelete}>🗑</Text>
                        </Pressable>
                      </View>
                    ))}
                  </View>
                </View>
              );
            })}
            <PrimaryButton
              label="Done"
              tone="navy"
              onPress={finishTeachingEdit}
              disabled={slotBusy}
            />
          </View>
        ) : (
          <View style={styles.teachingPreview}>
            <View style={styles.teachingTile}>
              <SymbolView
                name={{ ios: 'clock.fill', android: 'schedule', web: 'schedule' }}
                size={18}
                tintColor={Brand.navy}
              />
              <View style={styles.teachingTileCopy}>
                <Text style={styles.previewTitle}>Regular Schedule</Text>
                <Text style={styles.previewBody}>
                  {regularCount > 0 ? `${regularCount} slots set` : 'No slots set'}
                </Text>
              </View>
            </View>
            <View style={styles.teachingTile}>
              <SymbolView
                name={{ ios: 'desktopcomputer', android: 'computer', web: 'computer' }}
                size={18}
                tintColor={Brand.navy}
              />
              <View style={styles.teachingTileCopy}>
                <Text style={styles.previewTitle}>Demo Slots</Text>
                <Text style={styles.previewBody}>
                  {demoCount > 0 ? `${demoCount} slots set` : 'No slots set'}
                </Text>
              </View>
            </View>
          </View>
        )}
      </CoachCard>

      {/* Credentials */}
      <CoachCard style={styles.card}>
        <SectionHeader
          title="Credentials"
          subtitle="Chess platform IDs and resume"
          editing={editSection === 'credentials'}
          onEdit={() => setEditSection('credentials')}
          onCancel={cancelEdit}
        />
        {editSection === 'credentials' ? (
          <View style={styles.form}>
            <Text style={styles.previewTitle}>Chess Platforms</Text>
            <Field label="FIDE ID" value={fideId} onChangeText={setFideId} placeholder="Enter FIDE ID (min 5 chars)" />
            <Field label="Lichess Username" value={lichess} onChangeText={setLichess} placeholder="Enter Lichess username" />
            <Field
              label="Chess.com Username"
              value={chessCom}
              onChangeText={setChessCom}
              placeholder="Enter Chess.com username"
            />
            <Text style={styles.previewTitle}>Resume / CV</Text>
            <View style={styles.uploadBox}>
              <Text style={styles.uploadText}>Upload PDF, DOC, or DOCX (max 5 MB)</Text>
            </View>
            <PrimaryButton
              label={saving ? 'Saving…' : 'Save Credentials'}
              onPress={() => void saveProfile()}
              disabled={saving}
            />
          </View>
        ) : (
          <View style={styles.credGrid}>
            <View style={styles.credTile}>
              <Info label="FIDE ID" value={fideId || 'Not set'} muted={!fideId} />
            </View>
            <View style={styles.credTile}>
              <Info label="LICHESS" value={lichess || 'Not set'} muted={!lichess} />
            </View>
            <View style={styles.credTile}>
              <Info label="CHESS.COM" value={chessCom || 'Not set'} muted={!chessCom} />
            </View>
            <View style={[styles.credTile, styles.credResume]}>
              <Info label="RESUME" value="Not uploaded" muted />
            </View>
          </View>
        )}
      </CoachCard>

      {/* Notifications */}
      <CoachCard style={styles.card}>
        <Text style={styles.sectionTitle}>Notification Preferences</Text>
        <PrefRow
          title="Email"
          description="Receive updates on your email address."
          enabled={prefs.email}
          onToggle={() => setPrefs((c) => ({ ...c, email: !c.email }))}
        />
        <PrefRow
          title="WhatsApp"
          description="Receive updates on your verified WhatsApp number."
          enabled={prefs.whatsapp}
          onToggle={() => setPrefs((c) => ({ ...c, whatsapp: !c.whatsapp }))}
        />
        <PrefRow
          title="In-app"
          description="Show updates in the notification bell."
          enabled={prefs.inApp}
          onToggle={() => setPrefs((c) => ({ ...c, inApp: !c.inApp }))}
        />
      </CoachCard>

      <OptionSheet
        visible={languageSheetOpen}
        title="Languages"
        options={[...LANGUAGE_OPTIONS]}
        selected=""
        onSelect={(value) => {
          setLanguages((current) => (current.includes(value) ? current : [...current, value]));
        }}
        onClose={() => setLanguageSheetOpen(false)}
      />
      <OptionSheet
        visible={daySheetOpen}
        title="Day"
        options={[...COACH_DAYS]}
        selected={day}
        onSelect={setDay}
        onClose={() => setDaySheetOpen(false)}
      />
      <OptionSheet
        visible={timeSheetOpen}
        title="Time"
        options={[...DEMO_TIME_OPTIONS]}
        selected={time}
        onSelect={setTime}
        onClose={() => setTimeSheetOpen(false)}
        searchable
        searchPlaceholder="Search time (e.g. PM)"
      />

      <Modal
        visible={photoSheetOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setPhotoSheetOpen(false)}>
        <Pressable style={styles.photoSheetBackdrop} onPress={() => setPhotoSheetOpen(false)}>
          <SafeAreaView edges={['bottom']} style={styles.photoSheetSafe}>
            <Pressable style={styles.photoSheet} onPress={(e) => e.stopPropagation()}>
              <View style={styles.photoSheetHandle} />
              <Text style={styles.photoSheetTitle}>Update profile photo</Text>
              <Text style={styles.photoSheetSubtitle}>
                Take a new photo, choose one from your gallery, or remove the current photo.
              </Text>
              <Pressable
                onPress={() => void pickFromCamera()}
                style={styles.photoSheetAction}
                accessibilityRole="button">
                <View style={styles.photoSheetIcon}>
                  <SymbolView
                    name={{ ios: 'camera.fill', android: 'photo_camera', web: 'photo_camera' }}
                    size={18}
                    tintColor={Brand.navy}
                  />
                </View>
                <Text style={styles.photoSheetActionText}>Take Photo</Text>
              </Pressable>
              <Pressable
                onPress={() => void pickFromLibrary()}
                style={styles.photoSheetAction}
                accessibilityRole="button">
                <View style={styles.photoSheetIcon}>
                  <SymbolView
                    name={{ ios: 'photo.on.rectangle', android: 'photo_library', web: 'photo_library' }}
                    size={18}
                    tintColor={Brand.navy}
                  />
                </View>
                <Text style={styles.photoSheetActionText}>Choose from Library</Text>
              </Pressable>
              <Pressable
                onPress={confirmRemoveProfilePicture}
                disabled={!canRemovePhoto}
                style={[styles.photoSheetAction, styles.photoSheetDanger]}
                accessibilityRole="button"
                accessibilityState={{ disabled: !canRemovePhoto }}>
                <View style={[styles.photoSheetIcon, styles.photoSheetDangerIcon]}>
                  <SymbolView
                    name={{ ios: 'trash.fill', android: 'delete', web: 'delete' }}
                    size={18}
                    tintColor={Brand.error}
                  />
                </View>
                <Text style={styles.photoSheetDangerText}>Remove Photo</Text>
              </Pressable>
              <Pressable
                onPress={() => setPhotoSheetOpen(false)}
                style={styles.photoSheetCancel}
                accessibilityRole="button">
                <Text style={styles.photoSheetCancelText}>Cancel</Text>
              </Pressable>
            </Pressable>
          </SafeAreaView>
        </Pressable>
      </Modal>
    </CoachPage>
  );
}

function SectionHeader({
  title,
  subtitle,
  editing,
  onEdit,
  onCancel,
}: {
  title: string;
  subtitle?: string;
  editing: boolean;
  onEdit: () => void;
  onCancel: () => void;
}) {
  return (
    <View style={styles.sectionHeader}>
      <View style={styles.sectionCopy}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {subtitle ? <Text style={styles.sectionSubtitle}>{subtitle}</Text> : null}
      </View>
      <Pressable
        onPress={editing ? onCancel : onEdit}
        style={styles.editButton}
        accessibilityRole="button"
        accessibilityLabel={editing ? 'Cancel' : `Edit ${title}`}>
        {!editing ? (
          <SymbolView
            name={{ ios: 'pencil', android: 'edit', web: 'edit' }}
            size={13}
            tintColor={Brand.gold}
          />
        ) : null}
        <Text style={styles.editText}>{editing ? 'Cancel' : 'Edit'}</Text>
      </Pressable>
    </View>
  );
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  multiline,
  keyboardType,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  multiline?: boolean;
  keyboardType?: 'default' | 'phone-pad' | 'number-pad';
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={Brand.muted}
        multiline={multiline}
        keyboardType={keyboardType}
        style={[styles.input, multiline ? styles.textarea : null]}
      />
    </View>
  );
}

function Info({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <View style={styles.info}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={[styles.infoValue, muted ? styles.infoMuted : null]}>{value}</Text>
    </View>
  );
}

function PrefRow({
  title,
  description,
  enabled,
  onToggle,
}: {
  title: string;
  description: string;
  enabled: boolean;
  onToggle: () => void;
}) {
  return (
    <View style={styles.prefRow}>
      <View style={styles.prefCopy}>
        <Text style={styles.prefTitle}>{title}</Text>
        <Text style={styles.prefDescription}>{description}</Text>
      </View>
      <Pressable
        onPress={onToggle}
        style={[styles.toggle, enabled ? styles.toggleOn : styles.toggleOff]}
        accessibilityRole="switch"
        accessibilityState={{ checked: enabled }}>
        <View style={styles.knob} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 12,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  sectionCopy: {
    flex: 1,
    gap: 2,
  },
  sectionTitle: {
    color: Brand.navy,
    fontSize: 16,
    fontWeight: '800',
  },
  sectionSubtitle: {
    color: Brand.subtitle,
    fontSize: 12,
  },
  editButton: {
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: Brand.gold,
    paddingHorizontal: 12,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Brand.white,
  },
  editText: {
    color: Brand.gold,
    fontSize: 12,
    fontWeight: '700',
  },
  profileView: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  avatarWrap: {
    position: 'relative',
  },
  avatar: {
    width: 96,
    height: 96,
    borderRadius: 22,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Brand.border,
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  avatarOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Brand.gold,
    borderWidth: 3,
    borderColor: Brand.white,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  avatarText: {
    color: Brand.gold,
    fontSize: 34,
    fontWeight: '800',
  },
  profileCopy: {
    flex: 1,
    gap: 4,
    minWidth: 0,
  },
  coachName: {
    color: Brand.navy,
    fontSize: 20,
    fontWeight: '800',
  },
  spec: {
    color: Brand.subtitle,
    fontSize: 14,
  },
  expPlain: {
    color: Brand.subtitle,
    fontSize: 13,
    fontWeight: '600',
    marginTop: 2,
  },
  expBadge: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    backgroundColor: '#DBEAFE',
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginTop: 2,
  },
  expBadgeText: {
    color: '#1D4ED8',
    fontSize: 12,
    fontWeight: '700',
  },
  photoHint: {
    color: Brand.muted,
    fontSize: 12,
    marginTop: 2,
  },
  photoSheetBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
  },
  photoSheetSafe: {
    width: '100%',
  },
  photoSheet: {
    backgroundColor: Brand.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 16,
    gap: 10,
  },
  photoSheetHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 999,
    backgroundColor: Brand.border,
    marginBottom: 4,
  },
  photoSheetTitle: {
    color: Brand.navy,
    fontSize: 17,
    fontWeight: '800',
  },
  photoSheetSubtitle: {
    color: Brand.subtitle,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 4,
  },
  photoSheetAction: {
    minHeight: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.page,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  photoSheetIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoSheetActionText: {
    color: Brand.navy,
    fontSize: 15,
    fontWeight: '700',
  },
  photoSheetDanger: {
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
  },
  photoSheetDangerIcon: {
    backgroundColor: '#FEE2E2',
  },
  photoSheetDangerText: {
    color: Brand.error,
    fontSize: 15,
    fontWeight: '700',
  },
  photoSheetCancel: {
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Brand.gold,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  photoSheetCancelText: {
    color: Brand.gold,
    fontWeight: '800',
    fontSize: 14,
  },
  infoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  infoGridItem: {
    flexGrow: 1,
    flexBasis: '45%',
  },
  meetBox: {
    marginTop: 4,
    gap: 6,
    backgroundColor: Brand.inputBackground,
    borderRadius: 12,
    padding: 12,
  },
  meetTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  meetTitle: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '700',
  },
  meetBody: {
    color: Brand.subtitle,
    fontSize: 12,
    lineHeight: 17,
  },
  teachingPreview: {
    gap: 10,
  },
  teachingTile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Brand.inputBackground,
    borderRadius: 12,
    padding: 14,
  },
  teachingTileCopy: {
    flex: 1,
    gap: 2,
  },
  form: {
    gap: 10,
  },
  field: {
    gap: 6,
  },
  fieldLabel: {
    color: Brand.navy,
    fontSize: 13,
    fontWeight: '700',
  },
  helperText: {
    color: Brand.muted,
    fontSize: 12,
    lineHeight: 16,
    marginTop: -4,
  },
  readOnlyBlock: {
    gap: 4,
  },
  readOnlyValue: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 12,
    paddingVertical: 12,
    color: Brand.subtitle,
    fontSize: 14,
    fontWeight: '600',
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
  textarea: {
    minHeight: 88,
    paddingTop: 12,
    textAlignVertical: 'top',
  },
  infoList: {
    gap: 10,
  },
  info: {
    gap: 2,
  },
  infoLabel: {
    color: Brand.muted,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  infoValue: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '600',
  },
  infoMuted: {
    color: Brand.subtitle,
    fontStyle: 'italic',
    fontWeight: '500',
  },
  langTags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  langTag: {
    borderRadius: 999,
    backgroundColor: Brand.navy,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  langTagText: {
    color: Brand.white,
    fontSize: 12,
    fontWeight: '700',
  },
  langChip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#93C5FD',
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  langChipText: {
    color: Brand.navy,
    fontSize: 12,
    fontWeight: '600',
  },
  languageBox: {
    minHeight: 48,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: Brand.gold,
    paddingHorizontal: 10,
    paddingVertical: 8,
    justifyContent: 'center',
  },
  meetNote: {
    color: Brand.subtitle,
    fontSize: 12,
    lineHeight: 17,
  },
  slotCounts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  slotCount: {
    color: '#16A34A',
    fontSize: 13,
    fontWeight: '700',
  },
  tabs: {
    flexDirection: 'row',
    gap: 8,
  },
  tab: {
    flex: 1,
    minHeight: 40,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Brand.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabActive: {
    borderColor: Brand.gold,
    backgroundColor: '#FFF8E7',
  },
  tabText: {
    color: Brand.subtitle,
    fontSize: 12,
    fontWeight: '600',
  },
  tabTextActive: {
    color: Brand.navy,
    fontWeight: '800',
  },
  helper: {
    color: Brand.subtitle,
    fontSize: 12,
    lineHeight: 17,
  },
  select: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Brand.border,
    backgroundColor: Brand.inputBackground,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 2,
  },
  selectLabel: {
    color: Brand.muted,
    fontSize: 10,
    fontWeight: '800',
  },
  selectValue: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '600',
  },
  dayBlock: {
    gap: 10,
    marginTop: 4,
  },
  dayLabel: {
    color: Brand.gold,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  slotWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -4,
  },
  slotCell: {
    width: '33.333%',
    paddingHorizontal: 4,
    marginBottom: 8,
  },
  slotChip: {
    minHeight: 42,
    borderRadius: 10,
    backgroundColor: Brand.white,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  slotChipPressed: {
    opacity: 0.75,
    backgroundColor: Brand.inputBackground,
  },
  slotText: {
    flex: 1,
    color: Brand.navy,
    fontSize: 11,
    fontWeight: '700',
  },
  slotDelete: {
    fontSize: 12,
    lineHeight: 14,
  },
  previewTitle: {
    color: Brand.navy,
    fontSize: 13,
    fontWeight: '800',
  },
  previewBody: {
    color: Brand.subtitle,
    fontSize: 13,
    lineHeight: 19,
  },
  credGrid: {
    gap: 10,
  },
  credTile: {
    backgroundColor: Brand.inputBackground,
    borderRadius: 12,
    padding: 12,
  },
  credResume: {
    marginTop: 2,
  },
  uploadBox: {
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: Brand.border,
    padding: 20,
    alignItems: 'center',
  },
  uploadText: {
    color: Brand.subtitle,
    fontSize: 13,
    textAlign: 'center',
  },
  prefRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  prefCopy: {
    flex: 1,
    gap: 2,
  },
  prefTitle: {
    color: Brand.navy,
    fontSize: 14,
    fontWeight: '700',
  },
  prefDescription: {
    color: Brand.subtitle,
    fontSize: 12,
  },
  toggle: {
    width: 48,
    height: 28,
    borderRadius: 14,
    padding: 3,
    justifyContent: 'center',
  },
  toggleOn: {
    backgroundColor: Brand.gold,
    alignItems: 'flex-end',
  },
  toggleOff: {
    backgroundColor: Brand.border,
    alignItems: 'flex-start',
  },
  knob: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: Brand.white,
  },
});
