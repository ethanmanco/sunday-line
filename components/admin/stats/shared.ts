/** Shapes and number formats shared by the admin stats page and its chart (13.20). */
import type { StatsGroup } from "@/lib/statsDates";

export type Group = StatsGroup;

export interface Bucket {
  day: string;
  signups: number;
  active: number;
  reviews: number;
  heads_ups: number;
  spots: number;
  messages: number;
  views: number;
  visits: number;
  /** A device's first visit ever (13.17). */
  new_visitors?: number;
  /** A device back on a later day, once a day (13.17). */
  returning_visitors?: number;
  /** By the hour: an hour later today, not yet happened (shown as no data). */
  future?: boolean;
}


export interface Stats {
  days: number;
  since: string;
  until: string;
  today: string;
  first_day: string;
  group: Group;
  previous_since: string;
  people: Record<
    "accounts" | "profiles" | "private_profiles" | "new_7d" | "new_period" | "active_today" | "active_7d" | "active_period"
    | "follows" | "vehicles" | "photos" | "push_people" | "push_devices",
    number
  >;
  traffic: {
    views_today: number;
    views_7d: number;
    views_period: number;
    visits_today: number;
    visits_7d: number;
    visits_period: number;
    member_visits_7d: number;
    new_visitors_period?: number;
    returning_visitors_period?: number;
    /** When new and returning visitors started (13.17). */
    visitors_since?: string | null;
    counting_since: string | null;
    pages: { page: string; views: number }[];
  };
  roads: {
    reviews: number;
    reviews_7d: number;
    roads_reviewed: number;
    speed_reports: number;
    checks_waiting: number;
    checks_accepted: number;
    most_viewed: { road_id: string; views: number }[];
    most_reviewed: { road_id: string; reviews: number }[];
  };
  spots: Record<"spots" | "public" | "waiting" | "scored_roads" | "heads_ups" | "heads_ups_live" | "heads_ups_7d", number>;
  groups: Record<
    "groups" | "public_groups" | "memberships" | "events_upcoming" | "events" | "rsvps" | "messages_7d" | "messages_period" | "chats_active_7d",
    number
  >;
  notifications: { sent_7d: number; pushed_7d: number };
  series: Bucket[];
  previous: Bucket[];
  contributors: { username: string; display_name: string; reviews: number; heads_ups: number; public_spots: number }[];
  makes: { make: string; count: number }[];
  /** When the hourly page-view count started (11.74), "YYYY-MM-DDTHH:00" Central. */
  hourly_since?: string | null;
}

/** Unique visitors from Vercel Web Analytics (11.68), through our admin-only route. */
export interface Visitors {
  configured: boolean;
  error?: string;
  keepDays?: number;
  since?: string;
  until?: string;
  visitors?: number;
  pageviews?: number;
  series?: { day: string; visitors: number; pageviews: number }[];
  referrers?: { name: string; visitors: number }[];
  devices?: { name: string; visitors: number }[];
  /** By country (two-letter codes); empty if Vercel didn't answer for them. Countries only, never closer. */
  countries?: { name: string; visitors: number }[];
}

export type Metric = Exclude<keyof Bucket, "day" | "future"> | "uniques";

/** "Distinct" metrics count people, so they can't be added up across days. */
export const METRICS: { key: Metric; label: string; distinct?: boolean }[] = [
  { key: "uniques", label: "Unique visitors", distinct: true },
  { key: "visits", label: "Visits" },
  { key: "new_visitors", label: "New visitors" },
  { key: "returning_visitors", label: "Returning visitors" },
  { key: "views", label: "Page views" },
  { key: "active", label: "Active members", distinct: true },
  { key: "signups", label: "New members" },
  { key: "reviews", label: "Road reviews" },
  { key: "heads_ups", label: "Heads-ups" },
  { key: "spots", label: "Spots saved" },
  { key: "messages", label: "Messages" },
];

export const num = new Intl.NumberFormat("en-US");
export const fmt = (n: number | null | undefined) => num.format(n ?? 0);
export const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
