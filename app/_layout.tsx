import { Stack } from 'expo-router';
import 'react-native-reanimated';
import { ReaderProvider } from '@epubjs-react-native/core';
import { SQLiteProvider } from 'expo-sqlite';
import { initializeDatabase } from '@/src/data/schema';

export {
  // Catch any errors thrown by the Layout component.
  ErrorBoundary,
} from 'expo-router';

export default function RootLayout() {
  return (
    <SQLiteProvider databaseName="linguareader.db" onInit={initializeDatabase}>
      <ReaderProvider>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="reader/[bookId]" />
        </Stack>
      </ReaderProvider>
    </SQLiteProvider>
  );
}
