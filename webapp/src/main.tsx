import { createRoot } from 'react-dom/client';
import { lazy, Suspense, useEffect, useState } from 'react';
import '@fontsource-variable/dm-sans';
import './styles.css';
import { LangProvider, useLang } from './lang';

const isAdmin = location.pathname.startsWith('/admin');
const Page = lazy(() => (isAdmin ? import('./admin/Admin') : import('./study/Study')));

function App() {
  const { L } = useLang();
  const [narrow, setNarrow] = useState(window.innerWidth < 700);
  useEffect(() => {
    const on = () => setNarrow(window.innerWidth < 700);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return (
    <>
      {narrow && !isAdmin && <div className="narrow"><h1>{L('Please use a computer', '컴퓨터로 접속해 주세요')}</h1><p>{L('This study needs a laptop or desktop screen. If you are on a computer, make the window wider.', '이 연구는 노트북이나 데스크톱 화면이 필요합니다. 컴퓨터라면 창을 더 넓혀 주세요.')}</p></div>}
      <div hidden={narrow && !isAdmin}>
        <Suspense fallback={<main><p>Loading…</p></main>}><Page /></Suspense>
      </div>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<LangProvider><App /></LangProvider>);
