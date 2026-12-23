import { useApi } from '@/components/hooks';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { useEffect, useState } from 'react';
import { useTimezone } from '@/components/hooks/useTimezone';

type Site = { id: string; name: string; domain: string | null };
type VisitRow = Site & { visits: number | null };

export function AllWebsiteVisits({ isPreview }: { isPreview?: boolean }) {
  const { get, useQuery } = useApi();
  const { timezone } = useTimezone();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const startAt = +fromZonedTime(`${formatInTimeZone(now, timezone, 'yyyy-MM')}-01T00:00:00`, timezone);
  const endAt = now;
  const { data, isLoading, error } = useQuery({
    queryKey: ['board:all-website-visits', startAt, endAt],
    queryFn: async () => {
      const sites: Site[] = [];
      let page = 1;
      let count = 0;
      do {
        const result = await get('/websites', { page, pageSize: 100, includeTeams: true });
        sites.push(...result.data);
        count = result.count;
        page += 1;
      } while (sites.length < count);
      const rows: VisitRow[] = [];
      for (let i = 0; i < sites.length; i += 8) {
        const batch = await Promise.all(sites.slice(i, i + 8).map(async site => {
          try {
            const stats = await get(`/websites/${site.id}/stats`, { startAt, endAt });
            return { ...site, visits: typeof stats.visits === 'number' ? stats.visits : null };
          } catch {
            return { ...site, visits: null };
          }
        }));
        rows.push(...batch);
      }
      return rows.sort((a, b) => (b.visits ?? -1) - (a.visits ?? -1));
    },
    enabled: !isPreview,
    refetchInterval: 60_000,
  });

  if (isPreview) return <p>Shows this month’s visits for all your websites.</p>;
  if (isLoading) return <p>Loading visits…</p>;
  if (error) return <p>Unable to load websites. Please try again.</p>;
  if (!data?.length) return <p>No websites found.</p>;

  const complete = data.every(row => row.visits !== null);
  return (
    <div style={{ overflow: 'auto', width: '100%' }}>
      <p>This month · {timezone}</p>
      <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
        <thead><tr><th style={{ padding: '10px 0' }}>Domain</th><th style={{ textAlign: 'right' }}>Visits</th></tr></thead>
        <tbody>
          {data.map(row => (
            <tr key={row.id} style={{ borderTop: '1px solid var(--base300, #ddd)' }}>
              <td style={{ padding: '10px 0' }}>{row.domain || row.name}</td>
              <td style={{ textAlign: 'right' }}>{row.visits === null ? 'Unavailable' : row.visits.toLocaleString()}</td>
            </tr>
          ))}
          <tr style={{ borderTop: '1px solid var(--base300, #ddd)', fontWeight: 700 }}>
            <td style={{ padding: '10px 0' }}>Total</td>
            <td style={{ textAlign: 'right' }}>{complete ? data.reduce((sum, row) => sum + row.visits!, 0).toLocaleString() : 'Unavailable'}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
