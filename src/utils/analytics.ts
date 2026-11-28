import type { PageType, ProjectItem } from '../types.ts';

export const GA_MEASUREMENT_ID = 'G-Q9VBX1C4QL';

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    [key: `ga-disable-${string}`]: boolean | undefined;
  }
}

const EXCLUDED_ROUTES = new Set(['crm', 'cms', 'admin']);

export function isExcludedAnalyticsRoute(page?: PageType | string | null): boolean {
  if (typeof page === 'string' && EXCLUDED_ROUTES.has(page.trim().toLowerCase())) {
    return true;
  }
  if (typeof window === 'undefined') return false;
  const hashRoute = (window.location.hash || '')
    .replace(/^[#/]+/, '')
    .split('?')[0]
    .replace(/\/+$/, '')
    .toLowerCase();
  const pathRoute = (window.location.pathname || '')
    .replace(/^\/+/, '')
    .split('/')[0]
    .toLowerCase();
  return EXCLUDED_ROUTES.has(hashRoute) || EXCLUDED_ROUTES.has(pathRoute);
}

export function syncAnalyticsOptOut(page: PageType): boolean {
  const excluded = isExcludedAnalyticsRoute(page);
  if (typeof window !== 'undefined') {
    window[`ga-disable-${GA_MEASUREMENT_ID}`] = excluded;
  }
  return excluded;
}

let lastTrackedPageKey = '';

export function trackPageView(params: {
  page: PageType;
  title: string;
  canonicalPath: string;
  sector?: string | null;
}): void {
  if (typeof window === 'undefined') return;
  if (syncAnalyticsOptOut(params.page)) return;
  if (typeof window.gtag !== 'function') return;

  const query =
    params.page === 'portfolio' && params.sector
      ? `?sector=${encodeURIComponent(params.sector)}`
      : '';
  const pagePath = `${params.canonicalPath}${query}`;
  const dedupeKey = `${pagePath}|${params.title}`;
  if (dedupeKey === lastTrackedPageKey) return;
  lastTrackedPageKey = dedupeKey;

  const pageLocation = `${window.location.origin}${pagePath}`;

  window.gtag('event', 'page_view', {
    send_to: GA_MEASUREMENT_ID,
    page_title: params.title,
    page_path: pagePath,
    page_location: pageLocation,
  });
}

export function trackPortfolioProjectView(
  project: ProjectItem,
  currentPage: PageType
): void {
  if (typeof window === 'undefined') return;
  if (syncAnalyticsOptOut(currentPage)) return;
  if (typeof window.gtag !== 'function') return;

  const slug = encodeURIComponent(project.id);
  const projectPath = `/portfolio/project/${slug}`;
  const projectTitle = `${project.title} — 3d requests Portfolio`;

  window.gtag('event', 'portfolio_project_view', {
    send_to: GA_MEASUREMENT_ID,
    project_id: project.id,
    project_title: project.title,
    project_category: project.categoryLabel || project.category,
    project_sector: project.category,
    source_page: currentPage,
  });

  window.gtag('event', 'page_view', {
    send_to: GA_MEASUREMENT_ID,
    page_title: projectTitle,
    page_path: projectPath,
    page_location: `${window.location.origin}${projectPath}`,
  });
}
