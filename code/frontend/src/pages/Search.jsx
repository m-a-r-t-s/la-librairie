// La LibrAIrie - Home and Book Search page (owner: Faiz). Placeholder until the page is built.
import PagePlaceholder from '../components/PagePlaceholder.jsx';

export default function Search() {
  return (
    <PagePlaceholder
      title="Search books"
      owner="Faiz"
      endpoints={['GET /api/books/search?q=&author=&subject=&limit=', 'GET /api/books/{workId}', 'POST /api/shelves/{shelfId}/books']}
    >
      Search Open Library, open a book's details (with the Wikipedia author summary), and add it to a shelf.
    </PagePlaceholder>
  );
}
