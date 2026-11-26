// La LibrAIrie - Analytics dashboard, admins only (owner: Faiz). Placeholder until the page is built.
import PagePlaceholder from '../components/PagePlaceholder.jsx';

export default function Dashboard() {
  return (
    <PagePlaceholder
      title="Analytics dashboard"
      owner="Faiz"
      endpoints={['GET /api/metrics/summary?window=15m', 'GET /api/metrics/timeseries?window=15m&bucket=10s']}
    >
      Throughput, error rate and latency for every service, plus AI usage (requests, tokens, failures), with a chart that updates every few seconds.
    </PagePlaceholder>
  );
}
