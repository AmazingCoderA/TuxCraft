import { AnimatePresence, motion } from "framer-motion";
import { Sidebar } from "./components/Sidebar";
import { TitleBar } from "./components/TitleBar";
import { TopBar } from "./components/TopBar";
import { ToastHost } from "./components/ui";
import { useTuxCraft } from "./store";
import { AccountsPage } from "./pages/Accounts";
import { BedrockPage } from "./pages/Bedrock";
import { HomePage } from "./pages/Home";
import { ModpacksPage } from "./pages/Modpacks";
import { SettingsPage } from "./pages/Settings";
import { SkinsPage } from "./pages/Skins";
import { VersionsPage } from "./pages/Versions";

function PageContent({ page }: { page: string }) {
  switch (page) {
    case "versions":
      return <VersionsPage />;
    case "accounts":
      return <AccountsPage />;
    case "skins":
      return <SkinsPage />;
    case "modpacks":
      return <ModpacksPage />;
    case "bedrock":
      return <BedrockPage />;
    case "settings":
      return <SettingsPage />;
    default:
      return <HomePage />;
  }
}

export default function App() {
  const { page } = useTuxCraft();

  return (
    <div className="app">
      <div className="bg-blobs" aria-hidden>
        <span className="blob b1" />
        <span className="blob b2" />
        <span className="blob b3" />
        <span className="bg-vignette" />
      </div>

      <TitleBar />

      <div className="shell">
        <Sidebar />
        <main className="main">
          <TopBar />
          <div className="page-scroller">
            <AnimatePresence mode="wait">
              <motion.div
                key={page}
                className="page-motion"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              >
                <PageContent page={page} />
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>

      <ToastHost />
    </div>
  );
}
