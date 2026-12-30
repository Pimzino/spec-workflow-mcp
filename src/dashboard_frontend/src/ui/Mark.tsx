/** The product mark: three lines of a document, one of them highlighted. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={className} aria-hidden>
      <path d="M3 4.5h14M3 15.5h8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M1.5 7.7 18.5 7v5.3l-17 .7z" fill="var(--mark)" />
      <path d="M4 10.1h9" stroke="var(--on-mark)" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
