import React, { useState, useEffect } from 'react';
import { PageType, PortfolioCategory, ProjectItem } from './types.ts';
import { Header } from './components/Header.tsx';
import { Footer } from './components/Footer.tsx';
import { HomePage } from './components/pages/HomePage.tsx';
import { ServicesPage } from './components/pages/ServicesPage.tsx';
import { PortfolioPage } from './components/pages/PortfolioPage.tsx';
import { AboutPage } from './components/pages/AboutPage.tsx';
import { ContactPage } from './components/pages/ContactPage.tsx';
import { CrmDashboardPage } from './components/pages/CrmDashboardPage.tsx';
import { BlackFridayCharactersPage } from './components/pages/BlackFridayCharactersPage.tsx';
import { ProjectDetailModal } from './components/ProjectDetailModal.tsx';
import { DesignRequestModal } from './components/DesignRequestModal.tsx';
import { StudioSplashScreen } from './components/StudioSplashScreen.tsx';
import { ScrollVideoBackground } from './components/ScrollVideoBackground.tsx';
import { MagneticCursor } from './components/ui/MagneticCursor.tsx';
import {
  FirebaseErrorBoundary,
  PortfolioCmsProvider,
  usePortfolioCms,
} from './context/PortfolioCmsContext.tsx';
import { motion, AnimatePresence } from 'framer-motion';

function resolvePageFromHash(raw: string): PageType | null {
  const cleaned = raw.replace(/^[#/]+/, '').split('?')[0].replace(/\/+$/, '').toLowerCase();
  if (cleaned === 'cms' || cleaned === 'admin') return 'crm';
  if (cleaned === 'blackfriday' || cleaned === 'bf' || cleaned === 'bf60') return 'black-friday';
  if (
    ['home', 'services', 'portfolio', 'about', 'contact', 'crm', 'black-friday'].includes(cleaned)
  ) {
    return cleaned as PageType;
  }
  return null;
}

function resolveInitialPage(): PageType {
  if (typeof window === 'undefined') return 'home';
  return (
    resolvePageFromHash(window.location.hash) ||
    resolvePageFromHash(window.location.pathname) ||
    'home'
  );
}

function resolveSectorFromHash(raw: string): PortfolioCategory | null {
  const queryIdx = raw.indexOf('?');
  if (queryIdx === -1) return null;
  const params = new URLSearchParams(raw.slice(queryIdx + 1));
  const sector = params.get('sector')?.trim();
  return sector ? (sector as PortfolioCategory) : null;
}

function shouldSkipSplash(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.location.search.includes('autostart=1') ||
    window.location.hash.includes('autostart=1')
  );
}

function StudioAppShell() {
  const { publishedProjects } = usePortfolioCms();
  const [currentPage, setCurrentPage] = useState<PageType>(resolveInitialPage);
  const [selectedProject, setSelectedProject] = useState<ProjectItem | null>(null);
  const [isBriefingOpen, setIsBriefingOpen] = useState<boolean>(false);
  const [briefingType, setBriefingType] = useState<string | undefined>(undefined);
  const [briefingBudget, setBriefingBudget] = useState<string | undefined>(undefined);
  const [showSplash, setShowSplash] = useState<boolean>(
    () =>
      !shouldSkipSplash() &&
      resolveInitialPage() !== 'portfolio' &&
      resolveInitialPage() !== 'black-friday'
  );
  const [is3dReady, setIs3dReady] = useState<boolean>(false);
  const [portfolioTargetSector, setPortfolioTargetSector] = useState<PortfolioCategory | null>(() =>
    typeof window !== 'undefined' ? resolveSectorFromHash(window.location.hash) : null
  );
  const [portfolioSectorJumpKey, setPortfolioSectorJumpKey] = useState<number>(() =>
    typeof window !== 'undefined' && resolveSectorFromHash(window.location.hash) ? 1 : 0
  );

  // Synchronize hash in URL for bookmarking and browser navigation
  useEffect(() => {
    const handleHashChange = () => {
      const next = resolvePageFromHash(window.location.hash);
      if (next) {
        setCurrentPage(next);
        if (next === 'portfolio') {
          setShowSplash(false);
          const hashSector = resolveSectorFromHash(window.location.hash);
          if (hashSector) {
            setPortfolioTargetSector(hashSector);
            setPortfolioSectorJumpKey((k) => k + 1);
          }
        }
      }
    };

    handleHashChange();

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const handleNavigate = (page: PageType) => {
    setCurrentPage(page);
    if (page === 'portfolio' || page === 'black-friday') {
      setShowSplash(false);
      setPortfolioTargetSector(null);
    }
    window.location.hash = page;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenPortfolioSector = (sectorId: PortfolioCategory) => {
    setShowSplash(false);
    setPortfolioTargetSector(sectorId);
    setPortfolioSectorJumpKey((k) => k + 1);
    setCurrentPage('portfolio');
    window.location.hash = `portfolio?sector=${encodeURIComponent(sectorId)}`;
  };

  const handleOpenBriefing = (type?: string, budget?: string) => {
    setBriefingType(type);
    setBriefingBudget(budget);
    setIsBriefingOpen(true);
  };

  const handleSelectProject = (project: ProjectItem) => {
    setSelectedProject(project);
  };

  const handleCommissionProject = (project: ProjectItem) => {
    setSelectedProject(null);
    setBriefingType(project.categoryLabel);
    setBriefingBudget(undefined);
    setIsBriefingOpen(true);
  };

  const handleSplashComplete = () => {
    setShowSplash(false);
    try {
      sessionStorage.setItem('studio_intro_seen', 'true');
    } catch {
      // Ignore storage errors in restrictive environments
    }
  };

  return (
    <div className="relative min-h-screen flex flex-col bg-[#080808] text-[#fcfcfc] selection:bg-[#fe1e34] selection:text-white">
      {/* Global High-End Magnetic Cursor Follower */}
      <MagneticCursor />

      {/* Fixed Scroll-Scrubbed 3D Video Background (20s ping-pong loop when request form is open) */}
      <ScrollVideoBackground autoPlayPingPong={isBriefingOpen} cycleDurationSec={20} />

      {/* Minimal Brand-Aligned 3D Studio Entry Splash Transition (excluded from Portfolio & Black Friday pages) */}
      {showSplash && currentPage !== 'portfolio' && currentPage !== 'black-friday' && (
        <StudioSplashScreen
          onComplete={handleSplashComplete}
          is3dReady={is3dReady}
        />
      )}

      {/* Sticky Global Navigation */}
      <Header
        currentPage={currentPage}
        onNavigate={handleNavigate}
        onRequestClick={() => handleOpenBriefing()}
      />

      {/* Main Exhibition Page Views with Cinematic Page Transitions */}
      <main className="relative z-10 flex-1 overflow-x-clip">
        <AnimatePresence mode="wait">
          <motion.div
            key={currentPage}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{
              duration: 0.4,
              ease: [0.16, 1, 0.3, 1],
            }}
            className="w-full"
          >
            {currentPage === 'home' && (
              <HomePage
                onNavigate={handleNavigate}
                onOpenPortfolioSector={handleOpenPortfolioSector}
                onRequestClick={handleOpenBriefing}
                onSelectProject={handleSelectProject}
                on3dReady={() => setIs3dReady(true)}
              />
            )}

            {currentPage === 'services' && (
              <ServicesPage
                onNavigate={handleNavigate}
                onRequestClick={handleOpenBriefing}
              />
            )}

            {currentPage === 'portfolio' && (
              <PortfolioPage
                onNavigate={handleNavigate}
                onSelectProject={handleSelectProject}
                onRequestClick={handleOpenBriefing}
                isPageReady={true}
                initialSector={portfolioTargetSector}
                sectorJumpKey={portfolioSectorJumpKey}
              />
            )}

            {currentPage === 'about' && (
              <AboutPage
                onNavigate={handleNavigate}
                onRequestClick={() => handleOpenBriefing()}
              />
            )}

            {currentPage === 'contact' && (
              <ContactPage
                onNavigate={handleNavigate}
                onRequestClick={handleOpenBriefing}
              />
            )}

            {currentPage === 'crm' && (
              <CrmDashboardPage
                onNavigate={handleNavigate}
                onPreviewProject={handleSelectProject}
              />
            )}

            {currentPage === 'black-friday' && (
              <BlackFridayCharactersPage
                onNavigate={handleNavigate}
                onSelectProject={handleSelectProject}
                onOpenPortfolioSector={handleOpenPortfolioSector}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Studio Footer */}
      <Footer
        onNavigate={handleNavigate}
        onRequestClick={() => handleOpenBriefing()}
        onReplayIntro={() => {
          window.scrollTo({ top: 0, behavior: 'instant' });
          setShowSplash(true);
        }}
      />

      {/* Dedicated Full-Bleed WebGL Project Showcase Modal */}
      <ProjectDetailModal
        project={selectedProject}
        allProjects={publishedProjects}
        onClose={() => setSelectedProject(null)}
        onSelectProject={handleSelectProject}
        onRequestCommission={handleCommissionProject}
      />

      {/* 4-Step Design Request Creative Briefing Tool */}
      <DesignRequestModal
        isOpen={isBriefingOpen}
        onClose={() => setIsBriefingOpen(false)}
        preselectedType={briefingType}
        preselectedBudget={briefingBudget}
      />
    </div>
  );
}

export default function App() {
  return (
    <FirebaseErrorBoundary>
      <PortfolioCmsProvider>
        <StudioAppShell />
      </PortfolioCmsProvider>
    </FirebaseErrorBoundary>
  );
}
