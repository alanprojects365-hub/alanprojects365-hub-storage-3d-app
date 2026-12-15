import {
  Tabs,
  TabList,
  TabTrigger,
  TabSlot,
  type TabTriggerSlotProps,
  type TabListProps,
} from 'expo-router/ui';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';

import { Spacing } from '@/constants/theme';

export default function AppTabs() {
  return (
    <Tabs style={styles.tabsRoot}>
      <TabList asChild>
        <CustomTabList>
          <TabTrigger name="index" href="/" asChild testID="tab-builder">
            <TabButton>Builder</TabButton>
          </TabTrigger>
          <TabTrigger name="check-in" href="/check-in" asChild testID="tab-check-in">
            <TabButton>Check-In</TabButton>
          </TabTrigger>
          <TabTrigger name="orders" href="/orders" asChild testID="tab-orders">
            <TabButton>Orders</TabButton>
          </TabTrigger>
        </CustomTabList>
      </TabList>
      <TabSlot style={styles.tabSlot} />
    </Tabs>
  );
}

type TabButtonProps = Omit<TabTriggerSlotProps, 'ref'> & Pick<ComponentProps<typeof Pressable>, 'ref'>;

export function TabButton({ children, isFocused, ...props }: TabButtonProps) {
  const isDark = useColorScheme() === 'dark';

  return (
    <Pressable
      {...props}
      accessibilityRole="tab"
      accessibilityState={{ selected: Boolean(isFocused) }}
      style={({ pressed }) => [
        styles.tabButton,
        isFocused
          ? isDark
            ? styles.tabButtonActiveDark
            : styles.tabButtonActiveLight
          : isDark
            ? styles.tabButtonIdleDark
            : styles.tabButtonIdleLight,
        pressed && styles.pressed,
      ]}>
      <Text
        style={[
          styles.tabLabel,
          {
            color: isFocused
              ? '#FFFFFF'
              : isDark
                ? '#CBD5E1'
                : '#475569',
          },
        ]}>
        {children}
      </Text>
    </Pressable>
  );
}

export function CustomTabList({ children, style, ...props }: TabListProps) {
  const isDark = useColorScheme() === 'dark';

  return (
    <View
      {...props}
      style={[
        style,
        styles.navBar,
        {
          backgroundColor: isDark ? '#0B1120' : '#FFFFFF',
          borderBottomColor: isDark ? '#1E293B' : '#E2E8F0',
        },
      ]}>
      <View style={styles.brandGroup}>
        <View style={styles.brandDot} />
        <Text style={[styles.brandText, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>
          Storage 3D
        </Text>
      </View>

      <View style={styles.triggerRow}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  tabsRoot: {
    flex: 1,
    height: '100%',
    flexDirection: 'column',
  },
  tabSlot: {
    flex: 1,
    minHeight: 0,
  },
  navBar: {
    height: 56,
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    borderBottomWidth: 1,
  },
  brandGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  brandDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#3B82F6',
  },
  brandText: {
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  triggerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  tabButton: {
    minHeight: 36,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  tabButtonActiveDark: {
    backgroundColor: '#2563EB',
    borderColor: '#3B82F6',
  },
  tabButtonActiveLight: {
    backgroundColor: '#2563EB',
    borderColor: '#1D4ED8',
  },
  tabButtonIdleDark: {
    backgroundColor: '#111827',
    borderColor: '#1E293B',
  },
  tabButtonIdleLight: {
    backgroundColor: '#F8FAFC',
    borderColor: '#E2E8F0',
  },
  tabLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.75,
  },
});
