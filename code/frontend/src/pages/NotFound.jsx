// La LibrAIrie - unknown routes (owner: Faiz)
import { Link } from 'react-router-dom';

export default function NotFound() {
  return (
    <div className="page">
      <h1 className="page-title">Page not found</h1>
      <p className="muted">That page isn't on our shelves.</p>
      <p><Link to="/">Back to Home</Link></p>
    </div>
  );
}
