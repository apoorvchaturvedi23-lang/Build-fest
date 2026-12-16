import { useState } from "react";
import { MotionConfig } from "framer-motion";
import { Layout } from "./components/Layout";
import { LoginScreen } from "./components/LoginScreen";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ToastProvider } from "./context/ToastContext";
import { AIInspectionPage } from "./pages/AIInspectionPage";
import { AnalyticsPage } from "./pages/AnalyticsPage";
import { LivingCityPage } from "./pages/LivingCityPage";
import { MaintenanceHubPage } from "./pages/MaintenanceHubPage";
import { type DrilldownFilters, OverviewPage } from "./pages/OverviewPage";
import { RainfallLabPage } from "./pages/RainfallLabPage";
import { RiskIntelligencePage } from "./pages/RiskIntelligencePage";
import { SettingsPage } from "./pages/SettingsPage";
import { VerificationCentrePage } from "./pages/VerificationCentrePage";
import type { PageKey } from "./types";

function AppShell() {
  const { user, loading } = useAuth();
  const [activePage, setActivePage] = useState<PageKey>("overview");
  const [selectedLocationId, setSelectedLocationId] = useState<number | null>(null);
  const [drilldown, setDrilldown] = useState<DrilldownFilters>({});

  const navigate = (page: PageKey) => {
    if (page !== activePage) {
      setDrilldown({});
    }
    setActivePage(page);
  };

  const handleDrilldown = (page: PageKey, filters: DrilldownFilters = {}) => {
    setDrilldown(filters);
    setActivePage(page);
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#080F1D] text-sm text-[#22D3EE]">
        Initializing DRAINSENTINEL AI Midnight Intelligence...
      </div>
    );
  }

  if (!user) {
    return <LoginScreen />;
  }

  return (
    <Layout activePage={activePage} onNavigate={navigate} onSelectLocation={setSelectedLocationId}>
      {activePage === "overview" && (
        <OverviewPage
          onNavigate={navigate}
          onSelectLocation={setSelectedLocationId}
          onDrilldown={handleDrilldown}
        />
      )}
      {activePage === "city" && (
        <LivingCityPage
          selectedLocationId={selectedLocationId}
          onSelectLocation={setSelectedLocationId}
          onNavigate={navigate}
          onOpenTasksForLocation={(locId) =>
            handleDrilldown("maintenance", { taskLocationId: locId, taskPreset: "all" })
          }
        />
      )}
      {activePage === "inspection" && (
        <AIInspectionPage
          selectedLocationId={selectedLocationId}
          onSelectLocation={setSelectedLocationId}
          onNavigate={navigate}
        />
      )}
      {activePage === "risk" && (
        <RiskIntelligencePage
          selectedLocationId={selectedLocationId}
          initialPriorityFilter={drilldown.riskPriority || ""}
          onSelectLocation={setSelectedLocationId}
          onNavigate={navigate}
        />
      )}
      {activePage === "rainfall" && <RainfallLabPage selectedLocationId={selectedLocationId} />}
      {activePage === "maintenance" && (
        <MaintenanceHubPage
          selectedLocationId={selectedLocationId}
          initialPreset={drilldown.taskPreset || "all"}
          filterLocationId={drilldown.taskLocationId ?? null}
        />
      )}
      {activePage === "verification" && (
        <VerificationCentrePage initialStatusFilter={drilldown.verificationStatus || ""} />
      )}
      {activePage === "analytics" && <AnalyticsPage />}
      {activePage === "settings" && <SettingsPage />}
    </Layout>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ToastProvider>
        <AuthProvider>
          <AppShell />
        </AuthProvider>
      </ToastProvider>
    </MotionConfig>
  );
}
