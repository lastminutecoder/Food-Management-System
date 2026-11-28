import React from 'react';
import { ShieldAlert, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected application error occurred.',
    };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-lg p-6">
            <div className="flex items-center gap-3 text-red-700 mb-3">
              <ShieldAlert className="w-6 h-6 shrink-0" />
              <h1 className="text-lg font-semibold text-slate-900">
                Application Recovery Notice
              </h1>
            </div>
            <p className="text-sm text-slate-600 mb-4 leading-relaxed">
              A component encountered an unexpected state. No meal tokens or audit records were
              lost.
            </p>
            <div className="bg-slate-50 border border-slate-200 rounded p-3 mb-5 font-mono text-xs text-slate-700 break-words">
              {this.state.errorMessage}
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#0A192F] text-white text-sm font-medium rounded-md hover:bg-slate-800 transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              Reload Command Portal
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
