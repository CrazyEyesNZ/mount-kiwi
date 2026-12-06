import './colour-utils.js';
import { initIntakePage } from './intake-ui.js?v=3.3.1-workspaces';

window.addEventListener('DOMContentLoaded', () => {
  const page = window.location.pathname.split('/').pop();

  if (page === 'intake.html') {
    initIntakePage();
  } else if (page === '' || page === 'index.html') {
    window.location.replace('orders.html?v=3.3.1');
  }
});
