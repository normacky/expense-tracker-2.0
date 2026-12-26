/**
 * THE TAB BAR
 *
 * The bar at the bottom of the app: Plan, Activity, a round "+" button,
 * Accounts and More. The "+" is not a real tab. Tapping it opens the Add
 * screen on top of whichever tab you are on.
 */

import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors } from '@/theme/colors';
import { font } from '@/theme/type';

type IconName = keyof typeof Ionicons.glyphMap;

/** Builds the small picture for one tab. */
const icon = (name: IconName) =>
  function TabIcon({ focused, size }: { focused: boolean; size: number }) {
    return <Ionicons name={name} size={size} color={focused ? colors.green : colors.muted} />;
  };

export default function TabsLayout() {
  // The space the phone keeps for its home bar or gesture area, under the tab bar.
  const insets = useSafeAreaInsets();

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.green,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: { fontFamily: font.medium, fontSize: 11, lineHeight: 14 },
        tabBarStyle: {
          backgroundColor: colors.card,
          borderTopColor: colors.line,
          height: 62 + insets.bottom,
          paddingTop: 6,
        },
        sceneStyle: { backgroundColor: colors.bg },
      }}>
      <Tabs.Screen name="index" options={{ title: 'Plan', tabBarIcon: icon('pie-chart-outline') }} />
      <Tabs.Screen name="activity" options={{ title: 'Activity', tabBarIcon: icon('receipt-outline') }} />
      <Tabs.Screen name="new" options={{ title: 'Add', tabBarButton: () => <AddButton /> }} />
      <Tabs.Screen name="accounts" options={{ title: 'Accounts', tabBarIcon: icon('wallet-outline') }} />
      <Tabs.Screen name="more" options={{ title: 'More', tabBarIcon: icon('ellipsis-horizontal') }} />
    </Tabs>
  );
}

/** The green "+" in the middle of the bar. */
function AddButton() {
  return (
    <View style={styles.addSlot}>
      <Pressable
        onPress={() => router.push('/add')}
        accessibilityRole="button"
        accessibilityLabel="Add an entry"
        style={({ pressed }) => [styles.addButton, pressed && { opacity: 0.7 }]}>
        <Ionicons name="add" size={30} color={colors.onGreen} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  addSlot: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  addButton: {
    width: 48, height: 48, borderRadius: 24, backgroundColor: colors.green,
    alignItems: 'center', justifyContent: 'center',
  },
});
