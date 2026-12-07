import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import { DialogProvider } from "@/components/ui/Dialog";
import ProtectedRoute from "@/components/ProtectedRoute";
import Layout from "@/components/layout/Layout";
import LoginPage from "@/pages/LoginPage";
import SetPasswordPage from "@/pages/SetPasswordPage";
import DashboardPage from "@/pages/DashboardPage";
import EmployeesPage from "@/pages/EmployeesPage";
import EmployeeProfilePage from "@/pages/EmployeeProfilePage";
import KpiPage from "@/pages/KpiPage";
import LeavesPage from "@/pages/LeavesPage";
import SalaryPage from "@/pages/SalaryPage";
import PayrollPage from "@/pages/PayrollPage";
import PayrollTaxPage from "@/pages/PayrollTaxPage";
import PayslipsPage from "@/pages/PayslipsPage";
import FinanceRequestsPage from "@/pages/FinanceRequestsPage";
import TicketsPage from "@/pages/TicketsPage";
import AssetsPage from "@/pages/AssetsPage";
import PurchasingPage from "@/pages/PurchasingPage";
import PurchaseRequestPage from "@/pages/PurchaseRequestPage";
import PurchaseHandlingPage from "@/pages/PurchaseHandlingPage";
import PurchaseCheckPage from "@/pages/PurchaseCheckPage";
import ContractsPage from "@/pages/ContractsPage";
import MyScorecardPage from "@/pages/MyScorecardPage";
import PayForecastPage from "@/pages/PayForecastPage";
import SchedulesPage from "@/pages/SchedulesPage";
import ActivityLogPage from "@/pages/ActivityLogPage";
import SettingsPage from "@/pages/SettingsPage";
import BulletinAdminPage from "@/pages/BulletinAdminPage";
import InvestigationsPage from "@/pages/InvestigationsPage";
import NotificationsPage from "@/pages/NotificationsPage";

export default function App() {
    return (
            <BrowserRouter>
                <AuthProvider>
                <DialogProvider>
                    <Routes>
                        {/* Public routes */}
                        <Route path="/login" element={<LoginPage />} />

                        {/* Password change (protected but outside layout) */}
                        <Route
                            path="/set-password"
                            element={
                                <ProtectedRoute>
                                    <SetPasswordPage />
                                </ProtectedRoute>
                            }
                        />

                        {/* Protected routes with layout */}
                        <Route
                            element={
                                <ProtectedRoute>
                                    <Layout />
                                </ProtectedRoute>
                            }
                        >
                            <Route path="/" element={<DashboardPage />} />
                            <Route path="/employees" element={<EmployeesPage />} />
                            <Route path="/employees/:employeeId" element={<EmployeeProfilePage />} />
                            <Route path="/kpi" element={<KpiPage />} />
                            <Route path="/leaves" element={<LeavesPage />} />
                            <Route path="/salary" element={<SalaryPage />} />
                            <Route path="/payroll" element={<PayrollPage />} />
                            <Route path="/payroll-tax" element={<PayrollTaxPage />} />
                            <Route path="/payslips" element={<PayslipsPage />} />
                            <Route path="/finance-requests" element={<FinanceRequestsPage />} />
                            <Route path="/support" element={<TicketsPage />} />
                            <Route path="/equipment" element={<AssetsPage />} />
                            <Route path="/purchasing" element={<PurchasingPage />} />
                            {/* One purchase, on the page of whoever is looking:
                                its requester (":id" is "new" for a new request),
                                the people who handle it, its checker. */}
                            <Route path="/purchasing/requests/:id" element={<PurchaseRequestPage />} />
                            <Route path="/purchasing/register/:id" element={<PurchaseHandlingPage />} />
                            <Route path="/purchasing/check/:id" element={<PurchaseCheckPage />} />
                            <Route path="/investigations" element={<InvestigationsPage />} />
                            <Route path="/contracts" element={<ContractsPage />} />
                            <Route path="/my-scorecard" element={<MyScorecardPage />} />
                            <Route path="/compensation" element={<PayForecastPage />} />
                            <Route path="/schedules" element={<SchedulesPage />} />
                            <Route path="/activity" element={<ActivityLogPage />} />
                            <Route path="/bulletin" element={<BulletinAdminPage />} />
                            <Route path="/settings" element={<SettingsPage />} />
                            <Route path="/notifications" element={<NotificationsPage />} />
                        </Route>

                        {/* Catch-all */}
                        <Route path="*" element={<Navigate to="/" replace />} />
                    </Routes>
                </DialogProvider>
                </AuthProvider>
            </BrowserRouter>
    );
}
