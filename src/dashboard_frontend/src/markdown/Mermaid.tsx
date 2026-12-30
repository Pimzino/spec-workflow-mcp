import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../app/ThemeProvider';
import { Skeleton } from '../ui/states';

const COLORS = {
  light: { canvas: '#f7f7f7', ink: '#171717', edge: '#8a8a8a', line: '#dedede' },
  dark: { canvas: '#1a1a1a', ink: '#ffffff', edge: '#8a8a8a', line: '#3a3a3a' },
};

/** A diagram is a picture. Strict mode checks where a link leads, but leaves the link itself in place. */
export function removeLinks(root: ParentNode) {
  for (const link of root.querySelectorAll('a')) link.replaceWith(...link.childNodes);
}

/** Loads Mermaid only when a diagram is on the page. Strict mode sanitises the SVG and disables scripts. */
export function Mermaid({ code }: { code: string }) {
  const { t } = useTranslation();
  const { resolved } = useTheme();
  const id = `m${useId().replace(/\W/g, '')}`;
  const [svg, setSvg] = useState('');
  const [error, setError] = useState('');
  const figure = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    const c = COLORS[resolved];
    void (async () => {
      try {
        const { default: mermaid } = await import('mermaid');
        await document.fonts.ready;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: 'base',
          fontFamily: '"Inter Variable", system-ui, sans-serif',
          themeVariables: {
            darkMode: resolved === 'dark',
            fontSize: '14px',
            background: 'transparent',
            primaryColor: c.canvas,
            primaryTextColor: c.ink,
            primaryBorderColor: c.edge,
            secondaryColor: c.canvas,
            tertiaryColor: c.canvas,
            lineColor: c.edge,
            textColor: c.ink,
            edgeLabelBackground: resolved === 'dark' ? '#212121' : '#ffffff',
          },
        });
        const result = await mermaid.render(id, code);
        if (live) {
          setSvg(result.svg);
          setError('');
        }
      } catch (e) {
        document.getElementById(`d${id}`)?.remove(); // Mermaid leaves its scratch node behind when it fails
        if (live) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      live = false;
    };
  }, [code, id, resolved]);

  // Before the browser paints. The checked picture is never written out and read as HTML a second time.
  useLayoutEffect(() => {
    if (figure.current) removeLinks(figure.current);
  }, [svg, error]);

  if (error) {
    return (
      <div className="doc-code">
        <p className="px-4 pt-3 text-sm text-bad">{t('markdown.diagramFailed')}</p>
        <pre tabIndex={0}>{code}</pre>
      </div>
    );
  }
  if (!svg) return <Skeleton className="h-40 rounded-panel" />;
  return <div ref={figure} role="img" aria-label={t('markdown.diagram')} className="overflow-x-auto py-2" dangerouslySetInnerHTML={{ __html: svg }} />;
}
