import { Suspense } from "react";
import { Outlet } from "react-router";
import { AppHeader } from "@/components/app-header";
import { CelebrationProvider } from "@/components/celebrations";
import { Toaster } from "@/components/ui/sonner";

export function RootLayout() {
  return (
    <CelebrationProvider>
      <AppHeader />
      <Suspense fallback={null}>
        <Outlet />
      </Suspense>
      {/* Above the homework's progress and XP bars at the bottom of the screen. */}
      <Toaster position="bottom-center" offset={{ bottom: 88 }} mobileOffset={{ bottom: 88 }} toastOptions={{ classNames: { title: "text-label!" } }} />
    </CelebrationProvider>
  );
}
