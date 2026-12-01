import { Component, type ErrorInfo, type JSX, type ReactNode } from 'react';

/**
 * One panel's failure stays that panel's failure.
 *
 * A thrown render in a station used to take the window: React unmounts the tree, and the person
 * loses the project, the selection and the question they were asking. The boundary names the panel,
 * keeps the shell alive and offers a reload of the whole window only as the last step.
 */
interface PanelBoundaryProps {
  readonly name: string;
  readonly children: ReactNode;
}

interface PanelBoundaryState {
  readonly failed: boolean;
}

export class PanelBoundary extends Component<PanelBoundaryProps, PanelBoundaryState> {
  override state: PanelBoundaryState = { failed: false };

  static getDerivedStateFromError(): PanelBoundaryState {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // The console line is the local record; no telemetry carries it anywhere.
    console.error(`panel ${this.props.name} failed: ${error.message}`, info.componentStack);
  }

  override render(): JSX.Element {
    if (this.state.failed) {
      return (
        <div className="panel-error" role="alert" data-panel-error={this.props.name}>
          <p className="panel-error-title">{this.props.name} could not render</p>
          <p className="panel-error-body">The rest of the window is still here. Reload to try this panel again.</p>
          <button type="button" className="panel-error-action" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      );
    }
    return <>{this.props.children}</>;
  }
}
