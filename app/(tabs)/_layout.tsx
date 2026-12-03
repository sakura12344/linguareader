import { Tabs } from 'expo-router';
import BookmarkIcon from '@/assets/icons/book-bookmark.svg';
import LibraryIcon from '@/assets/icons/library-big.svg';
import SettingsIcon from '@/assets/icons/settings.svg';

const colors = {
  background: '#F6F3EC',
  accent: '#486653',
  muted: '#77756B',
  border: '#E8E3D8',
};

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: {
          backgroundColor: colors.background,
          borderTopColor: colors.border,
          height: 62,
          paddingTop: 7,
          paddingBottom: 8,
        },
        tabBarLabelStyle: { fontSize: 12, fontWeight: '600' },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: '书架',
          tabBarIcon: ({ color, size }) => (
            <LibraryIcon width={size} height={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="words"
        options={{
          title: '词汇',
          tabBarIcon: ({ color, size }) => (
            <BookmarkIcon width={size} height={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: '设置',
          tabBarIcon: ({ color, size }) => (
            <SettingsIcon width={size} height={size} color={color} />
          ),
        }}
      />
    </Tabs>
  );
}
