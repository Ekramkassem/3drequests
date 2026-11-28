import React, { Suspense, lazy, useState, useEffect } from 'react';
import { PageType, PortfolioCategory, ProjectItem } from './types.ts';
import { Header } from './components/Header.tsx';
import { Footer } from './components/Footer.tsx';
import { StudioSplashScreen } from './components/StudioSplashScreen.tsx';
import { ScrollVideoBackground } from './components/ScrollVideoBackground.tsx';
import { MagneticCursor } from './components/ui/MagneticCursor.tsx';
import {
  FirebaseErrorBoundary,
  PortfolioCmsProvider,
  usePortfolioCms,
} from './context/PortfolioCmsContext.tsx';
import { trackPageView, trackPortfolioProjectView } from './utils/analytics.ts';
import { motion, AnimatePresence } from 'framer-motion';

const HomePage = lazy(() =>
  import('./components/pages/HomePage.tsx').then((m) => ({ default: m.HomePage }))
);
const ServicesPage = lazy(() =>
  import('./components/pages/ServicesPage.tsx').then((m) => ({ default: m.ServicesPage }))
);
const PortfolioPage = lazy(() =>
  import('./components/pages/PortfolioPage.tsx').then((m) => ({ default: m.PortfolioPage }))
);
const AboutPage = lazy(() =>
  import('./components/pages/AboutPage.tsx').then((m) => ({ default: m.AboutPage }))
);
const ContactPage = lazy(() =>
  import('./components/pages/ContactPage.tsx').then((m) => ({ default: m.ContactPage }))
);
const CrmDashboardPage = lazy(() =>
  import('./components/pages/CrmDashboardPage.tsx').then((m) => ({ default: m.CrmDashboardPage }))
);
const BlackFridayCharactersPage = lazy(() =>
  import('./components/pages/BlackFridayCharactersPage.tsx').then((m) => ({
    default: m.BlackFridayCharactersPage,
  }))
);
const ProjectDetailModal = lazy(() =>
  import('./components/ProjectDetailModal.tsx').then((m) => ({ default: m.ProjectDetailModal }))
);
const DesignRequestModal = lazy(() =>
  import('./components/DesignRequestModal.tsx').then((m) => ({ default: m.DesignRequestModal }))
);

const StudioRouteFallback: React.FC = () => (
  <div className="min-h-[70vh] w-full flex flex-col items-center justify-center gap-3 px-6 py-24">
    <div className="w-8 h-8 rounded-full border-2 border-white/15 border-t-[#fe1e34] animate-spin" />
    <span className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#8e8d8d]">
      Loading Studio View...
    </span>
  </div>
);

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

  // Synchronize per-route SEO metadata, canonical URL, and robots directives for 3drequests.com
  useEffect(() => {
    const ROUTE_SEO: Record<
      PageType,
      { title: string; description: string; path: string; robots: string }
    > = {
      home: {
        title: '3d requests — Premium 3D Design Studio',
        description:
          'Commission bespoke 3D design, industrial CAD, custom character sculpting, watertight 3D print STLs, and photorealistic CGI at 3d requests Studio.',
        path: '/',
        robots: 'index, follow',
      },
      portfolio: {
        title: '3D Design Portfolio & Archive — 3d requests Studio',
        description:
          'Explore bespoke 3D product design, character sculpts, industrial CAD assemblies, game assets, and architectural CGI crafted by 3d requests Studio.',
        path: '/portfolio',
        robots: 'index, follow',
      },
      'black-friday': {
        title: 'Custom 3D Character Commissions ($100) — 3d requests',
        description:
          'Lock in a custom sculpted 3D character or collectible bust for 60% off. Includes watertight STL files for 3D printing or game-ready FBX/GLB assets.',
        path: '/black-friday',
        robots: 'index, follow',
      },
      about: {
        title: 'About Our 3D Engineering Studio — 3d requests',
        description:
          'Meet the senior 3D artists and CAD engineers behind 3d requests Studio delivering fixed-scope, watertight, production-ready 3D assets worldwide.',
        path: '/about',
        robots: 'index, follow',
      },
      contact: {
        title: 'Start a 3D Design Commission — 3d requests Studio',
        description:
          'Submit your 3D modeling, character sculpting, CAD prototyping, or CGI brief to receive a direct fixed-scope quote from 3d requests Studio.',
        path: '/contact',
        robots: 'index, follow',
      },
      services: {
        title: 'Studio Services & Specifications — 3d requests',
        description:
          'Detailed 3D production workflows, CAD deliverables, and additive manufacturing capabilities at 3d requests Studio.',
        path: '/services',
        robots: 'noindex, nofollow',
      },
      crm: {
        title: 'Studio Asset & Collection Manager — 3d requests',
        description: 'Internal studio portfolio management dashboard.',
        path: '/crm',
        robots: 'noindex, nofollow',
      },
    };

    const seo = ROUTE_SEO[currentPage] || ROUTE_SEO.home;
    const canonicalUrl = `https://3drequests.com${seo.path}`;

    document.title = seo.title;

    const setMeta = (attr: 'name' | 'property', key: string, value: string) => {
      let el = document.head.querySelector(`meta[${attr}="${key}"]`);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.setAttribute('content', value);
    };

    setMeta('name', 'description', seo.description);
    setMeta('name', 'robots', seo.robots);
    setMeta('property', 'og:title', seo.title);
    setMeta('property', 'og:description', seo.description);
    setMeta('property', 'og:url', canonicalUrl);
    setMeta('name', 'twitter:title', seo.title);
    setMeta('name', 'twitter:description', seo.description);

    let canonicalLink = document.head.querySelector('link[rel="canonical"]');
    if (!canonicalLink) {
      canonicalLink = document.createElement('link');
      canonicalLink.setAttribute('rel', 'canonical');
      document.head.appendChild(canonicalLink);
    }
    canonicalLink.setAttribute('href', canonicalUrl);

    // Track SPA hash/route page view in GA4 (strictly skips /#crm admin route)
    trackPageView({
      page: currentPage,
      title: seo.title,
      canonicalPath: seo.path,
      sector: currentPage === 'portfolio' ? portfolioTargetSector : null,
    });
  }, [currentPage, portfolioTargetSector]);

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
    trackPortfolioProjectView(project, currentPage);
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
        <Suspense fallback={<StudioRouteFallback />}>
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
                  heroActive={!showSplash}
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
        </Suspense>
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
      {selectedProject && (
        <Suspense fallback={null}>
          <ProjectDetailModal
            project={selectedProject}
            allProjects={publishedProjects}
            onClose={() => setSelectedProject(null)}
            onSelectProject={handleSelectProject}
            onRequestCommission={handleCommissionProject}
          />
        </Suspense>
      )}

      {/* 4-Step Design Request Creative Briefing Tool */}
      {isBriefingOpen && (
        <Suspense fallback={null}>
          <DesignRequestModal
            isOpen={isBriefingOpen}
            onClose={() => setIsBriefingOpen(false)}
            preselectedType={briefingType}
            preselectedBudget={briefingBudget}
          />
        </Suspense>
      )}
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
