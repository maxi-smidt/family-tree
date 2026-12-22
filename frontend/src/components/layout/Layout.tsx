import { SidebarProvider } from "@/components/ui/sidebar";
import { FamilyTreeSidebar } from "@/components/sidebar/FamilyTreeSidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { lazy, ReactNode, Suspense } from "react";
import { useFamilyTreeSettings } from "@/hooks/useFamilyTreeSettings";
import { useTutorialStore } from "@/hooks/useTutorialStore";
import { SessionExpiryBanner } from "@/components/layout/SessionExpiryBanner";
import { LegalGateDialog } from "@/components/legal/LegalGateDialog";
import {
  MobileTabBar,
  useHasMobileTabBar,
} from "@/components/layout/MobileTabBar";

// The tour library is only needed while the tour runs, so it stays out of the
// initial load.
const TutorialTour = lazy(() =>
  import("@/components/tutorial/TutorialTour").then((m) => ({
    default: m.TutorialTour,
  })),
);

/** Inside the SidebarProvider so the tab bar can open the sidebar sheet. */
const MainArea = ({ children }: { children: ReactNode }) => {
  const hasTabBar = useHasMobileTabBar();
  return (
    // dvh, not vh: on phones 100vh reaches under the browser's toolbar and
    // would hide the tab bar.
    <main className="relative flex h-dvh w-full min-w-0 flex-col overflow-hidden bg-background">
      <SessionExpiryBanner />
      <div className="relative min-h-0 flex-1">{children}</div>
      {hasTabBar && <MobileTabBar />}
    </main>
  );
};

export const Layout = ({ children }: { children: ReactNode }) => {
  const { sidebarOpen, setSidebarOpen } = useFamilyTreeSettings();
  const tutorialRunning = useTutorialStore((s) => s.isRunning);

  return (
    <TooltipProvider delayDuration={500}>
      <SidebarProvider
        open={sidebarOpen}
        onOpenChange={(v) => setSidebarOpen(v)}
      >
        <FamilyTreeSidebar />
        <MainArea>{children}</MainArea>
        {tutorialRunning && (
          <Suspense fallback={null}>
            <TutorialTour />
          </Suspense>
        )}
        <LegalGateDialog />
      </SidebarProvider>
    </TooltipProvider>
  );
};
