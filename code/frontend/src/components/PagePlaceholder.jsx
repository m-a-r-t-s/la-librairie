// La LibrAIrie - placeholder for pages that are not built yet (owner: Faiz)
// Each owner replaces their placeholder with the real page: same file name, same route.
export default function PagePlaceholder({ title, owner, children, endpoints = [] }) {
  return (
    <div className="page">
      <h1 className="page-title">{title}</h1>
      <div className="placeholder">
        <p className="placeholder-tag">Coming soon · owner: {owner}</p>
        {children && <p>{children}</p>}
        {endpoints.length > 0 && (
          <>
            <p className="muted">This page will use:</p>
            <ul className="placeholder-list">
              {endpoints.map((e) => <li key={e}><code>{e}</code></li>)}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
