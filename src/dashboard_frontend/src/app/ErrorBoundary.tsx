import { Component, type ReactNode } from 'react';
import i18n from 'i18next';
import { ErrorState } from '../ui/states';

interface Props {
  children: ReactNode;
  /** Tries again when this changes, for example with the next page. */
  resetKey?: string;
  /** Shown instead of the error. */
  fallback?: ReactNode;
}

export class ErrorBoundary extends Component<Props, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidUpdate(before: Props) {
    if (this.state.error && before.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    if (this.props.fallback !== undefined) return this.props.fallback;
    return (
      <div className="mx-auto max-w-2xl p-6">
        <ErrorState title={i18n.t('ui.crashed')} detail={this.state.error.message} onRetry={() => location.reload()} />
      </div>
    );
  }
}
