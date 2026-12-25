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
import { DETAILED_SERVICES } from './data/studioData.ts';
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
const ProductShowcasePage = lazy(() =>
  import('./components/pages/ProductShowcasePage.tsx').then((m) => ({
    default: m.ProductShowcasePage,
  }))
);
const ProductDownloadPage = lazy(() =>
  import('./components/pages/ProductDownloadPage.tsx').then((m) => ({
    default: m.ProductDownloadPage,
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

interface ParsedRoute {
  page: PageType;
  productSlug?: string;
  orderId?: string | null;
  downloadToken?: string | null;
  ppCapture?: boolean;
}

function parseRouteFromRaw(raw: string, extraSearch = ''): ParsedRoute | null {
  const [pathPart, queryPart = ''] = raw.replace(/^[#/]+/, '').split('?');
  const cleaned = pathPart.replace(/\/+$/, '');
  const lower = cleaned.toLowerCase();
  const hashParams = new URLSearchParams(queryPart);
  const searchParams = new URLSearchParams(extraSearch.replace(/^\?/, ''));

  if (lower.startsWith('product/')) {
    const slug = decodeURIComponent(cleaned.slice('product/'.length).trim());
    if (slug) return { page: 'product', productSlug: slug };
  }
  if (lower.startsWith('download/')) {
    const slug = decodeURIComponent(cleaned.slice('download/'.length).trim());
    const resolvedOrderId =
      hashParams.get('order') || searchParams.get('token') || hashParams.get('token');
    const resolvedDownloadToken = hashParams.get('dt') || searchParams.get('dt');
    const isPpCapture =
      hashParams.get('pp_capture') === '1' || searchParams.get('pp_capture') === '1';
    if (slug) {
      return {
        page: 'download',
        productSlug: slug,
        orderId: resolvedOrderId,
        downloadToken: resolvedDownloadToken,
        ppCapture: isPpCapture,
      };
    }
  }

  // Fallback when query params ?pp_capture=1&slug=...&token=... land without hash
  if (searchParams.get('pp_capture') === '1' && searchParams.get('slug')) {
    const slug = decodeURIComponent(searchParams.get('slug') || '').trim();
    const token = searchParams.get('token');
    const dt = searchParams.get('dt');
    if (slug) {
      return { page: 'download', productSlug: slug, orderId: token, downloadToken: dt, ppCapture: true };
    }
  }

  if (lower === 'cms' || lower === 'admin') return { page: 'crm' };
  if (lower === 'blackfriday' || lower === 'bf' || lower === 'bf60') return { page: 'black-friday' };
  if (
    ['home', 'services', 'portfolio', 'about', 'contact', 'crm', 'black-friday'].includes(lower)
  ) {
    return { page: lower as PageType };
  }
  return null;
}

function resolveInitialRoute(): ParsedRoute {
  if (typeof window === 'undefined') return { page: 'home' };
  const fromHash = parseRouteFromRaw(window.location.hash, window.location.search);
  if (fromHash) return fromHash;
  const fromPath = parseRouteFromRaw(
    `${window.location.pathname}${window.location.search || ''}`,
    window.location.search
  );
  if (fromPath) return fromPath;
  return { page: 'home' };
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
  const initialRoute = resolveInitialRoute();
  const [currentPage, setCurrentPage] = useState<PageType>(initialRoute.page);
  const [activeProductSlug, setActiveProductSlug] = useState<string>(
    initialRoute.productSlug || 'chrono-mecha-helm'
  );
  const [activeOrderId, setActiveOrderId] = useState<string | null>(
    initialRoute.orderId || null
  );
  const [activeDownloadToken, setActiveDownloadToken] = useState<string | null>(
    initialRoute.downloadToken || null
  );
  const [activePpCapture, setActivePpCapture] = useState<boolean>(
    Boolean(initialRoute.ppCapture)
  );
  const [selectedProject, setSelectedProject] = useState<ProjectItem | null>(null);
  const [isBriefingOpen, setIsBriefingOpen] = useState<boolean>(false);
  const [briefingType, setBriefingType] = useState<string | undefined>(undefined);
  const [briefingBudget, setBriefingBudget] = useState<string | undefined>(undefined);
  const [showSplash, setShowSplash] = useState<boolean>(
    () =>
      !shouldSkipSplash() &&
      initialRoute.page !== 'portfolio' &&
      initialRoute.page !== 'black-friday' &&
      initialRoute.page !== 'product' &&
      initialRoute.page !== 'download' &&
      initialRoute.page !== 'crm'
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
        title: 'Offer Expired — Black Friday Promotion Ended | 3d requests',
        description:
          'This seasonal Black Friday 3D character offer has expired. Explore our portfolio or submit a standard custom 3D design request.',
        path: '/black-friday',
        robots: 'noindex, follow',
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
        title: 'Custom 3D Design Services | 3D Modeling & CAD — 3D Requests',
        description:
          'Explore custom 3D modeling, character sculpting, industrial CAD, 3D printing, game-ready assets, animation, and architectural visualization by 3D Requests Studio.',
        path: '/services',
        robots: 'index, follow',
      },
      crm: {
        title: 'Studio Asset & Collection Manager — 3d requests',
        description: 'Internal studio portfolio management dashboard.',
        path: '/crm',
        robots: 'noindex, nofollow',
      },
      product: {
        title: 'Interactive 3D Product Showcase & Delivery — 3d requests',
        description:
          'Inspect this production 3D model from every angle, material finish, and color swatch with instant PayPal checkout and download.',
        path: `/product/${activeProductSlug}`,
        robots: 'index, follow',
      },
      download: {
        title: 'Download Your 3D Model — 3d requests Studio',
        description: 'Verified payment receipt and instant 3D model download vault.',
        path: `/download/${activeProductSlug}`,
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

    // Publish crawlable service structured data only while the services route is active.
    const serviceSchemaId = 'services-structured-data';
    let serviceSchemaScript = document.getElementById(serviceSchemaId) as HTMLScriptElement | null;
    if (currentPage === 'services') {
      const serviceSchema = {
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: seo.title,
        description: seo.description,
        url: canonicalUrl,
        mainEntity: {
          '@type': 'ItemList',
          itemListElement: DETAILED_SERVICES.map((service, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            item: {
              '@type': 'Service',
              name: service.title,
              description: service.description,
              serviceType: service.title,
              provider: { '@id': 'https://3drequests.com/#organization' },
            },
          })),
        },
      };
      if (!serviceSchemaScript) {
        serviceSchemaScript = document.createElement('script');
        serviceSchemaScript.id = serviceSchemaId;
        serviceSchemaScript.type = 'application/ld+json';
        document.head.appendChild(serviceSchemaScript);
      }
      serviceSchemaScript.textContent = JSON.stringify(serviceSchema);
    } else {
      serviceSchemaScript?.remove();
    }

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
      const next = parseRouteFromRaw(window.location.hash, window.location.search);
      if (next) {
        setCurrentPage(next.page);
        if (next.productSlug) {
          setActiveProductSlug(next.productSlug);
        }
        if (next.page === 'download') {
          setActiveOrderId(next.orderId || null);
          setActiveDownloadToken(next.downloadToken || null);
          setActivePpCapture(Boolean(next.ppCapture));
          setShowSplash(false);
        } else if (next.page === 'product' || next.page === 'crm') {
          if (next.page === 'product') setActivePpCapture(false);
          setShowSplash(false);
        } else if (next.page === 'portfolio') {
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
    if (
      page === 'portfolio' ||
      page === 'black-friday' ||
      page === 'product' ||
      page === 'download' ||
      page === 'crm'
    ) {
      setShowSplash(false);
      setPortfolioTargetSector(null);
    }
    window.location.hash = page;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenProductPage = (slug: string) => {
    setShowSplash(false);
    setActiveProductSlug(slug);
    setCurrentPage('product');
    window.location.hash = `product/${encodeURIComponent(slug)}`;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenDownloadPage = (slug: string, orderId?: string, downloadToken?: string) => {
    const resolvedOrderId = orderId || '';
    setShowSplash(false);
    setActiveProductSlug(slug);
    setActiveOrderId(resolvedOrderId || null);
    setActiveDownloadToken(downloadToken || null);
    setActivePpCapture(false);
    setCurrentPage('download');
    const queryParts: string[] = [];
    if (resolvedOrderId) queryParts.push(`order=${encodeURIComponent(resolvedOrderId)}`);
    if (downloadToken) queryParts.push(`dt=${encodeURIComponent(downloadToken)}`);
    window.location.hash = `download/${encodeURIComponent(slug)}${
      queryParts.length ? `?${queryParts.join('&')}` : ''
    }`;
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

      {/* Minimal Brand-Aligned 3D Studio Entry Splash Transition */}
      {showSplash &&
        currentPage !== 'portfolio' &&
        currentPage !== 'black-friday' &&
        currentPage !== 'product' &&
        currentPage !== 'download' &&
        currentPage !== 'crm' && (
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
                  onOpenProductPage={handleOpenProductPage}
                  onOpenDownloadPreview={(slug) => handleOpenDownloadPage(slug, `PREVIEW-${Date.now()}`)}
                />
              )}

              {currentPage === 'black-friday' && (
                <BlackFridayCharactersPage
                  onNavigate={handleNavigate}
                  onRequestClick={handleOpenBriefing}
                />
              )}

              {currentPage === 'product' && (
                <ProductShowcasePage
                  productSlug={activeProductSlug}
                  onNavigate={handleNavigate}
                  onPaymentSuccess={handleOpenDownloadPage}
                />
              )}

              {currentPage === 'download' && (
                <ProductDownloadPage
                  productSlug={activeProductSlug}
                  orderId={activeOrderId}
                  downloadToken={activeDownloadToken}
                  ppCapture={activePpCapture}
                  onNavigate={handleNavigate}
                  onOpenProduct={handleOpenProductPage}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </Suspense>
      </main>

      {/* Studio Footer: Full footer on main pages, sleek minimal legitimacy bar on product & download pages */}
      {currentPage !== 'product' && currentPage !== 'download' ? (
        <Footer
          onNavigate={handleNavigate}
          onRequestClick={() => handleOpenBriefing()}
          onReplayIntro={() => {
            window.scrollTo({ top: 0, behavior: 'instant' });
            setShowSplash(true);
          }}
        />
      ) : (
        <footer className="relative z-10 border-t border-white/10 bg-[#08080a] text-[#8e8b9b]">
          <div className="max-w-[1600px] mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-[11px] font-mono">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => handleNavigate('home')}
                className="font-display text-xs font-extrabold tracking-tight text-[#fcfcfc] hover:text-white transition-colors cursor-pointer"
              >
                3D REQUESTS<span className="text-[#fe1e34]">.</span>
              </button>
              <span aria-hidden="true" className="text-white/20">·</span>
              <span>© {new Date().getFullYear()} 3D Requests Studio</span>
            </div>

            <nav aria-label="Minimal footer navigation" className="flex flex-wrap items-center gap-x-5 gap-y-1">
              <button
                type="button"
                onClick={() => handleNavigate('portfolio')}
                className="hover:text-[#fcfcfc] transition-colors cursor-pointer"
              >
                Portfolio
              </button>
              <button
                type="button"
                onClick={() => handleNavigate('about')}
                className="hover:text-[#fcfcfc] transition-colors cursor-pointer"
              >
                About
              </button>
              <button
                type="button"
                onClick={() => handleNavigate('contact')}
                className="hover:text-[#fcfcfc] transition-colors cursor-pointer"
              >
                Contact
              </button>
              <a
                href="mailto:info@3drequests.com"
                className="hover:text-[#fcfcfc] transition-colors"
              >
                info@3drequests.com
              </a>
            </nav>
          </div>
        </footer>
      )}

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
