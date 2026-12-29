import "./App.css";
import {
  lazy,
  Suspense,
  use,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { useAuthStore } from "@/hooks/useAuthStore";
import {
  captureInitialLocation,
  initialUrlWorkspaceId,
  openWorkspace,
} from "@/hooks/useUrlLocation";
import { toast } from "sonner";
import i18n, { loadInitialLanguage } from "@/i18n/i18n";
import { isPublicTreeOnly } from "@/types/workspace";
import { resetLegalStoreForSession } from "@/hooks/useLegalStore";
import {
  resetTreeStoreForSession,
  useWorkspaceStore,
} from "@/hooks/useWorkspaceStore";
import { resetNotificationStoreForSession } from "@/hooks/useNotificationStore";
import { useAiSettingsStore } from "@/hooks/useAiSettingsStore";
import { startRealtime, stopRealtime } from "@/services/realtime";
import { useAdminViewStore } from "@/hooks/useAdminViewStore";
import { useUserSettingsViewStore } from "@/hooks/useUserSettingsViewStore";
import { Layout } from "@/components/layout/Layout";
import { MainPanel } from "@/components/layout/MainPanel";
import { ErrorBoundary } from "@/components/layout/ErrorBoundary";
import { UnsavedChangesGuard } from "@/components/layout/UnsavedChangesGuard";
import { LoginPage } from "@/components/auth/LoginPage";
import { AuthUnreachableScreen } from "@/components/auth/AuthUnreachableScreen";
import { AppUpgradeRequiredScreen } from "@/components/auth/AppUpgradeRequiredScreen";
import { MaintenanceScreen } from "@/components/auth/MaintenanceScreen";
import { PublicTreeViewer } from "@/components/public/PublicTreeViewer";
import { ReloginDialog } from "@/components/auth/ReloginDialog";
import { Spinner } from "@/components/ui/spinner";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppKeyboardShortcuts } from "@/components/layout/AppKeyboardShortcuts";

const AdminView = lazy(() =>
  import("@/components/admin/AdminView").then((m) => ({
    default: m.AdminView,
  })),
);
const UserSettingsView = lazy(() =>
  import("@/components/settings/UserSettingsView").then((m) => ({
    default: m.UserSettingsView,
  })),
);

// Fetched as soon as the app's code runs, next to the session check, so the
// two don't wait for each other.
const initialLanguage = loadInitialLanguage();

/** Holds its children back until the texts of the app's language are there. */
const LanguageGate = ({ children }: { children: ReactNode }) => {
  use(initialLanguage);
  return children;
};

const LoadingScreen = () => (
  <div className="w-screen h-screen flex items-center justify-center">
    <Spinner className="size-8" />
  </div>
);

export const App = () => {
  const status = useAuthStore((s) => s.status);
  const init = useAuthStore((s) => s.init);
  const user = useAuthStore((s) => s.user);
  const userId = user?.id;
  const pendingPublicTreeId = useAuthStore((s) => s.pendingPublicTreeId);
  const loadTrees = useWorkspaceStore((s) => s.loadTrees);
  const openTreeById = useWorkspaceStore((s) => s.openTreeById);
  const [treesBootstrapped, setTreesBootstrapped] = useState(false);
  const [publicTreeFallback, setPublicTreeFallback] = useState(false);
  const adminOpen = useAdminViewStore((s) => s.open);
  const settingsOpen = useUserSettingsViewStore((s) => s.open);

  useEffect(() => {
    void init();
  }, [init]);

  useEffect(() => {
    if (status !== "authenticated" || !userId) {
      setTreesBootstrapped(false);
      setPublicTreeFallback(false);
      resetLegalStoreForSession();
      resetTreeStoreForSession();
      resetNotificationStoreForSession();
      useAiSettingsStore.getState().clear();
      stopRealtime();
      return;
    }

    let cancelled = false;
    setTreesBootstrapped(false);
    setPublicTreeFallback(false);
    resetLegalStoreForSession();
    resetTreeStoreForSession();
    resetNotificationStoreForSession();
    useAiSettingsStore.getState().clear();
    void (async () => {
      try {
        // The toasts below need the texts.
        await initialLanguage;

        // Accept a pending invite (from an #invite= link) before loading workspaces
        // so the newly granted tree appears in the list immediately.
        const { acceptPendingInvite } = useAuthStore.getState();
        // Note what the URL asks for before anything below changes it.
        captureInitialLocation();
        await acceptPendingInvite();

        await loadTrees();
        startRealtime();

        // Public links are also useful to signed-in visitors. Resolve the
        // linked tree directly because public workspaces outside the user's own
        // membership list are intentionally absent from GET /workspaces. A
        // password-protected or otherwise inaccessible target falls back to
        // the public viewer so it can request the public password.
        const { pendingPublicTreeId: targetWorkspaceId } =
          useAuthStore.getState();
        if (targetWorkspaceId) {
          try {
            const tree = await openTreeById(targetWorkspaceId);
            if (!isPublicTreeOnly(tree)) {
              useAuthStore.setState({ pendingPublicTreeId: null });
            }
            return;
          } catch {
            if (!cancelled) setPublicTreeFallback(true);
            return;
          }
        }

        // A link or reload names its workspace in the URL (#1128); open that
        // one. Without one — or when this account can't reach it — re-open
        // the most recently used tree. The API returns the list sorted by
        // `last_opened`, newest first.
        const urlWorkspaceId = initialUrlWorkspaceId();
        if (urlWorkspaceId && !useWorkspaceStore.getState().selectedTree) {
          try {
            await openWorkspace(urlWorkspaceId);
          } catch {
            toast.error(i18n.t("hooks.url-location.workspace-unavailable"));
          }
          if (cancelled) return;
        }
        const { selectedTree, workspaces, selectTree } =
          useWorkspaceStore.getState();
        const nextTree = workspaces[0];
        if (!selectedTree && nextTree) {
          await selectTree(nextTree);
        }
      } finally {
        if (!cancelled) {
          setTreesBootstrapped(true);
        }
      }
    })();

    return () => {
      cancelled = true;
      stopRealtime();
    };
  }, [status, userId, loadTrees, openTreeById]);

  // A signed-in visitor of a link that hides living people gets the public
  // viewer, however the workspace was opened. Subscribing rather than reacting
  // to a render keeps the full app from loading views it may not read.
  useEffect(
    () =>
      useWorkspaceStore.subscribe(({ selectedTree }) => {
        if (selectedTree && isPublicTreeOnly(selectedTree)) {
          useAuthStore.setState({ pendingPublicTreeId: selectedTree.id });
          setPublicTreeFallback(true);
        }
      }),
    [],
  );

  // The Toaster lives at the root so toasts are visible in every auth state —
  // including the login screen, which renders outside the authenticated Layout.
  return (
    <>
      <ErrorBoundary>
        <Suspense fallback={<LoadingScreen />}>
          <LanguageGate>
            {renderContent()}
            <ReloginDialog />
          </LanguageGate>
        </Suspense>
      </ErrorBoundary>
      <Toaster position="bottom-center" />
    </>
  );

  function renderContent() {
    if (status === "loading") {
      return <LoadingScreen />;
    }

    if (status === "unreachable") {
      return <AuthUnreachableScreen />;
    }

    if (status === "upgrade-required") {
      return <AppUpgradeRequiredScreen />;
    }

    if (status === "starting") {
      return <MaintenanceScreen />;
    }

    if (status === "unauthenticated") {
      if (pendingPublicTreeId) {
        return <PublicTreeViewer workspaceId={pendingPublicTreeId} />;
      }
      return <LoginPage />;
    }

    if (!treesBootstrapped) {
      return <LoadingScreen />;
    }

    if (pendingPublicTreeId && publicTreeFallback) {
      return <PublicTreeViewer workspaceId={pendingPublicTreeId} />;
    }

    return (
      <ErrorBoundary>
        <UnsavedChangesGuard />
        <Suspense
          fallback={
            <div className="w-screen h-screen flex items-center justify-center">
              <Spinner className="size-8" />
            </div>
          }
        >
          {adminOpen && user?.is_admin ? (
            <TooltipProvider delayDuration={500}>
              <AdminView />
            </TooltipProvider>
          ) : settingsOpen ? (
            <UserSettingsView />
          ) : (
            <Layout>
              <MainPanel />
            </Layout>
          )}
        </Suspense>
        <AppKeyboardShortcuts
          enabled={!user?.legal_acceptance_required || !!user?.legal_accepted}
        />
      </ErrorBoundary>
    );
  }
};
