import { Component, type ErrorInfo, type JSX, type ReactNode } from 'react';
import { ErrorState } from './ErrorState';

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
        <div data-panel-error={this.props.name}>
          <ErrorState
            code="PANEL_RENDER_FAILED"
            sentence={`${this.props.name} could not render. The rest of the window is still here.`}
            actionLabel="Reload"
            onAction={() => window.location.reload()}
          />
        </div>
      );
    }
    return <>{this.props.children}</>;
  }
}