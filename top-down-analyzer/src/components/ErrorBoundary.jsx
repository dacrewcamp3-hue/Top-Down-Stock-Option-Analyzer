import { Component } from 'react'

// Catches render/runtime errors in a subtree so one broken panel can't white-screen
// the whole app. Key it by the active view so switching tabs clears a caught error.
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    // Log for debugging; never re-throw — the point is to contain the failure.
    console.error(`[ErrorBoundary${this.props.label ? ' · ' + this.props.label : ''}]`, error, info?.componentStack)
  }

  handleReset = () => this.setState({ error: null })

  render() {
    if (this.state.error) {
      const msg = this.state.error?.message || String(this.state.error)
      return (
        <div style={{
          margin: '32px auto', maxWidth: 560, textAlign: 'center',
          background: 'var(--surface-card, #0f1623)',
          border: '1px solid var(--border, #1e2d45)',
          borderLeft: '3px solid var(--clr-warn, #f59e0b)',
          borderRadius: 'var(--radius, 8px)', padding: '22px 24px',
        }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--clr-warn, #f59e0b)', letterSpacing: 0.3 }}>
            ⚠ This panel hit an error
          </div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary, #8aacc8)', marginTop: 8, lineHeight: 1.5 }}>
            The rest of the app is still working. Retry this view, or switch to another tab
            {this.props.label ? ` — the "${this.props.label}" tab caught the error` : ''}.
          </div>
          <button
            onClick={this.handleReset}
            style={{
              marginTop: 16, padding: '7px 18px', fontSize: 12, fontWeight: 700,
              cursor: 'pointer', borderRadius: 6,
              border: '1px solid var(--clr-info, #60a5fa)',
              background: 'var(--surface-elevated, #0a1628)', color: 'var(--clr-info, #60a5fa)',
            }}
          >
            Try again
          </button>
          <details style={{ marginTop: 16, textAlign: 'left' }}>
            <summary style={{ fontSize: 11, color: 'var(--text-muted, #4e6a88)', cursor: 'pointer' }}>
              Error detail
            </summary>
            <pre style={{
              fontSize: 10.5, color: 'var(--text-dim, #8aacc8)', whiteSpace: 'pre-wrap',
              wordBreak: 'break-word', marginTop: 8, maxHeight: 160, overflow: 'auto',
            }}>
              {msg}
            </pre>
          </details>
        </div>
      )
    }
    return this.props.children
  }
}
