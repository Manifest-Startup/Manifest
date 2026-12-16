import React, { Component, ErrorInfo, ReactNode } from "react";
import { createLogger } from "features/core/logError";

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
}

const logger = createLogger('ErrorBoundary');

class ErrorBoundary extends Component<Props, State> {
  public state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    // Update state so the next render shows the fallback UI.
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    // You can also log the error to an error reporting service
    logger.error('Unhandled runtime error', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      // Render fallback UI
      return (
        this.props.fallback ?? (
          <div role="alert" className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <h1 className="manifest-page-title">Something went wrong</h1>
            <p className="max-w-sm text-sm leading-6 text-theme-secondary">
              This page stopped working. Reload it to carry on; your saved work is safe.
            </p>
            <button type="button" className="manifest-control manifest-control-primary" onClick={() => window.location.reload()}>
              Reload
            </button>
          </div>
        )
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary; 