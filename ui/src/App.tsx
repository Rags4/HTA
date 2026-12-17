import { Suspense, lazy, useEffect } from "react";
import { Route, Routes, useLocation } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { CardSkeleton } from "@/components/ui/States";
import HomePage from "@/pages/HomePage";

// Secondary routes are split so the landing page stays light.
const ExplorePage = lazy(() => import("@/pages/ExplorePage"));
const SiteDetailPage = lazy(() => import("@/pages/SiteDetailPage"));
const MapPage = lazy(() => import("@/pages/MapPage"));
const AssistantPage = lazy(() => import("@/pages/AssistantPage"));
const PlannerPage = lazy(() => import("@/pages/PlannerPage"));
const NearbyPage = lazy(() => import("@/pages/NearbyPage"));
const OfflinePage = lazy(() => import("@/pages/OfflinePage"));
const NotFoundPage = lazy(() => import("@/pages/NotFoundPage"));

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [pathname]);
  return null;
}

function RouteFallback() {
  return (
    <div className="container-h py-16">
      <div className="skeleton mb-4 h-8 w-64" />
      <div className="skeleton mb-10 h-4 w-96" />
      <CardSkeleton count={3} />
    </div>
  );
}

export default function App() {
  return (
    <AppShell>
      <ScrollToTop />
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/explore" element={<ExplorePage />} />
          <Route path="/site/:siteId" element={<SiteDetailPage />} />
          <Route path="/map" element={<MapPage />} />
          <Route path="/assistant" element={<AssistantPage />} />
          <Route path="/planner" element={<PlannerPage />} />
          <Route path="/nearby" element={<NearbyPage />} />
          <Route path="/offline" element={<OfflinePage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </AppShell>
  );
}
