import { render } from 'preact';
import '../ui/styles/theme.css';
import { DashboardApp } from '../ui/components/DashboardApp';

render(<DashboardApp mode="standalone" />, document.getElementById('app')!);
