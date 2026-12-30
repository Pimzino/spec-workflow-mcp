import { memo, useMemo, type ComponentProps, type ReactNode } from 'react';
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useTranslation } from 'react-i18next';
import { ChatBubbleLeftIcon } from '@heroicons/react/24/outline';
import type { Element } from 'hast';
import { Button } from '../ui/Button';
import { CopyButton } from '../ui/CopyButton';
import { Mermaid } from './Mermaid';
import { ErrorBoundary } from '../app/ErrorBoundary';
import { isTooComplex } from './limits';
import { rehypeSource, type SourceMark } from './sourceMap';
import { SourceView } from './SourceView';
import { useLowlight } from './useLowlight';

interface Props {
  source: string;
  marks?: SourceMark[];
  /** Turns `./assets/x.svg` into a URL. Without it relative images are shown as text. */
  assetUrl?: (path: string) => string;
  /** Offers a button on diagrams, where no text can be selected. */
  commentable?: boolean;
}

const NO_MARKS: SourceMark[] = [];
const RASTER = /^data:image\/(?:png|jpeg|gif|webp);base64,/i;

function plainText(node: Element | undefined): string {
  return (node?.children ?? [])
    .map((child) => (child.type === 'text' ? child.value : child.type === 'element' ? plainText(child) : ''))
    .join('');
}

/** The path of an image inside the assets folder. Undefined for one that leads out of it, or has a broken escape. */
function assetPath(url: string): string | undefined {
  try {
    const path = decodeURI(/^(?:\.\/)?assets\/([^?#]+)$/.exec(url)?.[1] ?? '');
    // decodeURI leaves an escaped slash alone, but nobody needs one in the name of an image
    return /(?:^|[\\/])\.\.(?:[\\/]|$)|%2f/i.test(path) ? undefined : path;
  } catch {
    return undefined;
  }
}

type PreProps = { node?: Element; children?: ReactNode; className?: string };

function Pre({ node, children, commentable, ...rest }: PreProps & { commentable?: boolean }) {
  const { t } = useTranslation();
  const code = node?.children[0];
  const text = plainText(node);
  if (code?.type === 'element' && String(code.properties.className).includes('language-mermaid')) {
    return (
      <div {...rest} className="doc-figure">
        <Mermaid code={text} />
        {commentable && (
          <Button size="sm" data-comment-block className="doc-comment-block" icon={<ChatBubbleLeftIcon className="size-4" />}>
            {t('review.commentDiagram')}
          </Button>
        )}
      </div>
    );
  }
  return (
    <div className="doc-code group">
      <pre {...rest} tabIndex={0}>
        {children}
      </pre>
      <CopyButton
        text={text}
        className="absolute end-2 top-2 bg-canvas opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"
      />
    </div>
  );
}

/**
 * Renders untrusted markdown. React builds the elements, raw HTML stays visible text, and only safe URL
 * schemes survive. Nothing is loaded from another site: remote images become links.
 */
const Formatted = memo(function Formatted({ source, marks = NO_MARKS, assetUrl, commentable }: Props) {
  const { t } = useTranslation();
  const lowlight = useLowlight(source);

  const components = useMemo<Components>(
    () => ({
      pre: (props) => <Pre {...props} commentable={commentable} />,
      table: ({ node: _node, ...rest }) => (
        <div className="doc-table">
          <table {...rest} />
        </div>
      ),
      a: ({ node: _node, href, children, ...rest }) =>
        /^(?:https?|mailto):/i.test(href ?? '') ? (
          <a {...rest} href={href} target="_blank" rel="noopener noreferrer">
            {children}
          </a>
        ) : (
          <span title={href}>{children}</span>
        ),
      img: ({ node: _node, src, alt, ...rest }) => {
        const url = typeof src === 'string' ? src : '';
        if (RASTER.test(url)) return <img {...rest} src={url} alt={alt ?? ''} />;
        if (/^https?:/i.test(url)) {
          return (
            <a href={url} target="_blank" rel="noopener noreferrer">
              {t('markdown.remoteImage', { name: alt || url })}
            </a>
          );
        }
        const local = assetPath(url);
        if (local && assetUrl) return <img {...rest} src={assetUrl(local)} alt={alt ?? ''} loading="lazy" />;
        return <span className="text-ink-3">{t('markdown.missingImage', { name: alt || url })}</span>;
      },
    }),
    [assetUrl, commentable, t],
  );
  const rehypePlugins = useMemo(
    () => [
      [rehypeSource, { source, marks, lowlight, taskLabels: { '~': t('status.blocked'), '-': t('status.in-progress') } }],
    ],
    [source, marks, lowlight, t],
  );

  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      rehypePlugins={rehypePlugins as ComponentProps<typeof ReactMarkdown>['rehypePlugins']}
      components={components}
      urlTransform={(url) => (RASTER.test(url) ? url : defaultUrlTransform(url))}
    >
      {source}
    </ReactMarkdown>
  );
});

/** A document that cannot be formatted, such as one with thousands of nested quotes, shows its source. It can still be reviewed. */
export function Markdown(props: Props) {
  const { t } = useTranslation();
  const { source, marks = NO_MARKS } = props;
  const tooComplex = useMemo(() => isTooComplex(source), [source]);
  const plain = (
    <>
      <p role="note" className="mb-4 text-sm text-ink-3">
        {t('markdown.failed')}
      </p>
      <SourceView source={source} marks={marks} />
    </>
  );
  if (tooComplex) return plain;
  return (
    <ErrorBoundary resetKey={source} fallback={plain}>
      <Formatted {...props} />
    </ErrorBoundary>
  );
}
