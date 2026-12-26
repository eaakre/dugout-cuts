import {createRoot} from 'react-dom/client';
import '@fontsource/anton/400.css';
import '@fontsource/bebas-neue/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/800.css';
import '@fontsource/barlow/400.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow-condensed/600.css';
import './styles.css';
import {App} from './ui/App';

createRoot(document.getElementById('root')!).render(<App />);
