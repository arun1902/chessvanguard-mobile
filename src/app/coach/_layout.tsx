import { Stack } from 'expo-router';

import { RequireAuth } from '@/features/auth/require-auth';
import { useNotificationWatcher } from '@/hooks/use-notification-watcher';

function CoachNotificationWatcher() {
  useNotificationWatcher(true, 15_000);
  return null;
}

export default function CoachLayout() {
  return (
    <RequireAuth allowedRoles={['Coach']}>
      <CoachNotificationWatcher />
      <Stack screenOptions={{ headerShown: false, animation: 'slide_from_right' }}>
        <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
        <Stack.Screen name="students/index" />
        <Stack.Screen name="students/[studentId]" />
        <Stack.Screen name="assign-puzzle" />
        <Stack.Screen name="puzzles" />
        <Stack.Screen name="puzzle/[puzzleId]" />
        <Stack.Screen name="add-theme-puzzles/[themeId]" />
        <Stack.Screen name="classes" />
        <Stack.Screen name="tournament" />
        <Stack.Screen name="profile" />
        <Stack.Screen name="support" />
        <Stack.Screen name="notifications" />
      </Stack>
    </RequireAuth>
  );
}
