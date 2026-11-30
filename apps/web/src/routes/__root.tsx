import { lazy, Suspense, useEffect } from "react";
import { createRootRoute, Outlet } from "@tanstack/react-router";
import { LazyMotion } from "motion/react";
import { t } from "@/i18n";
import { boot, unlock, useApp } from "@/state/store";
import { loadManifestChoice } from "@/lib/install";
import { ClosedScreen, ExpiryBanner, RebindBanner, LockScreen, Nav, OfflineNote, Toasts } from "@/components/Shell";
import { Onboarding } from "@/components/Onboarding";

const DevBar = import.meta.env.VITE_MOCK === "1" ? lazy(() => import("@/components/DevBar")) : null;
const loadFeatures = () => import("@/lib/motion-features").then((m) => m.default);

function Root() {
  const booted = useApp((s) => s.booted);
  const creds = useApp((s) => s.creds);
  const view = useApp((s) => s.view);
  const closed = useApp((s) => s.closed);
  const locked = useApp((s) => s.locked);

  useEffect(() => {
    void boot();
    void loadManifestChoice();
  }, []);

  let body: React.ReactNode;
  if (!booted) {
    body = (
      <main className="page center-screen" aria-busy="true">
        <p className="hand splash">{t("brand.name")}</p>
      </main>
    );
  } else if (locked) {
    body = <LockScreen onUnlock={unlock} />;
  } else if (closed) {
    body = <ClosedScreen />;
  } else if (!creds) {
    body = <Onboarding />;
  } else {
    body = (
      <>
        <a className="skip" href="#main">
          {t("a11y.skip")}
        </a>
        <div className="shell">
          <Nav />
          <div id="main" className="shell-main">
            {view && <ExpiryBanner view={view} />}
            {view && <RebindBanner view={view} />}
            <Outlet />
          </div>
        </div>
        <OfflineNote />
      </>
    );
  }

  return (
    <LazyMotion features={loadFeatures} strict>
      {body}
      <Toasts />
      {DevBar && (
        <Suspense fallback={null}>
          <DevBar />
        </Suspense>
      )}
    </LazyMotion>
  );
}

export const Route = createRootRoute({ component: Root });
