// La LibrAIrie - Home page (owner: Faiz)
import { Link } from 'react-router-dom';
import { Brand } from '../components/Layout.jsx';
import { useAuth } from '../lib/auth.jsx';

const FEATURES = [
  { to: '/search', title: 'Search books', text: 'Find any book in Open Library and see its details.' },
  { to: '/shelves', title: 'My Shelves', text: 'Organize books by status, rate them and keep notes.', auth: true },
  { to: '/recommendations', title: 'Ask the Concierge', text: 'Get AI picks based on the books you loved.', auth: true },
  { to: '/stats', title: 'Reading Stats', text: 'Books and pages read, top subjects, month by month.', auth: true },
];

export default function Home() {
  const { user } = useAuth();

  return (
    <div className="page">
      <section className="hero">
        <span className="hero-icon" aria-hidden="true">📖</span>
        <h1 className="page-title"><Brand large /></h1>
        <p className="hero-tagline">
          {user
            ? `Welcome back, ${user.username}. What are you reading next?`
            : 'Track what you read, organize your shelves, and ask an AI reading concierge what to read next.'}
        </p>
        <div className="hero-actions">
          <Link to="/search" className="button button--primary">Search books</Link>
          {user
            ? <Link to="/shelves" className="button">Go to My Shelves</Link>
            : <Link to="/login" className="button">Log in or sign up</Link>}
        </div>
      </section>

      <div className="feature-grid">
        {FEATURES.map((f) => (
          <Link key={f.to} to={f.to} className="card feature">
            <h2>{f.title}</h2>
            <p>{f.text}{f.auth && !user ? ' (log in first)' : ''}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
