import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { t } from '@/lib/i18n';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Top-level crash boundary that surfaces unexpected runtime errors loudly
 * with the exact error message and explicit reload/retry controls.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = { error: null };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[POMO ErrorBoundary]', error, info.componentStack);
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  private handleReset = (): void => {
    this.setState({ error: null });
  };

  public render(): ReactNode {
    const { error } = this.state;
    if (!error) {
      return this.props.children;
    }

    return (
      <div className="relative min-h-dvh bg-desk-bg text-desk-ink">
        <div className="scene-backdrop" aria-hidden="true" />
        <div className="overlay-grain" aria-hidden="true" />

        <main
          role="alert"
          className="relative z-10 mx-auto flex min-h-dvh max-w-xl flex-col items-center justify-center px-4 py-12"
        >
          <div className="glass-panel w-full space-y-5 rounded-2xl p-6 sm:p-8">
            <span className="inline-flex items-center rounded-full border border-rose-400/35 bg-rose-500/10 px-3 py-1 text-xs font-semibold text-desk-ink">
              {t.stamps.runtimeFault}
            </span>

            <h1 className="font-display-tight flex items-center gap-2.5 text-2xl font-semibold text-desk-ink sm:text-3xl">
              <AlertTriangle
                className="size-6 shrink-0 text-rose-300"
                aria-hidden="true"
              />
              <span>{t.err.consoleFault}</span>
            </h1>

            <p className="max-w-prose text-sm leading-relaxed text-desk-muted">
              متن خطا پایین نمایش داده شده است. صفحه را دوباره باز کن یا دوباره تلاش کن.
            </p>

            <pre
              dir="ltr"
              className="font-telemetry w-full overflow-x-auto whitespace-pre-wrap break-words rounded-xl border border-desk-line bg-desk-bg/75 p-4 text-xs leading-relaxed text-desk-ink"
            >
              {error.message || t.err.unknown}
            </pre>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={this.handleReload}
                className="pressable inline-flex min-h-11 items-center gap-2 rounded-full bg-accent px-5 py-2 font-sans text-xs font-semibold text-accent-ink transition-opacity hover:opacity-90"
              >
                <RotateCcw className="size-4 shrink-0" aria-hidden="true" />
                <span>{t.err.reload}</span>
              </button>

              <button
                type="button"
                onClick={this.handleReset}
                className="pressable inline-flex min-h-11 items-center gap-2 rounded-full border border-desk-line-strong bg-desk-elevated/80 px-5 py-2 font-sans text-xs font-semibold text-desk-ink transition-colors hover:border-accent/45 hover:bg-accent-soft"
              >
                <span>{t.err.retryView}</span>
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }
}
