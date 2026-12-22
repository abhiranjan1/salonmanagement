import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext";
import App from "./App";
import LoginPage from "./pages/LoginPage";
import SignupTenantPage from "./pages/SignupTenantPage";
import CustomerProfile from "./pages/CustomerProfile";
import BookingPage from "./pages/BookingPage";
import PaymentPage from "./pages/PaymentPage";
import PaymentCompletePage from "./pages/PaymentCompletePage";
import MyBookings from "./pages/MyBookings";
import BuyPackagePage from "./pages/BuyPackagePage";
import BuyGiftCardPage from "./pages/BuyGiftCardPage";
import BuyMembershipPage from "./pages/BuyMembershipPage";
import PurchaseCompletePage from "./pages/PurchaseCompletePage";
import AdminLayout from "./pages/AdminLayout";
import AdminDashboard from "./pages/AdminDashboard";
import BranchManagement from "./pages/BranchManagement";
import ServiceManagement from "./pages/ServiceManagement";
import StaffManagement from "./pages/StaffManagement";
import ProductManagement from "./pages/ProductManagement";
import PromotionManagement from "./pages/PromotionManagement";
import PackageManagement from "./pages/PackageManagement";
import MembershipManagement from "./pages/MembershipManagement";
import GiftCardManagement from "./pages/GiftCardManagement";
import ReportsDashboard from "./pages/ReportsDashboard";
import CheckoutPage from "./pages/CheckoutPage";
import PaymentsManagement from "./pages/PaymentsManagement";
import AuditLogPage from "./pages/AuditLogPage";
import NotificationSettings from "./pages/NotificationSettings";
import SuperAdminConsole from "./pages/SuperAdminConsole";
import MarketingCampaigns from "./pages/MarketingCampaigns";
import BillingPage from "./pages/BillingPage";
import NotificationsPage from "./pages/NotificationsPage";
import ReviewManagement from "./pages/ReviewManagement";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<App />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/profile" element={<CustomerProfile />} />
          <Route path="/salon/:tenantId" element={<BookingPage />} />
          <Route path="/salon/:tenantId/pay/:appointmentId" element={<PaymentPage />} />
          <Route path="/salon/:tenantId/pay/:appointmentId/complete" element={<PaymentCompletePage />} />
          <Route path="/salon/:tenantId/packages" element={<BuyPackagePage />} />
          <Route path="/salon/:tenantId/gift-cards" element={<BuyGiftCardPage />} />
          <Route path="/salon/:tenantId/memberships" element={<BuyMembershipPage />} />
          <Route path="/salon/:tenantId/purchase-complete" element={<PurchaseCompletePage />} />
          <Route path="/bookings" element={<MyBookings />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/become-a-partner" element={<SignupTenantPage />} />
          <Route path="/super-admin" element={<SuperAdminConsole />} />

          <Route path="/admin/:tenantId" element={<AdminLayout />}>
            <Route index element={<AdminDashboard />} />
            <Route path="branches" element={<BranchManagement />} />
            <Route path="services" element={<ServiceManagement />} />
            <Route path="staff" element={<StaffManagement />} />
            <Route path="products" element={<ProductManagement />} />
            <Route path="promotions" element={<PromotionManagement />} />
            <Route path="packages" element={<PackageManagement />} />
            <Route path="memberships" element={<MembershipManagement />} />
            <Route path="gift-cards" element={<GiftCardManagement />} />
            <Route path="reports" element={<ReportsDashboard />} />
            <Route path="reviews" element={<ReviewManagement />} />
            <Route path="payments" element={<PaymentsManagement />} />
            <Route path="audit-log" element={<AuditLogPage />} />
            <Route path="notification-settings" element={<NotificationSettings />} />
            <Route path="marketing" element={<MarketingCampaigns />} />
            <Route path="billing" element={<BillingPage />} />
            <Route path="checkout" element={<CheckoutPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  </React.StrictMode>
);
