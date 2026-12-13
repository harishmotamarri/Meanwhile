// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TopBar } from '../components/TopBar';
import { ResearchPage } from '../pages/ResearchPage';
import { STRINGS } from '../strings/en';

describe('Research tab before login and ResearchPage', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
      configurable: true,
      value: true,
    });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('renders Research tab after Support before login and navigates to /research', () => {
    const onNavigate = vi.fn();
    act(() =>
      root.render(
        <TopBar
          currentRoute="/"
          isAuthenticated={false}
          onNavigate={onNavigate}
          onSignOut={vi.fn()}
        />,
      ),
    );

    const navLinks = [...container.querySelectorAll('nav[aria-label="Main navigation"] a')];
    expect(navLinks.map((el) => el.textContent?.trim())).toEqual([
      STRINGS.nav.home,
      STRINGS.nav.support,
      STRINGS.nav.research,
    ]);

    const researchLink = navLinks[2] as HTMLAnchorElement;
    act(() => researchLink.click());
    expect(onNavigate).toHaveBeenCalledWith('/research');
  });

  it('renders both Word pages from Research Paper Names.docx inside ResearchPage', () => {
    act(() => root.render(<ResearchPage />));

    const articles = [...container.querySelectorAll('article')];
    expect(articles).toHaveLength(2);
    expect(articles[0].textContent).toContain('Word page 1 / 2');
    expect(articles[0].textContent).toContain('Research Paper Names');
    expect(articles[0].textContent).toContain('Digital Mental Health Interventions for College Students');
    expect(articles[0].textContent).toContain(
      'Improving Access to City and Hackney Adult Mental Health Services',
    );
    expect(articles[0].textContent).toContain('34%');
    expect(articles[0].textContent).toContain('49% → 74%');

    expect(articles[1].textContent).toContain('Word page 2 / 2');
    expect(articles[1].textContent).toContain('Paper 2 – Digital Student Support');
    expect(articles[1].textContent).toContain('80%+');
    expect(articles[1].textContent).toContain('95');

    const downloadLink = container.querySelector('a[download]') as HTMLAnchorElement | null;
    expect(downloadLink).not.toBeNull();
    expect(downloadLink?.getAttribute('download')).toBe(STRINGS.research.documentName);
  });
});
