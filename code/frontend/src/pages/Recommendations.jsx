// La LibrAIrie - AI Recommendations page (owner: Jacob). Placeholder: replace this file with the real page.
import PagePlaceholder from '../components/PagePlaceholder.jsx';

export default function Recommendations() {
  return (
    <PagePlaceholder
      title="Ask the Concierge"
      owner="Jacob"
      endpoints={['POST /api/ai/concierge', 'GET /api/recommendations?status=proposed', 'PATCH /api/recommendations/{id}']}
    >
      Describe what you feel like reading and get AI picks, each with a reason tied to your history. Accept a pick onto a shelf or reject it.
    </PagePlaceholder>
  );
}
