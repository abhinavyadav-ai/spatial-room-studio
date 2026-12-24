import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.warn('[ErrorBoundary] Caught runtime visual/component exception:', error, errorInfo);
  }

  private handleReset = () => {
    this.setState({ hasError: false, error: null });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="w-full h-full min-h-[220px] flex flex-col items-center justify-center p-6 rounded-2xl border border-red-500/30 bg-red-950/20 text-center select-none space-y-4">
          <div className="w-12 h-12 rounded-xl bg-red-500/20 border border-red-500/40 text-red-400 flex items-center justify-center shadow-lg">
            <AlertTriangle className="w-6 h-6" />
          </div>

          <div className="space-y-1 max-w-md">
            <h4 className="text-sm font-bold font-mono uppercase tracking-wider text-white">
              {this.props.fallbackTitle || 'Visual Component Suspended'}
            </h4>
            <p className="text-xs text-slate-400 font-mono leading-relaxed">
              {this.state.error?.message || 'A WebGL context or rendering interruption occurred. Live audio DSP playback remains 100% active.'}
            </p>
          </div>

          <button
            onClick={this.handleReset}
            className="px-4 py-2 rounded-xl text-xs font-mono font-bold bg-red-500/20 text-red-300 border border-red-500/40 hover:bg-red-500/30 transition-all cursor-pointer flex items-center gap-2 shadow-md"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Reload Component</span>
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
