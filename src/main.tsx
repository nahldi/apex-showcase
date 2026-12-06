import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import './types';

                                                                                
                                                                              
                                                                          
                                                                              
const UiShowcase = React.lazy(() => import('./components/ui/Showcase'));
const showShowcase = typeof location !== 'undefined' && location.hash === '#ui-showcase';

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('App render error:', error, info);
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 24, color: '#f87171', fontFamily: 'monospace', fontSize: 13, whiteSpace: 'pre-wrap', background: '#0a0a0a', minHeight: '100vh' }}>
          <div style={{ fontWeight: 700, marginBottom: 8, fontSize: 16 }}>Render error:</div>
          <div>{this.state.error.message}</div>
          <div style={{ marginTop: 12, fontSize: 11, color: '#a3a3a3' }}>{this.state.error.stack}</div>
          <button
            onClick={() => location.reload()}
            style={{ marginTop: 16, padding: '6px 12px', background: '#cc785c', color: '#0a0a0a', border: 'none', borderRadius: 6, cursor: 'pointer' }}
          >
            Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

window.addEventListener('error', (e) => {
  console.error('window error:', e.error || e.message);
});
window.addEventListener('unhandledrejection', (e) => {
  console.error('unhandled rejection:', e.reason);
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      {showShowcase ? (
        <React.Suspense fallback={null}>
          <UiShowcase />
        </React.Suspense>
      ) : (
        <App />
      )}
    </ErrorBoundary>
  </React.StrictMode>,
);
