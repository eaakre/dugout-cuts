import {createRoot} from 'react-dom/client';
import '@fontsource/anton/400.css';
import '@fontsource/bebas-neue/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/800.css';
import '@fontsource/barlow/400.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow-condensed/600.css';
import './styles.css';
import {Component, type ReactNode} from 'react';
import {App} from './ui/App';

/** Drafts save as you go, so reopening brings back everything up to the last moment. */
class Safety extends Component<{children: ReactNode}, {error: Error | null}> {
  state = {error: null as Error | null};
  static getDerivedStateFromError(error: Error) {
    return {error};
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="boot crash">
        <h2>Something went wrong</h2>
        <p>Your videos are saved on this device. Reopen the app to carry on.</p>
        <button className="btn main" onClick={() => location.reload()}>Reopen</button>
        <p className="hint">{this.state.error.message}</p>
      </div>
    );
  }
}

createRoot(document.getElementById('root')!).render(<Safety><App /></Safety>);
