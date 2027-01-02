"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { DemoRole } from "@/lib/constants";
import NotificationBell from "./NotificationBell";
import { MVP_MODE, roleHome } from "@/lib/mvp";
import { useShortlist } from "@/lib/shortlist";
import type { NavCounts } from "@/lib/nav-counts";

type NavItem = {
  id: string;
  label: string;
  path: string;
  icon: React.ReactNode;
};

function OOHLogo() {
  return (
    <svg width="120" height="28" viewBox="0 0 160 36" xmlns="http://www.w3.org/2000/svg">
      <rect x="0" y="2" width="28" height="18" rx="2" fill="#1B4F8A"/>
      <rect x="3" y="5" width="22" height="12" rx="1.5" fill="#0F172A"/>
      <rect x="10" y="20" width="2.5" height="6" fill="#1B4F8A"/>
      <rect x="15.5" y="20" width="2.5" height="6" fill="#1B4F8A"/>
      <rect x="34" y="6" width="24" height="16" rx="2" fill="#1B4F8A"/>
      <rect x="37" y="9" width="18" height="10" rx="1.5" fill="#0F172A"/>
      <rect x="42" y="22" width="2.5" height="6" fill="#1B4F8A"/>
      <rect x="47.5" y="22" width="2.5" height="6" fill="#1B4F8A"/>
      <rect x="64" y="2" width="4" height="28" rx="2" fill="#1B4F8A"/>
      <rect x="80" y="2" width="4" height="28" rx="2" fill="#1B4F8A"/>
      <rect x="64" y="13" width="20" height="4" rx="1" fill="#1B4F8A"/>
      <circle cx="88" cy="4" r="3" fill="#F59E0B"/>
      <text x="98" y="20" fontFamily="Georgia, serif" fontSize="18" fontWeight="700" fill="#F8FAFC" letterSpacing="-0.5">OOH</text>
      <text x="99" y="30" fontFamily="Arial, sans-serif" fontSize="6.5" fontWeight="400" fill="rgba(255,255,255,0.35)" letterSpacing="3">PLATFORM</text>
    </svg>
  );
}

function Icon({ path }: { path: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d={path} />
    </svg>
  );
}

const agencyNav: NavItem[] = [
  { id: "dashboard",     label: "Dashboard",    path: "/dashboard/agency",                  icon: <Icon path="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M9 22V12h6v10" /> },
  { id: "marketplace",  label: "Find Boards",  path: "/dashboard/agency/marketplace",      icon: <Icon path="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z M12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6z" /> },
  { id: "requests",     label: "My Requests",  path: "/dashboard/agency/requests",         icon: <Icon path="M22 2 11 13 M22 2l-7 20-4-9-9-4z" /> },
  { id: "campaigns",    label: "Campaigns",    path: "/dashboard/agency/campaigns",       icon: <Icon path="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2 M9 5a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2 M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2" /> },
  { id: "boards-map",   label: "Boards Map",   path: "/dashboard/agency/boards-map",       icon: <Icon path="M1 6l7-4 8 4 7-4v16l-7 4-8-4-7 4V6 M8 2v16 M16 6v16" /> },
  { id: "boards",       label: "Board Inventory", path: "/dashboard/agency/boards",        icon: <Icon path="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M9 22V12h6v10" /> },
  { id: "planner",     label: "Campaign Planner", path: "/dashboard/agency/campaign-planner", icon: <Icon path="M12 20h9 M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" /> },
  { id: "negotiations",label: "Negotiations", path: "/dashboard/agency/negotiations", icon: <Icon path="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /> },
  { id: "compliance",  label: "Compliance",   path: "/dashboard/agency/compliance",   icon: <Icon path="M9 11l3 3L22 4 M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /> },
  { id: "availability", label: "Availability",  path: "/dashboard/agency/availability", icon: <Icon path="M8 2v4 M16 2v4 M3 10h18 M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" /> },
  { id: "creatives",   label: "Creatives",    path: "/dashboard/agency/creatives",    icon: <Icon path="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" /> },
  { id: "audience",    label: "Audience",     path: "/dashboard/agency/audience",     icon: <Icon path="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2 M23 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75" /> },
  { id: "invoices",    label: "Invoices",     path: "/dashboard/agency/invoices",     icon: <Icon path="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M16 13H8 M16 17H8 M10 9H8" /> },
  { id: "reports",          label: "Reports",          path: "/dashboard/agency/reports",           icon: <Icon path="M18 20V10 M12 20V4 M6 20v-6" /> },
  { id: "rate-intelligence", label: "Rate Intel",       path: "/dashboard/agency/rate-intelligence", icon: <Icon path="M22 12 18 12 15 21 9 3 6 12 2 12" /> },
  { id: "availability-requests", label: "Avail. Requests", path: "/dashboard/agency/availability-requests", icon: <Icon path="M22 2 11 13 M22 2l-7 20-4-9-9-4z" /> },
  { id: "media-partners", label: "Media Partners", path: "/dashboard/agency/media-partners", icon: <Icon path="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M23 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75" /> },
  { id: "makegoods", label: "Makegoods", path: "/dashboard/agency/makegoods", icon: <Icon path="M20 12v10H4V12 M2 7h20v5H2z M12 22V7" /> },
  { id: "board-claims", label: "Board Claims", path: "/dashboard/agency/board-claims", icon: <Icon path="M9 11l3 3L22 4 M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /> },
  { id: "budget-estimator", label: "Budget Estimator", path: "/dashboard/agency/budget-estimator",  icon: <Icon path="M4 2h16v20H4z M8 6h8 M8 11h2 M14 11h2 M8 15h2 M14 15h2" /> },
  { id: "settings",         label: "Settings",         path: "/dashboard/settings",                 icon: <Icon path="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /> },
];

const clientNav: NavItem[] = [
  { id: "home",        label: "Home",         path: "/dashboard/client",                  icon: <Icon path="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M9 22V12h6v10" /> },
  { id: "plan",        label: "Proposals",    path: "/dashboard/client?tab=plan",         icon: <Icon path="M9 11l3 3L22 4 M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /> },
  { id: "boards",      label: "Boards",       path: "/dashboard/client?tab=board-status", icon: <Icon path="M1 6l7-4 8 4 7-4v16l-7 4-8-4-7 4V6 M8 2v16 M16 6v16" /> },
  { id: "map",         label: "Map",          path: "/dashboard/client?tab=map",          icon: <Icon path="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z M12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6z" /> },
  { id: "compliance",  label: "Compliance",   path: "/dashboard/client?tab=compliance",   icon: <Icon path="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M16 13H8 M16 17H8 M10 9H8" /> },
  { id: "performance", label: "Performance",  path: "/dashboard/client?tab=impressions",  icon: <Icon path="M18 20V10 M12 20V4 M6 20v-6" /> },
  { id: "billing",     label: "Billing",      path: "/dashboard/client?tab=billing",      icon: <Icon path="M12 1v22 M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" /> },
  { id: "settings",    label: "Settings",     path: "/dashboard/settings",                icon: <Icon path="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /> },
];

const ownerNav: NavItem[] = [
  { id: "my-boards",     label: "My Boards",     path: "/dashboard/owner",                     icon: <Icon path="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M9 22V12h6v10" /> },
  { id: "post-board",   label: "Post a Board",  path: "/dashboard/owner/post-board",          icon: <Icon path="M12 5v14 M5 12h14" /> },
  { id: "import-boards", label: "Import Boards", path: "/dashboard/owner/import-boards",       icon: <Icon path="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M17 8l-5-5-5 5 M12 3v12" /> },
  { id: "bookings",      label: "Bookings",       path: "/dashboard/owner?tab=bookings",        icon: <Icon path="M8 6h13 M8 12h13 M8 18h13 M3 6h.01 M3 12h.01 M3 18h.01" /> },
  { id: "calendar",      label: "Calendar",       path: "/dashboard/owner?tab=calendar",        icon: <Icon path="M8 2v4 M16 2v4 M3 10h18 M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" /> },
  { id: "negotiations",  label: "Negotiations",   path: "/dashboard/owner/negotiations",        icon: <Icon path="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /> },
  { id: "availability-requests", label: "Avail. Requests", path: "/dashboard/owner/availability-requests", icon: <Icon path="M22 2 11 13 M22 2l-7 20-4-9-9-4z" /> },
  { id: "team",          label: "Team & Targets", path: "/dashboard/owner/team",                 icon: <Icon path="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M23 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75" /> },
  { id: "rate-cards",    label: "Rates & Assignment", path: "/dashboard/owner/rate-cards",       icon: <Icon path="M12 1v22 M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" /> },
  { id: "share-links",   label: "Share Links",    path: "/dashboard/marketer/share-links",       icon: <Icon path="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8 M16 6l-4-4-4 4 M12 2v13" /> },
  { id: "quick-add",    label: "Quick Add Board", path: "/dashboard/owner/quick-add",              icon: <Icon path="M12 5v14 M5 12h14" /> },
  { id: "makegoods", label: "Makegoods", path: "/dashboard/owner/makegoods", icon: <Icon path="M20 12v10H4V12 M2 7h20v5H2z M12 22V7" /> },
  { id: "claim-boards", label: "Claim Boards",   path: "/dashboard/owner/claim-boards",           icon: <Icon path="M9 11l3 3L22 4 M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /> },
  { id: "agent-requests", label: "Agent Requests", path: "/dashboard/owner/agent-authorizations", icon: <Icon path="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2 M23 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75" /> },
  { id: "earnings",      label: "Earnings",       path: "/dashboard/owner?tab=earnings",        icon: <Icon path="M12 1v22 M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" /> },
  { id: "analytics",     label: "Analytics",      path: "/dashboard/owner?tab=analytics",       icon: <Icon path="M18 20V10 M12 20V4 M6 20v-6" /> },
  { id: "rate-card",     label: "Rate Card",      path: "/dashboard/owner?tab=rate-card",       icon: <Icon path="M22 12 18 12 15 21 9 3 6 12 2 12" /> },
  { id: "invoices",      label: "Invoices",       path: "/dashboard/owner?tab=invoices",        icon: <Icon path="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M16 13H8 M16 17H8 M10 9H8" /> },
  { id: "settings",      label: "Settings",       path: "/dashboard/settings",                  icon: <Icon path="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /> },
];

const agentNav: NavItem[] = [
  { id: "claims",   label: "My Claims",   path: "/dashboard/agent",                icon: <Icon path="M9 11l3 3L22 4 M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /> },
  { id: "claim-new",label: "Claim a Board", path: "/dashboard/agent?tab=claim",     icon: <Icon path="M12 5v14 M5 12h14" /> },
  { id: "listings", label: "My Listings", path: "/dashboard/agent?tab=listings",   icon: <Icon path="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M9 22V12h6v10" /> },
  { id: "settings", label: "Settings",    path: "/dashboard/settings",             icon: <Icon path="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /> },
];

// Owner's sales staff. Team admins also get the owner's team and rate pages.
const marketerNav: NavItem[] = [
  { id: "my-desk",      label: "My Desk",        path: "/dashboard/marketer",                      icon: <Icon path="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M9 22V12h6v10" /> },
  { id: "makegoods",    label: "Makegoods",      path: "/dashboard/owner/makegoods",               icon: <Icon path="M20 12v10H4V12 M2 7h20v5H2z M12 22V7" /> },
  { id: "share-links",  label: "Share Links",    path: "/dashboard/marketer/share-links",          icon: <Icon path="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8 M16 6l-4-4-4 4 M12 2v13" /> },
  { id: "quick-add",    label: "Quick Add Board", path: "/dashboard/owner/quick-add",              icon: <Icon path="M12 5v14 M5 12h14" /> },
  { id: "availability-requests", label: "Avail. Requests", path: "/dashboard/owner/availability-requests", icon: <Icon path="M22 2 11 13 M22 2l-7 20-4-9-9-4z" /> },
  { id: "settings",     label: "Settings",       path: "/dashboard/settings",                      icon: <Icon path="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" /> },
];

const adminNav: NavItem[] = [
  { id: "overview",   label: "Overview",        path: "/dashboard/admin",                      icon: <Icon path="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M9 22V12h6v10" /> },
  { id: "requests",   label: "Requests",         path: "/dashboard/admin/requests",             icon: <Icon path="M22 12h-6l-2 3h-4l-2-3H2 M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" /> },
  { id: "quotations", label: "Quotations",       path: "/dashboard/admin/quotations",           icon: <Icon path="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M9 13h6 M9 17h4" /> },
  { id: "checking",   label: "Needs Checking",   path: "/dashboard/admin/needs-checking",       icon: <Icon path="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M12 6v6l4 2" /> },
  { id: "campaigns",  label: "Campaigns",        path: "/dashboard/admin/campaigns",            icon: <Icon path="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" /> },
  { id: "health",     label: "System Health",    path: "/dashboard/admin/health",               icon: <Icon path="M22 12h-4l-3 9L9 3l-3 9H2" /> },
  { id: "owners",     label: "Media Owners",     path: "/dashboard/admin/owners",               icon: <Icon path="M3 21h18 M5 21V7l7-4 7 4v14 M9 21v-6h6v6 M9 10h.01 M15 10h.01" /> },
  { id: "launch",     label: "Launch-ready",     path: "/dashboard/admin/launch-ready",         icon: <Icon path="M22 11.08V12a10 10 0 1 1-5.93-9.14 M22 4L12 14.01l-3-3" /> },
  { id: "claims",     label: "Board Claims",     path: "/dashboard/admin/claims",               icon: <Icon path="M9 11l3 3L22 4 M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /> },
  { id: "inventory",  label: "Board Inventory",  path: "/dashboard/admin?tab=inventory",        icon: <Icon path="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M9 22V12h6v10" /> },
  { id: "add-board",  label: "Add a Board",      path: "/dashboard/admin/post-board",           icon: <Icon path="M12 5v14 M5 12h14" /> },
  { id: "import",     label: "Import Boards",    path: "/dashboard/admin/import-boards",        icon: <Icon path="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M17 8l-5-5-5 5 M12 3v12" /> },
  { id: "bookings",   label: "All Bookings",     path: "/dashboard/admin?tab=bookings",         icon: <Icon path="M8 6h13 M8 12h13 M8 18h13 M3 6h.01 M3 12h.01 M3 18h.01" /> },
  { id: "users",      label: "Users",            path: "/dashboard/admin?tab=users",            icon: <Icon path="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2 M23 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75" /> },
  { id: "compliance", label: "Compliance Flags", path: "/dashboard/admin?tab=compliance",       icon: <Icon path="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z M12 9v4 M12 17h.01" /> },
  { id: "revenue",    label: "Revenue",          path: "/dashboard/admin?tab=revenue",          icon: <Icon path="M12 1v22 M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" /> },
  { id: "agent-conflicts", label: "Agent Conflicts", path: "/dashboard/admin?tab=agent-conflicts", icon: <Icon path="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z M12 9v4 M12 17h.01" /> },
  { id: "settings",   label: "Settings",         path: "/dashboard/settings",                   icon: <Icon path="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /> },
];

const navByRole: Record<DemoRole, NavItem[]> = {
  agency: agencyNav,
  client: clientNav,
  owner: ownerNav,
  admin: adminNav,
  agent: agentNav,
  marketer: marketerNav,
};

// MVP launch mode (src/lib/mvp.ts): short menus built around what needs
// doing. One main action button, the pages people use every week (with a
// count of what is waiting), and Settings at the bottom. Every page keeps
// its address; only the menus change.
type MenuItem = NavItem & {
  /** Which number from useNavCounts (or the shortlist) shows beside it. */
  count?: keyof NavCounts | 'shortlist';
  /** Other paths that count as this item (e.g. a deal opened from a request). */
  also?: string[];
};
type Menu = {
  action?: MenuItem;
  sections: { title?: string; items: MenuItem[] }[];
  footer: MenuItem[];
  /** Phone bottom bar: item ids in order ("action" = the action button). None = no bar. */
  tabs?: string[];
};

const ICON = {
  inbox: "M22 12h-6l-2 3h-4l-2-3H2 M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z",
  board: "M3 4h18v11H3z M8 15v5 M16 15v5",
  chat: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
  plus: "M12 5v14 M5 12h14",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z M21 21l-4.35-4.35",
  star: "M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z",
};
const item = (id: string, label: string, path: string, icon: string, extra: Partial<MenuItem> = {}): MenuItem =>
  ({ id, label, path, icon: <Icon path={icon} />, ...extra });
const byId = (nav: NavItem[], id: string, extra: Partial<MenuItem> = {}): MenuItem => ({ ...nav.find(i => i.id === id)!, ...extra });
const SETTINGS = byId(agencyNav, "settings");

const mvpMenus: Partial<Record<DemoRole, Menu>> = {
  owner: {
    action: item("add", "Add boards", "/dashboard/owner/add-boards", ICON.plus, {
      also: ["/dashboard/owner/post-board", "/dashboard/owner/import-boards", "/dashboard/owner/claim-boards"],
    }),
    sections: [{ items: [
      item("requests", "Requests", "/dashboard/owner/availability-requests", ICON.inbox, { count: "ownerRequests" }),
      item("my-boards", "My boards", "/dashboard/owner", ICON.board, { also: ["/dashboard/owner/share"] }),
      item("deals", "Deals", "/dashboard/owner/negotiations", ICON.chat),
    ] }],
    footer: [SETTINGS],
    tabs: ["requests", "my-boards", "action", "deals"],
  },
  agency: {
    action: item("find", "Find boards", "/marketplace", ICON.search),
    sections: [{ items: [
      item("requests", "My requests", "/dashboard/agency/requests", ICON.inbox, { count: "buyerYourMove", also: ["/dashboard/agency/negotiations"] }),
      item("shortlist", "Shortlist", "/shortlist", ICON.star, { count: "shortlist" }),
    ] }],
    footer: [SETTINGS],
    tabs: ["action", "requests", "shortlist"],
  },
  admin: {
    action: item("add", "Add boards", "/dashboard/admin/add-boards", ICON.plus, {
      also: ["/dashboard/admin/post-board", "/dashboard/admin/import-boards"],
    }),
    sections: [
      { title: "To do", items: [
        byId(adminNav, "requests", { count: "adminRequests" }),
        byId(adminNav, "quotations", { count: "adminQuotations" }),
        byId(adminNav, "campaigns"),
        byId(adminNav, "checking", { count: "adminChecking" }),
        byId(adminNav, "claims", { count: "adminClaims" }),
      ] },
      { title: "Boards", items: [
        byId(adminNav, "inventory", { label: "All boards" }),
        byId(adminNav, "owners"),
        byId(adminNav, "launch"),
      ] },
      { title: "Platform", items: [
        byId(adminNav, "overview"),
        byId(adminNav, "users"),
        byId(adminNav, "health"),
      ] },
    ],
    footer: [SETTINGS],
  },
};

/** The launch menu for a role, or null outside MVP mode / for other roles. */
export function mvpMenu(role: DemoRole): Menu | null {
  return (MVP_MODE && mvpMenus[role]) || null;
}

/** Is this menu item the page being shown? */
export function isItemActive(item: MenuItem, role: DemoRole, pathname: string, currentTab: string | null) {
  if (item.also?.some(p => pathname.startsWith(p))) return true;
  const [itemPath, itemQuery] = item.path.split('?');
  // Tab-based item (has query string) — match both path and tab param
  if (itemQuery) return pathname === itemPath && currentTab === new URLSearchParams(itemQuery).get('tab');
  // Role root item (e.g. /dashboard/owner) — active only when no tab is active
  if (itemPath === `/dashboard/${role}`) return pathname === itemPath && !currentTab;
  // Sub-page (e.g. /dashboard/agency/campaigns) — startsWith match
  return pathname.startsWith(itemPath);
}

/** The number to show beside a menu item; null when there is nothing waiting. */
function countOf(item: MenuItem, counts: NavCounts, shortlist: number): number | null {
  const c = item.count === 'shortlist' ? shortlist : item.count ? counts[item.count] : undefined;
  return c ? c : null;
}

type Props = {
  role: DemoRole;
  userName: string;
  roleLabel: string;
  onLogout: () => void;
  isOpen?: boolean;
  onClose?: () => void;
  counts?: NavCounts;
};

function CountPill({ n }: { n: number }) {
  return (
    <span aria-label={`${n} waiting`} style={{
      background: "#F59E0B", color: "#0B1A2E", fontSize: "0.6875rem", fontWeight: 700,
      borderRadius: 999, padding: "1px 7px", minWidth: 18, textAlign: "center", flexShrink: 0,
    }}>{n > 99 ? "99+" : n}</span>
  );
}

function MenuLink({ item, active, count, onClose }: { item: NavItem; active: boolean; count?: number | null; onClose?: () => void }) {
  return (
    <Link
      href={item.path}
      onClick={onClose}
      aria-current={active ? "page" : undefined}
      style={{
        display: "flex",
        alignItems: "center",
        gap: "10px",
        padding: "9px 10px 9px 12px",
        borderRadius: "9px",
        marginBottom: "2px",
        textDecoration: "none",
        background: active
          ? "linear-gradient(90deg, rgba(27,79,138,0.55) 0%, rgba(27,79,138,0.28) 100%)"
          : "transparent",
        borderLeft: active ? "2px solid #3B82F6" : "2px solid transparent",
        boxShadow: active ? "0 2px 12px rgba(27,79,138,0.25), inset 0 0 12px rgba(59,130,246,0.06)" : "none",
        transition: "all 0.18s ease",
        backdropFilter: active ? "blur(8px)" : "none",
      }}
      onMouseEnter={e => { if (!active) { (e.currentTarget as HTMLElement).style.background = "rgba(255,255,255,0.05)"; (e.currentTarget as HTMLElement).style.borderLeft = "2px solid rgba(255,255,255,0.1)"; } }}
      onMouseLeave={e => { if (!active) { (e.currentTarget as HTMLElement).style.background = "transparent"; (e.currentTarget as HTMLElement).style.borderLeft = "2px solid transparent"; } }}
    >
      <span style={{ color: active ? "#60A5FA" : "rgba(255,255,255,0.5)", flexShrink: 0, display: "flex", filter: active ? "drop-shadow(0 0 6px rgba(96,165,250,0.6))" : "none", transition: "filter 0.2s" }}>
        {item.icon}
      </span>
      <span style={{
        fontSize: "0.8125rem",
        fontWeight: active ? 600 : 400,
        color: active ? "#F8FAFC" : "rgba(255,255,255,0.68)",
        flex: 1,
        letterSpacing: active ? "-0.01em" : "0",
      }}>
        {item.label}
      </span>
      {count ? <CountPill n={count} /> : active && (
        <span className="pulse-glow" style={{ width: 6, height: 6, borderRadius: "50%", background: "#F59E0B", flexShrink: 0, boxShadow: "0 0 6px rgba(245,158,11,0.6)" }} />
      )}
    </Link>
  );
}

export function Sidebar({ role, userName, roleLabel, onLogout, isOpen, onClose, counts = {} }: Props) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentTab = searchParams.get('tab');
  const shortlist = useShortlist().length;
  const menu = mvpMenu(role);
  const sections: { title?: string; items: MenuItem[] }[] = menu ? menu.sections : [{ items: navByRole[role] }];
  const active = (it: MenuItem) => isItemActive(it, role, pathname, currentTab);

  const initials = (userName || '').split(" ").map(n => n[0] || '').join("").slice(0, 2).toUpperCase();

  return (
    <aside className={`ooh-sidebar${isOpen ? ' sidebar-open' : ''}`} style={{
      width: 240,
      background: "linear-gradient(180deg, #0A1628 0%, #0D1B2E 60%, #0A1628 100%)",
      display: "flex",
      flexDirection: "column",
      height: "100vh",
      flexShrink: 0,
      overflow: "hidden",
      position: "relative",
    }}>
      {/* Ambient glow orb top-right */}
      <div style={{
        position: "absolute", top: -60, right: -60, width: 200, height: 200,
        background: "radial-gradient(circle, rgba(27,79,138,0.18) 0%, transparent 70%)",
        pointerEvents: "none",
      }} />
      {/* Mobile close button */}
      <button
        className="sidebar-close-btn"
        onClick={onClose}
        aria-label="Close menu"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
          <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
        </svg>
      </button>

      {/* Logo */}
      <div style={{ padding: "20px 16px 16px", borderBottom: "1px solid rgba(255,255,255,0.07)" }}>
        <Link href={roleHome(role)} aria-label="Home" style={{ display: "inline-block" }}>
          <OOHLogo />
        </Link>
      </div>

      {/* Nav */}
      <nav aria-label="Main menu" style={{ flex: 1, padding: "12px 8px", overflowY: "auto" }}>
        {menu?.action && (
          <Link
            href={menu.action.path}
            onClick={onClose}
            aria-current={active(menu.action) ? "page" : undefined}
            style={{
              display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
              minHeight: 42, margin: "2px 4px 12px", borderRadius: 10,
              background: "#F59E0B", color: "#0B1A2E", fontWeight: 700, fontSize: "0.8125rem",
              textDecoration: "none",
              boxShadow: active(menu.action) ? "0 0 0 2px #0A1628, 0 0 0 4px #FCD34D" : "0 2px 10px rgba(245,158,11,0.25)",
            }}
          >
            <span style={{ display: "flex" }}>{menu.action.icon}</span>
            {menu.action.label}
          </Link>
        )}
        {sections.map((sec, i) => (
          <div key={sec.title ?? i} style={{ marginBottom: sec.title ? 6 : 0 }}>
            {sec.title && (
              <p style={{ margin: i === 0 ? "2px 12px 6px" : "12px 12px 6px", fontSize: "0.625rem", fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: "rgba(255,255,255,0.5)" }}>
                {sec.title}
              </p>
            )}
            {sec.items.map(it => (
              <MenuLink key={it.id} item={it} active={active(it)} count={countOf(it, counts, shortlist)} onClose={onClose} />
            ))}
          </div>
        ))}
      </nav>

      {menu && menu.footer.length > 0 && (
        <div style={{ padding: "0 8px 6px" }}>
          {menu.footer.map(it => <MenuLink key={it.id} item={it} active={active(it)} onClose={onClose} />)}
        </div>
      )}

      {/* Divider */}
      <div style={{ height: 1, background: "rgba(255,255,255,0.07)", margin: "0 16px" }} />

      {/* User + logout */}
      <div style={{ padding: "14px 12px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <div style={{
            width: 32, height: 32, borderRadius: "50%",
            background: "linear-gradient(135deg, #1B4F8A, #2563EB)",
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: "11px", fontWeight: 700, color: "#fff",
            flexShrink: 0,
            boxShadow: "0 0 0 2px rgba(59,130,246,0.3), 0 0 12px rgba(27,79,138,0.4)",
          }}>
            {initials}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <p style={{ fontSize: "0.75rem", fontWeight: 600, color: "rgba(255,255,255,0.85)", margin: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {userName}
            </p>
            <p style={{ fontSize: "0.6875rem", color: "rgba(255,255,255,0.35)", margin: 0 }}>
              {roleLabel}
            </p>
          </div>
          <NotificationBell role={role} />
          <button
            onClick={onLogout}
            title="Logout"
            style={{
              background: "none", border: "none", cursor: "pointer",
              color: "rgba(255,255,255,0.3)", padding: "4px",
              borderRadius: "6px", display: "flex", alignItems: "center",
              transition: "color 0.15s",
            }}
            onMouseEnter={e => (e.currentTarget.style.color = "rgba(255,255,255,0.7)")}
            onMouseLeave={e => (e.currentTarget.style.color = "rgba(255,255,255,0.3)")}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
              <polyline points="16 17 21 12 16 7"/>
              <line x1="21" y1="12" x2="9" y2="12"/>
            </svg>
          </button>
        </div>
      </div>
    </aside>
  );
}
/**
 * Phone bottom bar (launch mode, owners and buyers): the same items as the
 * menu, always in reach of a thumb. Settings and sign-out stay in the menu
 * behind the top bar's button. Hidden above 768px by globals.css.
 */
// Shown only on phones (≤ 768px), where the side menu becomes a drawer.
const TABBAR_CSS = `
.mobile-tabbar { display: none; }
@media (max-width: 768px) {
  .mobile-tabbar {
    display: grid; position: fixed; left: 0; right: 0; bottom: 0; z-index: 150;
    background: #fff; border-top: 1px solid #E2E8F0;
    padding: 4px 4px calc(6px + env(safe-area-inset-bottom));
    box-shadow: 0 -4px 16px rgba(15,23,42,0.06);
  }
  .mtb-item {
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px;
    min-height: 52px; text-decoration: none; color: #475569; font-size: 0.6875rem; font-weight: 500;
    border-radius: 10px;
  }
  .mtb-item.on { color: #1B4F8A; font-weight: 700; }
  .mtb-item:focus-visible { outline: 2px solid #1B4F8A; outline-offset: -2px; }
  .mtb-ico { position: relative; display: flex; }
  .mtb-ico svg { width: 22px; height: 22px; }
  .mtb-item.act .mtb-ico { width: 34px; height: 34px; border-radius: 50%; background: #F59E0B; color: #0B1A2E; align-items: center; justify-content: center; }
  .mtb-item.act .mtb-ico svg { width: 18px; height: 18px; }
  .mtb-item.act { color: #92400E; font-weight: 700; }
  .mtb-count {
    position: absolute; top: -6px; left: 14px; background: #F59E0B; color: #0B1A2E;
    font-size: 0.625rem; font-weight: 800; border-radius: 999px; padding: 1px 5px; line-height: 1.3;
  }
  .ooh-main.has-tabbar { padding-bottom: calc(84px + env(safe-area-inset-bottom)) !important; }
}
`;

export function MobileTabBar({ role, counts = {} }: { role: DemoRole; counts?: NavCounts }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const shortlist = useShortlist().length;
  const menu = mvpMenu(role);
  if (!menu?.tabs) return null;
  const all = menu.sections.flatMap(s => s.items);
  const tabs = menu.tabs.flatMap(id => {
    const it = id === 'action' ? menu.action : all.find(i => i.id === id);
    return it ? [{ it, isAction: id === 'action' }] : [];
  });
  return (
    <>
    <style>{TABBAR_CSS}</style>
    <nav className="mobile-tabbar" aria-label="Main menu" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
      {tabs.map(({ it, isAction }) => {
        const on = isItemActive(it, role, pathname, searchParams.get('tab'));
        const count = countOf(it, counts, shortlist);
        return (
          <Link key={it.id} href={it.path} aria-current={on ? 'page' : undefined} className={`mtb-item${on ? ' on' : ''}${isAction ? ' act' : ''}`}>
            <span className="mtb-ico">{it.icon}{count ? <span className="mtb-count" aria-label={`${count} waiting`}>{count > 99 ? '99+' : count}</span> : null}</span>
            <span className="mtb-label">{isAction ? it.label.split(' ')[0] : it.label}</span>
          </Link>
        );
      })}
    </nav>
    </>
  );
}
