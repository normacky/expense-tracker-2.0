/**
 * THE ROOT OF THE APP
 *
 * This file runs first. It does three jobs before any screen shows:
 * 1. loads the typeface,
 * 2. opens the database (inside StoreProvider),
 * 3. keeps the splash screen up until both are ready, so there is no flash
 *    of an empty screen.
 *
 * Every file in this `app` folder is a screen. The folder layout IS the
 * app's navigation. That is how Expo Router works.
 */

import {
  InstrumentSans_400Regular,
  InstrumentSans_500Medium,
  InstrumentSans_600SemiBold,
  InstrumentSans_700Bold,
  useFonts,
} from '@expo-google-fonts/instrument-sans';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { StoreProvider, useStore } from '@/store/store';
import { colors } from '@/theme/colors';

// Keep the splash screen showing until we say otherwise.
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    InstrumentSans_400Regular,
    InstrumentSans_500Medium,
    InstrumentSans_600SemiBold,
    InstrumentSans_700Bold,
  });

  return (
    <StoreProvider>
      {/* If the typeface fails to load, carry on with the phone's own font. */}
      <StartupGate fontsReady={fontsLoaded || fontError != null}>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="add" options={{ animation: 'slide_from_bottom' }} />
          <Stack.Screen name="assign/[bucketId]" options={{ animation: 'slide_from_bottom' }} />
          <Stack.Screen name="bucket/[id]" />
          <Stack.Screen name="account/[id]" />
          <Stack.Screen name="alert" options={{ animation: 'slide_from_bottom' }} />
          <Stack.Screen name="receipt" options={{ animation: 'slide_from_bottom' }} />
          <Stack.Screen name="statement" />
          <Stack.Screen name="worth" />
          <Stack.Screen name="value/[accountId]" />
        </Stack>
      </StartupGate>
      <StatusBar style="dark" />
    </StoreProvider>
  );
}

/** Shows nothing until the typeface and the data are ready, then hides the splash screen. */
function StartupGate({ fontsReady, children }: { fontsReady: boolean; children: ReactNode }) {
  const { status, errorMessage } = useStore();
  const ready = fontsReady && status !== 'loading';

  useEffect(() => {
    if (ready) SplashScreen.hide();
  }, [ready]);

  if (!ready) return null;

  if (status === 'error') {
    return (
      <View style={styles.error}>
        <Text style={styles.errorTitle}>The app could not open its data</Text>
        <Text style={styles.errorText}>
          Nothing has been deleted. Close the app fully and open it again. If this keeps happening,
          pass on this message:
        </Text>
        <Text style={styles.errorDetail}>{errorMessage}</Text>
      </View>
    );
  }

  return children;
}

const styles = StyleSheet.create({
  error: { flex: 1, justifyContent: 'center', padding: 32, gap: 12, backgroundColor: colors.bg },
  errorTitle: { fontSize: 20, fontWeight: '700', color: colors.ink },
  errorText: { fontSize: 15, lineHeight: 21, color: colors.ink },
  errorDetail: { fontSize: 13, color: colors.muted },
});
