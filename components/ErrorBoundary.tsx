import React from 'react';
import { RefreshCw } from 'lucide-react';

interface Props {
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('[PhotoGenix] Unhandled error:', error, errorInfo);
  }

  handleReload = () => {
    this.setState({ hasError: false, error: null });
    window.location.reload();
  };

  handleDismiss = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="h-screen w-screen bg-ground flex items-center justify-center" role="alert">
          <div className="pg-dialog" style={{ width: 400 }}>
            <div className="pg-dialog-head">
              <span>Something went wrong</span>
            </div>
            <div className="pg-dialog-body space-y-3">
              <p className="pg-caption text-pg-text-2" title={this.state.error?.message}>
                Your work is saved.
              </p>
              <div className="flex gap-1 justify-end">
                <button type="button" className="pg-chip-btn" onClick={this.handleDismiss}>
                  Dismiss
                </button>
                <button type="button" className="pg-chip-btn is-primary inline-flex items-center gap-1" onClick={this.handleReload}>
                  <RefreshCw size={12} /> Reload
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
