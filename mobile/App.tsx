import { NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { StripeProvider } from "@stripe/stripe-react-native";
import LoginScreen from "./src/screens/LoginScreen";
import BookingScreen from "./src/screens/BookingScreen";
import StaffScheduleScreen from "./src/screens/StaffScheduleScreen";
import ReviewScreen from "./src/screens/ReviewScreen";
import PackagesScreen from "./src/screens/PackagesScreen";
import MembershipsScreen from "./src/screens/MembershipsScreen";
import GiftCardsScreen from "./src/screens/GiftCardsScreen";
import MyBookingsScreen from "./src/screens/MyBookingsScreen";
import NotificationsScreen from "./src/screens/NotificationsScreen";
import { STRIPE_PUBLISHABLE_KEY } from "./src/lib/stripeConfig";

const Stack = createNativeStackNavigator();

export default function App() {
  return (
    // StripeProvider wraps the whole navigator (not just the screens that
    // take payment) because every screen using `useStripe()` needs to sit
    // underneath it in the component tree — see src/lib/stripeConfig.ts for
    // the publishable key this still needs filled in.
    <StripeProvider publishableKey={STRIPE_PUBLISHABLE_KEY}>
      <NavigationContainer>
        <Stack.Navigator initialRouteName="Login">
          <Stack.Screen name="Login" component={LoginScreen} options={{ title: "Sign in" }} />
          <Stack.Screen name="Book" component={BookingScreen} options={{ title: "Book an appointment" }} />
          <Stack.Screen name="MySchedule" component={StaffScheduleScreen} options={{ title: "My schedule" }} />
          <Stack.Screen name="Review" component={ReviewScreen} options={{ title: "Leave a review" }} />
          <Stack.Screen name="Packages" component={PackagesScreen} options={{ title: "Packages" }} />
          <Stack.Screen name="Memberships" component={MembershipsScreen} options={{ title: "Memberships" }} />
          <Stack.Screen name="GiftCards" component={GiftCardsScreen} options={{ title: "Gift cards" }} />
          <Stack.Screen name="MyBookings" component={MyBookingsScreen} options={{ title: "My bookings" }} />
          <Stack.Screen name="Notifications" component={NotificationsScreen} options={{ title: "Notifications" }} />
        </Stack.Navigator>
      </NavigationContainer>
    </StripeProvider>
  );
}
