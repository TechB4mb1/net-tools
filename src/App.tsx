import { useEffect, useRef, useState } from 'react';
import { useRoute } from './hooks';
import Privacy from './Privacy';
import { useFavorites } from './storage';
import { GROUPS, searchTools, TOOLS, type ToolDef } from './tools/registry';

function Star({ tool, on, onToggle, text }: { tool: ToolDef; on: boolean; onToggle: (path: string) => void; text?: boolean }) {
  return (
    <button
      type="button"
      className={`star${on ? ' on' : ''}${text ? ' star-text' : ''}`}
      aria-pressed={on}
      aria-label={`Favorite: ${tool.title}`}
      title={on ? 'Remove from favorites' : 'Add to favorites'}
      onClick={() => onToggle(tool.path)}
    >
      <span aria-hidden>{on ? '★' : '☆'}</span>
      {text && (on ? ' Favorite' : ' Add to favorites')}
    </button>
  );
}

function SearchBox({ value, onChange, id }: { value: string; onChange: (v: string) => void; id: string }) {
  return (
    <input
      id={id}
      type="search"
      className="tool-search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder="Search tools"
      aria-label="Search tools"
      autoComplete="off"
      spellCheck={false}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onChange('');
        const first = searchTools(value)[0];
        if (e.key === 'Enter' && value.trim() && first) window.location.hash = first.path;
      }}
    />
  );
}

interface Favorites {
  favorites: string[];
  toggle: (path: string) => void;
}

function Home({ favorites, toggle }: Favorites) {
  const [query, setQuery] = useState('');
  const found = searchTools(query);
  const starred = favorites.flatMap((p) => TOOLS.find((t) => t.path === p) ?? []);
  const sections: { title: string; intro?: string; tools: ToolDef[] }[] = query.trim()
    ? [{ title: `${found.length} ${found.length === 1 ? 'tool' : 'tools'} found`, tools: found }]
    : [
        ...(starred.length ? [{ title: 'Favorites', tools: starred }] : []),
        ...GROUPS.map((g) => ({ title: g.title, intro: g.intro, tools: TOOLS.filter((t) => t.group === g.title) })),
      ];
  return (
    <>
      <header className="tool-header">
        <h1>Net Tools</h1>
        <p className="lede">
          {TOOLS.length} tools for network and infrastructure work. Everything runs in your browser, and nothing you type is sent anywhere.
          {!starred.length && ' Star the tools you use most to keep them at the top.'}
        </p>
      </header>
      <SearchBox id="home-search" value={query} onChange={setQuery} />
      {sections.map((s) => (
        <section key={s.title} className="home-group">
          <h2>{s.title}</h2>
          {s.intro && <p className="home-intro">{s.intro}</p>}
          <div className="tool-grid">
            {s.tools.map((t) => (
              <div key={t.path} className="tool-card">
                <a href={`#${t.path}`}>
                  <strong>{t.title}</strong>
                  <span>{t.summary}</span>
                </a>
                <Star tool={t} on={favorites.includes(t.path)} onToggle={toggle} />
              </div>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

function Nav({ path, favorites, query }: { path: string; favorites: string[]; query: string }) {
  const current = TOOLS.find((t) => t.path === path)?.group;
  const [open, setOpen] = useState<string[]>([]);
  // The group of the current tool is open. Opening another one leaves the rest as they are.
  useEffect(() => setOpen(current ? [current] : []), [current]);

  const link = (t: ToolDef) => (
    <a key={t.path} href={`#${t.path}`} className={t.path === path ? 'active' : undefined} aria-current={t.path === path ? 'page' : undefined}>
      {t.title}
    </a>
  );

  if (query.trim()) {
    const found = searchTools(query);
    return <div className="nav-group">{found.length ? found.map(link) : <p className="nav-empty">No tool matches.</p>}</div>;
  }
  const starred = favorites.flatMap((p) => TOOLS.find((t) => t.path === p) ?? []);
  return (
    <>
      {starred.length > 0 && (
        <div className="nav-group nav-favorites">
          <div className="nav-group-title">Favorites</div>
          {starred.map(link)}
        </div>
      )}
      {GROUPS.map((g) => {
        const tools = TOOLS.filter((t) => t.group === g.title);
        const isOpen = open.includes(g.title);
        return (
          <div key={g.title} className="nav-group">
            <button
              type="button"
              className="nav-toggle"
              aria-expanded={isOpen}
              onClick={() => setOpen(isOpen ? open.filter((x) => x !== g.title) : [...open, g.title])}
            >
              <span className="nav-chevron" aria-hidden>
                {isOpen ? '▾' : '▸'}
              </span>
              {g.title}
              <span className="nav-count">{tools.length}</span>
            </button>
            {isOpen && tools.map(link)}
          </div>
        );
      })}
    </>
  );
}

export default function App() {
  const path = useRoute();
  const [menuOpen, setMenuOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [favorites, toggle] = useFavorites();
  const first = useRef(true);
  const tool = TOOLS.find((t) => t.path === path);

  useEffect(() => {
    document.title = tool ? `${tool.title} · Net Tools` : path === '/privacy' ? 'Privacy · Net Tools' : 'Net Tools';
    setMenuOpen(false);
    setQuery('');
    if (!first.current) window.scrollTo(0, 0);
    first.current = false;
  }, [tool, path]);

  // "/" jumps to the search, unless the user is typing somewhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest('input, textarea, select')) return;
      const box = document.getElementById('nav-search') ?? document.getElementById('home-search');
      if (!box?.offsetParent) return;
      e.preventDefault();
      box.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const Tool = tool?.component;

  return (
    <div className="app">
      <aside className={`sidebar ${menuOpen ? 'open' : ''}`}>
        <div className="brand-row">
          <a className="brand" href="#/">
            <span className="brand-mark" aria-hidden>
              N
            </span>
            Net Tools
          </a>
          <button type="button" className="menu-toggle" onClick={() => setMenuOpen((o) => !o)} aria-expanded={menuOpen} aria-controls="nav">
            {menuOpen ? 'Close' : 'Menu'}
          </button>
        </div>
        <nav id="nav" aria-label="Tools">
          <SearchBox id="nav-search" value={query} onChange={setQuery} />
          <a href="#/" className={`nav-all${path === '/' ? ' active' : ''}`} aria-current={path === '/' ? 'page' : undefined}>
            All tools
          </a>
          <Nav path={path} favorites={favorites} query={query} />
          <a href="#/privacy" className={`nav-privacy${path === '/privacy' ? ' active' : ''}`}>
            Privacy and stored data
          </a>
        </nav>
      </aside>
      <main className="content">
        {tool && Tool ? (
          <>
            <div className="tool-bar">
              <span>{tool.group}</span>
              <Star tool={tool} on={favorites.includes(tool.path)} onToggle={toggle} text />
            </div>
            <Tool key={path} />
          </>
        ) : path === '/privacy' ? (
          <Privacy />
        ) : (
          <Home favorites={favorites} toggle={toggle} />
        )}
      </main>
    </div>
  );
}
