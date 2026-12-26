import { useApi } from '@/components/hooks';
import { useTimezone } from '@/components/hooks/useTimezone';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { useEffect, useState } from 'react';

type Site = { id: string; name: string; domain: string | null };
type VisitRow = Site & { monthly: number | null; daily: number | null; trend: (number | null)[] };
type Day = { label: string; start: number; end: number };

function getDays(now: number, timezone: string): Day[] {
  const today = formatInTimeZone(now, timezone, 'yyyy-MM-dd');
  const calendarDate = new Date(`${today}T12:00:00Z`);
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(calendarDate);
    date.setUTCDate(date.getUTCDate() - (6 - index));
    const day = date.toISOString().slice(0, 10);
    const next = new Date(date);
    next.setUTCDate(next.getUTCDate() + 1);
    return {
      label: day,
      start: +fromZonedTime(`${day}T00:00:00`, timezone),
      end: Math.min(now, +fromZonedTime(`${next.toISOString().slice(0, 10)}T00:00:00`, timezone) - 1),
    };
  });
}

function isOnlyFansSite(site: Site) {
  return (site.domain || '').toLowerCase().replace(/^www\./, '').split('.')[0].startsWith('onlyfans');
}

export function AllWebsiteVisits({ isPreview }: { isPreview?: boolean }) {
  const { get, useQuery } = useApi();
  const { timezone } = useTimezone();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 300_000);
    return () => clearInterval(timer);
  }, []);
  const startAt = +fromZonedTime(`${formatInTimeZone(now, timezone, 'yyyy-MM')}-01T00:00:00`, timezone);
  const days = getDays(now, timezone);
  const { data, isLoading, error } = useQuery({
    queryKey: ['board:onlyfans-visits', startAt, now, timezone],
    queryFn: async () => {
      const sites: Site[] = [];
      let page = 1;
      let count = 0;
      do {
        const result = await get('/websites', { page, pageSize: 100, includeTeams: true });
        if (!result.data.length && sites.length < result.count) throw new Error('Incomplete website list');
        sites.push(...result.data);
        count = result.count;
        page += 1;
      } while (sites.length < count);
      const selected = sites.filter(isOnlyFansSite);
      const rows: VisitRow[] = [];
      const visits = async (id: string, start: number, end: number): Promise<number | null> => {
        try {
          const stats = await get(`/websites/${id}/stats`, { startAt: start, endAt: end });
          return typeof stats.visits === 'number' ? stats.visits : null;
        } catch {
          return null;
        }
      };
      for (let i = 0; i < selected.length; i += 4) {
        const batch = await Promise.all(selected.slice(i, i + 4).map(async site => {
          const monthly = await visits(site.id, startAt, now);
          const daily = await visits(site.id, now - 24 * 60 * 60 * 1000, now);
          const trend: (number | null)[] = [];
          for (const day of days) trend.push(await visits(site.id, day.start, day.end));
          return { ...site, monthly, daily, trend };
        }));
        rows.push(...batch);
      }
      return rows.sort((a, b) => (b.monthly ?? -1) - (a.monthly ?? -1));
    },
    enabled: !isPreview,
    refetchInterval: 300_000,
  });

  if (isPreview) return <p>Shows OnlyFans website visits and their seven-day trend.</p>;
  if (isLoading) return <p>Loading visits and the seven-day trend…</p>;
  if (error) return <p>Unable to load websites. Please try again.</p>;
  if (!data?.length) return <p>No OnlyFans websites found.</p>;

  const total = (key: 'monthly' | 'daily') => data.every(row => row[key] !== null)
    ? data.reduce((sum, row) => sum + row[key]!, 0).toLocaleString() : 'Unavailable';
  const trendAvailable = data.every(row => row.trend.every(value => value !== null));
  const totals = days.map((_, index) => data.reduce((sum, row) => sum + (row.trend[index] ?? 0), 0));
  const max = Math.max(1, ...totals);
  const comparison = totals[5] - totals[4];
  const direction = comparison > 0 ? 'Up' : comparison < 0 ? 'Down' : 'Unchanged';
  const number = (value: number | null) => value === null ? 'Unavailable' : value.toLocaleString();

  return (
    <div style={{ overflow: 'auto', width: '100%' }}>
      <p>OnlyFans websites · {timezone} · Updates every 5 minutes</p>
      <h3>Visits over the last 7 days</h3>
      {trendAvailable ? (
        <>
          <p>{direction} {comparison === 0 ? '' : `${Math.abs(comparison).toLocaleString()} visits`} yesterday compared with the day before. Today is still in progress.</p>
          <div role="img" aria-label={`Daily visits: ${days.map((day, i) => `${day.label}: ${totals[i]}`).join(', ')}. Today is incomplete.`} style={{ display: 'flex', alignItems: 'end', gap: 12, height: 150, margin: '18px 0 32px' }}>
            {days.map((day, i) => (
              <div key={day.label} title={`${day.label}: ${totals[i]} visits${i === 6 ? ' (so far)' : ''}`} style={{ flex: 1, minWidth: 42, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'end', alignItems: 'center', gap: 4 }}>
                <span style={{ fontSize: 12 }}>{totals[i].toLocaleString()}</span>
                <div style={{ width: '75%', maxWidth: 48, minHeight: 2, height: `${Math.max(2, (totals[i] / max) * 100)}px`, background: i === 6 ? '#94a3b8' : '#3b82f6', borderRadius: '4px 4px 0 0' }} />
                <span style={{ fontSize: 11, whiteSpace: 'nowrap' }}>{day.label.slice(5)}{i === 6 ? '*' : ''}</span>
              </div>
            ))}
          </div>
        </>
      ) : <p>The seven-day trend is temporarily unavailable.</p>}
      <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: 420 }}>
        <thead><tr><th style={{ padding: '10px 0' }}>Domain</th><th style={{ textAlign: 'right' }}>This month</th><th style={{ textAlign: 'right' }}>Last 24 hours</th></tr></thead>
        <tbody>
          {data.map(row => (
            <tr key={row.id} style={{ borderTop: '1px solid var(--base300, #ddd)' }}>
              <td style={{ padding: '10px 0' }}>{row.domain || row.name}</td>
              <td style={{ textAlign: 'right' }}>{number(row.monthly)}</td>
              <td style={{ textAlign: 'right' }}>{number(row.daily)}</td>
            </tr>
          ))}
          <tr style={{ borderTop: '1px solid var(--base300, #ddd)', fontWeight: 700 }}>
            <td style={{ padding: '10px 0' }}>Total</td>
            <td style={{ textAlign: 'right' }}>{total('monthly')}</td>
            <td style={{ textAlign: 'right' }}>{total('daily')}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
